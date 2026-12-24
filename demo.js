// demo.js — plays a built-in example on a stage: your version (solid) and the correct one (see-through).
import * as THREE from 'three';
import { motionAt } from './motions.js';
import { get, V } from './human.js';
import { lerpP } from './ui.js';
import { J } from './motion3d.js';
export class Demo {
  constructor(stage, sport) {
    this.stage = stage; this.sport = sport; this.t = 0; this.morph = 0; this.speed = 0.75; this.on = true;
    const mat = new THREE.MeshStandardMaterial({ color: 0xdfe6e2, roughness: 0.35, metalness: 0.4 }), dark = new THREE.MeshStandardMaterial({ color: 0x1d352d, roughness: 0.6 });
    const rod = (r, l, m) => { const x = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 10), m); x.position.y = l / 2; x.castShadow = true; return x; };
    this.club = new THREE.Group(); this.club.add(rod(0.006, 0.92, mat), rod(0.013, 0.26, dark)); const hd = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 10), dark); hd.scale.set(1.2, 0.55, 0.8); hd.position.set(0.03, 0.93, 0); hd.castShadow = true; this.club.add(hd);
    this.racket = new THREE.Group(); this.racket.add(rod(0.008, 0.42, mat), rod(0.014, 0.16, dark)); const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.007, 8, 40), mat); hoop.scale.y = 1.15; hoop.position.y = 0.55; hoop.castShadow = true; this.racket.add(hoop);
    stage.extra.add(this.club, this.racket);
  }
  tick(dt) {
    if (!this.on) return; this.t += dt * this.speed;
    const u = motionAt(this.sport, this.t, 'you'), r = motionAt(this.sport, this.t, 'ref'), P = this.morph > 0 ? lerpP(u.P, r.P, this.morph) : u.P;
    const errs = new Map(); for (const [k, by] of [[J.lEl, J.lWr], [J.rEl, J.rWr], [J.lKn, J.lKn], [J.rKn, J.rKn], [J.lHip, J.lKn], [J.rHip, J.rKn], [J.lSh, J.lEl], [J.rSh, J.rEl], [J.lWr, J.lWr], [J.rWr, J.rWr]]) { const d = V.len(V.sub(get(P, by), get(r.P, by))); errs.set(k, Math.max(0, Math.min(1, (d - 0.05) / 0.16))); }
    this.stage.update(P, r.P, { jointErrors: errs, arrows: true });
    const Q = this.stage.user?.P; this.club.visible = this.racket.visible = false; if (!Q) return;
    const place = (g, from, d) => { g.visible = true; g.position.set(...from); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...V.norm(d))); };
    if (u.club) place(this.club, V.mid(get(Q, 19), get(Q, 20)), u.club.dir);
    else if (u.prop === 'racket') { const w = get(Q, 16), e = get(Q, 14), f = V.norm(V.sub(w, e)); place(this.racket, V.mad(w, f, 0.07), V.add(f, V.mul(V.norm(V.sub(get(Q, 20), get(Q, 18))), 0.5))); }
  }
}
