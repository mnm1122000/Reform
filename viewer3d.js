// viewer3d.js — the 3D stage: two mannequins (you + reference), orbit camera,
// red/yellow/green joints, "move here" arrows and swing paths. Uses three.js (MIT, free).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const BONES = [
  [11, 13, 0.045], [13, 15, 0.04], [12, 14, 0.045], [14, 16, 0.04], // arms
  [15, 19, 0.03], [16, 20, 0.03], // hands
  [23, 25, 0.065], [25, 27, 0.055], [24, 26, 0.065], [26, 28, 0.055], // legs
  [27, 29, 0.035], [29, 31, 0.035], [27, 31, 0.035], [28, 30, 0.035], [30, 32, 0.035], [28, 32, 0.035], // feet
  [11, 12, 0.06], [23, 24, 0.07], [11, 23, 0.06], [12, 24, 0.06], // torso frame
];
const JOINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
const g = (P, k) => new THREE.Vector3(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]);
const UP = new THREE.Vector3(0, 1, 0);

class Mannequin {
  constructor(scene, { color, opacity = 1, jointColor }) {
    this.group = new THREE.Group();
    scene.add(this.group);
    const solid = opacity >= 1;
    this.mat = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05, transparent: !solid, opacity, depthWrite: solid });
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 14);
    const sph = new THREE.SphereGeometry(1, 18, 12);
    this.bones = BONES.map(([a, b, r]) => {
      const m = new THREE.Mesh(cyl, this.mat);
      m.castShadow = solid;
      m.userData = { a, b, r };
      this.group.add(m);
      return m;
    });
    // chest + belly volumes
    this.chest = new THREE.Mesh(sph, this.mat); this.chest.castShadow = solid; this.group.add(this.chest);
    this.belly = new THREE.Mesh(sph, this.mat); this.belly.castShadow = solid; this.group.add(this.belly);
    this.neck = new THREE.Mesh(cyl, this.mat); this.group.add(this.neck);
    this.head = new THREE.Mesh(sph, this.mat); this.head.castShadow = solid; this.group.add(this.head);
    this.joints = new Map();
    for (const k of JOINTS) {
      const jm = new THREE.MeshStandardMaterial({ color: jointColor ?? color, roughness: 0.4, transparent: !solid, opacity, depthWrite: solid, emissive: 0x000000 });
      const m = new THREE.Mesh(sph, jm);
      m.castShadow = solid;
      this.group.add(m);
      this.joints.set(k, m);
    }
    this.baseJointColor = new THREE.Color(jointColor ?? color);
  }
  set visible(v) { this.group.visible = v; }
  get visible() { return this.group.visible; }

  setPose(P, offsetX = 0) {
    if (!P) { this.group.visible = false; return; }
    this.group.position.x = offsetX;
    for (const m of this.bones) {
      const { a, b, r } = m.userData;
      const A = g(P, a), B = g(P, b);
      const d = B.clone().sub(A), L = d.length();
      m.position.copy(A).addScaledVector(d, 0.5);
      m.scale.set(r, Math.max(L, 0.001), r);
      m.quaternion.setFromUnitVectors(UP, d.normalize());
    }
    const lSh = g(P, 11), rSh = g(P, 12), lHip = g(P, 23), rHip = g(P, 24);
    const shM = lSh.clone().add(rSh).multiplyScalar(0.5), hipM = lHip.clone().add(rHip).multiplyScalar(0.5);
    const spine = shM.clone().sub(hipM), sl = spine.length();
    const across = lSh.clone().sub(rSh);
    const q = new THREE.Quaternion().setFromUnitVectors(UP, spine.clone().normalize());
    const shW = Math.max(across.length(), 0.2);
    this.chest.position.copy(hipM).addScaledVector(spine, 0.68);
    this.chest.quaternion.copy(q);
    this.chest.scale.set(shW * 0.5, sl * 0.36, shW * 0.3);
    this.belly.position.copy(hipM).addScaledVector(spine, 0.25);
    this.belly.quaternion.copy(q);
    this.belly.scale.set(shW * 0.4, sl * 0.32, shW * 0.27);
    // head: between the ears, a bit up
    const ear = g(P, 7).add(g(P, 8)).multiplyScalar(0.5);
    const nose = g(P, 0);
    const headC = ear.clone().lerp(nose, 0.3).addScaledVector(spine.clone().normalize(), 0.03);
    this.head.position.copy(headC);
    this.head.scale.setScalar(0.105);
    const nd = headC.clone().sub(shM);
    this.neck.position.copy(shM).addScaledVector(nd, 0.4);
    this.neck.scale.set(0.04, nd.length() * 0.8, 0.04);
    this.neck.quaternion.setFromUnitVectors(UP, nd.normalize());
    for (const [k, m] of this.joints) {
      m.position.copy(g(P, k));
      const r = k >= 23 ? 0.06 : k >= 15 ? 0.04 : 0.05;
      m.scale.setScalar(r * (m.userData.pulse || 1));
    }
    this.group.visible = true;
  }
  // errs: Map(jointId -> 0..1) ; 0 = good (green), 1 = bad (red)
  setJointErrors(errs) {
    for (const [k, m] of this.joints) {
      const e = errs?.get(k);
      if (e == null) { m.material.color.copy(this.baseJointColor); m.material.emissive.setHex(0); continue; }
      const c = new THREE.Color().setHSL((1 - Math.min(1, e)) * 0.33, 0.85, 0.5);
      m.material.color.copy(c);
      m.material.emissive.copy(c).multiplyScalar(0.35);
    }
  }
}

export class Stage {
  constructor(host) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(this.renderer.domElement);
    const scene = (this.scene = new THREE.Scene());
    scene.background = new THREE.Color(0x0e0f16);
    scene.fog = new THREE.Fog(0x0e0f16, 7, 16);
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.05, 50);
    this.camera.position.set(0, 1.3, 4);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0.9, 0);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.95;
    this.controls.minDistance = 1;
    this.controls.maxDistance = 10;

    scene.add(new THREE.HemisphereLight(0xdde6ff, 0x1a1a22, 1.1));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(2.5, 5, 3);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3 });
    scene.add(sun);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(4, 64), new THREE.MeshStandardMaterial({ color: 0x171925, roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    const grid = new THREE.GridHelper(8, 16, 0x2f3346, 0x23263a);
    grid.position.y = 0.002;
    scene.add(grid);

    this.user = new Mannequin(scene, { color: 0xff8a5c, jointColor: 0xffd0bd });
    this.ref = new Mannequin(scene, { color: 0x3ddc97, opacity: 0.38 });
    this.arrows = [];
    this.paths = {};
    this.mode = 'overlay';
    this.H = 0.9;

    this._resize = () => {
      const w = host.clientWidth, h = host.clientHeight;
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / Math.max(1, h);
      this.camera.updateProjectionMatrix();
    };
    new ResizeObserver(this._resize).observe(host);
    this._resize();
    const loop = () => {
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      requestAnimationFrame(loop);
    };
    loop();
  }

  // place a camera relative to the athlete's facing direction
  view(name, facing = [0, 0, 1], across = [1, 0, 0]) {
    const t = this.controls.target.clone();
    const d = 3.6;
    const f = new THREE.Vector3(...facing), a = new THREE.Vector3(...across);
    const pos = {
      front: t.clone().addScaledVector(f, d).add(new THREE.Vector3(0, 0.3, 0)),
      side: t.clone().addScaledVector(a, -d).add(new THREE.Vector3(0, 0.3, 0)),
      back: t.clone().addScaledVector(f, -d).add(new THREE.Vector3(0, 0.4, 0)),
      top: t.clone().add(new THREE.Vector3(0, d + 0.6, 0)).addScaledVector(f, 0.3),
    }[name];
    if (!pos) return;
    this._fly(pos);
  }
  _fly(to) {
    const from = this.camera.position.clone();
    const t0 = performance.now();
    const step = () => {
      const u = Math.min(1, (performance.now() - t0) / 450);
      const e = 1 - Math.pow(1 - u, 3);
      this.camera.position.lerpVectors(from, to, e);
      if (u < 1) requestAnimationFrame(step);
    };
    step();
  }

  setMode(mode) { this.mode = mode; }

  // userP / refP: Float32Array(99) already on the stage (metres, y up)
  update(userP, refP, { jointErrors, arrows = true } = {}) {
    const side = this.mode === 'side' ? this.H * 0.55 : 0;
    const showU = this.mode !== 'ref', showR = this.mode !== 'user' && !!refP;
    if (showU) this.user.setPose(userP, -side); else this.user.visible = false;
    if (showR) this.ref.setPose(refP, side); else this.ref.visible = false;
    this.user.setJointErrors(refP && this.mode !== 'ref' ? jointErrors : null);
    for (const a of this.arrows) this.scene.remove(a);
    this.arrows = [];
    if (arrows && userP && refP && this.mode === 'overlay') {
      // "move here": arrows from your hands / feet / knees / elbows to where the reference has them
      const cands = [];
      for (const k of [15, 16, 13, 14, 25, 26, 27, 28]) {
        const A = g(userP, k), B = g(refP, k);
        const d = B.clone().sub(A), L = d.length();
        if (L > 0.1) cands.push({ A, d, L, k });
      }
      cands.sort((x, y) => y.L - x.L);
      for (const c of cands.slice(0, 3)) {
        const arr = new THREE.ArrowHelper(c.d.clone().normalize(), c.A, c.L, 0xffd23f, Math.min(0.12, c.L * 0.4), Math.min(0.08, c.L * 0.3));
        arr.line.material.linewidth = 2;
        this.scene.add(arr);
        this.arrows.push(arr);
      }
    }
  }

  // swing paths: a line through the hand positions over the whole motion
  setPath(name, points, color) {
    if (this.paths[name]) { this.scene.remove(this.paths[name]); this.paths[name] = null; }
    if (!points || points.length < 2) return;
    const geo = new THREE.BufferGeometry().setFromPoints(points.map((p) => new THREE.Vector3(...p)));
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 }));
    this.scene.add(line);
    this.paths[name] = line;
  }
  showPaths(v) { for (const l of Object.values(this.paths)) if (l) l.visible = v; }

  pulseJoint(k) {
    const m = this.user.joints.get(k);
    if (!m) return;
    const t0 = performance.now();
    const step = () => {
      const u = (performance.now() - t0) / 1400;
      m.userData.pulse = u < 1 ? 1 + 0.8 * Math.abs(Math.sin(u * Math.PI * 4)) : 1;
      if (u < 1) requestAnimationFrame(step);
    };
    step();
  }
  setTarget(y) { this.controls.target.set(0, y, 0); }
}
