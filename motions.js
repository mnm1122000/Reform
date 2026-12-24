// motions.js — built-in example movements, posed by hand with inverse kinematics.
// They exist so you can try Reform without a video. They are illustrations, not coaching data.
import { V, SEG, fk, ik2, clearBody, handFor, handleOffset, HAND, axisRot, apply } from './human.js';
const rad = Math.PI / 180, yawV = (d) => [Math.sin(d * rad), 0, Math.cos(d * rad)], yawX = (d) => [Math.cos(d * rad), 0, -Math.sin(d * rad)];
// h hips · py/sy hip + shoulder turn (+ = own left) · ln forward lean · sd side lean · L/R hands
// fL/fR feet [x, height, z, turn] · c club direction · g gaze [x,y,z]
const base = { ly: 1, h: [0, 0.915, 0], py: 0, sy: 0, ln: 4, sd: 0, L: [0.24, 0.9, 0.12], R: [-0.24, 0.9, 0.12], fL: [0.13, 0, 0, 10], fR: [-0.13, 0, 0, -10], g: [0, 1.45, 3], c: [0, -1, 0] };
const seq = (first, ...ks) => { let p = { ...base, ...first }; const out = [p]; for (const k of ks) { p = { ...p, ...k }; out.push(p); } for (let i = out.length - 2; i >= 0; i--) out[i] = { ...out[i + 1], ...out[i] }; return out; }; // anything set later also holds before
const mirrorSum = (k, d) => ({ ...k, ...Object.fromEntries(Object.entries(d).map(([q, v]) => [q, k[q] == null ? k[q] : Array.isArray(v) ? k[q].map((x, i) => x + v[i]) : k[q] + v])) });

const golfFeet = { ly: 0, fL: [0.23, 0, 0, 14], fR: [-0.23, 0, 0, -6], g: [0.02, 0, 0.75] };
const HANDS_ON = { hands: ['ball', 'ball'] };
export const MOTIONS = {
  // G = middle of the grip, c = from the hands to the club head
  golf: { hold: { hands: ['grip', 'grip'], prop: 'club' }, ref: seq(
    { t: 0, hit: 1, ...golfFeet, h: [0, 0.86, -0.1], ln: 34, G: [0.0, 0.665, 0.4], c: [0.01, -0.78, 0.6], n: [1, 0, 0], L: null, R: null, oL: [0.3, -0.8, -0.5], oR: [0.3, -0.9, -0.3] },
    { t: 0.35 }, { t: 0.62, hit: 0, py: -14, sy: -38, G: [-0.3, 0.8, 0.36], c: [-0.95, -0.1, 0.25], n: [0, 0.3, 1] },
    { t: 0.88, py: -32, sy: -72, h: [-0.02, 0.86, -0.1], G: [-0.46, 1.16, 0.24], c: [-0.35, 0.9, -0.15], n: [0.3, 0.2, 1] },
    { t: 1.15, py: -42, sy: -90, h: [-0.03, 0.86, -0.1], G: [-0.36, 1.52, 0.0], c: [0.75, 0.5, -0.1], n: [0.2, 0.7, 0.7] },
    { t: 1.32, py: -5, sy: -52, h: [0.05, 0.85, -0.1], G: [-0.4, 1.08, 0.24], c: [-0.45, 0.8, -0.3], n: [0.3, 0.4, 0.8] },
    { t: 1.47, hit: 1, py: 38, sy: 6, h: [0.09, 0.87, -0.09], G: [0.08, 0.675, 0.4], c: [-0.03, -0.79, 0.6], n: [1, 0, 0], fR: [-0.21, 0.03, 0.02, 8] },
    { t: 1.61, hit: 0, py: 58, sy: 40, ln: 30, G: [0.47, 0.9, 0.34], c: [0.92, -0.05, 0.3], n: [0, 0.3, -1], fR: [-0.18, 0.08, 0.04, 26] },
    { t: 1.77, py: 76, sy: 78, ln: 18, h: [0.13, 0.89, -0.05], G: [0.55, 1.3, 0.06], c: [0.2, 0.9, -0.1], n: [-0.4, 0.2, -1], fR: [-0.15, 0.12, 0.05, 42], g: [2, 1, 0.6] },
    { t: 2.05, py: 88, sy: 108, ln: 4, h: [0.15, 0.905, -0.02], G: [0.36, 1.62, -0.2], c: [-0.75, -0.25, 0.45], n: [-0.3, 0.8, -0.5], fR: [-0.13, 0.15, 0.06, 55], g: [3, 1.4, 0.4] }, { t: 2.5 }), len: 3.5, back: [{ u: 0.35, py: 50, sy: 50, ln: 12, h: [0.08, 0.89, -0.05], G: [0.36, 1.2, 0.36], c: [0.35, 0.85, 0.4], n: [-0.4, 0, 0.6], fR: [-0.18, 0.06, 0.03, 20], g: [1.5, 1.2, 1.5] }, { u: 0.65, py: 12, sy: 10, ln: 24, h: [0.02, 0.88, -0.08], G: [0.12, 0.92, 0.46], c: [0.1, 0.1, 1], n: [1, 0, 0], fR: [-0.22, 0, 0, 0], g: [0.3, 0.4, 1.2] }],
    fault: (k, u) => mirrorSum(k, { ln: 6 + 8 * u, sy: k.sy < -30 ? 28 : 0, h: [0, 0.035, 0], G: k.t > 0.7 && k.t < 1.4 ? [0.04, -0.12, 0.1] : [0, 0, 0] }) },
  bowling: { ball: { kind: 'bowling', until: 1.62, v: [0.1, 0, 3.4], floor: true }, hold: { hands: ['relax', 'ball'] }, len: 3.0, ref: seq(
    { t: 0, R: [-0.13, 1.0, 0.26], L: [0.05, 1.04, 0.24], qR: [0, 1, 0.1], hR: [0.1, 0.1, 1], qL: [-0.6, 0.7, 0], hL: [-0.1, 0.4, 0.9], ln: 10, fL: [0.1, 0, 0, 0], fR: [-0.1, 0, 0, 0], g: [0, 0.4, 5] },
    { t: 0.4 }, { t: 0.8, h: [0, 0.87, 0.25], fR: [-0.1, 0.02, 0.5, 0], R: [-0.24, 0.72, 0.56], qR: [0.1, 0.9, 0.4], hR: [0, -0.5, 0.8], L: [0.25, 1.05, 0.5], qL: [0, -1, 0], hL: [0.4, 0, 0.8], ln: 16 },
    { t: 1.25, h: [0, 0.84, 0.62], ln: 34, sy: -14, fL: [0.06, 0.05, 0.75, 0], fR: [-0.1, 0.03, 0.42, 0], R: [-0.27, 1.05, 0.12], qR: [0, -0.8, 0.5], hR: [0, 0.1, -1], L: [0.55, 1.1, 0.75], hL: [1, 0, 0.2] },
    { t: 1.6, h: [0.02, 0.62, 0.95], ln: 46, sy: 0, fL: [0.03, 0, 1.3, 0], fR: [0.12, 0.14, 0.25, 0], R: [-0.2, 0.4, 1.12], qR: [0.1, 0.2, 1], hR: [0, -1, 0.15], L: [0.62, 0.85, 0.95] },
    { t: 1.9, h: [0.02, 0.63, 1.0], ln: 38, sy: 10, R: [-0.12, 1.3, 1.6], qR: [0.6, 0, -0.8], hR: [0, 1, 0.3], L: [0.6, 0.8, 0.8], fR: [0.2, 0.18, 0.2, 0] }, { t: 2.5 }),
    fault: (k) => mirrorSum(k, { ln: -16, h: [0, k.h[1] < 0.8 ? 0.1 : 0, 0], R: k.t === 1.25 ? [-0.14, -0.2, 0.1] : [0, 0, 0] }) },
  // c = from the hand to the racket head, p = the way the palm (and strings) face
  badminton: { hold: { hands: ['relax', 'grip'], prop: 'racket', arm: 1 }, len: 2.6, ref: seq(
    { t: 0, h: [0, 0.84, 0], ln: 14, L: [0.3, 1.12, 0.35], R: [-0.28, 1.08, 0.4], c: [0.05, 0.85, 0.4], p: [1, 0, 0.2], oR: [0.55, -0.8, -0.45], fL: [0.24, 0.01, 0, 12], fR: [-0.24, 0.01, 0, -12], g: [0, 2, 2] },
    { t: 0.6, h: [-0.04, 0.85, -0.08], py: -55, sy: -72, ln: -6, L: [0.2, 1.75, 0.38], R: [-0.36, 1.6, -0.3], c: [-0.1, 0.95, 0.1], p: [0.2, 0, 1], oR: [1, -0.5, -0.3], fR: [-0.16, 0, -0.3, -70], fL: [0.12, 0, 0.12, 0] },
    { t: 0.85, sy: -64, L: [0.24, 1.72, 0.4], R: [-0.38, 1.62, -0.3], c: [-0.15, 0.95, -0.1] },
    { t: 1.02, py: -10, sy: -22, h: [0, 0.96, 0.04], ln: 0, R: [-0.34, 1.72, -0.12], c: [0.1, -0.35, -0.9], p: [0.6, 0.6, -0.2], oR: [0.9, 0.2, 0.3], L: [0.32, 1.4, 0.3], fL: [0.14, 0.1, 0.02, 0], fR: [-0.12, 0.12, -0.16, -30] },
    { t: 1.15, hit: 1, py: 12, sy: 18, h: [0, 1.02, 0.1], ln: 8, R: [-0.24, 2.05, 0.28], c: [0.1, 0.92, 0.3], p: [0, -0.3, 1], oR: [1, 0, 0.1], L: [0.3, 1.18, 0.2], fL: [0.13, 0.14, 0, 0], fR: [-0.1, 0.16, -0.1, -10] },
    { t: 1.28, hit: 0, py: 18, sy: 32, h: [0, 0.95, 0.14], ln: 20, R: [-0.1, 1.62, 0.64], c: [0.15, -0.3, 0.9], p: [0.2, -0.9, -0.3], oR: [0.9, -0.3, 0] },
    { t: 1.5, py: 25, sy: 46, h: [0, 0.86, 0.18], ln: 28, R: [0.2, 0.98, 0.56], c: [0.6, -0.7, 0.1], p: [0.3, 0.2, -1], oR: [0.7, -0.6, 0.2], L: [0.36, 1.1, 0.02], fL: [0.15, 0, -0.1, 0], fR: [-0.1, 0, 0.36, 0] }, { t: 2.1, sy: 16, ln: 14, R: [-0.24, 1.08, 0.56], c: [0.05, 0.85, 0.4], p: [1, 0, 0.2], oR: [0.55, -0.8, -0.45], L: [0.34, 1.12, 0.4] }),
    // the usual beginner smash: chest stays square, elbow low, shuttle hit too low
    fault: (k) => mirrorSum(k, { sy: k.sy < -30 ? 34 : 0, py: k.py < -30 ? 25 : 0, R: k.t > 0.5 && k.t < 0.95 ? [-0.08, -0.32, 0.2] : k.t > 0.95 && k.t < 1.2 ? [-0.12, -0.34, 0.1] : [0, 0, 0] }) },
  tennis: { hold: { hands: ['relax', 'grip'], prop: 'tennis', arm: 1 }, len: 2.6, ref: seq(
    { t: 0, h: [0, 0.83, 0], ln: 14, L: [0.16, 1.14, 0.42], R: [-0.16, 1.0, 0.4], c: [0.35, 0.8, 0.45], p: [1, 0, -0.2], oR: [0.55, -0.8, -0.45], fL: [0.26, 0, 0, 12], fR: [-0.26, 0, 0, -12], g: [0, 1, 3] },
    { t: 0.6, py: -50, sy: -85, ln: 6, L: [-0.02, 1.2, 0.5], R: [-0.46, 1.28, -0.28], c: [-0.35, 0.85, -0.3], p: [-0.6, -0.1, 0.7], oR: [0.9, -0.5, -0.4], fL: [0.16, 0, 0.26, -20], fR: [-0.26, 0, -0.12, -70] },
    { t: 0.93, py: -25, sy: -55, h: [0.0, 0.8, 0.04], R: [-0.58, 0.88, -0.14], c: [-0.45, -0.3, -0.8], p: [-0.8, -0.3, 0.5], oR: [0.6, -0.8, -0.3] },
    { t: 1.12, hit: 1, py: 15, sy: 5, h: [0.02, 0.86, 0.1], R: [-0.5, 1.0, 0.45], c: [-0.97, 0.05, 0.05], p: [0, 0.1, 1], L: [0.32, 1.25, 0.28], fR: [-0.24, 0.05, -0.1, -20] },
    { t: 1.25, hit: 0, py: 30, sy: 35, h: [0.03, 0.88, 0.12], R: [-0.18, 1.32, 0.66], c: [-0.4, 0.6, 0.6], p: [0.8, 0.0, 0.5], oR: [0.8, -0.3, 0.1] },
    { t: 1.45, py: 45, sy: 65, h: [0.03, 0.89, 0.12], R: [0.26, 1.5, 0.38], c: [0.5, 0.2, -0.75], p: [0.3, -0.5, -0.4], oR: [0.6, 0.1, 0.8], L: [0.3, 1.3, 0.16], fR: [-0.2, 0.12, -0.08, 10] }, { t: 2.0 }),
    fault: (k) => mirrorSum(k, { sy: k.sy < -30 ? 40 : 0, h: [0, 0.05, 0], R: k.t > 1 && k.t < 1.2 ? [0.14, 0.06, -0.2] : [0, 0, 0] }) },
  basketball: { ball: { kind: 'basketball', until: 1.09, v: [0, 4.2, 2.6] }, hold: HANDS_ON, len: 2.6, ref: seq(
    // B = middle of the ball, uL / uR = where each hand touches it, bw = 1 while the hands hold it
    { t: 0, B: [0, 1.14, 0.42], bw: 1, uL: [1, 0.05, -0.35], uR: [-0.85, -0.05, -0.6], g: [0, 2.2, 3], fL: [0.14, 0, -0.04, 0], fR: [-0.14, 0, 0.05, 0], hL: [0, 0.8, 0.6], hR: [0, 0.8, 0.6], qL: [-1, 0, 0], qR: [1, 0, 0] },
    { t: 0.5, h: [0, 0.76, -0.1], ln: 20, B: [-0.02, 1.0, 0.4] },
    { t: 0.85, h: [0, 0.9, 0], ln: 4, B: [-0.07, 1.68, 0.27], uL: [1, 0, 0], uR: [-0.25, -0.75, -0.6], oR: [0.35, -0.5, 0.5], fL: [0.14, 0.03, -0.04, 0], fR: [-0.14, 0.03, 0.05, 0] },
    { t: 1.08, h: [0, 1.06, 0.03], ln: -1, B: [-0.12, 2.24, 0.38], uL: [1, -0.1, 0], uR: [-0.1, -0.7, -0.7], fL: [0.13, 0.17, -0.06, 0], fR: [-0.13, 0.17, 0.03, 0] },
    { t: 1.2, bw: 0, h: [0, 1.0, 0.04], L: [0.15, 1.9, 0.3], R: [-0.14, 2.08, 0.36], hL: [0, 1, 0.1], hR: [0, 0.2, 0.95], qR: [0, -0.95, 0.2], fL: [0.13, 0.1, -0.02, 0], fR: [-0.13, 0.1, 0.05, 0] },
    { t: 1.35, h: [0, 0.93, 0.05], L: [0.16, 1.7, 0.3], R: [-0.13, 1.98, 0.38], fL: [0.14, 0.03, 0, 0], fR: [-0.14, 0.03, 0.08, 0] },
    { t: 1.6, h: [0, 0.87, 0.02], ln: 8, L: [0.2, 1.4, 0.34], R: [-0.12, 1.78, 0.44], fL: [0.14, 0, 0, 0], fR: [-0.14, 0, 0.08, 0] }, { t: 2.0 }),
    fault: (k) => mirrorSum(k, { h: [0, k.h[1] < 0.8 ? 0.11 : 0, 0], B: k.t > 0.6 && k.t < 1.4 ? [-0.1, -0.17, 0.06] : [0, 0, 0], R: k.t > 1.1 && k.t < 1.4 ? [-0.1, -0.16, 0.08] : [0, 0, 0] }) },
  football: { ball: { kind: 'football', until: 0.8, at: [-0.02, 0.11, 0.62], v: [0.2, 3.2, 7] }, len: 2.6, ref: seq(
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

const carry = (a, b, v) => { const x = V.cross(a, b), l = V.len(x); return l < 1e-5 ? v : apply(axisRot(V.mul(x, 1 / l), Math.atan2(l, V.dot(a, b))), v); }; // turn v the way a turns into b
export function solve(k) {
  // ly: a golfer keeps tilting toward the ball while the hips turn
  const X = yawX(k.py), F = yawV(k.ly * k.py), l = k.ln * rad, s = k.sd * rad;
  const spine = V.norm(V.add(V.add([0, Math.cos(l) * Math.cos(s), 0], V.mul(F, Math.sin(l))), V.mul(X, Math.sin(s))));
  const sx0 = yawX(k.sy), shX = V.norm(V.mad(sx0, spine, -V.dot(sx0, spine))), sF = V.cross(shX, spine), shM = V.mad(k.h, spine, SEG.torso);
  const D = { hipX: X, shX, spine, uarm: [], farm: [], hand: [], handW: [], thigh: [], shank: [], foot: [] };
  const shs = [V.mad(shM, shX, SEG.shHalf), V.mad(shM, shX, -SEG.shHalf)];
  const reach = (i, wrist) => { const o = (i ? k.oR : k.oL) || [0.55, -0.8, -0.45], sg = i ? -1 : 1, pole = V.add(V.add(V.mul(spine, o[1]), V.mul(shX, sg * o[0])), V.mul(sF, o[2])); return ik2(shs[i], wrist, SEG.uarm, SEG.farm, pole); };
  const wr = [k.L, k.R], ori = [null, null], open = (i, q, h) => { const p = V.norm(q), hd = V.norm(V.mad(h, p, -V.dot(h, p))); return { h: hd, w: i ? V.cross(hd, p) : V.cross(p, hd), palm: p }; };
  [k.qL, k.qR].forEach((q, i) => { if (q) ori[i] = open(i, q, i ? k.hR : k.hL); });
  const drop = 0.017 + HAND.palm;
  if (k.G) { // two hands on one grip: slide the grip until both arms can reach it
    const c = V.norm(k.c); ori[0] = handFor(0, c, V.mul(k.nL || k.n, -1)); ori[1] = handFor(1, c, k.nR || k.n); let G = k.G;
    for (let it = 0; it < 12; it++) { let mv = [0, 0, 0]; for (const i of [0, 1]) { wr[i] = V.sub(V.mad(G, c, i ? 0.046 : -0.046), handleOffset(ori[i].h, ori[i].palm)); mv = V.add(mv, V.sub(reach(i, wr[i]).end, wr[i])); } if (V.len(mv) < 0.001) break; G = V.add(G, mv); }
  } else if (k.c && k.p) { const c = V.norm(k.c); ori[1] = handFor(1, c, k.p); }
  if (k.B && k.bw > 0) [k.uL, k.uR].forEach((u, i) => {
    u = V.norm(u); let along = V.add([0, 1, 0], V.mul(sF, 0.35)), o, w;
    for (let it = 0; it < 2; it++) { o = open(i, V.mul(u, -1), along); w = V.mad(V.mad(k.B, u, 0.12 + drop - 0.012), o.h, -0.075); const a = reach(i, w); along = V.add(V.norm(V.sub(a.end, a.mid)), V.mul(along, 0.9)); }
    if (k.bw >= 1 || !wr[i]) { wr[i] = w; ori[i] = o; } else { wr[i] = V.lerp(wr[i], w, k.bw); const e = ori[i] || o; ori[i] = { h: V.norm(V.lerp(e.h, o.h, k.bw)), w: V.norm(V.lerp(e.w, o.w, k.bw)) }; }
  });
  [k.fL, k.fR].forEach((ft, i) => {
    const sg = i ? -1 : 1, sh = shs[i], a = reach(i, wr[i]);
    D.uarm[i] = V.norm(V.sub(a.mid, sh)); D.farm[i] = V.norm(V.sub(a.end, a.mid)); if (ori[i] && !k.G) ori[i] = easeWrist(ori[i], D.farm[i]); D.hand[i] = ori[i]?.h || D.farm[i];
    D.handW[i] = ori[i]?.w || carry(D.uarm[i], D.farm[i], carry(V.mul(spine, -1), D.uarm[i], sF)); // thumb forward when the arm hangs, then follows the arm
    const hip = V.mad(k.h, X, sg * SEG.hipHalf), fy = yawV(ft[3]), up = Math.min(0.9, ft[1] * 3.2), an = [ft[0], 0.068 + ft[1], ft[2]], b = ik2(hip, an, SEG.thigh, SEG.shank, V.add(fy, [0, 0.15, 0]));
    D.thigh[i] = V.norm(V.sub(b.mid, hip)); D.shank[i] = V.norm(V.sub(b.end, b.mid)); D.foot[i] = V.norm([fy[0] * Math.cos(up), -Math.sin(up), fy[2] * Math.cos(up)]);
  });
  const look = V.norm(V.sub(k.g, V.mad(shM, spine, 0.2))), hz = V.norm(V.add(V.mul(look, 0.8), V.mul(sF, 0.35)));
  D.headZ = hz; D.headX = V.norm(V.cross([0, 1, 0], hz), shX); D.neck = V.norm(V.add(spine, [0, 0.8, 0]));
  k._D = D; return fk(k.G || k.bw > 0 ? D : clearBody(D, k.h), k.h);
}
// How unnatural the wrists are: bend away from the forearm, and roll away from thumb-up.
export function strain(k, i) {
  solve(k); const D = k._D, f = D.farm[i], h = D.hand[i], w = D.handW[i], bend = Math.acos(Math.max(-1, Math.min(1, V.dot(f, h)))), sq = (v) => V.norm(V.mad(v, f, -V.dot(v, f)));
  const w0 = sq(V.mul(D.uarm[i], -1)), w1 = sq(w), roll = Math.atan2(V.dot(V.cross(w0, w1), f), V.dot(w0, w1)); return { bend: bend / rad, roll: roll / rad };
}
// turn the hands around the handle to the most comfortable angle near the one asked for
function comfy(k, last) {
  for (const [q, base, i] of k.G ? [['nL', 'n', 0], ['nR', 'n', 1]] : k.c && k.p ? [['p', 'p', 1]] : []) {
    const c = V.norm(k.c), n0 = V.norm(V.mad(k[base], c, -V.dot(k[base], c))), s = V.cross(c, n0), hint = k.hit ? (k.G ? 0.12 : 1) : 0.05; let best = 1e9, out = n0;
    for (let a = -180; a < 180; a += 6) { const n = V.add(V.mul(n0, Math.cos(a * rad)), V.mul(s, Math.sin(a * rad))), e = strain({ ...k, [q]: n }, i), cost = (a / 45) ** 2 * hint + (last?.[q] ? (Math.acos(Math.max(-1, Math.min(1, V.dot(n, carry(V.norm(last.c), c, last[q]))))) / rad / 60) ** 2 * 0.35 : 0) + (e.bend / 45) ** 2 + (Math.max(0, Math.abs(e.roll) - 75) / 20) ** 2; if (cost < best) { best = cost; out = n; } }
    k = { ...k, [q]: out };
  }
  return k;
}
// a wrist only bends so far: past that, the hand (and what it holds) turns with the forearm
const MAXBEND = 72 * rad;
function easeWrist(o, f) {
  const a = Math.acos(Math.max(-1, Math.min(1, V.dot(o.h, f)))); if (a <= MAXBEND) return o; const ax = V.norm(V.cross(o.h, f), o.w), R = axisRot(ax, a - MAXBEND); return { ...o, h: apply(R, o.h), w: apply(R, o.w) };
}
const mixKey = (ks, t) => {
  let i = 0; while (i < ks.length - 2 && t > ks[i + 1].t) i++;
  const a = ks[Math.max(0, i - 1)], b = ks[i], c = ks[i + 1], d = ks[Math.min(ks.length - 1, i + 2)], u = Math.max(0, Math.min(1, (t - b.t) / (c.t - b.t))), h = c.t - b.t;
  const f = (pa, pb, pc, pd) => { // time-aware cubic: no overshoot when a pose is held
    let m0 = c.t > a.t ? (pc - pa) / (c.t - a.t) : 0, m1 = d.t > b.t ? (pd - pb) / (d.t - b.t) : 0;
    if ((pc - pb) * (pb - pa) <= 0) m0 = 0; if ((pd - pc) * (pc - pb) <= 0) m1 = 0;
    const u2 = u * u, u3 = u2 * u; return pb * (2 * u3 - 3 * u2 + 1) + m0 * h * (u3 - 2 * u2 + u) + pc * (3 * u2 - 2 * u3) + m1 * h * (u3 - u2);
  };
  const o = {}; for (const q of Object.keys(b)) o[q] = b[q] == null || typeof b[q] === 'function' ? b[q] : Array.isArray(b[q]) ? b[q].map((_, j) => f(a[q][j], b[q][j], c[q][j], d[q][j])) : f(a[q], b[q], c[q], d[q]);
  return o;
};
const settle = (ks) => { let last = null; return ks.map((k) => (last = comfy(k, last))); }; // each pose stays close to the one before
const keysOf = (m, who) => (who === 'ref' ? (m._ref ??= settle(m.ref)) : (m._bad ??= settle(m.ref.map((k) => m.fault(k, k.t / m.len)))));
export const keysFor = (sport, who) => keysOf(MOTIONS[sport], who);
// pose of an example at time t (loops, easing back to the start)
export function motionAt(sport, t, who = 'ref') {
  const m = MOTIONS[sport] || MOTIONS.other, ks = keysOf(m, who), end = ks.at(-1).t, T = Math.max(m.len, end);
  t = ((t % T) + T) % T;
  const k = t <= end || T === end ? mixKey(ks, t) : mixKey(m['_loop' + who] ??= [{ ...ks.at(-1), t: 0 }, ...(m.back || []).map((b) => comfy({ ...ks.at(-1), ...b, t: b.u })), { ...ks[0], t: 1 }], (t - end) / (T - end));
  const P = solve(k); return { P, ball: m.ball && ballAt(m, ks, t, P) };
}
export const holdOf = (sport) => MOTIONS[sport]?.hold || null;
// where the ball is: in the hands, then flying or rolling
function ballAt(m, ks, t, P) {
  const b = m.ball, held = (P, k) => { if (b.at) return b.at; if (k.B) return k.B; const D = k._D, h = D.hand[1], palm = V.cross(D.handW[1], h); return V.add([P[48], P[49], P[50]], V.add(V.mul(h, 0.085), V.mul(palm, 0.108 + HAND.palm + 0.004))); };
  if (t <= b.until) { const k = mixKey(ks, t), Q = solve(k); return held(Q, k); }
  const k = mixKey(ks, b.until), o = held(solve(k), k), u = t - b.until, y = o[1] + b.v[1] * u - 4.9 * u * u; return [o[0] + b.v[0] * u, Math.max(0.11, y), o[2] + b.v[2] * u];
}
export const motionLength = (sport) => { const m = MOTIONS[sport] || MOTIONS.other; return Math.max(m.len, m.ref.at(-1).t); };
// a ready-made "capture" for the results screen
export function motionBody(sport, who, slow = 1) {
  const m = MOTIONS[sport] || MOTIONS.other, fps = 30, n = Math.ceil(m.ref.at(-1).t * slow * fps), frames = [], root = [];
  for (let i = 0; i < n; i++) { const P = motionAt(sport, i / fps / slow, who).P, h = [0, 1, 2].map((c) => (P[69 + c] + P[72 + c]) / 2); for (let k = 0; k < 33; k++) for (let c = 0; c < 3; c++) P[k * 3 + c] -= h[c]; frames.push(P); root.push(h); }
  return { n, fps, frames, root, H: SEG.torso + SEG.thigh + SEG.shank, mirror: false, valid: true, seen: 1 };
}
