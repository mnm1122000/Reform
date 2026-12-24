// Builds assets/body.bin: a smooth human mesh modelled in code (no third-party model).
// Run: node tools/build-body.mjs
import { writeFileSync } from 'node:fs';
import { REST, SEG, BONE, V, get } from '../human.js';
const { sub, dot, norm, add, mad, cross } = V;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const cone = (p, a, b, r1, r2) => { const ab = sub(b, a), t = clamp(dot(sub(p, a), ab) / dot(ab, ab), 0, 1); return V.len(sub(p, mad(a, ab, t))) - (r1 + (r2 - r1) * t); };
const ell = (p, c, r) => { const q = sub(p, c), k0 = Math.hypot(q[0] / r[0], q[1] / r[1], q[2] / r[2]), k1 = Math.hypot(q[0] / r[0] ** 2, q[1] / r[1] ** 2, q[2] / r[2] ** 2); return k1 < 1e-6 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1; };
const R = (k) => get(REST.P, k);
const Y0 = REST.hipY, SY = Y0 + SEG.torso;

const m3 = (p) => [Math.abs(p[0]), p[1], p[2]];
// torso cross-sections: height, half width, half depth, centre z
const PROF = [
  [Y0 - 0.095, 0.075, 0.07, -0.005], [Y0 - 0.03, 0.155, 0.105, -0.008], [Y0 + 0.04, 0.16, 0.108, -0.01], [Y0 + 0.11, 0.142, 0.1, 0],
  [Y0 + 0.18, 0.13, 0.095, 0.006], [Y0 + 0.27, 0.14, 0.104, 0.004], [Y0 + 0.36, 0.156, 0.116, 0], [Y0 + 0.43, 0.163, 0.112, -0.006],
  [SY - 0.01, 0.15, 0.09, -0.012], [SY + 0.035, 0.095, 0.066, -0.014], [SY + 0.06, 0.055, 0.05, -0.012]];
function prof(y, c) {
  const n = PROF.length; let i = 0; while (i < n - 2 && y > PROF[i + 1][0]) i++;
  const a = PROF[i], b = PROF[i + 1], t = clamp((y - a[0]) / (b[0] - a[0]), 0, 1), h = b[0] - a[0];
  const m = (j) => { const p = PROF[Math.max(0, j - 1)], q = PROF[Math.min(n - 1, j + 1)]; return (q[c] - p[c]) / (q[0] - p[0]); };
  const t2 = t * t, t3 = t2 * t;
  return a[c] * (2 * t3 - 3 * t2 + 1) + m(i) * h * (t3 - 2 * t2 + t) + b[c] * (3 * t2 - 2 * t3) + m(i + 1) * h * (t3 - t2);
}
function torso(p) {
  const y = clamp(p[1], PROF[0][0], PROF.at(-1)[0]), w = prof(y, 1), d = prof(y, 2), z = p[2] - prof(y, 3);
  const e = 2.35, k = (Math.abs(p[0] / w) ** e + Math.abs(z / d) ** e) ** (1 / e);
  const rad = (k - 1) * Math.min(w, d) * 0.92, cap = Math.max(PROF[0][0] - p[1], p[1] - PROF.at(-1)[0]);
  let v = cap > 0 ? Math.hypot(Math.max(rad, 0), cap) : rad;
  const ax = Math.abs(p[0]), q = [ax, p[1], p[2]];
  v = smin(v, ell(q, [0.072, Y0 - 0.035, -0.066], [0.078, 0.085, 0.062]), 0.05);          // glutes
  v = smin(v, ell(q, [0.072, Y0 + 0.39, 0.058], [0.084, 0.065, 0.03]), 0.05);          // chest
  v = smin(v, cone(q, [0.03, SY + 0.06, -0.02], [0.14, SY + 0.0, -0.012], 0.036, 0.034), 0.06); // trapezius
  v = smin(v, cone(p, [0, SY - 0.01, -0.012], [0, SY + 0.13, 0.008], 0.06, 0.054), 0.05); // neck
  return v;
}
const EY = SY + SEG.neck;
// a friendly, rounded head: soft jaw, button nose, no hollow eyes
const cran = (p, g = 0) => ell(p, [0, EY + 0.032, -0.002], [0.09 + g, 0.106 + g, 0.1 + g]);
function head(p) {
  let v = cran(p);
  v = smin(v, ell(p, [0, EY - 0.038, 0.02], [0.066, 0.06, 0.07]), 0.075);
  v = smin(v, ell(p, [0, EY - 0.012, 0.101], [0.0125, 0.012, 0.012]), 0.014);
  v = smin(v, ell([Math.abs(p[0]), p[1], p[2]], [0.092, EY + 0.0, -0.008], [0.012, 0.026, 0.018]), 0.01);
  return v;
}
// face parts sit on the surface of the head
const faceZ = (x, y) => { let z = 0.16; for (let i = 0; i < 80; i++) z -= Math.max(0, head([x, y, z]) * 0.8); return z; };
const eyeY = EY + 0.02, eye = (p) => ell(m3(p), [0.034, eyeY, faceZ(0.034, eyeY) - 0.001], [0.0105, 0.0155, 0.0055]);
const glint = (p) => ell(m3(p), [0.0375, eyeY + 0.006, faceZ(0.0375, eyeY + 0.006) + 0.004], [0.0032, 0.0038, 0.0025]);
const arc = (p, pts, r) => { let v = 9; for (let i = 1; i < pts.length; i++) v = Math.min(v, cone(p, pts[i - 1], pts[i], r, r)); return v; };
const browPts = [-1, 0, 1].map((t) => { const x = 0.036 + t * 0.014, y = EY + 0.053 - 0.004 * t * t - 0.0015 * t; return [x, y, faceZ(x, y)]; });
const brow = (p) => arc(m3(p), browPts, 0.0034);
const mouthPts = [-1, -0.6, -0.2, 0.2, 0.6, 1].map((t) => { const x = t * 0.021, y = EY - 0.05 + 0.008 * t * t; return [x, y, faceZ(x, y) - 0.0006]; });
const mouth = (p) => arc(p, mouthPts, 0.0028);
const smax = (a, b, k) => -smin(-a, -b, k);
// hair: a cap over the skull, cut along a hairline that drops from the forehead to the nape
function cap(p, front, ears, nape) {
  const z = p[2], y = z > 0 ? EY + ears + (front - ears) * ss(0.0, 0.06, z) : EY + ears + (nape - ears) * ss(0, 0.07, -z);
  return smax(cran(p, 0.013), (y - p[1]) * 0.8, 0.012);
}
function hairShort(p) {
  let v = cap(p, 0.082, 0.012, -0.05);
  v = smin(v, ell(p, [0.012, EY + 0.128, 0.028], [0.074, 0.03, 0.07]), 0.03);
  v = smin(v, ell(p, [-0.03, EY + 0.118, 0.078], [0.045, 0.022, 0.026]), 0.02); // swept fringe
  return v;
}
function hairTail(p) {
  let v = cap(p, 0.086, 0.0, -0.03);
  v = smin(v, ell(p, [0.03, EY + 0.1, 0.07], [0.05, 0.026, 0.03]), 0.025);
  const t = [[0, EY + 0.085, -0.105], [0, EY + 0.075, -0.145], [0, EY + 0.0, -0.165], [0, EY - 0.09, -0.145]], r = [0.02, 0.03, 0.034, 0.008];
  for (let i = 1; i < 4; i++) v = smin(v, cone(p, t[i - 1], t[i], r[i - 1], r[i]), 0.015);
  return v;
}
// limbs are modelled on the athlete's left, mirrored for the right
const m = (p) => [Math.abs(p[0]), p[1], p[2]];
const S = R(11), E = R(13), W = R(15), Hp = R(23), K = R(25), A = R(27);
const along = (a, b, t, z = 0, out = 0) => { const d = norm(sub(b, a)), n = [-d[1], d[0], 0]; return add(add(mad(a, sub(b, a), t), [0, 0, z]), [n[0] * out, n[1] * out, 0]); };
// one smooth radius profile along a limb: [t, radius, forward offset, outward offset]
function limb(p, a, b, keys) {
  const ab = sub(b, a), L2 = dot(ab, ab), t = clamp(dot(sub(p, a), ab) / L2, 0, 1);
  let i = 0; while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
  const k0 = keys[i], k1 = keys[i + 1], u = ss(0, 1, clamp((t - k0[0]) / (k1[0] - k0[0]), 0, 1)), mix = (c) => k0[c] + (k1[c] - k0[c]) * u;
  return (V.len(sub(p, along(a, b, t, mix(2), mix(3)))) - mix(1)) * 0.95;
}
function arm(p0) {
  const p = m(p0);
  let v = ell(p, [S[0] - 0.002, S[1] - 0.014, 0], [0.054, 0.062, 0.057]);
  v = smin(v, limb(p, S, E, [[0, 0.05, 0, 0], [0.3, 0.0465, 0.003, 0], [0.55, 0.045, 0.004, 0], [0.85, 0.0375, 0.001, 0], [1, 0.0365, 0, 0]]), 0.035);
  v = smin(v, limb(p, E, W, [[0, 0.0365, 0, 0], [0.24, 0.0415, 0.002, 0.002], [0.6, 0.0335, 0.001, 0], [0.92, 0.0255, 0, 0], [1, 0.0245, 0, 0]]), 0.006);
  return v;
}
function leg(p0) {
  const p = m(p0);
  let v = limb(p, Hp, K, [[0, 0.086, 0, -0.004], [0.3, 0.081, 0.006, 0], [0.65, 0.066, 0.006, 0], [0.92, 0.053, 0.002, 0], [1, 0.051, 0, 0]]);
  v = smin(v, limb(p, K, A, [[0, 0.051, 0, 0], [0.1, 0.0485, -0.002, 0], [0.3, 0.0555, -0.012, 0], [0.62, 0.043, -0.008, 0], [0.9, 0.0335, -0.003, 0], [1, 0.034, 0, 0]]), 0.006);
  return smin(v, ell(p, [K[0], K[1] + 0.004, K[2] + 0.024], [0.03, 0.038, 0.03]), 0.03);
}
function shoe(p0) {
  const p = m(p0), q = [p[0] - A[0], p[1], p[2]];
  const sx = (c, r) => ell(q, c, r);
  let v = sx([0, 0.042, -0.028], [0.037, 0.05, 0.05]);
  v = smin(v, sx([0.002, 0.04, 0.05], [0.04, 0.042, 0.085]), 0.04);
  v = smin(v, sx([0.002, 0.026, 0.125], [0.047, 0.032, 0.075]), 0.04);
  v = smin(v, cone(q, [0, 0.055, -0.006], [0, 0.105, -0.004], 0.041, 0.039), 0.03);
  return -smin(-v, q[1], 0.012); // flat sole
}
const aD = norm(sub(W, E)), aN = [-aD[1], aD[0], 0]; // hand frame: along, outward (back of hand), width = z
function hand(p0) { // relaxed, half-closed hand: reads well hanging loose and holding a club
  const d = sub(m(p0), W), q = [dot(d, aN), dot(d, aD), d[2]]; // back of hand, length, thumb side
  let v = ell(q, [0, 0.05, 0.0], [0.0195, 0.052, 0.039]);
  v = smin(v, cone(q, [0, -0.03, 0], [0, 0.025, 0], 0.026, 0.024), 0.03);
  const L = [0.92, 1, 0.95, 0.78], z = [0.0275, 0.0095, -0.0085, -0.0255];
  let f = 1;
  for (let i = 0; i < 4; i++) {
    let a = [0.002, 0.086, z[i]], ang = 0.5; const seg = [0.034, 0.026, 0.02], rad = [0.0108, 0.0102, 0.0095, 0.0086]; let one = 1;
    for (let j = 0; j < 3; j++) { const b = [a[0] - Math.sin(ang) * seg[j] * L[i], a[1] + Math.cos(ang) * seg[j] * L[i], z[i] * (1 - 0.03 * j)]; one = smin(one, cone(q, a, b, rad[j], rad[j + 1]), 0.006); a = b; ang += 0.62; }
    f = smin(f, one, 0.0035);
  }
  v = smin(v, f, 0.014);
  return smin(v, smin(cone(q, [-0.004, 0.022, 0.026], [-0.018, 0.055, 0.041], 0.0155, 0.012), cone(q, [-0.018, 0.055, 0.041], [-0.034, 0.078, 0.034], 0.012, 0.0095), 0.008), 0.018);
}
const trunk = (p) => smin(torso(p), head(p), 0.03);
const bodySdf = (p) => { let v = smin(trunk(p), arm(p), 0.045); const l = leg(p); v = smin(v, l, 0.04); return v; };

// ---------- naive surface nets ----------
function mesh(f, lo, hi, h) {
  const n = lo.map((a, i) => Math.ceil((hi[i] - a) / h) + 1), at = (i, j, k) => i + n[0] * (j + n[1] * k);
  const F = new Float32Array(n[0] * n[1] * n[2]);
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) F[at(i, j, k)] = f([lo[0] + i * h, lo[1] + j * h, lo[2] + k * h]);
  const id = new Int32Array(F.length).fill(-1), pos = [], tri = [];
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    let c = 0, s = [0, 0, 0];
    const val = (a) => F[at(i + (a & 1), j + ((a >> 1) & 1), k + ((a >> 2) & 1))];
    for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) {
      if (a & bit) continue; const b = a | bit, va = val(a), vb = val(b);
      if (va < 0 === vb < 0) continue; const t = va / (va - vb);
      const pa = [a & 1, (a >> 1) & 1, (a >> 2) & 1], pb = [b & 1, (b >> 1) & 1, (b >> 2) & 1];
      s = add(s, V.lerp(pa, pb, t)); c++;
    }
    if (!c) continue;
    id[at(i, j, k)] = pos.length;
    let p = [lo[0] + (i + s[0] / c) * h, lo[1] + (j + s[1] / c) * h, lo[2] + (k + s[2] / c) * h];
    for (let it = 0; it < 3; it++) { const g = grad(f, p); p = mad(p, norm(g), -clamp(f(p) / Math.max(V.len(g), 0.3), -h * 0.4, h * 0.4)); }
    pos.push(p);
  }
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) {
    const a = F[at(i, j, k)] < 0;
    const quad = (b, q) => { if (a === b) return; const [w, x, y, z] = q.map((c) => id[c]); if (Math.min(w, x, y, z) < 0) return; if (a) tri.push(w, x, y, w, y, z); else tri.push(w, y, x, w, z, y); };
    quad(F[at(i + 1, j, k)] < 0, [at(i, j - 1, k - 1), at(i, j, k - 1), at(i, j, k), at(i, j - 1, k)]);
    quad(F[at(i, j + 1, k)] < 0, [at(i - 1, j, k - 1), at(i - 1, j, k), at(i, j, k), at(i, j, k - 1)]);
    quad(F[at(i, j, k + 1)] < 0, [at(i - 1, j - 1, k), at(i, j - 1, k), at(i, j, k), at(i - 1, j, k)]);
  }
  return { pos, tri };
}
const grad = (f, p, e = 0.0008) => [0, 1, 2].map((i) => { const a = p.slice(), b = p.slice(); a[i] += e; b[i] -= e; return (f(a) - f(b)) / (2 * e); });

// ---------- skin weights ----------
function weights(p, part) {
  if (part === 'head') return [[4, 1], [0, 0], [0, 0], [0, 0]];
  const w = new Map(), addw = (b, v) => { if (v > 1e-4) w.set(b, (w.get(b) || 0) + v); };
  const s = p[0] >= 0 ? 0 : 1, q = m(p);
  if (part === "hand") { const t = ss(-0.02, 0.012, dot(sub(q, W), aD)); addw(BONE.arm[s] + 4, t); addw(BONE.arm[s] + 3, 1 - t); }
  else if (part === 'shoe') { const t = ss(0.125, 0.075, p[1]); addw(BONE.leg[s] + 3, t); addw(BONE.leg[s] + 2, 1 - t); }
  else {
    const dT = trunk(p), dA = arm(p), dL = leg(p);
    const sA = dot(sub(q, S), norm(sub(E, S))), sL = dot(sub(q, Hp), norm(sub(K, Hp)));
    const wa = ss(-0.035, 0.03, dT - dA) * ss(-0.055, 0.075, sA);
    const wl = p[1] < Y0 + 0.06 ? ss(-0.05, 0.03, dT - dL) * ss(-0.045, 0.085, sL) : 0;
    const rest = Math.max(0, 1 - wa - wl);
    if (wa) {
      const b = BONE.arm[s], fo = dot(sub(q, E), aD), e = ss(-0.042, 0.042, fo), tw = ss(0.02, SEG.uarm - 0.05, sA), ft = ss(0.04, SEG.farm - 0.02, fo);
      addw(b, wa * (1 - e) * (1 - tw)); addw(b + 1, wa * (1 - e) * tw); addw(b + 2, wa * e * (1 - ft)); addw(b + 3, wa * e * ft);
    }
    if (wl) {
      const b = BONE.leg[s], fo = dot(sub(q, K), norm(sub(A, K))), e = ss(-0.06, 0.06, fo), tw = ss(0.04, SEG.thigh - 0.08, sL);
      addw(b, wl * (1 - e) * (1 - tw)); addw(b + 1, wl * (1 - e) * tw); addw(b + 2, wl * e);
    }
    if (rest) {
      const y = p[1], a = ss(Y0 + 0.04, Y0 + 0.19, y), b = ss(Y0 + 0.2, Y0 + 0.38, y), c = ss(SY + 0.0, SY + 0.09, y), d = ss(SY + 0.09, SY + 0.16, y);
      addw(0, rest * (1 - a)); addw(1, rest * a * (1 - b)); addw(2, rest * b * (1 - c)); addw(3, rest * c * (1 - d)); addw(4, rest * d);
    }
  }
  const top = [...w].sort((x, y) => y[1] - x[1]).slice(0, 4), sum = top.reduce((t, x) => t + x[1], 0);
  while (top.length < 4) top.push([0, 0]);
  return top.map(([b, v]) => [b, v / sum]);
}

// part ids: 0 skin + kit, 1 hair, 2 dark features (eyes, brows, mouth), 3 eye glint
const face = (f, x, y0, y1, h, id) => [id === 1 ? 'head' : 'head', f, [-x, y0, id === 1 ? -0.23 : 0.03], [x, y1, 0.16], h, id];
const FILES = {
  body: [['body', bodySdf, [-0.62, 0.07, -0.18], [0.62, 1.81, 0.18], 0.0125, 0], ['shoe', shoe, [0.09, -0.02, -0.1], [0.27, 0.17, 0.22], 0.0085, 0],
    ['hand', hand, [W[0] - 0.13, W[1] - 0.19, -0.07], [W[0] + 0.17, W[1] + 0.06, 0.08], 0.0052, 0],
    face(eye, 0.052, eyeY - 0.022, eyeY + 0.022, 0.0026, 2), face(glint, 0.046, eyeY - 0.002, eyeY + 0.014, 0.0013, 3), face(brow, 0.06, EY + 0.036, EY + 0.066, 0.0021, 2), face(mouth, 0.032, EY - 0.062, EY - 0.03, 0.0019, 2)],
  'hair-short': [face(hairShort, 0.125, EY - 0.09, EY + 0.19, 0.0062, 1)],
  'hair-tail': [face(hairTail, 0.125, EY - 0.12, EY + 0.18, 0.0062, 1)],
};
for (const [file, parts] of Object.entries(FILES)) {
const PO = [], NO = [], SI = [], SW = [], IX = [], ID = [];
for (const [name, f, lo, hi, h, id] of parts) for (const mir of name === 'shoe' || name === 'hand' ? [1, -1] : [1]) {
  const g = mesh(f, lo, hi, h), base = PO.length / 3;
  for (const p0 of g.pos) {
    const nn = norm(grad(f, p0, id > 1 ? 0.0003 : 0.0008)), p = [p0[0] * mir, p0[1], p0[2]];
    PO.push(...p); NO.push(nn[0] * mir, nn[1], nn[2]); ID.push(id);
    const w = weights(p, name); const q = w.map((x) => Math.round(x[1] * 255)); q[0] += 255 - q.reduce((a, b) => a + b);
    SI.push(...w.map((x) => x[0])); SW.push(...q);
  }
  for (let i = 0; i < g.tri.length; i += 3) { const [a, b, c] = [g.tri[i], g.tri[i + 1], g.tri[i + 2]]; IX.push(base + a, base + (mir > 0 ? b : c), base + (mir > 0 ? c : b)); }
}
const nv = PO.length / 3, ni = IX.length;
if (nv > 65535) throw new Error('too many vertices for 16-bit indices');
// layout: [nv, ni] uint32 | pos int16 (0.1 mm... scaled /15000) | normal int8 x4 | skinIndex u8 x4 | skinWeight u8 x4 | index u16
const buf = Buffer.alloc(8 + nv * 8 + nv * 12 + ni * 2); let o = 0;
buf.writeUInt32LE(nv, 0); buf.writeUInt32LE(ni, 4); o = 8;
for (let i = 0; i < nv; i++) { for (let k = 0; k < 3; k++) { buf.writeInt16LE(Math.round(PO[i * 3 + k] * 16000), o); o += 2; } o += 2; }
for (let i = 0; i < nv; i++) { for (let k = 0; k < 3; k++) buf.writeInt8(Math.round(clamp(NO[i * 3 + k], -1, 1) * 127), o++); buf.writeInt8(ID[i], o++); }
for (const x of SI) buf.writeUInt8(x, o++);
for (const x of SW) buf.writeUInt8(x, o++);
for (const x of IX) { buf.writeUInt16LE(x, o); o += 2; }
writeFileSync(new URL(`../assets/${file}.bin`, import.meta.url), buf);
console.log(file, { nv, tris: ni / 3, kb: Math.round(buf.length / 1024) });
}
