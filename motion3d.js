// motion3d.js — Reform's form-comparison engine (pure JS, runs on the phone).
//  1. buildBody: MediaPipe 3D landmarks -> y-up 3D skeleton in metres (+ travel from the image)
//  2. metrics:   joint angles, lean, shoulder turn, stance for every frame
//  3. compare:   finds the active part of each clip, lines the two motions up in time (DTW),
//                scores them, splits into phases and writes plain-words fixes
//  4. aligner:   puts both skeletons on one stage (same size, same facing, feet on the floor)

import { V, SEG, fk, rebuild, clearBody } from './human.js';
import { STEPS, armInput, armDepth, hasNet } from './armnet.js';
import './arm-weights.js';

// ---------- sports ----------
export const SPORTS = {
  golf: { name: 'Golf swing', event: 'wristSpeed', phases: ['Address', 'Backswing', 'Impact', 'Follow-through'],
    weights: { fwdLean: 1.6, turn: 1.6, lElbow: 1.3, rElbow: 1.3, lKnee: 1.2, rKnee: 1.2 } },
  bowling: { name: 'Bowling', event: 'wristSpeed', phases: ['Stance', 'Approach & swing', 'Release', 'Follow-through'],
    weights: { fwdLean: 1.4, lKnee: 1.3, rKnee: 1.3, lHip: 1.2, rHip: 1.2 } },
  badminton: { name: 'Badminton', event: 'wristHigh', phases: ['Ready', 'Preparation', 'Contact', 'Follow-through'],
    weights: { lShoulder: 1.4, rShoulder: 1.4, lElbow: 1.4, rElbow: 1.4, turn: 1.3 } },
  tennis: { name: 'Tennis / padel', event: 'wristSpeed', phases: ['Ready', 'Preparation', 'Contact', 'Follow-through'],
    weights: { lShoulder: 1.3, rShoulder: 1.3, lElbow: 1.3, rElbow: 1.3, turn: 1.5 } },
  basketball: { name: 'Basketball shot', event: 'wristSpeed', phases: ['Set', 'Dip & rise', 'Release', 'Follow-through'],
    weights: { lElbow: 1.4, rElbow: 1.4, lKnee: 1.3, rKnee: 1.3, lShoulder: 1.3, rShoulder: 1.3 } },
  football: { name: 'Football kick', event: 'ankleSpeed', phases: ['Approach', 'Plant & backswing', 'Contact', 'Follow-through'],
    weights: { lKnee: 1.5, rKnee: 1.5, lHip: 1.5, rHip: 1.5, sideLean: 1.2 } },
  squat: { name: 'Squat / lifting', event: 'hipLow', phases: ['Start', 'Lowering', 'Bottom', 'Rising'],
    weights: { lKnee: 1.6, rKnee: 1.6, lHip: 1.6, rHip: 1.6, fwdLean: 1.6, lElbow: 0.3, rElbow: 0.3, lShoulder: 0.4, rShoulder: 0.4 } },
  running: { name: 'Running', event: 'ankleSpeed', phases: ['Start', 'Drive', 'Peak', 'Recovery'],
    weights: { lKnee: 1.3, rKnee: 1.3, fwdLean: 1.3 } },
  dance: { name: 'Dance move', event: 'wristSpeed', phases: ['Start', 'Build-up', 'Hit', 'Finish'], weights: {} },
  other: { name: 'Any movement', event: 'wristSpeed', phases: ['Start', 'Build-up', 'Key moment', 'Finish'], weights: {} },
};

// MediaPipe landmark ids
export const J = { nose: 0, lEar: 7, rEar: 8, lSh: 11, rSh: 12, lEl: 13, rEl: 14, lWr: 15, rWr: 16,
  lIdx: 19, rIdx: 20, lHip: 23, rHip: 24, lKn: 25, rKn: 26, lAn: 27, rAn: 28, lHeel: 29, rHeel: 30, lToe: 31, rToe: 32 };
// left<->right swap used to mirror a left-handed reference onto a right-handed player
export const MIRROR = [0, 4, 5, 6, 1, 2, 3, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17, 20, 19, 22, 21, 24, 23, 26, 25, 28, 27, 30, 29, 32, 31];

// ---------- tiny vector helpers (P = Float32Array(33*3)) ----------
const g = (P, k) => [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const addv = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
const DEG = 180 / Math.PI;
function angle(a, b, c) {
  const u = sub(a, b), v = sub(c, b);
  const d = len(u) * len(v) || 1;
  return Math.acos(Math.max(-1, Math.min(1, dot(u, v) / d))) * DEG;
}
const median = (arr) => { const s = arr.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ---------- 1. capture -> 3D body ----------
// The AI gives 33 rough points per frame: limbs change length, depth wobbles, feet slide.
// This turns them into a real body: fixed bone lengths, depth worked out from how long each
// limb looks in the picture, knees that only bend the right way, feet that stay planted.
const LIMBS = [['uarm', 0, 11, 13, 'uarm'], ['uarm', 1, 12, 14, 'uarm'], ['farm', 0, 13, 15, 'farm'], ['farm', 1, 14, 16, 'farm'],
  ['thigh', 0, 23, 25, 'thigh'], ['thigh', 1, 24, 26, 'thigh'], ['shank', 0, 25, 27, 'shank'], ['shank', 1, 26, 28, 'shank']];
const gaussAt = (n, i, sigma, read, weight) => { // weighted gaussian average of vectors around frame i
  const r = Math.ceil(sigma * 2.5); let s = [0, 0, 0], w = 0;
  for (let j = Math.max(0, i - r); j <= Math.min(n - 1, i + r); j++) { const v = read(j); if (!v) continue; const k = Math.exp(-((j - i) ** 2) / (2 * sigma * sigma)) * (weight ? weight(j) : 1); s = V.mad(s, v, k); w += k; }
  return w > 0 ? V.mul(s, 1 / w) : null;
};
const gauss1 = (a, sigma) => { const r = Math.ceil(sigma * 2.5), n = a.length, out = new Float32Array(n); for (let i = 0; i < n; i++) { let s = 0, w = 0; for (let j = Math.max(0, i - r); j <= Math.min(n - 1, i + r); j++) { const k = Math.exp(-((j - i) ** 2) / (2 * sigma * sigma)); s += a[j] * k; w += k; } out[i] = s / w; } return out; };

// How far to trust the AI's depth for each part (sz), which of its two depth guesses to use (gain / from2d), and its steady habit of placing legs too far back
// and the head too far forward (bias). Measured against rendered movements where the true pose is known.
export const T = { net: 1, netTrust: 1, sp: 0.15, move: 0.16, fov: 58,
  uarm: { sz: 0.3 }, farm: { sz: 0.3, gain: 0, from2d: 0.25 }, thigh: { sz: 0.2, gain: 0.5, from2d: 0.15, bias: 0.19 }, shank: { sz: 0.16, bias: 0.14 },
  spine: { sz: 0.12, bias: 0.05 }, shX: { sz: 0.15, bias: 0, gain: 0, from2d: 0.32 }, hipX: { sz: 0.14, bias: 0, gain: 0, from2d: 0.22 }, neck: { sz: 0.15, gain: 0.34, bias: -0.1 } };
export function buildBody(cap, { mirror = false } = {}) {
  const n = cap.world.length, fps = cap.fps;
  const seen = cap.world.map((w, i) => !!w && !!cap.frames[i]);
  const valid = seen.some(Boolean);
  if (!valid) return { n, fps, frames: new Array(n).fill(null), root: [], H: 1, mirror, valid };
  // our axes: x right, y up, z toward the viewer. img is in units of picture height.
  const world = [], img = [], vis = [];
  for (let i = 0; i < n; i++) {
    if (!seen[i]) { world.push(null); img.push(null); vis.push(null); continue; }
    const w = cap.world[i], f = cap.frames[i], W = [], I = [], Q = [];
    for (let k = 0; k < 33; k++) {
      const s = mirror ? MIRROR[k] : k, m = mirror ? -1 : 1;
      W.push([m * w[s * 4], -w[s * 4 + 1], -w[s * 4 + 2]]); I.push([m * f[s * 4] * cap.aspect, -f[s * 4 + 1], -f[s * 4 + 2] * cap.aspect]); Q.push(f[s * 4 + 3] ?? 1);
    }
    world.push(W); img.push(I); vis.push(Q);
  }
  // the tracker sometimes swaps left and right for a few frames: swap those back
  {
    const cost = (A, B, sw) => { let s = 0; for (const k of [11, 12, 23, 24, 25, 26, 27, 28]) s += V.len(sub(A[k], B[sw ? MIRROR[k] : k])); return s; };
    let prev = null, run = [];
    const flip = (i) => { for (const a of [world, img, vis]) { const o = a[i]; a[i] = o.map((_, k) => o[MIRROR[k]]); } };
    for (let i = 0; i < n; i++) {
      if (!world[i]) continue;
      if (prev && cost(world[prev.i], world[i], true) < 0.45 * cost(world[prev.i], world[i], false) && run.length < fps * 0.3) { run.push(i); continue; }
      if (run.length && run.length < fps * 0.3) run.forEach(flip);
      run = []; prev = { i };
    }
  }
  // size: how the AI's metres and the picture relate to our standard body
  const bodyLen = (W) => (V.len(sub(W[23], W[25])) + V.len(sub(W[25], W[27])) + V.len(sub(W[24], W[26])) + V.len(sub(W[26], W[28]))) / 2 + V.len(sub(mid(W[11], W[12]), mid(W[23], W[24])));
  const std = SEG.thigh + SEG.shank + SEG.torso;
  const k3 = std / (median(world.filter(Boolean).map(bodyLen)) || std);
  const sRaw = new Float32Array(n); let ls = 0;
  for (let i = 0; i < n; i++) {
    if (world[i]) { let a = 0, b = 0; for (const [p, q] of [[11, 23], [12, 24], [23, 25], [24, 26], [25, 27], [26, 28], [11, 13], [12, 14]]) { const u = sub(world[i][q], world[i][p]), v = sub(img[i][q], img[i][p]); a += u[0] * v[0] + u[1] * v[1]; b += v[0] * v[0] + v[1] * v[1]; } if (b > 1e-6 && a > 0) ls = (k3 * a) / b; }
    sRaw[i] = ls;
  }
  { const first = sRaw.find((x) => x > 0) || 1; for (let i = 0; i < n && !sRaw[i]; i++) sRaw[i] = first; }
  const scale = gauss1(sRaw, fps * 0.35); // metres per picture height

  // arms: ask the small depth network, using a few frames either side
  const near = (i) => { i = clamp(Math.round(i), 0, n - 1); for (let d = 0; d < n; d++) { if (world[i - d]) return i - d; if (world[i + d]) return i + d; } };
  const armFeat = (i, s) => STEPS.flatMap((d) => { const q = near(i + (d * fps) / 30); return armInput(world[q], img[q], vis[q], scale[i], k3, s); });
  cap.dump?.(armFeat);
  const armZ = hasNet() && T.net ? [0, 1].map((s) => world.map((_, i) => armDepth(armFeat(i, s)))) : null;

  // Direction of a limb. The AI is good at the angle it sees in the picture (a few degrees off) but
  // poor at depth (20 degrees or more). So the angle comes from the picture, and depth is worked out from
  // how short the limb looks, using the AI's depth as a hint and the whole clip to stop it flipping.
  const at = (k) => (A) => A[k], hipM = (A) => mid(A[23], A[24]), shM = (A) => mid(A[11], A[12]), earM = (A) => mid(A[7], A[8]);
  const NZ = 49, zs = Array.from({ length: NZ }, (_, j) => Math.sin(((j / (NZ - 1)) * 2 - 1) * Math.PI / 2)), flatOf = zs.map((z) => Math.sqrt(1 - z * z));
  let pic = img; // picture positions, later corrected for perspective
  const depth = (a, b, L, { sz, bias = 0, gain = 1, from2d = 0, sp = T.sp, move = T.move, hint = null }) => {
    const back = [], flat = new Array(n).fill(null); let cost = new Float32Array(NZ), started = false;
    for (let i = 0; i < n; i++) {
      const from = new Uint8Array(NZ), next = new Float32Array(NZ);
      if (started) for (let j = 0; j < NZ; j++) { // smoothest path through depth over time
        let best = 1e9, bk = j; for (let q = Math.max(0, j - 12); q <= Math.min(NZ - 1, j + 12); q++) { const d = ((j - q) * (Math.PI / (NZ - 1))) / (move / Math.sqrt(fps / 30)), c = cost[q] + d * d; if (c < best) { best = c; bk = q; } }
        next[j] = best; from[j] = bk;
      }
      if (world[i]) {
        const w = V.norm(sub(b(world[i]), a(world[i]))), v = V.mul(sub(b(pic[i]), a(pic[i])), scale[i] / L), l = Math.hypot(v[0], v[1]);
        flat[i] = l > 1e-4 ? [v[0] / l, v[1] / l, l] : [0, -1, 0]; let sd = sz; if (hint) sd = clamp(hint(i)[1] * T.netTrust, 0.08, 1); const zAI = hint ? hint(i)[0] : clamp(gain * w[2] + from2d * ((b(img[i])[2] - a(img[i])[2]) * scale[i]) / L + bias, -0.98, 0.98);
        for (let j = 0; j < NZ; j++) { const e = (flatOf[j] - Math.min(l, 1.02)) / sp, h = (zs[j] - zAI) / sd; next[j] += Math.min(e * e, 9) + Math.min(h * h, 9); }
        started = true;
      }
      cost = next; back.push(from);
    }
    let j = 0; for (let q = 1; q < NZ; q++) if (cost[q] < cost[j]) j = q;
    const out = new Array(n).fill(null);
    for (let i = n - 1; i >= 0; i--) { if (flat[i]) out[i] = [flat[i][0] * flatOf[j], flat[i][1] * flatOf[j], zs[j]]; if (i) j = back[i][j]; }
    return out;
  };
  const M = mirror ? -1 : 1, dir = {};
  // two passes: the first finds roughly how far forward each joint is, the second undoes perspective
  // (a hand reaching toward the camera looks bigger and further from the middle than it is)
  const cx = (M * cap.aspect) / 2, tall = 2 * Math.tan((T.fov / DEG) / 2) / Math.max(1, cap.aspect);
  for (let pass = 0; pass < 2; pass++) {
    dir.spine = depth(hipM, shM, SEG.torso, T.spine);
    dir.shX = depth(at(12), at(11), SEG.shHalf * 2, { ...T.shX, bias: T.shX.bias * M });
    dir.hipX = depth(at(24), at(23), SEG.hipHalf * 2, { ...T.hipX, bias: T.hipX.bias * M });
    dir.neck = depth(shM, earM, SEG.neck, T.neck);
    for (const [name, s, a, b, seg] of LIMBS) (dir[name] ??= [])[s] = depth(at(a), at(b), SEG[seg], armZ && name.endsWith('arm') ? { ...T[name], hint: (i) => [armZ[s][i][name === 'uarm' ? 0 : 1], armZ[s][i][name === 'uarm' ? 2 : 3]] } : T[name]);
    if (pass || !T.fov) break;
    pic = img.map((I, i) => {
      if (!I) return null;
      const z = new Float32Array(33), d = scale[i] / tall, S = dir.spine[i][2] * SEG.torso;
      for (let s = 0; s < 2; s++) {
        const g = s ? -1 : 1; z[23 + s] = g * dir.hipX[i][2] * SEG.hipHalf; z[25 + s] = z[23 + s] + dir.thigh[s][i][2] * SEG.thigh; z[27 + s] = z[25 + s] + dir.shank[s][i][2] * SEG.shank;
        z[11 + s] = S + g * dir.shX[i][2] * SEG.shHalf; z[13 + s] = z[11 + s] + dir.uarm[s][i][2] * SEG.uarm; z[15 + s] = z[13 + s] + dir.farm[s][i][2] * SEG.farm; z[7 + s] = S + dir.neck[i][2] * SEG.neck;
      }
      return I.map((p, k) => { const f = 1 - z[k] / d; return [cx + (p[0] - cx) * f, -0.5 + (p[1] + 0.5) * f, 0]; });
    });
  }
  const raw = world.map((W, i) => {
    if (!W) return null;
    const D = { hand: [], handW: [], foot: [] }, q = vis[i];
    for (const name of ['uarm', 'farm', 'thigh', 'shank']) D[name] = [dir[name][0][i], dir[name][1][i]];
    for (const name of ['spine', 'shX', 'hipX', 'neck']) D[name] = dir[name][i];
    const ear = earM(W);
    D.headX = V.norm(sub(W[7], W[8])); D.headZ = V.norm(sub(W[0], ear));
    for (let s = 0; s < 2; s++) {
      D.hand[s] = V.norm(V.add(V.norm(sub(mid(W[19 + s], W[17 + s]), W[15 + s])), V.mul(D.farm[s], 1.2)));
      D.handW[s] = V.norm(sub(W[19 + s], W[17 + s]), [0, 0, 1]); D.foot[s] = V.norm(sub(W[31 + s], W[29 + s]), [0, 0, 1]);
    }
    D.conf = { uarm: [q[13], q[14]], farm: [q[15], q[16]], hand: [q[15], q[16]], handW: [q[15], q[16]], thigh: [q[25], q[26]], shank: [q[27], q[28]], foot: [q[31], q[32]] };
    return D;
  });
  // steady it: drop one-frame spikes, then smooth each limb only as much as it needs,
  // leaning on frames where the AI could actually see it
  const f30 = fps / 30, SIG = { hipX: 2.2, shX: 1.6, spine: 1.8, neck: 2.4, headX: 3, headZ: 3, uarm: 0.95, farm: 0.85, hand: 1.6, handW: 3.2, thigh: 1.2, shank: 1.1, foot: 2 };
  const clean = Array.from({ length: n }, () => ({ uarm: [], farm: [], thigh: [], shank: [], hand: [], handW: [], foot: [] }));
  for (const key of Object.keys(SIG)) for (const s of ['hipX', 'shX', 'spine', 'neck', 'headX', 'headZ'].includes(key) ? [-1] : [0, 1]) {
    const rd = (i) => (raw[i] ? (s < 0 ? raw[i][key] : raw[i][key][s]) : null);
    const spike = (i) => { const v = rd(i), a = rd(i - 1) || rd(i - 2), b = rd(i + 1) || rd(i + 2); if (!v || !a || !b) return false; const m = V.norm(V.add(a, b)); return dot(a, b) > 0.9 && dot(v, m) < 0.8; };
    const bad = raw.map((_, i) => (i > 1 && i < n - 2 ? spike(i) : false));
    const w = (i) => (bad[i] ? 0.02 : s < 0 ? 1 : 0.08 + (raw[i].conf[key]?.[s] ?? 1) ** 2);
    let last = null;
    for (let i = 0; i < n; i++) {
      let v = gaussAt(n, i, SIG[key] * f30, rd, w);
      v = v && V.len(v) > 0.15 ? V.norm(v) : last;
      if (!v) { for (let j = i; j < n && !v; j++) v = rd(j); }
      last = v; if (s < 0) clean[i][key] = v; else clean[i][key][s] = v;
    }
  }
  // level the camera using frames where the legs are straight
  {
    const legsUp = (list) => V.norm(list.reduce((s, D) => V.add(s, V.mul(V.add(V.add(D.thigh[0], D.thigh[1]), V.add(D.shank[0], D.shank[1])), -1)), [0, 0, 0]));
    const tall = clean.filter((D) => dot(D.thigh[0], D.shank[0]) > 0.94 && dot(D.thigh[1], D.shank[1]) > 0.94);
    const up = legsUp(tall.length > n * 0.08 ? tall : clean), ang = Math.acos(clamp(up[1], -1, 1)), lim = tall.length > n * 0.08 ? 35 : 15;
    if (ang > 0.01) {
      // mostly forward/back tilt: phones are rarely held crooked, and a sideways lean is usually real
      const flat = V.norm([up[0] * 0.25, up[1], up[2]]), a = Math.min(Math.acos(clamp(flat[1], -1, 1)), lim / DEG), ax = V.norm(cross(flat, [0, 1, 0]), [1, 0, 0]), c = Math.cos(a), s = Math.sin(a);
      const rot = (v) => V.add(V.add(V.mul(v, c), V.mul(cross(ax, v), s)), V.mul(ax, dot(ax, v) * (1 - c)));
      for (const D of clean) for (const key of Object.keys(SIG)) D[key] = Array.isArray(D[key][0]) ? D[key].map(rot) : rot(D[key]);
    }
  }
  const frames = clean.map((D) => { limits(D); flatFeet(D); return fk(clearBody(D)); });
  const root = plantFeet(frames, clean, img, scale, fps);
  return { n, fps, frames, root, H: SEG.torso + SEG.thigh + SEG.shank, mirror, valid, seen: seen.filter(Boolean).length / n };
}

// knees bend backward only, elbows and knees never fold through themselves
function limits(D) {
  for (let s = 0; s < 2; s++) {
    const up = [0, 1, 0], hipF = V.norm(cross(D.hipX, up), [0, 0, 1]);
    const ff = V.norm([D.foot[s][0], 0, D.foot[s][2]], hipF), fwd = V.norm(V.add(hipF, V.mul(ff, 0.7)), hipF);
    // the ankle should sit behind the thigh line, never in front of it
    const t = D.thigh[s], k = D.shank[s], side = V.norm(cross(t, fwd), D.hipX), front = V.norm(cross(side, t));
    const f = dot(k, front);
    if (f > 0.03) D.shank[s] = V.norm(V.mad(k, front, 0.03 - f), t);
    for (const [a, b] of [['thigh', 'shank'], ['uarm', 'farm']]) {
      const c = dot(D[a][s], D[b][s]), lim = Math.cos(152 / DEG);
      if (c < lim) { const u = D[a][s], p = V.norm(V.mad(D[b][s], u, -c), [0, 0, 1]); D[b][s] = V.add(V.mul(u, lim), V.mul(p, Math.sqrt(1 - lim * lim))); }
    }
  }
}

// the foot carrying the weight sits flat; a lifted foot keeps its own angle
function flatFeet(D) {
  const drop = [0, 1].map((s) => D.thigh[s][1] * SEG.thigh + D.shank[s][1] * SEG.shank), low = Math.min(drop[0], drop[1]);
  for (let s = 0; s < 2; s++) {
    const t = clamp(1 - (drop[s] - low - 0.03) / 0.09, 0, 1), f = D.foot[s], h = Math.hypot(f[0], f[2]);
    if (h > 0.3) D.foot[s] = V.norm([f[0], f[1] * (1 - 0.85 * t), f[2]], f);
  }
}

// Works out where the hips are: standing foot stays put, jumps leave the floor.
function plantFeet(frames, clean, img, scale, fps) {
  const n = frames.length, SOLE = 0.013; // landmark height above the ground when flat
  const low = (P, s) => Math.min(P[(29 + s) * 3 + 1], P[(31 + s) * 3 + 1]) - SOLE;
  // how far the lowest foot rises in the picture = jump height
  const footY = new Float32Array(n), hipX = new Float32Array(n);
  let last = null;
  for (let i = 0; i < n; i++) {
    if (img[i]) last = i;
    const I = img[last ?? img.findIndex(Boolean)];
    footY[i] = Math.min(I[29][1], I[30][1], I[31][1], I[32][1]); hipX[i] = ((I[23][0] + I[24][0]) / 2) * scale[i];
  }
  const w = Math.round(fps * 0.8), air = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const near = Array.from(footY.subarray(Math.max(0, i - w), Math.min(n, i + w + 1))).sort((a, b) => a - b);
    air[i] = Math.max(0, (footY[i] - near[Math.floor(near.length * 0.25)]) * scale[i] - 0.05);
  }
  const lift = gauss1(air, fps * 0.04);
  const y = new Float32Array(n); for (let i = 0; i < n; i++) y[i] = -Math.min(low(frames[i], 0), low(frames[i], 1)) + lift[i];
  const ys = gauss1(y, fps * 0.035);
  // sideways: keep the supporting foot still, then pull gently back to what the picture shows
  const X = new Float32Array(n), Z = new Float32Array(n);
  let wt = 0.5;
  for (let i = 1; i < n; i++) {
    const A = frames[i - 1], B = frames[i], hl = low(B, 0), hr = low(B, 1);
    const want = clamp(0.5 + (hr - hl) / 0.08, 0, 1); wt += (want - wt) * Math.min(1, 9 / fps); // 1 = left foot carries the weight
    const mv = (s, c) => (B[(27 + s) * 3 + c] + B[(31 + s) * 3 + c] - A[(27 + s) * 3 + c] - A[(31 + s) * 3 + c]) / 2;
    const ground = lift[i] > 0.01 ? 0 : 1;
    X[i] = X[i - 1] - ground * (wt * mv(0, 0) + (1 - wt) * mv(1, 0)) + (1 - ground) * (hipX[i] - hipX[i - 1]);
    Z[i] = Z[i - 1] - ground * (wt * mv(0, 2) + (1 - wt) * mv(1, 2));
  }
  const drift = new Float32Array(n); for (let i = 0; i < n; i++) drift[i] = hipX[i] - hipX[0] - X[i];
  const dx = gauss1(drift, fps * 0.7), zl = gauss1(Z, fps * 1.2);
  return Array.from({ length: n }, (_, i) => [X[i] + dx[i] - dx[0], ys[i], Z[i] - zl[i] * 0.8]);
}

// ---------- 2. per-frame measurements ----------
export function metrics(P) {
  const lSh = g(P, J.lSh), rSh = g(P, J.rSh), lHip = g(P, J.lHip), rHip = g(P, J.rHip);
  const lEl = g(P, J.lEl), rEl = g(P, J.rEl), lWr = g(P, J.lWr), rWr = g(P, J.rWr);
  const lKn = g(P, J.lKn), rKn = g(P, J.rKn), lAn = g(P, J.lAn), rAn = g(P, J.rAn);
  const shM = mid(lSh, rSh), hipM = mid(lHip, rHip);
  const up = [0, 1, 0];
  let across = sub(lHip, rHip); across[1] = 0; across = norm(across); // toward the athlete's left
  const fwd = cross(across, up); // the way the hips face
  const spine = sub(shM, hipM);
  const shLine = sub(lSh, rSh);
  const turn = Math.atan2(across[0] * shLine[2] - across[2] * shLine[0], across[0] * shLine[0] + across[2] * shLine[2]) * DEG;
  const hd = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
  return {
    lElbow: angle(lSh, lEl, lWr), rElbow: angle(rSh, rEl, rWr),
    lShoulder: angle(lHip, lSh, lEl), rShoulder: angle(rHip, rSh, rEl),
    lHip: angle(lSh, lHip, lKn), rHip: angle(rSh, rHip, rKn),
    lKnee: angle(lHip, lKn, lAn), rKnee: angle(rHip, rKn, rAn),
    fwdLean: Math.atan2(dot(spine, fwd), dot(spine, up)) * DEG,
    sideLean: Math.atan2(dot(spine, across), dot(spine, up)) * DEG,
    turn,
    stance: hd(lAn, rAn) / Math.max(hd(lHip, rHip), 0.05),
    yaw: Math.atan2(across[2], across[0]),
    // hands relative to hips, in the body's own frame (so camera angle doesn't matter)
    hands: [lWr, rWr].map((w) => { const v = sub(w, hipM); return [dot(v, across), dot(v, up), dot(v, fwd)]; }),
    across, fwd, hipM, shM,
  };
}

// what each measurement is, how big a difference matters, and which joint to light up
export const METRICS = [
  { key: 'lKnee', name: 'left knee', joint: J.lKn, thr: 10, kind: 'knee' },
  { key: 'rKnee', name: 'right knee', joint: J.rKn, thr: 10, kind: 'knee' },
  { key: 'lHip', name: 'left hip', joint: J.lHip, thr: 10, kind: 'hip' },
  { key: 'rHip', name: 'right hip', joint: J.rHip, thr: 10, kind: 'hip' },
  { key: 'lElbow', name: 'left arm', joint: J.lEl, thr: 14, kind: 'elbow' },
  { key: 'rElbow', name: 'right arm', joint: J.rEl, thr: 14, kind: 'elbow' },
  { key: 'lShoulder', name: 'left arm', joint: J.lSh, thr: 14, kind: 'shoulder' },
  { key: 'rShoulder', name: 'right arm', joint: J.rSh, thr: 14, kind: 'shoulder' },
  { key: 'fwdLean', name: 'forward lean', joint: -1, thr: 8, kind: 'fwdLean' },
  { key: 'sideLean', name: 'side tilt', joint: -1, thr: 8, kind: 'sideLean' },
  { key: 'turn', name: 'shoulder turn', joint: -2, thr: 12, kind: 'turn' },
  { key: 'stance', name: 'stance', joint: -3, thr: 0.3, kind: 'stance' },
];
const ANGLE_KEYS = METRICS.filter((m) => m.kind !== 'stance').map((m) => m.key);

// ---------- 3. compare ----------
function speeds(body, ids) {
  const out = new Float32Array(body.n);
  for (let i = 1; i < body.n; i++) {
    const A = body.frames[i - 1], B = body.frames[i];
    if (!A || !B) continue;
    let s = 0;
    for (const k of ids) s = Math.max(s, len(sub(addv(g(B, k), body.root[i]), addv(g(A, k), body.root[i - 1]))));
    out[i] = (s * body.fps) / body.H;
  }
  return smooth(out, 2);
}
function smooth(a, r) {
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) {
    let s = 0, c = 0;
    for (let k = Math.max(0, i - r); k <= Math.min(a.length - 1, i + r); k++) { s += a[k]; c++; }
    out[i] = s / c;
  }
  return out;
}

// the part of the clip where the athlete is actually moving
export function activeRange(body) {
  const e = speeds(body, [J.lWr, J.rWr, J.lAn, J.rAn, J.nose]);
  let lo = Infinity, hi = -Infinity;
  for (const v of e) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const thr = lo + 0.18 * (hi - lo);
  let a = 0, b = body.n - 1;
  while (a < body.n && e[a] < thr) a++;
  while (b > 0 && e[b] < thr) b--;
  const pad = Math.round(0.35 * body.fps);
  a = Math.max(0, a - pad); b = Math.min(body.n - 1, b + pad);
  if (b - a < body.fps * 0.5) { a = 0; b = body.n - 1; }
  return [a, b];
}

const speedAt = (body, i, k) => { const a = body.frames[Math.max(0, i - 1)], b = body.frames[Math.min(body.n - 1, i + 1)]; return a && b ? Math.hypot(b[k * 3] - a[k * 3], b[k * 3 + 1] - a[k * 3 + 1], b[k * 3 + 2] - a[k * 3 + 2]) : 0; };
// the key moment: impact / release / contact / bottom of a squat
export function keyEvent(body, range, kind) {
  if (kind === 'wristHigh') { // overhead shot: the hit is where the hand is highest, close to its fastest moment
    const f = keyEvent(body, range, 'wristSpeed'), w = Math.round(body.fps * 0.3); let best = f, by = -1e9; const y = (i, k) => (body.frames[i] ? body.frames[i][k * 3 + 1] - body.frames[i][1] : -1e9);
    let hand = J.lWr, top = -1e9; for (let i = Math.max(range[0], f - w); i <= Math.min(range[1], f + w); i++) for (const k of [J.lWr, J.rWr]) if (body.frames[i]) { const v = speedAt(body, i, k); if (v > top) { top = v; hand = k; } }
    for (let i = Math.max(range[0], f - w); i <= Math.min(range[1], f + w); i++) { const v = y(i, hand); if (v > by) { by = v; best = i; } }
    return by > 0 ? best : f; // hand never above the head: an underarm or side shot
  }
  const [a, b] = range;
  if (kind === 'hipLow') {
    let best = a, by = Infinity;
    for (let i = a; i <= b; i++) {
      const P = body.frames[i]; if (!P) continue;
      const y = body.root[i][1];
      if (y < by) { by = y; best = i; }
    }
    return best;
  }
  if (kind === 'middle') return Math.round((a + b) / 2);
  const ids = kind === 'ankleSpeed' ? [J.lAn, J.rAn] : [J.lWr, J.rWr];
  const s = speeds(body, ids);
  let best = a;
  for (let i = a; i <= b; i++) if (s[i] > s[best]) best = i;
  return best;
}

function phaseBounds(range, key, fps) {
  const [a, b] = range;
  const w = Math.max(1, Math.round(0.1 * fps));
  const s1 = Math.min(key - w, Math.round(a + 0.2 * (key - a)));
  return [[a, Math.max(a, s1)], [Math.max(a, s1) + 1, Math.max(a, key - w - 1)], [Math.max(a, key - w), Math.min(b, key + w)], [Math.min(b, key + w + 1), b]];
}

function featureVec(m, wts, H) {
  const f = [];
  for (const k of ['lElbow', 'rElbow', 'lShoulder', 'rShoulder', 'lHip', 'rHip', 'lKnee', 'rKnee']) f.push(((wts[k] ?? 1) * m[k]) / 90);
  f.push(((wts.fwdLean ?? 1) * m.fwdLean) / 60, ((wts.sideLean ?? 1) * m.sideLean) / 60, ((wts.turn ?? 1) * m.turn) / 90);
  for (const h of m.hands) for (const v of h) f.push((1.5 * v) / H);
  return f;
}

// Dynamic time warping: matches every frame of yours to the matching frame of the reference,
// even if you move faster or slower.
function dtw(A, B) {
  const n = A.length, m = B.length;
  const D = new Float32Array((n + 1) * (m + 1)).fill(Infinity);
  const W = m + 1;
  D[0] = 0;
  const dist = (x, y) => { let s = 0; for (let k = 0; k < x.length; k++) { const d = x[k] - y[k]; s += d * d; } return Math.sqrt(s); };
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const c = dist(A[i - 1], B[j - 1]);
      const diag = D[(i - 1) * W + j - 1], up = D[(i - 1) * W + j] + 0.15 * c, left = D[i * W + j - 1] + 0.15 * c;
      D[i * W + j] = c + Math.min(diag, up, left);
    }
  }
  const path = [];
  let i = n, j = m;
  while (i > 0 && j > 0) {
    path.push([i - 1, j - 1]);
    const diag = D[(i - 1) * W + j - 1], up = D[(i - 1) * W + j], left = D[i * W + j - 1];
    if (diag <= up && diag <= left) { i--; j--; } else if (up < left) i--; else j--;
  }
  path.reverse();
  return { path, cost: D[n * W + m] / (n + m) };
}

const fmtDeg = (d) => `${Math.round(Math.abs(d))}°`;
function adviceFor(mt, diff, phaseName, ru, rr) {
  const side = mt.name;
  const both = side.startsWith('both ');
  const Is = both ? `${side[0].toUpperCase()}${side.slice(1)} are` : `Your ${side} is`;
  const your = both ? side : `your ${side}`;
  const d = fmtDeg(diff);
  const when = `at ${phaseName.toLowerCase()}`;
  switch (mt.kind) {
    case 'knee':
      return diff < 0
        ? { title: `${Is} too bent ${when}`, tip: `Straighten ${your} a little (about ${d} less bend).` }
        : { title: `${Is} too straight ${when}`, tip: `Bend ${your} about ${d} more.` };
    case 'hip':
      return diff < 0
        ? { title: `You fold too much at the hips ${when}`, tip: `Stand a bit taller: about ${d} less bend at the hips.` }
        : { title: `Not enough hip hinge ${when}`, tip: `Push your hips back and hinge forward about ${d} more.` };
    case 'elbow':
      return diff < 0
        ? { title: `${Is} too bent ${when}`, tip: `Extend ${your} more (open the elbow about ${d}).` }
        : { title: `${Is} too straight ${when}`, tip: `Bend ${your.replace('arm', 'elbow')} about ${d} more.` };
    case 'shoulder':
      return diff < 0
        ? { title: `${Is} too low ${when}`, tip: `Lift ${your} higher, about ${d} more.` }
        : { title: `${Is} too high ${when}`, tip: `Keep ${your} lower and closer to your body (about ${d}).` };
    case 'fwdLean':
      return diff > 0
        ? { title: `You lean forward too much ${when}`, tip: `Keep your chest up: about ${d} less forward lean.` }
        : { title: `You're too upright ${when}`, tip: `Tilt your upper body forward about ${d} more from the hips.` };
    case 'sideLean':
      return { title: `Your body tilts to the ${diff > 0 ? 'left' : 'right'} ${when}`, tip: `Keep your spine more centred: about ${d} less side tilt.` };
    case 'turn':
      return Math.abs(ru) < Math.abs(rr)
        ? { title: `Not enough shoulder turn ${when}`, tip: `Rotate your shoulders about ${d} more against your hips.` }
        : { title: `Too much shoulder turn ${when}`, tip: `Turn your shoulders about ${d} less; stay connected.` };
    case 'stance': {
      const pct = Math.round(Math.abs(diff) * 50);
      return diff < 0
        ? { title: `Your stance is too narrow ${when}`, tip: `Place your feet wider apart (about ${pct}% of hip width more).` }
        : { title: `Your stance is too wide ${when}`, tip: `Bring your feet closer together (about ${pct}% of hip width).` };
    }
  }
  return { title: `${Is} different ${when}`, tip: '' };
}

const PLURAL = { knee: 'both knees', hip: 'hips', elbow: 'both arms', shoulder: 'both arms' };

export function analyzeOne(body, sportKey) {
  const sport = SPORTS[sportKey] || SPORTS.other;
  const range = activeRange(body);
  const key = keyEvent(body, range, sport.event);
  const m = body.frames.map((P) => (P ? metrics(P) : null));
  return { sport, range, key, phases: phaseBounds(range, key, body.fps), m };
}

// line up by hand: pairs of [your frame, matching correct frame]; real speed before, after and beyond them
export function mapFromPairs(pairs, user, ref) {
  const rate = ref.fps / user.fps, p = [...pairs].sort((a, b) => a[0] - b[0]), at = (i) => { if (i <= p[0][0]) return p[0][1] + (i - p[0][0]) * rate; for (let k = 1; k < p.length; k++) if (i <= p[k][0]) return p[k - 1][1] + ((i - p[k - 1][0]) / Math.max(1e-6, p[k][0] - p[k - 1][0])) * (p[k][1] - p[k - 1][1]); return p.at(-1)[1] + (i - p.at(-1)[0]) * rate; };
  return at;
}

export function compare(user, ref, sportKey, mapFn = null) {
  const sport = SPORTS[sportKey] || SPORTS.other;
  const wts = sport.weights || {};
  const U = analyzeOne(user, sportKey), R = analyzeOne(ref, sportKey);
  const [ua, ub] = U.range, [ra, rb] = R.range;
  const FU = [], FR = [];
  for (let i = ua; i <= ub; i++) FU.push(featureVec(U.m[i], wts, user.H));
  for (let j = ra; j <= rb; j++) FR.push(featureVec(R.m[j], wts, ref.H));
  const { path } = dtw(FU, FR);

  // map every user frame -> matching (fractional) reference frame
  const map = new Float32Array(user.n);
  const acc = new Map();
  for (const [i, j] of path) { const e = acc.get(i) || [0, 0]; e[0] += j; e[1]++; acc.set(i, e); }
  for (let i = ua; i <= ub; i++) { const e = acc.get(i - ua); map[i] = ra + (e ? e[0] / e[1] : 0); }
  const rate = ref.fps / user.fps;
  for (let i = 0; i < ua; i++) map[i] = clamp(map[ua] - (ua - i) * rate, 0, ref.n - 1);
  for (let i = ub + 1; i < user.n; i++) map[i] = clamp(map[ub] + (i - ub) * rate, 0, ref.n - 1);

  if (mapFn) for (let i = 0; i < user.n; i++) map[i] = clamp(mapFn(i), 0, ref.n - 1);

  // per-frame differences
  const diffs = new Array(user.n).fill(null);
  const err = new Float32Array(user.n);
  let wsum = 0;
  for (const k of ANGLE_KEYS) wsum += wts[k] ?? 1;
  for (let i = ua; i <= ub; i++) {
    const mu = U.m[i], mr = R.m[Math.round(map[i])];
    if (!mu || !mr) continue;
    const d = {};
    let e = 0;
    for (const mt of METRICS) {
      let v = mu[mt.key] - mr[mt.key];
      if (mt.kind === 'turn') v = Math.abs(mu.turn) - Math.abs(mr.turn);
      d[mt.key] = v;
      if (mt.kind !== 'stance') e += (wts[mt.key] ?? 1) * Math.min(60, Math.abs(v));
    }
    diffs[i] = d;
    err[i] = e / wsum;
  }
  let es = 0, ec = 0;
  for (let i = ua; i <= ub; i++) { es += err[i]; ec++; }
  const meanErr = ec ? es / ec : 0;
  const toScore = (e) => Math.round(clamp(100 - (e - 4) * 3.2, 0, 100));

  // phases (in your clip) + their scores
  const phases = U.phases.map(([a, b], k) => {
    let s = 0, c = 0;
    for (let i = a; i <= b; i++) { s += err[i]; c++; }
    return { name: sport.phases[k], a, b, score: toScore(c ? s / c : meanErr) };
  });

  // find the biggest, most consistent differences in each phase
  const cands = [], good = [];
  phases.forEach((ph, pk) => {
    const pw = pk === 2 ? 1.5 : pk === 0 ? 0.8 : 1;
    for (const mt of METRICS) {
      let s = 0, c = 0, worst = ph.a, wv = 0, su = 0, sr = 0;
      for (let i = ph.a; i <= ph.b; i++) {
        const d = diffs[i]; if (!d) continue;
        s += d[mt.key]; c++;
        su += U.m[i][mt.key]; sr += R.m[Math.round(map[i])][mt.key];
        if (Math.abs(d[mt.key]) > Math.abs(wv)) { wv = d[mt.key]; worst = i; }
      }
      if (!c) continue;
      const mean = s / c;
      const importance = (Math.abs(mean) / mt.thr) * (wts[mt.key] ?? 1) * pw;
      const item = { metric: mt, phase: ph.name, phaseIndex: pk, diff: mean, user: su / c, ref: sr / c, frame: worst, importance };
      if (Math.abs(mean) >= mt.thr) cands.push(item);
      else if (pk === 2) good.push(item);
    }
  });
  cands.sort((x, y) => y.importance - x.importance);
  const issues = [], seen = new Set();
  for (const c of cands) {
    const id = c.metric.kind + (c.metric.key[0] === 'l' || c.metric.key[0] === 'r' ? c.metric.key : '');
    if (seen.has(c.metric.key)) continue;
    seen.add(c.metric.key);
    // same problem on both sides in the same phase -> one "both" fix
    if (PLURAL[c.metric.kind]) {
      const other = (c.metric.key[0] === 'l' ? 'r' : 'l') + c.metric.key.slice(1);
      const twin = cands.find((x) => x.metric.key === other && x.phaseIndex === c.phaseIndex && Math.sign(x.diff) === Math.sign(c.diff));
      if (twin && !seen.has(other)) {
        seen.add(other);
        c.metric = { ...c.metric, name: PLURAL[c.metric.kind], joints: [c.metric.joint, twin.metric.joint] };
        c.diff = (c.diff + twin.diff) / 2; c.user = (c.user + twin.user) / 2; c.ref = (c.ref + twin.ref) / 2;
      }
    }
    const adv = adviceFor(c.metric, c.diff, c.phase, c.user, c.ref);
    const unit = c.metric.kind === 'stance' ? '×' : '°';
    const fmtv = (v) => (unit === '×' ? `${v.toFixed(1)}× hip width` : `${Math.round(v)}°`);
    issues.push({ ...c, ...adv, id, detail: `You: ${fmtv(c.user)} · Reference: ${fmtv(c.ref)}` });
    if (issues.length >= 6) break;
  }

  // tempo: time from start to the key moment, and from the key moment to the end
  const tU1 = (U.key - ua) / user.fps, tR1 = (R.key - ra) / ref.fps;
  const tU2 = (ub - U.key) / user.fps, tR2 = (rb - R.key) / ref.fps;
  const tempo = { you: [tU1, tU2], ref: [tR1, tR2] };
  if (tR1 > 0.25 && (tU1 / tR1 < 0.75 || tU1 / tR1 > 1.33)) {
    const faster = tU1 < tR1;
    issues.push({
      id: 'tempo', metric: { kind: 'tempo', joint: -4, name: 'tempo' }, phase: sport.phases[1], phaseIndex: 1, frame: Math.round((ua + U.key) / 2),
      importance: Math.abs(Math.log(tU1 / tR1)) * 2,
      title: faster ? `Your ${sport.phases[1].toLowerCase()} is rushed` : `Your ${sport.phases[1].toLowerCase()} is slow`,
      tip: faster ? `Take more time before the ${sport.phases[2].toLowerCase()}: you take ${tU1.toFixed(2)} s, the correct form takes ${tR1.toFixed(2)} s.`
        : `Speed it up: you take ${tU1.toFixed(2)} s, the correct form takes ${tR1.toFixed(2)} s.`,
      detail: `You: ${tU1.toFixed(2)} s · Reference: ${tR1.toFixed(2)} s`,
    });
  }

  // head stability (how much the head moves around the hips)
  const headVar = (body, an, [a, b]) => {
    const pts = [];
    for (let i = a; i <= b; i++) { const m = an.m[i]; const P = body.frames[i]; if (!m || !P) continue; const v = sub(g(P, J.nose), m.hipM); pts.push([dot(v, m.across), v[1], dot(v, m.fwd)]); }
    const mean = pts.reduce((s, p) => addv(s, p), [0, 0, 0]).map((v) => v / Math.max(1, pts.length));
    return Math.sqrt(pts.reduce((s, p) => s + dot(sub(p, mean), sub(p, mean)), 0) / Math.max(1, pts.length)) / body.H;
  };
  const hu = headVar(user, U, U.range), hr = headVar(ref, R, R.range);
  if (hr > 0 && hu > hr * 1.6 && hu - hr > 0.02 && sportKey !== 'dance' && sportKey !== 'running') {
    issues.push({ id: 'head', metric: { kind: 'head', joint: J.nose, name: 'head' }, phase: 'whole motion', phaseIndex: 2, frame: U.key,
      importance: (hu / hr) * 0.6, title: 'Your head moves too much',
      tip: `Keep your head steadier: it moves about ${Math.round((hu / hr - 1) * 100)}% more than the correct form.`,
      detail: `Head movement: you ${(hu * 100).toFixed(1)} · reference ${(hr * 100).toFixed(1)}` });
  }
  issues.sort((x, y) => y.importance - x.importance);

  const strengths = good.filter((x) => x.metric.kind !== 'stance').sort((x, y) => x.importance - y.importance).slice(0, 4)
    .map((x) => `${x.metric.name[0].toUpperCase() + x.metric.name.slice(1)} matches the reference at ${sport.phases[2].toLowerCase()}`);

  return { sport, U, R, map, diffs, err, score: Math.round(0.6 * toScore(meanErr) + 0.4 * Math.min(...phases.map((p) => p.score))), meanErr, phases, issues: issues.slice(0, 6), strengths, tempo,
    refPhases: R.phases.map(([a, b], k) => ({ name: sport.phases[k], a, b })) };
}

// ---------- 4. put both skeletons on one stage ----------
export function makeStage(user, ref, result) {
  const circMean = (body, an, [a, b]) => {
    let s = 0, c = 0;
    for (let i = a; i <= b; i++) { const m = an.m[i]; if (m) { s += Math.sin(m.yaw); c += Math.cos(m.yaw); } }
    return Math.atan2(s, c);
  };
  const U = result.U || analyzeOne(user, 'other');
  const yawU = circMean(user, U, U.range);
  const prep = (body, an, rot) => {
    const r0 = body.root[an.range[0]], c = Math.cos(rot), s = Math.sin(rot);
    // smooth curve through the captured frames, so slow motion stays fluid
    const cr = (p0, p1, p2, p3, u) => p1 + 0.5 * u * (p2 - p0 + u * (2 * p0 - 5 * p1 + 4 * p2 - p3 + u * (3 * (p1 - p2) + p3 - p0)));
    return (fi, inPlace) => {
      const i = clamp(fi, 0, body.n - 1), i1 = Math.floor(i), u = i - i1, id = [i1 - 1, i1, i1 + 1, i1 + 2].map((q) => clamp(q, 0, body.n - 1));
      const F = id.map((q) => body.frames[q]), T = id.map((q) => body.root[q]);
      if (F.some((f) => !f)) return null;
      const t = [0, 1, 2].map((k) => cr(T[0][k], T[1][k], T[2][k], T[3][k], u) - (k === 1 ? 0 : r0[k]));
      if (inPlace) t[0] = t[2] = 0;
      const out = new Float32Array(99);
      for (let k = 0; k < 33; k++) {
        const v = [0, 1, 2].map((q) => cr(F[0][k * 3 + q], F[1][k * 3 + q], F[2][k * 3 + q], F[3][k * 3 + q], u) + t[q]);
        out[k * 3] = c * v[0] + s * v[2]; out[k * 3 + 1] = v[1]; out[k * 3 + 2] = -s * v[0] + c * v[2]; // both face the same way
      }
      return rebuild(out);
    };
  };
  const userPose = prep(user, U, 0);
  let refPose = null;
  if (ref && result.R) {
    const yawR = circMean(ref, result.R, result.R.range);
    // MediaPipe yaw is measured on the hip line; rotate the reference onto the user
    refPose = prep(ref, result.R, -(yawU - yawR));
  }
  const m0 = U.m[U.key] || U.m.find(Boolean);
  return { userPose, refPose, facing: m0 ? m0.fwd : [0, 0, 1], across: m0 ? m0.across : [1, 0, 0], H: user.H };
}
