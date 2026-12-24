// props.js — rackets and a golf club. The origin is where the hand holds it, +y runs to the head, z is the face.
import * as THREE from 'three';
const mats = { metal: { color: 0xdfe6e2, roughness: 0.35, metalness: 0.4 }, grip: { color: 0x14201c, roughness: 0.75 }, head: { color: 0x59646a, roughness: 0.35, metalness: 0.5 }, string: { color: 0xf4f7f2, roughness: 0.7 } };
const rod = (r0, r1, a, b) => new THREE.CylinderGeometry(r1, r0, b - a, 16).translate(0, (a + b) / 2, 0);
function hoop(rx, ry, cy, r) { const c = new THREE.CatmullRomCurve3(Array.from({ length: 28 }, (_, i) => { const a = (i / 28) * Math.PI * 2; return new THREE.Vector3(Math.cos(a) * rx * (1 + 0.05 * Math.sin(a)), cy + Math.sin(a) * ry, 0); }), true); return new THREE.TubeGeometry(c, 72, r, 8, true); }
function strings(rx, ry, cy, gap, r) { const out = []; for (let x = -rx + gap; x < rx; x += gap) { const h = ry * Math.sqrt(1 - (x / rx) ** 2); out.push(new THREE.CylinderGeometry(r, r, 2 * h, 4).translate(x, cy, 0)); } for (let y = -ry + gap; y < ry; y += gap) { const h = rx * Math.sqrt(1 - (y / ry) ** 2); out.push(new THREE.CylinderGeometry(r, r, 2 * h, 4).rotateZ(Math.PI / 2).translate(0, cy + y, 0)); } return out; }
const SHAPES = {
  racket: () => [['grip', rod(0.0125, 0.0115, -0.075, 0.085)], ['metal', rod(0.009, 0.0045, 0.085, 0.11)], ['metal', rod(0.0042, 0.0042, 0.1, 0.33)], ['metal', hoop(0.108, 0.135, 0.462, 0.0055)], ...strings(0.106, 0.133, 0.462, 0.024, 0.0009).map((g) => ['string', g])],
  tennis: () => [['grip', rod(0.0135, 0.0125, -0.075, 0.1)], ...[-1, 1].map((s) => ['metal', new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0.004 * s, 0.095, 0], [0.016 * s, 0.16, 0], [0.056 * s, 0.255, 0], [0.1 * s, 0.325, 0]].map((p) => new THREE.Vector3(...p))), 20, 0.0085, 8)]), ['metal', hoop(0.13, 0.17, 0.435, 0.0095)], ...strings(0.126, 0.166, 0.435, 0.026, 0.0012).map((g) => ['string', g])],
  club: () => [['grip', rod(0.0125, 0.0108, -0.12, 0.15)], ['metal', rod(0.0065, 0.0052, 0.15, 0.85)], ['head', new THREE.SphereGeometry(1, 24, 14).scale(0.03, 0.036, 0.012).rotateZ(0.5).translate(0.024, 0.85, 0)]],
};
export function makeProp(kind, ghost) {
  const g = new THREE.Group();
  for (const [m, geo] of SHAPES[kind]()) {
    if (ghost && m === 'string') continue;
    if (ghost) for (const [mat, order] of ghost) { const x = new THREE.Mesh(geo, mat); x.renderOrder = order; g.add(x); }
    else { const x = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ ...mats[m], stencilWrite: true, stencilRef: 1, stencilZPass: THREE.ReplaceStencilOp })); x.castShadow = m !== 'string'; g.add(x); }
  }
  return g;
}
export function makeBall(kind) {
  const c = { basketball: [0.12, 0xd9793a], bowling: [0.108, 0x27435f], football: [0.11, 0xf2f4f0] }[kind], m = new THREE.Mesh(new THREE.SphereGeometry(c[0], 40, 28), new THREE.MeshStandardMaterial({ color: c[1], roughness: kind === 'bowling' ? 0.2 : 0.7 })); m.castShadow = true; m.userData.r = c[0]; return m;
}
