// Cosmic Crew server: serves the game's files and passes messages between players.
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { createReadStream, promises as fsp, statSync, mkdirSync, readFileSync, readdirSync, chownSync, accessSync, constants } from 'node:fs';
import { createGzip } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { Backups } from './backups.js';
import { FILE_HEAD, MAX_PER_VISITOR, ownPage, pageHead, visitor } from './guard.js';
import { CRYSTALS, FRIENDS, NAME_A, NAME_B, COLORS, SHIPS, PICTURES, MAX_CREW } from '../public/js/world.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json' };
const VERSION = JSON.parse(readFileSync(path.join(PUBLIC, '..', 'package.json'), 'utf8')).version;
// The page loads its files from /v-<fingerprint>/..., which changes whenever any file does. Services such as
// Cloudflare tell browsers to keep files for hours, and this makes updates show up right away anyway.
const BUILD = (() => {
  const h = createHash('sha1');
  for (const f of readdirSync(PUBLIC, { recursive: true }).map(String).sort()) { const p = path.join(PUBLIC, f); if (statSync(p).isFile()) h.update(f).update(readFileSync(p)); }
  return h.digest('hex').slice(0, 10);
})();
const PAGE = readFileSync(path.join(PUBLIC, 'index.html'), 'utf8').replace(/(href|src)="(?=(js|fonts)\/|style\.css)/g, `$1="v-${BUILD}/`);
const STATE_LEN = 18, MAX_CONNECTIONS = 300;
// A player connected with ordinary web requests, for proxies that don't pass WebSockets on.
// It has the same shape as a WebSocket, so the rest of the server doesn't care which one it is.
class Stream extends EventEmitter {
  constructor(res) {
    super(); this.res = res; this.readyState = 1; this.key = randomBytes(18).toString('base64url');
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' });
    res.write(`event: key\ndata: ${this.key}\n\n`);
    res.on('close', () => { this.readyState = 3; this.emit('close'); }); res.on('error', () => {});
  }
  get bufferedAmount() { return this.res.writableLength; }
  send(text) { this.res.write(`data: ${text}\n\n`); }
  close() { this.res.end(); }
  terminate() { this.res.destroy(); }
}
const CODE = new RegExp(`^[0-${PICTURES.length - 1}]{4}$`);
const isInt = (v, n) => Number.isInteger(v) && v >= 0 && v < n;

export function startServer({ port = 8080, dataDir = './data', tickMs = 66, choreMs = 2000 } = {}) {
  mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, 'crews.json');

  // ---- crews ----
  const crews = new Map(); // code -> { crystals:Set, friends:Set, epoch, seen, players:Map }
  const makeCrew = (d = {}) => ({
    crystals: new Set((d.crystals || []).filter((i) => isInt(i, CRYSTALS))),
    friends: new Set((d.friends || []).filter((i) => isInt(i, FRIENDS.length))),
    epoch: d.epoch || 1, seen: d.seen || Date.now(), players: new Map(),
  });
  try {
    for (const [code, d] of Object.entries(JSON.parse(readFileSync(file, 'utf8')))) crews.set(code, makeCrew(d));
  } catch (e) {
    if (e.code !== 'ENOENT') { // keep a damaged save for a person to look at, and start fresh
      console.error('Could not read saved crews:', e.message);
      fsp.rename(file, file + '.damaged-' + Date.now()).catch(() => {});
    }
  }
  const backups = new Backups(dataDir), plain = (c) => ({ crystals: [...c.crystals], friends: [...c.friends] });
  const backUp = () => backups.daily(Object.fromEntries([...crews].map(([k, c]) => [k, plain(c)])));
  // server/restore.js leaves a note in the save folder. The crew gets those finds back on top of what it has now.
  const asked = path.join(dataDir, 'restore.json');
  async function restore() {
    let d; try { d = JSON.parse(await fsp.readFile(asked, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') await fsp.rm(asked, { force: true }).catch(() => {}); return; }
    if (CODE.test(d?.code)) {
      const old = makeCrew(d); let c = crews.get(d.code); if (!c) crews.set(d.code, c = makeCrew());
      for (const i of old.crystals) c.crystals.add(i); for (const i of old.friends) c.friends.add(i); await writeNow();
      for (const p of c.players.values()) p.ws.close(); // they reconnect by themselves and see everything again
      console.log(`Brought back ${old.crystals.size} stars and ${old.friends.size} friends.`);
    }
    await fsp.rm(asked, { force: true }).catch(() => {});
  }
  let saveTimer = null, saving = Promise.resolve(), saveError = null;
  const writeNow = () => {
    clearTimeout(saveTimer); saveTimer = null;
    const out = {};
    for (const [code, c] of crews) if (c.crystals.size || c.friends.size || c.epoch > 1)
      out[code] = { crystals: [...c.crystals], friends: [...c.friends], epoch: c.epoch, seen: c.seen };
    saving = saving.then(async () => {
      await fsp.writeFile(file + '.tmp', JSON.stringify(out));
      await fsp.rename(file + '.tmp', file);
      if (saveError) console.log('Saving works again.');
      saveError = null;
    }).catch((e) => { // nothing is lost while the server runs, so say it once and keep trying
      if (!saveError) console.error(`Could not save crews: ${e.message}\nProgress is only in memory until this is fixed. Trying again every 30 seconds.`);
      saveError = e.code || 'error';
      if (!saveTimer && !closed) { saveTimer = setTimeout(writeNow, 30000); saveTimer.unref(); }
    });
    return saving;
  };
  let closed = false;
  const save = () => { if (saveError) { clearTimeout(saveTimer); saveTimer = null; } if (!saveTimer) saveTimer = setTimeout(writeNow, 1500); };

  // ---- files ----
  const server = http.createServer((req, res) => {
    let p;
    try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
    if (p.endsWith('/live')) { live(req, res); return; }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
    if (p === '/health') {
      let players = 0; for (const c of crews.values()) players += c.players.size;
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, version: VERSION, players, saving: !saveError }));
      return;
    }
    if (p.endsWith('/') || p.endsWith('/index.html')) {
      res.writeHead(200, { 'content-type': TYPES['.html'], 'cache-control': 'no-store', ...pageHead(req) }).end(req.method === 'HEAD' ? undefined : PAGE); return;
    }
    p = p.replace(/^\/v-[0-9a-f]+(?=\/)/, '');
    const full = path.join(PUBLIC, path.normalize(p));
    let st;
    try { if (!full.startsWith(PUBLIC + path.sep)) throw 0; st = statSync(full); if (!st.isFile()) throw 0; } catch {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found'); return;
    }
    const ext = path.extname(full);
    const etag = '"' + createHash('sha1').update(st.size + '-' + st.mtimeMs).digest('hex').slice(0, 16) + '"';
    const head = { 'content-type': TYPES[ext] || 'application/octet-stream', etag, 'cache-control': 'no-cache', ...FILE_HEAD, vary: 'accept-encoding' };
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, head).end(); return; }
    const gz = /\bgzip\b/.test(req.headers['accept-encoding'] || '') && /\.(js|css|html|svg)$/.test(ext);
    if (gz) head['content-encoding'] = 'gzip'; else head['content-length'] = st.size;
    res.writeHead(200, head);
    if (req.method === 'HEAD') { res.end(); return; }
    const src = createReadStream(full).on('error', () => res.destroy());
    if (gz) src.pipe(createGzip()).pipe(res); else src.pipe(res);
  });

  // ---- players ----
  const streams = new Map(); // key -> Stream
  const open = new Map(); // visitor -> how many connections
  const mayConnect = (req) => (!ownPage(req) ? 403 : wss.clients.size + streams.size >= MAX_CONNECTIONS ? 503 : (open.get(visitor(req)) || 0) >= MAX_PER_VISITOR ? 429 : 0);
  function tally(req, ws) { const v = visitor(req); if (!v) return; open.set(v, (open.get(v) || 0) + 1); ws.on('close', () => { const n = open.get(v) - 1; if (n > 0) open.set(v, n); else open.delete(v); }); }
  function live(req, res) {
    if (req.method === 'GET') {
      const no = mayConnect(req); if (no) { res.writeHead(no).end(); return; }
      const s = new Stream(res); streams.set(s.key, s); s.on('close', () => streams.delete(s.key)); tally(req, s); connect(s); return;
    }
    const s = req.method === 'POST' && ownPage(req) && streams.get(new URL(req.url, 'http://x').searchParams.get('k'));
    if (!s) { res.writeHead(req.method === 'POST' ? 410 : 405).end(); req.resume(); return; }
    let body = '';
    req.setEncoding('utf8').on('error', () => {}).on('data', (d) => { body += d; if (body.length > 32768) req.destroy(); }).on('end', () => {
      let list; try { list = JSON.parse(body); } catch { /* ignored below */ }
      if (Array.isArray(list)) for (const m of list.slice(0, 20)) s.emit('message', JSON.stringify(m));
      res.writeHead(204).end();
    });
  }
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  server.on('upgrade', (req, sock, head) => {
    sock.on('error', () => {});
    const no = /\/ws$/.test(req.url.split('?')[0]) ? mayConnect(req) : 404;
    if (no) { sock.end(`HTTP/1.1 ${no} ${http.STATUS_CODES[no]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); return; }
    wss.handleUpgrade(req, sock, head, (ws) => { tally(req, ws); connect(ws); });
  });
  const send = (ws, m) => { if (ws.readyState === 1 && ws.bufferedAmount < 262144) ws.send(typeof m === 'string' ? m : JSON.stringify(m)); };
  const cast = (crew, m, not) => { const s = JSON.stringify(m); for (const p of crew.players.values()) if (p !== not) send(p.ws, s); };
  let nextId = 1;

  function connect(ws) {
    let me = null, crew = null, budget = { move: 60, other: 80 }, last = Date.now();
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {});
    const joinBy = setTimeout(() => { if (!me) ws.close(); }, 10000);
    ws.on('message', (raw) => {
      const now = Date.now(), gap = now - last; last = now;
      // movement and everything else have separate limits, so a burst of movement can never drop a found crystal
      budget.move = Math.min(60, budget.move + gap * 0.04); budget.other = Math.min(80, budget.other + gap * 0.02);
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (--budget[m.t === 's' ? 'move' : 'other'] < 0) { budget[m.t === 's' ? 'move' : 'other'] = 0; return; }
      if (!me) {
        if (m.t !== 'join' || typeof m.crew !== 'string' || !CODE.test(m.crew)) return;
        let c = crews.get(m.crew);
        if (!c) crews.set(m.crew, c = makeCrew());
        if (c.players.size >= MAX_CREW) { send(ws, { t: 'full' }); ws.close(); return; }
        clearTimeout(joinBy);
        crew = c; crew.seen = now;
        me = { id: nextId++, ws, a: isInt(m.a, NAME_A.length) ? m.a : 0, b: isInt(m.b, NAME_B.length) ? m.b : 0, c: isInt(m.c, COLORS.length) ? m.c : 0, h: isInt(m.h, SHIPS.length) ? m.h : 0, s: null };
        // someone reconnecting brings back anything they found while the connection was down
        if (m.epoch === crew.epoch) {
          for (const i of Array.isArray(m.crystals) ? m.crystals : []) if (isInt(i, CRYSTALS) && !crew.crystals.has(i)) { crew.crystals.add(i); cast(crew, { t: 'got', i, by: me.id }); save(); }
          for (const i of Array.isArray(m.friends) ? m.friends : []) if (isInt(i, FRIENDS.length) && !crew.friends.has(i)) { crew.friends.add(i); cast(crew, { t: 'pal', i, by: me.id }); save(); }
        }
        const pub = (p) => ({ id: p.id, a: p.a, b: p.b, c: p.c, h: p.h });
        send(ws, { t: 'hi', id: me.id, epoch: crew.epoch, now, crystals: [...crew.crystals], friends: [...crew.friends], players: [...crew.players.values()].map(pub) });
        cast(crew, { t: 'in', p: pub(me) });
        crew.players.set(me.id, me);
        return;
      }
      if (m.t === 's') {
        if (Array.isArray(m.s) && m.s.length === STATE_LEN && m.s.every((v) => Number.isFinite(v) && Math.abs(v) < 20000)) me.s = m.s;
      } else if (m.t === 'get') {
        if (isInt(m.i, CRYSTALS) && !crew.crystals.has(m.i)) { crew.crystals.add(m.i); cast(crew, { t: 'got', i: m.i, by: me.id }); save(); }
      } else if (m.t === 'pal') {
        if (isInt(m.i, FRIENDS.length) && !crew.friends.has(m.i)) { crew.friends.add(m.i); cast(crew, { t: 'pal', i: m.i, by: me.id }); save(); }
      } else if (m.t === 'do') {
        if (m.k === 'wave' || m.k === 'fire') cast(crew, { t: 'do', k: m.k, by: me.id }, me);
      } else if (m.t === 'new') {
        backups.fresh([...crews].find(([, c]) => c === crew)[0], plain(crew));
        crew.crystals.clear(); crew.friends.clear(); crew.epoch++;
        cast(crew, { t: 'fresh', epoch: crew.epoch, by: me.id }); save();
      }
    });
    ws.on('close', () => {
      clearTimeout(joinBy);
      if (!me) return;
      crew.players.delete(me.id); crew.seen = Date.now();
      cast(crew, { t: 'out', id: me.id });
    });
  }

  const tick = setInterval(() => {
    const now = Date.now();
    for (const c of crews.values()) {
      if (c.players.size < 2) continue;
      const l = [];
      for (const p of c.players.values()) if (p.s) { l.push([p.id, ...p.s]); p.s = null; }
      if (l.length) cast(c, { t: 's', now, l });
    }
  }, tickMs);
  const beat = setInterval(() => {
    for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); }
    for (const s of streams.values()) s.res.write(':\n\n'); // keeps quiet connections open
    const old = Date.now() - 400 * 864e5; // forget crews nobody has used for over a year
    for (const [code, c] of crews) if (!c.players.size && (c.seen < old || (!c.crystals.size && !c.friends.size && c.epoch === 1))) crews.delete(code);
  }, 15000);

  const chores = setInterval(() => { backUp(); restore().catch(() => {}); }, choreMs); backUp();

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(port, () => resolve({
      port: server.address().port,
      async close() {
        closed = true; clearInterval(tick); clearInterval(beat); clearInterval(chores);
        for (const ws of [...wss.clients, ...streams.values()]) ws.terminate();
        server.closeAllConnections?.();
        await new Promise((r) => server.close(r));
        await writeNow(); clearTimeout(saveTimer); await backups.work;
      },
    }));
  });
}

// In Docker the game starts as root only to make sure it owns its save folder (Docker creates mounted folders
// as root), and then gives root up before it opens to the network. RUN_AS is set in the Dockerfile.
function dropRoot(dir) {
  const [uid, gid] = (process.env.RUN_AS || '').split(':').map(Number);
  if (process.getuid?.() === 0 && uid > 0 && gid > 0) {
    mkdirSync(dir, { recursive: true });
    try { for (const f of ['', ...readdirSync(dir, { recursive: true }).map(String).filter((n) => /^(crews\.json|backups)/.test(n))]) chownSync(path.join(dir, f), uid, gid); } catch (e) { console.error(`Could not take over ${dir}: ${e.message}`); }
    process.setgroups([gid]); process.setgid(gid); process.setuid(uid);
  }
  try { mkdirSync(dir, { recursive: true }); accessSync(dir, constants.W_OK); } catch { console.error(`WARNING: the game can't write to ${dir}, so progress will be lost when it restarts. Make that folder writable for user ${process.getuid?.() ?? ''}.`); }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  dropRoot(process.env.DATA_DIR || './data');
  const s = await startServer({ port: Number(process.env.PORT) || 8080, dataDir: process.env.DATA_DIR || './data' });
  console.log(`Cosmic Crew is running: http://localhost:${s.port}`);
  let closing = false;
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, async () => { if (closing) return; closing = true; await s.close(); process.exit(0); });
}
