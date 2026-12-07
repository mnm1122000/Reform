// motion3d.js — Reform's form-comparison engine (pure JS, runs on the phone).
//  1. buildBody: MediaPipe 3D landmarks -> y-up 3D skeleton in metres (+ travel from the image)
//  2. metrics:   joint angles, lean, shoulder turn, stance for every frame
//  3. compare:   finds the active part of each clip, lines the two motions up in time (DTW),
//                scores them, splits into phases and writes plain-words fixes
//  4. aligner:   puts both skeletons on one stage (same size, same facing, feet on the floor)

// ---------- sports ----------
export const SPORTS = {
  golf: { name: 'Golf swing', emoji: '⛳', event: 'wristSpeed', phases: ['Address', 'Backswing', 'Impact', 'Follow-through'],
    weights: { fwdLean: 1.6, turn: 1.6, lElbow: 1.3, rElbow: 1.3, lKnee: 1.2, rKnee: 1.2 } },
  bowling: { name: 'Bowling', emoji: '🎳', event: 'wristSpeed', phases: ['Stance', 'Approach & swing', 'Release', 'Follow-through'],
    weights: { fwdLean: 1.4, lKnee: 1.3, rKnee: 1.3, lHip: 1.2, rHip: 1.2 } },
  badminton: { name: 'Badminton', emoji: '🏸', event: 'wristSpeed', phases: ['Ready', 'Preparation', 'Contact', 'Follow-through'],
    weights: { lShoulder: 1.4, rShoulder: 1.4, lElbow: 1.4, rElbow: 1.4, turn: 1.3 } },
  tennis: { name: 'Tennis / padel', emoji: '🎾', event: 'wristSpeed', phases: ['Ready', 'Preparation', 'Contact', 'Follow-through'],
    weights: { lShoulder: 1.3, rShoulder: 1.3, lElbow: 1.3, rElbow: 1.3, turn: 1.5 } },
  basketball: { name: 'Basketball shot', emoji: '🏀', event: 'wristSpeed', phases: ['Set', 'Dip & rise', 'Release', 'Follow-through'],
    weights: { lElbow: 1.4, rElbow: 1.4, lKnee: 1.3, rKnee: 1.3, lShoulder: 1.3, rShoulder: 1.3 } },
  football: { name: 'Football kick', emoji: '⚽', event: 'ankleSpeed', phases: ['Approach', 'Plant & backswing', 'Contact', 'Follow-through'],
    weights: { lKnee: 1.5, rKnee: 1.5, lHip: 1.5, rHip: 1.5, sideLean: 1.2 } },
  squat: { name: 'Squat / lifting', emoji: '🏋️', event: 'hipLow', phases: ['Start', 'Lowering', 'Bottom', 'Rising'],
    weights: { lKnee: 1.6, rKnee: 1.6, lHip: 1.6, rHip: 1.6, fwdLean: 1.6, lElbow: 0.3, rElbow: 0.3, lShoulder: 0.4, rShoulder: 0.4 } },
  running: { name: 'Running', emoji: '🏃', event: 'ankleSpeed', phases: ['Start', 'Drive', 'Peak', 'Recovery'],
    weights: { lKnee: 1.3, rKnee: 1.3, fwdLean: 1.3 } },
  dance: { name: 'Dance move', emoji: '💃', event: 'wristSpeed', phases: ['Start', 'Build-up', 'Hit', 'Finish'], weights: {} },
  other: { name: 'Any movement', emoji: '✨', event: 'wristSpeed', phases: ['Start', 'Build-up', 'Key moment', 'Finish'], weights: {} },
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
export function buildBody(cap, { mirror = false } = {}) {
  const n = cap.world.length;
  const frames = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    const w = cap.world[i];
    if (!w) continue;
    const P = new Float32Array(99);
    for (let k = 0; k < 33; k++) {
      const s = mirror ? MIRROR[k] : k;
      // MediaPipe world: x right, y down, z away from camera  ->  ours: x right, y up, z toward viewer
      P[k * 3] = (mirror ? -1 : 1) * w[s * 4];
      P[k * 3 + 1] = -w[s * 4 + 1];
      P[k * 3 + 2] = -w[s * 4 + 2];
    }
    frames[i] = P;
  }
  // fill missing frames with the nearest captured one
  let last = null;
  for (let i = 0; i < n; i++) { if (frames[i]) last = frames[i]; else if (last) frames[i] = last; }
  last = null;
  for (let i = n - 1; i >= 0; i--) { if (frames[i]) last = frames[i]; else if (last) frames[i] = last; }
  const valid = frames.some(Boolean);

  // Straighten camera tilt: on average the line from the ankles to the hips points straight up.
  // (Phones filmed from low or high angles otherwise make the whole body lean.)
  {
    let ux = 0, uy = 0, uz = 0;
    for (const P of frames) {
      if (!P) continue;
      const v = norm(sub(mid(g(P, J.lHip), g(P, J.rHip)), mid(g(P, J.lAn), g(P, J.rAn))));
      ux += v[0]; uy += v[1]; uz += v[2];
    }
    const u = norm([ux, uy, uz]);
    const ang = Math.acos(clamp(u[1], -1, 1));
    if (ang > 0.01 && ang < (40 * Math.PI) / 180) {
      const ax = norm(cross(u, [0, 1, 0]));
      const c = Math.cos(ang), s = Math.sin(ang), t = 1 - c;
      const [x, y, z] = ax;
      const Rm = [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
      const done = new Set();
      for (const P of frames) {
        if (!P || done.has(P)) continue; // gap frames share arrays; rotate each once
        done.add(P);
        for (let k = 0; k < 33; k++) {
          const a = P[k * 3], b = P[k * 3 + 1], d = P[k * 3 + 2];
          P[k * 3] = Rm[0] * a + Rm[1] * b + Rm[2] * d;
          P[k * 3 + 1] = Rm[3] * a + Rm[4] * b + Rm[5] * d;
          P[k * 3 + 2] = Rm[6] * a + Rm[7] * b + Rm[8] * d;
        }
      }
    }
  }

  // body size (torso + leg) in metres
  const sizes = [], scales = [];
  for (let i = 0; i < n; i++) {
    const P = frames[i];
    if (!P) continue;
    const hipM = mid(g(P, J.lHip), g(P, J.rHip)), shM = mid(g(P, J.lSh), g(P, J.rSh));
    const leg = (len(sub(g(P, J.lHip), g(P, J.lKn))) + len(sub(g(P, J.lKn), g(P, J.lAn))) +
      len(sub(g(P, J.rHip), g(P, J.rKn))) + len(sub(g(P, J.rKn), g(P, J.rAn)))) / 2;
    const torso = len(sub(shM, hipM));
    sizes.push(torso + leg);
    const img = cap.frames[i];
    if (img) {
      const ix = (k) => img[k * 4] * cap.aspect, iy = (k) => img[k * 4 + 1];
      const it = Math.hypot((ix(11) + ix(12)) / 2 - (ix(23) + ix(24)) / 2, (iy(11) + iy(12)) / 2 - (iy(23) + iy(24)) / 2);
      if (it > 0.01) scales.push(torso / it);
    }
  }
  const H = median(sizes) || 0.9;
  // travel across the floor comes from the image (world landmarks are always hip-centred)
  const sc = median(scales) || 1;
  const root = new Array(n).fill(null).map(() => [0, 0]);
  let x0 = null, y0 = null;
  for (let i = 0; i < n; i++) {
    const img = cap.frames[i];
    if (!img) { if (i > 0) root[i] = root[i - 1].slice(); continue; }
    const hx = ((img[23 * 4] + img[24 * 4]) / 2) * cap.aspect, hy = (img[23 * 4 + 1] + img[24 * 4 + 1]) / 2;
    if (x0 == null) { x0 = hx; y0 = hy; }
    root[i] = [(mirror ? -1 : 1) * (hx - x0) * sc, -(hy - y0) * sc];
  }
  return { n, fps: cap.fps, frames, root, H, mirror, valid };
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
    for (const k of ids) s = Math.max(s, len(sub(addv(g(B, k), [body.root[i][0], body.root[i][1], 0]), addv(g(A, k), [body.root[i - 1][0], body.root[i - 1][1], 0]))));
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

// the key moment: impact / release / contact / bottom of a squat
export function keyEvent(body, range, kind) {
  const [a, b] = range;
  if (kind === 'hipLow') {
    let best = a, by = Infinity;
    for (let i = a; i <= b; i++) {
      const P = body.frames[i]; if (!P) continue;
      const y = (P[J.lHip * 3 + 1] + P[J.rHip * 3 + 1]) / 2 + body.root[i][1] - Math.min(P[J.lAn * 3 + 1], P[J.rAn * 3 + 1]);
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
        : { title: `${Is} too straight ${when}`, tip: `Bend ${your} about ${d} more. Stay soft and athletic.` };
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

export function compare(user, ref, sportKey) {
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
      tip: faster ? `Take more time before the ${sport.phases[2].toLowerCase()}: you take ${tU1.toFixed(2)} s, the reference takes ${tR1.toFixed(2)} s.`
        : `Speed it up: you take ${tU1.toFixed(2)} s, the reference takes ${tR1.toFixed(2)} s.`,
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
      tip: `Keep your head steadier: it moves about ${Math.round((hu / hr - 1) * 100)}% more than the reference.`,
      detail: `Head movement: you ${(hu * 100).toFixed(1)} · reference ${(hr * 100).toFixed(1)}` });
  }
  issues.sort((x, y) => y.importance - x.importance);

  const strengths = good.filter((x) => x.metric.kind !== 'stance').sort((x, y) => x.importance - y.importance).slice(0, 4)
    .map((x) => `${x.metric.name[0].toUpperCase() + x.metric.name.slice(1)} matches the reference at ${sport.phases[2].toLowerCase()}`);

  return { sport, U, R, map, diffs, err, score: toScore(meanErr), meanErr, phases, issues: issues.slice(0, 6), strengths, tempo,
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
  const prep = (body, an, rot, scale) => {
    const ground = (() => {
      let lo = Infinity;
      for (let i = an.range[0]; i <= an.range[1]; i++) {
        const P = body.frames[i]; if (!P) continue;
        for (const k of [J.lHeel, J.rHeel, J.lToe, J.rToe, J.lAn, J.rAn]) lo = Math.min(lo, P[k * 3 + 1] + body.root[i][1]);
      }
      return Number.isFinite(lo) ? lo : 0;
    })();
    const r0 = body.root[an.range[0]];
    const c = Math.cos(rot), s = Math.sin(rot);
    return (fi, inPlace) => {
      const i = clamp(fi, 0, body.n - 1), i0 = Math.floor(i), i1 = Math.min(body.n - 1, i0 + 1), u = i - i0;
      const A = body.frames[i0], B = body.frames[i1];
      if (!A || !B) return null;
      const ra = body.root[i0], rb = body.root[i1];
      const rx = inPlace ? 0 : (ra[0] + (rb[0] - ra[0]) * u) - r0[0];
      const ry = (ra[1] + (rb[1] - ra[1]) * u);
      const out = new Float32Array(99);
      for (let k = 0; k < 33; k++) {
        const x = A[k * 3] + (B[k * 3] - A[k * 3]) * u + rx;
        const y = A[k * 3 + 1] + (B[k * 3 + 1] - A[k * 3 + 1]) * u + ry - ground;
        const z = A[k * 3 + 2] + (B[k * 3 + 2] - A[k * 3 + 2]) * u;
        // rotate around the vertical axis so both athletes face the same way
        out[k * 3] = scale * (c * x + s * z);
        out[k * 3 + 1] = scale * y;
        out[k * 3 + 2] = scale * (-s * x + c * z);
      }
      return out;
    };
  };
  const userPose = prep(user, U, 0, 1);
  let refPose = null;
  if (ref && result.R) {
    const yawR = circMean(ref, result.R, result.R.range);
    // MediaPipe yaw is measured on the hip line; rotate the reference onto the user
    refPose = prep(ref, result.R, -(yawU - yawR), user.H / ref.H);
  }
  const m0 = U.m[U.key] || U.m.find(Boolean);
  return { userPose, refPose, facing: m0 ? m0.fwd : [0, 0, 1], across: m0 ? m0.across : [1, 0, 0], H: user.H };
}
