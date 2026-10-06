// Small shared helpers (no DOM side effects).

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escape text before putting it inside an HTML string. Every dynamic value goes through this. */
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

/** Only allow https image URLs (RAWG serves images over https). */
export function safeImg(url) {
  return typeof url === 'string' && /^https:\/\//i.test(url) ? url : '';
}

/** Only allow http(s) links for external destinations. */
export function safeHref(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
}

/** Accept only same-site relative paths for post-login redirects (prevents open redirects). */
export function safeNext(next) {
  if (typeof next !== 'string') return '';
  if (!next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return '';
  return next;
}

export function debounce(fn, wait = 300) {
  let timer;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
  wrapped.cancel = () => clearTimeout(timer);
  return wrapped;
}

export function releaseYear(game) {
  if (game.released) return game.released.slice(0, 4);
  return game.tba ? 'TBA' : 'Unreleased';
}

export function formatDate(iso) {
  if (!iso) return 'Unknown';
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function formatDateTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatPlaytime(hours) {
  if (!hours) return '';
  return `${hours} hr${hours === 1 ? '' : 's'}`;
}

export function formatNumber(n) {
  return Number(n || 0).toLocaleString('en-US');
}

export function getParams() {
  return new URLSearchParams(window.location.search);
}

export function loginUrl(next) {
  const target = next ?? window.location.pathname + window.location.search;
  return `/pages/login.html?next=${encodeURIComponent(target)}`;
}

export function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

export function emailLooksValid(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

/** Returns an error message, or '' when the password is acceptable. */
export function passwordProblem(password) {
  if (password.length < 8) return 'Use at least 8 characters.';
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'Include at least one letter and one number.';
  return '';
}
