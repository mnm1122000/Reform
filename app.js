// app.js — 8Count: wires the screen, audio counts, motion capture and breakdown together.
import { decodeToMono, analyzeSignal, halveBeats, doubleBeats } from './beat.js';
import { capturePoses, poseAt, drawSkeleton } from './pose.js';
import { buildBreakdown } from './describe.js';
import { buildBody, analyzeOne, makeStage } from './motion3d.js';
import { Stage, snapPoses } from './viewer3d.js';
import { motionAt } from './motions.js';
import { helperAvailable, fetchViaHelper, linkGuideHtml, siteName } from './links.js';
import { $, icon, esc, toast, setSeg, fillRange } from './ui.js';

const video = $('video'), overlay = $('overlay'), stage = $('stage');

// saved preferences
const PREF_KEY = '8count-prefs';
const prefs = Object.assign(
  { sound: 'songcounts', view: 'split', mirror: false, sync: 0, vibrate: false, speed: 1 },
  JSON.parse(localStorage.getItem(PREF_KEY) || '{}'),
);
const savePrefs = () => localStorage.setItem(PREF_KEY, JSON.stringify(prefs));

const S = {
  file: null, url: null, cap: null,
  beats: [], offset: 0, bpm: 0, noMusic: false,
  breakdown: [], loopRow: null, cells: new Map(), rows: [], ticks: new Map(),
  lastIdx: -1, nextIdx: 0, curRow: -1,
};
window.__8count = S; // handy for debugging

// ---------------- audio: spoken counts + clicks (Web Audio, free) ----------------
const AC = window.AudioContext || window.webkitAudioContext;
const actx = new AC();
const VOICE_LEAD = 0.035; // seconds of soft consonant kept before the vowel "hit"
const voice = {};
async function loadVoices() {
  await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map(async (n) => {
    try {
      const buf = await actx.decodeAudioData(await (await fetch(`counts/${n}.wav`)).arrayBuffer());
      const d = buf.getChannelData(0), sr = buf.sampleRate;
      // Loudness envelope in 5 ms steps. The ear hears a spoken count "on the beat"
      // where the vowel gets loud, not where the breathy f/th/s starts.
      const win = Math.round(sr * 0.005), env = [];
      for (let i = 0; i + win < d.length; i += win) {
        let s = 0;
        for (let k = 0; k < win; k++) s += d[i + k] * d[i + k];
        env.push(Math.sqrt(s / win));
      }
      const peak = Math.max(...env);
      const hitIdx = Math.max(0, env.findIndex((v) => v >= 0.5 * peak));
      const hit = hitIdx * win;
      const start = Math.max(0, hit - Math.round(sr * VOICE_LEAD));
      const len = Math.min(d.length - start, Math.round(sr * 0.5));
      const out = actx.createBuffer(1, len, sr);
      const o = out.getChannelData(0);
      const fadeIn = Math.round(sr * 0.004), fadeOut = 600;
      for (let i = 0; i < len; i++) {
        let g = 1;
        if (i < fadeIn) g = i / fadeIn;
        if (i > len - fadeOut) g = (len - i) / fadeOut;
        o[i] = d[start + i] * g;
      }
      voice[n] = { buf: out, lead: (hit - start) / sr };
    } catch (e) { console.warn('voice', n, e); }
  }));
}
loadVoices();

function click(when, count) {
  const o = actx.createOscillator(), g = actx.createGain();
  o.frequency.value = count === 1 ? 1760 : count === 5 ? 1320 : 880;
  g.gain.setValueAtTime(0.0001, when);
  g.gain.exponentialRampToValueAtTime(count === 1 || count === 5 ? 0.9 : 0.5, when + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, when + 0.07);
  o.connect(g).connect(actx.destination);
  o.start(when); o.stop(when + 0.08);
}
function speak(when, count) {
  const v = voice[count];
  if (!v) return click(when, count);
  const src = actx.createBufferSource(), g = actx.createGain();
  src.buffer = v.buf;
  g.gain.value = count === 1 ? 1.0 : 0.85;
  src.connect(g).connect(actx.destination);
  const startAt = when - v.lead; // start early so the vowel lands exactly on the beat
  if (startAt >= actx.currentTime) src.start(startAt);
  else src.start(actx.currentTime, Math.min(v.lead, actx.currentTime - startAt));
}
function playCount(count, when) {
  const s = prefs.sound;
  if (s === 'song') return;
  if (s === 'clicks' || s === 'songclicks') click(when, count);
  else speak(when, count);
}

const countOf = (i) => ((((i - S.offset) % 8) + 8) % 8) + 1;

function applySound() {
  video.muted = prefs.sound === 'counts' || prefs.sound === 'clicks';
  video.volume = prefs.sound === 'songcounts' || prefs.sound === 'songclicks' ? 0.5 : 1;
}

// keep counts locked to the video, at any speed
function resetScheduler() {
  const t = video.currentTime;
  const i = S.beats.findIndex((b) => b >= t - 0.01);
  S.nextIdx = i < 0 ? S.beats.length : i;
}
function rowBounds(rowIndex) {
  const r = S.rows[rowIndex];
  const first = Math.max(0, r.start), lastI = Math.min(S.beats.length - 1, r.start + 7);
  const period = 60 / (S.bpm || 100);
  const start = S.beats[first] - Math.min(0.15, period / 3);
  const end = lastI + 1 < S.beats.length ? S.beats[lastI + 1] - 0.03 : S.beats[lastI] + period;
  return { start: Math.max(0, start), end };
}
const loopBounds = () => (S.loopRow == null ? null : rowBounds(S.loopRow));

function schedulerTick() {
  if (video.paused || !S.beats.length) return;
  const now = video.currentTime, rate = video.playbackRate;
  const loop = loopBounds();
  if (loop && now >= loop.end) {
    video.currentTime = loop.start;
    resetScheduler();
    return;
  }
  const sync = prefs.sync / 1000;
  const limit = now + 0.2 * rate;
  while (S.nextIdx < S.beats.length && S.beats[S.nextIdx] < limit) {
    const bt = S.beats[S.nextIdx];
    if (loop && bt >= loop.end) break;
    const dt = (bt - now) / rate + sync;
    if (dt > -0.03) playCount(countOf(S.nextIdx), actx.currentTime + Math.max(0, dt));
    S.nextIdx++;
  }
}
setInterval(schedulerTick, 20);
['seeked', 'play', 'ratechange'].forEach((ev) => video.addEventListener(ev, resetScheduler));

// ---------------- the dancer on the start screen ----------------
const demo = { on: true, t: 0, stage: new Stage($('demo3d')) };
demo.stage.controls.enableZoom = false; demo.stage.setMode('user');
demo.stage.onFrame = (dt) => { if (!demo.on) return; demo.t += dt * 0.95; demo.stage.update(motionAt('dance', demo.t).P, null, {}); const c = String((Math.floor(demo.t / 0.5 + 7) % 8) + 1); if ($('demoCount').textContent !== c) $('demoCount').textContent = c; };
demo.stage.ready.then(() => demo.stage.view('three', undefined, undefined, 5)).catch((e) => toast(e.message));

// ---------------- screens ----------------
function show(id) {
  for (const s of ['start', 'busy', 'player']) $(s).hidden = s !== id;
  $('newBtn').hidden = id !== 'player';
}
let stopped = false;
$('stopBtn').onclick = () => { stopped = true; };
function busy(frac, text) {
  $('busyBar').style.transform = `scaleX(${frac})`; $('busyPct').textContent = `${Math.round(frac * 100)}%`;
  if (text) $('busyText').textContent = text;
}

// ---------------- load + analyse a video ----------------
async function handleFile(file) {
  if (!file || !(file.type.startsWith('video') || /\.(mp4|mov|webm|mkv|m4v)$/i.test(file.name))) {
    if (file) toast('That is not a video. Pick an MP4 or MOV.');
    return;
  }
  actx.resume();
  S.file = file; stopped = false; demo.on = false;
  if (S.url) URL.revokeObjectURL(S.url);
  S.url = URL.createObjectURL(file);
  show('busy');
  busy(0.02, 'Opening your video');
  video.src = S.url;
  video.muted = true;
  try {
    await new Promise((res, rej) => {
      video.onloadeddata = res;
      video.onerror = () => rej(new Error('This video format is not supported on this device. Try an MP4.'));
    });
  } catch (e) { toast(e.message); demo.on = true; show('start'); return; }

  // 1) beat & BPM
  busy(0.05, 'Listening for the beat');
  S.noMusic = false;
  let res = { bpm: 0, beats: [], downbeat: 0 };
  try {
    const mono = await decodeToMono(await file.arrayBuffer());
    res = analyzeSignal(mono);
  } catch (e) { console.warn('audio decode failed', e); }
  if (res.beats.length < 8) {
    S.noMusic = true; // no clear music: steady 100 BPM grid so counts still work
    res.beats = [];
    for (let t = 0; t < video.duration; t += 0.6) res.beats.push(t);
    res.bpm = 100; res.downbeat = 0;
  }
  S.beats = res.beats; S.bpm = res.bpm; S.offset = res.downbeat;

  // 2) motion capture, on its own visible copy of the video
  const cv = $('capVideo'), pv = $('busyPreview'), pctx = pv.getContext('2d');
  S.body = null;
  try {
    cv.src = S.url; await new Promise((res, rej) => { cv.onloadeddata = res; cv.onerror = () => rej(new Error('Could not read the video')); });
    const dpr = Math.min(2, devicePixelRatio || 1); pv.width = pv.clientWidth * dpr; pv.height = pv.clientHeight * dpr;
    const k = Math.min(pv.width / cv.videoWidth, pv.height / cv.videoHeight), box = { x: (pv.width - cv.videoWidth * k) / 2, y: (pv.height - cv.videoHeight * k) / 2, w: cv.videoWidth * k, h: cv.videoHeight * k };
    S.cap = await capturePoses(cv, {
      fps: 30, kind: $('quick').checked ? 'full' : 'heavy', fast: true, label: 'Reading the moves', stop: () => stopped,
      onProgress: (f, txt) => busy(0.1 + 0.88 * f, txt.replace(/\W*\d+%$/, '')),
      onFrame: (pose) => { pctx.clearRect(0, 0, pv.width, pv.height); drawSkeleton(pctx, pose, box); },
    });
    const body = buildBody(S.cap);
    if (body.valid) { S.body = body; S.pose3d = makeStage(body, null, { U: analyzeOne(body, 'dance') }).userPose; }
  } catch (e) {
    if (e.name === 'AbortError') { demo.on = true; show('start'); return; }
    console.error(e);
    toast('The body tracker could not load. Showing the beats only.');
    S.cap = null;
  } finally { cv.pause(); cv.removeAttribute('src'); cv.load(); }
  if (S.body && !S.stage3d) { S.stage3d = new Stage($('body3d'), { onPick: () => togglePlay() }); S.stage3d.onFrame = () => { if (S.pose3d && !$('player').hidden) S.stage3d.update(S.pose3d(video.currentTime * S.body.fps, false), null, {}); }; S.stage3d.ready.then(() => { S.stage3d.setMode('user'); S.stage3d.view('front'); }).catch(() => {}); }
  busy(1, 'Breaking it down');
  rebuild();
  video.currentTime = 0;
  show('player');
  applySound();
  setTimeout(applyView, 0);
  video.playbackRate = prefs.speed;
  resize();
  toast(S.noMusic ? 'No music found, so counting at a steady 100 BPM' : `Found ${Math.round(S.bpm)} BPM. Press play`);
}

function rebuild() {
  S.breakdown = buildBreakdown(S.cap, S.beats, S.offset);
  const gaps = [];
  for (let i = 1; i < S.beats.length; i++) gaps.push(S.beats[i] - S.beats[i - 1]);
  gaps.sort((a, b) => a - b);
  S.bpm = gaps.length ? 60 / gaps[gaps.length >> 1] : 0;
  $('bpm').textContent = S.noMusic ? '100 BPM' : `${Math.round(S.bpm)} BPM`;
  $('bpmMini').textContent = S.noMusic ? '' : `${Math.round(S.bpm)} BPM`;
  S.loopRow = null;
  $('loopBtn').classList.remove('live'); $('loopText').textContent = 'Loop this 8';
  renderBreakdown();
  renderTimeline();
  resetScheduler();
  S.lastIdx = -2;
}

// ---------------- breakdown cards ----------------
const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

function renderBreakdown() {
  const host = $('breakdown');
  host.innerHTML = '';
  const snaps = [];
  S.cells.clear();
  S.rows = [];
  const n = S.beats.length;
  if (!n) return;
  const first = S.offset % 8;
  for (let start = first > 0 ? first - 8 : 0; start < n; start += 8) {
    const rowIndex = S.rows.length;
    const box = document.createElement('div');
    box.className = 'eight';
    S.rows.push({ start, el: box });
    const head = document.createElement('div');
    head.className = 'eight-head';
    head.innerHTML = `<b>8-count ${rowIndex + 1}<span class="dim num">${fmt(S.beats[Math.max(0, start)])}</span></b>`;
    const loopBtn = document.createElement('button');
    loopBtn.className = 'toggle'; loopBtn.innerHTML = `${icon('loop')}Loop`;
    loopBtn.onclick = () => setLoop(S.loopRow === rowIndex ? null : rowIndex);
    head.appendChild(loopBtn);
    box.appendChild(head);
    const grid = document.createElement('div');
    grid.className = 'counts';
    for (let i = start; i < start + 8; i++) {
      const cell = document.createElement('button');
      cell.className = 'cnt';
      const b = S.breakdown[i];
      if (!b) {
        cell.classList.add('empty');
        cell.disabled = true;
        cell.innerHTML = `<canvas></canvas><div class="n num">${countOf(i)}</div>`;
      } else {
        const c = countOf(i);
        cell.innerHTML = `<canvas width="120" height="160"></canvas>
          <div class="n num">${c}${b.tags.map((t) => `<span class="tagb">${t[0] + t.slice(1).toLowerCase()}</span>`).join('')}</div>
          <div class="d">${b.text}</div>`;
        cell.onclick = () => jumpToBeat(i);
        S.cells.set(i, cell);
        if (S.pose3d && b.pose) snaps.push({ canvas: cell.querySelector('canvas'), P: S.pose3d(S.beats[i] * S.body.fps, true), mirror: prefs.mirror });
      }
      grid.appendChild(cell);
    }
    box.appendChild(grid);
    host.appendChild(box);
  }
  S.snaps = snaps; if (snaps.length) snapPoses(snaps, 180, 240).catch(() => {});
}

// ---------------- beat timeline (tap / drag to jump) ----------------
function renderTimeline() {
  const inner = $('tlInner');
  inner.innerHTML = '';
  S.ticks.clear();
  const dur = video.duration || 1;
  const pct = (t) => `${(100 * t) / dur}%`;
  S.rows.forEach((r, k) => {
    const a = k === 0 ? 0 : S.beats[Math.max(0, r.start)];
    const nextStart = S.rows[k + 1] ? S.beats[S.rows[k + 1].start] : dur;
    const band = document.createElement('div');
    band.className = 'tl-band';
    band.style.left = pct(a);
    band.style.width = pct(nextStart - a);
    band.innerHTML = `<span>${k + 1}</span>`;
    r.band = band;
    inner.appendChild(band);
  });
  S.beats.forEach((t, i) => {
    const tick = document.createElement('div');
    tick.className = 'tl-tick' + (countOf(i) === 1 ? ' one' : '') + (S.breakdown[i]?.tags.includes('HIT') ? ' hit' : '');
    tick.style.left = pct(t);
    inner.appendChild(tick);
    S.ticks.set(i, tick);
  });
}
{
  const tl = $('timeline');
  let dragging = false, wasPlaying = false;
  const timeAt = (e) => {
    const r = tl.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (video.duration || 0);
  };
  tl.addEventListener('pointerdown', (e) => {
    dragging = true; wasPlaying = !video.paused;
    video.pause();
    tl.setPointerCapture(e.pointerId);
    video.currentTime = timeAt(e);
  });
  tl.addEventListener('pointermove', (e) => { if (dragging) video.currentTime = timeAt(e); });
  const end = () => { if (dragging) { dragging = false; if (wasPlaying) { actx.resume(); video.play(); } } };
  tl.addEventListener('pointerup', end);
  tl.addEventListener('pointercancel', end);
}

// ---------------- navigation ----------------
function jumpToBeat(i) {
  if (i < 0 || i >= S.beats.length) return;
  actx.resume();
  if (video.paused) video.currentTime = S.beats[i] + 0.001; // show that exact pose
  else video.currentTime = Math.max(0, S.beats[i] - Math.min(0.3, 30 / (S.bpm || 100)));
  drawFrame(true);
}
function stepCount(d) {
  video.pause();
  const idx = currentBeatIndex(video.currentTime);
  jumpToBeat(Math.max(0, Math.min(S.beats.length - 1, (idx < 0 ? -1 : idx) + d)));
  const c = countOf(currentBeatIndex(video.currentTime));
  if (prefs.sound !== 'song') playCount(c, actx.currentTime + 0.01);
}
const rowOfIdx = (idx) => S.rows.findIndex((r) => idx >= r.start && idx < r.start + 8);

function setLoop(rowIndex) {
  S.loopRow = rowIndex;
  S.rows.forEach((r, k) => {
    r.el.querySelector('.toggle').classList.toggle('on', k === rowIndex);
    r.band?.classList.toggle('looping', k === rowIndex);
  });
  $('loopBtn').classList.toggle('live', rowIndex != null);
  $('loopText').textContent = rowIndex != null ? `Looping ${rowIndex + 1}` : 'Loop this 8';
  if (rowIndex != null) {
    actx.resume();
    video.currentTime = rowBounds(rowIndex).start;
    if (video.paused) video.play();
    toast(`Looping 8-count ${rowIndex + 1}. Try it at 0.5×`);
  }
}

// ---------------- drawing ----------------
function videoArea() {
  const W = overlay.width, H = overlay.height;
  return prefs.view === 'split' ? { x: 0, y: 0, w: W / 2, h: H } : { x: 0, y: 0, w: W, h: H };
}
function contentBox(area) {
  const vw = video.videoWidth || 9, vh = video.videoHeight || 16;
  const s = Math.min(area.w / vw, area.h / vh);
  const w = vw * s, h = vh * s;
  return { x: area.x + (area.w - w) / 2, y: area.y + (area.h - h) / 2, w, h };
}
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  overlay.width = stage.clientWidth * dpr;
  overlay.height = stage.clientHeight * dpr;
  drawFrame(true);
}
window.addEventListener('resize', resize);
document.addEventListener('fullscreenchange', () => setTimeout(resize, 50));

function currentBeatIndex(t) {
  const b = S.beats;
  let lo = 0, hi = b.length - 1, ans = -1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (b[m] <= t + 0.03) { ans = m; lo = m + 1; } else hi = m - 1;
  }
  return ans;
}

function drawFrame(force = false) {
  const ctx = overlay.getContext('2d');
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  const t = video.currentTime;
  const idx = currentBeatIndex(t);
  const sinceBeat = idx >= 0 ? (t - S.beats[idx]) / (video.playbackRate || 1) : 1;
  const glow = video.paused ? 0 : Math.max(0, 1 - sinceBeat / 0.15);
  const pose = S.cap ? poseAt(S.cap, t) : null;
  if (pose && prefs.view === 'overlay') drawSkeleton(ctx, pose, contentBox(videoArea()), { mirror: prefs.mirror, glow });
  if (idx !== S.lastIdx || force) {
    const big = $('bigCount');
    if (idx >= 0) {
      const c = countOf(idx);
      big.textContent = c;
      big.classList.toggle('one', c === 1);
      if (!force && !video.paused && idx === S.lastIdx + 1) {
        big.classList.add('pulse'); setTimeout(() => big.classList.remove('pulse'), 90);
        const fl = $('flash');
        fl.className = 'flash';
        void fl.offsetWidth; // restart the animation
        fl.classList.add(c === 1 ? 'one' : 'on');
        if (prefs.vibrate && navigator.vibrate) navigator.vibrate(c === 1 ? 45 : 18);
      }
      const b = S.breakdown[idx], nb = S.breakdown[idx + 1];
      $('nowText').textContent = b ? `${c}: ${b.text}` : '';
      $('nextText').textContent = nb ? `next ${countOf(idx + 1)}: ${nb.text}` : '';
    } else {
      big.textContent = ''; $('nowText').textContent = ''; $('nextText').textContent = '';
    }
    // highlight current count card + timeline tick; never scrolls the page
    S.cells.get(S.lastIdx)?.classList.remove('now');
    S.ticks.get(S.lastIdx)?.classList.remove('now');
    S.cells.get(idx)?.classList.add('now');
    S.ticks.get(idx)?.classList.add('now');
    const row = rowOfIdx(idx);
    if (row !== S.curRow) {
      S.rows[S.curRow]?.el.classList.remove('current');
      S.rows[row]?.el.classList.add('current');
      S.curRow = row;
    }
    S.lastIdx = idx;
  }
  const d = video.duration || 0;
  $('playhead').style.left = d ? `${(100 * t) / d}%` : '0';
  $('time').textContent = `${fmt(t)} / ${fmt(d)}`;
}
function loop() {
  if (!$('player').hidden) drawFrame();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

// ---------------- controls ----------------
function togglePlay() {
  actx.resume();
  if (video.paused) video.play(); else video.pause();
  const ci = $('centerIcon');
  ci.innerHTML = icon(video.paused ? 'pause' : 'play');
  ci.classList.add('show');
  setTimeout(() => ci.classList.remove('show'), 350);
}
$('playBtn').onclick = togglePlay;
video.addEventListener('play', () => { $('playBtn').innerHTML = icon('pause'); $('playBtn').setAttribute('aria-label', 'Pause'); });
video.addEventListener('pause', () => { $('playBtn').innerHTML = icon('play'); $('playBtn').setAttribute('aria-label', 'Play'); });
stage.addEventListener('click', (e) => { if (!e.target.closest('.fs, .body3d')) togglePlay(); });
$('prevCount').onclick = () => stepCount(-1);
$('nextCount').onclick = () => stepCount(1);
$('loopBtn').onclick = () => {
  if (S.loopRow != null) return setLoop(null);
  const r = rowOfIdx(Math.max(0, currentBeatIndex(video.currentTime)));
  setLoop(r < 0 ? 0 : r);
};
$('fsBtn').onclick = (e) => {
  e.stopPropagation();
  if (document.fullscreenElement) document.exitFullscreen();
  else stage.requestFullscreen?.().catch(() => toast('Full screen is not available here'));
};
if (!stage.requestFullscreen) $('fsBtn').hidden = true;

function applyView() {
  stage.classList.toggle('stick', prefs.view === 'stick');
  stage.classList.toggle('split', prefs.view === 'split');
  stage.classList.toggle('mirror', prefs.mirror);
  $('mirrorBtn').classList.toggle('on', prefs.mirror);
  $('vibBtn').classList.toggle('on', prefs.vibrate);
  for (const seg of document.querySelectorAll('.seg')) setSeg(seg, prefs[seg.dataset.group]);
  $('sync').value = prefs.sync; fillRange($('sync'));
  $('syncVal').textContent = `${prefs.sync > 0 ? '+' : ''}${prefs.sync} ms`;
  drawFrame(true);
}
document.querySelectorAll('.seg').forEach((seg) => {
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const v = b.dataset.v, g = seg.dataset.group;
    if (g === 'speed') {
      prefs.speed = parseFloat(v);
      video.playbackRate = prefs.speed;
      video.preservesPitch = true; video.webkitPreservesPitch = true;
    } else prefs[g] = v;
    if (g === 'sound') applySound();
    savePrefs();
    applyView();
  });
});
$('mirrorBtn').onclick = () => { prefs.mirror = !prefs.mirror; savePrefs(); applyView(); renderBreakdown(); S.lastIdx = -2; };
$('vibBtn').onclick = () => {
  prefs.vibrate = !prefs.vibrate; savePrefs(); applyView();
  if (prefs.vibrate && !navigator.vibrate) toast('This phone/browser can\'t vibrate (iPhone doesn\'t allow it)');
};
$('sync').addEventListener('input', (e) => { prefs.sync = Number(e.target.value); savePrefs(); applyView(); resetScheduler(); });
$('syncReset').onclick = () => { prefs.sync = 0; savePrefs(); applyView(); resetScheduler(); };
$('halfBtn').onclick = () => { if (S.beats.length > 16) { S.beats = halveBeats(S.beats); S.offset = Math.floor(S.offset / 2); rebuild(); toast(`Now ${Math.round(S.bpm)} BPM`); } };
$('dblBtn').onclick = () => { if (S.bpm < 200) { S.beats = doubleBeats(S.beats); S.offset *= 2; rebuild(); toast(`Now ${Math.round(S.bpm)} BPM`); } };
const shift = (d) => { S.offset = (((S.offset + d) % 8) + 8) % 8; rebuild(); };
$('shiftL').onclick = () => shift(-1);
$('shiftR').onclick = () => shift(1);
$('tapOne').onclick = () => {
  // whichever beat is nearest to the moment you tapped becomes "1"
  const t = video.currentTime - 0.08 * video.playbackRate; // human reaction delay
  let best = 0, bd = 1e9;
  S.beats.forEach((b, i) => { const d = Math.abs(b - t); if (d < bd) { bd = d; best = i; } });
  S.offset = best % 8;
  rebuild();
  const btn = $('tapOne');
  btn.classList.add('live'); setTimeout(() => btn.classList.remove('live'), 250);
  toast('That beat is now the 1');
};

// keyboard shortcuts (computer)
document.addEventListener('keydown', (e) => {
  if ($('player').hidden || e.target.matches('input, textarea')) return;
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); stepCount(-1); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); stepCount(1); }
  else if (e.key.toLowerCase() === 'l') $('loopBtn').click();
  else if (e.key.toLowerCase() === 'm') $('mirrorBtn').click();
});

$('newBtn').onclick = () => {
  video.pause();
  video.removeAttribute('src');
  video.load();
  S.cap = null; S.body = null; S.pose3d = null; demo.on = true; S.beats = []; S.breakdown = []; S.loopRow = null;
  $('file').value = '';
  show('start');
  window.scrollTo(0, 0);
};

// file picking / drag & drop
$('file').addEventListener('change', (e) => handleFile(e.target.files[0]));
const drop = $('drop');
['dragenter', 'dragover'].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => document.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
document.addEventListener('drop', (e) => { if (!$('start').hidden) handleFile(e.dataTransfer.files[0]); });

// ---------------- links ----------------
$('linkForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const url = $('link').value.trim(), help = $('linkHelp'), btn = $('linkForm').querySelector('button');
  const say = (why) => { help.innerHTML = linkGuideHtml(url, why).replace('<b>Upload</b>', '<b>Choose a dance video</b>'); help.hidden = false; };
  help.hidden = true;
  if (!/^https?:\/\//i.test(url)) return say('Paste a full link that starts with https://');
  actx.resume(); btn.disabled = true; btn.textContent = 'Getting it';
  try {
    if (!(await helperAvailable())) return say();
    toast(`Getting it from ${siteName(url)}`);
    await handleFile(await fetchViaHelper(url));
  } catch (err) { say(`Couldn't get that video: ${esc(err.message)}`); } finally { btn.disabled = false; btn.textContent = 'Get'; }
});

applyView();
addEventListener('reform-char', () => { if (S.snaps?.length) snapPoses(S.snaps, 180, 240).catch(() => {}); });
