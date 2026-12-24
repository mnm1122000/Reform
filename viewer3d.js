// viewer3d.js — the 3D court: skinned human bodies, orbit camera, joint picking,
// angle arcs, "move here" arrows and swing paths. three.js (MIT).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { get } from './human.js';
import { makeFigure, getChar, getTint, PICK, COLORS } from './characters.js';
export { PICK, COLORS };
const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const THEME = { light: { bg: 0x0c5a44, floor: 0x0f6a50, sky: 0xffffff, ground: 0x2c7a62, line: 0.62 }, dark: { bg: 0x0d1513, floor: 0x15211d, sky: 0xdfeae5, ground: 0x24352f, line: 0.34 } };
const theme = () => THEME[document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'];

function courtLines() {
  const g = new THREE.Group(), mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.62, fog: true });
  const bar = (w, d, x, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.003, z); g.add(m); };
  bar(12, 0.05, 0, -1.6); bar(12, 0.05, 0, 2.4); bar(0.05, 9, -2.2, 0); bar(0.05, 9, 2.2, 0); bar(0.05, 6, 0, -4.6);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.94, 0.98, 96), mat); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.003; g.add(ring);
  g.userData.mat = mat; return g;
}

export class Stage {
  constructor(host, { onPick, interactive = true } = {}) {
    this.host = host; this.onPick = onPick;
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.NeutralToneMapping;
    host.prepend(r.domElement);
    const scene = (this.scene = new THREE.Scene());
    scene.background = new THREE.Color(); scene.fog = new THREE.Fog(0, 5.5, 11);
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.05, 40);
    this.camera.position.set(1.2, 1.35, 4.2);
    const c = (this.controls = new OrbitControls(this.camera, r.domElement));
    c.enableDamping = true; c.dampingFactor = 0.07; c.enablePan = false; c.maxPolarAngle = Math.PI * 0.52; c.minDistance = 1.3; c.maxDistance = 8;
    c.enabled = interactive; c.target.set(0, 0.92, 0);
    c.addEventListener('start', () => { this.fly = null; this.auto = 0; host.dispatchEvent(new Event('orbit')); });
    const hemi = new THREE.HemisphereLight(0xffffff, 0x2c7a62, 1.5); scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff6e6, 2.6); sun.position.set(2.2, 4.6, 2.8); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.012; sun.shadow.radius = 5;
    Object.assign(sun.shadow.camera, { left: -2.6, right: 2.6, top: 2.6, bottom: -2.6, near: 0.5, far: 12 });
    this.sun = sun; scene.add(sun, sun.target);
    const rim = new THREE.DirectionalLight(0xcfeee2, 1.1); rim.position.set(-2.5, 2.4, -3); scene.add(rim);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(14, 64), new THREE.MeshStandardMaterial({ roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; const lines = courtLines(); scene.add(floor, lines);
    const dress = () => { const t = theme(); scene.background.set(t.bg); scene.fog.color.set(t.bg); floor.material.color.set(t.floor); hemi.color.set(t.sky); hemi.groundColor.set(t.ground); lines.userData.mat.opacity = t.line; };
    dress(); addEventListener('reform-theme', dress);
    this.extra = new THREE.Group(); scene.add(this.extra);
    this.arrows = Array.from({ length: 3 }, () => this._arrow());
    this.arcs = [this._arc(COLORS.off), this._arc(COLORS.ref)];
    this.paths = {}; this.mode = 'overlay'; this.spread = 0.62; this.auto = 0; this.focus = v3([0, 0.92, 0]);
    this.selected = -1;
    this.ready = this.setCharacter(getChar());
    addEventListener('reform-char', (e) => this.setCharacter(e.detail).catch(() => {}));
    this._resize = () => {
      const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return;
      r.setSize(w, h, false); this.camera.aspect = w / h;
      this.camera.fov = w / h < 0.8 ? 32 + (0.8 - w / h) * 26 : 32; this.camera.updateProjectionMatrix();
    };
    new ResizeObserver(this._resize).observe(host); this._resize();
    this.visible = true;
    new IntersectionObserver((e) => { this.visible = e[0].isIntersecting; }).observe(host);
    // tap vs drag
    let dn = null;
    r.domElement.addEventListener('pointerdown', (e) => { dn = [e.clientX, e.clientY]; });
    r.domElement.addEventListener('pointerup', (e) => { if (dn && Math.hypot(e.clientX - dn[0], e.clientY - dn[1]) < 7) this.onPick?.(this.pick(e.clientX, e.clientY)); dn = null; });
    r.domElement.addEventListener('pointermove', (e) => { if (onPick && e.pointerType === 'mouse' && !e.buttons) r.domElement.style.cursor = this.pick(e.clientX, e.clientY) >= 0 ? 'pointer' : 'grab'; });
    let last = performance.now();
    const loop = (now) => {
      requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      if (!this.visible || !host.clientWidth) return;
      this.onFrame?.(dt);
      this._camera(dt);
      if (this.user) { this.user.selected = this.selected; this.user.tick(dt, Math.abs(Math.sin(now / 260))); }
      r.render(scene, this.camera);
      this.afterRender?.();
    };
    requestAnimationFrame(loop);
  }

  async setCharacter(c) {
    const tag = (this._char = c), [u, g] = await Promise.all([makeFigure(c, false), makeFigure(c, true)]);
    if (this._char !== tag) return; // a newer choice won
    const old = [this.user, this.ref]; for (const o of old) if (o) this.scene.remove(o.group);
    u.setHold(this.hold); g.setHold(this.hold); u.group.visible = g.group.visible = false; this.scene.add(u.group, g.group); this.user = u; this.ref = g;
    if (old[0]?.P) { u.setPose(old[0].P, old[0].group.position.x); u.err.set(old[0].err); } if (old[1]?.P) g.setPose(old[1].P, old[1].group.position.x);
  }

  setHold(h) { this.hold = h; this.user?.setHold(h); this.ref?.setHold(h); }

  _camera(dt) {
    const c = this.controls, t = c.target;
    if (this.fly) {
      this.fly.u = Math.min(1, this.fly.u + dt / 0.7);
      const e = 1 - Math.pow(1 - this.fly.u, 4), s = new THREE.Spherical();
      const f = this.fly; s.radius = f.a.radius + (f.b.radius - f.a.radius) * e; s.phi = f.a.phi + (f.b.phi - f.a.phi) * e; s.theta = f.a.theta + f.dth * e;
      this.camera.position.copy(t).add(new THREE.Vector3().setFromSpherical(s));
      if (this.fly.u >= 1) this.fly = null;
    }
    // follow the athlete as they travel, keeping the viewer's angle
    const d = this.focus.clone().sub(t).multiplyScalar(1 - Math.exp(-dt * 5)); t.add(d); this.camera.position.add(d);
    this.sun.position.set(t.x + 2.2, 4.6, t.z + 2.8); this.sun.target.position.set(t.x, 0, t.z);
    c.autoRotate = !!this.auto; c.autoRotateSpeed = this.auto; c.update();
  }
  // camera relative to the way the athlete faces
  view(name, facing = [0, 0, 1], across = [1, 0, 0], dist = 4.3) {
    const f = v3(facing).setY(0).normalize(), a = v3(across).setY(0).normalize();
    const dir = { front: f.clone().setY(0.1), side: a.clone().negate().setY(0.1), left: a.clone().setY(0.1), back: f.clone().negate().setY(0.14), top: f.clone().multiplyScalar(0.05).setY(1), three: f.clone().addScaledVector(a, -0.75).setY(0.22) }[name];
    if (!dir) return;
    const a0 = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(this.controls.target)), b = new THREE.Spherical().setFromVector3(dir.normalize().multiplyScalar(dist));
    b.phi = Math.max(0.02, b.phi);
    let dth = b.theta - a0.theta; while (dth > Math.PI) dth -= 2 * Math.PI; while (dth < -Math.PI) dth += 2 * Math.PI;
    this.fly = { u: 0, a: a0, b, dth };
  }
  setMode(m) { this.mode = m; }

  _arrow() {
    const g = new THREE.Group(), mat = new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 1, 12), mat), tip = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.075, 20), mat);
    shaft.renderOrder = tip.renderOrder = 6; g.add(shaft, tip); g.userData = { shaft, tip }; g.visible = false; this.scene.add(g); return g;
  }
  _setArrow(g, A, B) {
    const d = B.clone().sub(A), L = d.length(); g.visible = L > 0.1; if (!g.visible) return;
    const { shaft, tip } = g.userData, l = L - 0.07; g.position.copy(A); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    shaft.scale.y = Math.max(0.01, l); shaft.position.y = l / 2; tip.position.y = l + 0.035;
  }
  _arc(color) {
    const m = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthTest: false }));
    m.renderOrder = 5; m.visible = false; this.scene.add(m); return m;
  }
  // a flat wedge showing the angle at joint k
  _setArc(mesh, P, tri, r, x) {
    if (!P || !tri) { mesh.visible = false; return; }
    const o = v3(get(P, tri[1])), a = v3(get(P, tri[0])).sub(o).normalize(), b = v3(get(P, tri[2])).sub(o).normalize();
    const ang = a.angleTo(b), n = 28, pos = [], ax = a.clone().cross(b); if (ax.lengthSq() < 1e-6) ax.set(0, 0, 1); ax.normalize(); o.x += x;
    const at = (t, rr) => o.clone().addScaledVector(a.clone().applyAxisAngle(ax, ang * t), rr);
    for (let i = 0; i < n; i++) { const p = [at(i / n, r - 0.014), at(i / n, r), at((i + 1) / n, r), at((i + 1) / n, r - 0.014)]; for (const q of [0, 1, 2, 0, 2, 3]) pos.push(p[q].x, p[q].y, p[q].z); }
    mesh.geometry.dispose(); mesh.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); mesh.visible = true;
  }

  // userP / refP: 33 points on the stage in metres
  update(userP, refP, { jointErrors, arrows = true, arc = null } = {}) {
    if (!this.user) return;
    const side = this.mode === 'side' ? this.spread : 0;
    const showU = this.mode !== 'ref', showR = this.mode !== 'user' && !!refP;
    this.user.setPose(showU ? userP : null, -side); this.ref.setPose(showR ? refP : null, side);
    this.user.setErrors(refP && showU ? jointErrors : null);
    const main = this.user.P || this.ref.P;
    if (main) { const h = get(main, 23), k = get(main, 24); this.focus.set((h[0] + k[0]) / 2, this.focusY ?? 0.92, (h[2] + k[2]) / 2); if (side) this.focus.x = (h[0] + k[0]) / 2; }
    const U = this.user.P, R = this.ref.P;
    let list = [];
    if (arrows && U && R && this.mode === 'overlay') {
      list = [15, 16, 13, 14, 25, 26, 27, 28].map((k) => { const A = v3(get(U, k)), B = v3(get(R, k)); return { A, B, L: A.distanceTo(B) }; }).filter((c) => c.L > 0.1).sort((x, y) => y.L - x.L).slice(0, 3);
    }
    this.arrows.forEach((g, i) => { if (list[i]) this._setArrow(g, list[i].A, list[i].B); else g.visible = false; });
    this._setArc(this.arcs[0], U, arc, 0.15, -side); this._setArc(this.arcs[1], arc && R, arc, 0.185, side);
  }

  screenOf(k) { // joint position in CSS pixels inside the stage
    const H = this.user?.P ? this.user : this.ref; if (!H?.P) return null;
    const p = v3(get(H.P, k)); p.x += H.group.position.x; p.project(this.camera);
    return [(p.x * 0.5 + 0.5) * this.host.clientWidth, (-p.y * 0.5 + 0.5) * this.host.clientHeight, p.z];
  }
  pick(cx, cy) {
    if (!this.user?.P) return -1;
    const b = this.renderer.domElement.getBoundingClientRect(); let best = -1, bd = 1e9;
    for (const k of PICK) { const s = this.screenOf(k); const d = Math.hypot(s[0] - (cx - b.left), s[1] - (cy - b.top)) + s[2] * 30; if (Math.hypot(s[0] - (cx - b.left), s[1] - (cy - b.top)) < 34 && d < bd) { bd = d; best = k; } }
    return best;
  }

  setPath(name, pts, color) {
    const old = this.paths[name]; if (old) { this.scene.remove(old); old.geometry.dispose(); old.material.dispose(); delete this.paths[name]; }
    if (!pts || pts.length < 4) return;
    const curve = new THREE.CatmullRomCurve3(pts.map(v3));
    const m = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.min(400, pts.length * 3), 0.006, 6), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8 }));
    this.scene.add(m); this.paths[name] = m;
  }
  showPaths(v) { for (const m of Object.values(this.paths)) m.visible = v; }
  dispose() { this.renderer.dispose(); this.renderer.domElement.remove(); }
}

// ---------- still pictures of a pose (count cards) ----------
let snapper = null;
export async function snapPoses(jobs, w = 180, h = 240) {
  const char = jobs.char || getChar();
  if (!snapper) {
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true }); r.toneMapping = THREE.NeutralToneMapping;
    const scene = new THREE.Scene(); scene.add(new THREE.HemisphereLight(0xffffff, 0x7fa898, 1.5));
    const sun = new THREE.DirectionalLight(0xfff6e6, 2.4); sun.position.set(2, 4, 3); scene.add(sun);
    snapper = { r, scene, figs: {}, cam: new THREE.PerspectiveCamera(26, w / h, 0.1, 20) };
  }
  const body = (snapper.figs[`${char}-${getTint()}`] ??= await makeFigure(char, false));
  const { r, scene, cam } = snapper; for (const f of Object.values(snapper.figs)) scene.remove(f.group); scene.add(body.group); body.tick(0); r.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
  for (const { canvas, P, mirror, tight, hold } of jobs) {
    if (!P) continue; body.setHold(hold || jobs.hold || null);
    body.setPose(P); const h0 = get(body.P, 23), h1 = get(body.P, 24); let cx = (h0[0] + h1[0]) / 2, cy = 1.0, d = 5.5; const cz = (h0[2] + h1[2]) / 2;
    if (tight) { // frame the whole pose
      let a = 9, b = -9, c = 9, e = -9; for (let k = 0; k < 33; k++) { const p = get(body.P, k); a = Math.min(a, p[0]); b = Math.max(b, p[0]); c = Math.min(c, p[1]); e = Math.max(e, p[1]); }
      cx = (a + b) / 2; cy = (c + e) / 2 + 0.04; d = Math.max(e - c + 0.36, (b - a + 0.3) * (h / w), 1.7) / 2 / Math.tan((13 * Math.PI) / 180) + 0.25;
    }
    cam.position.set(cx, cy + 0.08, cz + d); cam.lookAt(cx, cy, cz); r.render(scene, cam);
    canvas.width = w; canvas.height = h; const c = canvas.getContext('2d'); if (mirror) { c.translate(w, 0); c.scale(-1, 1); } c.drawImage(r.domElement, 0, 0);
  }
}
