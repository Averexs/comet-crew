import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { CRYSTALS } from '../public/js/world.js';
import { startServer } from '../server/index.js';
import { listBackups } from '../server/backups.js';
import { MAX_PER_VISITOR, visitor } from '../server/guard.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const dir = () => mkdtempSync(path.join(tmpdir(), 'comet-'));
async function player(port, crew, extra = {}) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`), box = []; let wake = () => {};
  ws.on('message', (d) => { box.push(JSON.parse(d)); wake(); });
  await new Promise((r, j) => { ws.on('open', r); ws.on('error', j); });
  const p = { ws, box, send: (m) => ws.send(JSON.stringify(m)),
    async get(t, ms = 1500) { const end = Date.now() + ms; for (;;) { const i = box.findIndex((m) => m.t === t); if (i >= 0) return box.splice(i, 1)[0]; const left = end - Date.now(); if (left <= 0) throw new Error('no message: ' + t); await new Promise((r) => { const k = setTimeout(r, left); wake = () => { clearTimeout(k); r(); }; }); } },
    async none(t, ms = 250) { await new Promise((r) => setTimeout(r, ms)); assert.ok(!box.some((m) => m.t === t), 'unexpected ' + t); } };
  p.send({ t: 'join', crew, a: 1, b: 2, c: 3, h: 2, ...extra }); return p;
}
const state = (x) => [0, x, 2, 3, 0, 0, 0, 1, 4, 5, 6, 0, 0, 0, 1, -1, 0.5, 0];

test('players in one crew see each other, other crews do not', async () => {
  const s = await startServer({ port: 0, dataDir: dir() });
  try {
    const a = await player(s.port, '0123'); assert.equal((await a.get('hi')).players.length, 0);
    const b = await player(s.port, '0123'), hi = await b.get('hi'); assert.deepEqual(hi.players[0], { id: hi.players[0].id, a: 1, b: 2, c: 3, h: 2 });
    const c = await player(s.port, '0124'); await c.get('hi');
    assert.equal((await a.get('in')).p.id, hi.id);
    b.send({ t: 's', s: state(42) }); const m = await a.get('s'); assert.equal(m.l[0][0], hi.id); assert.equal(m.l[0][2], 42);
    b.send({ t: 'do', k: 'wave' }); assert.equal((await a.get('do')).by, hi.id);
    b.send({ t: 'get', i: 5 }); assert.equal((await a.get('got')).i, 5);
    await c.none('s'); await c.none('got');
    b.ws.close(); assert.equal((await a.get('out')).id, hi.id);
  } finally { await s.close(); }
});

test('progress is saved, restored, and can be started over', async () => {
  const d = dir(); let s = await startServer({ port: 0, dataDir: d });
  const a = await player(s.port, '8888'); await a.get('hi'); a.send({ t: 'get', i: 7 }); a.send({ t: 'pal', i: 2 }); await a.get('pal'); await s.close();
  assert.deepEqual(JSON.parse(readFileSync(path.join(d, 'crews.json')))['8888'].crystals, [7]);
  s = await startServer({ port: 0, dataDir: d });
  try {
    const b = await player(s.port, '8888', { epoch: 1, crystals: [9, 'x', 999] }), hi = await b.get('hi');
    assert.deepEqual(hi.crystals.sort(), [7, 9]); assert.deepEqual(hi.friends, [2]);
    b.send({ t: 'new' }); assert.equal((await b.get('fresh')).epoch, 2);
    const c = await player(s.port, '8888', { epoch: 1, crystals: [9] }); assert.deepEqual((await c.get('hi')).crystals, []); // old finds don't come back
  } finally { await s.close(); }
});

test('bad messages are ignored and crews have a size limit', async () => {
  const s = await startServer({ port: 0, dataDir: dir() });
  try {
    const a = await player(s.port, '1111'); await a.get('hi'); const b = await player(s.port, '1111'); await b.get('hi'); await a.get('in');
    a.ws.send('not json'); a.ws.send('null'); a.ws.send('[]'); for (const m of [{ t: 's', s: [1, 2] }, { t: 's', s: state(1e9) }, { t: 's', s: state('x') }, { t: 'get', i: -1 }, { t: 'get', i: CRYSTALS }, { t: 'get', i: '3' }, { t: 'do', k: '<b>' }, { t: 'pal', i: 99 }]) a.send(m);
    await b.none('s'); await b.none('got'); await b.none('do');
    a.send({ t: 'get', i: 3 }); assert.equal((await b.get('got')).i, 3);
    for (let i = 0; i < 6; i++) await (await player(s.port, '1111')).get('hi');
    await (await player(s.port, '1111')).get('full');
  } finally { await s.close(); }
});

test('only the game files are served', async () => {
  const s = await startServer({ port: 0, dataDir: dir() }), u = `http://127.0.0.1:${s.port}`;
  try {
    assert.match(await (await fetch(u + '/')).text(), /Cosmic Crew/); assert.equal((await fetch(u + '/js/main.js')).headers.get('content-type'), 'text/javascript; charset=utf-8');
    const src = (await (await fetch(u + '/')).text()).match(/src="(v-[0-9a-f]+\/js\/main\.js)"/)[1]; assert.equal((await fetch(u + '/' + src)).status, 200); // files get a new address on every update
    assert.notEqual((await fetch(u + '/v-abc/../../package.json')).status, 200); assert.notEqual((await fetch(u + '/v-abc/%2e%2e%2f%2e%2e%2fpackage.json')).status, 200);
    for (const p of ['/../server/index.js', '/%2e%2e/package.json', '/..%2fpackage.json', '/js', '/nope', '/%00', '/%E0%A4%A']) assert.notEqual((await fetch(u + p)).status, 200, p);
    assert.equal((await fetch(u + '/', { method: 'POST' })).status, 405); assert.equal((await (await fetch(u + '/health')).json()).ok, true);
  } finally { await s.close(); }
});

test('players behind a proxy without WebSockets can join the same crew', async () => {
  const s = await startServer({ port: 0, dataDir: dir() }), url = `http://127.0.0.1:${s.port}/live`;
  try {
    const a = await player(s.port, '4444'); await a.get('hi');
    const stop = new AbortController(), r = await fetch(url, { signal: stop.signal }); let text = ''; const rd = r.body.getReader();
    const until = async (x) => { while (!text.includes(x)) { const { value, done } = await rd.read(); if (done) throw new Error('closed'); text += Buffer.from(value).toString(); } };
    await until('event: key'); await until('\n\n'); const key = text.match(/data: (\S+)/)[1], post = (b, k = key) => fetch(url + '?k=' + k, { method: 'POST', body: typeof b === 'string' ? b : JSON.stringify(b) });
    assert.equal((await post([{ t: 'join', crew: '4444', a: 0, b: 0, c: 0 }])).status, 204); await until('"t":"hi"');
    const id = (await a.get('in')).p.id; await post([{ t: 's', s: state(7) }, { t: 'get', i: 1 }]);
    assert.equal((await a.get('got')).by, id); assert.equal((await a.get('s')).l[0][0], id);
    a.send({ t: 'get', i: 2 }); await until('"t":"got","i":2');
    assert.equal((await post('nonsense')).status, 204); assert.equal((await post([], 'wrong')).status, 410);
    stop.abort(); assert.equal((await a.get('out')).id, id);
  } finally { await s.close(); }
});

test('a failed save is reported, kept in memory, and written once it can be', async () => {
  const d = dir(), block = path.join(d, 'crews.json.tmp'); mkdirSync(block); // a folder in the way makes writing fail
  const s = await startServer({ port: 0, dataDir: d }), health = async () => (await (await fetch(`http://127.0.0.1:${s.port}/health`)).json()).saving;
  const a = await player(s.port, '3333'); await a.get('hi'); a.send({ t: 'get', i: 4 }); await a.get('got');
  await new Promise((r) => setTimeout(r, 1900)); assert.equal(await health(), false);
  rmdirSync(block); await s.close(); // stopping the server saves too
  assert.deepEqual(JSON.parse(readFileSync(path.join(d, 'crews.json')))['3333'].crystals, [4]);
});

const dial = (port, headers) => new Promise((r) => { const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers }); ws.on('open', () => r(ws)); ws.on('unexpected-response', (q, res) => { r(res.statusCode); ws.terminate(); }); ws.on('error', () => {}); });
test('one visitor cannot use up all the connections', async () => {
  const s = await startServer({ port: 0, dataDir: dir() });
  try {
    const me = { 'cf-connecting-ip': '203.0.113.7' }, mine = []; for (let i = 0; i < MAX_PER_VISITOR; i++) mine.push(await dial(s.port, me));
    assert.equal(await dial(s.port, me), 429); assert.equal((await fetch(`http://127.0.0.1:${s.port}/live`, { headers: me })).status, 429);
    assert.equal(typeof await dial(s.port, { 'cf-connecting-ip': '203.0.113.8' }), 'object'); // others still get in
    mine[0].close(); await new Promise((r) => setTimeout(r, 100)); assert.equal(typeof await dial(s.port, me), 'object');
  } finally { await s.close(); }
  const req = (remoteAddress, headers = {}) => ({ socket: { remoteAddress }, headers });
  assert.equal(visitor(req('::ffff:172.18.0.1', { 'cf-connecting-ip': '2001:db8:0:1::5' })), visitor(req('127.0.0.1', { 'cf-connecting-ip': '2001:db8::1:aaaa:bbbb:cccc:dddd' })));
  assert.equal(visitor(req('198.51.100.2', { 'cf-connecting-ip': '1.2.3.4' })), '198.51.100.2'); // made-up header
  assert.equal(visitor(req('192.168.1.20')), null);
});

test('other websites cannot connect, and the page tells browsers to be strict', async () => {
  const s = await startServer({ port: 0, dataDir: dir() }), at = `127.0.0.1:${s.port}`;
  try {
    assert.equal(await dial(s.port, { origin: 'https://elsewhere.example' }), 403); assert.equal(await dial(s.port, { origin: 'null' }), 403);
    assert.equal((await fetch(`http://${at}/live`, { headers: { origin: 'https://elsewhere.example' } })).status, 403);
    assert.equal(typeof await dial(s.port, { origin: `http://${at}` }), 'object'); assert.equal(typeof await dial(s.port, { origin: 'https://game.example', host: 'game.example' }), 'object');
    const h = (await fetch(`http://${at}/`)).headers; assert.match(h.get('content-security-policy'), /default-src 'self'.*frame-ancestors 'none'/); assert.equal(h.get('x-frame-options'), 'DENY'); assert.equal(h.get('strict-transport-security'), null);
    assert.ok((await fetch(`http://${at}/`, { headers: { 'x-forwarded-proto': 'https' } })).headers.get('strict-transport-security'));
  } finally { await s.close(); }
});

test('an erased adventure can be brought back', async () => {
  const d = dir(), s = await startServer({ port: 0, dataDir: d, choreMs: 50 }), run = (...a) => promisify(execFile)(process.execPath, ['server/restore.js', ...a], { env: { ...process.env, DATA_DIR: d } });
  try {
    const a = await player(s.port, '0123'); await a.get('hi'); for (const i of [1, 2, 3]) a.send({ t: 'get', i }); a.send({ t: 'pal', i: 4 }); await a.get('pal');
    a.send({ t: 'new' }); await a.get('fresh'); for (let k = 0; k < 5; k++) { a.send({ t: 'get', i: 9 }); a.send({ t: 'new' }); await a.get('fresh'); } a.send({ t: 'get', i: 6 }); await new Promise((r) => setTimeout(r, 150));
    assert.equal(listBackups(d).filter((b) => b.why === 'fresh').length, 1); // starting over again and again doesn't crowd it out
    const list = (await run()).stdout, n = list.match(/(\d+)\. 3 stars, 1 friend .*starting over/)[1], gone = new Promise((r) => a.ws.on('close', r));
    assert.match((await run(n)).stdout, /Brought back: 3 stars/); await gone;
    const b = await player(s.port, '0123'), hi = await b.get('hi'); assert.deepEqual(hi.crystals.sort(), [1, 2, 3, 6]); assert.deepEqual(hi.friends, [4]);
    await assert.rejects(run('99'));
  } finally { await s.close(); }
  assert.ok(listBackups(d).some((b) => b.why === 'daily'));
});
