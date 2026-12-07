// form.js — Reform "Form Check": your video + correct-form video -> 3D comparison + fixes.
import { capturePoses, drawSkeleton } from './pose.js';
import { SPORTS, METRICS, J, buildBody, compare, analyzeOne, makeStage } from './motion3d.js';
import { Stage } from './viewer3d.js';
import { helperAvailable, fetchViaHelper, linkGuideHtml, siteName } from './links.js';

const $ = (id) => document.getElementById(id);
const F = {
  sport: localStorage.getItem('reform-sport') || 'golf',
  files: { user: null, ref: null }, urls: {},
  user: null, ref: null, result: null, stageData: null, stage: null,
  t: 0, speed: 0.5, playing: false, view: 'overlay', arrows: true, paths: true, inPlace: false,
  lastShown: -1, activeIssue: -1,
};
window.__reform = F; // for debugging

function toast(msg) {
  let t = document.querySelector('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), 1800);
}
function show(id) {
  for (const s of ['setup', 'busy', 'results']) $(s).hidden = s !== id;
  window.scrollTo(0, 0);
}
function busy(frac, text) {
  $('busyBar').style.width = `${Math.round(frac * 100)}%`;
  if (text) $('busyText').textContent = text;
}

// ---------------- setup screen ----------------
function renderSports() {
  const host = $('sports');
  host.innerHTML = '';
  for (const [k, s] of Object.entries(SPORTS)) {
    const b = document.createElement('button');
    b.className = 'sport' + (k === F.sport ? ' on' : '');
    b.textContent = `${s.emoji} ${s.name}`;
    b.onclick = () => { F.sport = k; localStorage.setItem('reform-sport', k); renderSports(); };
    host.appendChild(b);
  }
}
renderSports();

function setSlot(slot, file) {
  if (!file) return;
  if (!(file.type.startsWith('video') || /\.(mp4|mov|webm|mkv|m4v)$/i.test(file.name))) { toast('Please choose a video file'); return; }
  F.files[slot] = file;
  if (F.urls[slot]) URL.revokeObjectURL(F.urls[slot]);
  F.urls[slot] = URL.createObjectURL(file);
  const el = slot === 'user' ? $('slotUser') : $('slotRef');
  const v = el.querySelector('.slot-preview');
  v.src = F.urls[slot];
  v.hidden = false;
  v.play().catch(() => {});
  v.loop = true;
  el.querySelector('.slot-empty').hidden = true;
  el.querySelector('.slot-note').hidden = true;
  el.classList.add('filled');
  updateGo();
}
function updateGo() {
  $('goBtn').disabled = !F.files.user;
  $('goBtn').textContent = F.files.ref ? 'Compare my form →' : 'See my form in 3D →';
  $('goHint').textContent = !F.files.user ? 'Add your video to start. Without a reference you\'ll just see your own 3D form.'
    : F.files.ref ? 'Both videos ready.' : 'Add a correct-form video to get fixes, or go now to see your form in 3D.';
}

for (const el of document.querySelectorAll('.slot')) {
  const slot = el.dataset.slot;
  el.querySelectorAll('input[type=file]').forEach((inp) => inp.addEventListener('change', (e) => setSlot(slot, e.target.files[0])));
  const form = el.querySelector('.slot-link'), note = el.querySelector('.slot-note');
  el.querySelector('[data-act=link]').onclick = () => { form.hidden = !form.hidden; if (!form.hidden) form.querySelector('input').focus(); };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = form.querySelector('input').value.trim();
    const btn = form.querySelector('button');
    note.hidden = true;
    if (!/^https?:\/\//i.test(url)) { note.innerHTML = linkGuideHtml(url, 'Paste a full link that starts with https://'); note.hidden = false; return; }
    btn.disabled = true; btn.textContent = '…';
    try {
      if (!(await helperAvailable())) { note.innerHTML = linkGuideHtml(url); note.hidden = false; return; }
      btn.textContent = `Getting it from ${siteName(url)}…`;
      setSlot(slot, await fetchViaHelper(url));
      form.hidden = true;
    } catch (err) {
      note.innerHTML = linkGuideHtml(url, `Couldn't get that video: ${err.message}`);
      note.hidden = false;
    } finally { btn.disabled = false; btn.textContent = 'Go'; }
  });
  // drag & drop onto a slot
  el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('filled'); });
  el.addEventListener('dragleave', () => { if (!F.files[slot]) el.classList.remove('filled'); });
  el.addEventListener('drop', (e) => { e.preventDefault(); setSlot(slot, e.dataTransfer.files[0]); });
}
updateGo();

// ---------------- analysis ----------------
async function loadVideo(v, url) {
  v.src = url;
  await new Promise((res, rej) => {
    v.onloadeddata = res;
    v.onerror = () => rej(new Error('This video format is not supported on this device. Try an MP4.'));
  });
}

$('goBtn').onclick = async () => {
  F.playing = false;
  show('busy');
  const hq = $('hq').checked;
  const cv = $('capVideo'), pv = $('busyPreview'), pctx = pv.getContext('2d');
  const slots = F.files.ref ? ['user', 'ref'] : ['user'];
  try {
    for (let s = 0; s < slots.length; s++) {
      const slot = slots[s];
      busy(s / slots.length, slot === 'user' ? 'Opening your video…' : 'Opening the reference…');
      await loadVideo(cv, F.urls[slot]);
      cv.classList.toggle('mirror', false);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      pv.width = pv.clientWidth * dpr; pv.height = pv.clientHeight * dpr;
      const vw = cv.videoWidth, vh = cv.videoHeight, sc = Math.min(pv.width / vw, pv.height / vh);
      const box = { x: (pv.width - vw * sc) / 2, y: (pv.height - vh * sc) / 2, w: vw * sc, h: vh * sc };
      const cap = await capturePoses(cv, {
        fps: 30, kind: hq ? 'heavy' : 'full', fast: true,
        label: slot === 'user' ? 'Your video → 3D' : 'Correct form → 3D',
        onProgress: (f, txt) => busy((s + f) / slots.length, txt),
        onFrame: (pose) => {
          pctx.clearRect(0, 0, pv.width, pv.height);
          if (pose) drawSkeleton(pctx, pose, box, { lineScale: 1.1 });
        },
      });
      const body = buildBody(cap, { mirror: slot === 'ref' && $('mirrorRef').checked });
      if (!body.valid) throw new Error(`No person was found in ${slot === 'user' ? 'your' : 'the reference'} video. Make sure the whole body is visible.`);
      F[slot] = body;
      (slot === 'user' ? $('vidUser') : $('vidRef')).src = F.urls[slot];
    }
    if (!F.files.ref) F.ref = null;
    busy(1, 'Comparing your form…');
    await new Promise((r) => setTimeout(r, 30));
    F.result = F.ref ? compare(F.user, F.ref, F.sport) : { single: true, U: analyzeOne(F.user, F.sport), sport: SPORTS[F.sport] };
    F.stageData = makeStage(F.user, F.ref, F.result);
  } catch (e) {
    console.error(e);
    alert(e.message || String(e));
    show('setup');
    return;
  }
  cv.removeAttribute('src'); cv.load();
  showResults();
};

// ---------------- results ----------------
const R = () => F.result;
const dur = () => F.user.n / F.user.fps;
const mapAt = (fi) => {
  const m = R().map; if (!m) return 0;
  const i0 = Math.max(0, Math.min(m.length - 1, Math.floor(fi))), i1 = Math.min(m.length - 1, i0 + 1);
  return m[i0] + (m[i1] - m[i0]) * (fi - i0);
};

function showResults() {
  show('results');
  const single = !!R().single;
  if (!F.stage) {
    F.stage = new Stage($('stage3d'));
    $('stage3d').addEventListener('pointerdown', () => { $('hint3d').style.opacity = 0; }, { once: true });
  }
  F.stage.H = F.user.H;
  F.stage.setTarget(F.user.H * 0.62);
  $('legendRef').hidden = single;
  $('figRef').hidden = single;
  document.querySelector('.videos').classList.toggle('single', single);
  $('vidRef').classList.toggle('mirror', !single && $('mirrorRef').checked);
  for (const b of document.querySelectorAll('[data-group=view] button')) b.disabled = single && b.dataset.v !== 'user';
  setView(single ? 'user' : 'overlay');
  F.t = R().U.range[0] / F.user.fps;
  F.paths = !['dance', 'running', 'other'].includes(F.sport);
  $('pathBtn').classList.toggle('on', F.paths);
  buildPaths();
  drawHeat();
  renderScore();
  renderIssues();
  renderTempo();
  renderTable();
  const firstView = ['golf', 'bowling', 'squat', 'running', 'football'].includes(F.sport) ? 'side' : 'front';
  setTimeout(() => F.stage.view(firstView, F.stageData.facing, F.stageData.across), 60);
  F.lastShown = -1;
  setPlaying(true);
}

function setView(v) {
  F.view = v;
  F.stage.setMode(v);
  document.querySelectorAll('[data-group=view] button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
  F.stage.showPaths(F.paths && v === 'overlay');
  F.lastShown = -1;
}

function buildPaths() {
  const { userPose, refPose } = F.stageData;
  const [a, b] = R().U.range;
  // the hand that travels further is the one swinging the club / racket / ball
  let travel = [0, 0];
  let prev = null;
  for (let i = a; i <= b; i++) {
    const P = userPose(i, F.inPlace); if (!P) continue;
    if (prev) for (const [s, k] of [[0, J.lWr], [1, J.rWr]]) travel[s] += Math.hypot(P[k * 3] - prev[k * 3], P[k * 3 + 1] - prev[k * 3 + 1], P[k * 3 + 2] - prev[k * 3 + 2]);
    prev = P;
  }
  const k = travel[0] > travel[1] ? J.lWr : J.rWr;
  const pu = [], pr = [];
  for (let i = a; i <= b; i++) {
    const P = userPose(i, F.inPlace); if (P) pu.push([P[k * 3], P[k * 3 + 1], P[k * 3 + 2]]);
    if (refPose) { const Q = refPose(mapAt(i), F.inPlace); if (Q) pr.push([Q[k * 3], Q[k * 3 + 1], Q[k * 3 + 2]]); }
  }
  F.stage.setPath('user', pu, 0xff8a5c);
  F.stage.setPath('ref', pr, 0x3ddc97);
  F.stage.showPaths(F.paths && F.view === 'overlay');
}

function jointErrors(i) {
  const d = R().diffs?.[i];
  if (!d) return null;
  const m = new Map();
  for (const mt of METRICS) {
    if (mt.joint < 0) continue;
    const e = Math.min(1, Math.abs(d[mt.key]) / (mt.thr * 2.5));
    m.set(mt.joint, Math.max(m.get(mt.joint) || 0, e));
  }
  // carry elbow colour to the wrist, knee colour to the ankle
  m.set(J.lWr, m.get(J.lEl)); m.set(J.rWr, m.get(J.rEl));
  m.set(J.lAn, m.get(J.lKn)); m.set(J.rAn, m.get(J.rKn));
  return m;
}

function phaseAt(i) {
  const ph = R().phases || R().U.phases.map(([a, b], k) => ({ name: R().sport.phases[k], a, b }));
  return ph.find((p) => i >= p.a && i <= p.b);
}

// ---------------- playback ----------------
let lastNow = performance.now();
function tick(now) {
  const dt = Math.min(0.1, (now - lastNow) / 1000);
  lastNow = now;
  if (!$('results').hidden && F.user) {
    if (F.playing) {
      F.t += dt * F.speed;
      const [a, b] = R().U.range;
      const ta = a / F.user.fps, tb = (b + 1) / F.user.fps;
      if (F.t > tb || F.t < ta - 0.05) F.t = ta; // loop the movement
    }
    render();
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

function render() {
  const fi = F.t * F.user.fps;
  const i = Math.round(fi);
  const { userPose, refPose } = F.stageData;
  const up = userPose(fi, F.inPlace);
  const rp = refPose ? refPose(mapAt(fi), F.inPlace) : null;
  F.stage.update(up, rp, { jointErrors: jointErrors(i), arrows: F.arrows });
  $('heatHead').style.left = `${(100 * F.t) / dur()}%`;
  if (i !== F.lastShown) {
    const ph = phaseAt(i);
    const isKey = Math.abs(i - R().U.key) <= 2;
    $('phaseBadge').textContent = isKey ? `⚡ ${R().sport.phases[2]}` : ph ? ph.name : '';
    F.lastShown = i;
  }
  syncVideos(fi);
}

function syncVideos(fi) {
  const vu = $('vidUser'), vr = $('vidRef');
  const tu = fi / F.user.fps;
  const pairs = [[vu, tu, F.speed]];
  if (F.ref) {
    const rf = mapAt(fi);
    const slope = (mapAt(fi + 3) - rf) / 3 * (F.user.fps / F.ref.fps);
    pairs.push([vr, rf / F.ref.fps, Math.max(0.0625, Math.min(4, F.speed * (slope || 1)))]);
  }
  for (const [v, target, rate] of pairs) {
    if (!v.duration) continue;
    if (F.playing) {
      if (Math.abs(v.playbackRate - rate) > 0.05) v.playbackRate = rate;
      if (v.paused) v.play().catch(() => {});
      if (Math.abs(v.currentTime - target) > 0.15) v.currentTime = target;
    } else {
      if (!v.paused) v.pause();
      if (Math.abs(v.currentTime - target) > 0.02 && !v.seeking) v.currentTime = target;
    }
  }
}

function setPlaying(p) {
  F.playing = p;
  $('playBtn').textContent = p ? '❚❚' : '▶';
}
$('playBtn').onclick = () => setPlaying(!F.playing);
const stepFrame = (d) => { setPlaying(false); F.t = Math.max(0, Math.min(dur(), F.t + d / F.user.fps)); };
$('prevF').onclick = () => stepFrame(-1);
$('nextF').onclick = () => stepFrame(1);
$('keyBtn').onclick = () => { setPlaying(false); F.t = R().U.key / F.user.fps; toast(`⚡ ${R().sport.phases[2]}`); };
document.querySelectorAll('.seg').forEach((seg) => seg.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  if (seg.dataset.group === 'speed') {
    F.speed = parseFloat(b.dataset.v);
    seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  } else if (seg.dataset.group === 'view') setView(b.dataset.v);
}));
$('arrowBtn').onclick = () => { F.arrows = !F.arrows; $('arrowBtn').classList.toggle('on', F.arrows); };
$('pathBtn').onclick = () => { F.paths = !F.paths; $('pathBtn').classList.toggle('on', F.paths); F.stage.showPaths(F.paths && F.view === 'overlay'); };
$('placeBtn').onclick = () => { F.inPlace = !F.inPlace; $('placeBtn').classList.toggle('on', F.inPlace); buildPaths(); };
document.querySelectorAll('.cam-btns button').forEach((b) => b.onclick = () => {
  F.stage.view(b.dataset.cam, F.stageData.facing, F.stageData.across);
  document.querySelectorAll('.cam-btns button').forEach((x) => x.classList.toggle('on', x === b));
});
$('againBtn').onclick = () => { setPlaying(false); show('setup'); };
document.addEventListener('keydown', (e) => {
  if ($('results').hidden || e.target.matches('input')) return;
  if (e.code === 'Space') { e.preventDefault(); setPlaying(!F.playing); }
  else if (e.key === 'ArrowLeft') stepFrame(-1);
  else if (e.key === 'ArrowRight') stepFrame(1);
});

// heat strip: red where you differ most; tap / drag to jump
function drawHeat() {
  const cv = $('heatCanvas'), host = $('heat');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = host.clientWidth * dpr; cv.height = host.clientHeight * dpr;
  const ctx = cv.getContext('2d'), W = cv.width, Hh = cv.height, n = F.user.n;
  ctx.fillStyle = '#151722'; ctx.fillRect(0, 0, W, Hh);
  const [a, b] = R().U.range;
  for (let i = 0; i < n; i++) {
    const x0 = (i / n) * W, x1 = ((i + 1) / n) * W + 1;
    let col = '#22253a';
    if (i >= a && i <= b) {
      if (R().err) {
        const e = Math.min(1, R().err[i] / 25);
        col = `hsl(${(1 - e) * 120}, 75%, ${38 + 8 * e}%)`;
      } else col = '#3a3f60';
    }
    ctx.fillStyle = col; ctx.fillRect(x0, Hh * 0.42, x1 - x0, Hh * 0.58);
  }
  const ph = R().phases || R().U.phases.map(([pa, pb], k) => ({ name: R().sport.phases[k], a: pa, b: pb }));
  ctx.font = `${11 * dpr}px system-ui`;
  ctx.textBaseline = 'top';
  for (const p of ph) {
    const x = (p.a / n) * W;
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(x, 0, 1 * dpr, Hh);
    ctx.fillStyle = '#c9cce0'; ctx.fillText(p.name, x + 4 * dpr, 3 * dpr);
  }
  const kx = (R().U.key / n) * W;
  ctx.fillStyle = '#ffd23f'; ctx.fillRect(kx - dpr, 0, 2 * dpr, Hh);
}
window.addEventListener('resize', () => { if (F.result && !$('results').hidden) drawHeat(); });
{
  const host = $('heat');
  let drag = false;
  const seek = (e) => { const r = host.getBoundingClientRect(); F.t = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * dur(); };
  host.addEventListener('pointerdown', (e) => { drag = true; setPlaying(false); host.setPointerCapture(e.pointerId); seek(e); });
  host.addEventListener('pointermove', (e) => drag && seek(e));
  host.addEventListener('pointerup', () => { drag = false; });
}

function renderScore() {
  const single = R().single;
  const s = single ? null : R().score;
  $('sportLabel').textContent = `${R().sport.emoji} ${R().sport.name}`;
  $('scoreNum').textContent = single ? '3D' : s;
  const ring = $('ring');
  ring.style.stroke = single ? '#6a7bff' : s >= 80 ? 'var(--ref)' : s >= 60 ? 'var(--warn)' : 'var(--bad)';
  ring.style.strokeDashoffset = 327;
  requestAnimationFrame(() => { ring.style.strokeDashoffset = 327 * (1 - (single ? 1 : s / 100)); });
  $('scoreText').textContent = single ? 'Your form in 3D'
    : s >= 85 ? 'Excellent: very close to the reference' : s >= 70 ? 'Good: a few things to fix' : s >= 50 ? 'Getting there: work on the top fixes' : 'Big differences: start with fix #1';
  const host = $('phaseScores');
  host.innerHTML = '';
  const phases = R().phases || R().U.phases.map(([a, b], k) => ({ name: R().sport.phases[k], a, b }));
  for (const p of phases) {
    const b = document.createElement('button');
    const col = p.score == null ? '' : p.score >= 80 ? 'var(--ref)' : p.score >= 60 ? 'var(--warn)' : 'var(--bad)';
    b.innerHTML = `${p.name}${p.score == null ? '' : `<b style="color:${col}">${p.score}</b>`}`;
    b.onclick = () => { F.t = p.a / F.user.fps; setPlaying(false); };
    host.appendChild(b);
  }
}

const CAM_FOR = { knee: 'side', hip: 'side', fwdLean: 'side', elbow: 'side', shoulder: 'front', sideLean: 'front', stance: 'front', turn: 'top', head: 'front', tempo: null };
function renderIssues() {
  const host = $('issues');
  host.innerHTML = '';
  if (R().single) {
    host.innerHTML = '<div class="no-issues">Add a <b>correct-form</b> video (a pro, a coach, or your own best attempt) to get personal fixes. For now you can spin your 3D form around and step through it frame by frame.</div>';
    $('goodBox').hidden = true;
    return;
  }
  if (!R().issues.length) host.innerHTML = '<div class="no-issues">🎉 No big differences found. Your form matches the reference closely.</div>';
  R().issues.forEach((it, k) => {
    const card = document.createElement('div');
    card.className = 'issue';
    card.innerHTML = `<div class="num">${k + 1}</div><div class="t">${it.title}</div><div class="tip">${it.tip}</div>
      <div class="meta"><span class="fine">${it.detail || ''}</span><button class="show">👁 Show me</button></div>`;
    card.querySelector('.show').onclick = () => showIssue(k);
    host.appendChild(card);
  });
  const good = R().strengths || [];
  $('goodBox').hidden = !good.length;
  $('goodList').innerHTML = good.map((g) => `<li>${g}</li>`).join('');
}
function showIssue(k) {
  const it = R().issues[k];
  F.activeIssue = k;
  document.querySelectorAll('.issue').forEach((c, j) => c.classList.toggle('active', j === k));
  if (it.metric.kind === 'tempo') {
    F.t = R().U.range[0] / F.user.fps; setPlaying(true);
    toast('Watch the timing: both start together');
  } else {
    setPlaying(false);
    F.t = it.frame / F.user.fps;
    if (F.view !== 'overlay') setView('overlay');
  }
  const cam = CAM_FOR[it.metric.kind];
  if (cam) F.stage.view(cam, F.stageData.facing, F.stageData.across);
  for (const j of it.metric.joints || [it.metric.joint]) if (j >= 0) F.stage.pulseJoint(j);
  if (window.innerWidth < 980) $('stage3d').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderTempo() {
  const box = $('tempoBox');
  const tp = R().tempo;
  if (!tp) { box.hidden = true; return; }
  const names = R().sport.phases;
  const max = Math.max(tp.you[0] + tp.you[1], tp.ref[0] + tp.ref[1]) || 1;
  const bar = (lab, v) => `<div class="tb"><span>${lab}</span><div class="track"><div class="p1" style="width:${(100 * v[0]) / max}%"></div><div class="p2" style="width:${(100 * v[1]) / max}%"></div></div></div>`;
  box.innerHTML = `<b>⏱ Tempo</b> <span class="fine">blue = ${names[1].toLowerCase()} (${tp.you[0].toFixed(2)} s vs ${tp.ref[0].toFixed(2)} s) · yellow = ${names[3].toLowerCase()}</span>
    <div class="bars">${bar('You', tp.you)}${bar('Reference', tp.ref)}</div>`;
  box.hidden = false;
}

function renderTable() {
  const res = R();
  const phases = res.phases || res.U.phases.map(([a, b], k) => ({ name: res.sport.phases[k], a, b }));
  const rows = METRICS.map((mt) => {
    const cells = phases.map((p) => {
      let su = 0, sr = 0, c = 0;
      for (let i = p.a; i <= p.b; i++) {
        const mu = res.U.m[i]; if (!mu) continue;
        su += mt.kind === 'turn' ? Math.abs(mu.turn) : mu[mt.key];
        if (!res.single) { const mr = res.R.m[Math.round(res.map[i])]; sr += mt.kind === 'turn' ? Math.abs(mr.turn) : mr[mt.key]; }
        c++;
      }
      if (!c) return '<td>–</td>';
      const f = (v) => (mt.kind === 'stance' ? (v / c).toFixed(1) : `${Math.round(v / c)}°`);
      if (res.single) return `<td>${f(su)}</td>`;
      const off = Math.abs(su / c - sr / c) >= mt.thr;
      return `<td class="${off ? 'off' : ''}">${f(su)} <span class="fine">/ ${f(sr)}</span></td>`;
    }).join('');
    const label = { knee: 'Knee bend', hip: 'Hip angle', elbow: 'Elbow', shoulder: 'Arm raise', fwdLean: 'Forward lean', sideLean: 'Side tilt', turn: 'Shoulder turn', stance: 'Stance width' }[mt.kind];
    const side = mt.key[0] === 'l' && mt.kind !== 'stance' ? ' (L)' : mt.key[0] === 'r' ? ' (R)' : '';
    return `<tr><td>${label}${side}</td>${cells}</tr>`;
  }).join('');
  $('table').innerHTML = `<div class="fine">${res.single ? 'Your average in each phase.' : 'You / reference, average in each phase. Red = needs work.'}</div>
    <table class="mt"><tr><th></th>${phases.map((p) => `<th>${p.name}</th>`).join('')}</tr>${rows}</table>`;
}

// "Add to Home Screen" / offline shell
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
