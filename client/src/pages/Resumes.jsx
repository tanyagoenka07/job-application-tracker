import { useEffect, useRef, useState } from 'react';
import { api, longDate } from '../api.js';
import { useApp } from '../App.jsx';

export default function Resumes() {
  const { say } = useApp();
  const [resumes, setResumes] = useState(null);
  const [editing, setEditing] = useState(null); // a resume id, or 'new'
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef();

  const load = () => api('/resumes').then(setResumes).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  async function run(action, message) {
    setError('');
    setBusy(true);
    try {
      await action();
      await load();
      setEditing(null);
      say(message);
    } catch (err) {
      setError(err.message);
    }
    setBusy(false);
  }
  const upload = (e) => {
    const chosen = e.target.files[0];
    e.target.value = '';
    if (chosen) run(() => api(`/resumes/upload?name=${encodeURIComponent(chosen.name)}`, { method: 'POST', file: chosen }), 'Resume added. Check that the text was read correctly.');
  };
  const save = (id) => (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    run(() => (id === 'new' ? api('/resumes', { method: 'POST', body }) : api(`/resumes/${id}`, { method: 'PATCH', body })), 'Resume saved.');
  };
  const form = (r) => (
    <form className="stack" onSubmit={save(r._id || 'new')}>
      <label>Name<input name="name" required maxLength={80} defaultValue={r.name} placeholder="Backend resume" /></label>
      <label>Resume text<textarea name="text" required minLength={100} rows={16} defaultValue={r.text} /></label>
      <div className="actions"><button className="primary" disabled={busy}>Save resume</button><button type="button" onClick={() => setEditing(null)}>Cancel</button></div>
    </form>
  );

  return (
    <main className="narrow">
      <div className="page-head">
        <div><h1>Resumes</h1><p className="muted">Keep one for each kind of role, then choose which to compare when you check a job.</p></div>
        <div className="actions">
          <button className="primary" disabled={busy} onClick={() => file.current.click()}>{busy ? 'Working…' : 'Upload PDF or Word'}</button>
          <button onClick={() => setEditing('new')}>Paste text</button>
          <input ref={file} type="file" hidden accept=".pdf,.docx" onChange={upload} aria-label="Resume file" />
        </div>
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
      {editing === 'new' && form({})}
      <ul className="resumes">
        {resumes?.map((r) => (
          <li key={r._id}>
            {editing === r._id ? form(r) : (
              <>
                <div><h2>{r.name}</h2><p className="muted">{r.isDefault ? 'Used first when you check a job' : `Updated ${longDate(r.updatedAt)}`}</p></div>
                <div className="actions">
                  <button onClick={() => setEditing(r._id)}>View and edit</button>
                  {!r.isDefault && <button disabled={busy} onClick={() => run(() => api(`/resumes/${r._id}`, { method: 'PATCH', body: { isDefault: true } }), `${r.name} is now used first.`)}>Use first</button>}
                  <button className="link danger-link" disabled={busy} onClick={() => run(() => api(`/resumes/${r._id}`, { method: 'DELETE' }), 'Resume deleted.')}>Delete</button>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
      {resumes && !resumes.length && editing !== 'new' && <p className="empty">Upload the resume you send most often. Only its text is stored.</p>}
    </main>
  );
}
