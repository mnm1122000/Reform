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
