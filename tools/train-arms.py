# Trains armnet.js's weights: python tools/train-arms.py <folder with X.bin Y.bin C.bin> [seconds]
# X = tracker output around each arm, Y = true depth of upper arm and forearm, C = clip number.
import sys, time, base64, numpy as np
d = sys.argv[1]; limit = float(sys.argv[2]) if len(sys.argv) > 2 else 50
X = np.fromfile(d + '/X.bin', 'f4'); Y = np.fromfile(d + '/Y.bin', 'f4').reshape(-1, 2); C = np.fromfile(d + '/C.bin', 'f4'); X = X.reshape(len(Y), -1)
rng = np.random.default_rng(1); held = (C % 10) == 0; Xt, Yt, Xh, Yh = X[~held], Y[~held], X[held], Y[held]
mean, std = Xt.mean(0), Xt.std(0) + 1e-3; import os
H = [int(v) for v in os.environ.get('HID', '96,48').split(',')]; DROP = float(os.environ.get('DROP', .1)); WD = float(os.environ.get('WD', 1e-5)); NOISE = float(os.environ.get('NOISE', .008)); OUT = os.environ.get('OUT', 'arm-weights.js')
sizes = [X.shape[1], *H, 4]; F = 36; vis = np.tile(np.arange(F) >= 34, X.shape[1] // F)
P = []
for a, b in zip(sizes, sizes[1:]): P += [rng.normal(0, np.sqrt(2 / a), (a, b)).astype('f4'), np.zeros(b, 'f4')]
P[-2] *= 0.1
m = [np.zeros_like(p) for p in P]; v = [np.zeros_like(p) for p in P]; avg = [p.copy() for p in P]
def fwd(P, x, drop=0):
    acts = [x]
    for i in range(0, len(P), 2):
        z = acts[-1] @ P[i] + P[i + 1]
        if i < len(P) - 2:
            z = np.where(z > 0, z, 0.1 * z)
            if drop: z = z * (rng.random(z.shape, 'f4') > drop) / (1 - drop)
        acts.append(z)
    return acts
prep = lambda x: np.clip((x - mean) / std, -6, 6)
def test(P):
    o = np.concatenate([fwd(P, prep(Xh[i:i + 8192]))[-1] for i in range(0, len(Xh), 8192)]); return np.sqrt(((np.clip(o[:, :2], -1, 1) - Yh) ** 2).mean(0))
t0 = time.time(); step = 0; print(len(Xt), 'train', len(Xh), 'held out; guess-the-average error', Yh.std(0))
while time.time() - t0 < limit:
    i = rng.integers(0, len(Xt), 512); x = Xt[i].copy(); x[:, ~vis] *= rng.normal(1, 0.05, (512, 1)); x[:, ~vis] += rng.normal(0, NOISE, (512, int((~vis).sum())))
    A = fwd(P, prep(x).astype('f4'), DROP); o = A[-1]; ls = np.clip(o[:, 2:], -3, 0.5); e = o[:, :2] - Yt[i]; iv = np.exp(-2 * ls)
    # error, plus learning how unsure it is
    g = np.concatenate([e * (0.5 * iv + 4), (1 - np.clip(e * e * iv, 0, 20)) * 0.5], 1) / 512; G = []
    for l in range(len(P) - 2, -1, -2):
        G = [A[l // 2].T @ g, g.sum(0)] + G
        if l: g = (g @ P[l].T) * np.where(A[l // 2] > 0, 1, np.where(A[l // 2] < 0, 0.1, 0))
    step += 1; lr = 2e-3 * (1 - (time.time() - t0) / limit) + 2e-5
    for k in range(len(P)):
        if P[k].ndim == 2: G[k] = G[k] + WD * P[k]
        m[k] = .9 * m[k] + .1 * G[k]; v[k] = .999 * v[k] + .001 * G[k] ** 2; P[k] -= (lr * (m[k] / (1 - .9 ** step)) / (np.sqrt(v[k] / (1 - .999 ** step)) + 1e-8)).astype('f4'); avg[k] = .998 * avg[k] + .002 * P[k]
    if step % 1500 == 0: print(step, round(time.time() - t0), 's held-out error', test(avg).round(3), flush=True)
print('steps', step, 'held-out error', test(avg).round(3))
out = np.concatenate([np.array([len(sizes), *sizes], 'f4'), mean, std] + [p.astype('f4').ravel() for p in avg]).astype('f4')
open(OUT, 'w').write("// made by tools/train-arms.py\nimport { setNet } from './armnet.js';\nsetNet('" + base64.b64encode(out.tobytes()).decode() + "');\n"); print('KB', len(out) * 4 // 1024)
