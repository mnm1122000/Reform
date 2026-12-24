// characters.js — the figures you can choose between. Same bones and same limb lengths,
// so every character shows exactly the same movement.
import * as THREE from 'three';
import { N_BONES, REST, SEG, boneFrames, rebuild, get } from './human.js';

export const CHARS = [['figure', 'Figure'], ['slim', 'Slim figure'], ['stick', 'Stick figure']];
export const TINTS = [['grey', 'Grey', 0xa6abb1], ['white', 'White', 0xe9ebe8], ['black', 'Black', 0x44494e], ['clay', 'Clay', 0xc27b58], ['blue', 'Blue', 0x5b83b8]];
const stored = (k, list) => { const c = localStorage.getItem(k); return list.some((x) => x[0] === c) ? c : list[0][0]; };
export const getChar = () => stored('reform-char', CHARS), getTint = () => stored('reform-tint', TINTS);
const tell = () => window.dispatchEvent(new CustomEvent('reform-char', { detail: getChar() }));
export const setChar = (c) => { localStorage.setItem('reform-char', c); tell(); }, setTint = (c) => { localStorage.setItem('reform-tint', c); tell(); };
export const PICK = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]; // joints you can tap / colour
export const COLORS = { ref: 0xe6f23a, off: 0xff4b1f };
const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]), UP = new THREE.Vector3(0, 1, 0);

// ---------- meshes built by tools/build-body.mjs ----------
const files = new Map();
function load(name) {
  if (!files.has(name)) files.set(name, fetch(new URL(`./assets/${name}.bin`, import.meta.url)).then((r) => { if (!r.ok) throw new Error('Could not load the figure'); return r.arrayBuffer(); }).then((buf) => {
    const [nv, ni] = new Uint32Array(buf, 0, 2); let o = 8;
    const src = new Int16Array(buf, o, nv * 4); o += nv * 8;
    const nrm = new Int8Array(buf, o, nv * 4); o += nv * 4;
    const bone = new Uint8Array(buf, o, nv); o += nv + ((4 - (nv % 4)) % 4);
    const pos = new Float32Array(nv * 3), n3 = new Float32Array(nv * 3), part = new Float32Array(nv), si = new Uint8Array(nv * 4), sw = new Uint8Array(nv * 4);
    for (let i = 0; i < nv; i++) { part[i] = nrm[i * 4 + 3]; si[i * 4] = bone[i]; sw[i * 4] = 255; for (let k = 0; k < 3; k++) { pos[i * 3 + k] = src[i * 4 + k] / 16000; n3[i * 3 + k] = nrm[i * 4 + k] / 127; } }
    const g = new THREE.BufferGeometry(), A = THREE.BufferAttribute;
    g.setAttribute('position', new A(pos, 3)); g.setAttribute('normal', new A(n3, 3)); g.setAttribute('part', new A(part, 1));
    g.setAttribute('skinIndex', new A(si, 4)); g.setAttribute('skinWeight', new A(sw, 4, true)); g.setIndex(new A(new Uint16Array(buf, o, ni), 1));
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
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vPart;').replace('#include <opaque_fragment>', `        float fr = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), ${edge ? '3.0' : '1.5'});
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

// ---------- jointed figure ----------
const RJ = PICK.map((k) => v3(get(REST.P, k)));
class Mannequin extends Figure {
  constructor(geo, ghost, tint) {
    super(ghost);
    this.bones = Array.from({ length: N_BONES }, () => { const b = new THREE.Bone(); b.matrixAutoUpdate = false; return b; });
    this.skeleton = new THREE.Skeleton(this.bones, this.bones.map(() => new THREE.Matrix4()));
    this.uni = { uErr: { value: new Array(12).fill(0) }, uRJ: { value: RJ }, uSel: { value: -1 }, uPulse: { value: 0 }, uOff: { value: new THREE.Color(COLORS.off) } };
    this.uni.uTint = { value: new THREE.Color(tint) };
    const mats = ghost ? ghostMats() : [[this.skinMat(), 0]];
    for (const [m, order] of mats) {
      const s = new THREE.SkinnedMesh(geo, m); s.bindMode = THREE.DetachedBindMode; s.bind(this.skeleton, new THREE.Matrix4());
      s.frustumCulled = false; s.renderOrder = order; s.castShadow = s.receiveShadow = !ghost; this.group.add(s);
    }
  }
  // one plain colour, joints a shade darker; joints glow orange where the pose is off
  skinMat() {
    const m = solid({ color: 0xffffff, roughness: 0.5 });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uni);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float part; varying float vPart; varying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position; vPart = part;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vRest; varying float vPart; uniform vec3 uTint, uOff; uniform float uErr[12]; uniform vec3 uRJ[12]; uniform int uSel; uniform float uPulse;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        float heat = 0.0, sel = 0.0; diffuseColor.rgb = uTint * (vPart > 0.5 ? 0.7 : 1.0);
          for (int i = 0; i < 12; i++) {
            float d = distance(vRest, uRJ[i]), rad = i < 2 ? 0.115 : (i < 4 ? 0.105 : (i < 6 ? 0.08 : (i < 10 ? 0.13 : 0.1)));
            heat = max(heat, uErr[i] * smoothstep(rad, rad * 0.35, d));
            if (i == uSel) sel = smoothstep(0.004, 0.0, abs(d - rad * (0.62 + 0.25 * uPulse)) - 0.003);
          }
          diffuseColor.rgb = mix(mix(diffuseColor.rgb, uOff, heat), vec3(0.9, 0.95, 0.23), sel);`)
        .replace('#include <opaque_fragment>', 'outgoingLight += uOff * heat * 0.12;\n#include <opaque_fragment>');
    };
    m.customProgramCacheKey = () => 'reform-figure'; return m;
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

// ---------- stick figure ----------
const ball = (r) => new THREE.SphereGeometry(r, 26, 18);
const rod = (L, r) => { const g = new THREE.CapsuleGeometry(r, L, 8, 18); g.translate(0, L / 2, 0); return g; };
class Stick extends Figure {
  constructor(ghost, tint) {
    super(ghost); this.segs = [];
    const mats = ghost ? ghostMats() : null, R = 0.019, dark = new THREE.Color(tint).multiplyScalar(0.62);
    const add = (geo, color) => {
      const g = new THREE.Group(), base = new THREE.Color(color); let mat = null;
      if (ghost) for (const [m, o] of mats) { const x = new THREE.Mesh(geo, m); x.renderOrder = o; g.add(x); }
      else { mat = solid({ color, roughness: 0.55 }); const x = new THREE.Mesh(geo, mat); x.castShadow = x.receiveShadow = true; g.add(x); }
      this.group.add(g); return { g, mat, base };
    };
    const seg = (a, b, L) => this.segs.push({ ...add(rod(L, R), tint), a, b });
    for (let s = 0; s < 2; s++) { seg(11 + s, 13 + s, SEG.uarm); seg(13 + s, 15 + s, SEG.farm); seg(23 + s, 25 + s, SEG.thigh); seg(25 + s, 27 + s, SEG.shank); }
    seg('s', 'n', SEG.torso); seg(11, 12, SEG.shHalf * 2); seg(23, 24, SEG.hipHalf * 2);
    this.neck = add(rod(0.11, R), tint); this.head = add(ball(1), tint); this.head.g.children.forEach((c) => c.scale.set(0.086, 0.112, 0.098));
    this.nose = add(ball(1), tint); this.nose.g.scale.set(0.014, 0.02, 0.022); // shows which way it looks
    this.balls = PICK.map((k) => ({ ...add(ball(0.03), dark), k }));
    this.hands = [0, 1].map((s) => ({ ...add(ball(1), tint), s })); this.hands.forEach((h) => h.g.scale.set(0.017, 0.06, 0.032));
    this.feet = [0, 1].map((s) => ({ ...add(ball(1), tint), s })); this.feet.forEach((h) => h.g.scale.set(0.034, 0.028, 0.11));
  }
  pose(P) {
    const p = (k) => v3(get(P, k)), hip = p(23).add(p(24)).multiplyScalar(0.5), sh = p(11).add(p(12)).multiplyScalar(0.5), at = (k) => (k === 's' ? hip : k === 'n' ? sh : p(k));
    const lay = (o, A, B) => { o.g.position.copy(A); o.g.quaternion.setFromUnitVectors(UP, B.clone().sub(A).normalize()); };
    for (const s of this.segs) lay(s, at(s.a), at(s.b));
    for (const b of this.balls) b.g.position.copy(p(b.k));
    const F = boneFrames(P), quat = (i) => { const R = F[i].R; return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(v3(R[0]), v3(R[1]), v3(R[2]))); };
    const ear = p(7).add(p(8)).multiplyScalar(0.5), hq = quat(4); lay(this.neck, sh, ear);
    this.head.g.quaternion.copy(hq); this.head.g.position.copy(ear).add(new THREE.Vector3(0, 0.02, 0).applyQuaternion(hq));
    this.nose.g.quaternion.copy(hq); this.nose.g.position.copy(ear).add(new THREE.Vector3(0, 0.004, 0.098).applyQuaternion(hq));
    for (const h of this.hands) { const w = p(15 + h.s), y = p(19 + h.s).add(p(17 + h.s)).multiplyScalar(0.5).sub(w).normalize(), z = p(19 + h.s).sub(p(17 + h.s)), x = y.clone().cross(z).normalize(); h.g.position.copy(w).addScaledVector(y, 0.065); h.g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y))); }
    for (const f of this.feet) { const a = p(29 + f.s), b = p(31 + f.s); f.g.position.copy(a.lerp(b, 0.45)); f.g.position.y += 0.012; f.g.quaternion.copy(quat(18 + 4 * f.s)); }
  }
  paint(sel, pulse) {
    if (this.ghost) return; const off = new THREE.Color(COLORS.off);
    this.balls.forEach((b, i) => { b.mat.color.copy(b.base).lerp(off, this.shown[i]); b.g.scale.setScalar(1 + 0.35 * this.shown[i] + (i === sel ? 0.35 + 0.3 * pulse : 0)); });
    this.segs.forEach((s) => { const a = PICK.indexOf(s.a), b = PICK.indexOf(s.b), wide = s.a === 11 || s.a === 's' || (s.a === 23 && s.b === 24); s.mat.color.copy(s.base).lerp(off, wide ? 0 : 0.55 * Math.max(this.shown[a], this.shown[b])); });
  }
}

export async function makeFigure(char, ghost, tint = getTint()) {
  const c = (TINTS.find((t) => t[0] === tint) || TINTS[0])[2];
  return char === 'stick' ? new Stick(ghost, c) : new Mannequin(await load(char === 'slim' ? 'figure-f' : 'figure-m'), ghost, c);
}
