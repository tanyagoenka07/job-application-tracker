export async function api(path, { method = 'GET', body, file } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: file ? { 'content-type': 'application/octet-stream' } : body ? { 'content-type': 'application/json' } : {},
      body: file || (body && JSON.stringify(body)),
    });
  } catch {
    throw new Error('The server is not reachable. Check that the app is still running.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    if (res.status === 401 && !path.startsWith('/auth')) window.dispatchEvent(new Event('logged-out'));
    throw Object.assign(new Error(data?.error || 'The server did not answer properly. Try again.'), { status: res.status });
  }
  return data;
}

const DAY = 86_400_000;
export const daysSince = (date) => Math.max(0, Math.floor((Date.now() - new Date(date)) / DAY));
export const shortDate = (date) => new Date(date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
export const longDate = (date) => new Date(date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
export const inputDate = (date) => new Date(date).toLocaleDateString('en-CA');
/** Midday local time, so the date does not shift between time zones. */
export const fromInputDate = (value) => new Date(`${value}T12:00:00`).toISOString();
export function timeAgo(date) {
  if (!date) return 'never';
  const minutes = Math.round((Date.now() - new Date(date)) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`;
  return longDate(date);
}
