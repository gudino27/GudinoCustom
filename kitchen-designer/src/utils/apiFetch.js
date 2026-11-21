// The website's login lives in an HttpOnly cookie the server sets, so page code
// never sees the token. Components still pass `token` around and send
// "Authorization: Bearer <token>"; for a cookie session that token is this
// placeholder. Every request to our API carries the cookie, and the placeholder
// header is dropped so the server reads the cookie instead.
export const COOKIE_SESSION = 'cookie-session';

const API_BASE = process.env.REACT_APP_API_URL || 'https://api.gudinocustom.com';
const PLACEHOLDERS = new Set([`Bearer ${COOKIE_SESSION}`, 'Bearer null', 'Bearer undefined', 'Bearer ']);

export function installApiFetch() {
  if (typeof window === 'undefined' || window.fetch.__apiFetch) return;
  const originalFetch = window.fetch.bind(window);

  const apiFetch = (input, init = {}) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
    if (!url || !url.startsWith(API_BASE)) return originalFetch(input, init);

    const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
    if (PLACEHOLDERS.has(headers.get('Authorization') || '')) headers.delete('Authorization');
    return originalFetch(input, { ...init, headers, credentials: 'include' });
  };
  apiFetch.__apiFetch = true;
  window.fetch = apiFetch;
}
