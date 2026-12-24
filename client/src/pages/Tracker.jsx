import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { CLOSED } from '../../../shared/statuses.js';
import { daysSince, timeAgo } from '../api.js';
import { useApp } from '../App.jsx';
import ApplicationDialog from '../ApplicationDialog.jsx';
import RouteLine from '../RouteLine.jsx';

const QUIET_DAYS = 14;
const lastMove = (a) => a.events.at(-1)?.at || a.appliedAt;
const isOpen = (a) => ['applied', 'assessment', 'interview'].includes(a.status);
const isQuiet = (a) => isOpen(a) && daysSince(lastMove(a)) >= QUIET_DAYS;

const FILTERS = [
  ['all', 'All', () => true],
  ['open', 'In progress', isOpen],
  ['quiet', 'Gone quiet', isQuiet],
  ['saved', 'Saved', (a) => a.status === 'saved'],
  ['offer', 'Offers', (a) => a.status === 'offer'],
  ['closed', 'Closed', (a) => CLOSED.includes(a.status)],
];

function headline(apps) {
  const talking = apps.filter((a) => a.status === 'interview' || a.status === 'assessment').length;
  const offers = apps.filter((a) => a.status === 'offer').length;
  const sent = apps.filter((a) => a.status !== 'saved').length;
  const parts = [`${sent} ${sent === 1 ? 'application' : 'applications'} sent`];
  if (talking) parts.push(`${talking} at a test or interview`);
  if (offers) parts.push(`${offers} ${offers === 1 ? 'offer' : 'offers'}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
}

export default function Tracker() {
  const { user, apps, sync, syncing } = useApp();
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(null); // an application, or {} for a new one

  const visible = useMemo(() => {
    const test = FILTERS.find(([id]) => id === filter)[2];
    const q = search.trim().toLowerCase();
    return (apps || []).filter((a) => test(a) && (!q || `${a.company} ${a.role} ${a.location} ${a.source}`.toLowerCase().includes(q)))
      .sort((a, b) => b.needsReview - a.needsReview || new Date(lastMove(b)) - new Date(lastMove(a)));
  }, [apps, filter, search]);

  if (!apps) return <main aria-busy="true"><p>Loading your applications…</p></main>;
  const connected = user.google && !user.google.needsReconnect;

  return (
    <main>
      <div className="page-head">
        <div>
          <h1>{apps.length ? headline(apps) : 'No applications yet'}</h1>
          <p className="muted">
            {connected ? `Email last checked ${timeAgo(user.emailSync.lastAt)}` : <><Link to="/settings">Connect Gmail</Link> to fill this list automatically</>}
          </p>
        </div>
        <div className="actions">
          {connected && <button onClick={() => sync()} disabled={syncing}>{syncing ? 'Checking email…' : 'Check email now'}</button>}
          <button className="primary" onClick={() => setOpen({})}>Add application</button>
        </div>
      </div>

      {apps.length > 0 ? (
        <>
          <div className="filters">
            <div className="tabs" role="group" aria-label="Filter applications">
              {FILTERS.map(([id, label, test]) => {
                const count = apps.filter(test).length;
                return (id === 'all' || count > 0 || id === filter) && (
                  <button key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label} <span>{count}</span></button>
                );
              })}
            </div>
            <input type="search" aria-label="Search by company, role or place" placeholder="Search company or role" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <ul className="apps">
            {visible.map((a) => (
              <li key={a._id}>
                <div className="app-name">
                  <button className="row-button" onClick={() => setOpen(a)}>{a.company}</button>
                  <p>{a.role || 'Role not given'}</p>
                  {a.needsReview ? <p className="flag">Check the details</p>
                    : a.status === 'saved' ? <p className="quiet">Saved, not applied yet</p>
                    : isQuiet(a) ? <p className="quiet">No news for {daysSince(lastMove(a))} days</p>
                      : <p className="muted">{[a.location, a.source].filter(Boolean).join(', ')}</p>}
                </div>
                <RouteLine app={a} />
                <p className="app-score">{a.score != null && <><strong>{a.score}%</strong> match</>}</p>
              </li>
            ))}
          </ul>
          {!visible.length && <p className="empty">Nothing matches this filter. <button className="link" onClick={() => { setFilter('all'); setSearch(''); }}>Show all applications</button></p>}
        </>
      ) : (
        <div className="empty">
          <p>There are three ways to start:</p>
          <ul>
            <li><Link to="/settings">Connect Gmail</Link>, and confirmations from the last 90 days are added for you.</li>
            <li><Link to="/check">Check a job</Link> against your resume before you apply, then save it here.</li>
            <li><button className="link" onClick={() => setOpen({})}>Add an application</button> yourself.</li>
          </ul>
        </div>
      )}
      {open && <ApplicationDialog app={open} onClose={() => setOpen(null)} />}
    </main>
  );
}
