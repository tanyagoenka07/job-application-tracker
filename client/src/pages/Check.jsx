import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { scoreOf } from '../../../shared/scoring.js';
import { api, longDate } from '../api.js';
import { useApp } from '../App.jsx';

const GROUPS = [
  ['missing', 'Not on your resume', 'Tick one only if you really have it. Then add it to your resume.'],
  ['partial', 'Partly shown', 'Your resume hints at these. The edits above make some of them clearer.'],
  ['met', 'Already covered', ''],
];

export default function Check() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useApp();
  const [resumes, setResumes] = useState(null);
  const [past, setPast] = useState([]);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([api('/resumes'), api('/analyses')]).then(([r, a]) => { setResumes(r); setPast(a); }).catch((e) => setError(e.message));
  }, [id]);
  useEffect(() => {
    let live = true;
    setError('');
    if (!id) setResult(null);
    else if (result?._id !== id) api(`/analyses/${id}`).then((r) => live && setResult(r)).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const made = await api('/analyses', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
      setResult(made);
      navigate(`/check/${made._id}`);
      window.scrollTo(0, 0);
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }

  if (id && result) return <Result key={result._id} result={result} />;
  if (id) return <main>{error ? <p role="alert">{error} <Link to="/check">Check another job</Link></p> : <p>Loading…</p>}</main>;

  return (
    <main className="narrow">
      <h1>Check a job before you apply</h1>
      {resumes && !resumes.length ? (
        <p className="empty">Your resume is needed first. <Link to="/resumes">Add your resume</Link></p>
      ) : (
        <form onSubmit={submit} className="stack">
          <label>Job description
            <textarea name="jobDescription" rows={14} required minLength={80} maxLength={30000} placeholder="Paste the whole job description here, including the requirements" />
          </label>
          <label>Resume to compare
            <select name="resume" key={resumes?.length} disabled={!resumes}>{resumes?.map((r) => <option key={r._id} value={r._id}>{r.name}</option>)}</select>
          </label>
          {error && <p className="error-text" role="alert">{error}</p>}
          <div className="actions">
            <button className="primary" disabled={busy || !resumes}>{busy ? 'Comparing…' : 'Check my match'}</button>
            {busy && user.features.ai && <span className="muted" role="status">This can take up to a minute.</span>}
          </div>
        </form>
      )}
      {past.length > 0 && (
        <section>
          <h2>Earlier checks</h2>
          <ul className="past">
            {past.map((a) => (
              <li key={a._id}>
                <Link to={`/check/${a._id}`}>{[a.role, a.company].filter(Boolean).join(' at ') || 'Untitled job'}</Link>
                <span className="muted">{longDate(a.createdAt)}, {a.resumeName}</span>
                <strong>{a.score}%</strong>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

function Result({ result }) {
  const { requirements, changes } = result;
  const [doneEdits, setDoneEdits] = useState(() => new Set());
  const [owned, setOwned] = useState(() => new Set());
  const toggle = (setter) => (i) => setter((old) => { const next = new Set(old); if (!next.delete(i)) next.add(i); return next; });
  const toggleEdit = toggle(setDoneEdits);
  const toggleOwned = toggle(setOwned);

  const achieved = useMemo(() => {
    const set = new Set(owned);
    for (const i of doneEdits) for (const r of changes[i].requirements) if (requirements[r].status === 'partial') set.add(r);
    return set;
  }, [owned, doneEdits, changes, requirements]);
  const score = scoreOf(requirements, achieved);
  const gain = (reqs) => scoreOf(requirements, new Set([...achieved, ...reqs.filter((r) => requirements[r].status === 'partial')])) - score;
  const title = [result.role, result.company].filter(Boolean).join(' at ') || 'Your match';

  return (
    <main className="narrow">
      <h1>{title}</h1>
      <p className="muted">Compared with {result.resumeName} on {longDate(result.createdAt)}. <Link to="/check">Check another job</Link></p>
      <Scale start={result.score} now={score} potential={result.potentialScore} />
      {result.summary && <p className="summary">{result.summary}</p>}
      {result.notice && <p className="note">{result.notice}</p>}
      {result.engine === 'keywords' && !result.notice && (
        <p className="note">This check compares skill names only. Add an AI key (see the README) to also judge experience and get reworded lines.</p>
      )}

      {changes.length > 0 && (
        <section>
          <h2>What to change</h2>
          <p className="muted">Tick each edit as you make it. Everything here comes from what your resume already says.</p>
          <ul className="edits">
            {changes.map((c, i) => (
              <li key={i} className={doneEdits.has(i) ? 'ticked' : ''}>
                <label className="tick"><input type="checkbox" checked={doneEdits.has(i)} onChange={() => toggleEdit(i)} /><span>{c.section}</span></label>
                {gain(c.requirements) > 0 && <span className="gain">+{gain(c.requirements)} points</span>}
                {c.before && <p className="before"><span className="sr">Replace: </span>{c.before}</p>}
                <p className="after"><span className="sr">With: </span>{c.after}</p>
                <p className="muted">{c.why}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2>What the job asks for</h2>
        {GROUPS.map(([status, label, help]) => {
          const rows = requirements.map((r, i) => [r, i]).filter(([r]) => r.status === status);
          return rows.length > 0 && (
            <div key={status} className={`needs ${status}`}>
              <h3>{label} ({rows.length})</h3>
              {help && <p className="muted">{help}</p>}
              <ul>
                {rows.map(([r, i]) => (
                  <li key={i}>
                    {status === 'missing'
                      ? <label className="tick"><input type="checkbox" checked={owned.has(i)} onChange={() => toggleOwned(i)} /><span>{r.text}</span></label>
                      : <span>{r.text}</span>}
                    {r.importance === 'nice' && <span className="muted">Nice to have</span>}
                    {r.evidence && <p className="muted">{r.evidence}</p>}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>
      <SaveJob result={result} />
    </main>
  );
}

function Scale({ start, now, potential }) {
  return (
    <div className="scale">
      <p className="scale-number"><strong>{now}%</strong> {now > start ? `match, up from ${start}%` : 'match today'}</p>
      <div className="scale-bar" aria-hidden="true">
        <span className="fill" style={{ width: `${now}%` }} />
        <span className="fill start" style={{ width: `${start}%` }} />
        {potential > now && <span className="goal" style={{ left: `${potential}%` }} />}
      </div>
      <p className="muted">
        {potential > start ? `Rewording alone can take you to ${potential}%, without adding anything new.` : 'Rewording will not raise this score. Only skills you do not show yet would.'}
      </p>
    </div>
  );
}

function SaveJob({ result }) {
  const { apps, setApps, changed, say } = useApp();
  const navigate = useNavigate();
  const status = useRef('saved');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const existing = apps?.find((a) => a.analysis === result._id);

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { ...Object.fromEntries(new FormData(e.target)), status: status.current, analysis: result._id };
      const saved = await api('/applications', { method: 'POST', body });
      setApps((list) => [saved, ...(list || [])]);
      changed();
      say(status.current === 'saved' ? 'Job saved.' : 'Application added.');
      navigate('/');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  if (existing) return <p className="note">This job is in <Link to="/">your applications</Link>.</p>;
  return (
    <form className="stack save-job" onSubmit={save}>
      <h2>Keep this job</h2>
      <div className="grid">
        <label>Company<input name="company" required maxLength={120} defaultValue={result.company} /></label>
        <label>Role<input name="role" maxLength={120} defaultValue={result.role} /></label>
      </div>
      <label>Job link<input name="jobUrl" type="url" placeholder="https://" /></label>
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="actions">
        <button className="primary" disabled={busy} onClick={() => { status.current = 'saved'; }}>Save for later</button>
        <button disabled={busy} onClick={() => { status.current = 'applied'; }}>I have applied</button>
      </div>
    </form>
  );
}
