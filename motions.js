// motions.js — built-in example movements, posed by hand with inverse kinematics.
// They exist so you can try Reform without a video. They are illustrations, not coaching data.
import { V, SEG, fk, ik2, clearBody } from './human.js';
const rad = Math.PI / 180, yawV = (d) => [Math.sin(d * rad), 0, Math.cos(d * rad)], yawX = (d) => [Math.cos(d * rad), 0, -Math.sin(d * rad)];
// h hips · py/sy hip + shoulder turn (+ = own left) · ln forward lean · sd side lean · L/R hands
// fL/fR feet [x, height, z, turn] · c club direction · g gaze [x,y,z]
const base = { ly: 1, h: [0, 0.915, 0], py: 0, sy: 0, ln: 4, sd: 0, L: [0.24, 0.9, 0.12], R: [-0.24, 0.9, 0.12], fL: [0.13, 0, 0, 10], fR: [-0.13, 0, 0, -10], g: [0, 1.45, 3], c: [0, -1, 0] };
const seq = (first, ...ks) => { let p = { ...base, ...first }; const out = [p]; for (const k of ks) { p = { ...p, ...k }; out.push(p); } return out; };
const mirrorSum = (k, d) => ({ ...k, ...Object.fromEntries(Object.entries(d).map(([q, v]) => [q, Array.isArray(v) ? k[q].map((x, i) => x + v[i]) : k[q] + v])) });

const golfFeet = { ly: 0, fL: [0.23, 0, 0, 14], fR: [-0.23, 0, 0, -6], g: [0.02, 0, 0.75] };
export const MOTIONS = {
  golf: { prop: 'club', len: 3.0, ref: seq(
    { t: 0, ...golfFeet, h: [0, 0.86, -0.1], ln: 34, L: [0.02, 0.77, 0.32], R: [-0.02, 0.73, 0.33], c: [0, -0.8, 0.6] },
    { t: 0.35 }, { t: 0.75, py: -18, sy: -45, L: [-0.36, 0.92, 0.3], R: [-0.4, 0.9, 0.27], c: [-0.8, 0.35, 0.2] },
    { t: 1.15, py: -42, sy: -90, h: [-0.03, 0.86, -0.1], L: [-0.36, 1.46, 0.02], R: [-0.4, 1.47, -0.03], c: [0.8, 0.2, 0.35] },
    { t: 1.32, py: -8, sy: -55, h: [0.05, 0.85, -0.1], L: [-0.32, 1.08, 0.26], R: [-0.36, 1.07, 0.22], c: [-0.5, 0.75, -0.2] },
    { t: 1.46, py: 35, sy: 8, h: [0.09, 0.87, -0.09], L: [0.1, 0.78, 0.31], R: [0.07, 0.74, 0.32], c: [0.05, -0.8, 0.6], fR: [-0.21, 0.03, 0.02, 8] },
    { t: 1.62, py: 62, sy: 48, ln: 28, L: [0.52, 1.02, 0.28], R: [0.5, 1.0, 0.3], c: [0.8, 0.3, 0.2], fR: [-0.18, 0.08, 0.04, 26] },
    { t: 2.0, py: 88, sy: 112, ln: 4, h: [0.15, 0.905, -0.02], L: [0.4, 1.52, -0.16], R: [0.44, 1.52, -0.1], c: [-0.75, -0.35, -0.5], fR: [-0.13, 0.15, 0.06, 55], g: [3, 1.4, 0.4] }, { t: 2.5 }),
    fault: (k, u) => mirrorSum(k, { ln: 6 + 8 * u, sy: k.sy < -30 ? 30 : 0, h: [0, 0.035, 0], R: k.t > 1 && k.t < 1.4 ? [0.02, -0.12, 0.12] : [0, 0, 0], L: k.t > 1 && k.t < 1.4 ? [0.05, -0.16, 0.1] : [0, 0, 0] }) },
  bowling: { len: 3.0, ref: seq(
    { t: 0, R: [-0.12, 1.12, 0.3], L: [0.06, 1.1, 0.3], ln: 10, fL: [0.1, 0, 0, 0], fR: [-0.1, 0, 0, 0], g: [0, 0.4, 5] },
    { t: 0.4 }, { t: 0.8, h: [0, 0.87, 0.25], fR: [-0.1, 0.02, 0.5, 0], R: [-0.22, 0.75, 0.62], L: [0.25, 1.05, 0.5], ln: 16 },
    { t: 1.25, h: [0, 0.84, 0.62], ln: 34, sy: -14, fL: [0.06, 0.05, 0.75, 0], fR: [-0.1, 0.03, 0.42, 0], R: [-0.26, 1.12, 0.1], L: [0.55, 1.1, 0.75] },
    { t: 1.6, h: [0.02, 0.62, 0.95], ln: 46, sy: 0, fL: [0.03, 0, 1.3, 0], fR: [0.12, 0.14, 0.25, 0], R: [-0.2, 0.38, 1.15], L: [0.62, 0.85, 0.95] },
    { t: 1.9, h: [0.02, 0.63, 1.0], ln: 38, sy: 10, R: [-0.12, 1.3, 1.6], L: [0.6, 0.8, 0.8], fR: [0.2, 0.18, 0.2, 0] }, { t: 2.5 }),
    fault: (k) => mirrorSum(k, { ln: -16, h: [0, k.h[1] < 0.8 ? 0.1 : 0, 0], R: k.t === 1.25 ? [-0.14, -0.2, 0.1] : [0, 0, 0] }) },
  badminton: { prop: 'racket', len: 2.6, ref: seq(
    { t: 0, h: [0, 0.84, 0], ln: 14, L: [0.3, 1.1, 0.35], R: [-0.28, 1.15, 0.38], fL: [0.24, 0.01, 0, 12], fR: [-0.24, 0.01, 0, -12], g: [0, 2, 2] },
    { t: 0.6, h: [-0.04, 0.85, -0.08], py: -55, sy: -75, ln: -6, L: [0.2, 1.75, 0.4], R: [-0.42, 1.45, -0.12], fR: [-0.16, 0, -0.3, -70], fL: [0.12, 0, 0.12, 0] },
    { t: 0.9, sy: -68, R: [-0.4, 1.5, -0.2] },
    { t: 1.05, py: -10, sy: -20, h: [0, 0.98, 0.05], ln: 0, R: [-0.3, 1.66, -0.1], L: [0.32, 1.35, 0.3], fL: [0.14, 0.1, 0.02, 0], fR: [-0.12, 0.12, -0.16, -30] },
    { t: 1.15, py: 12, sy: 20, h: [0, 1.02, 0.1], ln: 10, R: [-0.16, 2.06, 0.34], L: [0.28, 1.1, 0.16], fL: [0.13, 0.14, 0, 0], fR: [-0.1, 0.16, -0.1, -10] },
    { t: 1.4, py: 25, sy: 48, h: [0, 0.86, 0.18], ln: 30, R: [0.26, 0.92, 0.55], L: [0.3, 1.05, 0.0], fL: [0.15, 0, -0.1, 0], fR: [-0.1, 0, 0.36, 0] }, { t: 2.0, sy: 20, ln: 16, R: [-0.1, 1.05, 0.55] }),
    fault: (k) => mirrorSum(k, { sy: k.sy < -30 ? 38 : 0, R: k.t > 0.5 && k.t < 1.3 ? [0.02, -0.24, 0.12] : [0, 0, 0] }) },
  tennis: { prop: 'racket', len: 2.6, ref: seq(
    { t: 0, h: [0, 0.83, 0], ln: 14, L: [0.1, 1.08, 0.42], R: [-0.12, 1.02, 0.4], fL: [0.26, 0, 0, 12], fR: [-0.26, 0, 0, -12], g: [0, 1, 3] },
    { t: 0.65, py: -50, sy: -88, ln: 6, L: [0.02, 1.2, 0.5], R: [-0.52, 1.25, -0.2], fL: [0.16, 0, 0.26, -20], fR: [-0.26, 0, -0.12, -70] },
    { t: 0.95, py: -25, sy: -55, h: [0.0, 0.8, 0.04], R: [-0.6, 0.82, -0.02] },
    { t: 1.12, py: 15, sy: 5, h: [0.02, 0.86, 0.1], R: [-0.48, 1.02, 0.52], L: [0.3, 1.2, 0.3], fR: [-0.24, 0.05, -0.1, -20] },
    { t: 1.4, py: 45, sy: 65, h: [0.03, 0.89, 0.12], R: [0.3, 1.5, 0.35], L: [0.2, 1.35, 0.2], fR: [-0.2, 0.12, -0.08, 10] }, { t: 2.0 }),
    fault: (k) => mirrorSum(k, { sy: k.sy < -30 ? 40 : 0, h: [0, 0.05, 0], R: k.t > 1 && k.t < 1.3 ? [0.16, 0.08, -0.24] : [0, 0, 0] }) },
  basketball: { len: 2.6, ref: seq(
    { t: 0, L: [0.08, 1.12, 0.36], R: [-0.1, 1.1, 0.34], g: [0, 2.2, 3], fL: [0.14, 0, -0.04, 0], fR: [-0.14, 0, 0.05, 0] },
    { t: 0.5, h: [0, 0.76, -0.1], ln: 20, L: [0.06, 1.0, 0.36], R: [-0.1, 0.98, 0.34] },
    { t: 0.85, h: [0, 0.9, 0], ln: 4, L: [0.05, 1.62, 0.26], R: [-0.12, 1.56, 0.22], fL: [0.14, 0.03, -0.04, 0], fR: [-0.14, 0.03, 0.05, 0] },
    { t: 1.08, h: [0, 1.06, 0.03], ln: -1, L: [0.12, 1.86, 0.28], R: [-0.13, 2.12, 0.3], fL: [0.13, 0.17, -0.06, 0], fR: [-0.13, 0.17, 0.03, 0] },
    { t: 1.3, h: [0, 0.93, 0.05], L: [0.16, 1.7, 0.3], R: [-0.12, 1.94, 0.36], fL: [0.14, 0.03, 0, 0], fR: [-0.14, 0.03, 0.08, 0] },
    { t: 1.55, h: [0, 0.87, 0.02], ln: 8, L: [0.2, 1.4, 0.34], R: [-0.12, 1.75, 0.42], fL: [0.14, 0, 0, 0], fR: [-0.14, 0, 0.08, 0] }, { t: 2.0 }),
    fault: (k) => mirrorSum(k, { h: [0, k.h[1] < 0.8 ? 0.11 : 0, 0], R: k.t > 0.6 && k.t < 1.4 ? [-0.2, -0.16, 0.08] : [0, 0, 0] }) },
  football: { len: 2.6, ref: seq(
    { t: 0, h: [0, 0.9, -0.5], fL: [0.1, 0, -0.45, 0], fR: [-0.1, 0, -0.6, 0], g: [0, 0.3, 1.5] },
    { t: 0.4, h: [0.02, 0.88, -0.2], ln: 8, fL: [0.12, 0.16, -0.05, 0], fR: [-0.12, 0.04, -0.5, 0], L: [0.45, 1.05, -0.2], R: [-0.4, 1.0, -0.1] },
    { t: 0.62, h: [0.04, 0.84, -0.02], ln: 6, sd: 8, py: -22, sy: 6, fL: [0.16, 0, 0.12, 0], fR: [-0.2, 0.52, -0.62, 0], L: [0.6, 1.35, 0.22], R: [-0.5, 1.05, -0.35] },
    { t: 0.8, h: [0.05, 0.86, 0.06], ln: 14, py: 12, sy: -8, fR: [-0.02, 0.04, 0.38, 0], L: [0.55, 1.15, 0.1], R: [-0.45, 1.05, -0.1] },
    { t: 1.05, h: [0.05, 0.9, 0.14], ln: 6, py: 24, sy: -18, fR: [0.08, 0.72, 0.8, 0], L: [0.4, 1.15, 0.35], R: [-0.5, 1.15, -0.3], fL: [0.16, 0.05, 0.12, 0] },
    { t: 1.5, h: [0.03, 0.9, 0.24], ln: 4, py: 4, sy: 0, sd: 0, fR: [-0.1, 0, 0.42, 0], fL: [0.14, 0, 0.12, 0], L: [0.32, 0.98, 0.35], R: [-0.32, 0.98, 0.35] }, { t: 2.1 }),
    fault: (k) => mirrorSum(k, { ln: -16, fR: k.t === 0.62 ? [0, -0.26, 0.24] : k.t === 1.05 ? [0, -0.3, -0.12] : [0, 0, 0] }) },
  squat: { len: 3.2, ref: seq(
    { t: 0, h: [0, 0.905, 0], L: [0.12, 1.36, 0.5], R: [-0.12, 1.36, 0.5], fL: [0.21, 0, 0, 20], fR: [-0.21, 0, 0, -20], g: [0, 1.2, 3] },
    { t: 0.3 }, { t: 1.3, h: [0, 0.47, -0.2], ln: 38, L: [0.12, 0.92, 0.54], R: [-0.12, 0.92, 0.54] }, { t: 1.55 },
    { t: 2.4, h: [0, 0.905, 0], ln: 4, L: [0.12, 1.36, 0.5], R: [-0.12, 1.36, 0.5] }, { t: 2.8 }),
    fault: (k) => mirrorSum(k, k.h[1] < 0.7 ? { h: [0, 0.14, -0.06], ln: 16, L: [0, -0.04, 0], R: [0, -0.04, 0] } : { ln: 3 }) },
  running: { len: 1.44, ref: (() => {
    const out = []; for (let i = 0; i <= 16; i++) { const a = (i / 8) * Math.PI * 2, leg = (q) => { const s = Math.sin(q), c = Math.cos(q); return [0, Math.max(0, c) * 0.42 + Math.max(0, -s) * 0.1, s * 0.42 + 0.02 - Math.max(0, c) * 0.1]; };
      const l = leg(a), r = leg(a + Math.PI), sw = Math.sin(a); out.push({ ...base, t: i * 0.09, h: [0, 0.9 + 0.035 * Math.cos(2 * a + 0.6), 0], ln: 10, py: -8 * sw, sy: 14 * sw, fL: [0.06, l[1], l[2], 0], fR: [-0.06, r[1], r[2], 0], L: [0.2, 1.14 - 0.14 * sw, 0.12 - 0.3 * sw], R: [-0.2, 1.14 + 0.14 * sw, 0.12 + 0.3 * sw], g: [0, 1.5, 5] }); } return out; })(),
    fault: (k) => mirrorSum(k, { ln: 14, L: [0, 0.1, 0.1], R: [0, 0.1, 0.1] }) },
  dance: { len: 4.0, ref: seq(
    { t: 0, h: [0, 0.89, 0], fL: [0.2, 0, 0, 15], fR: [-0.2, 0, 0, -15] },
    { t: 0.5, h: [0.13, 0.84, 0], sd: -8, sy: 18, py: 8, L: [0.62, 1.42, 0.1], R: [-0.1, 1.3, 0.34], fR: [-0.24, 0.05, 0, -20] },
    { t: 1.0, h: [-0.13, 0.84, 0], sd: 8, sy: -18, py: -8, R: [-0.62, 1.42, 0.1], L: [0.1, 1.3, 0.34], fL: [0.24, 0.05, 0, 20], fR: [-0.2, 0, 0, -15] },
    { t: 1.5, h: [0, 0.76, -0.04], sd: 0, sy: 0, py: 0, ln: 16, L: [0.3, 1.0, 0.36], R: [-0.3, 1.0, 0.36], fL: [0.2, 0, 0, 15] },
    { t: 2.0, h: [0, 0.905, 0], ln: 0, L: [0.3, 1.94, 0.06], R: [-0.3, 1.94, 0.06] },
    { t: 2.5, h: [0.1, 0.85, 0], sd: -10, py: 20, sy: 38, L: [0.5, 1.1, -0.2], R: [0.16, 1.45, 0.42], fR: [-0.22, 0.09, 0.02, 10] },
    { t: 3.0, h: [-0.1, 0.85, 0], sd: 10, py: -20, sy: -38, R: [-0.5, 1.1, -0.2], L: [-0.16, 1.45, 0.42], fR: [-0.2, 0, 0, -15], fL: [0.22, 0.09, 0.02, -10] },
    { t: 3.5, h: [0, 0.89, 0], sd: 0, py: 0, sy: 0, ln: 4, L: [0.24, 0.9, 0.12], R: [-0.24, 0.9, 0.12], fL: [0.2, 0, 0, 15] }),
    fault: (k) => mirrorSum(k, { L: k.L[1] > 1.35 ? [-0.05, -0.28, 0.1] : [0, 0, 0], h: [0, 0.03, 0] }) },
};
MOTIONS.other = MOTIONS.dance;

export function solve(k) {
  // ly: a golfer keeps tilting toward the ball while the hips turn
  const X = yawX(k.py), F = yawV(k.ly * k.py), l = k.ln * rad, s = k.sd * rad;
  const spine = V.norm(V.add(V.add([0, Math.cos(l) * Math.cos(s), 0], V.mul(F, Math.sin(l))), V.mul(X, Math.sin(s))));
  const sx0 = yawX(k.sy), shX = V.norm(V.mad(sx0, spine, -V.dot(sx0, spine))), sF = V.cross(shX, spine), shM = V.mad(k.h, spine, SEG.torso);
  const D = { hipX: X, shX, spine, uarm: [], farm: [], hand: [], handW: [], thigh: [], shank: [], foot: [] };
  [[k.L, 1, k.fL], [k.R, -1, k.fR]].forEach(([hand, sg, ft], i) => {
    const sh = V.mad(shM, shX, sg * SEG.shHalf), pole = V.add(V.add(V.mul(spine, -0.8), V.mul(shX, sg * 0.55)), V.mul(sF, -0.45)), a = ik2(sh, hand, SEG.uarm, SEG.farm, pole);
    D.uarm[i] = V.norm(V.sub(a.mid, sh)); D.farm[i] = V.norm(V.sub(a.end, a.mid)); D.hand[i] = D.farm[i];
    D.handW[i] = V.norm(V.add(V.mul(sF, 0.5), V.mul(spine, 0.6)));
    const hip = V.mad(k.h, X, sg * SEG.hipHalf), fy = yawV(ft[3]), up = Math.min(0.9, ft[1] * 3.2), an = [ft[0], 0.068 + ft[1], ft[2]], b = ik2(hip, an, SEG.thigh, SEG.shank, V.add(fy, [0, 0.15, 0]));
    D.thigh[i] = V.norm(V.sub(b.mid, hip)); D.shank[i] = V.norm(V.sub(b.end, b.mid)); D.foot[i] = V.norm([fy[0] * Math.cos(up), -Math.sin(up), fy[2] * Math.cos(up)]);
  });
  const look = V.norm(V.sub(k.g, V.mad(shM, spine, 0.2))), hz = V.norm(V.add(V.mul(look, 0.8), V.mul(sF, 0.35)));
  D.headZ = hz; D.headX = V.norm(V.cross([0, 1, 0], hz), shX); D.neck = V.norm(V.add(spine, [0, 0.8, 0]));
  return fk(clearBody(D, k.h), k.h);
}
const mixKey = (ks, t) => {
  let i = 0; while (i < ks.length - 2 && t > ks[i + 1].t) i++;
  const a = ks[Math.max(0, i - 1)], b = ks[i], c = ks[i + 1], d = ks[Math.min(ks.length - 1, i + 2)], u = Math.max(0, Math.min(1, (t - b.t) / (c.t - b.t))), h = c.t - b.t;
  const f = (pa, pb, pc, pd) => { // time-aware cubic: no overshoot when a pose is held
    let m0 = c.t > a.t ? (pc - pa) / (c.t - a.t) : 0, m1 = d.t > b.t ? (pd - pb) / (d.t - b.t) : 0;
    if ((pc - pb) * (pb - pa) <= 0) m0 = 0; if ((pd - pc) * (pc - pb) <= 0) m1 = 0;
    const u2 = u * u, u3 = u2 * u; return pb * (2 * u3 - 3 * u2 + 1) + m0 * h * (u3 - 2 * u2 + u) + pc * (3 * u2 - 2 * u3) + m1 * h * (u3 - u2);
  };
  const o = {}; for (const q of Object.keys(b)) o[q] = Array.isArray(b[q]) ? b[q].map((_, j) => f(a[q][j], b[q][j], c[q][j], d[q][j])) : f(a[q], b[q], c[q], d[q]);
  return o;
};
const faulty = (m) => m.ref.map((k) => m.fault(k, k.t / m.len));
// pose of an example at time t (loops, easing back to the start)
export function motionAt(sport, t, who = 'ref') {
  const m = MOTIONS[sport] || MOTIONS.other, ks = who === 'ref' ? m.ref : (m._bad ??= faulty(m)), end = ks.at(-1).t, T = Math.max(m.len, end);
  t = ((t % T) + T) % T;
  const k = t <= end || T === end ? mixKey(ks, t) : mixKey([{ ...ks.at(-1), t: 0 }, { ...ks[0], t: 1 }], (t - end) / (T - end));
  return { P: solve(k), club: m.prop === 'club' ? { from: V.mid(k.L, k.R), dir: V.norm(k.c) } : null, prop: m.prop };
}
export const motionLength = (sport) => { const m = MOTIONS[sport] || MOTIONS.other; return Math.max(m.len, m.ref.at(-1).t); };
// a ready-made "capture" for the results screen
export function motionBody(sport, who, slow = 1) {
  const m = MOTIONS[sport] || MOTIONS.other, fps = 30, n = Math.ceil(m.ref.at(-1).t * slow * fps), frames = [], root = [];
  for (let i = 0; i < n; i++) { const P = motionAt(sport, i / fps / slow, who).P, h = [0, 1, 2].map((c) => (P[69 + c] + P[72 + c]) / 2); for (let k = 0; k < 33; k++) for (let c = 0; c < 3; c++) P[k * 3 + c] -= h[c]; frames.push(P); root.push(h); }
  return { n, fps, frames, root, H: SEG.torso + SEG.thigh + SEG.shank, mirror: false, valid: true, seen: 1 };
}
