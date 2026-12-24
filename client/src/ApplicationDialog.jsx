import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { STATUS_LABELS } from '../../shared/statuses.js';
import { api, fromInputDate, inputDate, longDate } from './api.js';
import { useApp } from './App.jsx';

const VIA = { email: 'From email', manual: 'Set by you', sheet: 'From Google Sheet' };

export default function ApplicationDialog({ app, onClose }) {
  const { setApps, changed, say } = useApp();
  const ref = useRef();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const isNew = !app._id;

  useEffect(() => { ref.current.showModal(); }, []);

  async function run(action) {
    setBusy(true);
    setError('');
    try {
      await action();
      changed();
      onClose();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  function save(e) {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    // Send the date only when it was changed, so its time of day is kept.
    if (!isNew && body.appliedAt === inputDate(app.appliedAt)) delete body.appliedAt;
    else body.appliedAt = fromInputDate(body.appliedAt);
    body.needsReview = false;
    run(async () => {
      const saved = await api(isNew ? '/applications' : `/applications/${app._id}`, { method: isNew ? 'POST' : 'PATCH', body });
      setApps((list) => (isNew ? [saved, ...list] : list.map((a) => (a._id === saved._id ? saved : a))));
      say(isNew ? 'Application added.' : 'Changes saved.');
    });
  }

  const remove = () => run(async () => {
    await api(`/applications/${app._id}`, { method: 'DELETE' });
    setApps((list) => list.filter((a) => a._id !== app._id));
    say('Application deleted.');
  });

  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => e.target === ref.current && ref.current.close()} aria-labelledby="dialog-title">
      <form onSubmit={save} className="stack">
        <h2 id="dialog-title">{isNew ? 'Add application' : app.company}</h2>
        {app.needsReview && <p className="note">Some details in the email were unclear. Fix anything that is wrong, then save.</p>}
        <div className="grid">
          <label>Company<input name="company" required maxLength={120} defaultValue={app.company} autoFocus={isNew} /></label>
          <label>Role<input name="role" maxLength={120} defaultValue={app.role} /></label>
          <label>Status
            <select name="status" defaultValue={app.status || 'applied'}>
              {Object.entries(STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label>Applied on<input type="date" name="appliedAt" required defaultValue={inputDate(app.appliedAt || new Date())} /></label>
          <label>Location<input name="location" maxLength={120} defaultValue={app.location} /></label>
          <label>Where you applied<input name="source" maxLength={60} placeholder="LinkedIn, Naukri, referral" defaultValue={app.source} /></label>
        </div>
        <label>Job link<input type="url" name="jobUrl" placeholder="https://" defaultValue={app.jobUrl} /></label>
        <label>Notes<textarea name="notes" rows={3} maxLength={5000} defaultValue={app.notes} /></label>

        {!isNew && (
          <section>
            <h3>History</h3>
            <ul className="history">
              {[...app.events].reverse().map((e, i) => (
                <li key={i}>
                  <span>{longDate(e.at)}</span>
                  <div><strong>{STATUS_LABELS[e.status]}</strong><p className="muted">{e.subject || VIA[e.via]}</p></div>
                </li>
              ))}
            </ul>
            {(app.analysis || app.jobUrl) && (
              <p className="inline-links">
                {app.analysis && <Link to={`/check/${app.analysis}`}>See the resume match</Link>}
                {app.jobUrl && <a href={app.jobUrl} target="_blank" rel="noreferrer">Open the job page</a>}
              </p>
            )}
          </section>
        )}

        {error && <p className="error-text" role="alert">{error}</p>}
        <div className="actions">
          <button className="primary" disabled={busy}>{isNew ? 'Add application' : 'Save changes'}</button>
          <button type="button" onClick={() => ref.current.close()}>Cancel</button>
          {!isNew && (confirming
            ? <button type="button" className="danger end" disabled={busy} onClick={remove}>Delete for good</button>
            : <button type="button" className="link danger-link end" onClick={() => setConfirming(true)}>Delete</button>)}
        </div>
      </form>
    </dialog>
  );
}
