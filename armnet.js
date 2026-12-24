// armnet.js — a tiny network (about 30,000 numbers) that works out how far forward or back an arm points.
// The body tracker sees arms well in the picture but guesses their depth badly. This was trained on our own
// rendered movements, where the true pose is known, by running the same tracker on them (tools/train-arms.py).
export const STEPS = [-9, -5, -2, 0, 2, 5, 9]; // frames either side at 30 fps
export const N_IN = 36;
// one frame, one arm, in metres around the shoulder; the right arm is mirrored so one network does both
export function armInput(W, I, Q, m, k3, s) {
  const g = s ? -1 : 1, sh = 11 + s, el = 13 + s, wr = 15 + s, ix = 19 + s, os = 12 - s, hp = 23 + s, ow = 16 - s, o = [];
  const p = (k, c) => (c ? 1 : g) * (I[k][c] - I[sh][c]) * m, w = (k, c) => (c ? 1 : g) * (W[k][c] - W[sh][c]) * k3;
  for (const k of [el, wr, ix, os, hp, 0, ow]) o.push(p(k, 0), p(k, 1));
  for (const k of [el, wr, ix, os, hp, 0]) o.push(p(k, 2) * 0.3);
  for (const k of [el, wr, ix, os]) o.push(w(k, 0), w(k, 1), w(k, 2));
  o.push(w(0, 2), w(hp, 2), Q[el], Q[wr]); return o;
}
let net = null;
export function setNet(b64) {
  const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), f = new Float32Array(raw.buffer), sizes = Array.from(f.subarray(1, 1 + f[0])); let o = 1 + sizes.length;
  const take = (n) => f.subarray(o, (o += n)); net = { mean: take(sizes[0]), std: take(sizes[0]), layers: [] };
  for (let i = 1; i < sizes.length; i++) net.layers.push({ n: sizes[i - 1], m: sizes[i], w: take(sizes[i - 1] * sizes[i]), b: take(sizes[i]) });
}
export const hasNet = () => !!net;
// returns [upper arm depth, forearm depth, how unsure for each]
export function armDepth(x) {
  let a = Float32Array.from(x, (v, i) => Math.max(-6, Math.min(6, (v - net.mean[i]) / net.std[i])));
  net.layers.forEach((l, q) => { const out = new Float32Array(l.m); for (let j = 0; j < l.m; j++) { let s = l.b[j]; for (let i = 0; i < l.n; i++) s += a[i] * l.w[i * l.m + j]; out[j] = q < net.layers.length - 1 ? Math.max(0.1 * s, s) : s; } a = out; });
  return [Math.max(-0.99, Math.min(0.99, a[0])), Math.max(-0.99, Math.min(0.99, a[1])), Math.exp(Math.max(-3, Math.min(0.5, a[2]))), Math.exp(Math.max(-3, Math.min(0.5, a[3])))];
}
