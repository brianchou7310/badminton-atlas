// 骨架：關鍵影格 → 樣條內插 → IK → 每根骨頭相對於綁定姿勢的旋轉。只算數學，不碰畫面。
// 座標：球員面向 -Z（球網在 z=0，球員在 z>0），右手邊是 +X，往上是 +Y，單位公尺。
import * as THREE from '../vendor/three.module.min.js';
import { PLAYER } from '../model/player.js';

const D = Math.PI / 180, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion();
export const J = Object.fromEntries(PLAYER.bones.map((b, i) => [b, V(...PLAYER.joints[i])]));
const dist = (a, b) => J[a].distanceTo(J[b]);
export const B = {
  ua: dist('R_UpperArm', 'R_Forearm'), fa: dist('R_Forearm', 'R_Hand'), th: dist('R_Thigh', 'R_Calf'), sh: dist('R_Calf', 'R_Foot'),
  ank: J.R_Foot.y - .003, ball: Math.hypot(J.R_Toe0.x - J.R_Foot.x, J.R_Toe0.z - J.R_Foot.z), hip: J.Pelvis.y,
  grip: .455, ga: .083, gp: .027 // 拍柄握點到拍面中心、握點相對手腕（沿手掌、離掌心）
};
const REACH = B.ua + B.fa + B.ga * .85, LEG = (B.th + B.sh) * .994, HS = .965;

const toWorld = (v, turn) => { const c = Math.cos(turn * D), s = Math.sin(turn * D); return [v[0] * c + v[2] * s, v[1], v[0] * s - v[2] * c]; };
const unit = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
export const C = (...v) => { v.court = true; return v; }; // 以球場方向為準的向量；沒包的以胸口方向為準

const basis = (x, y, z, out) => out.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
const racketQ = (rk, n) => { const y = V(...rk).normalize(), z = V(...n); z.addScaledVector(y, -z.dot(y)); if (z.lengthSq() < 1e-6) z.set(y.y, -y.x, 0); z.normalize(); return basis(V().crossVectors(y, z), y, z, Q()); };

// 影格 → 軌道。hit：物理求出的擊球瞬間 {rk, n, s}（球拍方向、拍面法線、拍頭行進方向）
export function compile(keys, sx, sz, { bh = false, hit = null, air = null } = {}) {
  let cur = {}, pq = null; const sg = bh ? -1 : 1;
  const rows = keys.map(k => {
    cur = { ...cur, pt: undefined, ...k }; const q = cur, ct = q.ct;
    const arm = a => { const u = unit(a), e = (a[3] ?? .9) * REACH; return toWorld([u[0] * e, u[1] * e, u[2] * e], a.court ? 0 : ct); };
    const w = v => toWorld(unit(v), v.court ? 0 : ct), foot = f => [sx + f[0], sz - f[1], f[3] || 0, f[2] || 0, f[4] || 0];
    const at0 = hit && Math.abs(k.t) < 1e-9, rk = at0 ? hit.rk : w(q.rk), n = at0 ? hit.n : w(q.rn);
    const rq = racketQ(rk, [n[0] * sg, n[1] * sg, n[2] * sg]); if (pq && rq.dot(pq) < 0) rq.set(-rq.x, -rq.y, -rq.z, -rq.w); pq = rq;
    return { t: k.t, v: [sx + q.p[0], q.h * HS, sz - q.p[1], q.turn, ct, q.lean, q.side || 0, ...arm(q.ra), ...w(q.rp), rq.x, rq.y, rq.z, rq.w,
      ...arm(q.la), ...w(q.lp), ...foot(q.fl), ...foot(q.fr), q.look ?? 1, q.pt ?? q.lean * .38, q.hold ?? 0] };
  });
  const n = rows.length, m = rows[0].v.length, T = rows.map(r => r.t), tan = rows.map(() => new Float64Array(m));
  const mono = c => c === 1 || c >= 23; // 腳與骨盆高度用單調樣條，踩定時才不會滑步或陷地
  for (let c = 0; c < m; c++) for (let i = 1; i < n - 1; i++) {
    const h0 = T[i] - T[i - 1], h1 = T[i + 1] - T[i], d0 = (rows[i].v[c] - rows[i - 1].v[c]) / h0, d1 = (rows[i + 1].v[c] - rows[i].v[c]) / h1;
    tan[i][c] = mono(c) ? (d0 * d1 <= 0 ? 0 : 3 * (h0 + h1) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1)) : (d0 * h1 + d1 * h0) / (h0 + h1);
  }
  const hi = T.findIndex(t => Math.abs(t) < 1e-9);
  if (hit && hi > 0) { // 擊球瞬間拍頭必須沿著 s 前進：改寫球拍旋轉與手的切線
    const q0 = new THREE.Quaternion(...rows[hi].v.slice(13, 17)), d = tan[hi], dq = new THREE.Quaternion(d[13], d[14], d[15], d[16]);
    const om = dq.multiply(q0.clone().conjugate()), w = 2 * Math.hypot(om.x, om.y, om.z), s = V(...hit.s), ax = V(...hit.rk).cross(s).normalize();
    const r = new THREE.Quaternion(ax.x * w / 2, ax.y * w / 2, ax.z * w / 2, 0).multiply(q0); d[13] = r.x; d[14] = r.y; d[15] = r.z; d[16] = r.w;
    const hv = Math.max(.2, Math.hypot(d[7], d[8], d[9])); for (const [i, a] of [[7, 'x'], [8, 'y'], [9, 'z']]) d[i] = s[a] * hv;
  }
  return { T, rows, tan, m, bh, air, warp: null, rho: null };
}

const buf = new Float64Array(40);
function sample(tr, t) {
  const { T, rows, tan, m } = tr, n = T.length;
  if (t <= T[0]) { for (let c = 0; c < m; c++) buf[c] = rows[0].v[c]; return buf; }
  if (t >= T[n - 1]) { for (let c = 0; c < m; c++) buf[c] = rows[n - 1].v[c]; return buf; }
  let i = 0; while (t > T[i + 1]) i++;
  const h = T[i + 1] - T[i], u = (t - T[i]) / h, u2 = u * u, u3 = u2 * u, a = 2 * u3 - 3 * u2 + 1, b = u3 - 2 * u2 + u, c1 = -2 * u3 + 3 * u2, d = u3 - u2;
  for (let c = 0; c < m; c++) buf[c] = a * rows[i].v[c] + b * h * tan[i][c] + c1 * rows[i + 1].v[c] + d * h * tan[i + 1][c];
  return buf;
}

const X = V(1), Y = V(0, 1), Z = V(0, 0, 1), qa = Q(), qb = Q(), t1 = V(), t2 = V(), t3 = V(), mt = new THREE.Matrix4();
const orient = (out, turn, lean, side) => out.setFromAxisAngle(Y, -turn * D).multiply(qa.setFromAxisAngle(X, -lean * D)).multiply(qb.setFromAxisAngle(Z, side * D));

// 雙骨 IK；彎曲角有上下限，關節不會反折
function ik(A, target, l1, l2, pole, joint, end, N, minBend = 6, maxBend = 146) {
  t1.subVectors(target, A); const d = t1.length() || 1e-5, L = b => Math.sqrt(l1 * l1 + l2 * l2 + 2 * l1 * l2 * Math.cos(b * D)), dc = Math.min(L(minBend), Math.max(L(maxBend), d));
  t1.multiplyScalar(1 / d); end.copy(A).addScaledVector(t1, dc);
  const a = (l1 * l1 - l2 * l2 + dc * dc) / (2 * dc), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  t2.copy(pole).addScaledVector(t1, -pole.dot(t1)); if (t2.lengthSq() < 1e-6) t2.set(0, 1, 0).addScaledVector(t1, -t1.y); t2.normalize();
  joint.copy(A).addScaledVector(t1, a).addScaledVector(t2, h); N.crossVectors(t1, t2).normalize();
  return d - dc;
}
// 由「骨頭方向 + 彎曲軸」建立旋轉，並扣掉綁定姿勢
const fx = V(), fz = V(), fy = V();
const frame = (dir, n, out) => { fy.copy(dir).normalize(); fx.copy(n).addScaledVector(fy, -n.dot(fy)).normalize(); fz.crossVectors(fx, fy); return out.setFromRotationMatrix(mt.makeBasis(fx, fy, fz)); };

const BIND = {};
for (const s of ['R', 'L']) {
  const S = J[s + '_UpperArm'], E = J[s + '_Forearm'], W = J[s + '_Hand'], ax = V().subVectors(W, S).normalize(), bl = V().subVectors(E, S); bl.addScaledVector(ax, -bl.dot(ax)).normalize();
  const n = V().crossVectors(ax, bl).normalize();
  const a = V().subVectors(J[s + '_Finger2'], W).normalize(), t = V().subVectors(J[s + '_Finger1'], J[s + '_Finger4']); t.addScaledVector(a, -t.dot(a)).normalize();
  const p = V().crossVectors(t, a).multiplyScalar(s === 'R' ? 1 : -1);
  const f = V().subVectors(W, E).normalize(), n1 = n.clone().addScaledVector(f, -n.dot(f)).normalize().multiplyScalar(s === 'R' ? 1 : -1), p1 = p.clone().addScaledVector(f, -p.dot(f)).normalize();
  const H = J[s + '_Thigh'], K = J[s + '_Calf'], A = J[s + '_Foot'], lx = V().subVectors(A, H).normalize(), kb = V().subVectors(K, H); kb.addScaledVector(lx, -kb.dot(lx)).normalize(); const ln = V().crossVectors(lx, kb).normalize();
  BIND[s] = { n, a, t, p, tw: Math.atan2(V().crossVectors(n1, p1).dot(f), n1.dot(p1)),
    qU: frame(V().subVectors(E, S), n, Q()).invert(), qF: frame(f, n, Q()).invert(), qH: Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(t, a, V().crossVectors(t, a))).invert(),
    clav: V().subVectors(S, J[s + '_Clavicle']), clavO: V().subVectors(J[s + '_Clavicle'], J.Spine2), hip: V().subVectors(H, J.Pelvis), ln,
    qT: frame(V().subVectors(K, H), ln, Q()).invert(), qC: frame(V().subVectors(A, K), ln, Q()).invert(), yaw: Math.atan2(J[s + '_Toe0'].x - A.x, -(J[s + '_Toe0'].z - A.z)) };
}
const off = (a, b) => V().subVectors(J[b], J[a]), O = { s0: off('Pelvis', 'Spine'), s1: off('Spine', 'Spine1'), s2: off('Spine1', 'Spine2'), nk: off('Spine2', 'Neck'), hd: off('Neck', 'Head') };

export function makePose() {
  const o = { P: V(), qp: Q(), qc: Q(), q1: Q(), q2: Q(), qh: Q(), qn: Q(), rk: V(), rn: V(), rq: Q(), haR: V(), hub: V(), tip: V(), throat: V(), head: V(), chest: V(), elR: V(), elL: V(), nR: V(), nL: V(), p: {}, d: {}, ftL: {}, ftR: {}, err: { arm: 0, leg: 0, flex: 0, dev: 0, tw: 0 }, beta: .5, h: { a: V(), t: V(), p: V() } };
  for (const b of ['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', ...['L', 'R'].flatMap(s => ['Clavicle', 'UpperArm', 'Forearm', 'Hand', 'Thigh', 'Calf', 'Foot', 'Toe0'].map(x => s + '_' + x))]) { o.p[b] = V(); o.d[b] = Q(); }
  return o;
}

// 給定握點、球拍方向與手的滾轉角 rho，算出手掌座標、手腕，並評估手腕角度是否合理
const BMIN = 6 * D, BMAX = 44 * D, m1 = V(), f1 = V(), pn = V(), tmp = V();
function hand(o, S, G, rho, pl) {
  const { rk, rn, h } = o; let W = o.p.R_Hand, E = o.elR; const x = tmp.crossVectors(rn, rk); // 掌面法線 = 拍面法線繞拍桿轉 rho
  h.p.copy(rn).multiplyScalar(Math.cos(rho)).addScaledVector(x, Math.sin(rho)).normalize(); m1.crossVectors(h.p, rk).normalize();
  let be = o.beta; W.copy(G); let e = 0;
  f1.subVectors(G, S).normalize();
  for (let i = 0; i < 4; i++) {
    // 拍柄在手掌裡的斜角：讓前臂和手掌盡量成一直線
    const fr = f1.dot(rk), fm = f1.dot(m1); be = Math.max(BMIN, Math.min(BMAX, Math.atan2(fr, fm) - 6 * D)); if (fm < 0 && fr <= 0) be = BMIN;
    h.t.copy(rk).multiplyScalar(Math.cos(be)).addScaledVector(m1, -Math.sin(be)); h.a.copy(rk).multiplyScalar(Math.sin(be)).addScaledVector(m1, Math.cos(be));
    t3.copy(G).addScaledVector(h.a, -B.ga).addScaledVector(h.p, -B.gp); e = ik(S, t3, B.ua, B.fa, pl, E, W, o.nR); f1.subVectors(W, E).normalize();
  }
  o.beta = be; const er = o.err; er.arm = e;
  er.flex = Math.atan2(f1.dot(h.p), f1.dot(h.a)) / D; er.dev = Math.atan2(f1.dot(h.t), f1.dot(h.a)) / D;
  pn.copy(o.nR).addScaledVector(f1, -o.nR.dot(f1)).normalize(); t3.copy(h.p).addScaledVector(f1, -h.p.dot(f1)).normalize(); er.tw = Math.atan2(t1.crossVectors(pn, t3).dot(f1), pn.dot(t3)) / D;
  return er;
}
const over = (x, a, b) => x < a ? a - x : x > b ? x - b : 0;
const strain = e => (e.flex / 60) ** 2 * .5 + ((e.dev + 5) / 40) ** 2 * .4 + (e.tw / 90) ** 2 * .35 + (over(e.flex, -62, 62) / 9) ** 2 + (over(e.dev, -34, 24) / 9) ** 2 + (over(e.tw, -88, 88) / 9) ** 2 + (e.arm / .02) ** 2;

export function evaluate(tr, time, o, lookAt, hold) {
  const c = sample(tr, tr.warp ? tr.warp(time) : time); o.P.set(c[0], c[1], c[2]);
  let up = 0; // 騰空高度是真的拋物線，落地後膝蓋緩衝
  if (tr.air) { const { h, tp } = tr.air, tu = Math.sqrt(2 * h / 9.81), s = time - tp - tu; up = Math.max(0, h - 4.905 * (time - tp) ** 2); o.P.y += up; if (s > 0) o.P.y -= 9.81 * tu * s * Math.exp(-9 * s) * .85; }
  orient(o.qp, c[3], c[34], c[6] * .3); orient(o.qc, c[4], c[5], c[6]);

  for (const [i, s] of [[23, 'L'], [28, 'R']]) {
    const an = o.p[s + '_Foot'], ft = s === 'L' ? o.ftL : o.ftR, yaw = c[i + 3], p = c[i + 4] * D, lift = Math.max(0, c[i + 2]) + up, by = B.ank, bz = B.ball;
    let y = by, fw = 0; if (p > 0) { y = by * Math.cos(p) + bz * Math.sin(p); fw = bz - (bz * Math.cos(p) - by * Math.sin(p)); } else if (p < 0) { y = by * Math.cos(p) + .055 * Math.sin(-p); fw = -.03 * Math.sin(-p); }
    an.set(c[i] + Math.sin(yaw * D) * fw, lift + y, c[i + 1] - Math.cos(yaw * D) * fw); ft.yaw = yaw; ft.pitch = p; ft.lift = lift;
  }
  let drop = 0;
  for (const s of ['L', 'R']) { const an = o.p[s + '_Foot'], ft = s === 'L' ? o.ftL : o.ftR; t3.copy(BIND[s].hip).applyQuaternion(o.qp).add(o.P); const dh = Math.hypot(t3.x - an.x, t3.z - an.z); const w = Math.max(0, 1 - ft.lift / .05), q = Math.min(dh, LEG * .93); drop = Math.max(drop, w * (t3.y - (an.y + Math.sqrt(LEG * LEG - q * q)))); }
  o.P.y -= Math.max(0, drop);

  // 脊椎
  const p = o.p, d = o.d; o.q1.slerpQuaternions(o.qp, o.qc, .3); o.q2.slerpQuaternions(o.qp, o.qc, .66);
  p.Pelvis.copy(o.P); d.Pelvis.copy(o.qp); p.Spine.copy(O.s0).applyQuaternion(o.qp).add(o.P); d.Spine.copy(o.q1); p.Spine1.copy(O.s1).applyQuaternion(o.q1).add(p.Spine); d.Spine1.copy(o.q2); p.Spine2.copy(O.s2).applyQuaternion(o.q2).add(p.Spine1); d.Spine2.copy(o.qc);
  p.Neck.copy(O.nk).applyQuaternion(o.qc).add(p.Spine2); o.chest.copy(p.Spine2);

  // 肩胛：手舉高時上提，往前伸時前引
  const clav = (s, x, y, z) => { const b = BIND[s], sg = s === 'R' ? 1 : -1, l = Math.hypot(x, y, z) || 1, ry = Math.max(-.25, Math.min(1, y / REACH)), q = d[s + '_Clavicle']; t1.set(x, y, z).applyQuaternion(qa.copy(o.qc).invert());
    q.copy(o.qc).multiply(qb.setFromAxisAngle(Z, sg * ry * 27 * D)).multiply(qa.setFromAxisAngle(Y, sg * Math.max(-.6, Math.min(1, -t1.z / l)) * 15 * D));
    p[s + '_Clavicle'].copy(b.clavO).applyQuaternion(o.qc).add(p.Spine2); return p[s + '_UpperArm'].copy(b.clav).applyQuaternion(q).add(p[s + '_Clavicle']); };
  const SR = clav('R', c[7], c[8], c[9]), SL = clav('L', c[17], c[18], c[19]);

  // 右手：握點 → 球拍 → 手腕 → 手肘
  o.haR.set(c[7], c[8], c[9]).add(SR); o.rq.set(c[13], c[14], c[15], c[16]).normalize(); o.rk.set(0, 1, 0).applyQuaternion(o.rq); o.rn.set(0, 0, 1).applyQuaternion(o.rq);
  const pr = o.pr ||= V(); pr.set(c[10], c[11], c[12]); let rho = 0; if (tr.rho) { const f = Math.max(0, Math.min(tr.rho.length - 1.001, (time - tr.rho0) * 60)), i = Math.floor(f); rho = tr.rho[i] + (tr.rho[i + 1] - tr.rho[i]) * (f - i); }
  o.S = SR; hand(o, SR, o.haR, rho, pr);
  t1.set(0, 0, 0).copy(p.R_Hand).addScaledVector(o.h.a, B.ga).addScaledVector(o.h.p, B.gp); o.haR.copy(t1); // 手搆不到時，球拍跟著手走
  o.hub.copy(o.haR).addScaledVector(o.rk, B.grip); o.tip.copy(o.haR).addScaledVector(o.rk, B.grip + .145); o.throat.copy(o.haR).addScaledVector(o.rk, B.grip - .13);
  arm(o, 'R', SR, o.elR, o.nR, o.h, o.err.tw);

  // 左手
  const pl = o.pl ||= V(); pl.set(c[20], c[21], c[22]); const tg = o.tg ||= V(); tg.set(c[17], c[18], c[19]).add(SL); let hw = hold ? hold.w(time) : 0;
  const hl = o.hl ||= { a: V(), t: V(), p: V() }; ik(SL, tg, B.ua, B.fa, pl, o.elL, p.L_Hand, o.nL);
  if (hw > 0) for (let i = 0; i < 3; i++) { f1.subVectors(p.L_Hand, o.elL).normalize(); t3.copy(hold.p).addScaledVector(f1, -.135).lerp(tg, 1 - hw); ik(SL, t3, B.ua, B.fa, pl, o.elL, p.L_Hand, o.nL); }
  f1.subVectors(p.L_Hand, o.elL).normalize(); hl.a.copy(f1); hl.p.copy(o.nL).multiplyScalar(-1).addScaledVector(f1, o.nL.dot(f1)).normalize(); hl.p.applyAxisAngle(f1, -35 * D); hl.t.crossVectors(hl.p, hl.a);
  arm(o, 'L', SL, o.elL, o.nL, hl, null);

  // 腿
  let e2 = 0;
  for (const s of ['L', 'R']) {
    const b = BIND[s], ft = s === 'L' ? o.ftL : o.ftR, hi = p[s + '_Thigh'].copy(b.hip).applyQuaternion(o.qp).add(o.P), kn = p[s + '_Calf'], an = p[s + '_Foot'], n = o['l' + s] ||= V(), yaw = (ft.yaw * .72 + c[3] * .28) * D;
    pr.set(Math.sin(yaw), .15, -Math.cos(yaw)).addScaledVector(t3.set(s === 'R' ? 1 : -1, 0, 0).applyQuaternion(o.qp), .1); tg.copy(an); e2 = Math.max(e2, ik(hi, tg, B.th, B.sh, pr, kn, an, n, 4, 140));
    frame(t3.subVectors(kn, hi), n, d[s + '_Thigh']).multiply(b.qT); frame(t3.subVectors(an, kn), n, d[s + '_Calf']).multiply(b.qC);
    const y = ft.yaw * D - b.yaw, q = d[s + '_Foot']; q.setFromAxisAngle(Y, -ft.yaw * D).multiply(qa.setFromAxisAngle(X, -ft.pitch)).multiply(qb.setFromAxisAngle(Y, b.yaw));
    p[s + '_Toe0'].subVectors(J[s + '_Toe0'], J[s + '_Foot']).applyQuaternion(q).add(an); d[s + '_Toe0'].setFromAxisAngle(Y, -y); if (ft.pitch < 0 || ft.lift > .05) d[s + '_Toe0'].slerp(q, ft.pitch < 0 ? 1 : .75);
  }
  o.err.leg = e2;

  // 頭：朝球看，但不超過頸部可動範圍
  o.qh.copy(o.qc); t3.copy(O.hd).applyQuaternion(o.qc).add(p.Neck);
  if (lookAt) { t1.subVectors(lookAt, t3).normalize(); t2.copy(t1).applyQuaternion(qa.copy(o.qc).invert()); const yw = Math.max(-1.2, Math.min(1.2, Math.atan2(t2.x, -t2.z))) * c[33], pi = Math.max(-.6, Math.min(.72, Math.asin(Math.max(-1, Math.min(1, t2.y))))) * c[33]; o.qh.multiply(qb.setFromAxisAngle(Y, -yw)).multiply(qa.setFromAxisAngle(X, pi)); }
  o.qn.slerpQuaternions(o.qc, o.qh, .45); d.Neck.copy(o.qn); p.Head.copy(O.hd).applyQuaternion(o.qn).add(p.Neck); d.Head.copy(o.qh); o.head.copy(p.Head).add(t3.set(0, .1, 0).applyQuaternion(o.qh));
  return o;
}
function arm(o, s, S, E, n, h, tw) {
  const b = BIND[s], p = o.p, d = o.d, W = p[s + '_Hand']; p[s + '_Forearm'].copy(E); frame(t3.subVectors(E, S), n, d[s + '_UpperArm']).multiply(b.qU);
  const f = t3.subVectors(W, E).normalize(); if (tw === null) tw = 0; else tw = tw * D - b.tw; if (tw > Math.PI) tw -= 2 * Math.PI; if (tw < -Math.PI) tw += 2 * Math.PI;
  const at = Math.abs(tw), lim = 1.9, rl = Math.sign(tw) * .55 * (at < lim ? at : lim * (Math.PI - at) / (Math.PI - lim)); // 前臂分擔一半旋轉，極端角度時收斂，皮膚才不會擰成麻花
  frame(f, n, d[s + '_Forearm']); d[s + '_Forearm'].premultiply(qa.setFromAxisAngle(f1.copy(f), rl)).multiply(b.qF);
  d[s + '_Hand'].setFromRotationMatrix(mt.makeBasis(h.t, h.a, t1.crossVectors(h.t, h.a))).multiply(b.qH);
}

// 找出整段動作中，手怎麼握最順（手腕、前臂都在可動範圍內，而且不會突然換握）
export function solveGrip(tr, o, t0, t1) {
  const N = 48, n = Math.ceil((t1 - t0) * 60) + 2, cost = [], back = []; tr.rho = null; tr.rho0 = t0;
  for (let i = 0; i < n; i++) {
    const t = t0 + i / 60; evaluate(tr, t, o); const S = o.p.R_UpperArm.clone(), c = sample(tr, tr.warp ? tr.warp(t) : t), G = V(c[7], c[8], c[9]).add(S), pl = V(c[10], c[11], c[12]), wr = .25 + 1.6 * Math.exp(-((t / .22) ** 2)), row = [];
    for (let j = 0; j < N; j++) { const r = (j / N - .5) * 2 * Math.PI; o.beta = .5; row.push(strain(hand(o, S, G, r, pl)) + wr * (1 - Math.cos(r)) * 1.1); }
    if (!i) { cost.push(row); back.push(row.map(() => 0)); continue; }
    const prev = cost[i - 1], cr = [], bk = [];
    for (let j = 0; j < N; j++) { let best = 1e9, bi = 0; for (let k = -5; k <= 5; k++) { const q = j + k; if (q < 0 || q >= N) continue; const v = prev[q] + k * k * .09; if (v < best) { best = v; bi = q; } } cr.push(best + row[j]); bk.push(bi); }
    cost.push(cr); back.push(bk);
  }
  let j = cost[n - 1].indexOf(Math.min(...cost[n - 1])); const path = new Array(n); for (let i = n - 1; i >= 0; i--) { path[i] = (j / N - .5) * 2 * Math.PI; j = back[i][j]; }
  let a = path; for (let k = 0; k < 4; k++) a = a.map((v, i) => (a[Math.max(0, i - 1)] + 2 * v + a[Math.min(n - 1, i + 1)]) / 4);
  return tr.rho = a;
}
