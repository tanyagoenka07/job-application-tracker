import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api, timeAgo } from '../api.js';
import { useApp } from '../App.jsx';

export default function Settings() {
  const { user, setUser, setApps, sync, syncing, say } = useApp();
  const [params, setParams] = useSearchParams();
  const [message, setMessage] = useState('');
  const [deleting, setDeleting] = useState(false);
  const { google, sheet, emailSync, features } = user;

  useEffect(() => {
    if (params.get('google')) setMessage(params.get('google'));
    if (params.get('connected')) sync();
    if (params.size) setParams({}, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const run = (action) => async () => {
    setMessage('');
    try { await action(); } catch (err) { setMessage(err.message); }
  };
  const connect = run(async () => { window.location.assign((await api('/google/connect', { method: 'POST' })).url); });
  const disconnect = run(async () => { setUser(await api('/google/disconnect', { method: 'POST' })); say('Google disconnected.'); });
  const logout = run(async () => { await api('/auth/logout', { method: 'POST' }); setApps(null); setUser(null); });
  const erase = run(async () => { await api('/me', { method: 'DELETE' }); setApps(null); setUser(null); });

  return (
    <main className="narrow settings">
      <h1>Settings</h1>
      {message && <p className="note" role="alert">{message}</p>}
      <section>
        <h2>Gmail and Google Sheet</h2>
        {!features.google ? (
          <p>Google is not set up on this server yet. Follow “Connect Google” in the README, then restart the app.</p>
        ) : google && !google.needsReconnect ? (
          <>
            <dl>
              <dt>Account</dt><dd>{google.email}</dd>
              <dt>Email</dt><dd>{emailSync.error || `Checked ${timeAgo(emailSync.lastAt)}`}</dd>
              <dt>Sheet</dt><dd>{sheet?.error || (sheet ? <><a href={sheet.url} target="_blank" rel="noreferrer">Open your Google Sheet</a>, saved {timeAgo(sheet.lastAt)}</> : 'Created on the first sync')}</dd>
            </dl>
            <p className="muted">You can edit the sheet directly. Your changes, and any rows you add, come back here on the next sync. To delete an application, delete it here.</p>
            <div className="actions">
              <button className="primary" disabled={syncing} onClick={() => sync()}>{syncing ? 'Syncing…' : 'Sync now'}</button>
              <button onClick={disconnect}>Disconnect Google</button>
            </div>
          </>
        ) : (
          <>
            <p>{google ? 'Google access has expired. Connect again to continue; nothing is lost.' : 'Connect the Gmail account you apply with. Applications from the last 90 days are added, and a Google Sheet backup is created.'}</p>
            <p className="muted">The app can read email but never send or delete it. In Drive, it can only open the sheet it creates.</p>
            <div className="actions"><button className="primary" onClick={connect}>{google ? 'Reconnect Google' : 'Connect Google'}</button></div>
          </>
        )}
      </section>
      <section>
        <h2>Resume matching</h2>
        <p>{features.ai ? 'AI matching is on. Resume and job text, and job emails that are hard to read, are sent to the Claude API.' : 'Keyword matching is on. It compares skill names and stays on this server. The README shows how to turn on AI matching.'}</p>
      </section>
      <section>
        <h2>Your data</h2>
        <div className="actions">
          <a className="button" href="/api/applications.csv" download>Download for Excel</a>
          <button onClick={logout}>Log out</button>
          {deleting ? <button className="danger" onClick={erase}>Delete my account and all data</button> : <button className="link danger-link" onClick={() => setDeleting(true)}>Delete account</button>}
        </div>
        {deleting && <p className="muted">This removes everything here for good. Your Google Sheet stays in your Drive.</p>}
        <p className="muted">Logged in as {user.email}</p>
      </section>
    </main>
  );
}
