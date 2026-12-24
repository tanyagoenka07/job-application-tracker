import { config } from './config.js';
import { Application } from './models.js';
import { STATUS_LABELS, STATUSES } from '../../shared/statuses.js';

export const COLUMNS = ['Company', 'Role', 'Status', 'Applied on', 'Location', 'Source', 'Job link', 'Match score', 'Notes', 'Last update', 'Tracker ID'];
const TAB = 'Applications';
const RANGE = `${TAB}!A1:K`;
const ID = 10;
/** Column → field, for the cells you can edit in the sheet. The others are written by the app only. */
const EDITABLE = { 0: 'company', 1: 'role', 2: 'status', 3: 'appliedAt', 4: 'location', 5: 'source', 6: 'jobUrl', 8: 'notes' };

const isoDate = (d) => (d ? new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) : '');
const oneLine = (s = '') => s.trim();

export function toRow(app) {
  return [
    app.company, app.role, STATUS_LABELS[app.status], isoDate(app.appliedAt), app.location, app.source, app.jobUrl,
    app.score == null ? '' : `${app.score}%`, app.notes, isoDate(app.events.at(-1)?.at || app.appliedAt), String(app._id),
  ].map((v) => oneLine(v || ''));
}

/** Reads 2026-12-24, and day-first dates such as 24/12/2026. Returns null when it is not a real date. */
export function parseDate(text) {
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const local = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  const [y, m, d] = iso ? iso.slice(1).map(Number) : local ? [Number(local[3]), Number(local[2]), Number(local[1])] : [];
  const date = new Date(Date.UTC(y, m - 1, d, 6, 30)); // midday in India, so the day never shifts
  return y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? date : null;
}

function readCell(field, text) {
  if (field === 'status') {
    return STATUSES.find((s) => s === text.toLowerCase() || STATUS_LABELS[s].toLowerCase() === text.toLowerCase());
  }
  if (field === 'appliedAt') return parseDate(text) || undefined;
  if (field === 'company') return text || undefined;
  if (field === 'jobUrl') return !text || /^https?:\/\//i.test(text) ? text : undefined;
  return text;
}

/** Copies cells that were edited in the sheet since the last sync into the application. */
export function applySheetEdits(app, row) {
  let changed = 0;
  let rejected = 0;
  for (const [col, field] of Object.entries(EDITABLE)) {
    const cell = oneLine(row[col]);
    if (cell === (app.sheetRow?.[col] ?? '')) continue;
    const value = readCell(field, cell);
    if (value === undefined) { rejected++; continue; }
    if (field === 'status' && value !== app.status) app.events.push({ status: value, at: new Date(), via: 'sheet' });
    app[field] = value;
    changed++;
  }
  return { changed, rejected };
}

async function createSheet(call) {
  const file = await call(config.google.sheetsUrl, {
    method: 'POST',
    body: {
      properties: { title: 'Job applications', locale: 'en_GB', timeZone: 'Asia/Kolkata' },
      sheets: [{ properties: { title: TAB, gridProperties: { frozenRowCount: 1 } } }],
    },
  });
  const sheetId = file.sheets[0].properties.sheetId;
  const column = (i) => ({ sheetId, startRowIndex: 1, startColumnIndex: i, endColumnIndex: i + 1 });
  await call(`${config.google.sheetsUrl}/${file.spreadsheetId}:batchUpdate`, {
    method: 'POST',
    body: {
      requests: [
        { repeatCell: { range: { sheetId, endRowIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true } } }, fields: 'userEnteredFormat.textFormat.bold' } },
        { repeatCell: { range: column(3), cell: { userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'yyyy-mm-dd' } } }, fields: 'userEnteredFormat.numberFormat' } },
        { setDataValidation: { range: column(2), rule: { condition: { type: 'ONE_OF_LIST', values: Object.values(STATUS_LABELS).map((v) => ({ userEnteredValue: v })) }, showCustomUi: true } } },
        { updateDimensionProperties: { range: { sheetId, dimension: 'COLUMNS', startIndex: 0, endIndex: 2 }, properties: { pixelSize: 220 }, fields: 'pixelSize' } },
      ],
    },
  });
  return { id: file.spreadsheetId, tabId: sheetId, url: file.spreadsheetUrl };
}

/**
 * Two-way sync. Edits made in the sheet win for the cells they touch; everything
 * else is written from the tracker. Rows keep their place, so your own extra
 * columns to the right stay lined up.
 */
export async function syncSheet(user, call) {
  const base = () => `${config.google.sheetsUrl}/${user.sheet.id}`;
  const url = (range, extra = '') => `${base()}/values/${encodeURIComponent(range)}${extra}`;
  let rows = null;
  if (user.sheet?.id) {
    rows = await call(url(RANGE)).then((r) => r.values || []).catch((err) => {
      if (err.status === 404) return null; // the sheet was deleted, so make a new backup
      throw err;
    });
  }
  if (!rows) {
    user.set('sheet', await createSheet(call));
    await user.save(); // remember it even if a later step fails
    await Application.updateMany({ user: user._id }, { $unset: { sheetRow: 1 } });
    rows = [];
  }

  const apps = new Map((await Application.find({ user: user._id }).sort({ appliedAt: 1 })).map((a) => [String(a._id), a]));
  const seen = new Set();
  const writes = [];
  const staleRows = [];
  const result = { imported: 0, edited: 0, rejected: 0, written: 0 };
  if (COLUMNS.some((c, i) => rows[0]?.[i] !== c)) writes.push({ range: `${TAB}!A1:K1`, values: [COLUMNS] });

  const touched = [];
  const queue = (app, rowNumber, current = []) => {
    const next = toRow(app);
    if (next.some((v, i) => v !== oneLine(current[i]))) {
      writes.push({ range: `${TAB}!A${rowNumber}:K${rowNumber}`, values: [next] });
      result.written++;
    }
    touched.push({ app, next, current: current.length ? COLUMNS.map((_, i) => oneLine(current[i])) : undefined });
  };

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const id = oneLine(row[ID]);
    if (id) {
      const app = apps.get(id);
      if (!app || seen.has(id)) { if (/^[a-f\d]{24}$/.test(id)) staleRows.push(i); continue; }
      seen.add(id);
      if (app.sheetRow?.length) {
        const { changed, rejected } = applySheetEdits(app, row);
        if (changed) result.edited++;
        result.rejected += rejected;
      }
      queue(app, i + 1, row);
    } else if (oneLine(row[0])) {
      const status = readCell('status', oneLine(row[2])) || 'applied';
      const app = new Application({ user: user._id, company: oneLine(row[0]), status, sheetRow: [], events: [] });
      result.rejected += applySheetEdits(app, row).rejected;
      app.events = [{ status: app.status, at: app.appliedAt, via: 'sheet' }];
      await app.validate();
      queue(app, i + 1, row);
      result.imported++;
    }
  }
  let rowNumber = Math.max(rows.length, 1) + 1;
  for (const [id, app] of apps) {
    if (seen.has(id)) continue;
    queue(app, rowNumber++);
  }

  // Save the tracker first: if writing the sheet fails, no edit is lost.
  await Promise.all(touched.map(({ app, current }) => {
    app.sheetRow = current;
    return app.save();
  }));

  if (writes.length) {
    await call(`${base()}/values:batchUpdate`, { method: 'POST', body: { valueInputOption: 'RAW', data: writes } });
  }
  if (staleRows.length) {
    await call(`${base()}:batchUpdate`, {
      method: 'POST',
      body: {
        requests: staleRows.reverse().map((r) => ({ deleteDimension: { range: { sheetId: user.sheet.tabId, dimension: 'ROWS', startIndex: r, endIndex: r + 1 } } })),
      },
    });
  }
  await Promise.all(touched.map(({ app, next }) => Application.updateOne({ _id: app._id }, { sheetRow: next }, { timestamps: false })));
  user.set('sheet.lastAt', new Date());
  user.set('sheet.error', undefined);
  return result;
}
