// characters.js — the figures you can choose between. Same bones and same limb lengths,
// so every character shows exactly the same movement.
import * as THREE from 'three';
import { N_BONES, REST, SEG, BONE, HANDS, boneFrames, handleIn, rebuild, get, V } from './human.js';
import { buildRobot } from './robot.js';
import { makeProp } from './props.js';

export const CHARS = [['figure', 'Robot'], ['slim', 'Slim robot'], ['stick', 'Stick figure']];
export const TINTS = [['grey', 'Silver', 0xa3abb1], ['white', 'White', 0xeef0ed], ['black', 'Black', 0x3a4046], ['clay', 'Clay', 0xc27b58], ['blue', 'Blue', 0x5b83b8]];
const stored = (k, list) => { const c = localStorage.getItem(k); return list.some((x) => x[0] === c) ? c : list[0][0]; };
export const getChar = () => stored('reform-char', CHARS), getTint = () => stored('reform-tint', TINTS);
const tell = () => window.dispatchEvent(new CustomEvent('reform-char', { detail: getChar() }));
export const setChar = (c) => { localStorage.setItem('reform-char', c); tell(); }, setTint = (c) => { localStorage.setItem('reform-tint', c); tell(); };
export const PICK = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]; // joints you can tap / colour
export const COLORS = { ref: 0xe6f23a, off: 0xff4b1f };
const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]), UP = new THREE.Vector3(0, 1, 0);

const built = new Map(), robot = (slim) => { if (!built.has(slim)) built.set(slim, buildRobot(slim)); return built.get(slim); };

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
  constructor(ghost) { this.group = new THREE.Group(); this.ghost = ghost; this.err = new Float32Array(12); this.shown = new Float32Array(12); this.selected = -1; this.P = null; this.setHold(null); }
  setPose(P, x = 0) { this.group.visible = !!P; if (!P) { this.P = null; return; } this.P = rebuild(P); this.group.position.x = x; const F = boneFrames(this.P, this.hands); this.pose(this.P, F); this.carry(F); }
  // what the hands are doing: { hands: ['relax' | 'grip' | 'ball', ...], prop: 'club' | 'racket' | 'tennis' | null, arm: 0 left / 1 right }
  setHold(h) {
    this.hold = h || {}; this.hands = (this.hold.hands || ['relax', 'relax']).map((k) => HANDS[k]);
    if (this.prop) this.group.remove(this.prop); this.prop = this.hold.prop ? makeProp(this.hold.prop, this.ghost ? ghostMats() : null) : null; if (this.prop) this.group.add(this.prop);
  }
  // the handle always runs through the closed fingers
  carry(F) {
    if (!this.prop) return; const s = this.hold.arm ?? 1, a = handleIn(F[BONE.arm[s] + 4], s); let at = a.at, dir = a.dir;
    if (this.hold.prop === 'club') { const b = handleIn(F[BONE.arm[1 - s] + 4], 1 - s); at = V.mid(a.at, b.at); dir = V.norm(V.add(V.add(a.dir, b.dir), V.mul(V.norm(V.sub(a.at, b.at)), 2))); }
    const y = v3(dir).normalize(), z = v3(a.face); z.addScaledVector(y, -z.dot(y)).normalize(); this.prop.position.set(...at); this.prop.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z));
  }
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
    const c = new THREE.Color(tint), dark = c.r + c.g + c.b < 0.3; // light joints on a black body, dark joints on the rest
    this.uni.uTint = { value: c }; this.uni.uJoint = { value: new THREE.Color(dark ? 0x98a1a8 : 0x23292d) }; this.uni.uCap = { value: dark ? new THREE.Color(0x23292d) : c.clone().lerp(new THREE.Color(0xffffff), 0.25) };
    const mats = ghost ? ghostMats() : [[this.skinMat(), 0]];
    for (const [m, order] of mats) {
      const s = new THREE.SkinnedMesh(geo, m); s.bindMode = THREE.DetachedBindMode; s.bind(this.skeleton, new THREE.Matrix4());
      s.frustumCulled = false; s.renderOrder = order; s.castShadow = s.receiveShadow = !ghost; this.group.add(s);
    }
  }
  // one plain colour, joints a shade darker; joints glow orange where the pose is off
  skinMat() {
    const m = solid({ color: 0xffffff, roughness: 0.42 });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uni);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float part; varying float vPart; varying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position; vPart = part;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vRest; varying float vPart; uniform vec3 uTint, uOff, uJoint, uCap; uniform float uErr[12]; uniform vec3 uRJ[12]; uniform int uSel; uniform float uPulse;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        float heat = 0.0, sel = 0.0; bool joint = vPart > 0.5 && vPart < 1.5, visor = vPart > 1.5 && vPart < 2.5; diffuseColor.rgb = visor ? vec3(0.012, 0.016, 0.02) : joint ? uJoint : vPart > 2.5 ? uCap : uTint;
          for (int i = 0; i < 12; i++) {
            float d = distance(vRest, uRJ[i]), rad = i < 2 ? 0.115 : (i < 4 ? 0.105 : (i < 6 ? 0.08 : (i < 10 ? 0.13 : 0.1)));
            heat = max(heat, uErr[i] * (vPart > 0.5 ? step(d, rad * 0.72) : 0.75 * smoothstep(rad * 1.15, rad * 0.5, d)));
            if (i == uSel) sel = smoothstep(0.004, 0.0, abs(d - rad * (0.62 + 0.25 * uPulse)) - 0.003);
          }
          diffuseColor.rgb = mix(mix(diffuseColor.rgb, uOff, heat), vec3(0.9, 0.95, 0.23), sel);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (vPart > 1.5 && vPart < 2.5) roughnessFactor = 0.16; else if (vPart > 0.5) roughnessFactor = 0.5;')
        .replace('#include <opaque_fragment>', 'outgoingLight += uOff * heat * 0.12;\n#include <opaque_fragment>');
    };
    m.customProgramCacheKey = () => 'reform-figure'; return m;
  }
  pose(P, F) {
    const M = new THREE.Matrix4(), e = M.elements;
    F.forEach(({ R, o, r }, i) => { // translate(o) * rotate(R) * translate(-r)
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
    this.mitts = [0, 1].map((s) => ({ ...add(ball(1), tint), s }));
    this.feet = [0, 1].map((s) => ({ ...add(ball(1), tint), s })); this.feet.forEach((h) => h.g.scale.set(0.034, 0.028, 0.11));
  }
  pose(P, F) {
    const p = (k) => v3(get(P, k)), hip = p(23).add(p(24)).multiplyScalar(0.5), sh = p(11).add(p(12)).multiplyScalar(0.5), at = (k) => (k === 's' ? hip : k === 'n' ? sh : p(k));
    const lay = (o, A, B) => { o.g.position.copy(A); o.g.quaternion.setFromUnitVectors(UP, B.clone().sub(A).normalize()); };
    for (const s of this.segs) lay(s, at(s.a), at(s.b));
    for (const b of this.balls) b.g.position.copy(p(b.k));
    const quat = (i) => { const R = F[i].R; return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(v3(R[0]), v3(R[1]), v3(R[2]))); };
    const ear = p(7).add(p(8)).multiplyScalar(0.5), hq = quat(4); lay(this.neck, sh, ear);
    this.head.g.quaternion.copy(hq); this.head.g.position.copy(ear).add(new THREE.Vector3(0, 0.02, 0).applyQuaternion(hq));
    this.nose.g.quaternion.copy(hq); this.nose.g.position.copy(ear).add(new THREE.Vector3(0, 0.004, 0.098).applyQuaternion(hq));
    for (const h of this.mitts) { if (this.hands[h.s] === HANDS.grip) { h.g.position.set(...handleIn(F[BONE.arm[h.s] + 4], h.s).at); h.g.scale.setScalar(0.034); continue; } h.g.scale.set(0.017, 0.06, 0.032); const w = p(15 + h.s), y = p(19 + h.s).add(p(17 + h.s)).multiplyScalar(0.5).sub(w).normalize(), z = p(19 + h.s).sub(p(17 + h.s)), x = y.clone().cross(z).normalize(); h.g.position.copy(w).addScaledVector(y, 0.065); h.g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y))); }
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
  return char === 'stick' ? new Stick(ghost, c) : new Mannequin(robot(char === 'slim'), ghost, c);
}
