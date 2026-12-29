// 把一招的動作、物理與手臂角度組合成可以播放的軌道。離線求解（solve.mjs）與網頁共用。
import { compile, evaluate, makePose, setJoints, tangents } from './rig.js';
import { warp } from './impact.js';

// s：這一招的物理結果；s.q 是每個關鍵影格的手臂角度，沒有時由 solver 現場求解
export function build(m, s, solver) {
  const keys = m.keys(), hit = s?.n ? s : null, tr = compile(keys, m.at[0], m.at[1], { bh: m.bh, hit }), o = makePose();
  if (s?.q) setJoints(tr, s.q); else if (solver) solver(tr, m, o);
  tangents(tr, hit, o);
  tr.t0 = tr.T[0]; tr.t1 = tr.T[tr.T.length - 1];
  if (s?.vh > .4 && keys.sw) {
    const hub = u => { evaluate(tr, u, o); return [o.hub.x, o.hub.y, o.hub.z]; };
    const w = warp(hub, keys.sw[0], keys.sw[1], s.vh); tr.warp = w; tr.t0 = w.back(tr.T[0]); tr.t1 = w.back(tr.T[tr.T.length - 1]);
  }
  tr.air = keys.air || null;
  return tr;
}
