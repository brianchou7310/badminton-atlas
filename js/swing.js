// 把一招的動作、物理與握拍組合成可以播放的軌道。離線求解（solve.mjs）與網頁共用。
import { compile, evaluate, makePose } from './rig.js';
import { warp } from './impact.js';

export function build(m, s) {
  const keys = m.keys(), tr = compile(keys, m.at[0], m.at[1], { bh: m.bh, hit: s?.rk ? s : null });
  tr.t0 = tr.T[0]; tr.t1 = tr.T[tr.T.length - 1];
  if (s?.vh > .4 && keys.sw) {
    const o = makePose(), hub = u => { evaluate(tr, u, o); return [o.hub.x, o.hub.y, o.hub.z]; };
    const w = warp(hub, keys.sw[0], keys.sw[1], s.vh); tr.warp = w; tr.t0 = w.back(tr.T[0]); tr.t1 = w.back(tr.T[tr.T.length - 1]);
  }
  tr.air = keys.air || null; if (s?.rho) { tr.rho = s.rho.map(d => d * Math.PI / 180); tr.rho0 = tr.t0; }
  return tr;
}
