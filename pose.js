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
async function captureByPlaying(video, lm, fps, n, onTick) {
  if (!video.requestVideoFrameCallback) return null;
  const dur = video.duration;
  const samples = [];
  video.pause();
  video.muted = true;
  await seekTo(video, 0);
  video.playbackRate = fps > 24 ? 0.5 : 0.75;
  await new Promise((resolve) => {
    let done = false, lastSeen = performance.now();
    const finish = () => { if (!done) { done = true; clearInterval(dog); video.pause(); resolve(); } };
    const onVF = (now, meta) => {
      if (done) return;
      lastSeen = performance.now();
      lastTs += 34; // MediaPipe needs ever-increasing timestamps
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
  if (samples.length < n * 0.35) return null; // too few frames: not reliable
  samples.sort((x, y) => x.t - y.t);
  const frames = new Array(n).fill(null), world = new Array(n).fill(null);
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = i / fps;
    while (j + 1 < samples.length && Math.abs(samples[j + 1].t - t) <= Math.abs(samples[j].t - t)) j++;
    if (Math.abs(samples[j].t - t) <= 1.5 / fps) { frames[i] = samples[j].img; world[i] = samples[j].world; }
  }
  return { frames, world };
}

// Capture the pose in every frame of the video.
// Returns { fps, aspect, frames, world, duration }
//   frames: [Float32Array(33*4) | null]  image coords (x,y in 0..1, z, visibility)
//   world:  [Float32Array(33*4) | null]  real 3D coords in metres, hips at origin
export async function capturePoses(video, { fps = 20, kind = 'full', onProgress, onFrame, label = 'Capturing moves', fast = false } = {}) {
  onProgress?.(0, 'Loading the AI body tracker…');
  const lm = await getLandmarker(kind);
  const dur = video.duration;
  const n = Math.max(1, Math.floor(dur * fps));
  const aspect = video.videoWidth / video.videoHeight;
  let frames = null, world = null;
  if (fast) {
    let k = 0;
    const got = await captureByPlaying(video, lm, fps, n, (f, img) => {
      if (k++ % 3 === 0) { onProgress?.(f, `${label}… ${Math.round(100 * f)}%`); onFrame?.(img, aspect); }
    });
    if (got) ({ frames, world } = got);
  }
  if (!frames) {
    // SLOW but always works: jump to each frame
    frames = new Array(n).fill(null);
    world = new Array(n).fill(null);
    video.pause();
    for (let i = 0; i < n; i++) {
      await seekTo(video, Math.min(dur - 0.001, i / fps));
      lastTs += Math.round(1000 / fps);
      let res = null;
      try { res = lm.detectForVideo(video, lastTs); } catch (e) { console.warn(e); }
      const r = toArrays(res);
      frames[i] = r.img; world[i] = r.world;
      if (i % 3 === 0) {
        onProgress?.(i / n, `${label}… ${Math.round((100 * i) / n)}%`);
        onFrame?.(frames[i], aspect);
      }
    }
  }
  fillAndSmooth(frames);
  fillAndSmooth(world);
  onProgress?.(1, 'Done');
  return { fps, aspect, frames, world, duration: dur };
}

// Fill short gaps (≤0.5 s) and smooth jitter with a small Gaussian.
function fillAndSmooth(frames) {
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
  const w = [0.06, 0.24, 0.4, 0.24, 0.06];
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

const COLORS = { L: '#4fd1ff', R: '#ff6b9a', C: '#e8e8f0' };

// Draw a stick figure. box = {x,y,w,h} area of the canvas the video occupies.
export function drawSkeleton(ctx, pose, box, { mirror = false, glow = 0, lineScale = 1, fit = false, aspect = 1 } = {}) {
  if (!pose) return;
  let mapX, mapY;
  if (fit) {
    // centre & scale the body to fill the box (for thumbnails / stick-only view)
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    for (let k = 0; k < N_LM; k++) {
      if (k > 0 && k < 11) continue;
      const x = pose[k * 4] * aspect, y = pose[k * 4 + 1];
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    const hy = maxY - minY, hx = maxX - minX;
    const s = 0.8 * Math.min(box.h / (hy * 1.15 || 1), box.w / (hx || 1));
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2 - hy * 0.05;
    mapX = (x) => box.x + box.w / 2 + (x * aspect - cx) * s * (mirror ? -1 : 1);
    mapY = (y) => box.y + box.h / 2 + (y - cy) * s;
  } else {
    mapX = (x) => box.x + (mirror ? 1 - x : x) * box.w;
    mapY = (y) => box.y + y * box.h;
  }
  const P = (k) => [mapX(pose[k * 4]), mapY(pose[k * 4 + 1])];
  const base = Math.max(2, Math.min(box.w, box.h) / 70) * lineScale;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (glow > 0) { ctx.shadowColor = '#fff'; ctx.shadowBlur = 18 * glow; }
  for (const [a, b, side] of BONES) {
    const [x1, y1] = P(a), [x2, y2] = P(b);
    ctx.strokeStyle = COLORS[side];
    ctx.lineWidth = base * (1 + 0.6 * glow);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  // head
  const [sx1, sy1] = P(11), [sx2, sy2] = P(12);
  const [nx, ny] = P(0);
  const shoulderW = Math.hypot(sx1 - sx2, sy1 - sy2);
  const r = Math.max(base * 2, shoulderW * 0.32);
  ctx.strokeStyle = COLORS.C;
  ctx.lineWidth = base;
  ctx.beginPath(); ctx.arc(nx, ny, r, 0, Math.PI * 2); ctx.stroke();
  // neck
  ctx.beginPath(); ctx.moveTo((sx1 + sx2) / 2, (sy1 + sy2) / 2); ctx.lineTo(nx, ny + r); ctx.stroke();
  // joints
  ctx.fillStyle = '#fff';
  for (const k of [13, 14, 15, 16, 25, 26, 27, 28]) {
    const [x, y] = P(k);
    ctx.beginPath(); ctx.arc(x, y, base * 0.9, 0, Math.PI * 2); ctx.fill();
  }
  ctx.shadowBlur = 0;
}
