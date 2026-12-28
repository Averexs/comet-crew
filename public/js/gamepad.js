// Reads game controllers (Steam Deck, Xbox, PlayStation, Switch) through the browser's Gamepad API.
// Buttons use the standard order: 0 bottom, 1 right, 2 left, 3 top, 4 LB, 5 RB, 6 LT, 7 RT, 8 view, 9 menu, 10 L3, 11 R3, 12-15 d-pad up, down, left, right.
const DEAD = 0.2, STANDARD = { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 8: 6, 9: 7, 10: 9, 11: 10 };
const live = (x = 0, y = 0) => { const l = Math.hypot(x, y); if (l < DEAD) return [0, 0]; const k = Math.min(1, (l - DEAD) / (0.95 - DEAD)) / l; return [x * k, y * k]; };

export class Pads {
  constructor() { this.list = []; this.rest = new Map(); this.steam = false; this.down = new Set(); this.eaten = new Set(); this.lx = this.ly = this.rx = this.ry = 0; this.name = ''; }
  // Returns the buttons that were pressed since last time.
  read() {
    let list = []; try { list = document.hidden ? [] : [...(navigator.getGamepads?.() || [])].filter((g) => g?.connected); } catch { /* not allowed here */ }
    // Add everything together: one controller can show up twice, for instance as itself and as the copy Steam makes of it.
    const s = { down: new Set(), lx: 0, ly: 0, rx: 0, ry: 0 };
    for (const g of list) {
      const p = this.parse(g); p.down.forEach((b) => s.down.add(b)); if (p.down.size || p.lx || p.ly || p.rx || p.ry) this.name = g.id; if (/28de|valve|steam/i.test(g.id)) this.steam = true;
      if (Math.hypot(p.lx, p.ly) > Math.hypot(s.lx, s.ly)) { s.lx = p.lx; s.ly = p.ly; } if (Math.hypot(p.rx, p.ry) > Math.hypot(s.rx, s.ry)) { s.rx = p.rx; s.ry = p.ry; }
    }
    this.list = list; const fresh = [...s.down].filter((b) => !this.down.has(b));
    for (const b of this.eaten) if (!s.down.has(b)) this.eaten.delete(b);
    Object.assign(this, s); this.active = !!fresh.length || Math.hypot(s.lx, s.ly) > 0.3 || Math.hypot(s.rx, s.ry) > 0.3; return fresh;
  }
  parse(g) {
    const down = new Set(), on = (i) => { const b = g.buttons[i]; return !!b && (b.pressed || b.value > 0.3); }, a = g.axes;
    if (g.mapping !== 'standard' && a.length >= 8) { // some Linux browsers pass the controller through as it is
      for (const k in STANDARD) if (on(STANDARD[k])) down.add(+k);
      const r = this.rest.get(g.index) || {}; this.rest.set(g.index, r); // a trigger counts once it has been seen at rest
      for (const [i, b] of [[2, 6], [5, 7]]) { if (a[i] < -0.9) r[i] = true; if (r[i] && a[i] > -0.4) down.add(b); }
      if (a[7] < -0.5) down.add(12); if (a[7] > 0.5) down.add(13); if (a[6] < -0.5) down.add(14); if (a[6] > 0.5) down.add(15);
      const [lx, ly] = live(a[0], a[1]), [rx, ry] = live(a[3], a[4]); return { down, lx, ly, rx, ry };
    }
    for (let i = 0; i < 16; i++) if (on(i)) down.add(i);
    const [lx, ly] = live(a[0], a[1]), [rx, ry] = g.mapping === 'standard' ? live(a[2], a[3]) : [0, 0]; return { down, lx, ly, rx, ry };
  }
  held(...b) { return b.some((i) => this.down.has(i) && !this.eaten.has(i)); }
  eat() { this.eaten = new Set(this.down); } // ignore what is held now until it is let go
  // What is printed on the bottom, right, left and top buttons
  get labels() {
    if (/054c|dualsense|dualshock|playstation|wireless controller/i.test(this.name) && !/xbox/i.test(this.name)) return ['✕', '○', '□', '△'];
    if (/057e|nintendo|joy-con/i.test(this.name)) return ['B', 'A', 'Y', 'X'];
    return ['A', 'B', 'X', 'Y'];
  }
}

// The button or tick box to move to from `from` in a direction.
export function nextIn(root, from, dx, dy) {
  const r0 = from.getBoundingClientRect(), x0 = r0.x + r0.width / 2, y0 = r0.y + r0.height / 2; let best = null, bd = 1e9;
  for (const e of root.querySelectorAll('button:not(:disabled), input')) {
    if (e === from || e.id === 'invite') continue; const r = e.getBoundingClientRect(); if (!r.width) continue; // copying the link needs a real click or tap
    const x = r.x + r.width / 2 - x0, y = r.y + r.height / 2 - y0, along = x * dx + y * dy, off = Math.abs(x * dy) + Math.abs(y * dx);
    if (along < 6 || (dx && off > 30)) continue; const d = along + off * (dy ? 0.35 : 2); if (d < bd) { bd = d; best = e; }
  }
  return best;
}
