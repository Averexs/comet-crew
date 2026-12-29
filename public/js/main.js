import * as T from '../vendor/three.js';
import { PLANETS, STATION, SPAWN, SUN_R, SUN, BELT, CRYSTALS, MILESTONES, PER_WORLD, RING_N, LANDABLE, FRIENDS, NAME_A, NAME_B, COLORS, SHIPS, PICTURES } from './world.js';
import { clamp, lerp, smooth, rng } from './noise.js';
import { time, crystalMat, beamMat, Sparks } from './materials.js';
import { Planet, PROPS, sunMat } from './planets.js';
import { Ship, Astronaut, Lighthouse, CREATURES, Belt, starGeo, bakeSky, makeStars, makeSun, makeDust } from './models.js';
import { Net } from './net.js';
import { Sound } from './audio.js';
import { PIC } from './icons.js';
import { Pads, nextIn } from './gamepad.js';

const $ = (id) => document.getElementById(id);
const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const params = new URLSearchParams(location.search), still = params.has('still');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const X = V(1, 0, 0), Y = V(0, 1, 0), O = V(), m4 = new T.Matrix4(), q1 = new T.Quaternion(), q2 = new T.Quaternion(), v1 = V(), v2 = V(), v3 = V(), v4 = V();
const look = (fwd, up, out) => out.setFromRotationMatrix(m4.lookAt(O, fwd, up));
const turn = (v, axis, a) => v.applyAxisAngle(axis, a);
const flat = (v, up) => v.addScaledVector(up, -v.dot(up)).normalize(); // lay a direction flat on the ground
const store = { get(k, d) { try { const v = localStorage.getItem('comet-' + k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem('comet-' + k, JSON.stringify(v)); } catch { /* private window */ } } };
document.querySelectorAll('[data-pic]').forEach((e) => { e.innerHTML = PIC[e.dataset.pic]; });

// Phones and tablets get on-screen controls. A mouse on the same device switches back to the desktop layout.
let touch = matchMedia('(pointer: coarse)').matches; const small = touch && Math.min(screen.width, screen.height) < 600;
const setTouch = (on) => { touch = on; document.documentElement.classList.toggle('touch', on); }; setTouch(touch);
addEventListener('pointerdown', (e) => { const t = e.pointerType !== 'mouse'; if (!t && gp.on && deck()) return; if (!t) gp.seen = false; if (gp.on) usePad(false); if (t !== touch) { setTouch(t); if (me) drawCrew(); } }, true);

// ---------------------------------------------------------------- start screen
const pick = (n) => Math.floor(Math.random() * n);
const you = Object.assign({ a: pick(12), b: pick(12), c: pick(5), h: pick(SHIPS.length) }, store.get('you', {}));
const validCode = (c) => typeof c === 'string' && /^[0-8]{4}$/.test(c);
let code = (location.hash.match(/crew=(\d{4})/) || [])[1];
// The plain address puts everyone in the same home crew. Picking other pictures, or following an invite link, is remembered.
const HOME = '0123', solo = 'solo' in document.body.dataset;
const useCrew = (c, chosen) => { code = c; if (chosen) store.set('crew', c); if (!solo) try { history.replaceState(null, '', '#crew=' + c); } catch { /* preview pages */ } };
if (validCode(code)) useCrew(code, true); else { const c = store.get('crew', HOME); useCrew(validCode(c) ? c : HOME); }
const nameOf = (p) => `${NAME_A[p.a] || NAME_A[0]} ${NAME_B[p.b] || NAME_B[0]}`;
const sound = new Sound(); sound.on = store.get('sound', true); sound.talk = store.get('talk', false);
$('talk').checked = sound.talk; $('talk').onchange = (e) => { sound.talk = e.target.checked; store.set('talk', sound.talk); if (!sound.talk) window.speechSynthesis?.cancel(); };
let flip = store.get('flip', false) ? -1 : 1; $('flip').checked = flip < 0; $('flip').onchange = (e) => { flip = e.target.checked ? -1 : 1; store.set('flip', flip < 0); }; // joysticks only, and only in the ship
function drawMenu() {
  $('name').textContent = nameOf(you);
  $('colors').replaceChildren(...COLORS.map((c, i) => { const b = document.createElement('button'); b.type = 'button'; b.style.setProperty('--c', c); b.ariaLabel = ['Red', 'Yellow', 'Green', 'Blue', 'Pink', 'White', 'Purple'][i]; b.setAttribute('aria-pressed', i === you.c); b.onclick = () => { you.c = i; keep(); sound.click(); drawMenu(); $('colors').children[i].focus(); me?.recolor(); }; return b; }));
  $('ships').replaceChildren(...SHIPS.map((s, i) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-pressed', i === you.h); if (ready) b.append(shipPic(i, you.c)); b.append(s); b.onclick = () => { you.h = i; keep(); sound.click(); drawMenu(); $('ships').children[i].focus(); me?.recolor(); }; return b; }));
  $('code').replaceChildren(...[...code].map((d, i) => { const b = document.createElement('button'); b.type = 'button'; b.innerHTML = PIC[PICTURES[d]]; b.ariaLabel = `Picture ${i + 1}: ${PICTURES[d]}. Change it`; b.onclick = () => { useCrew(code.slice(0, i) + ((+d + 1) % PICTURES.length) + code.slice(i + 1), true); sound.click(); drawMenu(); $('code').children[i].focus(); }; return b; }));
}
// an invite link pasted into a tab that already has the game open
addEventListener('hashchange', () => { const c = (location.hash.match(/crew=(\d{4})/) || [])[1]; if (validCode(c) && c !== code) { useCrew(c, true); if (playing) showMenu(true); drawMenu(); } });
const keep = () => { store.set('you', you); };
$('shuffle').onclick = () => { you.a = pick(12); you.b = pick(12); keep(); drawMenu(); sound.click(); };
$('invite').onclick = async () => {
  const url = `${location.origin}${location.pathname}#crew=${code}`;
  try { await navigator.clipboard.writeText(url); $('invite').textContent = 'Invite link copied'; } catch { prompt('Copy this link:', url); }
  setTimeout(() => { $('invite').textContent = 'Copy invite link'; }, 2500);
};

// ---------------------------------------------------------------- scene
const canvas = $('view');
let renderer;
try { renderer = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); } catch (e) {
  $('go').textContent = "This browser can't show 3D"; throw e;
}
renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap;
renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
const scene = new T.Scene(), cam = new T.PerspectiveCamera(58, 1, 0.3, 9500);
const sunLight = new T.DirectionalLight('#fff1dc', 3.1), ambient = new T.AmbientLight('#8fb8cc', 0.75);
sunLight.castShadow = true; sunLight.shadow.mapSize.setScalar(small ? 1024 : 2048); sunLight.shadow.normalBias = 0.06; sunLight.shadow.bias = -0.0006;
Object.assign(sunLight.shadow.camera, { left: -48, right: 48, top: 48, bottom: -48, near: 1, far: 320 });
scene.add(sunLight, sunLight.target, ambient);
const sparks = new Sparks(), stars = makeStars(), sun = makeSun(), dust = makeDust(), light = new Lighthouse();
scene.add(sparks.points, stars, sun, dust, light.root);

let planets = [], belt, me, playing = false, ready = false;
const composer = new T.EffectComposer(renderer, new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: small ? 2 : 4 }));
const bloom = new T.UnrealBloomPass(new T.Vector2(256, 256), 0.4, 0.6, 1.15);
composer.addPass(new T.RenderPass(scene, cam)); composer.addPass(bloom); composer.addPass(new T.OutputPass());
let quality = clamp(store.get('quality', 1), 0.5, 1);
// a tall, narrow screen needs a taller view, or everything looks zoomed in
const fit = (fov) => { const a = innerWidth / innerHeight, wide = 0.42 * Math.tan((fov * Math.PI) / 360) / 0.554; return Math.max(fov, Math.min(88, (Math.atan(wide / a) * 360) / Math.PI)); };
function resize() {
  const w = innerWidth, h = innerHeight, pr = Math.min(devicePixelRatio || 1, small ? 1.6 : 1.75) * quality;
  renderer.setPixelRatio(pr); renderer.setSize(w, h, false); composer.setPixelRatio(pr); composer.setSize(w, h);
  cam.aspect = w / h; cam.updateProjectionMatrix();
  const s = (h * pr) / (2 * Math.tan((cam.fov * Math.PI) / 360)); sparks.mat.uniforms.uScale.value = s; dust.material.uniforms.uScale.value = s; stars.material.uniforms.uPx.value = pr * Math.max(0.8, h / 900);
}
addEventListener('resize', resize);

// ---------------------------------------------------------------- crystals
const crystals = []; // {pos, up, planet, size}
const got = new Set(), pals = new Set(); let epoch = 0, level = 0;
let crystalMesh, beamMesh;
function buildCrystals() {
  const world = (i) => { for (const d of planets[i].crystals) { const P = planets[i]; crystals.push({ pos: d.clone().multiplyScalar(P.ground(d) + 1.7).add(P.center), up: d.clone(), planet: i, size: 1 }); } };
  LANDABLE.filter((i) => i !== SUN).forEach(world);
  for (const p of planets[7].ringSpots) crystals.push({ pos: p, up: Y, planet: 7, size: 5 });
  for (const p of belt.spots) crystals.push({ pos: p, up: Y, planet: -1, size: 5 });
  world(SUN); // last, so crystals that crews already found keep their numbers
  crystalMesh = new T.InstancedMesh(starGeo(0.85, 0.42, 0.28, 0.12), crystalMat, CRYSTALS); beamMesh = new T.InstancedMesh(new T.CylinderGeometry(0.55, 0.75, 1, 10, 1, true).translate(0, 0.5, 0), beamMat, CRYSTALS);
  for (const m of [crystalMesh, beamMesh]) { m.frustumCulled = false; scene.add(m); } beamMesh.renderOrder = 4;
}
const _p = V(), _q = new T.Quaternion(), _s = V(), _spin = new T.Quaternion();
function drawCrystals() {
  crystals.forEach((c, i) => {
    const on = !got.has(i); _q.setFromUnitVectors(Y, c.up);
    _p.copy(c.pos).addScaledVector(c.up, Math.sin(time.value * 1.8 + i) * 0.25 * c.size);
    crystalMesh.setMatrixAt(i, m4.compose(_p, _spin.setFromAxisAngle(Y, time.value * 1.4 + i).premultiply(_q), _s.setScalar(on ? c.size : 0)));
    beamMesh.setMatrixAt(i, m4.compose(c.pos, _q, on ? _s.set(c.size, c.size > 1 ? 90 : 34, c.size) : _s.setScalar(0)));
  });
  crystalMesh.instanceMatrix.needsUpdate = beamMesh.instanceMatrix.needsUpdate = true;
}

// ---------------------------------------------------------------- creatures
const herd = [];
function buildCreatures() {
  FRIENDS.forEach((f, kind) => {
    const P = planets[f.planet], rand = rng(900 + kind), n = kind === 7 ? 4 : 7;
    for (let i = 0; i < n; i++) {
      const c = Object.assign(CREATURES[kind](), { kind, P, seed: rand() * 100, happy: 0, pos: V(), up: V(), hold: 0, lag: 0 });
      if (c.whale) { c.r0 = 292 + i * 16; c.tilt = 0.55 + i * 0.75; c.w = 0.018 + i * 0.002; } else {
        c.R = 5 + rand() * 6; c.w = (1.7 / c.R) * (c.slow || 1);
        for (let k = 0; k < 60; k++) { // a circle to wander that stays on dry, gentle ground
          c.c = P.dryNear(P.randDir(rand), rand); c.a = V(c.c.y, c.c.z, c.c.x).cross(c.c).normalize(); c.b = V().crossVectors(c.c, c.a);
          let ok = true; for (let j = 0; j < 12 && ok; j++) { const d = v1.copy(c.c).addScaledVector(c.a, Math.cos(j / 2) * c.R / P.r).addScaledVector(c.b, Math.sin(j / 2) * c.R / P.r).normalize(); ok = (!P.look.sea || P.height(d) > 0.7) && P.slope(d) < 0.7; }
          if (ok) break;
        }
      }
      scene.add(c.g); herd.push(c);
    }
  });
}
function moveCreatures(dt, T0) {
  const mine = me && (me.mode === 'foot' ? me.foot.pos : me.ship.pos);
  for (const c of herd) {
    const dist = cam.position.distanceTo(c.P.center); c.g.visible = dist < (c.whale ? 1700 : c.P.r * 3.2); if (!c.g.visible) continue;
    c.happy = Math.max(0, c.happy - dt); const t = T0 + c.seed;
    // everyone's creatures follow the shared clock; one that stops to greet you catches up afterwards
    const close = mine && c.pos.distanceTo(mine) < (c.whale ? 60 : 7); c.lag = close || c.happy ? c.lag + dt : Math.max(0, c.lag - dt * 0.8);
    const a = (t - c.lag) * c.w;
    if (c.whale) {
      const at = (x, o) => { o.set(Math.cos(x) * c.r0, Math.sin(x * 3) * 18, Math.sin(x) * c.r0).applyAxisAngle(v4.set(0.4, 0, 1).normalize(), c.tilt); return o; };
      at(a, v1); at(a + 0.02, v2); c.up.copy(v1).normalize(); c.pos.copy(v1).add(c.P.center); look(v2.sub(v1).normalize(), c.up, q1);
    } else {
      const d = v1.copy(c.c).addScaledVector(c.a, Math.cos(a) * c.R / c.P.r).addScaledVector(c.b, Math.sin(a) * c.R / c.P.r).normalize();
      c.up.copy(d); c.pos.copy(d).multiplyScalar(c.P.ground(d)).add(c.P.center);
      v2.copy(c.a).multiplyScalar(-Math.sin(a)).addScaledVector(c.b, Math.cos(a));
      if (close) v2.copy(mine).sub(c.pos);
      look(flat(v2, c.up), c.up, q1);
    }
    c.g.position.copy(c.pos); c.g.quaternion.slerp(q1, Math.min(1, dt * 5));
    if (!c.inner) { c.inner = new T.Group(); c.inner.add(...c.g.children); c.g.add(c.inner); } // hop inside, so the body stays aligned to the ground
    const g = c.g; const keepP = v3.copy(g.position), kq = q1.copy(g.quaternion); g.position.set(0, 0, 0); g.rotation.set(0, 0, 0); g.scale.set(1, 1, 1);
    c.move(t, c.happy > 0 || (close && c.lag % 3 < 0.6)); c.inner.position.copy(g.position); c.inner.quaternion.copy(g.quaternion); c.inner.scale.copy(g.scale);
    g.position.copy(keepP); g.quaternion.copy(kq); g.scale.set(1, 1, 1);
  }
}

// ---------------------------------------------------------------- players
class Player {
  constructor(info) { this.info = info; this.build(); this.buf = []; this.trailT = 0; this.power = 0; this.stepT = 0; }
  build() { this.shipM = new Ship(COLORS[this.info.c], this.info.h); this.man = new Astronaut(COLORS[this.info.c]); scene.add(this.shipM.root, this.man.root); }
  remove() { scene.remove(this.shipM.root, this.man.root); this.man.skeleton.dispose(); this.mark?.remove(); }
  recolor() { const a = this.shipM.root, b = this.man.root; this.remove(); this.mark = null; this.build(); for (const [n, o] of [[this.shipM.root, a], [this.man.root, b]]) { n.position.copy(o.position); n.quaternion.copy(o.quaternion); n.visible = o.visible; } }
  trail(dt) { // sparkles behind the ship, fancier as the crew finds more crystals
    this.shipM.power(this.power, level >= 2);
    const [P] = nearest(this.shipM.root.position), d = v1.copy(this.shipM.root.position).sub(P.center), l = d.length(); this.shipM.gear(P.land && l - P.ground(d.divideScalar(l)) < 13, dt);
    if (this.power < 0.15) return; this.trailT -= dt; if (this.trailT > 0) return; this.trailT = level >= 1 ? 0.016 : 0.03;
    const s = this.shipM.root;
    for (const [x, y, z] of this.shipM.jets) {
      v1.set(x, y, z + 1.6).applyQuaternion(s.quaternion).add(s.position); v2.set(0, 0, 6).applyQuaternion(s.quaternion);
      const c = level >= 2 ? tmpC.setHSL((time.value * 0.5 + x * 0.05) % 1, 0.9, 0.6) : level >= 3 ? tmpC.set('#ffd15c') : tmpC.set(this.info.c === 5 ? '#ffc145' : COLORS[this.info.c]);
      sparks.add(v1.x, v1.y, v1.z, v2.x + rnd(2), v2.y + rnd(2), v2.z + rnd(2), c.r, c.g, c.b, level >= 1 ? 1.6 : 0.8, (level >= 1 ? 0.9 : 0.7) * (0.6 + Math.random()));
    }
  }
}
const tmpC = new T.Color(), rnd = (k) => (Math.random() - 0.5) * k;
const WARM = ['#ffc145', '#ffe9b0', '#ff8f5c'].map((c) => new T.Color(c)), PARTY = ['#ff6b57', '#ffc145', '#6fe0b5', '#45b7f0', '#f58ac0'].map((c) => new T.Color(c)), HEARTS = ['#ff7f9f', '#ffd0dc'].map((c) => new T.Color(c)), DUSTY = ['#8a8478', '#6d6a66'].map((c) => new T.Color(c));
const others = new Map();

const flying = () => me.mode !== 'foot';
function newMe() {
  me = new Player(you);
  Object.assign(me, {
    mode: 'ship', t: 0, bank: 0, speed: 0, auto: null, planet: -1,
    ship: { pos: V(...SPAWN), quat: new T.Quaternion(), fwd: V(1, 0, 0), up: V(0, 1, 0) },
    foot: { pos: V(), fwd: V(0, 0, -1), up: V(0, 1, 0), quat: new T.Quaternion(), vr: 0, v: 0, ground: true, fuel: 1, jet: false },
  });
  me.ship.pos.z += (pick(8) - 3.5) * 12; me.ship.pos.y += pick(3) * 7 - 7; // side by side, so ships don't start inside each other
  me.ship.fwd.set(STATION.pos[0] - SPAWN[0], -8, STATION.pos[2] - SPAWN[2]).normalize(); look(me.ship.fwd, Y, me.ship.quat);
}
const nearest = (p) => { let b = null, bd = 1e9; for (const P of planets) { const d = p.distanceTo(P.center) - P.r; if (d < bd) { bd = d; b = P; } } return [b, bd]; };

// ---------------------------------------------------------------- controls
const keys = new Set(); const mouse = { x: 0, y: 0, over: false, down: false };
const dialogOpen = () => $('book').open || $('reset').open || $('test').open, openRoot = () => ['test', 'reset', 'book'].map($).find((d) => d.open) || (playing ? null : $('menu'));
addEventListener('keydown', (e) => {
  test.key = e.code; const way = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.code], root = openRoot(); // arrow keys move around the menus too
  if (way && root && root !== $('test')) { const at = root.contains(document.activeElement) && document.activeElement !== root ? document.activeElement : null, to = at ? nextIn(root, at, ...way) : root === $('menu') ? $('go') : root.querySelector('[data-close]'); if (to) { e.preventDefault(); to.focus(); } }
  if (gp.on && !deck()) usePad(false); if (touch && !gp.on && /^(Key|Arrow|Space|Shift)/.test(e.code)) { setTouch(false); freeTouch(); if (me) { drawCrew(); if (playing) showKeys(me.mode === 'foot' ? 'foot' : 'ship'); } }
  if (!playing || dialogOpen() || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = e.code; if (/^(Arrow|Space)/.test(k)) e.preventDefault();
  if (e.repeat) return; keys.add(k);
  if (/^(Digit|Numpad)[0-9]$/.test(k)) goTo((+k.slice(-1) + 9) % 10);
  else if (k === 'KeyE' || k === 'Enter') { if (k === 'Enter' && document.activeElement?.tagName === 'BUTTON') return; act(); } else if (k === 'KeyQ') emote('wave'); else if (k === 'KeyF') emote('fire'); else if (k === 'KeyB') openBook(); else if (k === 'KeyH') { keysPinned = !!$('keys').classList.contains('off'); keysT = 0; } else if (k === 'Escape') showMenu(true);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); mouse.down = grab = eye.drag = false; mouse.over = false; freeTouch(); });
document.addEventListener('mouseleave', () => { mouse.over = false; });
// Looking around: drag with the right mouse button, or hold C and move the mouse. The view swings back when you set off.
const eye = { yaw: 0, pitch: 0, drag: false, up: 0 }; let grab = false; // grab: a button went down on the game itself
const looking = () => eye.drag || Math.abs(eye.yaw) + Math.abs(eye.pitch) > 0.06;
addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  if (grab) { mouse.down = !!(e.buttons & 1); eye.drag = !!(e.buttons & 2); }
  if (playing && (eye.drag || (keys.has('KeyC') && e.target === canvas))) { eye.up = 0; eye.yaw = clamp(eye.yaw - e.movementX * 0.005, -Math.PI, Math.PI); eye.pitch = clamp(eye.pitch - e.movementY * 0.005, -1.15, 1.45); }
});
addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; mouse.x = (e.clientX / innerWidth) * 2 - 1; mouse.y = (e.clientY / innerHeight) * 2 - 1; mouse.over = e.target === canvas; });
canvas.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse') { finger(e); return; } grab = true; if (e.button === 0) mouse.down = mouse.over = true; if (e.button === 2) eye.drag = true; canvas.setPointerCapture(e.pointerId); document.activeElement?.blur?.(); });
for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, (e) => { if (e.pointerType !== 'mouse') return; mouse.down = grab = eye.drag = false; });
for (const el of [canvas, $('hud')]) el.addEventListener('contextmenu', (e) => e.preventDefault());
const has = (...k) => k.some((x) => keys.has(x));
const dead = (v) => { const a = Math.abs(v); return a < 0.14 ? 0 : Math.sign(v) * Math.min(1, ((a - 0.14) / 0.7) ** 1.4); };
// Touch: a finger on the left half is a joystick that appears where it lands, one on the right half looks around.
const pad = { x: 0, y: 0, id: null, ox: 0, oy: 0, look: null, main: false, fast: false }, STICK = 52;
const freeStick = () => { pad.id = null; pad.x = pad.y = 0; const s = $('stick'); s.classList.remove('on'); s.style.left = s.style.top = ''; s.firstChild.style.transform = ''; };
const freeTouch = () => { freeStick(); pad.look = null; pad.main = pad.fast = false; eye.drag = false; document.querySelectorAll('#pads .down').forEach((b) => b.classList.remove('down')); };
function finger(e) {
  if (!playing) return; openWorlds(false); canvas.setPointerCapture(e.pointerId);
  if (e.clientX < innerWidth * 0.5 && pad.id === null) {
    pad.id = e.pointerId; pad.ox = Math.max(70, e.clientX); pad.oy = Math.min(innerHeight - 70, e.clientY);
    const s = $('stick'); s.classList.add('on'); s.style.left = pad.ox + 'px'; s.style.top = pad.oy + 'px'; moveStick(e);
  } else if (pad.look === null) { pad.look = e.pointerId; pad.lx = e.clientX; pad.ly = e.clientY; eye.drag = true; eye.up = 0; }
}
function moveStick(e) {
  let x = (e.clientX - pad.ox) / STICK, y = (e.clientY - pad.oy) / STICK; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
  pad.x = x; pad.y = y; $('stick').firstChild.style.transform = `translate(${x * STICK}px, ${y * STICK}px)`;
}
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId === pad.id) moveStick(e);
  else if (e.pointerId === pad.look) { eye.yaw = clamp(eye.yaw - (e.clientX - pad.lx) * 0.008, -Math.PI, Math.PI); eye.pitch = clamp(eye.pitch - (e.clientY - pad.ly) * 0.008, -1.15, 1.45); pad.lx = e.clientX; pad.ly = e.clientY; }
});
for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(n, (e) => { if (e.pointerId === pad.id) freeStick(); else if (e.pointerId === pad.look) { pad.look = null; eye.drag = false; } });
document.querySelectorAll('[data-hold]').forEach((b) => {
  const set = (on) => { pad[b.dataset.hold] = on; b.classList.toggle('down', on); };
  b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); set(true); });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, () => set(false));
});
// Browsers don't turn a tap into a click while another finger is down (say, on the joystick), so do that here.
const taps = new Map(); let tapped = 0;
$('hud').addEventListener('pointerdown', (e) => { const b = e.target.closest('button'); if (b && e.pointerType !== 'mouse' && !b.dataset.hold) taps.set(e.pointerId, [b, e.clientX, e.clientY]); });
$('hud').addEventListener('pointercancel', (e) => taps.delete(e.pointerId));
$('hud').addEventListener('pointerup', (e) => { const t = taps.get(e.pointerId); taps.delete(e.pointerId); if (t && Math.hypot(e.clientX - t[1], e.clientY - t[2]) < 24) { tapped = e.timeStamp; t[0].click(); } });
addEventListener('click', (e) => { if (e.isTrusted && tapped && e.timeStamp - tapped < 600) { tapped = 0; e.stopPropagation(); e.preventDefault(); } }, true); // the browser's own click for the same tap
document.querySelectorAll('[data-do]').forEach((b) => { b.onclick = () => emote(b.dataset.do); });
const openWorlds = (on) => { $('dock').classList.toggle('open', on); $('worldsBtn').setAttribute('aria-expanded', on); };
$('worldsBtn').onclick = () => openWorlds(!$('dock').classList.contains('open'));
function touchControls() {
  const l = Math.hypot(pad.x, pad.y), live = l > 0.16, c = { kx: 0, mx: 0, my: 0, stick: live, space: false }, ease = (v) => Math.sign(v) * Math.abs(v) ** 1.5;
  if (me.mode === 'foot') { c.space = pad.main; if (live) { c.kx = ease(pad.x) * 0.85; c.s = pad.y > 0.65; c.w = !c.s; c.shift = l > 0.97 && pad.y < -0.6; } }
  else { c.w = pad.main; c.space = pad.fast; if (live) { c.mx = ease(pad.x); c.my = ease(pad.y) * flip; } }
  return c;
}
// Game controllers. The on-screen hints follow whatever was used last: controller, mouse and keys, or fingers.
const gp = new Pads(); Object.assign(gp, { on: false, root: null, pick: -1, pickT: 0, nav: 0, seen: false });
// The Steam Deck can send trackpads, sticks and buttons as a mouse and keyboard as well, so there the mouse never steers and keys work alongside the controller.
const likeDeck = /Linux x86_64/.test(navigator.userAgent) && navigator.maxTouchPoints > 0 && Math.abs(Math.max(screen.width, screen.height) * devicePixelRatio - 1280) < 8 && Math.abs(Math.min(screen.width, screen.height) * devicePixelRatio - 800) < 8, deck = () => likeDeck || gp.steam;
const key = (i) => gp.labels[i], actKey = () => (gp.on ? key(2) : 'E');
function usePad(on) {
  gp.on = on; if (on) gp.seen = true; gp.root = null; choose(-1); if (on) { setTouch(false); freeTouch(); } document.documentElement.classList.toggle('gamepad', on);
  $('act').firstElementChild.textContent = actKey(); $('dock').dataset.a = key(0); if (me) { drawCrew(); if (playing) showKeys(me.mode === 'foot' ? 'foot' : 'ship'); }
  if (on && playing) navigator.wakeLock?.request('screen').catch(() => {}); // computers don't count controller buttons as being awake
}
let mousing = 0; addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; test.mouse += Math.abs(e.movementX) + Math.abs(e.movementY); if (gp.on) { document.documentElement.classList.add('mousing'); clearTimeout(mousing); mousing = setTimeout(() => document.documentElement.classList.remove('mousing'), 2000); } }); // show the cursor while it is moving
const places = () => [...$('dock').children, ...$('crew').querySelectorAll('button')]; // worlds, then friends
function choose(i) { gp.pick = i; gp.pickT = 7; places().forEach((b, j) => { b.classList.toggle('pick', j === i); if (j === i) b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }); }
function padStep(dt) {
  const fresh = gp.read(), was = gp.on; if (!was) { if (!gp.active) return; usePad(true); }
  if (fresh.length) test.press = fresh; $('testBtn').hidden = false; const root = openRoot(), hit = (i) => fresh.includes(i) && !gp.eaten.has(i);
  if (root !== gp.root || !was) { const first = root && (root === $('menu') ? $('go') : root.querySelector('[data-close]')); if (root) { gp.eat(); first.focus(); } else if (gp.root) gp.eat(); gp.root = root; }
  if (root === $('test')) { if (!gp.held(1)) gp.hold = 0; else if ((gp.hold += dt) > 1) { gp.eat(); root.close(); } return; }
  if (root) { padMenu(root, hit, dt); return; }
  if (gp.pick >= 0 && ((gp.pickT -= dt) < 0 || hit(1))) { choose(-1); if (hit(1)) gp.eat(); }
  const n = places().length, way = hit(15) - hit(14);
  if (way) { const at = PLACES.findIndex((p) => p.planet === me.planet); choose(gp.pick < 0 ? (at < 0 ? (way > 0 ? 0 : n - 1) : (at + way + n) % n) : (gp.pick + way + n) % n); sound.click(); }
  if (hit(0) && gp.pick >= 0) { const b = places()[gp.pick]; choose(-1); gp.eat(); b?.click(); }
  if (hit(1)) emote('fire'); if (hit(2)) act(); if (hit(3)) emote('wave'); if (hit(8)) openBook(); if (hit(9)) showMenu(true);
  if (hit(12) || hit(13)) { keysPinned = $('keys').classList.contains('off'); keysT = 0; }
  if (gp.rx || gp.ry) { eye.up = 0; eye.yaw = clamp(eye.yaw - gp.rx * Math.abs(gp.rx) * 2.8 * dt, -Math.PI, Math.PI); eye.pitch = clamp(eye.pitch - gp.ry * Math.abs(gp.ry) * 2 * dt, -1.15, 1.45); }
  if (hit(11)) eye.wasUp = true; // press the right stick to look straight ahead again
}
function padMenu(root, hit, dt) {
  const dx = gp.held(15) || gp.lx > 0.6 ? 1 : gp.held(14) || gp.lx < -0.6 ? -1 : 0, dy = dx ? 0 : gp.held(13) || gp.ly > 0.6 ? 1 : gp.held(12) || gp.ly < -0.6 ? -1 : 0, at = root.contains(document.activeElement) && document.activeElement !== root ? document.activeElement : null;
  if (gp.ry) root.scrollTop += gp.ry * 900 * dt;
  if (!dx && !dy) gp.nav = 0; else if (gp.nav <= 0 || (gp.nav -= dt) <= 0) {
    const go = at && nextIn(root, at, dx, dy); gp.nav = gp.nav < 0 ? 0.16 : 0.4; if (go) { go.focus(); go.scrollIntoView({ block: 'nearest' }); } else if (dy) root.scrollTop += dy * 90;
  }
  if (hit(0)) { gp.eat(); at?.click(); }
  else if (root === $('menu')) { if (hit(9) || (hit(1) && joined)) $('go').click(); }
  else if (hit(1) || hit(8) || hit(9)) root.close();
}
function padControls() {
  const main = gp.held(0, 7), live = !!(gp.lx || gp.ly), ease = (v) => Math.sign(v) * Math.abs(v) ** 1.5, c = { kx: 0, mx: 0, my: 0, stick: live, space: false }; if (dialogOpen()) return { ...c, stick: false };
  if (me.mode === 'foot') { c.space = main; if (live) { c.kx = ease(gp.lx) * 0.85; c.s = gp.ly > 0.65; c.w = !c.s; c.shift = gp.ly < -0.9; } }
  else { c.w = main; c.space = gp.held(5); c.s = gp.held(6); if (live) { c.mx = ease(gp.lx); c.my = ease(gp.ly) * flip; } }
  const k = keyControls(); for (const n of ['w', 's', 'up', 'down', 'space', 'shift']) c[n] ||= k[n]; c.kx = clamp(c.kx + k.kx, -1, 1);
  return c;
}
const keyControls = () => ({ kx: (has('KeyD', 'ArrowRight') ? 1 : 0) - (has('KeyA', 'ArrowLeft') ? 1 : 0), up: has('ArrowUp'), down: has('ArrowDown'), w: has('KeyW'), s: has('KeyS'), space: has('Space'), shift: has('ShiftLeft', 'ShiftRight') });
function controls() {
  if (gp.on) return padControls();
  if (touch) return touchControls();
  const on = !gp.seen && !deck() && mouse.over && !eye.drag && !keys.has('KeyC') && (!looking() || mouse.down || has('KeyW', 'Space')); // the mouse doesn't steer while you look around, or once a controller is in use
  return { ...keyControls(), mx: on ? dead(mouse.x) : 0, my: on ? dead(mouse.y) : 0, click: mouse.down };
}
// A page that shows what the controller really sends, for when something doesn't respond
const test = { key: '', mouse: 0, wheel: 0, press: [], html: '' };
addEventListener('wheel', () => { test.wheel++; }, { passive: true });
$('testBtn').hidden = !likeDeck; $('testBtn').onclick = () => { Object.assign(test, { key: '', mouse: 0, wheel: 0, press: [] }); $('test').showModal(); };
function drawTest() {
  const n = (v) => (v || 0).toFixed(2), names = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'L3', 'R3', 'Up', 'Down', 'Left', 'Right'];
  const rows = [['Controllers', gp.list.map((g) => `${g.id} (${g.mapping || 'no layout'})`).join(', ') || 'None found'], ['Left stick', `${n(gp.lx)}, ${n(gp.ly)}`], ['Right stick', `${n(gp.rx)}, ${n(gp.ry)}`], ['Last button', test.press.map((i) => names[i]).join(' ') || 'None yet'], ['Last key', test.key || 'None yet'], ['Mouse moved', Math.round(test.mouse)], ['Scrolled', test.wheel], ['Raw sticks', gp.list.map((g) => [...g.axes].map((v) => v.toFixed(1)).join(' ')).join(' | ') || 'None'], ['Steam Deck', deck() ? 'Yes' : 'No']];
  $('testRows').replaceChildren(...rows.flatMap(([k, v]) => ['dt', 'dd'].map((t, i) => Object.assign(document.createElement(t), { textContent: i ? v : k }))));
}

// ---------------------------------------------------------------- flying
const avoid = () => [...planets.map((P) => ({ p: P.center, r: P.r * 1.35 + 14 })), { p: light.root.position, r: 62 }];
function steerAuto(dt) {
  const A = me.auto, S = me.ship; let stop = 8, face = null;
  if (A.kind === 'player') {
    const o = others.get(A.id); if (!o || !o.seen) { me.auto = null; return 0; }
    if (o.mode === 1 && o.planet >= 0) { const P = planets[o.planet]; v1.copy(o.man.root.position).sub(P.center).normalize(); A.land = { P, dir: v1.clone() }; A.to = v1.multiplyScalar(P.r * 1.7).add(P.center).clone(); face = P.center; } else { A.land = null; A.to = v1.set(0, 6, 34).applyQuaternion(o.shipM.root.quaternion).add(o.shipM.root.position).clone(); face = o.shipM.root.position; }
  } else face = A.face;
  const dist = S.pos.distanceTo(A.to); let aim = v1.copy(A.to);
  // go around anything in the way
  let first = 1e9; const dir = v2.copy(A.to).sub(S.pos).normalize();
  for (const b of avoid()) {
    v3.copy(b.p).sub(S.pos); const along = v3.dot(dir); if (along < 0 || along > dist + b.r * 0.2 || along > first) continue;
    const off = v4.copy(S.pos).addScaledVector(dir, along).sub(b.p), l = off.length(); if (l >= b.r || A.to.distanceTo(b.p) < b.r * 0.9 && dist < b.r) continue;
    if (l < 1) off.set(0, 1, 0.3); off.normalize(); first = along; aim = v1.copy(b.p).addScaledVector(off, b.r * 1.2);
    if (S.pos.distanceTo(b.p) < b.r * 1.15) aim.addScaledVector(v3.normalize(), -b.r * 0.35);
  }
  const arrive = dist < stop + 12; const want = v2.copy(arrive && face ? face : aim).sub(S.pos).normalize(), ang = S.fwd.angleTo(want);
  const rate = Math.min(ang, 1.9 * dt * smooth(0, 0.5, ang + 0.12)); if (ang > 1e-4) { v3.crossVectors(S.fwd, want); if (v3.lengthSq() < 1e-8) v3.copy(S.up); turn(S.fwd, v3.normalize(), rate); }
  me.bank = lerp(me.bank, clamp(v3.dot(S.up) * -ang * 1.3, -0.7, 0.7), Math.min(1, dt * 3));
  if (arrive && ang < 0.12) { const L = A.land; me.auto = null; if (L) land(L.P, L.dir); else if (A.done) sayNear(A.done); return 0; }
  A.t = (A.t || 0) + dt; if (A.t > 60) me.auto = null;
  return arrive ? 0 : clamp((first < 1e9 ? 400 : dist - stop) * 0.95, 14, 560) * smooth(1.5, 0.35, ang);
}
function fly(dt) {
  const S = me.ship, c = controls(); let want = 0, tx = 0, ty = 0;
  const [P, h] = nearest(S.pos), rad = v4.copy(S.pos).sub(P.center).normalize().clone(), alt = S.pos.distanceTo(P.center) - P.ground(rad);
  if (me.auto && (c.stick || c.kx || c.w || c.s || c.click || c.up || c.down)) { me.auto = null; toast(null, 'You have the controls'); }
  if (me.auto) want = steerAuto(dt); else {
    tx = clamp(c.kx + c.mx, -1, 1); ty = clamp(-c.my + (c.up ? 0.8 : 0) - (c.down ? 0.8 : 0), -1, 1);
    const go = c.w || c.click || c.space; want = go ? (c.space || c.shift ? (level >= 3 ? 330 : 240) : 95) : c.s ? -28 : 0;
    if (alt < P.r * 0.8) want = Math.min(want, lerp(48, want, smooth(10, P.r * 0.8, alt)));
    if (!go) { tx *= 0.75; ty *= 0.75; }
  }
  if (me.mode !== 'ship') return;
  me.speed = lerp(me.speed, want, 1 - Math.exp(-dt * (want > me.speed ? 1.6 : 2.4)));
  // near a world "up" bends to point away from the ground, so you can skim around it
  const near = 1 - smooth(P.r * 0.3, P.r * 1.0, alt), U = v1.copy(Y).lerp(rad, near).normalize().clone();
  if (me.lastRad && me.lastP === P && near > 0) { q1.setFromUnitVectors(me.lastRad, rad); S.fwd.applyQuaternion(new T.Quaternion().slerp(q1, near)); }
  me.lastRad = rad; me.lastP = P;
  if (!me.auto) {
    turn(S.fwd, U, -tx * 1.35 * dt); const right = v2.crossVectors(S.fwd, U).normalize(), pitch = Math.asin(clamp(S.fwd.dot(U), -1, 1));
    turn(S.fwd, right, clamp(ty * 1.1 * dt, -1.25 - pitch, 1.25 - pitch)); me.bank = lerp(me.bank, tx * 0.62, Math.min(1, dt * 4));
  }
  S.fwd.normalize(); S.up.lerp(U, Math.min(1, dt * 3)); flat(S.up, S.fwd);
  S.pos.addScaledVector(S.fwd, me.speed * dt);
  // soft bumpers: nothing in space can hurt the ship
  const bump = (p, r, msg) => { v2.copy(S.pos).sub(p); const l = v2.length(); if (l >= r) return false; v2.divideScalar(l || 1); S.pos.copy(p).addScaledVector(v2, r); const into = S.fwd.dot(v2) * Math.sign(me.speed || 1); if (into < -0.02) { S.fwd.addScaledVector(v2, -into * Math.min(1, dt * 5) * Math.sign(me.speed || 1)).normalize(); me.speed *= 1 - Math.min(0.9, dt * 1.5 * -into); } if (msg) tip(msg); return true; };
  bump(P.center, P.ground(rad) + (P.land ? 7 : 16));
  bump(light.root.position, 34);
  if (Math.abs(Math.hypot(S.pos.x, S.pos.z) - BELT.r) < 110 && Math.abs(S.pos.y) < 90) for (const r of belt.rocks) if (r.p.distanceToSquared(S.pos) < (r.r + 4) ** 2 && bump(r.p, r.r + 3.5) && !(me.bonk > time.value)) { me.bonk = time.value + 1; sound.boing(); }
  if (S.pos.length() > 3700) { S.pos.setLength(3700); tip("That's the edge of the map. Let's turn around!"); }
  look(S.fwd, S.up, S.quat);
  me.power = clamp(Math.abs(me.speed) / 200, 0, 1.6) + (want > 5 ? 0.25 : 0);
  // visiting a world for the first time
  const vis = h < P.r * 1.2 ? P.index : -1; if (vis !== me.planet) { me.planet = vis; if (vis >= 0) { sound.key = P.music; if (!me.met?.has(vis)) { (me.met ||= new Set()).add(vis); toast(thumbs[vis], P.short || P.name, P.hello, 7); } } else sound.key = 0; }
}
function land(P, dir) {
  me.auto = null; const S = me.ship, spot = P.dryNear(dir || v1.copy(S.pos).sub(P.center).normalize().clone(), Math.random, 1.2, 0.16, 3.5);
  me.mode = 'land'; me.t = 0; me.P = P; sound.whoosh();
  const f = flat(S.fwd.clone(), spot); me.move = { d0: S.pos.clone().sub(P.center).normalize(), r0: S.pos.distanceTo(P.center), q0: S.quat.clone(), d1: spot, r1: P.ground(spot) + 2.15, q1: look(f, spot, new T.Quaternion()), f };
}
function landing(dt) {
  const M = me.move, S = me.ship, k = (me.t = Math.min(1, me.t + dt / 3.2)), e = k * k * (3 - 2 * k);
  q1.setFromUnitVectors(M.d0, M.d1); v1.copy(M.d0).applyQuaternion(new T.Quaternion().slerp(q1, Math.min(1, e * 1.25)));
  const floor = me.P.ground(v1) + 2.15; S.pos.copy(v1).multiplyScalar(Math.max(floor, lerp(M.r0, M.r1, k < 1 ? 1 - (1 - e) ** 1.3 : 1))).add(me.P.center);
  S.quat.slerpQuaternions(M.q0, M.q1, Math.min(1, e * 1.4)); me.bank *= 0.92; me.speed = 0; me.power = 0.7 * (1 - k) + 0.1;
  if (k > 0.75 && Math.random() < 0.7) { v2.copy(M.d1).multiplyScalar(me.P.ground(M.d1) + 0.3).add(me.P.center); sparks.burst(v2, 3, 7, DUSTY, 0.9, 1.6); }
  if (k >= 1) {
    me.mode = 'foot'; me.planet = me.P.index; me.power = 0; S.fwd.copy(M.f); S.up.copy(M.d1); sound.thud();
    const F = me.foot, side = v2.crossVectors(M.f, M.d1).normalize(), d = v1.copy(M.d1).multiplyScalar(me.P.r).addScaledVector(side, 4.6).addScaledVector(M.f, 1).normalize();
    F.pos.copy(d).multiplyScalar(me.P.ground(d)).add(me.P.center); F.up.copy(d); F.fwd.copy(M.f); flat(F.fwd, d); F.v = F.vr = 0; F.ground = true; showKeys('foot'); send(true);
    const left = crystals.filter((c, i) => c.planet === me.P.index && !got.has(i)).length; sound.key = me.P.music;
    toast(thumbs[me.P.index], `Welcome to ${me.P.name}!`, left ? `${left} star ${left === 1 ? 'crystal is' : 'crystals are'} hiding here. Look for the light beams.` : 'You found every crystal here. Go say hi to the animals!');
  }
}
function lift(then) {
  const S = me.ship, F = me.foot; me.mode = 'lift'; me.t = 0; me.then = then; me.P = planets[me.planet] || me.P; S.up.copy(S.pos).sub(me.P.center).normalize(); flat(S.fwd, S.up); sound.whoosh();
  me.move = { p0: S.pos.clone(), up: S.up.clone(), h: Math.max(26, me.P.r * 0.42), q0: S.quat.clone() }; F.v = 0; showKeys('ship');
}
function lifting(dt) {
  const M = me.move, S = me.ship; me.t = Math.min(1, me.t + dt / 2.3); const e = me.t * me.t * (3 - 2 * me.t);
  S.pos.copy(M.p0).addScaledVector(M.up, M.h * e); look(S.fwd, M.up, q1); S.quat.slerpQuaternions(M.q0, q1, Math.min(1, me.t * 3)); me.power = 1; me.speed = 0;
  if (me.t < 0.35) sparks.burst(M.p0, 3, 8, DUSTY, 0.8, 1.6);
  if (me.t >= 1) { me.mode = 'ship'; me.speed = 25; me.lastRad = null; const g = me.then; me.then = null; if (g != null) typeof g === 'function' ? g() : goTo(g); send(true); }
}

// ---------------------------------------------------------------- walking
function walk(dt) {
  const F = me.foot, P = me.P, c = controls(), L = v1.copy(F.pos).sub(P.center); let r = L.length(); const up = L.divideScalar(r).clone();
  const go = c.w || c.up || c.click, back = c.s || c.down; turn(F.fwd, up, -clamp(c.kx + (c.click ? c.mx : 0), -1, 1) * 2.5 * dt); flat(F.fwd, up);
  const want = go ? (c.shift ? 19 : 12) : back ? -7 : 0; F.v = lerp(F.v, want, 1 - Math.exp(-dt * 9));
  const g0 = P.ground(up); let next = v2.copy(F.pos).sub(P.center).addScaledVector(F.fwd, F.v * dt).normalize().clone();
  const ahead = P.ground(v3.copy(F.pos).sub(P.center).addScaledVector(F.fwd, Math.sign(F.v) * 1.2).normalize()); if (Math.abs(F.v) > 0.2 && ahead - r > 1.2 && ahead - g0 > 2.7) { next = up; F.v *= 0.4; } // too steep to walk, but jumping works
  const wp = v3.copy(next).multiplyScalar(r);
  for (const s of P.solids) { const dx = wp.distanceTo(s.p); if (dx < s.r + 0.45 && r < s.p.length() + 3.2) { v4.copy(wp).sub(s.p); flat(v4, next); wp.addScaledVector(v4, s.r + 0.45 - dx); } }
  next = wp.normalize().clone(); const g = P.ground(next), wet = P.look.sea && P.height(next) < 0;
  if (c.space && !F.held) { if (F.ground) { F.vr = 10.5; F.ground = false; sound.jump(); } F.held = true; } if (!c.space) F.held = false;
  F.jet = c.space && !F.ground && (F.jet || F.vr < 5) && F.fuel > 0; if (F.jet) { F.vr = Math.min(7.5, F.vr + 46 * dt); F.fuel -= dt / 1.8; }
  F.vr -= 21 * (P.gravity || 1) * dt; r += F.vr * dt;
  if (r <= g || (F.ground && r - g < 0.6 && F.vr <= 0)) {
    if (!F.ground && F.vr < -7) { sound.thud(); v4.copy(next).multiplyScalar(g + 0.1).add(P.center); sparks.burst(v4, 8, 4, DUSTY, 0.6, 0.8); }
    r = g > r ? Math.max(g - 0.7, lerp(r, g, Math.min(1, dt * 16))) : g; F.vr = 0; F.ground = true; F.fuel = 1;
    if (wet && P.look.sea.lava) { F.vr = 17; F.ground = false; sound.boing(); v4.copy(next).multiplyScalar(g).add(P.center); sparks.burst(v4, 26, 10, WARM, 0.8, 1); tip(P.index === SUN ? 'Boing! The sunshine pools are bouncy.' : 'Boing! The lava is bouncy.'); }
  } else F.ground = false;
  F.pos.copy(next).multiplyScalar(r).add(P.center); F.up.copy(next); flat(F.fwd, next); look(F.fwd, next, F.quat);
  F.stepT = (F.stepT || 0) + Math.abs(F.v) * dt; if (F.ground && F.stepT > 3.1) { F.stepT = 0; sound.step(wet); if (wet) { v4.copy(F.pos); sparks.burst(v4, 5, 3, [new T.Color('#bfeaff')], 0.5, 0.5); } }
  me.power = 0;
  if (me.call) { // the ship flies over when you call it
    const C = me.call, S = me.ship; C.t = Math.min(1, C.t + dt / 2.4); const e = C.t * C.t * (3 - 2 * C.t); q1.setFromUnitVectors(C.d0, C.d1); v1.copy(C.d0).applyQuaternion(new T.Quaternion().slerp(q1, e));
    S.pos.copy(v1).multiplyScalar(Math.max(P.ground(v1) + 2.15, lerp(C.r0, C.r1, e)) + Math.sin(e * Math.PI) * 16).add(P.center); S.up.copy(v1); flat(S.fwd, v1); look(S.fwd, v1, S.quat); me.power = 0.8 * (1 - C.t); if (C.t >= 1) { me.call = null; sound.thud(); }
  }
}
function callShip() {
  const P = me.P, F = me.foot, S = me.ship, d = v1.copy(F.pos).sub(P.center).addScaledVector(F.fwd, 7).normalize().clone(), spot = P.dryNear(d, Math.random, 1.0, 0.25, 3);
  me.call = { t: 0, d0: S.pos.clone().sub(P.center).normalize(), d1: spot, r0: S.pos.distanceTo(P.center), r1: P.ground(spot) + 2.15 }; sound.whoosh(); toast(null, 'Here comes your ship!');
}

// ---------------------------------------------------------------- things to do with E
let action = null;
function findAction() {
  if (me.mode === 'foot') {
    let b = null, bd = 6; for (const c of herd) if (!c.whale && c.P === me.P && !(c.rest > time.value)) { const d = c.pos.distanceTo(me.foot.pos); if (d < bd) { bd = d; b = c; } }
    if (b) return { text: `Say hi to the ${FRIENDS[b.kind].name}`, run: () => greet(b) };
    if (me.call) return null;
    return me.ship.pos.distanceTo(me.foot.pos) < 10 ? { text: 'Fly', run: () => lift() } : { text: 'Call your ship', run: callShip };
  }
  if (me.mode !== 'ship') return null;
  for (const c of herd) if (c.whale && !(c.rest > time.value) && c.pos.distanceTo(me.ship.pos) < 75) return { text: 'Say hi to the sky whale', run: () => greet(c) };
  if (me.auto) return { text: 'Stop here', run: () => { me.auto = null; } };
  const [P, h] = nearest(me.ship.pos); if (P.land && h < P.r * 1.35 + 40) return { text: `Land on ${P.name}`, run: () => land(P) };
  if (me.ship.pos.distanceTo(light.root.position) < 150) return { text: 'Ring the lighthouse bell', run: () => { sound.bell(); v1.copy(light.root.position); v1.y += 38; sparks.burst(v1, 90, 26, PARTY, 2, 2.4); } };
  return null;
}
function act() { if (!action) return; const b = $('act'); b.classList.add('pressed'); setTimeout(() => b.classList.remove('pressed'), 130); action.run(); }
$('act').onclick = (e) => { act(); e.currentTarget.blur(); };
function greet(c) {
  c.happy = 3.4; c.rest = time.value + 7; sound.voice(c.voice); v1.copy(c.pos).addScaledVector(c.up, c.whale ? 12 : 2.4); sparks.burst(v1, c.whale ? 60 : 22, c.whale ? 22 : 4, HEARTS, 1.4, c.whale ? 3 : 0.9);
  if (me.mode === 'foot') { me.man.waveT = 1.6; net.send({ t: 'do', k: 'wave' }); }
  if (!pals.has(c.kind)) { pals.add(c.kind); net.send({ t: 'pal', i: c.kind }); newPal(c.kind); saved(); }
}
function newPal(i, by) { const f = FRIENDS[i]; sound.friend(); toast(palPics[i], by ? `${by} met a ${f.name}!` : `New friend: ${f.name}!`, f.fact); }
function emote(k) {
  if (me.mode !== 'foot' && me.mode !== 'ship') return; net.send({ t: 'do', k }); show(me, k); if (k === 'fire' && Math.abs(me.mode === 'foot' ? me.foot.v : me.speed) < 3 && !looking()) eye.up = 3.2; // look up to watch
  if (k === 'wave' && me.mode === 'foot') for (const c of herd) if (!c.whale && c.pos.distanceTo(me.foot.pos) < 22) { c.happy = 2.5; }
}
function show(p, k) {
  const foot = p === me ? me.mode === 'foot' : p.mode === 1, at = foot ? p.man.root : p.shipM.root, up = v3.set(0, 1, 0).applyQuaternion(at.quaternion).clone();
  if (k === 'wave') { p.man.waveT = 1.8; sound.tone(660, 0, 0.15, 0.08); sound.tone(880, 0.13, 0.25, 0.08); if (!foot) { v1.copy(at.position).addScaledVector(up, 4); sparks.burst(v1, 24, 9, HEARTS, 1.2, 1.4); } return; }
  const base = at.position.clone().addScaledVector(up, foot ? 2.4 : 3), top = base.clone().addScaledVector(up, foot ? 15 : 24); sound.pop();
  for (let i = 0; i < 16; i++) sparks.add(base.x, base.y, base.z, up.x * (20 + i * 2), up.y * (20 + i * 2), up.z * (20 + i * 2), 1, 0.8, 0.4, 0.5, 0.7);
  setTimeout(() => sparks.burst(top, 150, foot ? 17 : 30, PARTY, 1.9, foot ? 1.2 : 2), 380);
}

// ---------------------------------------------------------------- traveling with the number keys or the dock
const PLACES = [...PLANETS.map((p, i) => ({ planet: i, name: p.name })).filter((p) => p.planet !== 1 && p.planet !== SUN), { planet: 1, name: 'Button' }, { station: true, name: STATION.name }, { planet: SUN, name: 'the Sun', short: 'Sun' }];
function goTo(i) {
  openWorlds(false);
  const D = PLACES[i]; if (!D || !playing) return; if (me.mode === 'land' || me.mode === 'lift') return;
  if (me.mode === 'foot') { if (D.planet === me.P.index) { toast(thumbs[D.planet], `You're on ${D.name}`); return; } me.call = null; lift(i); return; }
  const S = me.ship; sound.whoosh();
  if (D.station) { v1.copy(S.pos).sub(light.root.position).normalize().add(v2.set(-0.8, 0.15, 0)).normalize(); me.auto = { kind: 'place', i, to: v1.multiplyScalar(105).add(light.root.position).clone(), face: light.root.position.clone(), done: 'the lighthouse' }; } else {
    const P = planets[D.planet]; v1.copy(S.pos).sub(P.center).normalize().multiplyScalar(0.8).add(v2.copy(P.center).normalize().multiplyScalar(-1)).normalize(); me.auto = { kind: 'place', i, to: v1.multiplyScalar(P.r * (P.land ? 2.05 : 1.75)).add(P.center).clone(), face: P.center, done: P.land ? P.name : null };
  }
  toast(D.station ? 'rocket' : thumbs[D.planet], `Flying to ${D.station ? 'the lighthouse' : D.name}`);
}
function goToPlayer(id) {
  const o = others.get(id); if (!o?.seen) return; const n = nameOf(o.info);
  if (me.mode === 'foot') { me.call &&= null; if (o.mode === 1 && o.planet === me.P.index) { toast(null, `${n} is on this world too. Follow their arrow!`); return; } lift(() => goToPlayer(id)); return; }
  if (me.mode !== 'ship') return; me.auto = { kind: 'player', id, to: V() }; sound.whoosh(); toast(null, `Flying to ${n}`);
}
const sayNear = (n) => { if (n !== 'the lighthouse') sound.say(touch ? `Tap the button to land on ${n}` : `Press ${actKey()} to land on ${n}`); };

// ---------------------------------------------------------------- finding crystals
const total = () => got.size;
function collect(dt) {
  const foot = me.mode === 'foot', p = foot ? v1.copy(me.foot.pos).addScaledVector(me.foot.up, 1.2) : me.ship.pos; if (!foot && me.mode !== 'ship') return;
  crystals.forEach((c, i) => {
    if (got.has(i) || (c.size === 1) !== foot || c.pos.distanceTo(p) > (foot ? 2.7 : 15)) return;
    got.add(i); net.send({ t: 'get', i }); found(i, null); saved();
  });
}
function found(i, by) {
  const c = crystals[i]; sound.crystal(); sparks.burst(c.pos, c.size > 1 ? 120 : 60, c.size > 1 ? 24 : 9, WARM, 1.5, c.size > 1 ? 2.6 : 1.1); drawScore(true);
  const was = level; setLevel(); if (level > was) return milestone();
  if (by) { toast('crystal', `${by} found a star crystal!`); return; }
  const left = crystals.filter((k, j) => k.planet === c.planet && !got.has(j)).length, where = c.planet < 0 ? 'the asteroid belt' : c.planet === 7 ? "Jumbo's rings" : PLANETS[c.planet].name;
  toast('crystal', 'You found a star crystal!', left ? `${left} more ${c.planet < 0 || c.planet === 7 ? 'in' : 'on'} ${where}.` : `That was the last one ${c.planet < 0 || c.planet === 7 ? 'in' : 'on'} ${where}!`);
}
function setLevel() { level = MILESTONES.filter((m) => got.size >= m).length; light.set(level); }
let party = 0;
function milestone() {
  sound.fanfare(); party = level === 4 ? 40 : 6;
  toast('star', ['', 'The lighthouse woke up!', 'The lighthouse is getting brighter!', 'The lighthouse is almost ready!', 'You lit the lighthouse!'][level], ['', 'Your ship earned a sparkle trail.', 'Your ship earned rainbow engines.', 'Your ship earned super boost.', 'You found every star crystal. What a crew!'][level], 9);
}
function saved() { if (!net.online) store.set('solo-' + code, { c: [...got], f: [...pals] }); }

// ---------------------------------------------------------------- on-screen bits
let toastT = 0; const tips = new Map();
function toast(pic, title, text = '', secs = 5) {
  const t = $('toast'); t.replaceChildren(); if (pic instanceof HTMLCanvasElement) { const c = document.createElement('canvas'); c.width = pic.width; c.height = pic.height; c.getContext('2d').drawImage(pic, 0, 0); t.append(c); } else if (pic) { const s = document.createElement('span'); s.className = 'pic'; s.innerHTML = PIC[pic]; t.append(s); }
  const d = document.createElement('div'), b = document.createElement('strong'); b.textContent = title; d.append(b, text); t.append(d); t.classList.add('on'); toastT = text ? secs + 1.5 : 3; sound.say(`${title} ${text}`);
}
const tip = (m) => { if ((tips.get(m) || -99) > time.value - 25) return; tips.set(m, time.value); toast(null, m); };
function drawScore(pop) {
  $('count').innerHTML = `${total()} <small>of ${CRYSTALS}</small>`; $('bar').firstElementChild.style.width = (total() / CRYSTALS) * 100 + '%';
  if (pop) { const s = $('score'); s.classList.remove('pop'); void s.offsetWidth; s.classList.add('pop'); }
  [...$('dock').children].forEach((b, i) => { const D = PLACES[i]; if (D.station) return; const n = crystals.filter((c, j) => c.planet === D.planet && !got.has(j)).length; b.querySelector('.left').textContent = n ? '★ ' + n : '✓'; b.querySelector('.left').title = n ? `${n} crystals left` : 'All found'; });
}
const thumbs = [], palPics = []; let stationPic;
function makePictures() { // little portraits for the dock and the friends book, taken with the real 3D models
  const size = 200, big = size * 3, c = new T.PerspectiveCamera(30, 1, 1, 100), bg = scene.background; scene.background = null; renderer.setPixelRatio(1); renderer.setSize(big, big, false);
  const snap = (col) => { renderer.setClearColor(col, 1); renderer.render(scene, c); const o = document.createElement('canvas'); o.width = o.height = size; const x = o.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(canvas, 0, 0, size, size); return o; };
  const hide = [stars, dust, sun, sparks.points]; hide.forEach((h) => { h.visible = false; });
  for (const P of planets) {
    const d = P.r / Math.sin(0.262) * (P.land ? 1.16 : 1.35), dir = v1.copy(P.center).normalize().multiplyScalar(-1).applyAxisAngle(Y, 0.6); if (P.index === SUN) dir.set(-1, 0, 0.4); dir.y += 0.25; c.near = d * 0.4; c.far = d * 1.9; c.position.copy(P.center).addScaledVector(dir.normalize(), d); c.lookAt(P.center); c.updateProjectionMatrix(); c.updateMatrixWorld(); P.lod(c.position); if (P.land) P.detail.visible = false;
    thumbs.push(snap('#0f3443')); 
  }
  c.near = 20; c.far = 400; c.position.copy(light.root.position).add(v1.set(-150, 40, 60)); c.lookAt(light.root.position); c.updateProjectionMatrix(); stationPic = snap('#0f3443');
  const spot = V(500, -170, 60);
  CREATURES.forEach((f) => { const x = f(); const w = !!x.whale, k = w ? 8.5 : 1.22; x.move(0.4, false); x.g.position.copy(spot); x.g.rotation.set(0, 1.05, 0); scene.add(x.g); const mid = v2.copy(spot); mid.y += w ? 0.5 : x.voice === 900 ? 2 : 1.2; c.near = 0.5; c.far = 200; c.position.copy(mid).add(v3.set(-5.6 * k, 1.5 * k, 1.2 * k)); c.lookAt(mid); c.updateProjectionMatrix(); palPics.push(snap('#17495b')); scene.remove(x.g); });
  hide.forEach((h) => { h.visible = true; }); scene.background = bg; renderer.setClearColor('#000000', 1);
}
// pictures of each ship for the start menu, in the color you picked
const shipPics = new Map(); let studio;
function shipPic(h, c) {
  const key = h + '-' + c; if (!shipPics.has(key)) {
    const W = 480, H = 340; if (!studio) { studio = { scene: new T.Scene(), cam: new T.PerspectiveCamera(17, W / H, 1, 80), rt: new T.WebGLRenderTarget(W, H, { samples: 4 }) }; studio.scene.background = new T.Color('#0f3443'); studio.scene.add(new T.DirectionalLight('#fff1dc', 2.6), new T.AmbientLight('#cfe6ee', 1.5)); }
    const at = V(500, -260, 0), s = new Ship(COLORS[c], h), g = new T.Group(); s.power(0); s.gear(false, 1); g.add(s.root); g.position.copy(at); g.rotation.y = Math.PI / 2 - 0.55; studio.scene.add(g);
    studio.cam.position.copy(at).add(v1.set(-21, 7, 0)); studio.cam.lookAt(v2.copy(at)); studio.scene.updateMatrixWorld(true); renderer.setRenderTarget(studio.rt); renderer.render(studio.scene, studio.cam); renderer.setRenderTarget(null);
    const px = new Uint8Array(W * H * 4); renderer.readRenderTargetPixels(studio.rt, 0, 0, W, H, px); studio.scene.remove(g);
    const o = document.createElement('canvas'); o.width = W; o.height = H; const x = o.getContext('2d'), im = x.createImageData(W, H), lut = Uint8Array.from({ length: 256 }, (_, i) => 255 * (i / 255) ** (1 / 2.2)); for (let y = 0; y < H; y++) for (let i = 0; i < W * 4; i++) im.data[y * W * 4 + i] = i % 4 === 3 ? 255 : lut[px[(H - 1 - y) * W * 4 + i]]; x.putImageData(im, 0, 0); shipPics.set(key, o);
  }
  return shipPics.get(key);
}
function buildDock() {
  $('dock').replaceChildren(...PLACES.map((D, i) => { const b = document.createElement('button'), n = document.createElement('b'), l = document.createElement('span'); n.textContent = (i + 1) % 10; l.className = 'left'; b.append(n, D.station ? stationPic : thumbs[D.planet], D.short || D.name, l); b.onclick = () => { goTo(i); b.blur(); }; return b; }));
}
function openBook() {
  $('bookNote').textContent = pals.size === FRIENDS.length ? 'You met everyone. What a friendly crew!' : `You have met ${pals.size} of ${FRIENDS.length}. ${touch ? 'Walk up to an animal and tap Say hi.' : `Walk up to an animal and press ${actKey()} to say hi.`}`;
  $('pals').replaceChildren(...FRIENDS.map((f, i) => { const g = document.createElement('figure'), s = document.createElement('strong'), met = pals.has(i); g.className = met ? '' : 'unmet'; s.textContent = met ? f.name : 'Not met yet'; g.append(met ? palPics[i] : Object.assign(document.createElement('div'), { className: 'who', textContent: '?' }), s, met ? f.fact : `Lives on ${PLANETS[f.planet].name}`); return g; })); keys.clear(); $('book').showModal();
}
$('bookBtn').onclick = openBook; $('menuBtn').onclick = () => showMenu(true);
document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });
const drawSound = () => $('soundBtn').classList.toggle('mute', !sound.on); $('soundBtn').onclick = (e) => { sound.set(!sound.on); store.set('sound', sound.on); drawSound(); e.currentTarget.blur(); }; drawSound();
let keysT = 0, keysPinned = false, keysMode = ''; const keysSeen = {};
function showKeys(mode) {
  keysMode = mode; const P = gp.on, A = P && key(0), kb = mode === 'foot' ? [['W', 'Walk (or hold the mouse button)'], ['A D', 'Turn'], ['Space', 'Jump, hold to fly'], ['Shift', 'Run'], ['Right drag', 'Look around (or hold C)'], ['Q', 'Wave'], ['F', 'Fireworks']] : [['Mouse', 'Steer'], ['W', 'Go (or hold the mouse button)'], ['Space', 'Go super fast'], ['S', 'Back up'], ['Right drag', 'Look around (or hold C)'], ['0 – 9', 'Fly to a place'], ['F', 'Fireworks']];
  const L = !P ? kb : mode === 'foot' ? [['Left stick', 'Walk and turn'], [A, 'Jump, hold to fly'], ['Right stick', 'Look around'], [key(2), 'The big white button'], [key(3), 'Wave'], [key(1), 'Fireworks'], ['◀ ▶', `Pick a place, then ${A}`]] : [['Left stick', 'Steer'], [`${A} or RT`, 'Go'], ['RB', 'Go super fast'], ['LT', 'Back up'], ['Right stick', 'Look around'], [key(2), 'The big white button'], ['◀ ▶', `Pick a place, then ${A}`], [key(1), 'Fireworks']], seen = mode + P;
  $('keys').innerHTML = L.map(([k, t]) => `<kbd>${k}</kbd><span>${t}</span>`).join('') + `<p>${P ? '▲' : 'H'} shows or hides this</p>`; if (!keysSeen[seen]) { keysSeen[seen] = 1; keysT = 26; }
}
function drawCrew() {
  const l = [...others.values()].map((o) => { const b = document.createElement('button'); b.style.setProperty('--c', COLORS[o.info.c]); b.innerHTML = '<i></i>'; b.append(nameOf(o.info)); b.title = 'Fly to ' + nameOf(o.info); b.onclick = () => { goToPlayer(o.info.id); b.blur(); }; return b; });
  if (!l.length) { const p = document.createElement('p'); p.textContent = net.online ? 'Just you so far. Friends join with these pictures:' : solo ? 'Solo version' : net.fails > 1 ? "Can't reach the game server, so friends can't see you. Trying again…" : 'Joining your crew…'; l.push(p); if (!solo) { const c = document.createElement('div'); c.className = 'pics'; c.innerHTML = [...code].map((d) => `<span class="pic">${PIC[PICTURES[d]]}</span>`).join(''); l.push(c); } } $('crew').replaceChildren(...l);
}
// labels that point to friends, your ship and the closest crystal
const marks = {};
function mark(key, pos, label, color, pic, lift = 0, hideNear = 0) {
  let m = marks[key]; if (!m) { m = marks[key] = document.createElement('div'); m.className = 'mark'; m.innerHTML = `${pic ? `<span class="pic">${PIC[pic]}</span>` : '<i></i>'}<span></span><em></em>`; m.txt = m.children[1]; m.arr = m.children[2]; if (color) m.style.setProperty('--c', color); $('marks').append(m); }
  m.seen = frame; const d = cam.position.distanceTo(pos); v1.copy(pos).project(cam); v2.copy(pos).applyMatrix4(cam.matrixWorldInverse); const behind = v2.z > 0; let x = v1.x, y = v1.y; if (behind) { x = -x; y = -y; }
  const edge = behind || Math.abs(x) > 0.93 || y > 0.86 || y < -0.62; if (edge) { const k = Math.max(Math.abs(x) / 0.9, y > 0 ? y / 0.72 : -y / 0.4, 1e-3); if (behind || k > 1) { x /= k; y /= k; } m.arr.style.transform = `rotate(${Math.atan2(-y * innerHeight, x * innerWidth)}rad)`; }
  m.classList.toggle('edge', edge); if (m.last !== label) { m.txt.textContent = m.last = label; m.half = 0; } m.hidden = !edge && d < hideNear;
  let px = ((x + 1) / 2) * innerWidth; if (edge) { m.half ||= m.offsetWidth / 2 + 8; px = clamp(px, m.half, innerWidth - m.half); } // keep the whole label on screen
  m.style.transform = `translate(${px}px, ${((1 - y) / 2) * innerHeight - (edge ? 0 : lift)}px) translate(-50%, -50%)`;
}
function drawMarks() {
  for (const o of others.values()) if (o.seen) { const f = o.mode === 1; v4.set(0, f ? 3 : 4.4, 0).applyQuaternion((f ? o.man : o.shipM).root.quaternion).add((f ? o.man : o.shipM).root.position); mark('p' + o.info.id, v4.clone(), nameOf(o.info), COLORS[o.info.c], null, 8); }
  const foot = me.mode === 'foot', from = foot ? me.foot.pos : me.ship.pos; if (foot && !me.call) mark('ship', v4.copy(me.ship.pos).addScaledVector(me.ship.up, 4).clone(), 'Your ship', COLORS[you.c], 'rocket', 10, 14);
  let b = -1, bd = foot ? 1e9 : 700; crystals.forEach((c, i) => { if (got.has(i) || (foot ? c.planet !== me.P.index : c.size === 1)) return; const d = c.pos.distanceTo(from); if (d < bd) { bd = d; b = i; } });
  if (b >= 0 && me.mode !== 'land' && me.mode !== 'lift') mark('crystal', crystals[b].pos, `${Math.round(bd)} steps`.replace('steps', foot ? 'steps' : 'away'), null, 'crystal', 34, foot ? 7 : 40);
  if (me.mode === 'ship') for (const P of planets) { const d = P.center.distanceTo(cam.position); if (d > P.r * 3 && !(me.auto?.i >= 0 && PLACES[me.auto.i].planet !== P.index)) { v2.copy(P.center).applyMatrix4(cam.matrixWorldInverse); v1.copy(P.center).project(cam); if (v2.z < 0 && Math.abs(v1.x) < 0.9 && v1.y < 0.85 && v1.y > -0.3) { const px = (P.r * 1.25 / (d * Math.tan(cam.fov * 0.00873))) * innerHeight / 2; mark('w' + P.index, P.center, P.short || P.name, '#a9cdd4', null, -px - 14); marks['w' + P.index].firstChild.hidden = true; } } }
  for (const k in marks) if (marks[k].seen !== frame) { marks[k].remove(); delete marks[k]; }
}

// ---------------------------------------------------------------- crew
const net = new Net({
  hi(m) {
    if (m.epoch !== epoch) { got.clear(); pals.clear(); epoch = m.epoch; } m.crystals.forEach((i) => got.add(i)); m.friends.forEach((i) => pals.add(i));
    for (const o of others.values()) o.remove(); others.clear(); m.players.forEach(addOther); setLevel(); drawScore(); drawCrew(); lastSent = '';
  },
  in(m) { addOther(m.p); drawCrew(); toast(null, `${nameOf(m.p)} joined your crew!`); sound.friend(); send(true); },
  out(m) { const o = others.get(m.id); if (!o) return; o.remove(); others.delete(m.id); drawCrew(); toast(null, `${nameOf(o.info)} went home`); },
  s(m) { for (const [id, ...s] of m.l) { const o = others.get(id); if (o) { o.buf.push([m.now, s]); if (o.buf.length > 30) o.buf.shift(); } } },
  got(m) { if (got.has(m.i)) return; got.add(m.i); found(m.i, who(m.by)); }, pal(m) { if (pals.has(m.i)) return; pals.add(m.i); newPal(m.i, who(m.by)); },
  do(m) { const o = others.get(m.by); if (o?.seen) show(o, m.k); },
  fresh(m) { epoch = m.epoch; got.clear(); pals.clear(); setLevel(); drawScore(); toast('star', 'A new adventure!', 'The star crystals are hiding again. Can you find them all?'); },
  lost() { for (const o of others.values()) o.remove(); others.clear(); drawCrew(); toast(null, 'Lost the connection', 'Trying to get back to your crew. You can keep playing.'); },
  cant() { drawCrew(); toast(null, "Can't reach your crew", "You can keep playing, but friends can't see you yet. Still trying."); },
  full() { drawCrew(); toast(null, 'This crew is full', 'Pick different pictures in the menu to start another crew.'); },
});
const who = (id) => (others.get(id) ? nameOf(others.get(id).info) : 'Your crew'); const addOther = (p) => { const o = new Player(p); o.seen = false; o.shipM.root.visible = o.man.root.visible = false; others.set(p.id, o); };
let sendT = 0, lastSent = '', quietT = 0;
function send(now) {
  if (!net.online || (!now && sendT > 0)) return; sendT = 0.066; const S = me.shipM.root, F = me.foot, foot = me.mode === 'foot', r = (v, k) => Math.round(v * k) / k, p = (a) => [r(a.x, 100), r(a.y, 100), r(a.z, 100)], q = (a) => [r(a.x, 1e4), r(a.y, 1e4), r(a.z, 1e4), r(a.w, 1e4)];
  const s = [foot ? 1 : 0, ...p(S.position), ...q(S.quaternion), ...p(F.pos), ...q(F.quat), foot ? me.P.index : me.planet, r(me.power, 100), foot ? r(Math.abs(F.v), 10) + (F.ground ? 0 : 100) + (F.jet ? 200 : 0) : 0], j = JSON.stringify(s);
  if (j === lastSent && quietT < 1.5 && !now) return; lastSent = j; quietT = 0; net.send({ t: 's', s });
}
function moveOthers(dt) {
  const at = net.now() - 150;
  for (const o of others.values()) {
    const B = o.buf; if (!B.length) continue; let i = B.length - 1; while (i > 0 && B[i][0] > at) i--; const a = B[i], b = B[i + 1] || a, k = b === a ? 0 : clamp((at - a[0]) / Math.max(1, b[0] - a[0]), 0, 1), A = a[1], Z = b[1];
    const pose = (o3, n) => { v1.set(A[n], A[n + 1], A[n + 2]); v2.set(Z[n], Z[n + 1], Z[n + 2]); if (v1.distanceTo(v2) > 400) v1.copy(v2); o3.position.lerpVectors(v1, v2, k); o3.quaternion.set(A[n + 3], A[n + 4], A[n + 5], A[n + 6]).slerp(q1.set(Z[n + 3], Z[n + 4], Z[n + 5], Z[n + 6]), k).normalize(); };
    pose(o.shipM.root, 1); if (!(o.mode === 0 && Z[0] === 1)) pose(o.man.root, 8); o.mode = A[0]; o.planet = A[15]; o.power = lerp(A[16], Z[16], k); let mv = A[17]; const jet = mv >= 200; if (jet) mv -= 200; const air = mv >= 100; if (air) mv -= 100;
    o.seen = true; o.shipM.root.visible = true; o.man.root.visible = o.mode === 1; o.man.animate(dt, mv, air, jet); o.trail(dt);
  }
}

// ---------------------------------------------------------------- camera and the main loop
const view = { q: new T.Quaternion(), focus: V(), slip: V(), off: V(0, 4, 13), tilt: -0.06, mode: '', fov: 58 };
function moveCamera(dt) {
  if (!playing) { // start screen: show off the ship in front of the lighthouse
    const S = me.ship, a = calm ? 0.5 : Math.sin(time.value * 0.12) * 0.3 + 0.45; v1.set(-Math.sin(a) * 15, 2.6, -Math.cos(a) * 15).applyQuaternion(S.quat); const fits = innerWidth > innerHeight || innerWidth > 760; v1.set(-7, 2.1, 15.5).applyAxisAngle(Y, a - 0.45); v1.applyQuaternion(S.quat); cam.position.copy(S.pos).add(v1);
    v2.set(fits ? -5.4 : 0, 1.6, -8).applyQuaternion(S.quat).add(S.pos); cam.up.copy(Y); cam.lookAt(v2); cam.fov = fit(50); viewW = 0; if (innerWidth < innerHeight && innerWidth < 760) cam.setViewOffset(innerWidth, innerHeight, 0, innerHeight * 0.2, innerWidth, innerHeight); else cam.clearViewOffset(); cam.updateProjectionMatrix(); view.q.copy(S.quat); view.focus.copy(S.pos); return;
  }
  const foot = me.mode === 'foot', F = me.foot, S = me.ship; if (foot) v1.copy(F.pos).addScaledVector(F.up, 1.9); else v1.copy(S.pos);
  if (view.mode !== foot) { if (view.mode !== '') view.slip.copy(view.focus).sub(v1); view.mode = foot; } view.slip.multiplyScalar(Math.exp(-dt * 3.2)); view.focus.copy(v1).add(view.slip);
  view.q.slerp(foot ? F.quat : S.quat, 1 - Math.exp(-dt * (foot ? 6 : 4.2)));
  const k = 1 - Math.exp(-dt * 3), fast = clamp(me.speed / 300, 0, 1.6), near = me.mode === 'land' || me.mode === 'lift'; view.off.lerp(v2.set(0, foot ? 2.6 : near ? 6 : 4.4, foot ? 8.5 : near ? 19 : 14 + fast * 2.5), k); view.tilt = lerp(view.tilt, foot ? -0.2 : near ? -0.22 : -0.13, k);
  // swing around the player; looking down lifts the camera, looking up mostly just tilts it, so it stays out of the ground
  moveEye(dt); q2.copy(view.q).multiply(q1.setFromAxisAngle(Y, eye.yaw));
  cam.position.copy(view.off).applyAxisAngle(X, eye.pitch < 0 ? eye.pitch : eye.pitch * 0.12).applyQuaternion(q2).add(view.focus);
  if (viewH !== innerHeight || viewW !== innerWidth) { viewH = innerHeight; viewW = innerWidth; cam.setViewOffset(viewW, viewH, 0, viewH * 0.085, viewW, viewH); } // leave room for the buttons at the bottom
  const [P] = nearest(cam.position); if (P.land) { v3.copy(cam.position).sub(P.center); const l = v3.length(), g = P.ground(v3.divideScalar(l)) + 1.1; if (l < g) cam.position.copy(P.center).addScaledVector(v3, g); }
  cam.quaternion.copy(q2).multiply(q1.setFromAxisAngle(X, view.tilt + eye.pitch)); view.fov = lerp(view.fov, foot ? 60 : 58 + (calm ? 0 : fast * 17), k); const want = fit(view.fov); if (Math.abs(cam.fov - want) > 0.01) { cam.fov = want; cam.updateProjectionMatrix(); }
}
function moveEye(dt) {
  const c = controls(), held = eye.drag || keys.has('KeyC') || (gp.on && !!(gp.rx || gp.ry)), off = c.w || c.s || c.click || c.stick || (me.mode === 'ship' ? c.space || me.auto : c.up || c.down);
  if (eye.up > 0) { eye.up -= dt; if (off || held) eye.up = 0; else { eye.pitch = lerp(eye.pitch, eye.up > 0.05 ? 1.08 : 0, 1 - Math.exp(-dt * 5)); eye.wasUp = true; return; } }
  if ((off && !held) || eye.wasUp || me.mode === 'land' || me.mode === 'lift') { const k = Math.exp(-dt * 3.5); eye.yaw *= k; eye.pitch *= k; if (held || !looking()) eye.wasUp = false; }
}
let frame = 0, viewW = 0, viewH = 0;
function step(dt) {
  padStep(dt); if ($('test').open) drawTest(); frame++; time.value += dt; sendT -= dt; quietT += dt; const now = (net.now() / 1000) % 100000;
  if (playing) {
    if (me.mode === 'ship') fly(dt); else if (me.mode === 'land') landing(dt); else if (me.mode === 'lift') lifting(dt); else walk(dt);
    collect(dt);
  }
  const R = me.shipM.root; R.position.copy(me.ship.pos); R.quaternion.copy(me.ship.quat); if (flying()) { R.quaternion.multiply(q1.setFromAxisAngle(v1.set(0, 0, 1), -me.bank)); if (!playing) { R.position.y += Math.sin(time.value * 1.1) * 0.25; me.power = 0.22; } }
  me.man.root.visible = me.mode === 'foot'; me.man.root.position.copy(me.foot.pos); me.man.root.quaternion.copy(me.foot.quat); me.man.animate(dt, Math.abs(me.foot.v), !me.foot.ground, me.foot.jet); me.trail(dt);
  sound.engine(flying() && playing ? me.power * 0.5 : 0);
  moveOthers(dt); moveCamera(dt); cam.updateMatrixWorld(); moveCreatures(dt, now); light.update(dt); drawCrystals();
  // fireworks when a milestone is reached, and around the finished lighthouse forever after
  party = Math.max(0, party - dt); if (Math.random() < dt * (party ? 2.2 : level === 4 && cam.position.distanceTo(light.root.position) < 900 ? 0.8 : 0)) {
    const at = party && Math.random() < 0.6 ? v1.set(rnd(90), 12 + Math.random() * 35, -70).applyQuaternion(cam.quaternion).add(cam.position) : v1.copy(light.root.position).add(v2.set(rnd(160), 30 + rnd(120), rnd(160))); sparks.burst(at, 110, 26, [PARTY[pick(5)], WARM[1]], 2.2, 2.4); if (party) sound.pop();
  }
  for (const P of planets) P.lod(cam.position);
  // sunlight and shadows follow the player
  const f = me.mode === 'foot' ? me.foot.pos : me.ship.pos, onSun = f.length() < SUN_R + 120, d = v1.copy(f).normalize().multiplyScalar(onSun ? 1 : -1), [P, h] = nearest(f), texel = 96 / 2048;
  sun.halo.material.uniforms.uOn.value = smooth(SUN_R * 1.25, SUN_R * 2.2, cam.position.length()); if (me.mode === 'foot' && me.foot.ground) sunMat.uniforms.uMe.value.copy(me.foot.pos); else sunMat.uniforms.uMe.value.set(1e5, 0, 0);
  look(v2.copy(d).multiplyScalar(-1), Y, q1); v3.copy(f).applyQuaternion(q1.invert()); v3.x = Math.round(v3.x / texel) * texel; v3.y = Math.round(v3.y / texel) * texel; v3.applyQuaternion(q1.invert());
  sunLight.target.position.copy(v3); sunLight.position.copy(v3).addScaledVector(d, 160); sunLight.target.updateMatrixWorld();
  const night = h < P.r ? smooth(0.25, -0.2, v2.copy(f).sub(P.center).normalize().dot(d)) : 0; ambient.intensity = 0.75 + night * 1.1; dust.material.uniforms.uOn.value = smooth(20, 90, h); sparks.flush();
  if (playing) {
    send(); action = findAction(); const a = $('act'), t = action?.text || ''; if (a.dataset.t !== t) { a.dataset.t = t; a.hidden = !t; a.lastElementChild.textContent = t; }
    toastT -= dt; if (toastT < 0) $('toast').classList.remove('on'); keysT -= dt; $('keys').classList.toggle('off', !(keysPinned || keysT > 0));
    const m = me.mode === 'foot' ? 'Jump' : 'Go'; if ($('main').textContent !== m) { $('main').textContent = m; $('fast').hidden = m === 'Jump'; }
    [...$('dock').children].forEach((b, i) => { b.classList.toggle('going', me.auto?.i === i || (me.mode === 'lift' && me.then === i)); b.classList.toggle('here', PLACES[i].planet === me.planet); }); drawMarks();
  }
}
let last = 0, slow = 0, quick = 0;
function loop(t) {
  requestAnimationFrame(loop); const raw = (t - last) / 1000; last = t; if (raw <= 0) return; let dt = Math.min(0.1, raw); while (dt > 1e-4) { const s = Math.min(dt, 0.034); step(s); dt -= s; } composer.render();
  // turn the detail down on slower computers, and back up if there is room
  if (raw < 0.25 && document.hasFocus()) { if (raw > (small ? 0.037 : 0.027)) { slow += raw; quick = 0; } else { slow = Math.max(0, slow - raw * 2); quick += raw; } if (slow > 2.5 && quality > 0.5) { quality = Math.max(0.5, quality - 0.15); slow = 0; if (quality < 0.7) bloom.enabled = false; store.set('quality', quality); resize(); } }
}

function showMenu(on) {
  if (on && !playing) return; playing = !on; keys.clear(); mouse.down = grab = eye.drag = false; eye.yaw = eye.pitch = eye.up = 0; freeTouch(); openWorlds(false); $('menu').classList.toggle('away', !on); $('menu').inert = !on; $('hud').hidden = on; $('again').hidden = !got.size && !pals.size;
  if (on) { me.speed = 0; $('go').textContent = 'Keep flying'; }
}
// phones: use the whole screen where the browser allows it, and don't let it go to sleep mid-flight
function goFull() {
  if (/Android/.test(navigator.userAgent)) document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.catch(() => {});
  navigator.wakeLock?.request('screen').catch(() => {});
}
document.addEventListener('visibilitychange', () => { if (document.hidden) freeTouch(); else if (playing && (small || gp.on)) navigator.wakeLock?.request('screen').catch(() => {}); });
let joined = '', welcomed = false;
$('start').onsubmit = (e) => {
  e.preventDefault(); if (!ready) return; keep(); sound.start(); if (small) goFull(); document.activeElement?.blur?.();
  const sig = code + JSON.stringify(you);
  if (joined !== sig) {
    const newCrew = joined.slice(0, 4) !== code; if (newCrew) { got.clear(); pals.clear(); epoch = 0; const solo = store.get('solo-' + code, null); if (solo) { solo.c?.forEach((i) => i < CRYSTALS && got.add(i)); solo.f?.forEach((i) => pals.add(i)); } }
    joined = sig; net.closed = true; const old = net.ws; net.ws = null; net.online = false; old?.close(); for (const o of others.values()) o.remove(); others.clear();
    net.join(() => ({ crew: code, ...you, epoch, crystals: [...got], friends: [...pals] }));
  }
  setLevel(); showMenu(false); view.mode = me.mode === 'foot'; drawScore(); drawCrew(); drawMarks();
  if (!welcomed) { welcomed = true; showKeys('ship'); setTimeout(() => net.fails < 2 && toast('rocket', 'Hello, explorer!', touch ? 'Tap the yellow planet button to pick a world to fly to.' : gp.on ? `Press ◀ or ▶ to pick a world, then ${key(0)} to fly there.` : 'Pick a world at the bottom of the screen to fly there.', 7), 900);
    if (gp.on) setTimeout(() => sound.quiet && toast('sound', 'Tap the screen once', 'Then the game can play sounds.', 7), 10500); }
};
$('again').onclick = () => $('reset').showModal();
$('resetYes').onclick = () => { $('reset').close(); if (net.online) net.send({ t: 'new' }); else { got.clear(); pals.clear(); setLevel(); saved(); } $('again').hidden = true; };

// ---------------------------------------------------------------- load
(async () => {
  drawMenu(); if (solo) $('code').parentElement.hidden = true; const breathe = () => new Promise((r) => setTimeout(r, 0)); resize();
  for (let i = 0; i < PLANETS.length; i++) { $('go').textContent = `Building ${PLANETS[i].name}…`; await breathe(); const P = new Planet(i); planets.push(P); scene.add(P.group); }
  $('go').textContent = 'Waking the animals…'; await breathe(); belt = new Belt(PROPS.rock.geo ||= PROPS.rock.make()); scene.add(belt.mesh); buildCrystals(); drawCrystals(); buildCreatures(); newMe();
  herd.forEach((c) => { c.g.visible = false; }); me.man.root.visible = false; makePictures(); buildDock(); scene.background = bakeSky(renderer, small ? 640 : 1024); resize();
  step(0.016); composer.render(); ready = true; drawMenu(); $('go').disabled = false; $('go').textContent = 'Blast off!'; document.body.classList.remove('loading');
  if (!still) { last = performance.now(); requestAnimationFrame(loop); }
})().catch((e) => { console.error(e); $('go').textContent = 'Something went wrong. Reload the page to try again'; });

window.comet = { step, eye, pad, gp, render: () => composer.render(), goTo, act, land, get me() { return me; }, get planets() { return planets; }, got, pals, others, net, herd, crystals, cam, renderer, keys, mouse, PLACES, get action() { return action; }, get level() { return level; } };
