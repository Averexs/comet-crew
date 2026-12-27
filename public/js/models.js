import * as T from '../vendor/three.js';
import { solid, glass, flameMat, paint, merge, ball, rod, time, WORLD_VERT, GLSL_NOISE } from './materials.js';
import { STATION, BELT, BELT_N, SUN_R } from './world.js';
import { rng } from './noise.js';
import SHIP_DATA from './ship-data.js';

const V = (x, y, z) => new T.Vector3(x, y, z);
const mesh = (list, o = {}) => { const m = new T.Mesh(Array.isArray(list) ? merge(list) : list, solid); m.castShadow = o.cast !== false; m.receiveShadow = !!o.recv; return m; };
const INK = '#24404f', PEARL = '#f4f7ee', GOLD = '#ffc145';

// ---- ships: hand-made models by Quaternius (CC0), repainted in the player's color ----
const unpack = (text, Type) => { const b = atob(text), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new Type(u.buffer); };
const PAINT = { ink: INK, deep: '#132a36', glass: '#2f9fc4', pearl: PEARL, steel: '#9db4ba' };
const made = new Map(); // models are shared between players with the same ship and color
function model(d, key, color) {
  if (made.has(key + color)) return made.get(key + color);
  const g = new T.BufferGeometry(), first = made.get(key), pts = unpack(d.pos, Int16Array), n = pts.length / 3;
  if (first) { g.setIndex(first.index); for (const k in first.attributes) if (k !== 'color') g.setAttribute(k, first.attributes[k]); } else {
    g.setIndex(new T.BufferAttribute(unpack(d.idx, Uint16Array), 1));
    g.setAttribute('position', new T.BufferAttribute(Float32Array.from(pts, (v) => (v / 32767) * d.scale), 3)); g.setAttribute('normal', new T.BufferAttribute(Float32Array.from(unpack(d.nor, Int8Array), (v) => v / 127), 3));
    g.setAttribute('glow', new T.BufferAttribute(new Float32Array(n), 1)); g.setAttribute('sway', new T.BufferAttribute(new Float32Array(n), 1));
    made.set(key, g);
  }
  const paints = d.paint.map((p) => { const c = new T.Color(p === 'main' || p === 'dark' ? color : PAINT[p] || p); return p === 'dark' ? c.multiplyScalar(0.55) : c; }), col = new Float32Array(n * 3);
  unpack(d.ink, Uint8Array).forEach((p, i) => paints[p].toArray(col, i * 3)); g.setAttribute('color', new T.BufferAttribute(col, 3)); made.set(key + color, g); return g;
}
// where each ship's engines are [x, y, z, size], how far to lift it, and where its landing legs go [x, belly height, z]
const HULLS = [
  { jets: [[0.93, 0.47, 1.05, 0.42], [-0.93, 0.47, 1.05, 0.42], [0.8, -1.7, 1.35, 0.48], [-0.8, -1.7, 1.35, 0.48]], up: 0.2, legs: [] },
  { jets: [[0.5, 0, 1.45, 0.42], [-0.5, 0, 1.45, 0.42]], up: 0, legs: [[0, -0.95, -1.1], [0.85, -0.85, 0.7], [-0.85, -0.85, 0.7]] },
  { jets: [[0, -0.15, 3.95, 0.62]], up: 0, legs: [[0, -0.4, -1.2], [0.9, -0.5, 2.6], [-0.9, -0.5, 2.6]] },
  { jets: [[0, 0, 2.7, 0.56], [1.55, 0, 2.15, 0.32], [-1.55, 0, 2.15, 0.32]], up: 0, legs: [[0, -0.6, -1.3], [0.8, -0.7, 1.3], [-0.8, -0.7, 1.3]] },
];
export class Ship { // nose toward -Z, landing gear touches the ground at y = -2.15
  constructor(color, kind = 0) {
    const g = this.root = new T.Group(), H = HULLS[kind] || HULLS[0], body = new T.Mesh(model(SHIP_DATA[kind] || SHIP_DATA[0], 'ship' + kind, color), solid); body.castShadow = body.receiveShadow = true; body.position.y = H.up; g.add(body);
    this.jets = H.jets.map(([x, y, z, r]) => [x, y + H.up, z, r]);
    this.flames = this.jets.map(([x, y, z, r]) => { const m = new T.Mesh(new T.ConeGeometry(r, 3.4, 14, 6, true).rotateX(Math.PI / 2).translate(0, 0, 1.7), flameMat()); m.position.set(x, y, z); g.add(m); return m; });
    if (H.legs.length) { this.legs = mesh(H.legs.flatMap(([x, y, z]) => [rod(0.08, 0.08, 2.05 + y, x, (y - 2.05) / 2, z, INK, { seg: 8 }), ball(0.3, x, -2.03, z, INK, { s: [1, 0.42, 1.2], seg: 10 })])); g.add(this.legs); }
    this.down = 1;
  }
  power(v, rainbow) { for (const f of this.flames) { f.material.uniforms.uPow.value = v; f.material.uniforms.uHue.value = rainbow ? 1 : 0; f.visible = v > 0.01; } }
  gear(out, dt) { if (!this.legs) return; this.down += ((out ? 1 : 0) - this.down) * Math.min(1, dt * 5); const k = Math.max(0.01, this.down); this.legs.scale.set(1, k, 1); this.legs.position.y = -0.4 * (1 - k); this.legs.visible = this.down > 0.03; } // legs fold away in flight
}

// ---- astronaut, about 2.5 units tall, feet at the origin, facing -Z. Every joint is a group, so knees and elbows bend ----
const pad = (w, h, d, r, color, o = {}) => { // a box with soft corners, centered at x, y, z
  const s = new T.Shape(), a = w / 2 - r, b = h / 2 - r; s.absarc(a, b, r, 0, Math.PI / 2); s.absarc(-a, b, r, Math.PI / 2, Math.PI); s.absarc(-a, -b, r, Math.PI, Math.PI * 1.5); s.absarc(a, -b, r, Math.PI * 1.5, Math.PI * 2);
  const v = Math.min(0.045, d / 3), g = new T.ExtrudeGeometry(s, { depth: d - v * 2, bevelEnabled: true, bevelSize: v, bevelThickness: v, bevelSegments: 2, curveSegments: 3 }); g.translate(0, 0, -d / 2 + v); if (o.tilt) g.rotateX(o.tilt); return paint(g.translate(o.x || 0, o.y || 0, o.z || 0), color, o.glow);
};
const hose = (r, color, ...pts) => paint(new T.TubeGeometry(new T.CatmullRomCurve3(pts.map((p) => V(...p))), 12, r, 6), color);
const ringY = (R, r, y, color, o = {}) => paint(new T.TorusGeometry(R, r, 7, 22).rotateX(Math.PI / 2).scale(1, o.tall || 1, o.deep || 1).translate(o.x || 0, y, o.z || 0), color);
const puff = (r, len, x, y, z, color) => paint(new T.CapsuleGeometry(r, len, 4, 13).translate(x, y, z), color);
export class Astronaut {
  constructor(color) {
    const NAVY = '#2b4a5c', TRIM = color === PEARL ? GOLD : PEARL, g = this.root = new T.Group(), join = (parent, x, y, z, parts) => { const j = new T.Group(); j.position.set(x, y, z); if (parts) j.add(mesh(parts)); parent.add(j); return j; };
    const body = this.body = join(g, 0, 0.74, 0, [ball(0.36, 0, 0.03, 0, color, { s: [1.02, 0.72, 0.88], seg: 22 })]); // hips
    const prof = [[0.3, 0], [0.385, 0.06], [0.425, 0.2], [0.44, 0.36], [0.41, 0.52], [0.33, 0.65], [0.22, 0.72]].map(([x, y]) => new T.Vector2(x, y));
    const chest = this.chest = join(body, 0, 0.06, 0, [
      paint(new T.LatheGeometry(new T.SplineCurve(prof).getPoints(18), 28).scale(1, 1, 0.86), color),
      ringY(0.385, 0.062, 0.07, NAVY, { deep: 0.87, tall: 1.25 }), pad(0.17, 0.14, 0.07, 0.035, GOLD, { y: 0.07, z: -0.375 }), // belt and buckle
      pad(0.5, 0.34, 0.12, 0.07, NAVY, { y: 0.41, z: -0.385, tilt: 0.05 }), pad(0.42, 0.26, 0.08, 0.05, PEARL, { y: 0.41, z: -0.425, tilt: 0.05 }), // chest panel
      paint(starGeo(0.085, 0.042, 0.03, 0.015).translate(-0.09, 0.43, -0.475), GOLD, 0.35), ...[['#ff6b57', 0.47], ['#6fe0b5', 0.395], ['#45b7f0', 0.32]].map(([c, y]) => ball(0.026, 0.055, y, -0.468, c, { glow: 0.9, seg: 8 })), pad(0.07, 0.17, 0.03, 0.015, '#9db4ba', { x: 0.135, y: 0.4, z: -0.468 }),
      ...[-1, 1].flatMap((s) => [hose(0.052, NAVY, [s * 0.2, 0.5, -0.37], [s * 0.25, 0.66, -0.24], [s * 0.25, 0.71, 0], [s * 0.24, 0.62, 0.3]), hose(0.032, NAVY, [s * 0.18, 0.27, -0.4], [s * 0.3, 0.17, -0.37], [s * 0.445, 0.22, -0.05], [s * 0.3, 0.3, 0.34])]), // straps and air hoses
      pad(0.62, 0.64, 0.24, 0.1, NAVY, { y: 0.4, z: 0.42 }), pad(0.52, 0.54, 0.2, 0.08, PEARL, { y: 0.4, z: 0.475 }), pad(0.32, 0.13, 0.05, 0.03, color, { y: 0.52, z: 0.58 }), pad(0.32, 0.045, 0.04, 0.015, NAVY, { y: 0.37, z: 0.578 }), pad(0.32, 0.045, 0.04, 0.015, NAVY, { y: 0.28, z: 0.578 }), // backpack
      ...[-1, 1].flatMap((s) => [puff(0.085, 0.34, s * 0.35, 0.4, 0.46, TRIM), rod(0.05, 0.085, 0.1, s * 0.35, 0.13, 0.46, NAVY)]), rod(0.018, 0.018, 0.44, 0.22, 0.9, 0.48, NAVY, { seg: 6 }), ball(0.065, 0.22, 1.14, 0.48, GOLD, { glow: 1.4, seg: 10 }),
      ringY(0.33, 0.085, 0.72, NAVY, { deep: 0.95 }), ringY(0.3, 0.05, 0.8, GOLD),
    ]);
    const head = this.head = join(chest, 0, 0.76, 0, [
      ball(0.55, 0, 0.46, 0.02, PEARL, { seg: 30 }), paint(new T.TorusGeometry(0.522, 0.05, 8, 28, 2.1).scale(1, 1, 2).rotateY(-Math.PI / 2).rotateX(0.98).translate(0, 0.46, 0.02), color), // helmet with a stripe over the top
      paint(new T.TorusGeometry(0.4, 0.075, 12, 36).scale(1.07, 0.88, 1).translate(0, 0.45, -0.33), NAVY),
      ...[-1, 1].flatMap((s) => [rod(0.19, 0.19, 0.1, s * 0.545, 0.44, 0.03, NAVY, { rot: [0, 0, Math.PI / 2], seg: 20 }), rod(0.12, 0.13, 0.08, s * 0.605, 0.44, 0.03, TRIM, { rot: [0, 0, Math.PI / 2], seg: 18 })]),
    ]);
    const visor = new T.Mesh(new T.SphereGeometry(0.43, 26, 18).scale(1, 0.83, 0.72).translate(0, 0.45, -0.3), glass); head.add(visor);
    this.arms = [-1, 1].map((s) => {
      const arm = join(chest, s * 0.41, 0.56, 0, [ball(0.185, 0, 0.02, 0, color, { seg: 22 }), puff(0.15, 0.16, s * 0.03, -0.15, 0, color), rod(0.163, 0.163, 0.055, s * 0.035, -0.18, 0, TRIM, { seg: 20 })]);
      arm.fore = join(arm, s * 0.045, -0.3, 0, [ball(0.132, 0, 0, 0, color, { seg: 14 }), puff(0.142, 0.1, 0, -0.11, 0, color), ringY(0.125, 0.045, -0.22, TRIM), ball(0.165, 0, -0.34, -0.01, NAVY, { s: [0.92, 1.08, 1.05], seg: 14 }), ball(0.07, -s * 0.1, -0.31, -0.11, NAVY, { s: [1, 1.5, 1], seg: 10 })]); return arm;
    });
    this.legs = [-1, 1].map((s) => {
      const leg = join(body, s * 0.195, -0.06, 0, [puff(0.182, 0.12, 0, -0.08, 0, color), rod(0.192, 0.192, 0.05, 0, -0.16, 0, TRIM, { seg: 22 })]);
      leg.shin = join(leg, 0, -0.27, 0, [ball(0.158, 0, 0, 0, color, { seg: 14 }), pad(0.17, 0.15, 0.06, 0.05, NAVY, { y: -0.01, z: -0.175 }), puff(0.166, 0.06, 0, -0.09, 0, color), ringY(0.15, 0.05, -0.18, NAVY), ball(0.21, 0, -0.27, -0.06, NAVY, { s: [0.95, 0.72, 1.3], seg: 16 }), ball(0.215, 0, -0.355, -0.065, '#9db4ba', { s: [0.98, 0.26, 1.34], seg: 18 })]); return leg;
    });
    this.jet = new T.Group(); for (const s of [-1, 1]) { const f = new T.Mesh(new T.ConeGeometry(0.1, 0.95, 10, 4, true).rotateX(Math.PI / 2).translate(0, 0, 0.47), flameMat()); f.rotation.x = Math.PI / 2; f.position.set(s * 0.35, 0.1, 0.46); f.material.uniforms.uPow.value = 1; this.jet.add(f); } chest.add(this.jet);
    this.phase = 0; this.waveT = 0;
  }
  animate(dt, speed, air, jet) {
    const k = Math.min(1, dt * 13), to = (o, x, y, z) => { o.rotation.x += (x - o.rotation.x) * k; o.rotation.y += (y - o.rotation.y) * k; o.rotation.z += (z - o.rotation.z) * k; };
    this.waveT = Math.max(0, this.waveT - dt); if (speed > 0.3) this.phase += dt * (3.4 + speed * 0.7);
    const go = Math.min(1, speed / 5), run = Math.min(1, Math.max(0, speed - 7) / 7), s = Math.sin(this.phase), c = Math.cos(this.phase), t = time.value, wave = this.waveT > 0;
    [-1, 1].forEach((side, i) => {
      const leg = this.legs[i], arm = this.arms[i], a = s * side, b = c * side; // the two sides swing opposite ways
      if (air) { to(leg, side > 0 ? 0.75 : 0.1, 0, side * 0.08); to(leg.shin, side > 0 ? -1.05 : -0.5, 0, 0); } else { to(leg, a * (0.55 + run * 0.4) * go, 0, 0); to(leg.shin, -(0.15 + Math.max(0, b) * (0.7 + run * 0.8)) * go, 0, 0); }
      if (wave && side > 0) { to(arm, 0.1, 0, 2.35); to(arm.fore, 0, 0, 0.3 + Math.sin(t * 11) * 0.5); } else if (air) { to(arm, 0.25, 0, side * 0.95); to(arm.fore, 0.5, 0, 0); } else { to(arm, -a * (0.55 + run * 0.45) * go, 0, side * (0.2 + run * 0.08)); to(arm.fore, 0.18 + (0.25 + run * 1.05) * go, 0, 0); }
    });
    to(this.chest, -(0.05 + run * 0.17) * go, s * 0.13 * go, 0); to(this.head, (0.03 + run * 0.1) * go, -s * 0.08 * go, wave ? -0.1 : 0);
    this.body.position.y = 0.74 + Math.abs(c) * (0.05 + run * 0.06) * go + (go < 0.1 && !air ? Math.sin(t * 2.2) * 0.008 : 0);
    this.jet.visible = jet;
  }
}

export function starGeo(R, r, depth, bevel = 0.05) {
  const s = new T.Shape(); for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.28318 + Math.PI / 2, q = i % 2 ? r : R; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q); } s.closePath();
  const g = new T.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3 }); g.translate(0, 0, -depth / 2); return g;
}

// ---- the lighthouse in space ----
export class Lighthouse {
  constructor() {
    const g = this.root = new T.Group(); g.position.set(...STATION.pos);
    const parts = []; // tower: red and white stripes
    const rad = (y) => 8.5 - (y + 22) * 0.085;
    for (let i = 0; i < 7; i++) { const y0 = -22 + i * 6; parts.push(paint(new T.CylinderGeometry(rad(y0 + 6), rad(y0), 6, 40).translate(0, y0 + 3, 0), i % 2 ? '#f4f7ee' : '#e9533f')); }
    parts.push(paint(new T.SphereGeometry(8.6, 36, 14, 0, 6.3, Math.PI / 2, Math.PI / 2).scale(1, 1.3, 1).translate(0, -22, 0), INK), rod(1.2, 2.6, 6, 0, -35, 0, '#6fe0b5', { glow: 0.9 }));
    parts.push(rod(8, 6, 1.6, 0, 20.6, 0, INK, { seg: 36 }), paint(new T.TorusGeometry(7.6, 0.25, 8, 40).rotateX(1.571).translate(0, 23, 0), PEARL));
    for (let i = 0; i < 14; i++) { const a = i * 0.4488; parts.push(rod(0.13, 0.13, 2, Math.cos(a) * 7.6, 22, Math.sin(a) * 7.6, PEARL, { seg: 6 })); }
    for (let i = 0; i < 6; i++) { const a = i * 1.0472; parts.push(rod(0.25, 0.25, 7, Math.cos(a) * 4.6, 25, Math.sin(a) * 4.6, INK, { seg: 6 })); }
    parts.push(paint(new T.ConeGeometry(6.6, 6, 36).translate(0, 31.4, 0), '#e9533f'), ball(1, 0, 35, 0, GOLD, { glow: 0.8 }));
    for (let i = 0; i < 9; i++) { const a = i * 2.2, y = -17 + i * 4; parts.push(ball(1.05, Math.cos(a) * (rad(y) - 0.2), y, Math.sin(a) * (rad(y) - 0.2), '#ffd98a', { glow: 1, seg: 12 })); }
    g.add(mesh(parts, { cast: false }));
    // crystal ring: four quarters, one lights up at every milestone
    this.ring = new T.Group(); this.ring.position.y = -6; g.add(this.ring);
    this.quarters = [0, 1, 2, 3].map((i) => {
      const a = [], b = []; a.push(paint(new T.TorusGeometry(26, 1.9, 14, 26, 1.42).rotateX(1.571).rotateY(-i * 1.5708), PEARL));
      for (let k = 0; k < 5; k++) { const t = -i * 1.5708 - 0.18 - k * 0.265; b.push(paint(starGeo(1.7, 0.85, 0.7, 0.15).rotateX(-1.571).translate(Math.cos(t) * 26, 2, -Math.sin(t) * 26 * -1), '#ffc145', 1.5)); }
      const spoke = rod(0.6, 0.6, 19, 0, 0, 0, INK, { rot: [0, 0, 1.571] }); spoke.translate(16.5, 0, 0).rotateY(-i * 1.5708); a.push(spoke);
      this.ring.add(mesh(a, { cast: false })); const m = mesh(b, { cast: false }); this.ring.add(m); m.material = solid; return m;
    });
    this.lamp = new T.Mesh(new T.SphereGeometry(3, 24, 16), new T.MeshBasicMaterial({ color: '#5d7078' })); this.lamp.position.y = 25; g.add(this.lamp);
    this.beams = new T.Group(); this.beams.position.y = 25; g.add(this.beams);
    this.beamMat = new T.ShaderMaterial({ uniforms: { uTime: time, uPow: { value: 0 }, uHue: { value: 0 } }, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
      vertexShader: 'varying vec2 vU; varying vec3 vN; varying vec3 vV; void main(){ vU=uv; vec4 v=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=normalize(-v.xyz); gl_Position=projectionMatrix*v; }',
      fragmentShader: `uniform float uPow,uHue,uTime; varying vec2 vU; varying vec3 vN; varying vec3 vV; void main(){ float e=pow(abs(dot(normalize(vN),vV)),1.6); float a=e*pow(clamp(vU.y,0.,1.),1.8)*uPow*.9; vec3 c=mix(vec3(1.,.85,.5),.55+.45*cos(6.283*(vec3(0.,.33,.67)+vU.y*2.-uTime*.4)),uHue); gl_FragColor=vec4(c*a,a); }` });
    for (const s of [0, Math.PI]) { const b = new T.Mesh(new T.CylinderGeometry(2.4, 34, 260, 32, 1, true).translate(0, -130, 0).rotateX(1.571), this.beamMat); b.rotation.y = s; this.beams.add(b); }
    this.level = -1; this.set(0);
  }
  set(level) { if (level === this.level) return; this.level = level; this.quarters.forEach((q, i) => { q.visible = i < level; }); this.lamp.material.color.set(level ? '#ffe2a0' : '#5d7078').multiplyScalar(level ? 1 + level * 0.5 : 1); this.beamMat.uniforms.uPow.value = level / 4; this.beamMat.uniforms.uHue.value = level >= 4 ? 1 : 0; this.beams.visible = level > 0; }
  update(dt) { this.ring.rotation.y += dt * 0.12; this.beams.rotation.y -= dt * 0.35; }
}

// ---- creatures: feet at the origin, facing -Z. `move(t, happy)` brings them to life ----
const eyes = (x, y, z, r = 0.13, gap = 0) => [-1, 1].flatMap((s) => [ball(r, s * x, y, z, '#1b2a33', { seg: 10 }), ball(r * 0.38, s * x - r * 0.3, y + r * 0.4, z - r * 0.82, '#ffffff', { seg: 6, glow: 0.6 })]);
const cheeks = (x, y, z) => [-1, 1].map((s) => ball(0.12, s * x, y, z, '#ff8f94', { seg: 8, s: [1, 0.6, 0.5] }));
const hop = (g, t, h, rate) => { const k = Math.abs(Math.sin(t * rate)); g.position.y = k * h; const q = 1 + (k - 0.5) * 0.16; g.scale.set(1 / Math.sqrt(q), q, 1 / Math.sqrt(q)); };
export const CREATURES = [
  () => { // Hopplet
    const g = new T.Group(); g.add(mesh([ball(0.8, 0, 0.85, 0, '#f7e2c0', { s: [1, 0.95, 1.05] }), ball(0.5, 0, 0.7, -0.42, '#fff8ea'), ball(0.3, 0, 0.75, 0.85, '#ffffff', { seg: 10 }), ...eyes(0.32, 1.12, -0.66), ...cheeks(0.52, 0.92, -0.6), ball(0.08, 0, 0.98, -0.8, '#ff7f86', { seg: 7 }), ball(0.25, -0.4, 0.15, -0.2, '#f0d2a4', { s: [0.9, 0.6, 1.6] }), ball(0.25, 0.4, 0.15, -0.2, '#f0d2a4', { s: [0.9, 0.6, 1.6] })]));
    const ears = [-1, 1].map((s) => { const e = new T.Group(); e.position.set(s * 0.3, 1.5, 0.05); e.add(mesh([ball(0.22, 0, 0.6, 0, '#f7e2c0', { s: [1, 3.2, 0.6] }), ball(0.14, 0, 0.6, -0.09, '#ffb3a8', { s: [1, 3.4, 0.4] })])); g.add(e); return e; });
    return { g, r: 1, voice: 760, move: (t, h) => { hop(g, t, h ? 1.6 : 0.7, h ? 5 : 3.2); ears.forEach((e, i) => { e.rotation.z = (i ? -1 : 1) * (0.15 + Math.sin(t * 6.4) * 0.12); e.rotation.x = Math.cos(t * 6.4) * 0.2; }); } };
  },
  () => { // Moonpip
    const g = new T.Group(); g.add(mesh([ball(0.75, 0, 0.72, 0, '#eef0ff', { s: [1.1, 0.95, 1.05] }), ...eyes(0.25, 0.85, -0.7, 0.16), ...cheeks(0.48, 0.65, -0.6), rod(0.04, 0.04, 0.7, 0, 1.6, 0, '#a9afd0', { seg: 6 }), ball(0.17, 0, 2, 0, '#9ff0ff', { glow: 1.5, seg: 10 }), ball(0.2, -0.75, 0.6, -0.1, '#dfe2f8', { seg: 8 }), ball(0.2, 0.75, 0.6, -0.1, '#dfe2f8', { seg: 8 })]));
    return { g, r: 0.9, voice: 1050, move: (t, h) => { hop(g, t, h ? 3 : 1.1, h ? 2.6 : 1.5); g.rotation.z = Math.sin(t * 2) * 0.12; } };
  },
  () => { // Cinderpup
    const g = new T.Group(); g.add(mesh([ball(0.62, 0, 0.95, 0.1, '#5a3a48', { s: [1, 0.9, 1.35] }), ball(0.55, 0, 1.45, -0.75, '#6d4755'), ball(0.26, 0, 1.3, -1.2, '#8a5e68'), ball(0.09, 0, 1.4, -1.43, '#1b2a33', { seg: 7 }), ...eyes(0.25, 1.62, -1.18, 0.12), ...[-1, 1].flatMap((s) => [ball(0.2, s * 0.42, 1.95, -0.65, '#ff8a3c', { s: [0.7, 1.4, 0.5], glow: 0.5 }), ball(0.18, s * 0.35, 0.25, -0.4, '#46303a', { s: [1, 1.5, 1] }), ball(0.18, s * 0.35, 0.25, 0.65, '#46303a', { s: [1, 1.5, 1] }), ball(0.12, s * 0.55, 1.1, 0.1, '#ffb347', { glow: 1.2, seg: 7 }), ball(0.1, s * 0.5, 1.2, 0.55, '#ffb347', { glow: 1.2, seg: 7 })])]));
    const tail = new T.Group(); tail.position.set(0, 1.2, 0.85); tail.add(mesh([ball(0.18, 0, 0.3, 0.12, '#ff7a2e', { s: [1, 1.8, 1], glow: 1 }), ball(0.12, 0, 0.65, 0.2, '#ffd15c', { s: [1, 1.8, 1], glow: 1.5 })], { cast: false })); g.add(tail);
    return { g, r: 1.2, voice: 420, move: (t, h) => { hop(g, t, h ? 0.9 : 0.16, h ? 6 : 6.5); tail.rotation.z = Math.sin(t * (h ? 18 : 8)) * 0.6; } };
  },
  () => { // Domeback
    const g = new T.Group(); const spots = []; for (let i = 0; i < 7; i++) { const a = i * 0.9; const t = i ? 0.85 : 0; spots.push(ball(0.3, Math.sin(t) * Math.cos(a) * 1.13, 0.55 + Math.cos(t) * 1.06, Math.sin(t) * Math.sin(a) * 1.23, '#f6cf7a', { s: [1, 0.5, 1], seg: 10 })); }
    g.add(mesh([paint(new T.SphereGeometry(1.2, 22, 10, 0, 6.3, 0, 1.6).scale(1, 0.95, 1.08).translate(0, 0.5, 0), '#c9644a'), rod(1.24, 1.15, 0.22, 0, 0.5, 0, '#f0b46a', { seg: 24 }), ...spots, ...[-1, 1].flatMap((s) => [ball(0.28, s * 0.75, 0.22, -0.6, '#8fbf7a', { s: [1, 0.8, 1] }), ball(0.28, s * 0.75, 0.22, 0.65, '#8fbf7a', { s: [1, 0.8, 1] })])]));
    const head = new T.Group(); head.position.set(0, 0.7, -1.15); head.add(mesh([ball(0.46, 0, 0.22, -0.28, '#a4d18a'), ...eyes(0.24, 0.4, -0.63, 0.12), ...cheeks(0.36, 0.18, -0.58), rod(0.2, 0.26, 0.6, 0, 0, 0.1, '#8fbf7a', { rot: [1.1, 0, 0] })])); g.add(head);
    return { g, r: 1.4, voice: 260, slow: 0.45, move: (t, h) => { hop(g, t, h ? 0.7 : 0.05, h ? 4 : 2.4); head.position.y = 0.7 + Math.sin(t * 2.4) * 0.08; head.rotation.z = h ? Math.sin(t * 8) * 0.3 : 0; } };
  },
  () => { // Swirlsnail
    const g = new T.Group(), sh = []; for (let i = 0; i < 26; i++) { const a = i * 0.42, r = 0.95 - i * 0.032; sh.push(ball(0.34 - i * 0.008, 0, 1.25 + Math.sin(a) * r * 0.82, 0.28 + Math.cos(a) * r * 0.82, i % 4 < 2 ? '#ff7fa8' : '#fff4e4', { s: [1.3, 1, 1], seg: 9 })); }
    g.add(mesh([ball(0.5, 0, 0.32, 0.1, '#c8f0dd', { s: [1, 0.62, 2.7] }), ball(0.46, 0, 0.75, -1.05, '#d8f8e8', { s: [1, 1.15, 0.9] }), ...cheeks(0.32, 0.72, -1.42), ...sh]));
    const st = [-1, 1].map((s) => { const e = new T.Group(); e.position.set(s * 0.2, 1.1, -1.1); e.add(mesh([rod(0.06, 0.08, 0.6, 0, 0.3, 0, '#d8f8e8', { seg: 7 }), ball(0.17, 0, 0.65, 0, '#ffffff', { seg: 10 }), ball(0.1, 0, 0.67, -0.1, '#1b2a33', { seg: 8 })])); g.add(e); return e; });
    return { g, r: 1.3, voice: 560, slow: 0.35, move: (t, h) => { const q = Math.sin(t * 3) * 0.06; g.scale.set(1 - q / 2, 1, 1 + q); g.position.y = h ? Math.abs(Math.sin(t * 4)) * 0.6 : 0; st.forEach((e, i) => { e.rotation.z = (i ? -1 : 1) * 0.25 + Math.sin(t * 2 + i) * 0.2; }); } };
  },
  () => { // Lanternfly (floats)
    const g = new T.Group(), b = new T.Group(); g.add(b); b.add(mesh([ball(0.42, 0, 0, -0.35, '#2d6470'), ball(0.6, 0, -0.08, 0.5, '#ffd36b', { s: [0.9, 0.9, 1.15], glow: 1.1 }), ...eyes(0.2, 0.1, -0.68, 0.14), rod(0.03, 0.03, 0.5, -0.15, 0.55, -0.45, '#2d6470', { seg: 5, rot: [0, 0, 0.3] }), rod(0.03, 0.03, 0.5, 0.15, 0.55, -0.45, '#2d6470', { seg: 5, rot: [0, 0, -0.3] }), ball(0.09, -0.22, 0.8, -0.45, '#8dffe0', { glow: 1.6, seg: 7 }), ball(0.09, 0.22, 0.8, -0.45, '#8dffe0', { glow: 1.6, seg: 7 })]));
    const w = [-1, 1].map((s) => { const e = new T.Group(); e.position.set(s * 0.25, 0.25, 0); e.add(mesh([ball(0.6, s * 0.65, 0, 0, '#a8fff0', { s: [1.1, 0.07, 0.65], glow: 0.7 })], { cast: false })); b.add(e); return e; });
    return { g, r: 1, voice: 900, move: (t, h) => { b.position.y = 2 + Math.sin(t * 1.8) * 0.5 + (h ? 0.8 : 0); w.forEach((e, i) => { e.rotation.z = (i ? 1 : -1) * Math.sin(t * 22) * 0.7; }); b.rotation.y = h ? t * 5 : 0; } };
  },
  () => { // Snowhoot
    const g = new T.Group(); g.add(mesh([ball(0.85, 0, 0.95, 0, '#ffffff', { s: [1, 1.15, 0.95] }), ball(0.62, 0, 0.8, -0.32, '#dff1fa', { s: [1, 1.15, 0.9] }), ball(0.36, -0.28, 1.42, -0.6, '#dff1fa', { s: [1, 1, 0.5] }), ball(0.36, 0.28, 1.42, -0.6, '#dff1fa', { s: [1, 1, 0.5] }), ...eyes(0.27, 1.44, -0.78, 0.16), paint(new T.ConeGeometry(0.13, 0.34, 8).rotateX(-1.9).translate(0, 1.22, -0.92), '#ffb03c'), ball(0.2, -0.3, 0.08, -0.35, '#ffb03c', { s: [1, 0.4, 1.4], seg: 9 }), ball(0.2, 0.3, 0.08, -0.35, '#ffb03c', { s: [1, 0.4, 1.4], seg: 9 }), paint(new T.ConeGeometry(0.16, 0.4, 7).rotateZ(0.35).translate(-0.45, 2, -0.1), '#c4dfee'), paint(new T.ConeGeometry(0.16, 0.4, 7).rotateZ(-0.35).translate(0.45, 2, -0.1), '#c4dfee')]));
    const w = [-1, 1].map((s) => { const e = new T.Group(); e.position.set(s * 0.8, 1.35, 0); e.add(mesh([ball(0.3, s * 0.05, -0.42, 0, '#c4dfee', { s: [0.45, 1.8, 1.1] })])); g.add(e); return e; });
    return { g, r: 1.1, voice: 640, move: (t, h) => { hop(g, t, h ? 1.1 : 0.1, h ? 5 : 5); g.rotation.z = Math.sin(t * 5) * 0.1; w.forEach((e, i) => { e.rotation.z = (i ? 1 : -1) * (0.15 + (h ? Math.abs(Math.sin(t * 14)) * 1.5 : 0.05)); }); } };
  },
  () => { // Sky whale (big!)
    const g = new T.Group(), b = new T.Group(); g.add(b);
    const top = '#5a9fb8', belly = '#ffe9cf', bl = []; for (let i = 0; i < 12; i++) bl.push(ball(0.55, Math.sin(i * 2.4) * 3.6, 4.6 - Math.abs(Math.sin(i * 2.4)) * 1.5, -5 + i * 1.1, '#ffd98a', { glow: 1, seg: 14 }));
    b.add(mesh([ball(6, 0, 0, -1, top, { s: [1, 0.85, 1.75], seg: 32 }), ball(5.7, 0, -0.9, -1.6, belly, { s: [0.97, 0.78, 1.66], seg: 28 }), ball(0.8, -5.1, 0.4, -6.2, '#1b2a33'), ball(0.8, 5.1, 0.4, -6.2, '#1b2a33'), ball(0.28, -5.6, 0.8, -6.6, '#ffffff', { glow: 0.8, seg: 8 }), ball(0.28, 5.6, 0.8, -6.6, '#ffffff', { glow: 0.8, seg: 8 }), ...bl], { cast: false }));
    const fins = [-1, 1].map((s) => { const e = new T.Group(); e.position.set(s * 5, -1.5, -2); e.add(mesh([ball(3, s * 3, 0, 0.8, top, { s: [1.3, 0.16, 0.6] })], { cast: false })); b.add(e); return e; });
    const tail = new T.Group(); tail.position.set(0, 0.3, 8); tail.add(mesh([ball(2, 0, 0, 1.4, top, { s: [0.8, 0.7, 2] }), ball(2.4, -2.4, 0.2, 5, top, { s: [1.3, 0.16, 0.7], rot: [0, 0.4, 0] }), ball(2.4, 2.4, 0.2, 5, top, { s: [1.3, 0.16, 0.7], rot: [0, -0.4, 0] })], { cast: false })); b.add(tail);
    return { g, r: 14, voice: 150, whale: 1, move: (t, h) => { fins.forEach((e, i) => { e.rotation.z = (i ? 1 : -1) * Math.sin(t * 1.3) * 0.4; }); tail.rotation.x = Math.sin(t * 1.3 + 1) * 0.3; b.position.y = Math.sin(t * 1.3) * 1.2; b.rotation.z = h ? t * 2.2 : 0; } };
  },
  () => { // Sunmane
    const g = new T.Group(); g.add(mesh([ball(0.62, 0, 0.95, 0.35, '#ffc247', { s: [1, 0.92, 1.3] }), ball(0.4, 0, 0.82, 0.05, '#fff0c4', { s: [1, 0.9, 1.1] }), ...[-1, 1].flatMap((s) => [ball(0.2, s * 0.36, 0.25, -0.15, '#f5ad33', { s: [1, 1.5, 1.1] }), ball(0.2, s * 0.36, 0.25, 0.85, '#f5ad33', { s: [1, 1.5, 1.1] })])]));
    const head = new T.Group(); head.position.set(0, 1.55, -0.6); head.add(mesh([ball(0.56, 0, 0, -0.1, '#ffcf5e'), ball(0.25, 0, -0.16, -0.56, '#fff0c4', { s: [1.25, 0.85, 0.9] }), ball(0.1, 0, -0.04, -0.8, '#a8401c', { seg: 8, s: [1.3, 0.8, 0.8] }), ...eyes(0.24, 0.14, -0.58, 0.13), ...cheeks(0.42, -0.1, -0.5), ball(0.17, -0.42, 0.5, -0.12, '#ffcf5e', { seg: 9 }), ball(0.17, 0.42, 0.5, -0.12, '#ffcf5e', { seg: 9 })])); g.add(head);
    const mane = new T.Group(); mane.position.z = 0.12; const tufts = []; for (let i = 0; i < 12; i++) { const a = i * 0.5236; tufts.push(ball(0.3, Math.cos(a) * 0.62, Math.sin(a) * 0.62, 0, i % 2 ? '#ff6a1f' : '#ff9a2e', { s: [1, 1, 0.75], glow: 0.55, seg: 10 }), ball(0.17, Math.cos(a + 0.26) * 0.9, Math.sin(a + 0.26) * 0.9, 0.06, '#ffe071', { glow: 1, seg: 8 })); } mane.add(mesh(tufts)); head.add(mane);
    const tail = new T.Group(); tail.position.set(0, 1.15, 1.1); tail.add(mesh([rod(0.06, 0.08, 0.9, 0, 0.4, 0.15, '#f5ad33', { seg: 7, rot: [0.35, 0, 0] }), ball(0.2, 0, 0.95, 0.32, '#ff6a1f', { s: [1, 1.5, 1], glow: 0.8, seg: 10 })])); g.add(tail);
    return { g, r: 1.3, voice: 330, move: (t, h) => { hop(g, t, h ? 0.9 : 0.12, h ? 5 : 5.5); mane.rotation.z = Math.sin(t * 1.2) * 0.25 + (h ? t * 3 : 0); const k = 1 + Math.sin(t * 5) * 0.05; mane.scale.set(k, k, 1); head.rotation.z = Math.sin(t * 1.7) * 0.08; tail.rotation.z = Math.sin(t * (h ? 12 : 4)) * 0.5; } };
  },
  () => { // Flarechick
    const g = new T.Group(); g.add(mesh([ball(0.7, 0, 0.8, 0, '#ffe071', { s: [1, 1, 1.05], glow: 0.12 }), ball(0.46, 0, 0.66, -0.34, '#fff6d0'), ...eyes(0.27, 1, -0.58, 0.15), ...cheeks(0.46, 0.8, -0.55), paint(new T.ConeGeometry(0.13, 0.32, 8).rotateX(-1.571).translate(0, 0.86, -0.82), '#ff7a2e'), ball(0.17, -0.25, 0.07, -0.2, '#ff7a2e', { s: [1, 0.4, 1.5], seg: 9 }), ball(0.17, 0.25, 0.07, -0.2, '#ff7a2e', { s: [1, 0.4, 1.5], seg: 9 })]));
    const fire = [[0, 1.4, -0.1, 0.17], [-0.16, 1.36, 0.06, 0.13], [0.16, 1.36, 0.06, 0.13], [0, 0.95, 0.72, 0.18], [-0.2, 0.88, 0.68, 0.14], [0.2, 0.88, 0.68, 0.14]].map(([x, y, z, r], i) => { const e = new T.Group(); e.position.set(x, y, z); if (i > 2) e.rotation.x = 0.9; e.add(mesh([ball(r, 0, r * 1.5, 0, i % 3 ? '#ff8a2e' : '#ff5a1f', { s: [1, 2.3, 1], glow: 0.9, seg: 9 })], { cast: false })); g.add(e); return e; });
    const w = [-1, 1].map((s) => { const e = new T.Group(); e.position.set(s * 0.62, 0.95, 0.05); e.add(mesh([ball(0.3, s * 0.1, -0.18, 0.05, '#ffb63d', { s: [0.5, 1.15, 1.2], glow: 0.2 })])); g.add(e); return e; });
    return { g, r: 0.9, voice: 1250, move: (t, h) => { hop(g, t, h ? 1.8 : 0.35, h ? 4.5 : 6); w.forEach((e, i) => { e.rotation.z = (i ? 1 : -1) * (h ? 0.4 + Math.abs(Math.sin(t * 20)) * 1.4 : 0.1 + Math.abs(Math.sin(t * 6)) * 0.25); }); fire.forEach((e, i) => { e.scale.y = 1 + Math.sin(t * 9 + i * 1.7) * 0.22; }); } };
  },
];

// ---- asteroid belt ----
export class Belt {
  constructor(rockGeo) {
    const rand = rng(77), n = BELT.count, m = this.mesh = new T.InstancedMesh(rockGeo, solid, n), M = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), c = new T.Color(); this.rocks = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + rand() * 0.02, r = BELT.r + (rand() - 0.5) * 130, s = 2.5 + rand() ** 3 * 16, p = V(Math.cos(a) * r, (rand() - 0.5) * 70, Math.sin(a) * r);
      M.compose(p, q.setFromEuler(e.set(rand() * 6, rand() * 6, 0)), V(s, s * (0.8 + rand() * 0.4), s)); m.setMatrixAt(i, M); m.setColorAt(i, c.setHSL(0.05 + rand() * 0.07, 0.25, 0.42 + rand() * 0.2)); this.rocks.push({ p, r: s * 1.15 });
    }
    m.computeBoundingSphere();
    this.spots = Array.from({ length: BELT_N }, (_, i) => { const R = this.rocks[Math.floor(((i + 0.37) / BELT_N) * n)]; return R.p.clone().add(V(0, R.r + 9, 0)); });
  }
}

// ---- sky, sun and drifting star dust ----
export function bakeSky(renderer, size) {
  const rt = new T.WebGLCubeRenderTarget(size, { type: T.HalfFloatType, generateMipmaps: false }), s = new T.Scene();
  const m = new T.Mesh(new T.SphereGeometry(10, 32, 16), new T.ShaderMaterial({ side: T.BackSide, vertexShader: 'varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 vP; ${GLSL_NOISE}
    float f6(vec3 p){ float s=0.,a=.5; for(int i=0;i<7;i++){ s+=a*vn(p); p=p*2.07+3.3; a*=.52; } return s; }
    void main(){ vec3 d=normalize(vP); vec3 q=d*2.1; vec3 w=vec3(f6(q+1.7),f6(q+8.2),f6(q+4.9)); float n=f6(q+w*1.9), n2=f6(d*3.3+w*1.3+20.);
      vec3 ax=normalize(vec3(.35,.86,.25)); float band=exp(-pow((dot(d,ax)+(w.x-.5)*.55)*2.5,2.));
      vec3 c=mix(vec3(.004,.016,.03),vec3(.008,.045,.062),smoothstep(-.7,.8,d.y+n*.4));
      float cloud=band*smoothstep(.42,.86,n); c+=mix(vec3(.02,.13,.15),vec3(.42,.13,.09),smoothstep(.4,.75,w.y))*cloud*1.05; c+=vec3(.75,.38,.14)*band*pow(smoothstep(.56,.95,n),2.)*.8;
      c+=vec3(.03,.16,.13)*smoothstep(.55,.85,n2)*(1.-band)*.5; c*=1.-.72*smoothstep(.5,.72,n2)*band; gl_FragColor=vec4(c,1.); }` }));
  s.add(m); const cam = new T.CubeCamera(0.1, 20, rt); cam.update(renderer, s); m.geometry.dispose(); m.material.dispose(); return rt.texture;
}
export function makeStars() {
  const n = 5200, rand = rng(9), p = new Float32Array(n * 3), k = new Float32Array(n * 2), c = new Float32Array(n * 3), pal = ['#ffffff', '#ffe2b8', '#bfe6ff', '#ffc9b0', '#d6fff0'].map((x) => new T.Color(x)), ax = V(0.35, 0.86, 0.25).normalize(), v = V();
  for (let i = 0; i < n; i++) { do { const z = rand() * 2 - 1, a = rand() * 6.283, s = Math.sqrt(1 - z * z); v.set(s * Math.cos(a), z, s * Math.sin(a)); } while (Math.abs(v.dot(ax)) > 0.3 && rand() < 0.45); p.set([v.x, v.y, v.z], i * 3); k.set([0.6 + rand() ** 9 * 4.2, rand() * 60], i * 2); const q = pal[(rand() * 5) | 0]; c.set([q.r, q.g, q.b], i * 3); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setAttribute('k', new T.BufferAttribute(k, 2)); g.setAttribute('c', new T.BufferAttribute(c, 3));
  const m = new T.Points(g, new T.ShaderMaterial({ uniforms: { uTime: time, uPx: { value: 1 } }, transparent: true, depthWrite: false, depthTest: true, blending: T.AdditiveBlending,
    vertexShader: 'attribute vec2 k; attribute vec3 c; uniform float uTime,uPx; varying vec3 vC; varying float vS; void main(){ vec4 q=projectionMatrix*vec4(mat3(viewMatrix)*position*100.,1.); gl_Position=q.xyww; gl_Position.z=q.w*.99999; float tw=.75+.25*sin(uTime*(1.+fract(k.y)*2.5)+k.y); vS=k.x; vC=c*tw; gl_PointSize=(1.6+k.x*2.1)*uPx; }',
    fragmentShader: 'varying vec3 vC; varying float vS; void main(){ vec2 q=gl_PointCoord*2.-1.; float d=length(q); float a=pow(max(0.,1.-d),2.2); if(vS>1.8) a+=.5*pow(max(0.,1.-abs(q.x*q.y)*30.),4.)*(1.-d); gl_FragColor=vec4(vC*a*(.6+min(vS,2.)*.6),a); }' }));
  m.frustumCulled = false; m.renderOrder = -1; return m;
}
export function makeSun() {
  const g = new T.Group(); // just the glow: the Sun itself is a world now, in planets.js
  const halo = new T.Mesh(new T.PlaneGeometry(1, 1), new T.ShaderMaterial({ uniforms: { uTime: time, uOn: { value: 1 } }, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    vertexShader: `varying vec2 vU; void main(){ vU=uv*2.-1.; vec4 c=viewMatrix*vec4(0.,0.,0.,1.); c.xy+=vU*${(SUN_R * 5).toFixed(1)}; gl_Position=projectionMatrix*c; }`,
    fragmentShader: `uniform float uTime,uOn; varying vec2 vU; ${GLSL_NOISE} void main(){ float d=length(vU); float a=atan(vU.y,vU.x); float r=vn(vec3(cos(a)*3.,sin(a)*3.,uTime*.12)); float g=pow(max(0.,1.-d),3.2)*(.55+.5*r)*smoothstep(.12,.21,d)*uOn; gl_FragColor=vec4(vec3(1.,.55,.2)*g,g); }` }));
  halo.frustumCulled = false; halo.renderOrder = 3; g.add(halo); g.halo = halo; return g;
}
export function makeDust() {
  const n = 420, L = 160, rand = rng(4), p = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) p[i] = rand() * L;
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3));
  const m = new T.Points(g, new T.ShaderMaterial({ uniforms: { uScale: { value: 600 }, uOn: { value: 1 } }, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    vertexShader: `uniform float uScale,uOn; varying float vA; void main(){ vec3 q=mod(position-cameraPosition,${L}.)-${L / 2}.; vec4 v=viewMatrix*vec4(cameraPosition+q,1.); gl_Position=projectionMatrix*v; vA=smoothstep(${L / 2}.,20.,length(q))*smoothstep(1.,8.,-v.z)*uOn; gl_PointSize=max(1.5,.14*uScale/max(1.,-v.z)); }`,
    fragmentShader: 'varying float vA; void main(){ float d=length(gl_PointCoord*2.-1.); float a=max(0.,1.-d)*vA*.7; gl_FragColor=vec4(vec3(.8,.95,1.)*a,a); }' }));
  m.frustumCulled = false; return m;
}
