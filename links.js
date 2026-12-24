// links.js — paste a TikTok / Instagram / YouTube link.
// Websites can't read those videos directly, so this talks to the Reform link helper
// (node serve.mjs on your computer, which uses yt-dlp). Without it we explain how to save the clip.
export const HELPER = /github\.io$/.test(location.hostname) || location.protocol === 'file:' ? 'http://localhost:5177' : '';

export async function helperAvailable() {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 1500);
    const r = await fetch(`${HELPER}/api/ping`, { signal: ctl.signal });
    clearTimeout(t);
    return r.ok && (await r.json()).linkHelper;
  } catch { return false; }
}

export function siteName(url) {
  if (/tiktok\.com/i.test(url)) return 'TikTok';
  if (/instagram\.com/i.test(url)) return 'Instagram';
  if (/youtu\.?be/i.test(url)) return 'YouTube';
  if (/facebook\.com|fb\.watch/i.test(url)) return 'Facebook';
  if (/(twitter|x)\.com/i.test(url)) return 'X';
  return 'that site';
}

export async function fetchViaHelper(url) {
  const r = await fetch(`${HELPER}/api/link?url=${encodeURIComponent(url)}`);
  if (!r.ok) {
    const err = await r.json().catch(() => ({}));
    throw new Error(err.error || `Download failed (${r.status})`);
  }
  const title = decodeURIComponent(r.headers.get('X-Title') || 'video');
  const blob = await r.blob();
  return new File([blob], `${title}.mp4`, { type: blob.type || 'video/mp4' });
}

export function linkGuideHtml(url, reason) {
  const site = siteName(url);
  let steps;
  if (site === 'TikTok') steps = '<li>Open the video in TikTok, tap <b>Share</b>, then <b>Save video</b>.</li>';
  else if (site === 'Instagram') steps = '<li>Open the Reel, tap the <b>paper-plane</b> icon, then <b>Download</b> if you see it. If not, use your <b>screen recorder</b>.</li>';
  else if (site === 'YouTube') steps = '<li>Use your phone\'s <b>screen recorder</b> while the video plays.</li>';
  else steps = '<li>Save the video to your phone, or screen-record it.</li>';
  return `${reason ? `<div class="err">${reason}</div>` : ''}<b>Save the video first:</b><ol>${steps}<li>Then tap <b>Upload</b> and pick it.</li></ol>
    <div class="fine small">To paste links directly, open Reform on your computer with <b>Start Reform.bat</b>.</div>`;
}
