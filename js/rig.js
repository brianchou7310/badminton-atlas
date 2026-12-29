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
  grip: .455, ga: .083, gp: .027, be: 42 * D // 拍柄握點到拍面中心、握點相對手腕（沿手掌、離掌心）、拍柄斜放在手掌的角度
};
const REACH = B.ua + B.fa + B.ga * .85, LEG = (B.th + B.sh) * .994, HS = .965;

const toWorld = (v, turn) => { const c = Math.cos(turn * D), s = Math.sin(turn * D); return [v[0] * c + v[2] * s, v[1], v[0] * s - v[2] * c]; };
const unit = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
export const C = (...v) => { v.court = true; return v; }; // 以球場方向為準的向量；沒包的以胸口方向為準


// 影格 → 軌道。右手臂存的是關節角度（前臂旋轉、手腕伸屈、尺橈偏、握拍轉角、手肘擺角），
// 由 tools/armsolve.mjs 依人體活動範圍解出；球拍的方向是這些角度推出來的結果。
const NC = 41, JQ = [13, 14, 15, 16, 36];
export const LIM = { tw: [-82, 85], e: [-45, 58], d: [-16, 30], grip: { fh: [0, 20], bh: [28, 20] } }; // 度：旋前(-)旋後(+)、屈(-)伸(+)、橈偏(-)尺偏(+)、握拍轉角 [中心, 範圍]
export function compile(keys, sx, sz, { bh = false, hit = null } = {}) {
  let cur = {}; const sg = bh ? -1 : 1;
  const rows = keys.map(k => {
    cur = { ...cur, pt: undefined, ...k }; const q = cur, ct = q.ct;
    const arm = a => { const u = unit(a), e = (a[3] ?? .9) * REACH; return toWorld([u[0] * e, u[1] * e, u[2] * e], a.court ? 0 : ct); };
    const w = v => toWorld(unit(v), v.court ? 0 : ct), foot = f => [sx + f[0], sz - f[1], f[3] || 0, f[2] || 0, f[4] || 0];
    const at0 = !!hit && Math.abs(k.t) < 1e-9, n = at0 ? hit.n : w(q.rn), lh = q.lh || [0, 0, 0];
    return { t: k.t, goal: { rk: w(q.rk), rn: [n[0] * sg, n[1] * sg, n[2] * sg], hit: at0 }, v: [sx + q.p[0], q.h * HS, sz - q.p[1], q.turn, ct, q.lean, q.side || 0, ...arm(q.ra), ...w(q.rp), 0, 0, 0, 0,
      ...arm(q.la), ...w(q.lp), ...foot(q.fl), ...foot(q.fr), q.look ?? 1, q.pt ?? q.lean * .38, q.hold ?? 0, 0, sx + lh[0], lh[1], sz - lh[2], q.lw || 0] };
  });
  return { T: rows.map(r => r.t), rows, tan: rows.map(() => new Float64Array(NC)), m: NC, bh, air: null, warp: null };
}
export const setJoints = (tr, q) => q.forEach((r, i) => JQ.forEach((c, j) => { tr.rows[i].v[c] = r[j] * D; }));

// 各通道的切線。hit：物理求出的 {n, s, vh}，擊球瞬間拍頭必須沿著 s 前進
export function tangents(tr, hit, o) {
  const { T, rows, tan, m } = tr, n = rows.length, mono = c => c === 1 || (c >= 23 && c !== 36); // 腳與骨盆高度用單調樣條，踩定時才不會滑步或陷地
  for (let c = 0; c < m; c++) for (let i = 1; i < n - 1; i++) {
    const h0 = T[i] - T[i - 1], h1 = T[i + 1] - T[i], d0 = (rows[i].v[c] - rows[i - 1].v[c]) / h0, d1 = (rows[i + 1].v[c] - rows[i].v[c]) / h1;
    tan[i][c] = mono(c) ? (d0 * d1 <= 0 ? 0 : 3 * (h0 + h1) / ((2 * h1 + h0) / d0 + (h1 + 2 * h0) / d1)) : (d0 * h1 + d1 * h0) / (h0 + h1);
  }
  const hi = T.findIndex(t => Math.abs(t) < 1e-9); if (!hit || hi <= 0) return tr;
  // 用最小的改動，把手臂各關節的速度湊成拍頭要的方向：手 (m/s)、前臂與手腕 (rad/s)
  const d = tan[hi], ch = [7, 8, 9, 13, 14, 15], W = [1, 1, 1, 90, 60, 60], e = .001;
  const vel = () => { evaluate(tr, e, o); const a = o.hub.clone(); evaluate(tr, -e, o); return a.sub(o.hub).multiplyScalar(.5 / e); };
  const v0 = vel(), s = V(...hit.s), col = ch.map(c => { const k = c > 9 ? 4 : .5; d[c] += k; const v = vel().sub(v0).multiplyScalar(1 / k); d[c] -= k; return v; });
  const want = s.clone().multiplyScalar(Math.max(.25, v0.dot(s), v0.length() * .6)).sub(v0), A = new THREE.Matrix3(), el = A.elements; el.fill(0);
  col.forEach((v, j) => { const g = v.toArray(); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) el[c * 3 + r] += g[r] * g[c] * W[j]; }); el[0] += 1e-6; el[4] += 1e-6; el[8] += 1e-6;
  const y = want.applyMatrix3(A.invert()); ch.forEach((c, j) => { d[c] += W[j] * col[j].dot(y); });
  return tr;
}

const buf = new Float64Array(48);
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
  const o = { P: V(), qp: Q(), qc: Q(), q1: Q(), q2: Q(), qh: Q(), qn: Q(), rk: V(), rn: V(), rq: Q(), haR: V(), hub: V(), tip: V(), throat: V(), head: V(), chest: V(), elR: V(), elL: V(), nR: V(), nL: V(), p: {}, d: {}, ftL: {}, ftR: {}, err: { arm: 0, leg: 0, flex: 0, dev: 0, tw: 0, grip: 0 }, h: { a: V(), t: V(), p: V() } };
  for (const b of ['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', ...['L', 'R'].flatMap(s => ['Clavicle', 'UpperArm', 'Forearm', 'Hand', 'Thigh', 'Calf', 'Foot', 'Toe0'].map(x => s + '_' + x))]) { o.p[b] = V(); o.d[b] = Q(); }
  return o;
}

// 右手臂正向運動學：手腕位置 → 手肘 → 前臂旋轉 → 手腕 → 握拍 → 球拍。c 是一列通道值
const f1 = V(), pn = V(), tmp = V(), cl = (x, a, b) => x < a ? a : x > b ? b : x;
export function armFK(o, S, c) {
  const h = o.h, W = o.p.R_Hand, E = o.elR, L = Math.hypot(c[7], c[8], c[9]) || 1, k = (L - .85 * B.ga) / L;
  t3.set(S.x + c[7] * k, S.y + c[8] * k, S.z + c[9] * k); f1.set(c[7], c[8], c[9]).multiplyScalar(1 / L); pn.set(c[10], c[11], c[12]).applyAxisAngle(f1, c[36]);
  const er = o.err; er.arm = ik(S, t3, B.ua, B.fa, pn, E, W, o.nR);
  const f = f1.subVectors(W, E).normalize(), tw = cl(c[13], -1.6, 1.6), e = cl(c[14], -.96, 1.12), d = cl(c[15], -.36, .6), g = c[16];
  pn.copy(o.nR).addScaledVector(f, -o.nR.dot(f)).normalize(); tmp.crossVectors(f, pn);
  const p0 = h.p.copy(pn).multiplyScalar(Math.cos(tw)).addScaledVector(tmp, Math.sin(tw)), th = tmp.crossVectors(f, p0); // 前臂旋轉後的掌心方向、拇指側方向
  h.a.copy(f).multiplyScalar(Math.cos(e)).addScaledVector(p0, -Math.sin(e)); p0.multiplyScalar(Math.cos(e)).addScaledVector(f, Math.sin(e)); // 伸屈
  h.t.copy(th).multiplyScalar(Math.cos(d)).addScaledVector(h.a, Math.sin(d)); h.a.multiplyScalar(Math.cos(d)).addScaledVector(th, -Math.sin(d)); // 尺橈偏
  o.rk.copy(h.t).multiplyScalar(Math.cos(B.be)).addScaledVector(h.a, Math.sin(B.be)); tmp.crossVectors(o.rk, h.p); o.rn.copy(h.p).multiplyScalar(Math.cos(g)).addScaledVector(tmp, Math.sin(g));
  o.haR.copy(W).addScaledVector(h.a, B.ga).addScaledVector(h.p, B.gp); o.rq.setFromRotationMatrix(mt.makeBasis(tmp.crossVectors(o.rk, o.rn), o.rk, o.rn));
  o.hub.copy(o.haR).addScaledVector(o.rk, B.grip); er.tw = tw / D; er.flex = e / D; er.dev = d / D; er.grip = g / D;
  return o;
}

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

  // 右手
  const pr = o.pr ||= V(); o.S = SR; armFK(o, SR, c);
  o.tip.copy(o.haR).addScaledVector(o.rk, B.grip + .145); o.throat.copy(o.haR).addScaledVector(o.rk, B.grip - .13);
  arm(o, 'R', SR, o.elR, o.nR, o.h, o.err.tw);

  // 左手
  const pl = o.pl ||= V(); pl.set(c[20], c[21], c[22]); const tg = o.tg ||= V(); tg.set(c[17], c[18], c[19]).add(SL); let hw = hold ? hold.w(time) : 0; const lw = o.lw = Math.max(0, Math.min(1, c[40])); if (lw > 0) tg.lerp(t3.set(c[37], c[38], c[39]), lw); // lw：左手撐地
  const hl = o.hl ||= { a: V(), t: V(), p: V() }; ik(SL, tg, B.ua, B.fa, pl, o.elL, p.L_Hand, o.nL);
  o.hw = hw; if (hw > 0) { t3.copy(hold.wrist).lerp(tg, 1 - hw); ik(SL, t3, B.ua, B.fa, pl, o.elL, p.L_Hand, o.nL); } // 持球：手腕位置由捏住羽毛的那一點反推
  f1.subVectors(p.L_Hand, o.elL).normalize(); hl.a.copy(f1); hl.p.copy(o.nL).multiplyScalar(-1).addScaledVector(f1, o.nL.dot(f1)).normalize(); hl.p.applyAxisAngle(f1, -35 * D);
  if (hw > 0) { hl.a.lerp(hold.a, hw).normalize(); hl.p.lerp(hold.palm, hw); hl.p.addScaledVector(hl.a, -hl.p.dot(hl.a)).normalize(); }
  if (lw > 0) { t3.set(0, 0, -1).applyQuaternion(o.qc); t3.y = 0; hl.a.lerp(t3.normalize(), lw).normalize(); hl.p.lerp(t3.set(0, -1, 0), lw); hl.p.addScaledVector(hl.a, -hl.p.dot(hl.a)).normalize(); } hl.t.crossVectors(hl.p, hl.a);
  arm(o, 'L', SL, o.elL, o.nL, hl, null);

  // 腿
  let e2 = 0;
  for (const s of ['L', 'R']) {
    const b = BIND[s], ft = s === 'L' ? o.ftL : o.ftR, hi = p[s + '_Thigh'].copy(b.hip).applyQuaternion(o.qp).add(o.P), kn = p[s + '_Calf'], an = p[s + '_Foot'], n = o['l' + s] ||= V(), yaw = (ft.yaw * .72 + c[3] * .28) * D;
    pr.set(Math.sin(yaw), .15, -Math.cos(yaw)).addScaledVector(t3.set(s === 'R' ? 1 : -1, 0, 0).applyQuaternion(o.qp), .1); if (c[34] > 25) pr.lerp(t3.set(s === 'R' ? .12 : -.12, 0, -1).applyQuaternion(o.qp), Math.min(1, (c[34] - 25) / 35)); /* 趴低時膝蓋朝骨盆前方彎 */ tg.copy(an); e2 = Math.max(e2, ik(hi, tg, B.th, B.sh, pr, kn, an, n, 4, 140));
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

