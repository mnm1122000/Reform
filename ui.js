// ui.js — small shared interface helpers.
export const $ = (id) => document.getElementById(id);
export const icon = (n) => `<svg class="i" aria-hidden="true"><use href="assets/icons.svg#${n}"/></svg>`;
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export function toast(msg) {
  let t = document.querySelector('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2400);
}
// slide the marker of a segmented control under the chosen button
export function mark(seg) {
  let m = seg.querySelector('.mark'); if (!m) { m = document.createElement('span'); m.className = 'mark'; seg.prepend(m); }
  const b = seg.querySelector('button.on'); m.hidden = !b; if (b) { m.style.width = `${b.offsetWidth}px`; m.style.transform = `translateX(${b.offsetLeft}px)`; }
}
export function setSeg(seg, v) { seg.querySelectorAll('button').forEach((b) => { const on = b.dataset.v === String(v); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); mark(seg); }
export const fillRange = (r) => r.style.setProperty('--p', `${(100 * (r.value - r.min)) / (r.max - r.min)}%`);
addEventListener('resize', () => document.querySelectorAll('.seg').forEach(mark));
document.fonts?.ready.then(() => document.querySelectorAll('.seg').forEach(mark));
export function lerpP(a, b, t) { const o = new Float32Array(99); for (let i = 0; i < 99; i++) o[i] = a[i] + (b[i] - a[i]) * t; return o; }
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});

// ---------- dark mode + character, in every header ----------
import { snapPoses } from './viewer3d.js';
import { CHARS, TINTS, getChar, setChar, getTint, setTint } from './characters.js';
import { motionAt } from './motions.js';
export const isDark = () => document.documentElement.dataset.theme === 'dark';
export const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
{
  const box = document.createElement('div'); box.className = 'tools'; document.querySelector('.top').append(box);
  box.innerHTML = `<button class="toggle" id="charBtn" aria-expanded="false" aria-controls="chars" title="Choose a figure and colour">${icon('body')}<span>Figure</span></button><button class="toggle" id="themeBtn"></button><div id="chars" class="chars" hidden></div>`;
  const tb = box.querySelector('#themeBtn'), cb = box.querySelector('#charBtn'), pop = box.querySelector('#chars');
  const label = () => { const d = isDark(); tb.innerHTML = `${icon(d ? 'sun' : 'moon')}<span>${d ? 'Light' : 'Dark'}</span>`; tb.title = d ? 'Switch to light mode' : 'Switch to dark mode'; tb.setAttribute('aria-label', tb.title); document.querySelector('meta[name=theme-color]').content = d ? '#0b1110' : '#f3f6f4'; };
  tb.onclick = () => { document.documentElement.dataset.theme = isDark() ? 'light' : 'dark'; localStorage.setItem('reform-theme', document.documentElement.dataset.theme); label(); dispatchEvent(new Event('reform-theme')); };
  label();
  const paintYou = () => document.documentElement.style.setProperty('--you', `#${TINTS.find((t) => t[0] === getTint())[2].toString(16).padStart(6, '0')}`);
  paintYou(); addEventListener('reform-char', paintYou);
  let built = false;
  const show = (v) => { pop.hidden = !v; cb.setAttribute('aria-expanded', v); if (v && !built) { built = true; build(); } };
  const draw = async () => { for (const b of pop.querySelectorAll('[data-k]')) { const jobs = [{ canvas: b.firstChild, P: motionAt('dance', 0.5).P, tight: true }]; jobs.char = b.dataset.k; await snapPoses(jobs, 240, 300).catch(() => {}); } };
  const build = () => {
    for (const [k, n] of CHARS) { const b = document.createElement('button'); b.innerHTML = `<canvas width="4" height="5"></canvas>${n}`; b.dataset.k = k; b.onclick = () => { setChar(k); sel(); }; pop.append(b); }
    const row = document.createElement('div'); row.className = 'tints'; row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Colour'); pop.append(row);
    for (const [k, n, c] of TINTS) { const b = document.createElement('button'); b.dataset.t = k; b.title = n; b.setAttribute('aria-label', n); b.style.setProperty('--c', `#${c.toString(16).padStart(6, '0')}`); b.onclick = () => { setTint(k); sel(); draw(); }; row.append(b); }
    sel(); draw();
  };
  const sel = () => pop.querySelectorAll('button').forEach((b) => { const on = b.dataset.k ? b.dataset.k === getChar() : b.dataset.t === getTint(); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  cb.onclick = () => show(pop.hidden);
  document.addEventListener('pointerdown', (e) => { if (!pop.hidden && !box.contains(e.target)) show(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) { show(false); cb.focus(); } });
}
