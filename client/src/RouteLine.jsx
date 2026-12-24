import { STAGES, STATUS_LABELS } from '../../shared/statuses.js';
import { shortDate } from './api.js';

/** An application drawn as a route: each stage is a stop, dated once it has been reached. */
export default function RouteLine({ app }) {
  const dates = {};
  for (const e of app.events) if (e.status) dates[e.status] ??= e.at;
  if (app.status !== 'saved') dates.applied = app.appliedAt;
  const closed = app.status === 'rejected' || app.status === 'withdrawn';
  const reached = closed
    ? Math.max(0, ...STAGES.map((s, i) => (dates[s] ? i : 0)))
    : STAGES.indexOf(app.status);

  // A closed application ends where it stopped, so later stages are not drawn as still possible.
  const stops = closed ? [...STAGES.slice(0, reached + 1), app.status] : STAGES;
  return (
    <ol className={`route ${closed ? 'closed' : ''}`}>
      {stops.map((s, i) => {
        const current = closed ? i === stops.length - 1 : i === reached;
        const done = closed || i <= reached;
        return (
          <li key={s} className={`${done ? 'done' : ''} ${current ? `current ${s}` : ''}`} aria-current={current ? 'step' : undefined}>
            <span className="stop" />
            <span className="stop-name">{STATUS_LABELS[s]}{!done && <span className="sr"> (not reached)</span>}</span>
            <span className="stop-date">{done && dates[s] ? shortDate(dates[s]) : ''}</span>
          </li>
        );
      })}
    </ol>
  );
}
