# Reform: fix your form in 3D

**Open it:** https://mnm1122000.github.io/Reform/ (on a phone: Share, then Add to Home Screen)

A free form-correction app for any sport you can film: golf, bowling, badminton, tennis, basketball, football, squats, running, dance.

## Form Check
1. Record or upload your attempt, and add the correct form (a pro, a coach, or your own best attempt).
2. Both become 3D bodies on one court, timed together move for move, facing the same way.
3. Orange marks where you are off. Tap any joint to read its angle, or drag the slider and your body moves into the correct position.

No video yet? "Try the example" uses movements posed by hand in `motions.js`. They are illustrations, not coaching data.

## 8Count
Learn a dance count by count: beat detection, spoken counts or clicks, a 3D body, the pose on every count, loops and slow motion.

## How the 3D body works
- `pose.js` reads 33 body points per frame on your device (Google MediaPipe Pose, Apache-2.0).
- `motion3d.js` fits them to a real body: fixed limb lengths, the angle of each limb from the picture, depth worked out from how short it looks across the whole clip, knees that only bend the right way, and feet that stay planted.
- `human.js` holds the proportions, taken from standard body-measurement tables (Drillis & Contini / Winter).
- `armnet.js` is a tiny network that works out how far forward or back the arms are. It was trained on our own rendered movements with `tools/train-arms.py`.
- `robot.js` models the robot figure in code: light panels over dark round motors, with bending fingers. `characters.js` draws it (or a slim robot, or a stick figure) in one plain colour.
- `props.js` makes the rackets, club and balls. The grip in `human.js` closes each finger until it rests on the handle.
- No third-party character model is used.

Depth from one camera is always an estimate, so film from about the same angle as the correct form.

## Private
Videos are never uploaded. No account, no server.

## Pasting links (optional)
Websites cannot read TikTok, Instagram or YouTube videos directly. To paste links, install [Node.js](https://nodejs.org) and
[yt-dlp](https://github.com/yt-dlp/yt-dlp) (`winget install yt-dlp`), then double-click **Start Reform.bat** and keep it open.
Links then work at http://localhost:5177 and on the published site on the same computer.
For personal practice only; respect creators and each platform's terms.
