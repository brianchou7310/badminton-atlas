// 擊球物理：拍面與球頭的碰撞、拍桿彎曲、拍線凹陷、擊球後的翻轉。
// 校準來源
//  · 拍頭 63.3 m/s → 球 98.7 m/s：19 位頂尖男選手跳殺的平均值
//  · 接觸約 1 ms；球速 18.6 m/s 時翻轉約 16 ms、擺盪週期約 92 ms、約 130 ms 後穩定（Cohen et al. 2015）
//  · 全力殺球時拍頭擊球前最大彎曲量約 38–56 mm
export const M_BALL = .0052, M_HEAD = .040, CONTACT = .001, MU = .4;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const len = a => Math.hypot(...a);
const nrm = a => mul(a, 1 / (len(a) || 1));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const vec = { dot, add, mul, len, nrm, cross };

// 視在回彈係數：相對速度越快，回彈越差
export const bounce = rel => Math.max(.42, .645 - .002 * rel);

// 正向：拍頭速度 vr、拍面法線 n（朝出球側）、來球 vin → 出球速度
export function impact(vr, n, vin, mu = 0, soft = 1) {
  const close = dot(add(vr, vin, -1), n), e = bounce(close) * soft - (1 - soft) * .5; // 放鬆時還會多卸掉一些力
  let out = add(vin, n, (1 + e) * close);
  if (mu) { // 切球：拍面橫向滑過球頭，摩擦力帶走一部分方向
    const rel = add(vr, vin, -1), tan = add(rel, n, -dot(rel, n)), l = len(tan);
    if (l > 1e-6) out = add(out, tan, Math.min(mu * (1 + e) * close, l * .8) / l);
  }
  return out;
}

// 反向：想要的出球速度 → 拍面該朝哪、拍頭要多快。slice 為橫向切球的比例（tan 值，正 = 往左切）
// soft：放網、擋網時手指放鬆，回彈係數會變小，拍子幾乎不用揮
export function plan(vout, vin, rk, slice = 0) {
  const want = len(vout), du = nrm(vout); let n = nrm(add(vout, vin, -1)), s = n, vh = 0, soft = 1; const mu = slice ? MU : 0;
  for (let it = 0; it < 24; it++) {
    s = slice ? nrm(add(n, nrm(cross(rk, n)), slice)) : n; const k = dot(s, n);
    let lo = 0, hi = 95; const f = m => dot(impact(mul(s, m / k), n, vin, mu, soft), du);
    if (f(.7) > want) { let a = .02, b = 1; for (let i = 0; i < 30; i++) { soft = (a + b) / 2; if (f(.7) < want) a = soft; else b = soft; } lo = hi = .7; }
    else { soft = 1; for (let i = 0; i < 44; i++) { const m = (lo + hi) / 2; if (f(m) < want) lo = m; else hi = m; } }
    vh = hi / k; const o = impact(mul(s, vh), n, vin, mu, soft), er = add(du, nrm(o), -1);
    if (len(er) < 1e-4) break; n = nrm(add(n, er, .7)); // 出球方向還差多少，拍面就往回修多少
  }
  return { n, s, vh, mu, soft, out: impact(mul(s, vh), n, vin, mu, soft) };
}

// 揮拍節奏：把動作路徑重新配時間，讓拍頭在擊球瞬間剛好是 vh，且加速度在擊球前就用完（拍桿才會回彈）
export function warp(hub, u0, u1, vh, base) {
  const N = 160, seg = (a, b) => { const S = [0]; let p = hub(a); for (let i = 1; i <= N; i++) { const q = hub(a + (b - a) * i / N); S.push(S[i - 1] + Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])); p = q; } return S; };
  const A = seg(u0, 0), Bk = seg(0, u1), S1 = A[N], S2 = Bk[N];
  const inv = (S, s) => { let lo = 0, hi = N; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] < s) lo = m; else hi = m; } return (lo + (s - S[lo]) / ((S[hi] - S[lo]) || 1e-9)) / N; };
  const gd = x => 2 * Math.atan(Math.tanh(x / 2)), K = 1.06, X = Math.asinh(Math.tan(Math.PI / 2 / K));
  const make = (S, L, T, vEnd) => { // 回傳 {T, f(從擊球算起的時間) → 離擊球點的弧長}
    if (L < .03) return null;
    if (vh * T / L > 1.75) { const tau = K * L / (vh * Math.PI / 2); return { T: X * tau, f: t => Math.min(L, vh * tau * gd(t / tau)) }; }
    const m0 = vh * T, m1 = Math.min(vEnd * T, 2.4 * L); return { T, f: t => { const x = Math.min(1, t / T), x2 = x * x, x3 = x2 * x; return Math.max(0, Math.min(L, (x3 - 2 * x2 + x) * m0 + (3 * x2 - 2 * x3) * L + (x3 - x2) * m1)); } };
  };
  const nv = (S, L, d) => (S[4] - S[0]) / (4 * d / N), P = make(A, S1, base?.[0] ?? -u0, nv(A, S1, -u0)), Q = make(Bk, S2, base?.[1] ?? u1, (Bk[N] - Bk[N - 4]) / (4 * u1 / N));
  const T1 = P ? P.T : -u0, T2 = Q ? Q.T : u1;
  const f = t => t <= -T1 ? t + T1 + u0 : t < 0 ? (P ? u0 - u0 * inv(A, S1 - P.f(-t)) : t) : t < T2 ? (Q ? u1 * inv(Bk, Q.f(t)) : t) : t - T2 + u1;
  f.T1 = T1; f.T2 = T2; f.back = u => { // 關鍵影格時間 → 實際時間
    if (u <= u0) return u - u0 - T1; if (u >= u1) return u - u1 + T2;
    let lo = -T1, hi = T2; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (f(m) < u) lo = m; else hi = m; } return (lo + hi) / 2;
  };
  return f;
}

// 拍桿彎曲：把拍頭當成掛在彈性拍桿上的質量，慣性讓它先落後、再彈回來
export function flex(hubs, axes, t0, dtS, n, vin, vout) { // hubs、axes：每 dtS 秒一筆的拍面中心與拍桿方向
  for (let r = 0; r < 3; r++) hubs = hubs.map((h, i) => { const a = hubs[Math.max(0, i - 1)], b = hubs[Math.min(hubs.length - 1, i + 1)]; return [0, 1, 2].map(j => (a[j] + 2 * h[j] + b[j]) / 4); });
  const N = hubs.length, sub = 8, dt = dtS / sub, w = 2 * Math.PI * 28, z = .11, out = []; let d = [0, 0, 0], v = [0, 0, 0], hit = false;
  const acc = i => { i = Math.max(1, Math.min(N - 2, i)); return [0, 1, 2].map(j => (hubs[i + 1][j] - 2 * hubs[i][j] + hubs[i - 1][j]) / (dtS * dtS)); };
  let a = acc(0);
  for (let i = 0; i < N; i++) {
    out.push(d.slice()); const b = acc(i + 1);
    for (let k = 0; k < sub; k++) {
      const u = k / sub, t = t0 + (i + u) * dtS;
      if (!hit && t >= 0 && n) { hit = true; v = add(v, n, -M_BALL / M_HEAD * dot(add(vout, vin, -1), n) * .55); }
      for (let j = 0; j < 3; j++) { v[j] += (-w * w * d[j] - 2 * z * w * v[j] - (a[j] + (b[j] - a[j]) * u) * .52) * dt; d[j] += v[j] * dt; }
    }
    a = b; d = add(d, axes[i], -dot(d, axes[i])); const l = len(d); if (l > .056) d = mul(d, .056 / l);
  }
  return out;
}

// 羽球姿態：空氣力矩把球頭拉回飛行方向，像會阻尼的擺
export function tumble(path, c0, om0, dtPath, T = .9, kq = .3) {
  const out = [], sub = 1 / 6000, rate = 600; let c = nrm(c0), om = om0.slice(), t = 0;
  const n = Math.min(T, (path.length - 1) * dtPath);
  for (let i = 0; i <= n * rate; i++) {
    out.push(c.slice());
    for (let k = 0; k < 10; k++) {
      const j = Math.min(path.length - 2, Math.floor(t / dtPath)), a = path[j], b = path[j + 1], u = nrm([b.x - a.x, b.y - a.y, b.z - a.z]), U = a.v, w0 = 3.63 * U;
      const tq = cross(c, u), W = len(om);
      om = [0, 1, 2].map(q => om[q] + (w0 * w0 * tq[q] - .83 * U * om[q] - kq * W * om[q]) * sub);
      c = nrm(add(c, cross(om, c), sub)); t += sub;
    }
  }
  return { rate, c: out };
}
