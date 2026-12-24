/** Stand-ins for Google and the Claude API, so tests cover the real HTTP calls without real accounts. */
import http from 'node:http';

const b64 = (s) => Buffer.from(s).toString('base64url');

export async function startFakes() {
  const state = { mail: [], sheet: null, tokenError: null, failNext: 0, failSheetWrites: false, ai: null, aiRequests: [], queries: [] };
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, 'http://x');
    const send = (status, data) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    const path = decodeURIComponent(url.pathname);

    if (path === '/token') {
      if (state.tokenError) return send(400, { error: state.tokenError });
      const params = new URLSearchParams(raw);
      return send(200, {
        access_token: 'access', refresh_token: params.get('code') ? 'refresh-secret' : undefined,
        scope: 'openid https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/drive.file',
        id_token: `x.${b64(JSON.stringify({ email: 'person@gmail.com' }))}.x`,
      });
    }
    if (path === '/revoke') return send(200, {});
    if (path === '/v1/messages') {
      state.aiRequests.push(JSON.parse(raw));
      if (!state.ai) return send(500, { type: 'error', error: { type: 'api_error', message: 'down' } });
      return send(200, {
        id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason: state.ai.stop || 'end_turn', stop_sequence: null,
        content: [{ type: 'text', text: JSON.stringify(state.ai.body) }], usage: { input_tokens: 1, output_tokens: 1 },
      });
    }
    if (req.headers.authorization !== 'Bearer access') return send(401, { error: { message: 'no auth' } });
    if (state.failNext > 0) { state.failNext--; return send(503, { error: { message: 'busy' } }); }

    if (path === '/gmail/users/me/messages') {
      const q = url.searchParams.get('q');
      state.queries.push(q);
      const sent = q.startsWith('in:sent');
      const after = Number(q.match(/after:(\d+)/)[1]) * 1000;
      const all = state.mail.filter((m) => Boolean(m.sent) === sent && m.date >= after);
      const start = Number(url.searchParams.get('pageToken') || 0);
      return send(200, { messages: all.slice(start, start + 2).map((m) => ({ id: m.id })), nextPageToken: all.length > start + 2 ? String(start + 2) : undefined });
    }
    if (path.startsWith('/gmail/users/me/messages/')) {
      const m = state.mail.find((x) => x.id === path.split('/').at(-1));
      const part = m.html ? { mimeType: 'text/html', body: { data: b64(m.html) } } : { mimeType: 'text/plain', body: { data: b64(m.text) } };
      return send(200, {
        id: m.id, threadId: m.threadId || m.id, internalDate: String(m.date), labelIds: m.sent ? ['SENT'] : ['INBOX'],
        payload: { mimeType: 'multipart/alternative', headers: [['From', m.from], ['To', m.to || 'person@gmail.com'], ['Subject', m.subject]].map(([name, value]) => ({ name, value })), parts: [part] },
      });
    }

    if (path === '/sheets' && req.method === 'POST') {
      state.sheet = [];
      return send(200, { spreadsheetId: 'sheet1', spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/sheet1', sheets: [{ properties: { sheetId: 7 } }] });
    }
    if (!state.sheet && path.startsWith('/sheets/')) return send(404, { error: { message: 'gone' } });
    if (path === '/sheets/sheet1/values:batchUpdate') {
      if (state.failSheetWrites) return send(400, { error: { message: 'write failed' } });
      for (const { range, values } of JSON.parse(raw).data) state.sheet[Number(range.match(/!A(\d+)/)[1]) - 1] = values[0];
      return send(200, {});
    }
    if (path === '/sheets/sheet1:batchUpdate') {
      for (const r of JSON.parse(raw).requests) if (r.deleteDimension) state.sheet.splice(r.deleteDimension.range.startIndex, 1);
      return send(200, {});
    }
    if (path.startsWith('/sheets/sheet1/values/')) return send(200, { values: structuredClone(state.sheet) });
    send(404, { error: { message: `unhandled ${req.method} ${path}` } });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { state, url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}
