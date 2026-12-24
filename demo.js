// demo.js — plays a built-in example on a stage: your version (solid) and the correct one (see-through).
import { motionAt, holdOf, MOTIONS } from './motions.js';
import { makeBall } from './props.js';
import { get, V } from './human.js';
import { lerpP } from './ui.js';
import { J } from './motion3d.js';
export class Demo {
  constructor(stage, sport) {
    this.stage = stage; this.sport = sport; this.t = 0; this.morph = 0; this.speed = 0.75; this.on = true;
    this.balls = {};
  }
  tick(dt) {
    if (!this.on) return; this.t += dt * this.speed;
    const u = motionAt(this.sport, this.t, 'you'), r = motionAt(this.sport, this.t, 'ref'), P = this.morph > 0 ? lerpP(u.P, r.P, this.morph) : u.P;
    const errs = new Map(); for (const [k, by] of [[J.lEl, J.lWr], [J.rEl, J.rWr], [J.lKn, J.lKn], [J.rKn, J.rKn], [J.lHip, J.lKn], [J.rHip, J.rKn], [J.lSh, J.lEl], [J.rSh, J.rEl], [J.lWr, J.lWr], [J.rWr, J.rWr]]) { const d = V.len(V.sub(get(P, by), get(r.P, by))); errs.set(k, Math.max(0, Math.min(1, (d - 0.05) / 0.16))); }
    this.stage.update(P, r.P, { jointErrors: errs, arrows: true });
    if (this.held !== this.sport) { this.held = this.sport; this.stage.setHold(holdOf(this.sport)); }
    const kind = MOTIONS[this.sport]?.ball?.kind; for (const [k, m] of Object.entries(this.balls)) m.visible = k === kind;
    if (kind) { if (!this.balls[kind]) this.stage.extra.add((this.balls[kind] = makeBall(kind))); this.balls[kind].position.set(...V.lerp(u.ball, r.ball, this.morph)); }
  }
}
