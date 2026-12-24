// characters.js — the figures you can choose between. Same bones and same limb lengths,
// so every character shows exactly the same movement.
import * as THREE from 'three';
import { N_BONES, REST, SEG, V, boneFrames, rebuild, get } from './human.js';

export const CHARS = [['short', 'Short hair'], ['tail', 'Ponytail'], ['stick', 'Stick figure'], ['wood', 'Wooden doll']];
export const getChar = () => { const c = localStorage.getItem('reform-char'); return CHARS.some((x) => x[0] === c) ? c : 'short'; };
export const setChar = (c) => { localStorage.setItem('reform-char', c); window.dispatchEvent(new CustomEvent('reform-char', { detail: c })); };
export const PICK = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]; // joints you can tap / colour
export const COLORS = { ref: 0xe6f23a, off: 0xff4b1f };
const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]), UP = new THREE.Vector3(0, 1, 0);

// ---------- meshes built by tools/build-body.mjs ----------
const files = new Map();
function load(name) {
  if (!files.has(name)) files.set(name, fetch(new URL(`./assets/${name}.bin`, import.meta.url)).then((r) => { if (!r.ok) throw new Error('Could not load the character'); return r.arrayBuffer(); }).then((buf) => {
    const [nv, ni] = new Uint32Array(buf, 0, 2); let o = 8;
    const src = new Int16Array(buf, o, nv * 4); o += nv * 8;
    const nrm = new Int8Array(buf, o, nv * 4); o += nv * 4;
    const pos = new Float32Array(nv * 3), n3 = new Float32Array(nv * 3), part = new Float32Array(nv);
    for (let i = 0; i < nv; i++) { part[i] = nrm[i * 4 + 3]; for (let k = 0; k < 3; k++) { pos[i * 3 + k] = src[i * 4 + k] / 16000; n3[i * 3 + k] = nrm[i * 4 + k] / 127; } }
    const g = new THREE.BufferGeometry(), A = THREE.BufferAttribute;
    g.setAttribute('position', new A(pos, 3)); g.setAttribute('normal', new A(n3, 3)); g.setAttribute('part', new A(part, 1));
    g.setAttribute('skinIndex', new A(new Uint8Array(buf, o, nv * 4), 4)); o += nv * 4;
    g.setAttribute('skinWeight', new A(new Uint8Array(buf, o, nv * 4), 4, true)); o += nv * 4;
    g.setIndex(new A(new Uint16Array(buf.slice(o, o + ni * 2)), 1));
    return g;
  }).catch((e) => { files.delete(name); throw e; }));
  return files.get(name);
}

// See-through "correct form": drawn beside your body, never smeared over it.
// layer 0 = depth only, 1 = everywhere you are not, 2 = a faint edge where it crosses you
function ghostMats() {
  const depth = new THREE.MeshBasicMaterial({ colorWrite: false });
  const tint = (opacity, func, edge) => {
    const m = new THREE.MeshStandardMaterial({ color: COLORS.ref, roughness: 0.9, transparent: true, opacity, depthWrite: false, stencilWrite: true, stencilRef: 1, stencilFunc: func });
    m.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float part; varying float vPart;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = part;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vPart;').replace('#include <opaque_fragment>', `if (vPart > 1.5) discard;
        float fr = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), ${edge ? '3.0' : '1.5'});
        outgoingLight = diffuseColor.rgb * (0.6 + 0.5 * fr); diffuseColor.a = opacity * (${edge ? 'fr' : '0.3 + 0.7 * fr'});
        #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => `reform-ghost-${edge}`; return m;
  };
  return [[depth, 1], [tint(0.85, THREE.NotEqualStencilFunc, false), 2], [tint(0.5, THREE.EqualStencilFunc, true), 2]];
}
const solid = (o) => new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0, stencilWrite: true, stencilRef: 1, stencilZPass: THREE.ReplaceStencilOp, ...o });

class Figure {
  constructor(ghost) { this.group = new THREE.Group(); this.ghost = ghost; this.err = new Float32Array(12); this.shown = new Float32Array(12); this.selected = -1; this.P = null; }
  setPose(P, x = 0) { this.group.visible = !!P; if (!P) { this.P = null; return; } this.P = rebuild(P); this.group.position.x = x; this.pose(this.P); }
  setErrors(map) { PICK.forEach((k, i) => { this.err[i] = map?.get(k) || 0; }); }
  tick(dt, pulse = 0) { const a = 1 - Math.exp(-dt * 12); for (let i = 0; i < 12; i++) this.shown[i] += (this.err[i] - this.shown[i]) * a; this.paint(this.selected < 0 ? -1 : PICK.indexOf(this.selected), pulse); }
}

// ---------- person ----------
const RJ = PICK.map((k) => v3(get(REST.P, k)));
const LOOK = { short: { skin: 0xe8ad86, hair: 0x3a2418, shirt: 0xf4f5f0, shorts: 0x27406e }, tail: { skin: 0xd99a72, hair: 0x5b2c17, shirt: 0x7fd0e8, shorts: 0x2b2f45 } };
const S42 = Math.sin((42 * Math.PI) / 180).toFixed(4), C42 = (-Math.cos((42 * Math.PI) / 180)).toFixed(4);
class Person extends Figure {
  constructor(geos, ghost, look) {
    super(ghost);
    this.bones = Array.from({ length: N_BONES }, () => { const b = new THREE.Bone(); b.matrixAutoUpdate = false; return b; });
    this.skeleton = new THREE.Skeleton(this.bones, this.bones.map(() => new THREE.Matrix4()));
    this.uni = { uErr: { value: new Array(12).fill(0) }, uRJ: { value: RJ }, uSel: { value: -1 }, uPulse: { value: 0 }, uOff: { value: new THREE.Color(COLORS.off) } };
    for (const k of ['skin', 'hair', 'shirt', 'shorts']) this.uni[`u${k[0].toUpperCase()}${k.slice(1)}`] = { value: new THREE.Color(look[k]) };
    const mats = ghost ? ghostMats() : [[this.skinMat(), 0]];
    for (const g of geos) for (const [m, order] of mats) {
      const s = new THREE.SkinnedMesh(g, m); s.bindMode = THREE.DetachedBindMode; s.bind(this.skeleton, new THREE.Matrix4());
      s.frustumCulled = false; s.renderOrder = order; s.castShadow = s.receiveShadow = !ghost; this.group.add(s);
    }
  }
  // clothes and joint heat are painted from the rest pose, so edges stay crisp and move with the body
  skinMat() {
    const m = solid({ color: 0xffffff });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uni);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float part; varying float vPart; varying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position; vPart = part;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vRest; varying float vPart; uniform vec3 uSkin, uHair, uShirt, uShorts, uOff; uniform float uErr[12]; uniform vec3 uRJ[12]; uniform int uSel; uniform float uPulse;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 r = vec3(abs(vRest.x), vRest.yz); float heat = 0.0, sel = 0.0;
        if (vPart < 0.5) {
          vec2 armD = vec2(${S42}, ${C42}), f = r.xy - uRJ[0].xy; float al = dot(f, armD), off = abs(f.x * armD.y - f.y * armD.x), onArm = step(0.06, al) * step(off, 0.085);
          float collar = smoothstep(0.0, 0.002, uRJ[0].y + 0.08 - 0.3 * r.z - r.y), waistY = uRJ[6].y + 0.075;
          float hem = smoothstep(-0.0015, 0.0015, r.y - uRJ[6].y + 0.235), shirt = smoothstep(-0.0015, 0.0015, r.y - waistY);
          vec3 cloth = mix(uShorts, uShirt, max(shirt, onArm));
          float worn = mix(collar * hem, 1.0 - smoothstep(0.149, 0.151, al), onArm);
          diffuseColor.rgb = mix(uSkin, cloth, worn);
          float sock = 1.0 - smoothstep(0.138, 0.14, r.y), shoe = 1.0 - smoothstep(0.094, 0.096, r.y), sole = 1.0 - smoothstep(0.02, 0.022, r.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93), sock); diffuseColor.rgb = mix(diffuseColor.rgb, uShorts * 1.25, shoe); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95), sole);
          for (int i = 0; i < 12; i++) {
            float d = distance(vRest, uRJ[i]), rad = i < 2 ? 0.115 : (i < 4 ? 0.105 : (i < 6 ? 0.08 : (i < 10 ? 0.13 : 0.1)));
            heat = max(heat, uErr[i] * smoothstep(rad, rad * 0.35, d));
            if (i == uSel) sel = smoothstep(0.004, 0.0, abs(d - rad * (0.62 + 0.25 * uPulse)) - 0.003);
          }
          diffuseColor.rgb = mix(mix(diffuseColor.rgb, uOff, heat), vec3(0.05, 0.16, 0.12), sel);
        } else diffuseColor.rgb = vPart < 1.5 ? uHair : (vPart < 2.5 ? vec3(0.03, 0.02, 0.02) : vec3(1.0));`)
        .replace('#include <opaque_fragment>', 'outgoingLight += uOff * heat * 0.12;\n#include <opaque_fragment>');
    };
    m.customProgramCacheKey = () => 'reform-person'; return m;
  }
  pose(P) {
    const M = new THREE.Matrix4(), e = M.elements;
    boneFrames(P).forEach(({ R, o, r }, i) => { // translate(o) * rotate(R) * translate(-r)
      M.set(R[0][0], R[1][0], R[2][0], 0, R[0][1], R[1][1], R[2][1], 0, R[0][2], R[1][2], R[2][2], 0, 0, 0, 0, 1);
      for (let k = 0; k < 3; k++) e[12 + k] = o[k] - (e[k] * r[0] + e[4 + k] * r[1] + e[8 + k] * r[2]);
      this.bones[i].matrixWorld.copy(M);
    });
  }
  paint(sel, pulse) { for (let i = 0; i < 12; i++) this.uni.uErr.value[i] = this.shown[i]; this.uni.uSel.value = sel; this.uni.uPulse.value = pulse; }
}

// ---------- stick figure and wooden doll ----------
const withPart = (g) => g.setAttribute('part', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count), 1));
const limb = (L, prof) => withPart(new THREE.LatheGeometry(prof.map(([t, r]) => new THREE.Vector2(r, t * L)), 22)); // stands on its start joint
const ball = (r) => withPart(new THREE.SphereGeometry(r, 26, 18));
const rod = (L, r) => { const g = new THREE.CapsuleGeometry(r, L, 8, 18); g.translate(0, L / 2, 0); return withPart(g); };
class Simple extends Figure {
  constructor(ghost, wood) {
    super(ghost); this.wood = wood; this.segs = []; this.balls = [];
    const main = wood ? 0xdca467 : 0xf7f8f4, dark = wood ? 0xa86f3b : 0xf7f8f4, mats = ghost ? ghostMats() : null;
    const add = (geo, color) => {
      const g = new THREE.Group(), base = new THREE.Color(color); let mat = null;
      if (ghost) for (const [m, o] of mats) { const x = new THREE.Mesh(geo, m); x.renderOrder = o; g.add(x); }
      else { mat = solid({ color, roughness: wood ? 0.55 : 0.7 }); const x = new THREE.Mesh(geo, mat); x.castShadow = x.receiveShadow = true; g.add(x); }
      this.group.add(g); return { g, mat, base };
    };
    const seg = (a, b, L, prof, r) => this.segs.push({ ...add(wood ? limb(L, prof) : rod(L, r ?? 0.02), main), a, b });
    const taper = (r0, r1, r2) => [[0.03, 0.001], [0.05, r0 * 0.7], [0.14, r0], [0.4, r1], [0.86, r2], [0.95, r2 * 0.75], [0.97, 0.001]];
    for (let s = 0; s < 2; s++) {
      seg(11 + s, 13 + s, SEG.uarm, taper(0.044, 0.042, 0.032)); seg(13 + s, 15 + s, SEG.farm, taper(0.036, 0.035, 0.024));
      seg(23 + s, 25 + s, SEG.thigh, taper(0.07, 0.066, 0.045)); seg(25 + s, 27 + s, SEG.shank, taper(0.046, 0.05, 0.03));
    }
    if (!wood) { this.line = [['s', 'n', SEG.torso + 0.02], [11, 12, SEG.shHalf * 2], [23, 24, SEG.hipHalf * 2]].map(([a, b, L]) => ({ ...add(rod(L, 0.02), main), a, b })); }
    else { this.chest = add(ball(1), main); this.waist = add(ball(1), dark); this.pelvis = add(ball(1), main); }
    this.neck = add(rod(0.12, wood ? 0.032 : 0.02), dark);
    this.head = add(ball(1), main); this.head.g.scale.setScalar(1);
    this.head.g.children.forEach((c) => c.scale.set(...(wood ? [0.092, 0.122, 0.1] : [0.115, 0.118, 0.112])));
    if (!ghost) { // a small face so you can tell which way it looks
      const ink = new THREE.MeshStandardMaterial({ color: wood ? 0x4a2a12 : 0x123328, roughness: 0.5 }), z = wood ? 0.092 : 0.104, eye = ball(1);
      for (const s of [-1, 1]) { const e = new THREE.Mesh(eye, ink); e.scale.set(0.011, 0.016, 0.007); e.position.set(s * 0.036, 0.018, z); this.head.g.add(e); }
      const smile = new THREE.Mesh(withPart(new THREE.TorusGeometry(0.03, 0.0038, 8, 20, Math.PI * 0.62)), ink); smile.rotation.set(0.12, 0, Math.PI * 1.19); smile.position.set(0, -0.014, z + 0.004); this.head.g.add(smile);
    }
    for (const k of PICK) { const r = wood ? { 11: 0.047, 13: 0.035, 15: 0.026, 23: 0.06, 25: 0.045, 27: 0.032 }[k - ((k + 1) % 2)] : 0.031; this.balls.push({ ...add(ball(r), dark), k }); }
    this.hands = [0, 1].map((s) => ({ ...add(ball(1), main), s })); this.hands.forEach((h) => h.g.scale.set(...(wood ? [0.022, 0.07, 0.036] : [0.028, 0.045, 0.03])));
    this.feet = [0, 1].map((s) => ({ ...add(ball(1), wood ? dark : main), s })); this.feet.forEach((h) => h.g.scale.set(0.038, 0.032, 0.115));
  }
  pose(P) {
    const p = (k) => v3(get(P, k)), hip = p(23).add(p(24)).multiplyScalar(0.5), sh = p(11).add(p(12)).multiplyScalar(0.5), at = (k) => (k === 's' ? hip : k === 'n' ? sh : p(k));
    const lay = (o, A, B) => { o.g.position.copy(A); o.g.quaternion.setFromUnitVectors(UP, B.clone().sub(A).normalize()); };
    for (const s of [...this.segs, ...(this.line || [])]) lay(s, at(s.a), at(s.b));
    for (const b of this.balls) b.g.position.copy(p(b.k));
    const F = boneFrames(P), quat = (i) => { const R = F[i].R; return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(v3(R[0]), v3(R[1]), v3(R[2]))); };
    const up = sh.clone().sub(hip).normalize(), ear = p(7).add(p(8)).multiplyScalar(0.5);
    if (this.wood) {
      const put = (o, i, c, s) => { o.g.position.copy(c); o.g.quaternion.copy(quat(i)); o.g.scale.set(...s); };
      put(this.chest, 2, sh.clone().addScaledVector(up, -0.13), [0.155, 0.17, 0.1]); put(this.waist, 1, hip.clone().addScaledVector(up, 0.19), [0.085, 0.09, 0.07]); put(this.pelvis, 0, hip.clone().addScaledVector(up, 0.03), [0.135, 0.1, 0.095]);
    }
    lay(this.neck, sh.clone().addScaledVector(up, 0.01), ear); const hq = quat(4); this.head.g.quaternion.copy(hq); this.head.g.position.copy(ear).add(new THREE.Vector3(0, 0.018, 0).applyQuaternion(hq));
    for (const h of this.hands) { const w = p(15 + h.s), d = p(19 + h.s).add(p(17 + h.s)).multiplyScalar(0.5).sub(w).normalize(); h.g.position.copy(w).addScaledVector(d, 0.06); h.g.quaternion.setFromUnitVectors(UP, d); }
    for (const f of this.feet) { const a = p(29 + f.s), b = p(31 + f.s); f.g.position.copy(a.lerp(b, 0.45)); f.g.position.y += 0.012; f.g.quaternion.copy(quat(18 + 4 * f.s)); }
  }
  paint(sel, pulse) {
    if (this.ghost) return; const off = new THREE.Color(COLORS.off);
    this.balls.forEach((b, i) => { b.mat.color.copy(b.base).lerp(off, this.shown[i]); b.g.scale.setScalar(1 + 0.35 * this.shown[i] + (i === sel ? 0.35 + 0.3 * pulse : 0)); });
    this.segs.forEach((s) => { s.mat.color.copy(s.base).lerp(off, 0.55 * Math.max(this.shown[PICK.indexOf(s.a)], this.shown[PICK.indexOf(s.b)])); });
  }
}

export async function makeFigure(char, ghost) {
  if (char === 'stick' || char === 'wood') return new Simple(ghost, char === 'wood');
  return new Person(await Promise.all([load('body'), load(`hair-${char}`)]), ghost, LOOK[char]);
}
export { V };
