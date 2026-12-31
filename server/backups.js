// Copies of everyone's progress, kept in the "backups" folder next to crews.json: one a day, and one whenever a crew starts over.
import { promises as fsp, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const DAY = 864e5, KEEP_DAILY = 14, KEEP_FRESH = 300;
export const count = (c) => (c?.crystals?.length || 0) + (c?.friends?.length || 0);

// Every backup that can be read, newest first: { name, at, why: 'daily' | 'fresh', crews: { code: { crystals, friends } } }
export function listBackups(dataDir) {
  const dir = path.join(dataDir, 'backups'); let names = []; try { names = readdirSync(dir); } catch { /* none yet */ }
  return names.filter((n) => /^\d+-(daily|fresh)\.json$/.test(n)).map((name) => { try { return { name, at: parseInt(name, 10), why: name.includes('daily') ? 'daily' : 'fresh', crews: JSON.parse(readFileSync(path.join(dir, name), 'utf8')) }; } catch { return null; } })
    .filter(Boolean).sort((a, b) => b.at - a.at);
}

export class Backups {
  constructor(dataDir) { this.dir = path.join(dataDir, 'backups'); this.list = listBackups(dataDir); this.work = Promise.resolve(); this.error = null; }
  write(why, crews) {
    let at = Date.now(); while (this.list.some((b) => b.at === at)) at++;
    const b = { name: `${at}-${why}.json`, at, why, crews: JSON.parse(JSON.stringify(crews)) }; this.list.unshift(b);
    const old = this.list.filter((x) => x.why === why).slice(why === 'daily' ? KEEP_DAILY : KEEP_FRESH); this.list = this.list.filter((x) => !old.includes(x));
    return this.work = this.work.then(async () => {
      const file = path.join(this.dir, b.name); await fsp.mkdir(this.dir, { recursive: true }); await fsp.writeFile(file + '.tmp', JSON.stringify(b.crews)); await fsp.rename(file + '.tmp', file);
      for (const o of old) await fsp.rm(path.join(this.dir, o.name), { force: true }); this.error = null;
    }).catch((e) => { this.list = this.list.filter((x) => x !== b); if (!this.error) console.error(`Could not write a backup: ${e.message}`); this.error = e; });
  }
  // Before a crew starts over. Starting over again and again can't push out the good copy: within a day only a fuller one is kept.
  fresh(code, crew) {
    if (!count(crew) || this.list.some((b) => b.why === 'fresh' && b.crews[code] && Date.now() - b.at < DAY && count(b.crews[code]) >= count(crew))) return;
    this.write('fresh', { [code]: crew });
  }
  daily(crews) { // once a day, if anything changed
    const last = this.list.find((b) => b.why === 'daily'), now = Object.fromEntries(Object.entries(crews).filter(([, c]) => count(c)).map(([k, c]) => [k, { crystals: c.crystals, friends: c.friends }]));
    if (!Object.keys(now).length || (last && (Date.now() - last.at < DAY || JSON.stringify(last.crews) === JSON.stringify(now)))) return;
    this.write('daily', now);
  }
}
