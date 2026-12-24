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
import { CHARS, getChar, setChar } from './characters.js';
import { motionAt } from './motions.js';
export const isDark = () => document.documentElement.dataset.theme === 'dark';
export const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
{
  const box = document.createElement('div'); box.className = 'tools'; document.querySelector('.top').append(box);
  box.innerHTML = `<button class="toggle" id="charBtn" aria-expanded="false" aria-controls="chars" title="Choose a character">${icon('body')}<span>Character</span></button><button class="toggle" id="themeBtn"></button><div id="chars" class="chars" hidden></div>`;
  const tb = box.querySelector('#themeBtn'), cb = box.querySelector('#charBtn'), pop = box.querySelector('#chars');
  const label = () => { const d = isDark(); tb.innerHTML = `${icon(d ? 'sun' : 'moon')}<span>${d ? 'Light' : 'Dark'}</span>`; tb.title = d ? 'Switch to light mode' : 'Switch to dark mode'; tb.setAttribute('aria-label', tb.title); document.querySelector('meta[name=theme-color]').content = d ? '#0b1110' : '#f3f6f4'; };
  tb.onclick = () => { document.documentElement.dataset.theme = isDark() ? 'light' : 'dark'; localStorage.setItem('reform-theme', document.documentElement.dataset.theme); label(); dispatchEvent(new Event('reform-theme')); };
  label();
  let built = false;
  const show = (v) => { pop.hidden = !v; cb.setAttribute('aria-expanded', v); if (v && !built) { built = true; build(); } };
  const build = async () => {
    for (const [k, n] of CHARS) {
      const b = document.createElement('button'); b.innerHTML = `<canvas width="3" height="4"></canvas>${n}`; b.dataset.k = k; b.onclick = () => { setChar(k); sel(); }; pop.append(b);
      const jobs = [{ canvas: b.firstChild, P: motionAt('dance', 0.5).P, tight: true }]; jobs.char = k; snapPoses(jobs, 180, 240).catch(() => {});
    }
    sel();
  };
  const sel = () => pop.querySelectorAll('button').forEach((b) => { const on = b.dataset.k === getChar(); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  cb.onclick = () => show(pop.hidden);
  document.addEventListener('pointerdown', (e) => { if (!pop.hidden && !box.contains(e.target)) show(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) { show(false); cb.focus(); } });
}
