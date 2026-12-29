// 手臂求解：每個關鍵影格找出最接近設計方向、又在人體活動範圍內的關節角度。
// 目標：平常以自然為主；擊球瞬間拍面法線必須準確，拍桿方向則讓給手腕決定（前臂與球拍約 147 度）。
import { evaluate, armFK, setJoints, LIM } from '../js/rig.js';
const calls = new Map(), D = Math.PI / 180, CH = [13, 14, 15, 16, 36], cache = new Map();
const over = (x, a, b) => x < a ? x - a : x > b ? x - b : 0;

export function solver(tr, m, o, id) {
  const { T, rows } = tr, n = rows.length, [g0, gr] = LIM.grip[m.bh ? 'bh' : 'fh'], S = rows.map((r, i) => { evaluate(tr, T[i], o); return o.p.R_UpperArm.clone(); });
  const prefer = m.wrist || {}, Q = cache.get(id) || rows.map(() => null);
  const res = (i, x, out) => { // 殘差：方向誤差 + 舒適度 + 活動範圍 + 與前後影格的變化
    const r = rows[i], v = r.v; for (let j = 0; j < 5; j++) v[CH[j]] = x[j] * D; armFK(o, S[i], v);
    const G = r.goal, h = G.hit, kn = h ? 14 : (r.goal.wn ?? .5), kk = h ? (prefer.k ?? .5) : .9; let c = 0;
    out[c++] = kk * (o.rk.x - G.rk[0]); out[c++] = kk * (o.rk.y - G.rk[1]); out[c++] = kk * (o.rk.z - G.rk[2]);
    out[c++] = kn * (o.rn.x - G.rn[0]); out[c++] = kn * (o.rn.y - G.rn[1]); out[c++] = kn * (o.rn.z - G.rn[2]);
    const [tw, e, d, g, dl] = x, e0 = h ? (prefer.e ?? 8) : 16, d0 = h ? (prefer.d ?? 12) : 5;
    out[c++] = .22 * tw / 70; out[c++] = (h ? .7 : .35) * (e - e0) / 35; out[c++] = (h ? .7 : .35) * (d - d0) / 16; out[c++] = .6 * (g - g0) / 12; out[c++] = (prefer.elbow ?? .4) * dl / 35;
    out[c++] = over(tw, ...LIM.tw) / 4; out[c++] = over(e, ...LIM.e) / 3; out[c++] = over(d, ...LIM.d) / 3; out[c++] = over(g, g0 - gr, g0 + gr) / 3; out[c++] = over(dl, -70, 70) / 5;
    for (const k of [i - 1, i + 1]) { const q = Q[k]; if (!q || k < 0) { for (let j = 0; j < 5; j++) out[c++] = 0; continue; } const dt = Math.max(.05, Math.abs(T[k] - T[i])); for (let j = 0; j < 5; j++) out[c++] = .5 * (x[j] - q[j]) / ([1500, 1300, 900, 240, 700][j] * dt); }
    return c;
  };
  const N = 26, r0 = new Float64Array(N), r1 = new Float64Array(N), cost = r => { let s = 0; for (let i = 0; i < N; i++) s += r[i] * r[i]; return s; };
  const lm = (i, x0, it) => { // Levenberg–Marquardt，數值微分
    let x = x0.slice(), l = .01; res(i, x, r0); let c0 = cost(r0);
    for (let k = 0; k < it; k++) {
      const J = []; for (let j = 0; j < 5; j++) { const y = x.slice(); y[j] += .05; res(i, y, r1); J.push(Array.from(r1, (v, a) => (v - r0[a]) / .05)); }
      let ok = false;
      for (let tr2 = 0; tr2 < 6 && !ok; tr2++) {
        const A = J.map((a, p) => J.map((b, q) => a.reduce((s, v, z) => s + v * b[z], 0) * (p === q ? 1 + l : 1))), b = J.map(a => -a.reduce((s, v, z) => s + v * r0[z], 0));
        for (let p = 0; p < 5; p++) { A[p][p] += 1e-12; for (let q = p + 1; q < 5; q++) { const f = A[q][p] / A[p][p]; for (let z = p; z < 5; z++) A[q][z] -= f * A[p][z]; b[q] -= f * b[p]; } }
        const dx = [0, 0, 0, 0, 0]; for (let p = 4; p >= 0; p--) { let s = b[p]; for (let z = p + 1; z < 5; z++) s -= A[p][z] * dx[z]; dx[p] = s / A[p][p]; }
        const mx = Math.max(...dx.map(Math.abs)), sc = Math.min(1, 25 / (mx || 1)), y = x.map((v, j) => v + dx[j] * sc); res(i, y, r1); const c1 = cost(r1);
        if (c1 < c0) { const gain = c0 - c1; x = y; c0 = c1; r0.set(r1); l = Math.max(1e-6, l * .3); ok = true; if (gain < 1e-7) return [x, c0]; } else l *= 6;
      }
      if (!ok) break;
    }
    return [x, c0];
  };
  const hi = Math.max(0, T.findIndex(t => Math.abs(t) < 1e-9)), order = [hi]; for (let d = 1; d < n; d++) { if (hi - d >= 0) order.push(hi - d); if (hi + d < n) order.push(hi + d); }
  const nth = (calls.get(id) || 0) + 1; calls.set(id, nth);
  if (nth <= 3) { Q.fill(null); for (const i of order) { // 從擊球瞬間往兩邊展開，多個起點取最好的
    let best = null; for (const tw of [-60, -20, 20, 60]) for (const e of [-15, 30]) for (const dl of [-40, 0, 40]) { const r = lm(i, [tw, e, 8, g0, dl], 14); if (!best || r[1] < best[1]) best = r; } Q[i] = best[0];
  } }
  for (let k = 0; k < 6; k++) for (const i of order) Q[i] = lm(i, Q[i], 8)[0];
  cache.set(id, Q); setJoints(tr, Q); tr.q = Q; return Q;
}
