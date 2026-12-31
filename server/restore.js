// Brings back progress from a backup while the game keeps running.
//   docker exec cosmic-crew node server/restore.js      shows the backups
//   docker exec cosmic-crew node server/restore.js 3    brings back number 3
import { existsSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PICTURES } from '../public/js/world.js';
import { listBackups } from './backups.js';

const dir = process.env.DATA_DIR || './data', ask = path.join(dir, 'restore.json');
const ago = (t) => { const m = Math.round((Date.now() - t) / 6e4), [n, w] = m < 60 ? [m, 'minute'] : m < 2880 ? [Math.round(m / 60), 'hour'] : [Math.round(m / 1440), 'day']; return `${n} ${w}${n === 1 ? '' : 's'} ago`; };
const rows = listBackups(dir).flatMap((b) => Object.entries(b.crews).map(([code, c]) => ({ code, c, at: b.at, why: b.why })));
const some = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`, show = (r) => `${some(r.c.crystals.length, 'star')}, ${some(r.c.friends.length, 'friend')} | ${ago(r.at)} | ${r.why === 'fresh' ? 'just before starting over' : 'daily copy'} | crew: ${[...r.code].map((d) => PICTURES[d]).join(' ')}`;
const n = process.argv[2];
if (n === undefined) {
  console.log(rows.length ? rows.slice(0, 60).map((r, i) => `${String(i + 1).padStart(3)}. ${show(r)}`).join('\n') + '\n\nTo bring one back, run this again with its number at the end.' : 'No backups yet. The first one is made soon after somebody finds a star.');
} else {
  const r = /^\d+$/.test(n) && rows[n - 1]; if (!r) { console.error(`There is no backup number ${n}.`); process.exit(1); }
  writeFileSync(ask + '.tmp', JSON.stringify({ code: r.code, crystals: r.c.crystals, friends: r.c.friends })); renameSync(ask + '.tmp', ask); // the running game picks this up
  for (let i = 0; i < 40 && existsSync(ask); i++) await new Promise((d) => setTimeout(d, 500));
  if (existsSync(ask)) { rmSync(ask, { force: true }); console.error('The game did not answer. Check that it is running, then try again.'); process.exit(1); }
  console.log(`Brought back: ${show(r)}`);
}
