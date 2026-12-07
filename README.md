# Reform – see your form, fix your form

**Open it:** https://mnm1122000.github.io/Reform/ (on your phone: *Share → Add to Home Screen*)

Reform is a free form-correction app for **any sport**: golf, bowling, badminton, tennis, basketball,
football, squats and lifting, running, dance, or anything you can film.

## 🎯 Form Check
1. Record or upload **your** attempt.
2. Add the **correct form**: a pro, a coach, or your own best attempt (upload or paste a link).
3. Reform turns both into **3D figures** and:
   - **times them together** move for move (dynamic time warping), even if one is faster,
   - puts them on **one 3D stage**: same size, same facing, camera tilt removed (works even if filmed from different angles),
   - marks every joint **green → red** by how far off it is, with **yellow arrows** showing where to move,
   - draws **swing paths** for both, splits the motion into **phases** (e.g. Address → Backswing → Impact → Follow-through),
   - gives a **score** and your **top fixes** in plain words, each with **Show me** to jump to that moment in 3D,
   - compares **tempo**, and supports **left- vs right-handed** references (mirror).
   - Views: overlay, side by side, only me, only reference; front / side / back / top camera; ¼× slow motion.

## 💃 8Count
Learn any dance count by count: AI skeleton, BPM and beat detection, spoken counts or clicks, a breakdown of every move per count, loops and slow motion.

## Private & free
Everything runs **on your device** (Google MediaPipe Pose + three.js). Videos are never uploaded. No server, no account.

## Paste links (optional link helper)
Websites can't read TikTok / Instagram / YouTube videos directly. To paste links:
install [Node.js](https://nodejs.org) and [yt-dlp](https://github.com/yt-dlp/yt-dlp) (`winget install yt-dlp`),
then double-click **`Start Reform.bat`** (or `node serve.mjs`) and keep it open. Links then work at
http://localhost:5177, on the published site on the same computer, and on your phone at `http://<your-PC-IP>:5177`.
For personal practice only; respect creators and each platform's terms.
