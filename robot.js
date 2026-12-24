// robot.js — builds the figure: light shell panels over dark round motors, so every joint is easy to see.
// Modelled in code from simple lofted shapes; every part is rigid and belongs to one bone.
import * as THREE from 'three';
import { REST, SEG, BONE, FINGER, HAND, V, get } from './human.js';
const { sub, dot, norm, mad, cross, len } = V;
export const PART = { shell: 0, joint: 1, visor: 2, cap: 3 };

export function buildRobot(slim) {
  const pos = [], nor = [], part = [], bone = [], idx = [], w = slim ? 0.87 : 1;
  const mirrorBone = (b) => (b >= FINGER.base ? b + FINGER.per : b >= BONE.leg[0] ? b + 4 : b >= BONE.arm[0] ? b + 5 : b);
  // grid of points (rows x cols, cols wrap) -> triangles with smooth outward normals
  function skin(rows, mid, pt, bn, both, closed = true) {
    const R = rows.length, C = rows[0].length, at = (i, j) => rows[Math.max(0, Math.min(R - 1, i))][closed ? (j + C) % C : Math.max(0, Math.min(C - 1, j))];
    const N = rows.map((r, i) => r.map((p, j) => { let n = cross(sub(at(i + 1, j), at(i - 1, j)), sub(at(i, j + 1), at(i, j - 1))); if (len(n) < 1e-12) n = sub(p, mid(i)); n = norm(n); return dot(n, sub(p, mid(i))) < 0 ? V.mul(n, -1) : n; }));
    const tri = []; for (let i = 0; i < R - 1; i++) for (let j = 0; j < (closed ? C : C - 1); j++) { const a = [i, j], b = [i, (j + 1) % C], c = [i + 1, (j + 1) % C], d = [i + 1, j]; tri.push([a, b, c], [a, c, d]); }
    put(rows.flat(), N.flat(), tri.map((t) => t.map(([i, j]) => i * C + j)), pt, bn, both);
  }
  function put(P, N, T, pt, bn, both) {
    for (const s of both ? [1, -1] : [1]) {
      const o = pos.length / 3; P.forEach((p, i) => { pos.push(p[0] * s, p[1], p[2]); nor.push(N[i][0] * s, N[i][1], N[i][2]); part.push(pt); bone.push(s < 0 ? mirrorBone(bn) : bn); });
      for (const [a, b, c] of T) { const g = cross(sub(P[b], P[a]), sub(P[c], P[a])), ok = dot(g, V.add(V.add(N[a], N[b]), N[c])) > 0 === s > 0; idx.push(o + a, o + (ok ? b : c), o + (ok ? c : b)); }
    }
  }
  // loft along an axis: keys [t, rx, rz, offX, offZ], rounded ends, flat caps. X is across, Z is "front".
  function loft(o, axis, front, keys, { e = 2, bev = 0.008, seg = 28, sub: sb = 4, pt = 0, bn = 0, both = false } = {}) {
    const Y = norm(axis), Z = norm(mad(front, Y, -dot(front, Y))), X = cross(Y, Z), K = keys.map((k) => [k[0], k[1], k[2] ?? k[1], k[3] || 0, k[4] || 0]);
    const slope = (i, c) => { if (!i || i === K.length - 1) return 0; const a = (K[i][c] - K[i - 1][c]) / (K[i][0] - K[i - 1][0]), b = (K[i + 1][c] - K[i][c]) / (K[i + 1][0] - K[i][0]); return a * b <= 0 ? 0 : (2 * a * b) / (a + b); };
    const rings = []; for (let i = 0; i < K.length - 1; i++) for (let q = 0; q < sb; q++) { const u = q / sb, h = K[i + 1][0] - K[i][0], u2 = u * u, u3 = u2 * u; rings.push([K[i][0] + h * u, ...[1, 2, 3, 4].map((c) => K[i][c] * (2 * u3 - 3 * u2 + 1) + slope(i, c) * h * (u3 - 2 * u2 + u) + K[i + 1][c] * (3 * u2 - 2 * u3) + slope(i + 1, c) * h * (u3 - u2))]); }
    rings.push(K.at(-1)); const t0 = K[0][0], t1 = K.at(-1)[0], inner = rings.filter((r) => r[0] > t0 + bev && r[0] < t1 - bev), end = (k, s) => [0, 0.3, 0.6, 0.85, 1].map((u) => { const a = u * Math.PI / 2, d = bev * (1 - Math.cos(a)); return [k[0] + s * bev * (1 - Math.sin(a)), k[1] - d, k[2] - d, k[3], k[4]]; });
    const all = [...end(K[0], 1).reverse(), ...inner, ...end(K.at(-1), -1)];
    const line = ([t, rx, rz, ox, oz]) => Array.from({ length: seg }, (_, j) => { const a = (j / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), x = Math.sign(c) * Math.abs(c) ** (2 / e) * rx + ox, z = Math.sign(s) * Math.abs(s) ** (2 / e) * rz + oz; return mad(mad(mad(o, Y, t), X, x), Z, z); });
    const mid = ([t, , , ox, oz]) => mad(mad(mad(o, Y, t), X, ox), Z, oz);
    skin(all.map(line), (i) => mid(all[i]), pt, bn, both);
    for (const [r, n] of [[all[0], -1], [all.at(-1), 1]]) { const L = line(r); put([mid(r), ...L], Array(seg + 1).fill(V.mul(Y, n)), L.map((_, j) => [0, 1 + j, 1 + ((j + 1) % seg)]), pt, bn, both); }
  }
  const ball = (c, r, o) => { const k = 14, C = 22; skin(Array.from({ length: k + 1 }, (_, i) => Array.from({ length: C }, (_, j) => { const a = (i / k) * Math.PI, b = (j / C) * 2 * Math.PI; return V.add(c, [r * Math.sin(a) * Math.cos(b), r * Math.cos(a), r * Math.sin(a) * Math.sin(b)]); })), () => c, o.pt, o.bn, o.both); };
  // a motor: dark drum with a light ring and a dark centre bolt on the outside
  const motor = (c, ax, r, h0, h1, bn, both = true, twoSided = false) => {
    const f = Math.abs(ax[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1]; loft(c, ax, f, [[h0, r], [h1, r]], { bev: 0.006, sub: 1, seg: 34, pt: 1, bn, both });
    for (const s of twoSided ? [1, -1] : [1]) { const q = s > 0 ? h1 : -h0, a = V.mul(ax, s); loft(c, a, f, [[q - 0.004, r * 0.72], [q + 0.0035, r * 0.72]], { bev: 0.0025, sub: 1, seg: 30, pt: 3, bn, both }); loft(c, a, f, [[q, r * 0.42], [q + 0.0055, r * 0.42]], { bev: 0.002, sub: 1, seg: 22, pt: 1, bn, both }); }
  };
  const R = (k) => get(REST.P, k), Y0 = REST.hipY, SY = Y0 + SEG.torso, EY = SY + SEG.neck, up = [0, 1, 0], fz = [0, 0, 1], S = R(11), E = R(13), W = R(15), Hp = R(23), K = R(25), A = R(27), aL = BONE.arm[0], lL = BONE.leg[0];
  const tw = slim ? 0.9 : 1, limb = (k) => k.map(([t, a, b, x, z]) => [t, a * w, (b ?? a) * w, x, z]);

  // ---------- body ----------
  const o = [0, Y0, 0], T = (k) => k.map(([t, a, b, x, z]) => [t, a * tw, b * tw, x, z]);
  loft(o, up, fz, T([[0.315, 0.12, 0.093, 0, 0.004], [0.4, 0.13, 0.108, 0, 0.004], [0.46, 0.13, 0.103, 0, 0], [0.515, 0.118, 0.083, 0, -0.006], [0.55, 0.078, 0.06, 0, -0.01]]), { e: 3, bev: 0.012, seg: 44, bn: 2 });
  loft(o, up, fz, T([[0.29, 0.108, 0.08, 0, 0.003], [0.33, 0.112, 0.085, 0, 0.003]]), { e: 3, bev: 0.004, seg: 44, pt: 1, bn: 2 });
  loft(o, up, fz, T([[0.205, 0.09, 0.07, 0, 0.004], [0.3, 0.114, 0.088, 0, 0.004]]), { e: 2.8, bev: 0.01, seg: 44, bn: 2 });
  loft(o, up, fz, [[0.07, 0.05 * tw], [0.25, 0.05 * tw]], { sub: 1, pt: 1, bn: 1 }); for (const y of [0.115, 0.145, 0.175]) loft(o, up, fz, [[y, 0.062 * tw], [y + 0.019, 0.062 * tw]], { bev: 0.006, sub: 1, seg: 34, pt: 1, bn: 1 });
  loft(o, up, fz, T([[-0.085, 0.032, 0.045, 0, -0.002], [-0.03, 0.05, 0.074, 0, -0.004], [0.04, 0.054, 0.08, 0, -0.004], [0.074, 0.112, 0.082, 0, -0.002], [0.108, 0.108, 0.077, 0, 0]]), { e: 2.7, bev: 0.01, seg: 44, bn: 0 });
  loft([0, SY, -0.004], up, fz, [[0.02, 0.034 * tw], [SEG.neck - 0.03, 0.031 * tw]], { sub: 1, pt: 1, bn: 3 }); for (const y of [0.065, 0.088]) loft([0, SY, -0.004], up, fz, [[y, 0.041 * tw], [y + 0.014, 0.041 * tw]], { bev: 0.005, sub: 1, pt: 1, bn: 3 });
  // ---------- head: a smooth helmet with a blank dark visor ----------
  const hc = [0, EY + 0.024, 0.002], skull = (a, b, g = 1, d = 0) => { const y = Math.cos(a), s = Math.sin(a), jaw = y < 0 ? 1 - 0.2 * y * y : 1; return [hc[0] + (0.076 * tw * g + d) * s * Math.cos(b) * jaw, hc[1] + (0.112 * g + d) * y, hc[2] + (0.094 * g + d) * s * Math.sin(b) * (y < 0 ? 1 - 0.1 * y * y : 1)]; };
  skin(Array.from({ length: 27 }, (_, i) => Array.from({ length: 40 }, (_, j) => skull((i / 26) * Math.PI, (j / 40) * 2 * Math.PI))), () => hc, 0, 4);
  skin([0, 0.3, 0.55, 0.75, 0.88, 0.95, 0.985, 1, 1.01].map((r, q) => Array.from({ length: 44 }, (_, j) => { const t = (j / 44) * 2 * Math.PI, c = Math.cos(t), s = Math.sin(t), e = 0.86; return skull(Math.PI / 2 + 0.07 - r * 0.66 * Math.sign(s) * Math.abs(s) ** e, Math.PI / 2 - r * 0.95 * Math.sign(c) * Math.abs(c) ** e, 1, [0.003, 0.003, 0.003, 0.003, 0.003, 0.0026, 0.0016, 0, -0.004][q]); })), () => hc, 2, 4);
  motor([0, EY + 0.012, -0.012], [1, 0, 0], 0.023, 0.05, 0.077 * tw, 4, false); motor([0, EY + 0.012, -0.012], [-1, 0, 0], 0.023, 0.05, 0.077 * tw, 4, false);
  // ---------- arm ----------
  const aD = norm(sub(E, S)), aN = [-aD[1], aD[0], 0], hs = slim ? 0.94 : 1;
  loft([0, S[1], 0], [1, 0, 0], fz, [[0.09, 0.038 * w], [0.15, 0.038 * w]], { sub: 1, pt: 1, bn: 2, both: true });
  ball(S, 0.052 * w, { pt: 1, bn: aL, both: true }); motor(S, aN, 0.037 * w, 0.02, 0.0505 * w, aL);
  const La = SEG.uarm, Lf = SEG.farm, Lt = SEG.thigh, Ls = SEG.shank;
  loft(S, aD, fz, [[0.03, 0.024 * w], [La, 0.021 * w]], { sub: 1, pt: 1, bn: aL + 1, both: true }); loft(E, aD, fz, [[0, 0.02 * w], [Lf, 0.017 * w]], { sub: 1, pt: 1, bn: aL + 2, both: true });
  loft(S, aD, fz, limb([[0.056, 0.036, 0.038], [0.1, 0.043, 0.046], [0.19, 0.041, 0.044], [La - 0.043, 0.031, 0.034]]), { e: 2.4, bn: aL + 1, both: true });
  motor(E, aN, 0.037 * w, -0.034 * w, 0.034 * w, aL + 2, true, true);
  loft(E, aD, fz, limb([[0.042, 0.031, 0.032], [0.085, 0.038, 0.041], [0.16, 0.034, 0.036], [Lf - 0.027, 0.025, 0.027]]), { e: 2.4, bn: aL + 3, both: true });
  ball(W, 0.0235 * w, { pt: 1, bn: aL + 4, both: true });
  // ---------- hand ----------
  const at = (q) => mad(mad(mad(W, aN, q[0]), aD, q[1]), fz, q[2]), hb = aL + 4;
  loft(W, aD, fz, [[0.014, 0.0125 * hs, 0.026 * hs], [0.045, 0.0155 * hs, 0.037 * hs], [HAND.knuckle - 0.004, 0.0135 * hs, 0.04 * hs]], { e: 3, bev: 0.005, bn: hb, both: true });
  const bit = (a, d, L, r0, r1, bn) => { loft(a, d, aN, [[0.004, r0 * hs], [L - 0.003, r1 * hs]], { e: 2.5, bev: 0.0035, sub: 2, seg: 14, bn, both: true }); ball(a, r0 * 1.02 * hs, { pt: 1, bn, both: true }); };
  for (let i = 0; i < 4; i++) { let y = HAND.knuckle; for (let j = 0; j < 3; j++) { const L = HAND.seg[j] * HAND.len[i]; bit(at([HAND.kx, y, HAND.z[i]]), aD, L, HAND.rad[j], HAND.rad[j + 1], FINGER.base + i * 3 + j); y += L; } }
  let tp = HAND.thumb; loft(at([-0.002, 0.02, 0.012]), norm(sub(at(tp), at([-0.002, 0.02, 0.012]))), aN, [[0, 0.0125], [0.03, 0.0125]], { bev: 0.004, seg: 16, pt: 0, bn: hb, both: true });
  for (let j = 0; j < 2; j++) { bit(at(tp), aD, HAND.thumbSeg[j], [0.0122, 0.0108][j], [0.0108, 0.0094][j], FINGER.base + 12 + j); tp = [tp[0], tp[1] + HAND.thumbSeg[j], tp[2]]; }
  // ---------- leg ----------
  const tD = norm(sub(K, Hp)), sD = norm(sub(A, K)), X = [1, 0, 0];
  motor(Hp, X, 0.059 * w, -0.034, 0.052 * w, lL); loft(Hp, tD, fz, [[0, 0.032 * w], [Lt, 0.03 * w]], { sub: 1, pt: 1, bn: lL + 1, both: true }); loft(K, sD, fz, [[0, 0.028 * w], [Ls, 0.022 * w]], { sub: 1, pt: 1, bn: lL + 2, both: true });
  loft(Hp, tD, fz, limb([[0.066, 0.05, 0.056], [0.12, 0.062, 0.071], [0.24, 0.058, 0.066], [Lt - 0.057, 0.044, 0.048]]), { e: 2.5, seg: 36, bev: 0.01, bn: lL + 1, both: true });
  motor(K, X, 0.05 * w, -0.045 * w, 0.045 * w, lL + 2, true, true);
  loft(K, sD, fz, limb([[0.056, 0.041, 0.046], [0.125, 0.049, 0.058, 0, -0.009], [0.27, 0.04, 0.045, 0, -0.005], [Ls - 0.04, 0.03, 0.033]]), { e: 2.5, seg: 36, bev: 0.01, bn: lL + 2, both: true });
  motor([A[0], A[1], 0], X, 0.031 * w, -0.03 * w, 0.03 * w, lL + 3, true, true);
  const F0 = [A[0], 0, 0]; loft(F0, fz, up, [[-0.074, 0.03, 0.022, 0, 0.036], [-0.03, 0.036, 0.029, 0, 0.043], [0.04, 0.041, 0.027, 0, 0.041], [0.12, 0.046, 0.018, 0, 0.032], [0.186, 0.036, 0.012, 0, 0.026]], { e: 2.8, bev: 0.01, seg: 36, bn: lL + 3, both: true });
  loft(F0, fz, up, [[-0.076, 0.032, 0.0085, 0, 0.0085], [0.03, 0.041, 0.0085, 0, 0.0085], [0.12, 0.047, 0.0085, 0, 0.0085], [0.19, 0.036, 0.0085, 0, 0.0085]], { e: 3, bev: 0.006, seg: 36, pt: 1, bn: lL + 3, both: true });

  const g = new THREE.BufferGeometry(), nv = pos.length / 3, si = new Uint8Array(nv * 4), sw = new Uint8Array(nv * 4); bone.forEach((b, i) => { si[i * 4] = b; sw[i * 4] = 255; });
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('part', new THREE.Float32BufferAttribute(part, 1));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4, true)); g.setIndex(idx); return g;
}
