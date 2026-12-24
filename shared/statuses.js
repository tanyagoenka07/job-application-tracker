/** The stages an application moves through, in order. Used by the server and the client. */
export const STAGES = ['applied', 'assessment', 'interview', 'offer'];
export const CLOSED = ['rejected', 'withdrawn'];
export const STATUSES = ['saved', ...STAGES, ...CLOSED];

export const STATUS_LABELS = {
  saved: 'Saved',
  applied: 'Applied',
  assessment: 'Assessment',
  interview: 'Interview',
  offer: 'Offer',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
};

/** Whether an email about `next` should move an application that is at `current`. Never moves backwards. */
export function shouldAdvance(current, next) {
  if (current === next || !next) return false;
  if (current === 'withdrawn') return false;
  if (next === 'rejected') return true;
  if (current === 'rejected') return ['assessment', 'interview', 'offer'].includes(next);
  return STATUSES.indexOf(next) > STATUSES.indexOf(current);
}
