import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Navigate, NavLink, Route, Routes } from 'react-router';
import { api } from './api.js';
import Check from './pages/Check.jsx';
import Login from './pages/Login.jsx';
import Resumes from './pages/Resumes.jsx';
import Settings from './pages/Settings.jsx';
import Tracker from './pages/Tracker.jsx';

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);
const STALE_MS = 10 * 60_000;

export default function App() {
  const [user, setUser] = useState(undefined);
  const [apps, setApps] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState(null);
  const [failed, setFailed] = useState('');
  const sheetTimer = useRef();
  const toastTimer = useRef();

  const say = useCallback((text, isError = false) => {
    clearTimeout(toastTimer.current);
    setToast({ text, isError });
    toastTimer.current = setTimeout(() => setToast(null), isError ? 8000 : 4000);
  }, []);

  const loadApps = useCallback(() => api('/applications').then(setApps), []);

  const sync = useCallback(async ({ quiet = false, email = true } = {}) => {
    if (email) setSyncing(true);
    try {
      const { result, user: fresh } = await api('/sync', { method: 'POST', body: { email } });
      setUser(fresh);
      const { created = 0, updated = 0 } = result.email || {};
      const sheet = result.sheet || {};
      if (created || updated || sheet.imported || sheet.edited) await loadApps();
      const error = result.error || result.email?.error || result.sheet?.error;
      if (error) { if (!quiet) say(error, true); return; }
      if (sheet.rejected) say(`${sheet.rejected} sheet ${sheet.rejected === 1 ? 'cell was' : 'cells were'} not understood and put back.`, true);
      else if (created || updated) say(`${created} new, ${updated} updated from your email.`);
      else if (sheet.imported || sheet.edited) say('Changes from your Google Sheet were added.');
      else if (!quiet) say(result.busy ? 'A sync is already running.' : 'Everything is up to date.');
    } catch (err) {
      if (!quiet) say(err.message, true);
    } finally {
      if (email) setSyncing(false);
    }
  }, [loadApps, say]);

  const load = useCallback(() => {
    setFailed('');
    api('/me').then(setUser).catch((err) => (err.status === 401 ? setUser(null) : setFailed(err.message)));
  }, []);
  useEffect(load, [load]);

  useEffect(() => {
    const out = () => { setUser(null); setApps(null); };
    window.addEventListener('logged-out', out);
    return () => window.removeEventListener('logged-out', out);
  }, []);

  const email = user?.email;
  useEffect(() => {
    if (!email) return;
    loadApps().catch((err) => say(err.message, true));
    const connected = user.google && !user.google.needsReconnect;
    if (connected && Date.now() - new Date(user.emailSync.lastAt || 0) > STALE_MS) sync({ quiet: true });
    // Runs once per login, not on every change to the user.
  }, [email]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Call after any change, so the Google Sheet follows a few seconds later. */
  const changed = useCallback(() => {
    if (!user?.google || user.google.needsReconnect) return;
    clearTimeout(sheetTimer.current);
    sheetTimer.current = setTimeout(() => sync({ quiet: true, email: false }), 2500);
  }, [user, sync]);

  if (failed) return <main className="center"><p>{failed}</p><button onClick={load}>Try again</button></main>;
  if (user === undefined) return <main className="center" aria-busy="true"><p>Loading…</p></main>;

  const value = { user, setUser, apps, setApps, loadApps, changed, sync, syncing, say };
  return (
    <Ctx value={value}>
      {user ? (
        <>
          <header className="top">
            <nav aria-label="Main">
              <NavLink to="/" end>Applications</NavLink>
              <NavLink to="/check">Check a job</NavLink>
              <NavLink to="/resumes">Resumes</NavLink>
              <NavLink to="/settings">Settings</NavLink>
            </nav>
          </header>
          {user.google?.needsReconnect && (
            <p className="banner">Google access has expired, so new emails are not being read. <NavLink to="/settings">Reconnect in Settings</NavLink></p>
          )}
          <Routes>
            <Route path="/" element={<Tracker />} />
            <Route path="/check/:id?" element={<Check />} />
            <Route path="/resumes" element={<Resumes />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </>
      ) : <Login />}
      <div className="toast-area" role="status">{toast && <p className={toast.isError ? 'toast error' : 'toast'}>{toast.text}</p>}</div>
    </Ctx>
  );
}
