// Who may connect, and what browsers are told about the page.
export const MAX_PER_VISITOR = 24; // a whole family shares one home address, so this is generous
const PRIVATE = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|::1$|f[cd][0-9a-f]{2}:|fe80:)/i;

// The visitor's internet address, or null when it can't be told apart (straight from this computer or the home network).
// The headers count only when they come from a proxy next to the game, such as Cloudflare Tunnel, because anyone else could make them up.
export function visitor(req) {
  const peer = (req.socket.remoteAddress || '').replace(/^::ffff:/i, ''); let ip = peer;
  if (PRIVATE.test(peer)) ip = String(req.headers['cf-connecting-ip'] || (req.headers['x-forwarded-for'] || '').split(',').pop() || '').trim().replace(/^::ffff:/i, '');
  if (!ip || PRIVATE.test(ip)) return null;
  if (!ip.includes(':')) return ip.slice(0, 45);
  const [a, b] = ip.toLowerCase().split('::'), h = a ? a.split(':') : [], t = b ? b.split(':') : []; // one home gets a whole /64 of the newer addresses
  return (b === undefined ? h : [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t]).slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':');
}

// Browsers always say which website a connection comes from. Only the game's own page may connect.
export function ownPage(req) {
  const from = req.headers.origin; if (from === undefined) return !['cross-site', 'same-site'].includes(req.headers['sec-fetch-site']);
  if (req.headers['sec-fetch-site'] === 'same-origin') return true;
  let host; try { host = new URL(from).host; } catch { return false; }
  return !!host && [req.headers.host, req.headers['x-forwarded-host']].some((h) => h && h.toLowerCase() === host);
}

export const FILE_HEAD = { 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-origin' };
export function pageHead(req) {
  const host = /^[\w.:[\]-]+$/.test(req.headers.host || '') ? ` ws://${req.headers.host} wss://${req.headers.host}` : ''; // older Safari needs the address spelled out
  return { ...FILE_HEAD, 'x-frame-options': 'DENY', 'referrer-policy': 'same-origin', 'cross-origin-opener-policy': 'same-origin', 'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    ...(req.headers['x-forwarded-proto'] === 'https' ? { 'strict-transport-security': 'max-age=15552000' } : {}),
    // Only the game's own files may run. Cloudflare's visitor counter is allowed because Cloudflare can add it to pages by itself.
    'content-security-policy': `default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; connect-src 'self'${host} https://cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'` };
}
