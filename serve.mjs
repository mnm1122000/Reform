// Reform local server + LINK HELPER (no installs needed besides yt-dlp):
//   node serve.mjs   ->  http://localhost:5177
// The link helper lets you paste TikTok / Instagram / YouTube links. It uses
// yt-dlp on YOUR computer to fetch the clip, sends it to the app, then deletes it.
// For personal practice only — respect creators and each platform's rules.
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 5177;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.png': 'image/png', '.mp4': 'video/mp4' };

// ---------- find yt-dlp ----------
function findYtDlp() {
  const candidates = [
    process.env.YTDLP,
    path.join(os.homedir(), 'Downloads', 'LinkDrop', '.venv', 'Scripts', 'yt-dlp.exe'), // LinkDrop's engine
    'yt-dlp',
  ].filter(Boolean);
  for (const c of candidates) {
    try {
      const r = spawnSync(c, ['--version'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
      if (r.status === 0) return { cmd: c, version: r.stdout.trim() };
    } catch { /* try next */ }
  }
  return null;
}
const ytdlp = findYtDlp();

// Pages allowed to call the helper from the browser
const ALLOWED_ORIGINS = [/^https:\/\/mnm1122000\.github\.io$/, /^http:\/\/localhost(:\d+)?$/, /^http:\/\/127\.0\.0\.1(:\d+)?$/,
  /^http:\/\/(10|192\.168|172\.(1[6-9]|2\d|3[01]))\.[\d.]+(:\d+)?$/];
function cors(req, res) {
  const o = req.headers.origin;
  if (o && ALLOWED_ORIGINS.some((r) => r.test(o))) {
    res.setHeader('Access-Control-Allow-Origin', o);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Private-Network', 'true'); // lets the https site reach localhost
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Expose-Headers', 'X-Title');
  }
}
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };

let busy = 0;
async function fetchLink(url, res) {
  let u;
  try { u = new URL(url); } catch { return json(res, 400, { error: 'That is not a valid link.' }); }
  if (!/^https?:$/.test(u.protocol)) return json(res, 400, { error: 'Only http(s) links are supported.' });
  if (!ytdlp) return json(res, 500, { error: 'yt-dlp was not found on this computer.' });
  if (busy >= 2) return json(res, 429, { error: 'Busy with another link, try again in a moment.' });
  busy++;
  const dir = path.join(os.tmpdir(), '8count-dl', crypto.randomBytes(6).toString('hex'));
  await fsp.mkdir(dir, { recursive: true });
  const args = [
    '--no-playlist', '--no-progress', '--no-warnings', '--restrict-filenames',
    '--max-filesize', '300M',
    // prefer H.264 + AAC MP4 (plays everywhere, incl. iPhone); fall back to best
    '-f', 'bv*[vcodec^=avc1][height<=1080]+ba[acodec^=mp4a]/b[ext=mp4][vcodec^=avc1]/bv*[height<=1080]+ba/b',
    '--merge-output-format', 'mp4',
    '--print', 'after_move:title',
    '-o', path.join(dir, 'clip.%(ext)s'),
    '--', u.href,
  ];
  console.log(`[link] fetching ${u.hostname}${u.pathname}`);
  let title = '', errText = '';
  const child = spawn(ytdlp.cmd, args, { windowsHide: true });
  const killer = setTimeout(() => child.kill(), 180000);
  child.stdout.on('data', (d) => { title += d.toString(); });
  child.stderr.on('data', (d) => { errText += d.toString(); });
  child.on('close', async (code) => {
    clearTimeout(killer);
    const cleanup = () => fsp.rm(dir, { recursive: true, force: true }).catch(() => {}).finally(() => { busy--; });
    try {
      const files = (await fsp.readdir(dir)).filter((f) => !f.endsWith('.part'));
      if (code !== 0 || !files.length) {
        const msg = (errText.match(/ERROR:.*$/m) || [errText.trim().split('\n').pop() || 'Download failed'])[0];
        console.log(`[link] failed: ${msg}`);
        json(res, 502, { error: msg.replace(/^ERROR:\s*/, '').slice(0, 300) });
        return cleanup();
      }
      const file = path.join(dir, files[0]);
      const stat = await fsp.stat(file);
      res.writeHead(200, {
        'Content-Type': types[path.extname(file)] || 'video/mp4',
        'Content-Length': stat.size,
        'X-Title': encodeURIComponent(title.trim().split('\n').pop() || 'video'),
        'Cache-Control': 'no-store',
      });
      const stream = fs.createReadStream(file);
      stream.pipe(res);
      stream.on('close', cleanup); // delete the clip right after sending it
      console.log(`[link] sent ${(stat.size / 1e6).toFixed(1)} MB, deleted from disk`);
    } catch (e) {
      json(res, 500, { error: String(e.message || e) });
      cleanup();
    }
  });
}

http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname.startsWith('/api/')) {
    cors(req, res);
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    if (u.pathname === '/api/ping') return json(res, 200, { ok: true, linkHelper: !!ytdlp, ytdlp: ytdlp?.version || null });
    if (u.pathname === '/api/link') return fetchLink(u.searchParams.get('url') || '', res);
    return json(res, 404, { error: 'unknown api' });
  }
  let p = decodeURIComponent(u.pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(root, path.normalize(p));
  if (!file.startsWith(root + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}).listen(port, '0.0.0.0', () => {
  console.log(`\n  Reform is running:  http://localhost:${port}`);
  for (const ifs of Object.values(os.networkInterfaces())) {
    for (const i of ifs) if (i.family === 'IPv4' && !i.internal) console.log(`  On your phone (same Wi-Fi):  http://${i.address}:${port}`);
  }
  console.log(ytdlp ? `  Link helper ON (yt-dlp ${ytdlp.version}): paste TikTok / IG / YouTube links in the app.`
    : '  Link helper OFF: yt-dlp not found. Install it with:  winget install yt-dlp');
  console.log('  Keep this window open while you use the app.\n');
});
