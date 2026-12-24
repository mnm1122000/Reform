// human.js — one anatomically proportioned body, shared by every figure in Reform.
// Segment lengths are fixed fractions of standing height (Drillis & Contini / Winter
// anthropometric tables), so arms and legs keep a real human length in every frame.
// Axes: x = athlete's left when they face you, y up, z toward the viewer. Metres.
export const HEIGHT = 1.75;
export const SEG = {
  uarm: 0.186 * HEIGHT, farm: 0.146 * HEIGHT, hand: 0.108 * HEIGHT,
  thigh: 0.245 * HEIGHT, shank: 0.246 * HEIGHT, ankleH: 0.039 * HEIGHT,
  torso: 0.288 * HEIGHT, neck: 0.112 * HEIGHT, shHalf: 0.18, hipHalf: 0.09,
};
const ARM_REST = (42 * Math.PI) / 180, LEG_REST = (6 * Math.PI) / 180;

// ---------- vectors ----------
export const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  mad: (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a, fb = [0, 1, 0]) => { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-6 ? [a[0] / l, a[1] / l, a[2] / l] : fb.slice(); },
  mid: (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
};
const { add, sub, mul, mad, dot, cross, norm, mid, lerp } = V;
export const get = (P, k) => [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]];
const put = (P, k, v) => { P[k * 3] = v[0]; P[k * 3 + 1] = v[1]; P[k * 3 + 2] = v[2]; };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// remove the part of v along unit axis n
const perp = (v, n) => mad(v, n, -dot(v, n));

// ---------- rotations, stored as three column axes [X, Y, Z] ----------
export const apply = (R, v) => [
  R[0][0] * v[0] + R[1][0] * v[1] + R[2][0] * v[2],
  R[0][1] * v[0] + R[1][1] * v[1] + R[2][1] * v[2],
  R[0][2] * v[0] + R[1][2] * v[1] + R[2][2] * v[2]];
const compose = (A, B) => [apply(A, B[0]), apply(A, B[1]), apply(A, B[2])];
export function axisRot(n, ang) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const r = (v) => add(add(mul(v, c), mul(cross(n, v), s)), mul(n, dot(n, v) * (1 - c)));
  return [r([1, 0, 0]), r([0, 1, 0]), r([0, 0, 1])];
}
function fromTo(a, b) {
  const c = cross(a, b), l = V.len(c), d = dot(a, b);
  if (l < 1e-6) return d > 0 ? [[1, 0, 0], [0, 1, 0], [0, 0, 1]] : axisRot(norm(perp([0, 0, 1], a), [1, 0, 0]), Math.PI);
  return axisRot(mul(c, 1 / l), Math.atan2(l, d));
}
// frame from a main axis X and an approximate up
const frameXY = (x, up) => { const X = norm(x, [1, 0, 0]), Y = norm(perp(up, X)); return [X, Y, cross(X, Y)]; };
const twistBetween = (from, to, axis) => {
  const a = perp(from, axis), b = perp(to, axis);
  return Math.atan2(dot(cross(a, b), axis), dot(a, b));
};

// ---------- directions <-> 33 landmarks ----------
// D holds unit directions only; fk() turns them back into points with real bone lengths.
export function dirsOf(P) {
  const g = (k) => get(P, k);
  const hipM = mid(g(23), g(24)), shM = mid(g(11), g(12)), ear = mid(g(7), g(8));
  const limb = (a, b) => norm(sub(g(b), g(a)), [0, -1, 0]);
  return {
    hipX: norm(sub(g(23), g(24)), [1, 0, 0]), shX: norm(sub(g(11), g(12)), [1, 0, 0]),
    spine: norm(sub(shM, hipM)), neck: norm(sub(ear, shM)),
    headX: norm(sub(g(7), g(8)), [1, 0, 0]), headZ: norm(sub(g(0), ear), [0, 0, 1]),
    uarm: [limb(11, 13), limb(12, 14)], farm: [limb(13, 15), limb(14, 16)],
    hand: [norm(sub(mid(g(19), g(17)), g(15)), limb(13, 15)), norm(sub(mid(g(20), g(18)), g(16)), limb(14, 16))],
    handW: [norm(sub(g(19), g(17)), [0, 0, 1]), norm(sub(g(20), g(18)), [0, 0, 1])],
    thigh: [limb(23, 25), limb(24, 26)], shank: [limb(25, 27), limb(26, 28)],
    foot: [norm(sub(g(31), g(29)), [0, 0, 1]), norm(sub(g(32), g(30)), [0, 0, 1])],
  };
}

export function fk(D, hipM = [0, 0, 0]) {
  const P = new Float32Array(99);
  const shM = mad(hipM, D.spine, SEG.torso);
  const side = [1, -1];
  const ear = mad(shM, D.neck, SEG.neck);
  const hx = D.headX, hz = norm(perp(D.headZ, hx), [0, 0, 1]), hy = cross(hz, hx);
  const H = (x, y, z) => add(ear, add(add(mul(hx, x), mul(hy, y)), mul(hz, z)));
  put(P, 0, H(0, 0, 0.11));
  put(P, 1, H(0.02, 0.03, 0.09)); put(P, 2, H(0.032, 0.03, 0.085)); put(P, 3, H(0.045, 0.03, 0.075));
  put(P, 4, H(-0.02, 0.03, 0.09)); put(P, 5, H(-0.032, 0.03, 0.085)); put(P, 6, H(-0.045, 0.03, 0.075));
  put(P, 7, H(0.077, 0, 0)); put(P, 8, H(-0.077, 0, 0));
  put(P, 9, H(0.025, -0.04, 0.085)); put(P, 10, H(-0.025, -0.04, 0.085));
  for (let s = 0; s < 2; s++) {
    const sh = mad(shM, D.shX, side[s] * SEG.shHalf);
    const el = mad(sh, D.uarm[s], SEG.uarm), wr = mad(el, D.farm[s], SEG.farm);
    const hd = D.hand[s], w = norm(perp(D.handW[s], hd), [0, 0, 1]);
    put(P, 11 + s, sh); put(P, 13 + s, el); put(P, 15 + s, wr);
    put(P, 17 + s, mad(mad(wr, hd, 0.085), w, -0.035));
    put(P, 19 + s, mad(mad(wr, hd, 0.085), w, 0.035));
    put(P, 21 + s, mad(mad(wr, hd, 0.045), w, 0.05));
    const hip = mad(hipM, D.hipX, side[s] * SEG.hipHalf);
    const kn = mad(hip, D.thigh[s], SEG.thigh), an = mad(kn, D.shank[s], SEG.shank);
    const fz = D.foot[s];
    // foot "down": the shin direction made square to the foot
    const dn = norm(perp(D.shank[s], fz), [0, -1, 0]);
    put(P, 23 + s, hip); put(P, 25 + s, kn); put(P, 27 + s, an);
    put(P, 29 + s, mad(mad(an, dn, 0.055), fz, -0.055));
    put(P, 31 + s, mad(mad(an, dn, 0.055), fz, 0.17));
  }
  return P;
}
// Any blended / interpolated pose goes through here so limbs never stretch.
export const rebuild = (P) => fk(dirsOf(P), mid(get(P, 23), get(P, 24)));

// Keeps hands and forearms outside the head and body: a hand can touch the face, never sink into it.
export function clearBody(D, hipM = [0, 0, 0]) {
  const shM = mad(hipM, D.spine, SEG.torso), ear = mad(shM, D.neck, SEG.neck), hz = norm(perp(D.headZ, D.headX), [0, 0, 1]);
  const skull = add(ear, add(mul(cross(hz, D.headX), 0.022), mul(hz, 0.01))), cX = D.shX, cZ = norm(cross(cX, D.spine), [0, 0, 1]);
  const out = (p, pad) => { // how far this point has to move to be outside
    let mv = [0, 0, 0]; const d = sub(p, skull), l = V.len(d), r = 0.112 + pad;
    if (l < r) mv = mul(norm(d, hz), r - l);
    const q = sub(add(p, mv), hipM), y = dot(q, D.spine), x = dot(q, cX), z = dot(q, cZ), w = 0.15 + pad, dp = 0.1 + pad, k = Math.hypot(x / w, z / dp);
    if (y > -0.06 && y < SEG.torso + 0.02 && k < 1) { const s = k > 0.05 ? 1 / k - 1 : 0, e = sstep(-0.06, 0.02, y) * sstep(SEG.torso + 0.02, SEG.torso - 0.06, y); mv = add(mv, k > 0.05 ? add(mul(cX, x * s * e), mul(cZ, z * s * e)) : mul(cZ, dp * e)); }
    return mv;
  };
  for (let s = 0; s < 2; s++) {
    const sh = mad(shM, cX, (s ? -1 : 1) * SEG.shHalf);
    for (let it = 0; it < 4; it++) {
      const el = mad(sh, D.uarm[s], SEG.uarm), wr = mad(el, D.farm[s], SEG.farm);
      const a = out(wr, 0.03), b = out(mad(wr, D.hand[s], 0.09), 0.028), c = out(lerp(el, wr, 0.6), 0.034);
      const big = [a, b, c].sort((u, v) => V.len(v) - V.len(u))[0]; if (V.len(big) < 0.002) break;
      const t = ik2(sh, add(wr, mul(big, big === c ? 1.5 : 1.05)), SEG.uarm, SEG.farm, sub(el, lerp(sh, wr, 0.5)));
      D.uarm[s] = norm(sub(t.mid, sh)); D.farm[s] = norm(sub(t.end, t.mid));
    }
  }
  return D;
}

// two-bone IK: returns the middle joint and the reachable end point
export function ik2(a, target, l1, l2, pole) {
  const v = sub(target, a), d = clamp(V.len(v), Math.abs(l1 - l2) + 0.01, (l1 + l2) * 0.9995), n = norm(v, [0, -1, 0]);
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  return { mid: mad(mad(a, n, x), norm(perp(pole, n), [0, 0, 1]), h), end: mad(a, n, d) };
}

// ---------- rest pose (what the mesh is modelled in) ----------
export const REST = (() => {
  const hipY = SEG.ankleH + (SEG.thigh + SEG.shank) * Math.cos(LEG_REST);
  const arm = (s) => [s * Math.sin(ARM_REST), -Math.cos(ARM_REST), 0], leg = (s) => [s * Math.sin(LEG_REST), -Math.cos(LEG_REST), 0];
  const D = {
    hipX: [1, 0, 0], shX: [1, 0, 0], spine: [0, 1, 0], neck: [0, 1, 0], headX: [1, 0, 0], headZ: [0, 0, 1],
    uarm: [arm(1), arm(-1)], farm: [arm(1), arm(-1)], hand: [arm(1), arm(-1)], handW: [[0, 0, 1], [0, 0, 1]],
    thigh: [leg(1), leg(-1)], shank: [leg(1), leg(-1)], foot: [[0, 0, 1], [0, 0, 1]],
  };
  return { D, P: fk(D, [0, hipY, 0]), hipY };
})();

// ---------- bones that drive the skinned mesh ----------
export const BONE = { pelvis: 0, belly: 1, chest: 2, neck: 3, head: 4, arm: [5, 10], leg: [15, 19] };
export const FINGER = { base: 23, per: 14 }; // per hand: 4 fingers x 3 bones, then 2 thumb bones
export const N_BONES = 51; // arm = upper, upper-twist, fore, fore-twist, hand; leg = upper, upper-twist, shin, foot
const I3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

// ---------- hands ----------
// Hand space: [back of hand (+) / palm (-), along the fingers, thumb side (+)], metres from the wrist.
export const HAND = { knuckle: 0.09, kx: 0.001, z: [0.0305, 0.0103, -0.0099, -0.0297], len: [0.94, 1, 0.95, 0.8], seg: [0.041, 0.031, 0.026], rad: [0.0104, 0.0098, 0.009, 0.0082], thumb: [-0.006, 0.036, 0.034], thumbSeg: [0.038, 0.032], palm: 0.0125, tilt: 0.5, along: 0.099 };
const unit = (a) => norm(a);
// how far each finger must bend to close on a handle of radius r lying diagonally across the palm:
// every bone turns until it rests on the handle, without passing through it or the palm
function closeOn(r) {
  const c = [-(HAND.palm + r), HAND.along, 0], ax = [0, Math.sin(HAND.tilt), Math.cos(HAND.tilt)], far = (p) => V.len(perp(sub(p, c), ax));
  const curl = HAND.z.map((z, i) => {
    let p = [HAND.kx, HAND.knuckle, z], th = 0;
    return HAND.seg.map((sg, j) => {
      const L = sg * HAND.len[i], r1 = HAND.rad[j + 1]; let best = th, cost = 1e9;
      for (let a = th + (j ? 0.25 : 0.15); a <= th + 1.75; a += 0.02) {
        let near = 1, hit = 0; for (const u of [0.25, 0.5, 0.75, 1]) { const q = [p[0] - Math.sin(a) * L * u, p[1] + Math.cos(a) * L * u, z], gap = far(q) - r - r1; near = Math.min(near, Math.abs(gap)); if (gap < -0.002) hit += (-0.002 - gap) * 60; if (q[1] < HAND.knuckle && q[0] > -HAND.palm - r1) hit += 1; }
        const e = far([p[0] - Math.sin(a) * L, p[1] + Math.cos(a) * L, z]), v = hit + near * 8 + Math.max(0, e - r - r1) * 20 + (a - th) * 0.01; if (v < cost) { cost = v; best = a; }
      }
      const bend = best - th; th = best; p = [p[0] - Math.sin(th) * L, p[1] + Math.cos(th) * L, z]; return bend;
    });
  });
  // the thumb comes round the other side and rests on the handle
  const [l1, l2] = HAND.thumbSeg, t = ik2(HAND.thumb, [c[0] - 0.68 * (r + 0.0095), c[1] - 0.0145, 0.012], l1, l2, [-0.6, 0, 1]);
  return { curl, thumb: [unit(sub(t.mid, HAND.thumb)), unit(sub(t.end, t.mid))], grip: r };
}
const flat = (a, b, c, spread = 0.07) => HAND.z.map((_, i) => [a + i * spread, b + i * spread * 0.5, c]);
export const HANDS = {
  relax: { curl: flat(0.3, 0.42, 0.26), thumb: [unit([-0.012, 0.032, 0.014]), unit([-0.012, 0.03, 0.002])] },
  ball: { curl: flat(0.2, 0.26, 0.2, 0), thumb: [unit([-0.008, 0.02, 0.032]), unit([-0.012, 0.024, 0.02])] },
  grip: closeOn(0.0118),
};
// the point and direction of a handle held in a hand, from that hand's bone frame
export function handleIn(H, s) {
  const [N, d, z] = H.axes; return { at: add(add(H.o, mul(N, -(HAND.palm + HANDS.grip.grip))), mul(d, HAND.along)), dir: norm(add(mul(z, Math.cos(HAND.tilt)), mul(d, Math.sin(HAND.tilt)))), face: mul(N, -1), s };
}
// hand direction + thumb-side direction for a handle pointing along c with the palm facing p
export function handFor(s, c, p) { const pl = norm(perp(p, c)), e = s ? cross(pl, c) : cross(c, pl), a = Math.sin(HAND.tilt), b = Math.cos(HAND.tilt); return { h: add(mul(c, a), mul(e, b)), w: sub(mul(c, b), mul(e, a)), palm: pl }; }
export const handleOffset = (h, palm) => add(mul(h, HAND.along), mul(palm, HAND.palm + HANDS.grip.grip));
function blendRot(A, B, t) { const X = norm(lerp(A[0], B[0], t)), Y = norm(perp(lerp(A[1], B[1], t), X)); return [X, Y, cross(X, Y)]; }

// For a pose, returns [{R, o, r}] : rotate about rest point r by R, then place at o.
export function boneFrames(P, hands = [HANDS.relax, HANDS.relax]) {
  const D = dirsOf(P), rp = REST.P, out = new Array(N_BONES);
  const g = (k) => get(P, k), rg = (k) => get(rp, k);
  const hipM = mid(g(23), g(24)), shM = mid(g(11), g(12));
  const tuck = norm(mul(add(D.thigh[0], D.thigh[1]), -1));
  const pelvis = frameXY(D.hipX, norm(add(mul(D.spine, 0.8), mul(tuck, 0.2))));
  const chest = frameXY(D.shX, D.spine);
  const headZ = norm(perp(D.headZ, D.headX), [0, 0, 1]);
  const head = [D.headX, cross(headZ, D.headX), headZ];
  const set = (i, R, o, r) => { out[i] = { R, o, r }; };
  set(0, pelvis, hipM, [0, REST.hipY, 0]);
  set(1, blendRot(pelvis, chest, 0.5), lerp(hipM, shM, 0.42), [0, REST.hipY + SEG.torso * 0.42, 0]);
  set(2, chest, shM, [0, REST.hipY + SEG.torso, 0]);
  const ear = mid(g(7), g(8)), rEar = [0, REST.hipY + SEG.torso + SEG.neck, 0];
  const neckR = blendRot(chest, head, 0.5);
  set(3, neckR, lerp(shM, ear, 0.45), lerp([0, REST.hipY + SEG.torso, 0], rEar, 0.45));
  set(4, head, ear, rEar);
  for (let s = 0; s < 2; s++) {
    // arm: swing from the chest, then roll so the elbow hinge points the way it really bends
    let b = BONE.arm[s];
    const r0 = REST.D.uarm[s], u = D.uarm[s], f = D.farm[s];
    const local = [dot(chest[0], u), dot(chest[1], u), dot(chest[2], u)];
    const swing = compose(chest, fromTo(r0, local));
    const bend = V.len(cross(u, f));
    let tw = bend > 0.02 ? twistBetween(swing[2], f, u) * sstep(0.12, 0.45, bend) : 0;
    tw = clamp(tw, -2.1, 2.1);
    const uB = compose(axisRot(u, tw), swing);
    const fA = compose(fromTo(u, f), uB);
    const raw = twistBetween(fA[2], D.handW[s], f), roll = clamp(raw, -2, 2);
    const fB = compose(axisRot(f, roll), fA);
    // the hand itself: exact fingers and thumb directions (a wrist cannot spin past its limit)
    const hd = D.hand[s], wd = norm(perp(raw === roll ? D.handW[s] : apply(axisRot(f, roll - raw), D.handW[s]), hd), fB[2]), hn = s ? cross(hd, wd) : cross(wd, hd);
    const rd = REST.D.hand[s], rn = s ? cross(rd, [0, 0, 1]) : cross([0, 0, 1], rd), turn = (n, d) => [0, 1, 2].map((q) => add(add(mul(n, rn[q]), mul(d, rd[q])), mul(wd, q === 2 ? 1 : 0)));
    const h = turn(hn, hd);
    set(b, compose(axisRot(u, tw * 0.25), swing), g(11 + s), rg(11 + s)); set(b + 1, uB, g(13 + s), rg(13 + s));
    set(b + 2, compose(axisRot(f, roll * 0.25), fA), g(13 + s), rg(13 + s)); set(b + 3, fB, g(15 + s), rg(15 + s));
    set(b + 4, h, g(15 + s), rg(15 + s)); out[b + 4].axes = [hn, hd, wd];
    const inHand = (o, n, d, w, q) => add(add(add(o, mul(n, q[0])), mul(d, q[1])), mul(w, q[2])), Z = [0, 0, 1], F = FINGER.base + s * FINGER.per, hp = hands[s];
    for (let i = 0; i < 4; i++) {
      let p = [HAND.kx, HAND.knuckle, HAND.z[i]], q = p, th = 0;
      for (let j = 0; j < 3; j++) { th += hp.curl[i][j]; const c = Math.cos(th), sn = Math.sin(th), L = HAND.seg[j] * HAND.len[i]; set(F + i * 3 + j, turn(add(mul(hn, c), mul(hd, sn)), sub(mul(hd, c), mul(hn, sn))), inHand(g(15 + s), hn, hd, wd, p), inHand(rg(15 + s), rn, rd, Z, q)); p = [p[0] - sn * L, p[1] + c * L, p[2]]; q = [q[0], q[1] + L, q[2]]; }
    }
    let p = HAND.thumb, q = p;
    for (let j = 0; j < 2; j++) { // thumb bones point along their own direction
      const t = hp.thumb[j], T = add(add(mul(hn, t[0]), mul(hd, t[1])), mul(wd, t[2])); set(F + 12 + j, compose(fromTo(hd, T), h), inHand(g(15 + s), hn, hd, wd, p), inHand(rg(15 + s), rn, rd, Z, q));
      p = add(p, mul(t, HAND.thumbSeg[j])); q = [q[0], q[1] + HAND.thumbSeg[j], q[2]];
    }
    // leg: the kneecap faces where the knee bends and the foot points
    b = BONE.leg[s];
    const l0 = REST.D.thigh[s], t = D.thigh[s], k = D.shank[s];
    const lt = [dot(pelvis[0], t), dot(pelvis[1], t), dot(pelvis[2], t)];
    const sw = compose(pelvis, fromTo(l0, lt));
    const front = add(mul(perp(k, t), -1), mul(perp(D.foot[s], t), 0.5));
    const lw = clamp(twistBetween(sw[2], front, t), -1.2, 1.2) * sstep(0.08, 0.3, V.len(front));
    const tB = compose(axisRot(t, lw), sw);
    const sh = compose(fromTo(t, k), tB);
    const fz = D.foot[s], fx = norm(perp(sh[0], fz), [1, 0, 0]);
    set(b, compose(axisRot(t, lw * 0.25), sw), g(23 + s), rg(23 + s)); set(b + 1, tB, g(25 + s), rg(25 + s));
    set(b + 2, sh, g(25 + s), rg(25 + s)); set(b + 3, [fx, cross(fz, fx), fz], g(27 + s), rg(27 + s));
  }
  return out;
}
export const _I3 = I3;
