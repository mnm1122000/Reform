// Builds the posable figure: a plain jointed mannequin modelled in code (no third-party model).
// Every part is rigid and turns on ball joints, like an artist's figure or a motion-capture dummy.
// Run: node tools/build-body.mjs  ->  assets/figure-m.bin, assets/figure-f.bin
import { writeFileSync } from 'node:fs';
import { REST, SEG, BONE, V, get } from '../human.js';
const { sub, dot, norm, add, mad, cross } = V;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const cone = (p, a, b, r1, r2) => { const ab = sub(b, a), t = clamp(dot(sub(p, a), ab) / dot(ab, ab), 0, 1); return V.len(sub(p, mad(a, ab, t))) - (r1 + (r2 - r1) * t); };
const ell = (p, c, r) => { const q = sub(p, c), k0 = Math.hypot(q[0] / r[0], q[1] / r[1], q[2] / r[2]), k1 = Math.hypot(q[0] / r[0] ** 2, q[1] / r[1] ** 2, q[2] / r[2] ** 2); return k1 < 1e-6 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1; };
const smax = (a, b, k) => -smin(-a, -b, k);
const R = (k) => get(REST.P, k), m = (p) => [Math.abs(p[0]), p[1], p[2]];
const Y0 = REST.hipY, SY = Y0 + SEG.torso, EY = SY + SEG.neck;
const S = R(11), E = R(13), W = R(15), Hp = R(23), K = R(25), A = R(27);
const sph = (p, c, r) => V.len(sub(p, c)) - r;
// cylinder with rounded edges, lying along x
const pinX = (p, c, r, h, e = 0.006) => { const q = sub(p, c), a = Math.hypot(q[1], q[2]) - r + e, b = Math.abs(q[0]) - h + e; return Math.min(Math.max(a, b), 0) + Math.hypot(Math.max(a, 0), Math.max(b, 0)) - e; };

function figure(f) { // f = 1 for the slimmer build
  const w = (a, b) => (f ? b : a), EDGE = 0.009, GAP = 0.0035;
  // ---------- torso: one muscular volume, later cut into chest, waist and pelvis ----------
  const PROF = f ? [
    [Y0 - 0.1, 0.07, 0.062, -0.004], [Y0 - 0.03, 0.158, 0.1, -0.008], [Y0 + 0.03, 0.16, 0.1, -0.01], [Y0 + 0.1, 0.132, 0.086, 0], [Y0 + 0.18, 0.108, 0.076, 0.005],
    [Y0 + 0.27, 0.118, 0.084, 0.004], [Y0 + 0.36, 0.136, 0.094, 0], [Y0 + 0.43, 0.143, 0.09, -0.006], [SY - 0.005, 0.128, 0.074, -0.012], [SY + 0.03, 0.08, 0.056, -0.014], [SY + 0.05, 0.05, 0.045, -0.012]] : [
    [Y0 - 0.1, 0.07, 0.066, -0.004], [Y0 - 0.03, 0.146, 0.1, -0.008], [Y0 + 0.03, 0.15, 0.1, -0.008], [Y0 + 0.1, 0.136, 0.09, 0], [Y0 + 0.18, 0.13, 0.086, 0.005],
    [Y0 + 0.27, 0.147, 0.097, 0.002], [Y0 + 0.36, 0.168, 0.108, -0.002], [Y0 + 0.43, 0.174, 0.104, -0.008], [SY - 0.005, 0.156, 0.083, -0.014], [SY + 0.03, 0.095, 0.062, -0.016], [SY + 0.05, 0.06, 0.05, -0.014]];
  const prof = (y, c) => {
    const n = PROF.length; let i = 0; while (i < n - 2 && y > PROF[i + 1][0]) i++;
    const a = PROF[i], b = PROF[i + 1], t = clamp((y - a[0]) / (b[0] - a[0]), 0, 1), h = b[0] - a[0], sl = (j) => { const p = PROF[Math.max(0, j - 1)], q = PROF[Math.min(n - 1, j + 1)]; return (q[c] - p[c]) / (q[0] - p[0]); }, t2 = t * t, t3 = t2 * t;
    return a[c] * (2 * t3 - 3 * t2 + 1) + sl(i) * h * (t3 - 2 * t2 + t) + b[c] * (3 * t2 - 2 * t3) + sl(i + 1) * h * (t3 - t2);
  };
  const torso = (p) => {
    const q = m(p), y = clamp(p[1], PROF[0][0], PROF.at(-1)[0]), W2 = prof(y, 1), D = prof(y, 2), z = p[2] - prof(y, 3), e = 2.5, k = (Math.abs(p[0] / W2) ** e + Math.abs(z / D) ** e) ** (1 / e);
    const rad = (k - 1) * Math.min(W2, D) * 0.92, cp = Math.max(PROF[0][0] - p[1], p[1] - PROF.at(-1)[0]); let v = cp > 0 ? Math.hypot(Math.max(rad, 0), cp) : rad;
    v = smin(v, ell(q, [0.07, Y0 - 0.04, -0.06], w([0.07, 0.07, 0.046], [0.076, 0.074, 0.052])), 0.03);
    v = w(smin(v, ell(q, [0.084, Y0 + 0.402, 0.052], [0.092, 0.062, 0.038]), 0.045), smin(v, ell(q, [0.066, Y0 + 0.378, 0.058], [0.062, 0.06, 0.047]), 0.04)); // chest
    v = smin(v, cone(q, [0.028, SY + 0.062, -0.018], [0.13, SY + 0.004, -0.014], w(0.036, 0.027), w(0.036, 0.028)), 0.04);
    v = smin(v, ell(q, [0.085, Y0 + 0.36, -0.07], [0.07, 0.1, 0.035]), 0.03); // back
    // shallow lines: breastbone, stomach and spine
    const zf = p[2] > 0 ? 1 : 0; v += w(0.005, 0.0035) * Math.exp(-((p[0] / 0.007) ** 2)) * ss(Y0 + 0.06, Y0 + 0.12, p[1]) * ss(Y0 + 0.47, Y0 + 0.42, p[1]);
    if (zf) for (const ln of [0.155, 0.215]) v += w(0.0035, 0.0012) * Math.exp(-(((p[1] - Y0 - ln) / 0.006) ** 2)) * ss(0.085, 0.05, q[0]);
    if (zf) v += w(0.004, 0.0015) * Math.exp(-(((q[0] - 0.078) / 0.008) ** 2)) * ss(Y0 + 0.09, Y0 + 0.13, p[1]) * ss(Y0 + 0.29, Y0 + 0.25, p[1]);
    return v;
  };
  const armHole = (p) => sph(m(p), [S[0] + 0.016, S[1] - 0.012, 0], w(0.066, 0.055)), hipHole = (p) => sph(m(p), [Hp[0] + 0.016, Hp[1] - 0.036, 0.004], w(0.083, 0.08));
  const ribs = (p) => Y0 + 0.265 - 0.035 * ss(0.03, 0.13, Math.abs(p[0])) + (p[2] < 0 ? -0.02 : 0), belt = (p) => Y0 + 0.085 + 0.018 * ss(0.03, 0.13, Math.abs(p[0]));
  const chest = (p) => smax(smax(smax(torso(p), ribs(p) - p[1], EDGE), p[1] - SY - 0.072, EDGE), -armHole(p), EDGE);
  const waist = (p) => smax(smax(torso(p) + 0.006, p[1] - ribs(p) - 0.05, 0.02), belt(p) - 0.05 - p[1], 0.02);
  const pelvis = (p) => smax(smax(torso(p), p[1] - belt(p), EDGE), -hipHole(p), EDGE);
  const neck = (p) => cone(p, [0, SY + 0.03, -0.012], [0, EY - 0.03, 0.0], w(0.057, 0.045), w(0.055, 0.043));
  // ---------- head: planes of a face, no features ----------
  const head = (p) => {
    const g = f ? 0.95 : 1; let v = ell(p, [0, EY + 0.036, -0.006], [0.077 * g, 0.1 * g, 0.097 * g]);
    v = smin(v, ell(p, [0, EY - 0.03, 0.022], [w(0.058, 0.052), 0.064, 0.064]), 0.06);                 // jaw
    v = smin(v, ell(p, [0, EY - 0.072, 0.052], [w(0.03, 0.022), 0.02, 0.026]), 0.04);                  // chin
    v = smax(v, -ell(p, [0, EY + 0.002, 0.139], [0.07, 0.026, 0.046]), 0.035);                         // one soft, blank band where eyes would be
    v = smin(v, cone(p, [0, EY + 0.03, 0.08], [0, EY - 0.02, 0.1], 0.008, w(0.0125, 0.0105)), 0.024);  // nose
    v = smin(v, ell(p, [0, EY - 0.047, 0.076], [0.022, 0.009, 0.01]), 0.018);                          // mouth
    v = smin(v, ell(m(p), [0.078 * g, EY - 0.002, -0.006], [0.01, 0.024, 0.015]), 0.012);              // ears
    return v;
  };
  // ---------- limbs ----------
  const along = (a, b, t, z = 0, out = 0) => { const d = norm(sub(b, a)); return add(mad(a, sub(b, a), t), [-d[1] * out, d[0] * out, z]); };
  const limb = (p, a, b, keys) => {
    const ab = sub(b, a), L = V.len(ab), raw = dot(sub(p, a), ab) / L / L, t = clamp(raw, 0, 1); let i = 0; while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
    const k0 = keys[i], k1 = keys[i + 1], u = ss(0, 1, clamp((t - k0[0]) / (k1[0] - k0[0]), 0, 1)), x = (c) => k0[c] + (k1[c] - k0[c]) * u;
    return (V.len(sub(p, along(a, b, t, x(2), x(3)))) - x(1) * w(1, 0.86)) * 0.93;
  };
  const cut = (v, p, a, b, from, to, e = EDGE) => { const d = norm(sub(b, a)), t = dot(sub(p, a), d); return smax(smax(v, from - t, e), t - to, e); };
  const La = SEG.uarm, Lf = SEG.farm, Lt = SEG.thigh, Ls = SEG.shank;
  const shoulder = (p) => { const q = sub(p, [S[0] + 0.004, S[1] - 0.012, 0]); let v = ell(p, [S[0] + 0.004, S[1] - 0.012, 0], w([0.06, 0.066, 0.061], [0.049, 0.055, 0.05])); const d = norm(sub(E, S)); v = smin(v, limb(p, S, E, [[0, 0.055, 0, 0.004], [0.4, 0.05, 0, 0.006], [1, 0.03, 0, 0]]), 0.02); return smax(smax(v, dot(sub(p, S), d) - 0.095 - 0.03 * clamp(dot(q, [-d[1], d[0], 0]) / 0.05, -1, 1), EDGE), -(p[0] - S[0] + w(0.045, 0.038)), EDGE); };
  const uarm = (p) => cut(limb(p, S, E, [[0, 0.04, 0, 0], [0.35, 0.05, 0.004, 0.002], [0.55, 0.0505, 0.006, 0], [0.82, 0.042, 0.002, 0], [1, 0.0395, 0, 0]]), p, S, E, 0.05, La - 0.018);
  const farm = (p) => { let v = limb(p, E, W, [[0, 0.039, 0, 0], [0.12, 0.045, 0.002, 0.002], [0.3, 0.049, 0.004, 0.004], [0.6, 0.039, 0.002, 0.001], [0.92, 0.0265, 0, 0], [1, 0.026, 0, 0]]); return cut(v, p, E, W, 0.015, Lf - 0.013); };
  const thigh = (p) => { let v = limb(p, Hp, K, [[0, 0.084, 0.002, -0.006], [0.25, 0.084, 0.007, -0.003], [0.5, 0.075, 0.009, 0], [0.8, 0.059, 0.006, 0], [1, 0.054, 0.002, 0]]); v = smin(v, ell(p, [K[0] + 0.024 - 0.05, K[1] + 0.09, 0.022], [0.026, 0.045, 0.03]), 0.02); v = smax(v, -(p[0] - 0.006), 0.012); const d = norm(sub(K, Hp)), t = dot(sub(p, Hp), d); return smax(smax(v, t - Lt + 0.022, EDGE), -(t + 0.01 + 0.5 * (p[0] - Hp[0])), 0.02); };
  const knee = (p) => smin(ell(p, [K[0], K[1] + 0.002, 0.012], w([0.049, 0.057, 0.05], [0.0425, 0.05, 0.0435])), ell(p, [K[0], K[1] + 0.004, 0.034], w([0.034, 0.042, 0.027], [0.029, 0.036, 0.024])), 0.012);
  const shin = (p) => cut(limb(p, K, A, [[0, 0.048, 0.002, 0], [0.1, 0.05, -0.002, 0], [0.28, 0.06, -0.014, 0.001], [0.6, 0.046, -0.009, 0], [0.88, 0.034, -0.003, 0], [1, 0.034, 0, 0]]), p, K, A, 0.024, Ls - 0.046);
  const foot = (p) => {
    const q = [p[0] - A[0], p[1], p[2]]; let v = ell(q, [0, 0.046, -0.026], [0.036, 0.05, 0.05]); v = smin(v, ell(q, [0.002, 0.042, 0.05], [0.039, 0.042, 0.085]), 0.04); v = smin(v, ell(q, [0.002, 0.026, 0.13], [0.045, 0.032, 0.07]), 0.04);
    v = smin(v, cone(q, [0, 0.055, -0.008], [0, 0.098, -0.006], 0.041, 0.04), 0.025); v = smax(v, p[1] - 0.112 - 0.1 * (p[2] + 0.01), EDGE); return -smin(-v, q[1], 0.008);
  };
  // ---------- hand: jointed fingers, half closed ----------
  const aD = norm(sub(W, E)), aN = [-aD[1], aD[0], 0], hs = w(1, 0.9);
  const hand = (p) => {
    const d = sub(p, W), q = [dot(d, aN) / hs, dot(d, aD) / hs, d[2] / hs]; let v = ell(q, [0, 0.052, 0], [0.018, 0.05, 0.04]); v = smax(smin(v, ell(q, [0.001, 0.075, 0], [0.016, 0.026, 0.041]), 0.015), 0.016 - q[1], 0.006);
    const L = [0.92, 1, 0.95, 0.78], z = [0.0295, 0.0102, -0.0092, -0.028]; let g = 1;
    for (let i = 0; i < 4; i++) { let a = [0.002, 0.09, z[i]], an = 0.28 + 0.05 * i; const sg = [0.036, 0.026, 0.021], rd = [0.0103, 0.0096, 0.0088, 0.0078]; for (let j = 0; j < 3; j++) { const b = [a[0] - Math.sin(an) * sg[j] * L[i], a[1] + Math.cos(an) * sg[j] * L[i], z[i] * (1 - 0.04 * j)]; g = Math.min(g, smin(cone(q, a, b, rd[j], rd[j + 1]), sph(q, a, rd[j] * 1.06), 0.002)); a = b; an += 0.36; } }
    v = smin(v, g, 0.004);
    const t0 = [-0.004, 0.026, 0.028], t1 = [-0.015, 0.056, 0.049], t2 = [-0.025, 0.084, 0.054]; return smin(v, Math.min(smin(cone(q, t0, t1, 0.015, 0.0112), 1, 0.001), cone(q, t1, t2, 0.0112, 0.0088)), 0.007) * hs;
  };
  // ---------- joints that show in the gaps (part 1 = a shade darker) ----------
  const jw = w(1, 0.86), elbow = (p) => sph(p, E, 0.037 * jw), wrist = (p) => sph(p, W, 0.0235 * jw), hipBall = (p) => sph(p, [Hp[0] + 0.004, Hp[1] - 0.008, 0.002], w(0.074, 0.064)), shBall = (p) => sph(p, S, 0.042 * jw), ankle = (p) => sph(p, [A[0], A[1] + 0.03, A[2] - 0.004], 0.031 * jw);
  const armPin = (p) => sph(p, mad(S, sub(E, S), 0.2), 0.034 * jw);
  const B = (c, r, up = r) => [[c[0] - r, c[1] - up, c[2] - r], [c[0] + r, c[1] + up, c[2] + r]], aL = BONE.arm[0], lL = BONE.leg[0];
  // name, shape, box, grid, bone on the left side (or centre), part, mirrored?
  return [
    [chest, [[-0.24, Y0 + 0.18, -0.16], [0.24, SY + 0.08, 0.17]], 0.0105, 2, 0], [waist, [[-0.18, Y0 + 0.0, -0.13], [0.18, Y0 + 0.34, 0.13]], 0.0121, 1, 0], [pelvis, [[-0.2, Y0 - 0.16, -0.17], [0.2, Y0 + 0.14, 0.14]], 0.0105, 0, 0],
    [neck, B([0, SY + 0.07, 0], 0.1215, 0.16), 0.0111, 3, 0], [head, [[-0.11, EY - 0.12, -0.13], [0.11, EY + 0.16, 0.14]], 0.0073, 4, 0],
    ...[[shoulder, B([S[0] + 0.03, S[1] - 0.03, 0], 0.11), 0.0096, aL, 0], [uarm, [[S[0] - 0.05, E[1] - 0.04, -0.07], [E[0] + 0.07, S[1] + 0.05, 0.07]], 0.0105, aL + 1, 0], [elbow, B(E, 0.045), 0.0094, aL + 1, 1],
      [farm, [[E[0] - 0.06, W[1] - 0.04, -0.07], [W[0] + 0.06, E[1] + 0.05, 0.07]], 0.0097, aL + 2, 0], [wrist, B(W, 0.032), 0.0078, aL + 3, 1], [hand, [[W[0] - 0.08, W[1] - 0.2, -0.065], [W[0] + 0.19, W[1] + 0.05, 0.085]], 0.0058, aL + 4, 0],
      [hipBall, B(Hp, 0.1), 0.0156, lL + 1, 1], [thigh, [[-0.01, K[1] - 0.02, -0.12], [Hp[0] + 0.14, Hp[1] + 0.12, 0.12]], 0.0119, lL + 1, 0], [knee, B(K, 0.075), 0.0099, lL + 2, 1],
      [shin, [[K[0] - 0.08, A[1] + 0.01, -0.1], [A[0] + 0.08, K[1] + 0.01, 0.08]], 0.0111, lL + 2, 0], [ankle, B([A[0], A[1] + 0.03, A[2]], 0.045), 0.0097, lL + 3, 1], [foot, [[A[0] - 0.07, -0.02, -0.1], [A[0] + 0.07, 0.15, 0.22]], 0.0097, lL + 3, 0],
    ].map((x) => [...x, 1]),
  ];
}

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


for (const [file, build] of [['figure-m', 0], ['figure-f', 1]]) {
  const PO = [], NO = [], BI = [], IX = [], ID = [];
  for (const [f, [lo, hi], h, bone, part, both] of figure(build)) {
    const g = mesh(f, lo, hi, h);
    for (const mir of both ? [1, -1] : [1]) {
      const base = PO.length / 3, b = mir < 0 ? bone + (bone < BONE.leg[0] ? 5 : 4) : bone;
      for (const p of g.pos) { const n = norm(grad(f, p, 0.0006)); PO.push(p[0] * mir, p[1], p[2]); NO.push(n[0] * mir, n[1], n[2]); ID.push(part); BI.push(b); }
      for (let i = 0; i < g.tri.length; i += 3) { const [a, c, d] = [g.tri[i], g.tri[i + 1], g.tri[i + 2]]; IX.push(base + a, base + (mir > 0 ? c : d), base + (mir > 0 ? d : c)); }
    }
  }
  const nv = PO.length / 3, ni = IX.length; if (nv > 65535) throw new Error(`too many vertices: ${nv}`);
  // layout: [nv, ni] uint32 | position int16 x4 (1/16000 m) | normal int8 x3 + part | bone u8 (padded to 4) | index u16
  const pad = (4 - (nv % 4)) % 4, buf = Buffer.alloc(8 + nv * 12 + nv + pad + ni * 2); let o = 8; buf.writeUInt32LE(nv, 0); buf.writeUInt32LE(ni, 4);
  for (let i = 0; i < nv; i++) { for (let k = 0; k < 3; k++) { buf.writeInt16LE(Math.round(PO[i * 3 + k] * 16000), o); o += 2; } o += 2; }
  for (let i = 0; i < nv; i++) { for (let k = 0; k < 3; k++) buf.writeInt8(Math.round(clamp(NO[i * 3 + k], -1, 1) * 127), o++); buf.writeInt8(ID[i], o++); }
  for (const x of BI) buf.writeUInt8(x, o++); o += pad;
  for (const x of IX) { buf.writeUInt16LE(x, o); o += 2; }
  writeFileSync(new URL(`../assets/${file}.bin`, import.meta.url), buf); console.log(file, { nv, tris: ni / 3, kb: Math.round(buf.length / 1024) });
}
