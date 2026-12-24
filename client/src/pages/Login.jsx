import { useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../App.jsx';
import RouteLine from '../RouteLine.jsx';

const day = 86_400_000;
const at = (d) => new Date(Date.now() - d * day);
const EXAMPLE = {
  status: 'interview', appliedAt: at(12),
  events: [{ status: 'applied', at: at(12) }, { status: 'assessment', at: at(8) }, { status: 'interview', at: at(2) }],
};

export default function Login() {
  const { setUser } = useApp();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = Object.fromEntries(new FormData(e.target));
      setUser(await api(creating ? '/auth/register' : '/auth/login', { method: 'POST', body }));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <section className="login-intro">
        <h1>Know where every job application stands</h1>
        <p>Your inbox already has the answers. This tracker reads the confirmations, test links and interview invitations, and keeps them in one place.</p>
        <div className="login-example" aria-hidden="true"><RouteLine app={EXAMPLE} /></div>
      </section>
      <form onSubmit={submit} className="stack">
        <h2>{creating ? 'Create your account' : 'Log in'}</h2>
        {creating && <label>Name<input name="name" autoComplete="name" maxLength={80} /></label>}
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Password
          <input name="password" type="password" required minLength={creating ? 8 : undefined} autoComplete={creating ? 'new-password' : 'current-password'} />
          {creating && <small>At least 8 characters</small>}
        </label>
        {error && <p className="error-text" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{creating ? 'Create account' : 'Log in'}</button>
        <button type="button" className="link" onClick={() => { setCreating(!creating); setError(''); }}>
          {creating ? 'I already have an account' : 'Create a new account'}
        </button>
      </form>
    </main>
  );
}
