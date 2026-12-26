import * as T from '../vendor/three.js';
import { PLANETS, PER_WORLD, JUMBO_RING, RING_N, SUN } from './world.js';
import { makeNoise, rng, clamp, lerp, smooth, GLSL_NOISE } from './noise.js';
import { time, patch, solid, WORLD_VERT, paint, merge, ball, rod } from './materials.js';

const col = (h) => new T.Color(h);
const ramp = (stops) => { // [[height, color], ...]
  const s = stops.map(([h, c]) => [h, col(c)]);
  return (h, out) => {
    if (h <= s[0][0]) return out.copy(s[0][1]);
    for (let i = 1; i < s.length; i++) if (h < s[i][0]) return out.copy(s[i - 1][1]).lerp(s[i][1], (h - s[i - 1][0]) / (s[i][0] - s[i - 1][0]));
    return out.copy(s[s.length - 1][1]);
  };
};
const shore = (h, k = 0.7) => (h > 0 ? 0.6 + h * k : h);

// How each world looks: ground height (in units above sea level), colors, water and plants.
const LOOKS = {
  clover: {
    h: (x, y, z, N) => {
      const e = N.fbm(x * 1.35, y * 1.35, z * 1.35, 5) * 32 + 2.5, m = smooth(0.05, 0.4, N.n(x * 1.1 + 7, y * 1.1, z * 1.1));
      return shore(e) + (e > 1 ? m * smooth(1, 7, e) * (1 - Math.abs(N.n(x * 3, y * 3, z * 3)) * 2) * 9 : 0);
    },
    ramp: [[-9, '#1d5a6b'], [-0.5, '#d8c48a'], [1.1, '#f0dc9c'], [2, '#7cc455'], [6, '#4aa84f'], [11, '#3c8a50'], [14, '#9b9484'], [17, '#f7faf5']],
    cliff: '#8a7560', sea: { a: '#4fd8d0', b: '#0e6f9e', foam: '#ffffff' },
    props: [['puffTree', 190, 1.6, 10], ['flower', 420, 1.5, 9], ['grass', 2800, 1.5, 10], ['rock', 40, 1, 14]],
  },
  button: {
    h: (x, y, z, N, L) => {
      let h = N.fbm(x * 2, y * 2, z * 2, 3) * 2.5 + 2;
      for (const c of L.craters) {
        const d = Math.acos(clamp(x * c.x + y * c.y + z * c.z, -1, 1)) / c.r;
        if (d < 1.5) h += d < 1 ? (d * d - 1) * c.d + c.d * 0.35 * smooth(0.6, 1, d) : c.d * 0.35 * (1 - smooth(1, 1.5, d));
      }
      return h;
    },
    ramp: [[-3, '#8d94b0'], [0, '#a9afc6'], [2, '#c9cddb'], [4, '#eceef2']], cliff: '#9aa0b8',
    props: [['rock', 50, -9, 9], ['pebble', 260, -9, 9]],
  },
  ember: {
    h: (x, y, z, N) => {
      const r = 1 - Math.abs(N.fbm(x * 1.5, y * 1.5, z * 1.5, 4)) * 2.6;
      return shore(N.fbm(x * 1.2 + 4, y * 1.2, z * 1.2, 4) * 20 + 2 + smooth(0.55, 1, r) * 6, 0.8);
    },
    ramp: [[-5, '#ff7a1f'], [0, '#5a2b2b'], [1, '#48303a'], [5, '#5b3c47'], [10, '#7d5560'], [14, '#c98d84']], cliff: '#33232d',
    sea: { a: '#ffb02e', b: '#f0400f', foam: '#fff0a0', lava: 1 }, cracks: 1,
    props: [['shard', 110, 1.4, 14], ['vent', 34, 1.2, 8], ['emberBush', 120, 1.4, 9], ['pebble', 220, 1, 12]],
  },
  saffron: {
    h: (x, y, z, N) => {
      const w = N.n(x * 1.5, y * 1.5, z * 1.5) * 2;
      const dune = Math.pow(0.5 + 0.5 * Math.sin((x * 5 + y * 3 + z * 6 + w * 2) * 1.6), 1.6) * 2.4;
      const m = N.fbm(x * 1.5 + 3, y * 1.5 + 1, z * 1.5, 3);
      const mesa = smooth(0.12, 0.17, m) * 7 + smooth(0.24, 0.28, m) * 7;
      return shore(N.fbm(x * 1.1, y * 1.1, z * 1.1, 3) * 13 + 3.4 + dune * (1 - smooth(0.05, 0.12, m)), 0.8) + mesa;
    },
    ramp: [[-5, '#3d8f86'], [0, '#8fbf6a'], [1.4, '#e8b45a'], [5, '#f3c873'], [9, '#e39a55'], [14, '#d0714a'], [22, '#f0a56c']], cliff: '#b8553c',
    sea: { a: '#5fe0c0', b: '#17808a', foam: '#ffffff' }, bands: 1,
    props: [['cactus', 130, 2, 10], ['palm', 60, 0.7, 2.2], ['redRock', 60, 2, 20], ['pebble', 240, 1, 12]],
  },
  taffy: {
    h: (x, y, z, N) => shore(N.fbm(x * 1.6, y * 1.6, z * 1.6, 2) * 22 + 2.6, 0.75) + (0.5 + 0.5 * N.n(x * 6, y * 6, z * 6)) * 1.1,
    ramp: [[-6, '#e8718f'], [0, '#fff0dc'], [1.6, '#ffe3ea'], [3, '#ff9fc4'], [6, '#c9f0dc'], [9, '#8adcc8'], [12, '#fff7f0']], cliff: '#9a5a48',
    sea: { a: '#ffd0dc', b: '#f27a9c', foam: '#ffffff' },
    props: [['lollipop', 120, 1.6, 12], ['cane', 80, 1.4, 12], ['gumdrop', 230, 1.2, 12], ['sprinkle', 900, 1, 12]],
  },
  glimmer: {
    h: (x, y, z, N) => shore(N.fbm(x * 1.5, y * 1.5, z * 1.5, 4) * 24 + 2, 0.7),
    ramp: [[-6, '#0d5a66'], [0, '#153f4a'], [1.5, '#1c4c50'], [5, '#20605a'], [9, '#2f6f7d'], [13, '#6fb6b0']], cliff: '#1a3340',
    sea: { a: '#4dffd8', b: '#0a8f8a', foam: '#d8fff0', glow: 1 }, spots: 1, dark: 0.45,
    props: [['mushroom', 170, 1.4, 12], ['glowGrass', 900, 1.2, 10], ['glowBulb', 140, 1.2, 11], ['rock', 30, 1, 12]],
  },
  sun: {
    h: (x, y, z, N) => shore(N.fbm(x * 1.7, y * 1.7, z * 1.7, 3) * 26 + 3, 0.6) + (0.5 + 0.5 * N.n(x * 7, y * 7, z * 7)) * 1.2,
    ramp: [[-5, '#ffd76a'], [10, '#ff9a2e']], cliff: '#e8641c', sea: { a: '#fff2a8', b: '#ffa62b', foam: '#ffffff', lava: 1, sun: 1 }, plasma: 1,
    props: [['sunflower', 260, 1.3, 14], ['flameTree', 170, 1.4, 14], ['sunSpire', 70, 1.2, 14], ['sunTuft', 1300, 1.1, 14]],
  },
  frostbell: {
    h: (x, y, z, N) => {
      const e = N.fbm(x * 1.4, y * 1.4, z * 1.4, 5) * 30 + 2.5;
      return shore(e, 0.75) + (e > 3 ? smooth(3, 8, e) * smooth(0.1, 0.45, N.n(x * 2, y * 2 + 5, z * 2)) * 11 : 0);
    },
    ramp: [[-6, '#6fb4d6'], [0, '#bfe4f2'], [1.5, '#eef8fb'], [8, '#ffffff'], [16, '#e4f0fa']], cliff: '#7f9fb8',
    sea: { a: '#d4f4fb', b: '#7cc7e2', foam: '#ffffff', ice: 1 }, sparkle: 1,
    props: [['pine', 220, 1.6, 13], ['iceSpike', 110, 0.8, 16], ['snowball', 160, 1, 10], ['rock', 24, 1, 12]],
  },
};

// ---- plants and rocks, each built from simple shapes (about 1 unit = half an astronaut) ----
const wob = (g, amt, seed) => { // make round things a little lumpy
  const N = makeNoise(seed), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + N.n(x * 1.3 + 9, y * 1.3, z * 1.3) * amt; p.setXYZ(i, x * k, y * k, z * k); }
  g.computeVertexNormals(); return g;
};
const cone = (r, h, y, c, o = {}) => paint(new T.ConeGeometry(r, h, o.seg || 9).translate(o.x || 0, y, o.z || 0), c, o.glow, o.sway);
const PROPS = {
  puffTree: { solid: 0.6, size: [0.8, 1.5], make: () => merge([rod(0.22, 0.38, 3, 0, 1.4, 0, '#8a5a3c'), ball(1.7, 0, 4.1, 0, '#57b84f', { sway: 0.004 }), ball(1.2, 1.1, 3.4, 0.5, '#49a64c', { sway: 0.004 }), ball(1.15, -0.9, 3.5, -0.7, '#6bc95a', { sway: 0.004 })]) },
  flower: { size: [0.6, 1.2], tint: ['#ff6b57', '#ffffff', '#ffd15c', '#f58ac0'], make: () => { const l = [rod(0.03, 0.04, 0.7, 0, 0.35, 0, '#9fd86b', { seg: 5, sway: 0.1 })]; for (let i = 0; i < 5; i++) { const a = i * 1.257; l.push(ball(0.15, Math.cos(a) * 0.18, 0.75, Math.sin(a) * 0.18, '#ffffff', { s: [1, 0.5, 1], seg: 7, sway: 0.1 })); } return merge(l); } },
  grass: { size: [0.6, 1.3], flat: 1, make: () => merge([cone(0.09, 0.8, 0.4, '#66b84a', { seg: 4, sway: 0.18 }), cone(0.08, 0.6, 0.3, '#8bd35c', { seg: 4, x: 0.18, sway: 0.18 }), cone(0.08, 0.7, 0.32, '#57a847', { seg: 4, x: -0.12, z: 0.14, sway: 0.18 })]) },
  rock: { solid: 1.1, size: [0.6, 1.9], make: () => paint(wob(new T.IcosahedronGeometry(1, 1).scale(1.1, 0.8, 1), 0.5, 3), '#a7a59c') },
  redRock: { solid: 1.3, size: [0.8, 2.4], make: () => merge([paint(wob(new T.CylinderGeometry(0.8, 1.3, 2.4, 9, 3).toNonIndexed().translate(0, 1, 0), 0.3, 5), '#c4603f'), paint(wob(new T.CylinderGeometry(1.1, 0.8, 0.7, 9, 1).toNonIndexed().translate(0, 2.4, 0), 0.3, 6), '#e08a58')]) },
  pebble: { size: [0.15, 0.5], flat: 1, make: () => paint(new T.IcosahedronGeometry(1, 0).scale(1, 0.7, 1), '#b3a8a4') },
  shard: { solid: 0.9, size: [0.7, 1.7], make: () => merge([paint(new T.ConeGeometry(0.7, 4, 5).toNonIndexed().rotateZ(0.12).translate(0, 1.6, 0), '#3b2c3c'), paint(new T.ConeGeometry(0.5, 2.6, 5).toNonIndexed().rotateZ(-0.5).translate(0.9, 0.9, 0.2), '#5a3c4a'), paint(new T.ConeGeometry(0.28, 1.7, 5).toNonIndexed().rotateX(0.5).translate(-0.4, 0.6, 0.7), '#ff8a3c', 0.9)]) },
  vent: { solid: 1.2, size: [0.8, 1.4], make: () => merge([paint(new T.CylinderGeometry(0.7, 1.7, 1.5, 11, 1, true).translate(0, 0.6, 0), '#4b2f38'), paint(new T.CircleGeometry(0.72, 12).rotateX(-Math.PI / 2).translate(0, 1.2, 0), '#ff9a2e', 1.6)]) },
  emberBush: { size: [0.6, 1.2], make: () => { const l = []; for (let i = 0; i < 6; i++) { const a = i * 1.05; l.push(rod(0.03, 0.06, 1.1, Math.cos(a) * 0.25, 0.5, Math.sin(a) * 0.25, '#7a4048', { seg: 5, rot: [Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5] }), ball(0.13, Math.cos(a) * 0.52, 1, Math.sin(a) * 0.52, '#ffa53c', { seg: 7, glow: 1 })); } return merge(l); } },
  cactus: { solid: 0.6, size: [0.8, 1.6], make: () => merge([paint(new T.CapsuleGeometry(0.42, 2.2, 5, 10).translate(0, 1.4, 0), '#4f9f5c'), paint(new T.CapsuleGeometry(0.25, 0.8, 4, 8).translate(0.95, 1.8, 0), '#5fb068'), rod(0.22, 0.22, 0.7, 0.6, 1.35, 0, '#5fb068', { rot: [0, 0, 1.57] }), paint(new T.CapsuleGeometry(0.22, 0.6, 4, 8).translate(-0.85, 1.4, 0), '#5fb068'), rod(0.2, 0.2, 0.6, -0.5, 1.1, 0, '#5fb068', { rot: [0, 0, 1.57] }), ball(0.24, 0, 2.95, 0, '#ff7aa0', { seg: 9 })]) },
  palm: { solid: 0.5, size: [0.9, 1.4], make: () => { const l = [rod(0.18, 0.32, 4, 0, 1.9, 0, '#a9744a')]; for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.283; l.push(paint(new T.SphereGeometry(1, 8, 5).scale(1.35, 0.1, 0.34).translate(1.2, 0, 0).rotateZ(-0.35).rotateY(a).translate(0, 4, 0), i % 2 ? '#4fb06a' : '#3d9a5e', 0, 0.003)); } return merge(l); } },
  lollipop: { solid: 0.4, size: [0.8, 1.6], tint: ['#ffffff', '#ffd9a0', '#bfeaff', '#ffc4dc'], make: () => { const l = [rod(0.11, 0.11, 3.2, 0, 1.5, 0, '#ffffff')]; for (let i = 0; i < 5; i++) l.push(paint(new T.TorusGeometry(0.2 + i * 0.27, 0.17, 7, 22).translate(0, 4.1, 0), i % 2 ? '#ffffff' : '#ff5f7e')); return merge(l); } },
  cane: { solid: 0.4, size: [0.8, 1.7], make: () => { const l = []; for (let i = 0; i < 8; i++) l.push(rod(0.19, 0.19, 0.4, 0, 0.2 + i * 0.4, 0, i % 2 ? '#ffffff' : '#ff4f63')); for (let i = 0; i < 6; i++) { const a = (i + 0.5) * 0.524; l.push(rod(0.19, 0.19, 0.42, 0.7 - Math.cos(a) * 0.7, 3.2 + Math.sin(a) * 0.7, 0, i % 2 ? '#ffffff' : '#ff4f63', { rot: [0, 0, -a] })); } return merge(l); } },
  gumdrop: { size: [0.4, 1.1], tint: ['#ff7a6b', '#ffd15c', '#7fdca8', '#8ccfff', '#d9a2f0'], make: () => paint(new T.SphereGeometry(1, 14, 8, 0, 6.3, 0, 1.75).scale(1, 1.15, 1), '#ffffff', 0.12) },
  sprinkle: { size: [0.5, 1], flat: 1, tint: ['#ff5f7e', '#ffd15c', '#53c9a0', '#58b8f0', '#ffffff'], make: () => paint(new T.CapsuleGeometry(0.1, 0.4, 3, 6).rotateZ(1.57).translate(0, 0.08, 0), '#ffffff') },
  mushroom: { solid: 0.6, size: [0.7, 2.2], tint: ['#ffffff', '#9ff5ff', '#ffc9a8'], make: () => { const l = [rod(0.28, 0.45, 2.4, 0, 1.1, 0, '#d9efe0', { glow: 0.12 }), paint(new T.SphereGeometry(1.6, 20, 9, 0, 6.3, 0, 1.6).scale(1, 0.75, 1).translate(0, 2.1, 0), '#2fb8b0', 0.28)]; for (let i = 0; i < 7; i++) { const a = i * 2.4, t = 0.35 + (i % 3) * 0.32; l.push(ball(0.2, Math.sin(t) * Math.cos(a) * 1.58, 2.1 + Math.cos(t) * 1.18, Math.sin(t) * Math.sin(a) * 1.58, '#f4ffe0', { seg: 7, glow: 0.7 })); } return merge(l); } },
  glowGrass: { size: [0.6, 1.4], flat: 1, make: () => merge([cone(0.06, 1, 0.5, '#2fae9a', { seg: 4, sway: 0.15, glow: 0.3 }), ball(0.09, 0, 1.05, 0, '#b8ffe0', { seg: 6, sway: 0.15, glow: 1.4 }), cone(0.06, 0.6, 0.3, '#2a8f88', { seg: 4, x: 0.2, sway: 0.15, glow: 0.2 })]) },
  glowBulb: { size: [0.5, 1.2], make: () => { const l = []; for (let i = 0; i < 4; i++) { const a = i * 1.57, r = 0.4 + (i % 2) * 0.2; l.push(rod(0.04, 0.06, 1 + i * 0.3, Math.cos(a) * r, 0.5 + i * 0.15, Math.sin(a) * r, '#3f8f7f', { seg: 5 }), ball(0.25, Math.cos(a) * r, 1.05 + i * 0.3, Math.sin(a) * r, '#ffb56b', { seg: 10, glow: 1.1 })); } return merge(l); } },
  pine: { solid: 0.6, size: [0.8, 1.7], make: () => merge([rod(0.22, 0.3, 1.2, 0, 0.5, 0, '#6d5348'), cone(1.7, 2, 1.8, '#2f7a6a', { sway: 0.003 }), cone(1.35, 0.7, 2.6, '#ffffff', { sway: 0.003 }), cone(1.35, 1.8, 3.1, '#368573', { sway: 0.003 }), cone(1.0, 0.6, 3.8, '#ffffff', { sway: 0.003 }), cone(0.95, 1.5, 4.3, '#3f927d', { sway: 0.003 }), cone(0.62, 0.8, 4.9, '#ffffff', { sway: 0.003 })]) },
  iceSpike: { solid: 0.7, size: [0.5, 1.7], make: () => merge([paint(new T.ConeGeometry(0.55, 3.6, 6).toNonIndexed().translate(0, 1.5, 0), '#a6e6fa', 0.28), paint(new T.ConeGeometry(0.38, 2.3, 6).toNonIndexed().rotateZ(-0.45).translate(0.7, 0.8, 0), '#d3f4ff', 0.25), paint(new T.ConeGeometry(0.34, 2, 6).toNonIndexed().rotateX(0.5).translate(-0.2, 0.7, 0.6), '#8fd8f2', 0.28)]) },
  sunflower: { size: [0.8, 1.7], make: () => { const l = [rod(0.06, 0.08, 1.9, 0, 0.95, 0, '#c9a233', { seg: 6, sway: 0.03 })]; for (let i = 0; i < 11; i++) { const a = i * 0.5712; l.push(ball(0.2, Math.cos(a) * 0.42, 2 + Math.sin(a) * 0.42, 0, i % 2 ? '#fff0a0' : '#ffd23f', { s: [1, 1, 0.4], seg: 8, glow: 0.5, sway: 0.03 })); } l.push(ball(0.33, 0, 2, 0, '#a8401c', { s: [1, 1, 0.55], sway: 0.03 })); return merge(l); } },
  flameTree: { solid: 0.6, size: [0.8, 1.6], make: () => { const flame = (r, h, y, c, glow) => { const p = []; for (let i = 0; i <= 10; i++) { const t = i / 10; p.push(new T.Vector2(Math.sin(Math.PI * Math.pow(t, 0.62)) * r, t * h)); } return paint(new T.LatheGeometry(p, 16).translate(0, y, 0), c, glow, 0.004); }; return merge([rod(0.2, 0.34, 1.8, 0, 0.8, 0, '#a5441c'), flame(1.5, 4.2, 1.3, '#f0561d', 0.25), flame(1, 2.4, 1.1, '#ffb02e', 0.5), ball(0.24, 1.35, 2.6, 0.3, '#fff0a0', { glow: 0.8, seg: 8, sway: 0.004 }), ball(0.2, -1.1, 3.3, -0.6, '#fff0a0', { glow: 0.8, seg: 8, sway: 0.004 }), ball(0.2, 0.1, 2.2, 1.5, '#fff0a0', { glow: 0.8, seg: 8, sway: 0.004 })]); } },
  sunSpire: { solid: 0.8, size: [0.7, 1.7], make: () => merge([paint(new T.ConeGeometry(0.6, 4, 5).toNonIndexed().translate(0, 1.7, 0), '#ffe27a', 0.5), paint(new T.ConeGeometry(0.4, 2.4, 5).toNonIndexed().rotateZ(-0.45).translate(0.75, 0.9, 0), '#ff9d7a', 0.45), paint(new T.ConeGeometry(0.34, 2, 5).toNonIndexed().rotateX(0.5).translate(-0.3, 0.7, 0.6), '#fff4c0', 0.5)]) },
  sunTuft: { size: [0.6, 1.3], flat: 1, make: () => merge([cone(0.09, 0.8, 0.4, '#ffe071', { seg: 4, sway: 0.18, glow: 0.35 }), cone(0.08, 0.55, 0.28, '#ffb63d', { seg: 4, x: 0.18, sway: 0.18, glow: 0.3 }), cone(0.08, 0.65, 0.3, '#ffcf52', { seg: 4, x: -0.12, z: 0.14, sway: 0.18, glow: 0.3 })]) },
  snowball: { size: [0.3, 0.9], make: () => ball(1, 0, 0.3, 0, '#ffffff', { s: [1.2, 0.7, 1] }) },
};

const V = (x, y, z) => new T.Vector3(x, y, z);
const FACES = [[V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)], [V(-1, 0, 0), V(0, 0, 1), V(0, 1, 0)], [V(0, 1, 0), V(0, 0, 1), V(1, 0, 0)], [V(0, -1, 0), V(1, 0, 0), V(0, 0, 1)], [V(0, 0, 1), V(1, 0, 0), V(0, 1, 0)], [V(0, 0, -1), V(0, 1, 0), V(1, 0, 0)]];
function cubeSphere(N, each) { // each(direction, vertexIndex)
  const count = 6 * (N + 1) * (N + 1), idx = new Uint32Array(6 * N * N * 6), d = V(); let v = 0, k = 0;
  for (const [n, a, b] of FACES) {
    const s = v;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++)
      each(d.copy(n).addScaledVector(a, Math.tan(((i / N) * 2 - 1) * 0.785398)).addScaledVector(b, Math.tan(((j / N) * 2 - 1) * 0.785398)).normalize(), v++);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const q = s + j * (N + 1) + i; idx.set([q, q + 1, q + N + 2, q, q + N + 2, q + N + 1], k); k += 6; }
  }
  return { count, idx };
}

const terrainMat = (L, air) => patch(new T.MeshLambertMaterial({ vertexColors: true }), {
  key: 'land' + ['cracks', 'spots', 'sparkle', 'bands'].map((k) => (L[k] ? 1 : 0)).join('') + (air ? 1 : 0),
  uniforms: { uAir: { value: col(air || '#000000') } },
  vHead: 'varying vec3 vL; varying vec3 vUp; attribute float high; varying float vHigh;',
  vBody: 'vL = position; vUp = normalize(normalMatrix*normalize(position)); vHigh = high;',
  fHead: `varying vec3 vL; varying vec3 vUp; varying float vHigh; uniform vec3 uAir; ${GLSL_NOISE}`,
  fColor: `float d1 = vn(vL*1.1), d2 = vn(vL*.27+4.); diffuseColor.rgb *= .84 + d1*.16 + d2*.2;
    ${L.bands ? 'diffuseColor.rgb *= 1. - .16*smoothstep(8.,11.,vHigh)*smoothstep(.35,.65,vn(vec3(vHigh*1.7, d2*.8, 1.)));' : ''}`,
  fEmit: `${L.cracks ? 'float ck = 1.-abs(vn(vL*.42)*2.-1.); ck = smoothstep(.93,.995,ck)*(1.-smoothstep(2.,7.,vHigh)); totalEmissiveRadiance += vec3(1.,.32,.05)*ck*(1.3+.5*sin(uTime*1.4+vL.x*.2));' : ''}
    ${L.spots ? 'vec3 cell=floor(vL*.8); vec3 ff=fract(vL*.8)-.5; float hs=h31(cell); float sp=smoothstep(.22,.05,length(ff))*step(.86,hs); totalEmissiveRadiance += mix(vec3(.2,1.,.75),vec3(1.,.6,.3),step(.96,hs))*sp*(.6+.4*sin(uTime*1.5+hs*60.));' : ''}
    ${L.sparkle ? 'vec3 cs=floor(vL*5.); float tw=h31(cs+floor(uTime*2.+h31(cs)*7.)); totalEmissiveRadiance += vec3(.9,1.,1.2)*step(.997,tw)*1.2;' : ''}`,
  fEnd: air ? `vec3 VV = normalize(vViewPosition); float rm = pow(1.-max(0.,dot(vUp,VV)),3.); float sunny = smoothstep(-.25,.5,dot(vUp, normalize(viewMatrix[3].xyz+vViewPosition)));
    float far = smoothstep(40.,300.,length(vViewPosition)); outgoingLight = mix(outgoingLight, uAir*(.1+sunny), rm*far*.75);` : '',
});

// The Sun's glowing ground. It lights itself, so instead of real shadows it gets a soft dark patch under your feet (uMe).
export const sunMat = new T.ShaderMaterial({
  uniforms: { uTime: time, uMe: { value: V(1e5, 0, 0) } },
  vertexShader: `attribute float high; varying float vH; varying vec3 vL; varying vec3 vN; void main(){ vH=high; vL=position; vN=normal; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform float uTime; uniform vec3 uMe; varying float vH; varying vec3 vL; varying vec3 vN; ${GLSL_NOISE}
  void main(){ vec3 up=normalize(vL), p=up*5.; float t=uTime*.05, far=smoothstep(30.,420.,distance(cameraPosition,vL));
    vec3 w=vec3(fbm3(p+t),fbm3(p*1.3-t),fbm3(p+5.)); float n=fbm3(p*1.6+w*2.4+t);
    vec3 c=mix(vec3(1.,.26,.03),vec3(1.,.62,.14),smoothstep(.3,.6,n)); c=mix(c,vec3(1.,.93,.62),smoothstep(.55,.8,n));
    vec3 g=mix(vec3(.5,.035,.004),vec3(.95,.2,.012),smoothstep(-.5,8.,vH+n*5.)); float d=fbm3(vL*.32+vec3(0.,uTime*.12,0.)); g*=.7+.55*d; float vein=1.-abs(fbm3(vL*.15+w*1.2+vec3(uTime*.03))*2.-.94); g+=vec3(1.,.42,.05)*pow(max(0.,vein),9.)*.55+vec3(1.,.75,.3)*pow(max(0.,vein),40.)*1.3;
    g*=.42+.58*smoothstep(.55,1.,dot(normalize(vN),up)); g*=1.-.55*smoothstep(1.7,.2,distance(vL,uMe));
    float rim=pow(1.-max(0.,dot(up,normalize(cameraPosition-vL))),2.); gl_FragColor=vec4(mix(g,c*c*(1.05+rim*.9),far),1.); }`,
});

const seaMat = (s, air) => new T.ShaderMaterial({
  uniforms: { uTime: time, uA: { value: col(s.a) }, uB: { value: col(s.b) }, uF: { value: col(s.foam) }, uAir: { value: col(air) }, uLava: { value: s.lava || 0 }, uIce: { value: s.ice || 0 }, uGlow: { value: s.glow || 0 }, uSun: { value: s.sun || 0 } },
  transparent: true,
  vertexShader: `attribute float deep; varying float vD; varying vec3 vW; varying vec3 vN; varying vec3 vL;
  void main(){ vD=deep; vL=position; vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `uniform float uTime,uLava,uIce,uGlow,uSun; uniform vec3 uA,uB,uF,uAir; varying float vD; varying vec3 vW; varying vec3 vN; varying vec3 vL; ${GLSL_NOISE}
  void main(){
    float dist=distance(cameraPosition,vW), t=uTime*(1.-uIce)*(1.-.6*uLava), fine=1.-smoothstep(60.,260.,dist);
    vec3 q=vL*.5; float e=.12; vec3 dr=vec3(t*.35,t*.22,-t*.28);
    float n0=vn(q+dr)+.5*vn(q*2.1-dr*1.6); vec3 g=vec3(vn(q+dr+vec3(e,0,0))+.5*vn((q+vec3(e,0,0))*2.1-dr*1.6), vn(q+dr+vec3(0,e,0))+.5*vn((q+vec3(0,e,0))*2.1-dr*1.6), vn(q+dr+vec3(0,0,e))+.5*vn((q+vec3(0,0,e))*2.1-dr*1.6))-n0;
    vec3 N=normalize(vN-g*mix(1.3,.3,uIce)*fine), V=normalize(cameraPosition-vW), S=normalize(-vW);
    float sun=smoothstep(-.2,.45,dot(vN,S)), dif=.25+.85*sun;
    vec3 c=mix(uA,uB,smoothstep(0.,6.,vD));
    float fr=pow(1.-max(0.,dot(N,V)),4.);
    float foam=smoothstep(.62,.74,sin(vD*4.2-t*1.6+n0*3.)*.5+.5)*smoothstep(2.4,.2,vD)+smoothstep(.35,.1,vD);
    if(uSun>.5){ c=mix(vec3(1.,.5,.08),vec3(1.,.86,.42),smoothstep(.45,1.,n0))*mix(.95,1.35,smoothstep(40.,400.,dist)); c+=vec3(1.,.9,.6)*foam*.3; gl_FragColor=vec4(c,1.); return; }
    if(uLava>.5){ float cr=smoothstep(.55,.95,n0); c=mix(uB*1.3,uA*1.7,cr); c=mix(c,vec3(.24,.06,.05),smoothstep(.62,.35,vn(vL*.22+dr*.3))*.75); c+=uF*foam*.35; gl_FragColor=vec4(c,1.); return; }
    float crack=smoothstep(.965,.995,1.-abs(vn(vL*.35)*2.-1.))*uIce;
    c=mix(c,uF,clamp(foam*(1.-uIce)+crack*.7,0.,1.)*.85);
    float sp=pow(max(0.,dot(reflect(-S,N),V)),mix(70.,160.,uIce));
    c=c*dif+uAir*fr*(.15+sun)*.7+vec3(1.,.95,.8)*sp*sun*1.2+uA*uGlow*(.05+.16*n0*n0);
    gl_FragColor=vec4(c,mix(mix(.72,.96,smoothstep(0.,4.,vD)),1.,max(fr,uIce*.9)));
  }`,
});

const airMat = (r, R, color, dark) => new T.ShaderMaterial({
  uniforms: { uR: { value: r }, uO: { value: R }, uC: { value: col(color) }, uP: { value: V() }, uDark: { value: dark || 0 } },
  side: T.BackSide, transparent: true, depthWrite: false,
  vertexShader: WORLD_VERT,
  fragmentShader: `uniform float uR,uO,uDark; uniform vec3 uC,uP; varying vec3 vW; varying vec3 vN; varying vec3 vL;
  void main(){ vec3 o=cameraPosition-uP, d=normalize(vW-cameraPosition); float b=dot(o,d);
    float disc=b*b-dot(o,o)+uO*uO; if(disc<0.) discard; float s=sqrt(disc), t0=max(0.,-b-s), t1=-b+s;
    float g=b*b-dot(o,o)+uR*uR; if(g>0.&&-b-sqrt(g)>0.) t1=min(t1,-b-sqrt(g));
    float dens=0.; float st=(t1-t0)/6.; float self=step(length(uP),1.); vec3 S=self>.5?vec3(0.):normalize(-uP); float lit=0.;
    for(int i=0;i<6;i++){ vec3 p=o+d*(t0+st*(float(i)+.5)); float h=max(0.,(length(p)-uR)/(uO-uR)); float a=exp(-h*4.5)*(1.-h)*st; dens+=a; lit+=a*max(self*.62,smoothstep(-.35,.4,dot(normalize(p),S))*(1.-self)); }
    lit/=max(dens,1e-4); float a=1.-exp(-dens/(uO-uR)*2.9);
    float mie=pow(max(0.,dot(d,normalize(-cameraPosition))),24.)*.6*(1.-self);
    vec3 warm=mix(vec3(1.,.55,.35),vec3(1.),smoothstep(.15,.75,lit));
    vec3 c=uC*warm*(.05+lit*.95*(1.-uDark))+vec3(1.,.85,.6)*mie*lit; gl_FragColor=vec4(c,a*(.3+.7*lit)*(1.-uDark*.45)); }`,
});

export class Planet {
  constructor(index) {
    this.index = index; Object.assign(this, PLANETS[index]);
    this.center = V(...this.pos); this.group = new T.Group(); this.group.position.copy(this.center);
    this.crystals = []; this.solids = [];
    if (this.land) this.buildLand(); else this.buildGas();
    if (this.air) {
      const R = this.land ? this.r * 1.24 : this.r * 1.1, m = airMat(this.land ? this.r : this.r * 0.99, R, this.air, this.look?.dark);
      m.uniforms.uP.value.copy(this.center);
      this.airMesh = new T.Mesh(new T.SphereGeometry(R, 48, 32), m); this.airMesh.renderOrder = 2; this.group.add(this.airMesh);
    }
    this.group.updateMatrixWorld(true);
  }
  height(d) { return this.look.h(d.x, d.y, d.z, this.N, this.look); }
  ground(d) { return this.land ? this.r + (this.look.sea ? Math.max(0, this.height(d)) : this.height(d)) : this.r * 1.04; }
  buildLand() {
    const L = this.look = LOOKS[this.key], r = this.r, seed = 101 + this.index * 37, rand = rng(seed);
    this.N = makeNoise(seed);
    if (this.key === 'button') L.craters = Array.from({ length: 26 }, () => { const s = 0.1 + rand() ** 2 * 0.32; return Object.assign(this.randDir(rand), { r: s, d: s * 13 }); });
    const colorAt = ramp(L.ramp), cliff = col(L.cliff), t1 = V(), t2 = V(), p = V(), nrm = V(), c = new T.Color(), E = 0.014;
    const make = (N) => {
      const cap = 6 * (N + 1) * (N + 1), pos = new Float32Array(cap * 3), nor = new Float32Array(cap * 3), clr = new Float32Array(cap * 3), high = new Float32Array(cap);
      const { idx } = cubeSphere(N, (d, i) => {
        const h = this.height(d); t1.set(d.y, d.z, d.x).cross(d).normalize(); t2.crossVectors(d, t1);
        const h1 = this.height(p.copy(d).addScaledVector(t1, E).normalize()), h2 = this.height(p.copy(d).addScaledVector(t2, E).normalize());
        nrm.copy(d).addScaledVector(t1, -(h1 - h) / (E * r)).addScaledVector(t2, -(h2 - h) / (E * r)).normalize();
        colorAt(h + this.N.n(d.x * 9, d.y * 9, d.z * 9) * 0.9, c); c.lerp(cliff, smooth(0.13, 0.32, 1 - nrm.dot(d)));
        pos.set([d.x * (r + h), d.y * (r + h), d.z * (r + h)], i * 3); nor.set([nrm.x, nrm.y, nrm.z], i * 3); clr.set([c.r, c.g, c.b], i * 3); high[i] = h;
      });
      const g = new T.BufferGeometry(); g.setIndex(new T.BufferAttribute(idx, 1));
      g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3)); g.setAttribute('color', new T.BufferAttribute(clr, 3)); g.setAttribute('high', new T.BufferAttribute(high, 1));
      return g;
    };
    const mat = L.plasma ? sunMat : terrainMat(L, this.air);
    this.near = new T.Mesh(make(this.r < 60 ? 56 : this.r > 120 ? 112 : 92), mat); this.near.receiveShadow = true;
    this.far = new T.Mesh(make(30), mat); this.group.add(this.near, this.far);
    if (L.sea) {
      const src = this.near.geometry, n = src.attributes.high.count, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), deep = new Float32Array(n);
      for (let i = 0; i < n; i++) { p.fromBufferAttribute(src.attributes.position, i).normalize(); nor.set([p.x, p.y, p.z], i * 3); pos.set([p.x * r, p.y * r, p.z * r], i * 3); deep[i] = -src.attributes.high.getX(i); }
      const old = src.index.array, keep = []; // only keep water where the ground is below it
      for (let i = 0; i < old.length; i += 3) if (deep[old[i]] > 0 || deep[old[i + 1]] > 0 || deep[old[i + 2]] > 0) keep.push(old[i], old[i + 1], old[i + 2]);
      const g = new T.BufferGeometry(); g.setIndex(keep); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3)); g.setAttribute('deep', new T.BufferAttribute(deep, 1));
      this.sea = new T.Mesh(g, seaMat(L.sea, this.air || '#ffffff')); this.sea.renderOrder = 1; this.group.add(this.sea);
    }
    // star crystals: spread evenly around the world, always on dry land
    for (let i = 0; i < PER_WORLD; i++) {
      const y = 1 - ((i + 0.5) / PER_WORLD) * 2, a = i * 2.39996 + seed, base = V(Math.cos(a) * Math.sqrt(1 - y * y), y, Math.sin(a) * Math.sqrt(1 - y * y));
      this.crystals.push(this.dryNear(base, rand, 0.9).multiplyScalar(1).clone());
    }
    // plants and rocks
    this.detail = new T.Group(); this.group.add(this.detail);
    const m4 = new T.Matrix4(), q = new T.Quaternion(), spin = new T.Quaternion(), up = V(0, 1, 0), sc = V(), tint = new T.Color();
    for (const [kind, count, lo, hi] of L.props) {
      const P = PROPS[kind], mesh = new T.InstancedMesh(P.geo ||= P.make(), solid, count); let n = 0;
      const clumpF = 3 + rand() * 3, off = rand() * 50;
      for (let tries = 0; n < count && tries < count * 14; tries++) {
        const d = this.randDir(rand), h = this.height(d);
        if (h < lo || h > hi) continue;
        if (this.N.n(d.x * clumpF + off, d.y * clumpF, d.z * clumpF) < -0.08 && rand() < 0.85) continue; // groves and clearings
        const hs = this.height(p.copy(d).addScaledVector(t1.set(d.y, d.z, d.x).cross(d).normalize(), 0.02).normalize());
        if (Math.abs(hs - h) / (0.02 * r) > 0.7) continue;
        if (P.solid && this.crystals.some((k) => k.distanceTo(d) * r < 5)) continue;
        const s = lerp(P.size[0], P.size[1], rand());
        q.setFromUnitVectors(up, d).multiply(spin.setFromAxisAngle(up, rand() * 6.283));
        p.copy(d).multiplyScalar(r + h - 0.12 * s);
        mesh.setMatrixAt(n, m4.compose(p, q, sc.setScalar(s)));
        mesh.setColorAt(n, P.tint ? tint.set(P.tint[(rand() * P.tint.length) | 0]) : tint.setScalar(0.88 + rand() * 0.2));
        if (P.solid) this.solids.push({ p: d.clone().multiplyScalar(r + h), r: P.solid * s });
        n++;
      }
      mesh.count = n; mesh.castShadow = !P.flat; mesh.receiveShadow = !!P.flat; mesh.computeBoundingSphere(); this.detail.add(mesh);
    }
  }
  randDir(rand) { const z = rand() * 2 - 1, a = rand() * 6.283, s = Math.sqrt(1 - z * z); return V(s * Math.cos(a), z, s * Math.sin(a)); }
  slope(d) { const h = this.height(d), a = V(d.y, d.z, d.x).cross(d).normalize(), b = V().crossVectors(d, a), e = 0.02; const f = (t, s) => Math.abs(this.height(d.clone().addScaledVector(t, s * e).normalize()) - h) / (e * this.r); return Math.max(f(a, 1), f(a, -1), f(b, 1), f(b, -1)); }
  // closest-ish dry and fairly flat spot to a direction
  dryNear(d, rand = Math.random, minH = 1.0, maxSlope = 0.42, clear = 0) {
    let best = null, bs = 1e9; const t = V();
    for (let i = 0; i < 260; i++) {
      const spread = i === 0 ? 0 : 0.02 + (i / 260) * 1.1;
      t.copy(d).add(this.randDir(rand).multiplyScalar(spread)).normalize();
      const h = this.height(t); if (this.look.sea && h < minH) continue;
      const sl = this.slope(t); let score = t.distanceTo(d) * 3 + Math.max(0, sl - maxSlope) * 12;
      if (clear) { const w = V().copy(t).multiplyScalar(this.r + h); if (this.solids.some((s) => s.p.distanceTo(w) < s.r + clear)) score += 4; }
      if (score < bs) { bs = score; best = t.clone(); if (score < spread * 1.2 && i > 20) break; }
    }
    return best || d.clone();
  }
  buildGas() {
    const mat = this.gasMat = new T.ShaderMaterial({ uniforms: { uTime: time }, vertexShader: WORLD_VERT,
      fragmentShader: `uniform float uTime; varying vec3 vW; varying vec3 vN; varying vec3 vL; ${GLSL_NOISE}
      vec3 pal(float t){ vec3 a=vec3(.93,.74,.5), b=vec3(.86,.38,.25), c=vec3(.98,.9,.76), d=vec3(.28,.52,.52); t=fract(t)*4.; return t<1.?mix(a,b,smoothstep(0.,1.,t)):t<2.?mix(b,c,smoothstep(0.,1.,t-1.)):t<3.?mix(c,d,smoothstep(0.,1.,t-2.)):mix(d,a,smoothstep(0.,1.,t-3.)); }
      void main(){ vec3 p=normalize(vL); float lat=p.y; float sp=uTime*.012*(1.+.7*sin(lat*11.)); float cs=cos(sp),sn=sin(sp); vec3 q=vec3(p.x*cs-p.z*sn,p.y,p.x*sn+p.z*cs);
        vec3 w=vec3(fbm3(q*vec3(5.,11.,5.)),fbm3(q*vec3(4.,14.,4.)+3.),0.); float b=lat*1.9+(w.x-.5)*.3+(fbm3(q*vec3(3.,22.,3.)+w*1.6)-.5)*.26;
        vec3 c=pal(b); vec3 sc=normalize(vec3(.75,-.3,.55)); float sd=length((q-sc)*vec3(1.,1.9,1.)); float an=atan(q.y-sc.y,q.x-sc.x); float st=smoothstep(.34,.2,sd+.03*sin(an*2.+sd*30.)); c=mix(c,mix(vec3(.98,.86,.66),vec3(.85,.3,.22),.5+.5*sin(sd*46.+an-uTime*.25)),st);
        float s=smoothstep(-.15,.75,dot(vN,normalize(-vW))); float f=pow(1.-max(0.,dot(vN,normalize(cameraPosition-vW))),2.5);
        gl_FragColor=vec4(c*c*(.05+s*.95)+vec3(1.,.7,.4)*f*(.03+s*.22),1.); }` });
    this.near = new T.Mesh(new T.SphereGeometry(this.r, 96, 64), mat); this.group.add(this.near);
    const J = JUMBO_RING, ring = this.ring = new T.Mesh(new T.RingGeometry(J.inner, J.outer, 160, 1), new T.ShaderMaterial({
      uniforms: { uTime: time, uP: { value: this.center.clone() }, uR: { value: this.r } }, side: T.DoubleSide, transparent: true, depthWrite: false, vertexShader: WORLD_VERT,
      fragmentShader: `uniform vec3 uP; uniform float uR,uTime; varying vec3 vW; varying vec3 vN; varying vec3 vL; ${GLSL_NOISE}
      void main(){ float r=length(vL.xy); float t=(r-${J.inner}.)/${J.outer - J.inner}.; float b=.55*vn(vec3(t*26.,0.,1.))+.45*vn(vec3(t*90.,3.,1.)); float gap=smoothstep(.0,.03,abs(t-.62)-.015);
        vec3 d=normalize(-vW), o=vW-uP; float bb=dot(o,d); float cl=dot(o,o)-bb*bb; float sh=(bb<0.&&cl<uR*uR)?smoothstep(uR*.94,uR,sqrt(cl)):1.;
        float a=smoothstep(.18,.75,b)*smoothstep(0.,.05,t)*smoothstep(1.,.93,t)*gap*.9; vec3 c=mix(vec3(.95,.78,.55),vec3(.55,.75,.72),vn(vec3(t*12.,9.,2.)));
        float near=distance(cameraPosition,vW); a*=mix(.35,1.,smoothstep(20.,160.,near)); gl_FragColor=vec4(c*(.1+.85*sh),a); }` }));
    ring.rotation.set(-Math.PI / 2 + J.tilt, 0, 0); ring.renderOrder = 1; this.group.add(ring); ring.updateMatrix();
    this.ringSpots = Array.from({ length: RING_N }, (_, i) => { const a = (i / RING_N) * 6.283 + 0.4; return V(Math.cos(a) * 425, Math.sin(a) * 425, 12).applyMatrix4(ring.matrix).add(this.center); });
    // a few chunks of ice to fly past in the rings
    const N = 260, rand = rng(5), rocks = new T.InstancedMesh(PROPS.rock.geo ||= PROPS.rock.make(), solid, N), m = new T.Matrix4(), e = new T.Euler(), q = new T.Quaternion();
    for (let i = 0; i < N; i++) { const a = rand() * 6.283, r = lerp(J.inner + 10, J.outer - 10, rand()); m.compose(V(Math.cos(a) * r, Math.sin(a) * r, (rand() - 0.5) * 14).applyMatrix4(ring.matrix), q.setFromEuler(e.set(rand() * 6, rand() * 6, 0)), V().setScalar(1 + rand() ** 3 * 5)); rocks.setMatrixAt(i, m); rocks.setColorAt(i, new T.Color('#ffe9cc')); }
    this.detail = rocks; this.group.add(rocks);
  }
  lod(camPos) {
    const d = camPos.distanceTo(this.center);
    if (this.land) { const close = d < this.r * 6; this.near.visible = close; this.far.visible = !close; this.detail.visible = d < this.r * 4.5; }
    else this.detail.visible = d < 1600;
    return d;
  }
}
export { PROPS };
