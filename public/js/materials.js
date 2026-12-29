import * as T from '../vendor/three.js';
import { GLSL_NOISE } from './noise.js';

export const time = { value: 0 }; // seconds, shared by every animated shader

// The sun sits at the origin. three.js directional lights shine the same way everywhere, which would
// light far-away worlds from the wrong side, so aim the light from the sun to each pixel instead.
{
  const key = 'getDirectionalLightInfo( directionalLight, directLight );';
  const src = T.ShaderChunk.lights_fragment_begin;
  if (!src.includes(key)) console.warn('Sunlight patch no longer matches this three.js version');
  T.ShaderChunk.lights_fragment_begin = src.replace(key, key + `
		vec3 toSun = viewMatrix[ 3 ].xyz + vViewPosition; // on the Sun itself, light comes from above instead
		directLight.direction = normalize( toSun ) * ( smoothstep( 240., 300., length( toSun ) ) * 2. - 1. );`);
}

export function patch(mat, { uniforms = {}, vHead = '', vBody = '', fHead = '', fColor = '', fEmit = '', fEnd = '', key }) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, { uTime: time });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;\n' + vHead)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vBody);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime;\n' + fHead)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + fColor)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + fEmit)
      .replace('#include <opaque_fragment>', fEnd + '\n#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

// One material for every solid thing: trees, ships, astronauts, creatures.
// Colors, glow and wind sway are stored per vertex.
const look = {
  key: 'solid',
  vHead: 'attribute float glow; attribute float sway; varying float vGlow;',
  vBody: `vGlow = glow;
  #ifdef USE_INSTANCING
    float ph = dot(instanceMatrix[3].xyz, vec3(.31,.17,.23));
    transformed.x += sin(uTime*1.7+ph) * sway * position.y * position.y;
    transformed.z += cos(uTime*1.3+ph) * sway * position.y * position.y * .6;
  #endif`,
  fHead: 'varying float vGlow;',
  fEmit: 'totalEmissiveRadiance += diffuseColor.rgb * vGlow;',
  fEnd: `float rimS = pow(1. - abs(dot(normalize(normal), normalize(vViewPosition))), 3.);
  outgoingLight += diffuseColor.rgb * rimS * .35 + vec3(.25,.45,.55) * rimS * .08;`,
};
export const solid = patch(new T.MeshLambertMaterial({ vertexColors: true }), look);
export const bendy = patch(new T.MeshLambertMaterial({ vertexColors: true }), look); // the same, for the astronaut: it bends with its bones

// The astronaut's visor: dark blue glass, lighter toward the top, with a curved shine
export const visorMat = patch(new T.MeshPhongMaterial({ color: '#ffffff', specular: '#cfefff', shininess: 110 }), {
  key: 'visor', vHead: 'varying vec3 vP;', vBody: 'vP = position;', fHead: 'varying vec3 vP;',
  fColor: `vec2 q = vP.xy - vec2(0., 1.37); float up = clamp((vP.y - 1.18) / .5, 0., 1.);
  diffuseColor.rgb = mix(vec3(.004,.02,.045), vec3(.012,.15,.26), up * sqrt(up));
  float an = clamp(atan(q.y, -q.x), .5, .98), shine = smoothstep(.036, .026, distance(q, vec2(-cos(an), sin(an)) * .24)); shine = max(shine, smoothstep(.026, .017, distance(q, vec2(-.232, .035))));`,
  fEmit: 'totalEmissiveRadiance += diffuseColor.rgb * .45 + vec3(.55,.85,.95) * shine * .75;',
});

const v4 = 'varying vec3 vW; varying vec3 vN; varying vec3 vL;';
export const WORLD_VERT = `${v4}
void main(){ vL = position; vN = normalize(mat3(modelMatrix)*normal); vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`;

// ---- star crystals and their light beams ----
export const crystalMat = new T.ShaderMaterial({
  uniforms: { uTime: time },
  vertexShader: `varying vec3 vN; varying vec3 vW; varying vec3 vP;
  void main(){ vP=position; mat4 m = modelMatrix*instanceMatrix; vN=normalize(mat3(m)*normal); vec4 w=m*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `uniform float uTime; varying vec3 vN; varying vec3 vW; varying vec3 vP;
  void main(){ vec3 V=normalize(cameraPosition-vW); float f=1.-abs(dot(normalize(vN),V));
    float band = .5+.5*sin(vP.y*4.+vP.x*3.+uTime*2.);
    vec3 c = mix(vec3(1.,.52,.07), vec3(1.,.82,.32), band) * (.75+.25*dot(normalize(vN),V));
    c += vec3(1.,.9,.6)*pow(f,2.)*.9;
    gl_FragColor=vec4(c*1.35,1.); }`,
});
export const beamMat = new T.ShaderMaterial({
  uniforms: { uTime: time }, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending,
  vertexShader: `varying float vY; varying float vD; varying vec3 vN; varying vec3 vV;
  void main(){ vY=uv.y; mat4 m=modelMatrix*instanceMatrix; vD=distance(m[3].xyz,cameraPosition); float k=max(1.,vD*.007); vec4 w=m*vec4(position.x*k,position.y,position.z*k,1.);
    vN=normalize(mat3(m)*vec3(normal.x,0.,normal.z)); vec3 ax=normalize(m[1].xyz); vV=cameraPosition-w.xyz; vV=normalize(vV-ax*dot(vV,ax)+1e-4); gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `uniform float uTime; varying float vY; varying float vD; varying vec3 vN; varying vec3 vV;
  void main(){ float x=clamp(abs(dot(normalize(vN),normalize(vV))),0.,1.); float y=clamp(1.-vY,0.,1.); float a=x*x*x*y*sqrt(y)*(.8+.2*sin(vY*24.-uTime*4.));
    a*=smoothstep(3.,22.,vD)*.42; gl_FragColor=vec4(vec3(1.,.72,.25)*a,a); }`,
});

// ---- engine flame ----
export const flameMat = () => new T.ShaderMaterial({
  uniforms: { uTime: time, uPow: { value: 0 }, uHue: { value: 0 } }, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
  vertexShader: `uniform float uTime,uPow; varying float vY;
  void main(){ vY=uv.y; vec3 p=position; float k=1.-uv.y; p.xy*=1.+.12*sin(uTime*40.+p.z*6.); p.z*=.25+uPow*(1.+.12*sin(uTime*53.)); gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.); }`,
  fragmentShader: `uniform float uPow,uHue,uTime; varying float vY;
  void main(){ float y=clamp(vY,0.,1.); vec3 a=mix(vec3(1.,.5,.12),vec3(1.,.95,.7),y*y); vec3 r=.5+.5*cos(6.283*(vec3(0.,.33,.67)+uTime*.8+y)); vec3 c=mix(a,r*1.3,uHue);
    float o=pow(y,1.4)*(.25+uPow*.9); gl_FragColor=vec4(c*o*1.6,o); }`,
});

// ---- particles: engine trails, sparkles, landing dust, fireworks ----
export class Sparks {
  constructor(max = 5000) {
    this.max = max; this.i = 0;
    const g = this.geo = new T.BufferGeometry();
    for (const [n, k] of [['position', 3], ['vel', 3], ['tint', 3], ['info', 3]])
      g.setAttribute(n, new T.BufferAttribute(new Float32Array(max * k), k).setUsage(T.DynamicDrawUsage));
    g.attributes.info.array.fill(-1000);
    this.mat = new T.ShaderMaterial({
      uniforms: { uTime: time, uScale: { value: 600 } }, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      vertexShader: `attribute vec3 vel,tint,info; uniform float uTime,uScale; varying vec4 vC;
      void main(){ float a=(uTime-info.x)/info.y; vec3 p=position+vel*info.y*(1.-exp(-2.2*a))/2.2;
        vec4 v=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*v; float on=step(0.,a)*step(a,1.);
        vC=vec4(tint,(1.-a)*on); gl_PointSize=on*min(90.,info.z*uScale*(1.-.6*a)/max(.5,-v.z)); if(on<.5) gl_Position=vec4(9.,9.,9.,1.); }`,
      fragmentShader: `varying vec4 vC; void main(){ vec2 q=gl_PointCoord*2.-1.; float d=length(q); if(d>1.) discard;
        float s=pow(max(0.,1.-d),1.8)+.6*pow(max(0.,1.-abs(q.x)*abs(q.y)*24.),3.)*(1.-d); gl_FragColor=vec4(vC.rgb*s*vC.a*1.5,s*vC.a); }`,
    });
    this.points = new T.Points(g, this.mat); this.points.frustumCulled = false;
    this.lo = max; this.hi = 0;
  }
  add(x, y, z, vx, vy, vz, r, g, b, life, size) {
    const i = this.i; this.i = (i + 1) % this.max;
    const a = this.geo.attributes;
    a.position.array.set([x, y, z], i * 3); a.vel.array.set([vx, vy, vz], i * 3);
    a.tint.array.set([r, g, b], i * 3); a.info.array.set([time.value, life, size], i * 3);
    this.lo = Math.min(this.lo, i); this.hi = Math.max(this.hi, i);
  }
  burst(p, n, speed, color, life = 1, size = 1, spread = null) {
    for (let k = 0; k < n; k++) {
      let x = Math.random() * 2 - 1, y = Math.random() * 2 - 1, z = Math.random() * 2 - 1;
      const l = Math.hypot(x, y, z) || 1, s = speed * (0.4 + Math.random() * 0.6) / l;
      x *= s; y *= s; z *= s;
      if (spread) { x += spread.x; y += spread.y; z += spread.z; }
      const c = Array.isArray(color) ? color[(Math.random() * color.length) | 0] : color;
      this.add(p.x, p.y, p.z, x, y, z, c.r, c.g, c.b, life * (0.6 + Math.random() * 0.4), size);
    }
  }
  flush() {
    if (this.hi < this.lo) return;
    for (const k in this.geo.attributes) {
      const a = this.geo.attributes[k]; a.clearUpdateRanges(); a.addUpdateRange(this.lo * 3, (this.hi - this.lo + 1) * 3); a.needsUpdate = true;
    }
    this.lo = this.max; this.hi = -1;
  }
}

// ---- helpers for building things out of painted shapes ----
const C = new T.Color();
export function paint(geo, color, glow = 0, sway = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo; g.deleteAttribute('uv'); g.deleteAttribute('uv1');
  const n = g.attributes.position.count, col = new Float32Array(n * 3); C.set(color);
  for (let i = 0; i < n; i++) col.set([C.r, C.g, C.b], i * 3);
  g.setAttribute('color', new T.BufferAttribute(col, 3));
  g.setAttribute('glow', new T.BufferAttribute(new Float32Array(n).fill(glow), 1));
  g.setAttribute('sway', new T.BufferAttribute(new Float32Array(n).fill(sway), 1));
  return g;
}
export const merge = (list) => T.mergeGeometries(list);
export const ball = (r, x, y, z, color, o = {}) => {
  const g = new T.SphereGeometry(r, o.seg || 18, o.seg ? Math.ceil(o.seg * 0.7) : 12);
  if (o.s) g.scale(...o.s);
  if (o.rot) g.rotateX(o.rot[0]).rotateY(o.rot[1]).rotateZ(o.rot[2]);
  return paint(g.translate(x, y, z), color, o.glow, o.sway);
};
export const rod = (r1, r2, h, x, y, z, color, o = {}) => {
  const g = new T.CylinderGeometry(r1, r2, h, o.seg || 12);
  if (o.rot) g.rotateX(o.rot[0]).rotateY(o.rot[1]).rotateZ(o.rot[2]);
  return paint(g.translate(x, y, z), color, o.glow, o.sway);
};
export { GLSL_NOISE };
