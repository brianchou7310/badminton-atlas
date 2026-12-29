// 產生 js/flights.js：每招的來球、出球、揮拍速度、拍面角度與握拍角度
import { writeFileSync } from 'fs';
import { MOVES } from '../js/moves.js';
import { evaluate, makePose } from '../js/rig.js';
import { shot, flyTo, duration, netHeight, trim, fly } from '../js/shuttle.js';
import { plan, flex, impact, vec } from '../js/impact.js';
import { build } from '../js/swing.js';
import { solver } from './armsolve.mjs';
const only = process.argv[2]?.split(','), o = makePose(), r = (n, k = 3) => +n.toFixed(k), out = {}, { dot, len, nrm, add } = vec;
for (const [id, m] of Object.entries(MOVES)) {
  if (only && !only.includes(id)) continue;
  const F = {}, sv = (tr, m, o) => solver(tr, m, o, id); let s = null, tr = build(m, null, sv), d0 = [0, 0, 0], res;
  if (m.out) {
    for (let it = 0; it < 7; it++) {
      evaluate(tr, 0, o); const h = [o.hub.x + d0[0], o.hub.y + d0[1], o.hub.z + d0[2]];
      let vin = [0, 0, 0]; if (m.in) { const I = flyTo(m.in.from, h, m.in.a); F.vi = I.v0.map(n => r(n, 5)); const p = I.path, a = p[p.length - 3], b = p[p.length - 2]; vin = [b.x - a.x, b.y - a.y, b.z - a.z].map(n => n * 240); } else if (m.serve === 'drop') vin = [0, -Math.sqrt(2 * 9.81 * m.drop), 0];
      res = shot(h, m.out); const rk = [o.rk.x, o.rk.y, o.rk.z], ve = vin.map(n => n * (m.touch ?? 1)), P = plan(res.v0, ve, rk, m.slice || 0), rk2 = nrm(add(rk, P.n, -dot(rk, P.n)));
      s = { rk: rk2, n: P.n, s: P.s, vh: P.vh }; tr = build(m, s, sv); F.P = P; F.vin = vin; F.ve = ve;
      const hs = [], ax = []; for (let t = -.5; t <= .1; t += .002) { evaluate(tr, t, o); hs.push([o.hub.x, o.hub.y, o.hub.z]); ax.push([o.rk.x, o.rk.y, o.rk.z]); } const fl = flex(hs, ax, -.5, .002, null); d0 = fl[250]; F.maxFlex = Math.max(...fl.map(len));
    }
    evaluate(tr, 0, o); const h = [o.hub.x + d0[0], o.hub.y + d0[1], o.hub.z + d0[2]], p = res.path, e = p[p.length - 1];
    Object.assign(F, { c: h.map(n => r(n, 4)), vo: res.v0.map(n => r(n, 5)), kmh: r(res.speed * 3.6, 1), t: r(duration(p), 2), net: r(netHeight(p), 2), max: r(Math.max(...p.map(q => q.y)), 2), land: [r(e.x, 2), r(-e.z, 2)] });
    const st = Math.max(1, Math.round(p.length / 26)); F.side = []; for (let i = 0; i < p.length; i += st) F.side.push([r(p[i].z, 2), r(p[i].y, 2)]); F.side.push([r(e.z, 2), 0]);
    F.rk = s.rk.map(n => r(n, 5)); F.n = s.n.map(n => r(n, 5)); F.s = s.s.map(n => r(n, 5)); F.vh = r(s.vh, 2); F.soft = r(F.P.soft, 2); F.vin = F.vin.map(n => r(n, 3));
  }
  F.q = tr.q.map(x => x.map(n => r(n, 1)));
  // 稽核
  if (process.argv[3]) { const [a, b] = process.argv[3].split(',').map(Number); for (let t = a; t <= b; t += (b - a) / 12) { evaluate(tr, t, o); console.log(t.toFixed(3), 'u', (tr.warp ? tr.warp(t) : t).toFixed(3), 'hub', [o.hub.x, o.hub.y, o.hub.z].map(n => n.toFixed(3)).join(' '), 'S', o.S.toArray().map(n => n.toFixed(2)).join(' '), 'rk', o.rk.toArray().map(n => n.toFixed(2)).join(' ')); } }
  const P = t => { evaluate(tr, t, o); return [o.hub.x, o.hub.y, o.hub.z]; }, v = t => { const a = P(t - .001), b = P(t + .001); return add(b, a, -1).map(n => n * 500); };
  let pk = 0, at = 0, w = { flex: 0, dev: 0, tw: 0, arm: 0, leg: 0 }, wt = {}; for (let t = tr.t0; t < tr.t1; t += .004) { const q = len(v(t)); if (q > pk) { pk = q; at = t; } evaluate(tr, t, o); for (const k in w) if (Math.abs(o.err[k]) > Math.abs(w[k])) { w[k] = o.err[k]; wt[k] = t; } }
  const E = k => `${k} ${w[k].toFixed(k === 'arm' || k === 'leg' ? 2 : 0)}@${(wt[k] || 0).toFixed(2)}`; let line = id.padEnd(13);
  evaluate(tr, 0, o); const fa = nrm([o.p.R_Hand.x - o.elR.x, o.p.R_Hand.y - o.elR.y, o.p.R_Hand.z - o.elR.z]), J0 = `擊球 伸${o.err.flex.toFixed(0)} 尺${o.err.dev.toFixed(0)} 旋${o.err.tw.toFixed(0)} 握${o.err.grip.toFixed(0)} 夾${(180 - Math.acos(dot(fa, o.rk.toArray())) * 57.3).toFixed(0)}` + (m.out ? ` 面差${(Math.acos(Math.min(1, Math.abs(dot(o.rn.toArray(), F.n)))) * 57.3).toFixed(1)}` : '');
  if (m.out) { const vv = v(0), ok = impact(vv, F.n, F.ve, F.P.mu, F.P.soft); line += ` 球 ${(F.kmh / 3.6).toFixed(0)} 拍 ${len(vv).toFixed(1)}/${F.vh} 峰 ${pk.toFixed(0)}@${at.toFixed(3)} 揮向差 ${(Math.acos(Math.min(1, dot(nrm(vv), F.s))) * 57.3).toFixed(0)}° 正算 ${len(ok).toFixed(0)} 偏 ${(Math.acos(Math.min(1, dot(nrm(ok), nrm(F.vo)))) * 57.3).toFixed(0)}° 彎 ${(F.maxFlex * 1000).toFixed(0)}mm C ${F.c.map(n => n.toFixed(2))} 網${F.net}`; }
  console.log(line, '|', J0, '|', E('flex'), E('dev'), E('tw'), E('arm'), E('leg'));
  delete F.P; delete F.ve; delete F.maxFlex; out[id] = F;
}
if (!only) writeFileSync(new URL('../js/flights.js', import.meta.url), '// 由 tools/solve.mjs 產生：vi/vin 來球、vo 出球 (m/s)、vh 擊球瞬間拍頭速度、rk/n/s 拍桿方向/拍面法線/揮拍方向、q 每個關鍵影格的手臂角度（前臂旋轉、手腕伸屈、尺橈偏、握拍轉角、手肘擺角，單位度）、side 側視球路\nexport const FLIGHTS = ' + JSON.stringify(out).replace(/("[\w-]+":\{)/g, '\n  $1') + ';\n');
