// pose.js — AI motion capture with Google MediaPipe Pose Landmarker.
// Free (Apache-2.0), runs on the phone's own chip. 33 body points per frame.

const TASKS_VER = '0.10.14';
const VISION_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VER}/vision_bundle.mjs`;
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VER}/wasm`;
const MODEL_URL = (kind) =>
  `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_${kind}/float16/latest/pose_landmarker_${kind}.task`;

export const N_LM = 33;
export const LM = {
  nose: 0, lEar: 7, rEar: 8,
  lSh: 11, rSh: 12, lEl: 13, rEl: 14, lWr: 15, rWr: 16,
  lHip: 23, rHip: 24, lKn: 25, rKn: 26, lAn: 27, rAn: 28,
  lHeel: 29, rHeel: 30, lToe: 31, rToe: 32,
};

// Bones to draw. side: 'L' = dancer's left, 'R' = dancer's right, 'C' = centre
export const BONES = [
  [11, 12, 'C'], [11, 23, 'L'], [12, 24, 'R'], [23, 24, 'C'],
  [11, 13, 'L'], [13, 15, 'L'], [12, 14, 'R'], [14, 16, 'R'],
  [23, 25, 'L'], [25, 27, 'L'], [27, 29, 'L'], [29, 31, 'L'], [27, 31, 'L'],
  [24, 26, 'R'], [26, 28, 'R'], [28, 30, 'R'], [30, 32, 'R'], [28, 32, 'R'],
];

let visionMod = null;
let landmarker = null;
let landmarkerKind = null;
let lastTs = 0;

async function getLandmarker(kind) {
  if (landmarker && landmarkerKind === kind) return landmarker;
  if (!visionMod) visionMod = await import(VISION_URL);
  const { FilesetResolver, PoseLandmarker } = visionMod;
  const fileset = await FilesetResolver.forVisionTasks(WASM_URL);
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL_URL(kind), delegate },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.4,
    minPosePresenceConfidence: 0.4,
    minTrackingConfidence: 0.4,
  });
  try {
    landmarker = await PoseLandmarker.createFromOptions(fileset, opts('GPU'));
  } catch (e) {
    console.warn('GPU not available, using CPU', e);
    landmarker = await PoseLandmarker.createFromOptions(fileset, opts('CPU'));
  }
  landmarkerKind = kind;
  return landmarker;
}

function seekTo(video, t) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    const onSeeked = () => {
      video.removeEventListener('seeked', onSeeked);
      // wait until the new frame is actually painted (if supported)
      if (video.requestVideoFrameCallback) {
        video.requestVideoFrameCallback(() => finish());
        setTimeout(finish, 120);
      } else finish();
    };
    video.addEventListener('seeked', onSeeked);
    video.currentTime = t;
    setTimeout(finish, 1500); // safety
  });
}

function toArrays(res) {
  const pack = (p) => {
    if (!p) return null;
    const a = new Float32Array(N_LM * 4);
    for (let k = 0; k < N_LM; k++) {
      a[k * 4] = p[k].x; a[k * 4 + 1] = p[k].y; a[k * 4 + 2] = p[k].z;
      a[k * 4 + 3] = p[k].visibility ?? 1;
    }
    return a;
  };
  return { img: pack(res?.landmarks?.[0]), world: pack(res?.worldLandmarks?.[0]) };
}

// FAST: play the video (slowed down) and analyse every frame as it is shown.
// Needs the video to be visible on screen. Returns null if the browser can't do it.
async function captureByPlaying(video, lm, fps, n, onTick, stop) {
  if (!video.requestVideoFrameCallback) return null;
  const dur = video.duration;
  const samples = [];
  video.pause();
  video.muted = true;
  await seekTo(video, 0);
  // time the AI on this device, then play slowly enough that it sees every frame
  let ms = 0;
  for (let i = 0; i < 5; i++) { lastTs += 34; const t0 = performance.now(); try { lm.detectForVideo(video, lastTs); } catch (e) { console.warn(e); } if (i > 1) ms = Math.max(ms, performance.now() - t0); }
  captureByPlaying.ms = ms;
  if (ms > 170) return null; // slow device: stepping frame by frame is more reliable
  video.playbackRate = Math.max(0.1, Math.min(0.75, 1000 / ((ms * 1.25 + 10) * fps)));
  let lastMedia = -1;
  await new Promise((resolve) => {
    let done = false, lastSeen = performance.now();
    const finish = () => { if (!done) { done = true; clearInterval(dog); video.pause(); resolve(); } };
    const onVF = (now, meta) => {
      if (done) return;
      if (stop?.()) return finish();
      lastSeen = performance.now();
      lastTs += lastMedia >= 0 ? Math.max(1, Math.round((meta.mediaTime - lastMedia) * 1000)) : 34; // real time between frames
      lastMedia = meta.mediaTime;
      let res = null;
      try { res = lm.detectForVideo(video, lastTs); } catch (e) { console.warn(e); }
      const smp = { t: meta.mediaTime, ...toArrays(res) };
      samples.push(smp);
      onTick?.(Math.min(1, smp.t / dur), smp.img);
      if (video.ended || smp.t >= dur - 0.04) return finish();
      video.requestVideoFrameCallback(onVF);
    };
    // if frames stop arriving (tab hidden etc.), give up and use the slow method
    const dog = setInterval(() => { if (performance.now() - lastSeen > 2500) finish(); }, 500);
    video.requestVideoFrameCallback(onVF);
    video.addEventListener('ended', finish, { once: true });
    video.play().catch(finish);
  });
  video.playbackRate = 1;
  if (!samples.length) return null;
  samples.sort((x, y) => x.t - y.t);
  const frames = new Array(n).fill(null), world = new Array(n).fill(null), have = new Array(n).fill(false);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = i / fps;
    while (j + 1 < samples.length && Math.abs(samples[j + 1].t - t) <= Math.abs(samples[j].t - t)) j++;
    if (Math.abs(samples[j].t - t) <= 0.75 / fps) { have[i] = true; frames[i] = samples[j].img; world[i] = samples[j].world; }
  }
  return { frames, world, have };
}

// Capture the pose in every frame of the video.
// Returns { fps, aspect, frames, world, duration }
//   frames: [Float32Array(33*4) | null]  image coords (x,y in 0..1, z, visibility)
//   world:  [Float32Array(33*4) | null]  real 3D coords in metres, hips at origin
export async function capturePoses(video, { fps = 20, kind = 'full', onProgress, onFrame, label = 'Capturing moves', fast = false, stop } = {}) {
  onProgress?.(0, 'Loading the AI body tracker…');
  const lm = await getLandmarker(kind);
  const dur = video.duration;
  const n = Math.max(1, Math.floor(dur * fps));
  const aspect = video.videoWidth / video.videoHeight;
  let frames = null, world = null, have = null;
  if (fast) {
    let k = 0;
    const got = await captureByPlaying(video, lm, fps, n, (f, img) => {
      if (k++ % 3 === 0) { onProgress?.(f, `${label}… ${Math.round(100 * f)}%`); onFrame?.(img, aspect); }
    }, stop);
    if (stop?.()) throw new DOMException('Stopped', 'AbortError');
    if (got) ({ frames, world, have } = got);
  }
  frames ??= new Array(n).fill(null); world ??= new Array(n).fill(null); have ??= new Array(n).fill(false);
  // step to any stretch the playback missed (single missed frames are filled in from their neighbours)
  const todo = []; for (let i = 0; i < n; i++) if (!have[i] && (!have[i - 1] || !have[i + 1])) todo.push(i);
  capturePoses.stats = { n, missed: todo.length, ms: captureByPlaying.ms };
  if (todo.length) {
    video.pause();
    for (let q = 0; q < todo.length; q++) {
      const i = todo[q];
      if (stop?.()) throw new DOMException('Stopped', 'AbortError');
      await seekTo(video, Math.min(dur - 0.001, (i + 0.5) / fps));
      lastTs += q && todo[q - 1] === i - 1 ? Math.round(1000 / fps) : 400;
      let res = null;
      try { res = lm.detectForVideo(video, lastTs); } catch (e) { console.warn(e); }
      const r = toArrays(res);
      frames[i] = r.img; world[i] = r.world;
      if (q % 3 === 0) { onProgress?.(todo.length === n ? i / n : 0.96 + (0.04 * q) / todo.length, `${label}… ${Math.round((100 * i) / n)}%`); onFrame?.(frames[i], aspect); }
    }
  }
  fillAndSmooth(frames);
  fillAndSmooth(world, [0, 0.12, 0.76, 0.12, 0]); // light touch: motion3d.js does the real smoothing
  onProgress?.(1, 'Done');
  return { fps, aspect, frames, world, duration: dur };
}

// Fill short gaps (≤0.5 s) and smooth jitter with a small Gaussian.
export function fillAndSmooth(frames, w = [0.06, 0.24, 0.4, 0.24, 0.06]) {
  const n = frames.length;
  // gap fill by linear interpolation
  let i = 0;
  while (i < n) {
    if (frames[i]) { i++; continue; }
    let j = i;
    while (j < n && !frames[j]) j++;
    const a = frames[i - 1], b = frames[j];
    if (a && b && j - i <= 10) {
      for (let k = i; k < j; k++) {
        const t = (k - i + 1) / (j - i + 1);
        const f = new Float32Array(a.length);
        for (let q = 0; q < a.length; q++) f[q] = a[q] + (b[q] - a[q]) * t;
        frames[k] = f;
      }
    }
    i = j;
  }
  const src = frames.map((f) => (f ? f.slice() : null));
  for (let k = 0; k < n; k++) {
    if (!src[k]) continue;
    const out = frames[k];
    for (let q = 0; q < out.length; q++) {
      if (q % 4 === 3) continue; // keep visibility raw
      let s = 0, ws = 0;
      for (let d = -2; d <= 2; d++) {
        const f = src[k + d];
        if (f) { s += f[q] * w[d + 2]; ws += w[d + 2]; }
      }
      out[q] = s / ws;
    }
  }
}

// Pose at any time t (seconds), interpolated between captured frames.
export function poseAt(cap, t) {
  if (!cap) return null;
  const x = t * cap.fps;
  const i0 = Math.floor(x), i1 = i0 + 1;
  const a = cap.frames[Math.max(0, Math.min(cap.frames.length - 1, i0))];
  const b = cap.frames[Math.max(0, Math.min(cap.frames.length - 1, i1))];
  if (!a) return b; if (!b) return a;
  const u = x - i0;
  const out = new Float32Array(a.length);
  for (let q = 0; q < a.length; q++) out[q] = a[q] + (b[q] - a[q]) * u;
  return out;
}

const COLORS = { L: '#e6f23a', R: '#ff6a3d', C: '#ffffff' };

// Draw thin body lines over the video. box = {x,y,w,h} area of the canvas the video occupies.
export function drawSkeleton(ctx, pose, box, { mirror = false, glow = 0, lineScale = 1, color = null } = {}) {
  if (!pose) return;
  const P = (k) => [box.x + (mirror ? 1 - pose[k * 4] : pose[k * 4]) * box.w, box.y + pose[k * 4 + 1] * box.h];
  const base = Math.max(1.5, Math.min(box.w, box.h) / 130) * lineScale * (1 + 0.5 * glow);
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const pass of [0, 1]) for (const [a, b, side] of BONES) {
    const [x1, y1] = P(a), [x2, y2] = P(b);
    ctx.strokeStyle = pass ? color || COLORS[side] : 'rgba(6,26,20,.55)'; ctx.lineWidth = pass ? base : base * 2.4;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  for (const k of [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) {
    const [x, y] = P(k); ctx.beginPath(); ctx.arc(x, y, base * 1.5, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = base * 0.6; ctx.strokeStyle = '#0b2a20'; ctx.stroke();
  }
}
