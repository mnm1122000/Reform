// form.js — Form Check: your video + correct-form video -> two 3D bodies, timed together, with fixes.
import { capturePoses, poseAt, drawSkeleton } from './pose.js';
import { SPORTS, METRICS, J, buildBody, compare, analyzeOne, makeStage, mapFromPairs } from './motion3d.js';
import { Stage, PICK, snapPoses, COLORS } from './viewer3d.js';
import { motionBody, motionAt, holdOf } from './motions.js';
import { Demo } from './demo.js';
import { V, get } from './human.js';
import { helperAvailable, fetchViaHelper, linkGuideHtml, siteName } from './links.js';
import { $, icon, esc, toast, setSeg, fillRange, lerpP, cssVar } from './ui.js';

const F = {
  sport: SPORTS[localStorage.getItem('reform-sport')] ? localStorage.getItem('reform-sport') : 'golf',
  files: { user: null, ref: null }, urls: {}, caps: {},
  user: null, ref: null, result: null, stageData: null, stage: null, example: false,
  t: 0, speed: 0.25, playing: false, view: 'overlay', arrows: true, paths: true, inPlace: false,
  sync: 'auto', at: 2, pairs: [], free: false, tr: 0, stops: localStorage.getItem('reform-stops') === '1', hold: 0,
  morph: 0, coach: 0, issue: -1, joint: -1, last: -1,
};
window.__reform = F; // for debugging

const show = (id) => { for (const s of ['setup', 'busy', 'results']) $(s).hidden = s !== id; scrollTo(0, 0); };
function busy(frac, text) { $('busyBar').style.transform = `scaleX(${frac})`; $('busyPct').textContent = `${Math.round(frac * 100)}%`; if (text) $('busyText').textContent = text; }

// ---------------- setup ----------------
const demoStage = new Stage($('demoStage')), demo = new Demo(demoStage, F.sport);
demoStage.onFrame = (dt) => demo.tick(dt);
demoStage.controls.enableZoom = false;
demoStage.ready.then(() => { demoStage.view('three', undefined, undefined, 4.9); }).catch((e) => toast(e.message));
$('demoMorph').oninput = (e) => { demo.morph = e.target.value / 100; fillRange(e.target); };

const KEY_T = { golf: 1.15, bowling: 1.6, badminton: 1.15, tennis: 1.12, basketball: 1.08, football: 1.05, squat: 1.4, running: 0.2, dance: 2.0, other: 0.9 };
{
  const jobs = [];
  for (const [k, s] of Object.entries(SPORTS)) {
    const b = document.createElement('button'); b.className = 'sport'; b.dataset.k = k; b.innerHTML = `<canvas width="10" height="10"></canvas>${s.name}`;
    b.onclick = () => pickSport(k); $('sports').append(b); jobs.push({ canvas: b.firstChild, P: motionAt(k, KEY_T[k]).P, tight: true, hold: holdOf(k) });
  }
  const snap = () => snapPoses(jobs, 200, 200).catch(() => {}); snap(); addEventListener('reform-char', snap);
}
function pickSport(k) {
  F.sport = k; localStorage.setItem('reform-sport', k); demo.sport = k; demo.t = 0; $('demoName').textContent = SPORTS[k].name;
  document.querySelectorAll('.sport').forEach((b) => { b.classList.toggle('on', b.dataset.k === k); b.setAttribute('aria-pressed', b.dataset.k === k); });
}
pickSport(F.sport);

function setSlot(slot, file) {
  if (!file) return;
  if (!(file.type.startsWith('video') || /\.(mp4|mov|webm|mkv|m4v)$/i.test(file.name))) { toast('That is not a video. Pick an MP4 or MOV.'); return; }
  F.files[slot] = file; if (F.urls[slot]) URL.revokeObjectURL(F.urls[slot]); F.urls[slot] = URL.createObjectURL(file);
  const el = slot === 'user' ? $('slotUser') : $('slotRef'), v = el.querySelector('.slot-preview');
  v.src = F.urls[slot]; v.hidden = false; v.play().catch(() => {}); el.querySelector('.slot-note').hidden = true; el.classList.add('filled'); updateGo();
}
function updateGo() {
  $('goBtn').disabled = !F.files.user; $('goBtn').innerHTML = `${F.files.user && !F.files.ref ? 'See my form in 3D' : 'Compare my form'} ${icon('right')}`;
  $('goHint').textContent = !F.files.user ? 'No video yet? The example uses a movement we built in, not a real athlete.' : F.files.ref ? 'Both videos are ready.' : 'Add a correct-form video to get fixes, or go now to see just yourself.';
}
for (const el of document.querySelectorAll('.slot')) {
  const slot = el.dataset.slot, form = el.querySelector('.slot-link'), note = el.querySelector('.slot-note'), inp = form.querySelector('input');
  el.querySelectorAll('input[type=file]').forEach((x) => x.addEventListener('change', (e) => setSlot(slot, e.target.files[0])));
  el.querySelector('[data-act=link]').onclick = () => { form.hidden = !form.hidden; if (!form.hidden) inp.focus(); };
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); const url = inp.value.trim(), btn = form.querySelector('button'); note.hidden = true;
    const say = (why) => { note.innerHTML = linkGuideHtml(url, why); note.hidden = false; };
    if (!/^https?:\/\//i.test(url)) return say('Paste a full link that starts with https://');
    btn.disabled = true; btn.textContent = 'Getting it';
    try { if (!(await helperAvailable())) return say(); toast(`Getting it from ${siteName(url)}`); setSlot(slot, await fetchViaHelper(url)); form.hidden = true; } catch (err) { say(`Couldn't get that video: ${esc(err.message)}`); } finally { btn.disabled = false; btn.textContent = 'Get'; }
  });
  el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('over'); }); el.addEventListener('dragleave', () => el.classList.remove('over'));
  el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('over'); setSlot(slot, e.dataTransfer.files[0]); });
}
updateGo();

// ---------------- reading the videos ----------------
async function loadVideo(v, url) {
  v.src = url;
  await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('This device cannot play that video. Try an MP4.')); });
}
let stopped = false; $('stopBtn').onclick = () => { stopped = true; };
$('goBtn').onclick = async () => {
  F.playing = false; stopped = false; demo.on = false; show('busy');
  const cv = $('capVideo'), pv = $('busyPreview'), ctx = pv.getContext('2d'), slots = F.files.ref ? ['user', 'ref'] : ['user'];
  try {
    for (let s = 0; s < slots.length; s++) {
      const slot = slots[s], who = slot === 'user' ? 'your form' : 'the correct form';
      busy(s / slots.length, `Opening ${who}`); await loadVideo(cv, F.urls[slot]);
      const dpr = Math.min(2, devicePixelRatio || 1); pv.width = pv.clientWidth * dpr; pv.height = pv.clientHeight * dpr;
      const box = fit(cv, pv);
      const cap = await capturePoses(cv, { fps: 30, kind: $('quick').checked ? 'full' : 'heavy', fast: true, label: `Reading ${who}`, stop: () => stopped,
        onProgress: (f, txt) => busy((s + f) / slots.length, txt.replace(/\W*\d+%$/, '')),
        onFrame: (pose) => { ctx.clearRect(0, 0, pv.width, pv.height); drawSkeleton(ctx, pose, box); } });
      const body = buildBody(cap, { mirror: slot === 'ref' && $('mirrorRef').checked });
      if (!body.valid) throw new Error(`No person found in ${who === 'your form' ? 'your' : 'the correct-form'} video. Make sure the whole body is in the frame.`);
      F[slot] = body; F.caps[slot] = cap; cap.stats = capturePoses.stats; (slot === 'user' ? $('vidUser') : $('vidRef')).src = F.urls[slot];
    }
    if (!F.files.ref) F.ref = null;
    busy(1, 'Comparing'); await new Promise((r) => setTimeout(r, 30));
    F.example = false; analyse(); showResults();
    const low = slots.find((s) => F[s].seen < 0.7); if (low) toast(`Part of ${low === 'user' ? 'your' : 'the correct-form'} video was hard to read. Treat the fixes there with care.`);
  } catch (e) {
    demo.on = true; show('setup'); if (e.name !== 'AbortError') { console.error(e); toast(e.message || String(e)); }
  } finally { cv.pause(); cv.removeAttribute('src'); cv.load(); }
};
const fit = (v, c) => { const vw = v.videoWidth || 1, vh = v.videoHeight || 1, k = Math.min(c.width / vw, c.height / vh); return { x: (c.width - vw * k) / 2, y: (c.height - vh * k) / 2, w: vw * k, h: vh * k }; };
function analyse() {
  F.result = F.ref ? compare(F.user, F.ref, F.sport) : { single: true, U: analyzeOne(F.user, F.sport), sport: SPORTS[F.sport] };
  F.stageData = makeStage(F.user, F.ref, F.result);
}
$('exampleBtn').onclick = () => { F.user = motionBody(F.sport, 'you', 0.88); F.ref = motionBody(F.sport, 'ref'); F.example = true; demo.on = false; analyse(); showResults(); };

// ---------------- results ----------------
const R = () => F.result, dur = () => F.user.n / F.user.fps;
const autoAt = (fi) => { const m = R().map; if (!m) return 0; const a = Math.max(0, Math.min(m.length - 1, Math.floor(fi))), b = Math.min(m.length - 1, a + 1); return m[a] + (m[b] - m[a]) * (fi - a); };
// which correct-form frame goes with your frame fi
const rate = () => F.ref.fps / F.user.fps, clampR = (f) => Math.max(0, Math.min(F.ref.n - 1, f));
const moment = (who, k) => { const A = who === 'you' ? R().U : R().R; return k === 2 ? A.key : A.phases[k][0]; };
const pairsNow = () => (F.sync === 'real' ? [[moment('you', F.at), moment('ref', F.at)]] : F.pairs);
const mapAt = (fi) => { if (!F.ref) return 0; if (F.free) return F.tr; const p = F.sync === 'auto' ? [] : pairsNow(); return p.length ? clampR(mapFromPairs(p, F.user, F.ref)(fi)) : autoAt(fi); };
const phasesOf = () => R().phases || R().U.phases.map(([a, b], k) => ({ name: R().sport.phases[k], a, b }));
const sideCam = ['golf', 'bowling', 'squat', 'running', 'football'];

async function showResults() {
  show('results'); const single = !!R().single;
  if (!F.stage) {
    F.stage = new Stage($('stage3d'), { onPick: (k) => selectJoint(k) }); F.stage.onFrame = frame; F.stage.afterRender = placeTag;
    $('stage3d').addEventListener('orbit', () => { $('hint').style.opacity = 0; document.querySelectorAll('.cams button').forEach((b) => b.classList.remove('on')); });
  }
  try { await F.stage.ready; } catch (e) { toast(e.message); }
  $('legendRef').hidden = $('figRef').hidden = $('morphBox').hidden = $('fixNav').hidden = single; $('videos').hidden = F.example; $('videos').classList.toggle('single', single);
  for (const b of document.querySelectorAll('[data-group=view] button')) b.disabled = single && b.dataset.v !== 'user';
  F.t = R().U.range[0] / F.user.fps; F.paths = !single && !['dance', 'running', 'other', 'squat'].includes(F.sport); F.issue = -1; F.coach = 0; selectJoint(-1); setMorph(0);
  setView(single ? 'user' : 'overlay'); setSeg(document.querySelector('[data-group=speed]'), F.speed); $('pathBtn').classList.toggle('on', F.paths); $('arrowBtn').classList.toggle('on', F.arrows);
  F.pairs = []; F.at = 2; F.auto = R(); $('timing').hidden = $('refLane').hidden = single; document.querySelector('.time').classList.toggle('two', !single); if (!single) renderAlign(); setSync('auto');
  renderPhases(); renderScore(); renderIssues(); renderTable(); F.last = -1; cam(sideCam.includes(F.sport) && F.sport !== 'golf' ? 'side' : 'front'); setPlaying(true);
}
function cam(name) { F.stage.view(name, F.stageData.facing, F.stageData.across, F.view === 'side' ? 5.2 : 4.4); document.querySelectorAll('.cams [data-cam]').forEach((b) => b.classList.toggle('on', b.dataset.cam === name)); }
function setView(v) { F.view = v; F.stage.setMode(v); setSeg(document.querySelector('[data-group=view]'), v); F.stage.showPaths(F.paths && v === 'overlay'); }
function setMorph(m, byHand) { F.morph = m; if (byHand) F.coach = 0; const r = $('morph'); r.value = m * 100; fillRange(r); }

function buildPaths() {
  const { userPose, refPose } = F.stageData, [a, b] = R().U.range, tr = [0, 0], pts = [[], []], rp = [[], []];
  for (let i = a; i <= b; i++) {
    const P = userPose(i, F.inPlace), Q = refPose?.(mapAt(i), F.inPlace);
    [J.lWr, J.rWr].forEach((k, s) => { const p = get(P, k), q = pts[s].at(-1); if (q) tr[s] += V.len(V.sub(p, q)); pts[s].push(p); if (Q) rp[s].push(get(Q, k)); });
  }
  const s = tr[0] > tr[1] * 1.08 ? 0 : 1; carry(s); const thin = (l) => l.filter((p, i) => i === 0 || i === l.length - 1 || V.len(V.sub(p, l[i - 1])) > 0.004);
  F.stage.setPath('user', thin(pts[s]), 0xffffff); F.stage.setPath('ref', thin(rp[s]), COLORS.ref); F.stage.showPaths(F.paths && F.view === 'overlay');
}
// hands: the built-in examples hold a racket or club; in a real video we only close the playing hand
function carry(s) {
  const h = holdOf(F.sport); let hold = null;
  if (F.example) hold = h; else if (h?.prop) hold = { hands: h.prop === 'club' ? ['grip', 'grip'] : s ? ['relax', 'grip'] : ['grip', 'relax'] };
  F.stage.setHold(hold);
}
function jointErrors(i, rf) {
  let d = R().diffs?.[i]; if (!R().R) return null;
  if (F.sync !== 'auto' || F.free) { const u = R().U.m[i], r = R().R.m[Math.round(clampR(rf))]; if (!u || !r) return null; d = {}; for (const mt of METRICS) d[mt.key] = mt.kind === 'turn' ? Math.abs(u.turn) - Math.abs(r.turn) : u[mt.key] - r[mt.key]; }
  if (!d) return null; const m = new Map();
  for (const mt of METRICS) if (mt.joint >= 0) m.set(mt.joint, Math.max(0, Math.min(1, (Math.abs(d[mt.key]) / mt.thr - 0.7) / 1.8)) * (1 - F.morph));
  return m;
}

// ---------------- playback ----------------
function frame(dt) {
  if ($('results').hidden || !F.user) return;
  const [ta, tb] = span();
  if (F.playing && !F.drag) {
    if (F.hold > 0) F.hold -= dt;
    else { const t0 = F.t; F.t += dt * F.speed; if (F.t > tb || F.t < ta - 0.05) F.t = ta; else if (F.stops) { const s = stopTimes().find((x) => x > t0 + 1e-4 && x <= F.t); if (s != null) { F.t = s; F.hold = 1.6; } } }
    $('stage3d').classList.toggle('held', F.hold > 0);
  }
  if (F.coach) { // show the fix: hold yours, move into the correct form, hold, go back
    F.coach += dt; const u = (F.coach % 4.2) / 4.2, e = (x) => x * x * (3 - 2 * x); setMorph(u < 0.2 ? 0 : u < 0.45 ? e((u - 0.2) / 0.25) : u < 0.75 ? 1 : u < 0.92 ? 1 - e((u - 0.75) / 0.17) : 0);
  }
  const fi = F.t * F.user.fps, i = Math.max(0, Math.min(F.user.n - 1, Math.round(fi))), { userPose, refPose } = F.stageData;
  let up = userPose(fi, F.inPlace); const rf = mapAt(fi), rp = refPose ? refPose(rf, F.inPlace) : null; if (rp && F.morph > 0) up = lerpP(up, rp, F.morph);
  F.stage.update(up, rp, { jointErrors: jointErrors(i, rf), arrows: F.arrows && F.morph < 0.9, arc: TRI[F.joint] || null });
  $('head').style.left = `${Math.max(0, Math.min(100, (100 * F.t) / dur()))}%`; if (F.ref) $('refHead').style.left = `${(100 * rf) / F.ref.n}%`;
  if (i !== F.last) {
    const ph = phasesOf(), k = ph.findIndex((p) => i >= p.a && i <= p.b), key = Math.abs(i - R().U.key) <= 1; $('phase').textContent = ph[k]?.name || ''; $('phase').classList.toggle('key', key || k === 2);
    document.querySelectorAll('#phaseBtns button').forEach((b, q) => b.classList.toggle('on', q === k)); $('track').setAttribute('aria-valuenow', Math.round((100 * F.t) / dur())); F.last = i;
  }
  if (!F.example) syncVideos(fi);
}
function syncVideos(fi) {
  const list = [[$('vidUser'), $('cvUser'), F.caps.user, Math.max(0, fi / F.user.fps), F.hold > 0 ? 0 : F.speed, false]];
  if (F.ref) { const rf = mapAt(fi), sl = ((mapAt(fi + 3) - rf) / 3) * (F.user.fps / F.ref.fps); list.push([$('vidRef'), $('cvRef'), F.caps.ref, rf / F.ref.fps, F.hold > 0 ? 0 : Math.max(0.0625, Math.min(4, F.speed * (sl || 1))), $('mirrorRef').checked]); }
  for (const [v, c, cap, t, rate, mir] of list) {
    if (!v.duration) continue;
    if (F.playing && !F.drag && rate > 0) { if (Math.abs(v.playbackRate - rate) > 0.04) v.playbackRate = Math.max(0.0625, rate); if (v.paused) v.play().catch(() => {}); if (Math.abs(v.currentTime - t) > 0.12 && !v.seeking) v.currentTime = t; }
    else { if (!v.paused) v.pause(); if (Math.abs(v.currentTime - t) > 0.012 && !v.seeking) v.currentTime = t; }
    const dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const x = c.getContext('2d'); x.clearRect(0, 0, w, h); drawSkeleton(x, poseAt(cap, v.currentTime), fit(v, c)); v.classList.toggle('mirror', mir); c.classList.toggle('mirror', mir);
  }
}
function setPlaying(p) { if (p && F.free) lockHere(); F.playing = p; F.hold = 0; $('stage3d').classList.remove('held'); if (p) { F.coach = 0; setMorph(0); } $('playBtn').innerHTML = icon(p ? 'pause' : 'play'); $('playBtn').setAttribute('aria-label', p ? 'Pause' : 'Play'); }
const seek = (t) => { F.t = Math.max(0, Math.min(dur() - 1e-3, t)); };
const step = (d) => { setPlaying(false); seek(F.t + d / F.user.fps); };
$('playBtn').onclick = () => setPlaying(!F.playing); $('prevF').onclick = () => step(-1); $('nextF').onclick = () => step(1);
document.querySelectorAll('#results .seg').forEach((seg) => seg.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b || b.disabled) return; if (seg.dataset.group === 'speed') { F.speed = +b.dataset.v; setSeg(seg, F.speed); } else if (seg.dataset.group === 'sync') setSync(b.dataset.v); else if (seg.id === 'alignAt') { F.at = +b.dataset.v; setSeg(seg, F.at); setPlaying(false); seek(moment('you', F.at) / F.user.fps); drawLinks(); buildPaths(); } else { setView(b.dataset.v); } }));
$('arrowBtn').onclick = () => { F.arrows = !F.arrows; $('arrowBtn').classList.toggle('on', F.arrows); };
$('pathBtn').onclick = () => { F.paths = !F.paths; $('pathBtn').classList.toggle('on', F.paths); F.stage.showPaths(F.paths && F.view === 'overlay'); };
$('placeBtn').onclick = () => { F.inPlace = !F.inPlace; $('placeBtn').classList.toggle('on', F.inPlace); buildPaths(); };
$('morph').addEventListener('input', (e) => { if (F.playing) { F.playing = false; $('playBtn').innerHTML = icon('play'); } setMorph(e.target.value / 100, true); });
document.querySelectorAll('.cams [data-cam]').forEach((b) => { b.onclick = () => cam(b.dataset.cam); });
if (!$('stage3d').requestFullscreen) $('fsBtn').hidden = true;
$('fsBtn').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : $('stage3d').requestFullscreen().catch(() => {}));
$('againBtn').onclick = () => { setPlaying(false); $('vidUser').pause(); $('vidRef').pause(); demo.on = true; show('setup'); };
document.addEventListener('keydown', (e) => {
  if ($('results').hidden || e.target.matches('input')) return;
  if (e.code === 'Space' && !e.target.matches('button, summary')) { e.preventDefault(); setPlaying(!F.playing); } else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); } else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); } else if (e.key === 'Escape') selectJoint(-1);
});

// ---------------- timing ----------------
// where playback starts and ends, long enough to show both movements
function span() {
  const [a, b] = R().U.range; if (!F.ref || F.sync === 'auto') return [a / F.user.fps, b / F.user.fps];
  const p = pairsNow(), [ra, rb] = R().R.range, first = p.length ? p.reduce((x, y) => (y[0] < x[0] ? y : x)) : [a, ra], last = p.length ? p.reduce((x, y) => (y[0] > x[0] ? y : x)) : [b, rb];
  return [Math.min(a, first[0] - (first[1] - ra) / rate()) / F.user.fps, Math.max(b, last[0] + (rb - last[1]) / rate()) / F.user.fps];
}
const stopTimes = () => phasesOf().map((p, k) => (k === 2 ? R().U.key : p.a) / F.user.fps).slice(1);
const HELP = { auto: 'Both bodies are matched by position, so you compare shape, not speed. The slanted lines show where your timing differs.', real: 'Both play at their real speed from one shared moment. Whoever gets ahead is early.', hand: 'Drag each bar to the same moment, like both feet landing, then press Line up here. Add more moments to match the whole movement.' };
function setSync(v) {
  F.sync = v; F.free = false; F.hold = 0; if (F.ref) { setSeg(document.querySelector('[data-group=sync]'), v); $('syncHelp').textContent = HELP[v]; $('alignBox').hidden = v !== 'real'; $('handBox').hidden = v !== 'hand'; setSeg($('alignAt'), F.at); }
  if (v === 'hand') { setPlaying(false); if (!F.pairs.length) { F.tr = autoAt(F.t * F.user.fps); F.free = true; } }
  if (F.ref) rescore(); buildPaths(); drawTrack(); drawLinks(); F.last = -1; handUi();
}
// lining up by hand also changes what counts as a mistake, so the score follows it
function rescore() {
  const byHand = F.sync === 'hand' && F.pairs.length, next = byHand ? compare(F.user, F.ref, F.sport, mapFromPairs(F.pairs, F.user, F.ref)) : F.auto; if (next === F.result) return;
  F.result = next; F.issue = -1; F.coach = 0; setMorph(0); renderPhases(); renderScore(); renderIssues(); renderTable(); renderGaps();
}
function lockHere() {
  const u = Math.round(F.t * F.user.fps), r = Math.round(F.free ? F.tr : mapAt(u)); // moments must stay in order
  F.pairs = F.pairs.filter(([a, b]) => Math.abs(a - u) > 2 && (a < u ? b < r : b > r)); F.pairs.push([u, r]); F.pairs.sort((a, b) => a[0] - b[0]); F.free = false; rescore(); buildPaths(); drawTrack(); drawLinks(); handUi(); toast(F.pairs.length === 1 ? 'Lined up. Press play, or add another moment.' : `${F.pairs.length} moments lined up`);
}
function handUi() { $('clearBtn').hidden = !F.pairs.length; $('lockBtn').disabled = !F.free; }
function moveRef(f) { if (F.sync !== 'hand') { setPlaying(false); seekRef(f); return; } setPlaying(false); F.tr = clampR(f); F.free = true; F.last = -1; handUi(); }
// in the linked modes, dragging the correct bar moves both
function seekRef(f) { let best = 0, bd = 1e9; for (let i = 0; i < F.user.n; i++) { const d = Math.abs(mapAt(i) - f); if (d < bd) { bd = d; best = i; } } seek(best / F.user.fps); }
$('lockBtn').onclick = () => lockHere(); $('clearBtn').onclick = () => { F.pairs = []; setSync('hand'); };
$('refPrev').onclick = () => moveRef(mapAt(F.t * F.user.fps) - 1); $('refNext').onclick = () => moveRef(mapAt(F.t * F.user.fps) + 1);
$('stopsBtn').classList.toggle('on', F.stops); $('stopsBtn').onclick = () => { F.stops = !F.stops; localStorage.setItem('reform-stops', F.stops ? '1' : '0'); $('stopsBtn').classList.toggle('on', F.stops); if (F.stops) setPlaying(true); };
{
  const host = $('refTrack'); let on = false; const go = (e) => { const b = host.getBoundingClientRect(); moveRef(((e.clientX - b.left) / b.width) * F.ref.n); };
  host.addEventListener('pointerdown', (e) => { on = true; host.setPointerCapture(e.pointerId); go(e); }); host.addEventListener('pointermove', (e) => on && go(e)); for (const ev of ['pointerup', 'pointercancel']) host.addEventListener(ev, () => { on = false; });
  host.addEventListener('keydown', (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); moveRef(mapAt(F.t * F.user.fps) + d); } });
}
function renderAlign() { $('alignAt').innerHTML = R().sport.phases.map((n, k) => `<button data-v="${k}">${n}</button>`).join(''); renderGaps(); }
// how early or late you reach each moment, and how long each part takes
function renderGaps() {
  const names = R().sport.phases, t = (w, k) => (moment(w, k) - moment(w, 0)) / (w === 'you' ? F.user.fps : F.ref.fps), rows = [1, 2, 3].filter((k) => names[k]).map((k) => {
    const you = t('you', k), ref = t('ref', k), d = you - ref, ok = Math.abs(d) < 0.07; return `<button data-k="${k}"><span>${names[k]}</span><b class="${ok ? '' : 'off'}">${ok ? 'On time' : `${Math.abs(d).toFixed(2)} s ${d > 0 ? 'late' : 'early'}`}</b><span class="dim small">You ${you.toFixed(2)} s, correct ${ref.toFixed(2)} s</span></button>`; });
  $('timeGaps').innerHTML = rows.join(''); $('timeGaps').querySelectorAll('button').forEach((b) => { b.onclick = () => { F.at = +b.dataset.k; setSync('real'); setPlaying(false); seek(moment('you', F.at) / F.user.fps); }; });
}
// lines joining the same moment in both bars
function drawLinks() {
  if (!F.ref || $('results').hidden) return; const dpr = Math.min(2, devicePixelRatio || 1), size = (c) => { c.width = c.clientWidth * dpr; c.height = c.clientHeight * dpr; return c.getContext('2d'); };
  const x = size($('links')), W = $('links').width, H = $('links').height, ps = F.sync === 'auto' ? [0, 1, 2, 3].filter((k) => R().sport.phases[k]).map((k) => [moment('you', k), moment('ref', k)]) : pairsNow();
  x.lineWidth = 2 * dpr; x.strokeStyle = cssVar(F.sync === 'auto' ? '--edge' : '--ink') || '#888'; for (const [u, r] of ps) { const a = (u / F.user.n) * W, b = (r / F.ref.n) * W; x.beginPath(); x.moveTo(a, 0); x.bezierCurveTo(a, H * 0.55, b, H * 0.45, b, H); x.stroke(); }
  const y = size($('refCanvas')), W2 = $('refCanvas').width, H2 = $('refCanvas').height, [a, b] = R().R.range; y.fillStyle = cssVar('--on'); y.fillRect((a / F.ref.n) * W2, 0, ((b - a) / F.ref.n) * W2, H2); y.fillStyle = cssVar('--page'); for (const k of [1, 2, 3]) if (R().R.phases[k]) y.fillRect((R().R.phases[k][0] / F.ref.n) * W2 - dpr, 0, 2 * dpr, H2);
}

// ---------------- tap a joint ----------------
const TRI = { 11: [23, 11, 13], 12: [24, 12, 14], 13: [11, 13, 15], 14: [12, 14, 16], 23: [11, 23, 25], 24: [12, 24, 26], 25: [23, 25, 27], 26: [24, 26, 28] };
const PART = { 11: 'Left shoulder', 12: 'Right shoulder', 13: 'Left elbow', 14: 'Right elbow', 15: 'Left hand', 16: 'Right hand', 23: 'Left hip', 24: 'Right hip', 25: 'Left knee', 26: 'Right knee', 27: 'Left foot', 28: 'Right foot' };
const ARROW = '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15M13 6l6 6-6 6"/></svg>';
const DO = { 11: ['Lift it', 'Lower it'], 13: ['Straighten', 'Bend'], 23: ['Open up', 'Fold'], 25: ['Straighten', 'Bend'] };
function selectJoint(k) { F.joint = k; if (F.stage) F.stage.selected = k; $('tag').hidden = k < 0; F.tagText = ''; }
const angleOf = (P, [a, b, c]) => { const o = get(P, b); return Math.acos(Math.max(-1, Math.min(1, V.dot(V.norm(V.sub(get(P, a), o)), V.norm(V.sub(get(P, c), o)))))) * 57.29578; };
function placeTag() {
  const el = $('tag'), k = F.joint; if (k < 0 || $('results').hidden) return;
  const s = F.stage.screenOf(k), U = F.stage.user?.P, Q = F.stage.ref?.P; if (!s) { el.hidden = true; return; } el.hidden = false;
  let html;
  if (TRI[k]) {
    const u = U && angleOf(U, TRI[k]), r = Q && angleOf(Q, TRI[k]);
    if (u != null && r != null) { const d = Math.round(r) - Math.round(u), w = DO[k % 2 ? k : k - 1]; html = `<b>${PART[k]}</b><span class="num">${Math.round(u)}°${ARROW}${Math.round(r)}°</span><span class="do ${Math.abs(d) < 8 ? 'ok' : ''}">${Math.abs(d) < 8 ? 'Matches' : `${w[d > 0 ? 0 : 1]} ${Math.abs(d)}°`}</span>`; }
    else html = `<b>${PART[k]}</b><span class="num">${Math.round(u ?? r)}°</span>`;
  } else if (U && Q && F.view === 'overlay') { const d = V.len(V.sub(get(U, k), get(Q, k))) * 100; html = `<b>${PART[k]}</b><span class="num">${Math.round(d)} cm</span><span class="do ${d < 8 ? 'ok' : ''}">${d < 8 ? 'In the right place' : 'away from the correct spot'}</span>`; } else html = `<b>${PART[k]}</b>`;
  if (html !== F.tagText) { el.innerHTML = html; F.tagText = html; }
  const W = F.stage.host.clientWidth, H = F.stage.host.clientHeight, w = el.offsetWidth, h = el.offsetHeight, right = s[0] + 44 + w < W - 6;
  el.style.transform = `translate(${Math.max(6, Math.min(W - w - 6, right ? s[0] + 44 : s[0] - 44 - w))}px, ${Math.max(6, Math.min(H - h - 6, s[1] - h / 2))}px)`;
}

// ---------------- timeline ----------------
function renderPhases() {
  const host = $('phaseBtns'); host.innerHTML = ''; const n = F.user.n, ph = phasesOf();
  ph.forEach((p, k) => { const b = document.createElement('button'); b.textContent = p.name; b.title = p.name; const end = ph[k + 1]?.a ?? n; b.style.flex = `${Math.max(end - (k ? p.a : 0), n * 0.13)} 1 0`; b.onclick = () => { setPlaying(false); seek((k === 2 ? R().U.key : p.a) / F.user.fps); }; host.append(b); });
}
function drawTrack() {
  const cv = $('trackCanvas'), host = $('track'), dpr = Math.min(2, devicePixelRatio || 1); cv.width = host.clientWidth * dpr; cv.height = host.clientHeight * dpr;
  const x = cv.getContext('2d'), W = cv.width, H = cv.height, n = F.user.n, [a, b] = R().U.range, X = (i) => (i / n) * W;
  x.fillStyle = cssVar('--on'); x.fillRect(X(a), 0, X(b) - X(a), H);
  const cG = cssVar('--bar-good'), cM = cssVar('--bar-mid'), cO = cssVar('--bar-off');
  if (R().err) { // the taller and more orange, the further off you are
    for (let i = a; i < b; i++) { const e = Math.min(1, R().err[i] / 26), h = Math.max(3 * dpr, e * (H - 8 * dpr)); x.fillStyle = e < 0.28 ? cG : e < 0.5 ? cM : cO; x.fillRect(X(i), H - h, X(i + 1) - X(i) + 0.6, h); }
  }
  x.fillStyle = cssVar('--page'); for (const p of phasesOf().slice(1)) x.fillRect(X(p.a) - dpr, 0, 2 * dpr, H);
}
for (const ev of ['resize', 'reform-theme']) addEventListener(ev, () => { if (F.result && !$('results').hidden) { drawTrack(); drawLinks(); } });
{
  const host = $('track'), go = (e) => { const r = host.getBoundingClientRect(); if (F.sync === 'hand' && !F.pairs.length) { F.tr = mapAt(F.t * F.user.fps); F.free = true; } seek(((e.clientX - r.left) / r.width) * dur()); };
  host.addEventListener('pointerdown', (e) => { F.drag = true; setPlaying(false); host.setPointerCapture(e.pointerId); go(e); }); host.addEventListener('pointermove', (e) => F.drag && go(e));
  for (const ev of ['pointerup', 'pointercancel']) host.addEventListener(ev, () => { F.drag = false; });
}

// ---------------- score and fixes ----------------
const grade = (s) => (s >= 80 ? '' : s >= 60 ? 'mid' : 'low');
function renderScore() {
  const single = R().single, s = R().score; $('scoreNum').hidden = single;
  $('sportLabel').textContent = `${R().sport.name}${F.example ? ', built-in example' : ''}`;
  $('scoreText').textContent = single ? 'Your form in 3D' : s >= 85 ? 'Very close to the correct form' : s >= 70 ? 'Good, with a few things to fix' : s >= 50 ? 'Getting there. Start with the first fix' : 'Big differences. Take one fix at a time';
  if (!single) { const t0 = performance.now(), run = (n) => { const u = Math.min(1, (n - t0) / 900); $('scoreNum').textContent = Math.round(s * (1 - (1 - u) ** 4)); if (u < 1) requestAnimationFrame(run); }; $('scoreNum').textContent = s; requestAnimationFrame(run); }
  const host = $('phaseScores'); host.innerHTML = ''; if (single) return;
  phasesOf().forEach((p) => { const b = document.createElement('button'); b.innerHTML = `<span>${p.name}</span><span class="pbar"><i class="${grade(p.score)}" style="width:${p.score}%"></i></span><span class="num">${p.score}</span>`; b.onclick = () => { setPlaying(false); seek(p.a / F.user.fps); }; host.append(b); });
}
const CAM = { knee: 'side', hip: 'side', fwdLean: 'side', elbow: 'three', shoulder: 'front', sideLean: 'front', stance: 'front', turn: 'top', head: 'front' };
function renderIssues() {
  const host = $('issues'); host.innerHTML = '';
  if (R().single) { host.innerHTML = '<p class="empty">Add a correct-form video to get fixes. Until then, spin your body around, step through it, and tap any joint to read its angle.</p>'; $('goodBox').hidden = true; return; }
  if (!R().issues.length) { host.innerHTML = '<p class="empty">No big differences found. You match the correct form closely.</p>'; $('fixNav').hidden = true; }
  R().issues.forEach((it, k) => {
    const d = document.createElement('div'), deg = it.user != null && it.metric.kind !== 'stance'; d.className = 'fix'; let g = '';
    if (it.user != null) { const u = it.metric.kind === 'turn' ? Math.abs(it.user) : it.user, r = it.metric.kind === 'turn' ? Math.abs(it.ref) : it.ref, lean = /Lean/.test(it.metric.kind), lo = lean ? -60 : 0, hi = it.metric.kind === 'stance' ? 4 : lean ? 60 : it.metric.kind === 'turn' ? 100 : 180, x = (v) => Math.max(0, Math.min(100, (100 * (v - lo)) / (hi - lo))), f = (v) => (deg ? `${Math.round(v)}°` : `${v.toFixed(1)} hip widths`);
      g = `<div class="gauge"><div class="g"><span class="span" style="left:${Math.min(x(u), x(r))}%;width:${Math.abs(x(u) - x(r))}%"></span><span class="m" style="left:${x(u)}%"></span><span class="m r" style="left:${x(r)}%"></span></div><div class="t"><span>You <b>${f(u)}</b></span><span>Correct <b>${f(r)}</b></span></div></div>`; }
    d.innerHTML = `<button aria-expanded="false"><span class="num">${k + 1}</span><span>${it.title}</span>${icon('right')}</button><div class="more"><div><p class="tip">${it.tip}</p>${g}<div class="acts"><button class="btn quiet" data-a="fix">${icon('body')}Show me the fix</button></div></div></div>`;
    d.firstChild.onclick = () => (F.issue === k ? openIssue(-1) : openIssue(k)); d.querySelector('[data-a=fix]').onclick = () => { openIssue(k); if (innerWidth <= 960) $('stage3d').scrollIntoView({ behavior: 'smooth', block: 'start' }); }; host.append(d);
  });
  const good = R().strengths || []; $('goodBox').hidden = !good.length; $('goodList').innerHTML = good.map((g) => `<li>${icon('check')}${g.replace('the reference', 'the correct form')}</li>`).join('');
}
function openIssue(k) {
  F.issue = k; document.querySelectorAll('.fix').forEach((c, j) => { c.classList.toggle('open', j === k); c.firstChild.setAttribute('aria-expanded', j === k); });
  if (k < 0) { F.coach = 0; setMorph(0); selectJoint(-1); return; }
  const it = R().issues[k], kind = it.metric.kind;
  if (kind === 'tempo') { selectJoint(-1); F.at = 0; setSync('real'); F.issue = k; setView('side'); cam('front'); F.t = R().U.range[0] / F.user.fps; setPlaying(true); return; }
  setPlaying(false); if (F.view !== 'overlay') setView('overlay'); seek(it.frame / F.user.fps); F.coach = 1e-3;
  const j = it.metric.joints?.[0] ?? it.metric.joint; selectJoint(PICK.includes(j) ? j : -1); cam(CAM[kind] || 'three');
}
const go = (d) => { const n = R().issues.length; if (n) openIssue(((F.issue < 0 ? (d > 0 ? -1 : 0) : F.issue) + d + n) % n); };
$('prevFix').onclick = () => go(-1); $('nextFix').onclick = () => go(1);

function renderTable() {
  const res = R();
  const phases = phasesOf();
  const rows = METRICS.map((mt) => {
    const cells = phases.map((p) => {
      let su = 0, sr = 0, c = 0;
      for (let i = p.a; i <= p.b; i++) {
        const mu = res.U.m[i]; if (!mu) continue;
        su += mt.kind === 'turn' ? Math.abs(mu.turn) : mu[mt.key];
        if (!res.single) { const mr = res.R.m[Math.round(res.map[i])]; sr += mt.kind === 'turn' ? Math.abs(mr.turn) : mr[mt.key]; }
        c++;
      }
      if (!c) return '<td>-</td>';
      const f = (v) => (mt.kind === 'stance' ? (v / c).toFixed(1) : `${Math.round(v / c)}°`);
      if (res.single) return `<td>${f(su)}</td>`;
      const off = Math.abs(su / c - sr / c) >= mt.thr;
      return `<td class="${off ? 'off' : ''}">${f(su)} <span class="dim">/ ${f(sr)}</span></td>`;
    }).join('');
    const label = { knee: 'Knee bend', hip: 'Hip angle', elbow: 'Elbow', shoulder: 'Arm raise', fwdLean: 'Forward lean', sideLean: 'Side tilt', turn: 'Shoulder turn', stance: 'Stance width' }[mt.kind];
    const side = mt.key[0] === 'l' && mt.kind !== 'stance' ? ' (L)' : mt.key[0] === 'r' ? ' (R)' : '';
    return `<tr><td>${label}${side}</td>${cells}</tr>`;
  }).join('');
  $('table').innerHTML = `<div class="dim">${res.single ? 'Your average in each phase.' : 'You / correct, averaged over each phase. Orange needs work.'}</div>
    <table class="mt"><tr><th></th>${phases.map((p) => `<th>${p.name}</th>`).join('')}</tr>${rows}</table>`;
}

