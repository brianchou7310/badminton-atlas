// 羽球飛行物理：重力 + 與速度平方成正比的空氣阻力。
// 終端速度 6.7 m/s 取自 Cohen et al., "The physics of badminton" (New J. Phys. 2015)。
export const G = 9.81;
export const VT = 6.7;

const DT = 1 / 240;

// 從 p0 以初速 v0 發射，回傳每 1/240 秒的取樣點，直到落地或到達 tMax。
export function fly(p0, v0, tMax = 4) {
  let [x, y, z] = p0;
  let [vx, vy, vz] = v0;
  const out = [{ t: 0, x, y, z, v: Math.hypot(vx, vy, vz) }];
  const k = G / (VT * VT);
  for (let t = DT; t <= tMax; t += DT) {
    const s1 = Math.hypot(vx, vy, vz);
    const mx = vx - k * s1 * vx * DT / 2;
    const my = vy - (G + k * s1 * vy) * DT / 2;
    const mz = vz - k * s1 * vz * DT / 2;
    const s2 = Math.hypot(mx, my, mz);
    vx -= k * s2 * mx * DT;
    vy -= (G + k * s2 * my) * DT;
    vz -= k * s2 * mz * DT;
    x += mx * DT; y += my * DT; z += mz * DT;
    out.push({ t, x, y, z, v: Math.hypot(vx, vy, vz) });
    if (y <= 0.03) break;
  }
  return out;
}

// 固定仰角，二分搜尋初速，讓球剛好通過目標點 p1。
export function solve(p0, p1, angleDeg) {
  const dx = p1[0] - p0[0], dz = p1[2] - p0[2];
  const d = Math.hypot(dx, dz) || 1e-6;
  const ux = dx / d, uz = dz / d;
  const a = angleDeg * Math.PI / 180;
  const aim = s => [ux * Math.cos(a) * s, Math.sin(a) * s, uz * Math.cos(a) * s];
  const heightAt = s => {
    const k = G / (VT * VT);
    let r = 0, y = p0[1], vr = Math.cos(a) * s, vy = Math.sin(a) * s;
    for (let i = 0; i < 1400; i++) {
      const s1 = Math.hypot(vr, vy);
      const mr = vr - k * s1 * vr * DT / 2, my = vy - (G + k * s1 * vy) * DT / 2;
      const s2 = Math.hypot(mr, my);
      const pr = r, py = y;
      vr -= k * s2 * mr * DT; vy -= (G + k * s2 * my) * DT;
      r += mr * DT; y += my * DT;
      if (r >= d) return py + (y - py) * (d - pr) / (r - pr);
      if (y < -30) return -30;
    }
    return -30;
  };
  let lo = 0.5, hi = 190;
  const ok = heightAt(hi) >= p1[1];
  for (let i = 0; i < 48; i++) {
    const mid = (lo + hi) / 2;
    if (heightAt(mid) < p1[1]) lo = mid; else hi = mid;
  }
  return { v0: aim(hi), speed: hi, ok };
}

const crossY = path => {
  for (let i = 1; i < path.length; i++) if (path[i - 1].z > 0 && path[i].z <= 0) {
    const a = path[i - 1], b = path[i]; return a.y + (b.y - a.y) * a.z / (a.z - b.z);
  }
  return -9;
};
// 出球：給落點，再給「仰角 a」「過網高度 over」或「初速 kmh + 過網高度」其中一種條件
export function shot(p0, { to, a, over, kmh }) {
  const p1 = [to[0], 0, -to[1]];
  if (over === undefined) { const s = solve(p0, p1, a); return { path: fly(p0, s.v0), v0: s.v0, speed: s.speed, ok: s.ok, angle: a }; }
  const d = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]), ux = (p1[0] - p0[0]) / d, uz = (p1[2] - p0[2]) / d;
  let lo = -40, hi = 80, r;
  for (let i = 0; i < 26; i++) {
    const m = (lo + hi) / 2, c = Math.cos(m * Math.PI / 180), n = Math.sin(m * Math.PI / 180);
    const v = kmh ? kmh / 3.6 : solve(p0, p1, m).speed;
    const v0 = [ux * c * v, n * v, uz * c * v];
    r = { path: fly(p0, v0), v0, speed: v, angle: m, ok: true };
    if (crossY(r.path) < over) lo = m; else hi = m;
  }
  r.ok = Math.abs(crossY(r.path) - over) < .06;
  return r;
}
export const netHeight = crossY;

// 飛到指定點就停的路徑（來球用）。
export function flyTo(p0, p1, angleDeg) {
  const s = solve(p0, p1, angleDeg);
  return { ...trim(fly(p0, s.v0, 5), p0, p1), v0: s.v0, speed: s.speed, ok: s.ok };
}
export function trim(all, p0, p1) {
  const d = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
  const cut = all.findIndex(q => Math.hypot(q.x - p0[0], q.z - p0[2]) >= d);
  const path = cut > 0 ? all.slice(0, cut + 1) : all;
  const e = path[path.length - 1];
  e.x = p1[0]; e.y = p1[1]; e.z = p1[2];
  return { path };
}

export function at(path, t) {
  const f = Math.max(0, Math.min(path.length - 1, t / DT));
  const i = Math.min(path.length - 2, Math.floor(f)), u = f - i;
  const a = path[i], b = path[i + 1] || a;
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u, v: a.v + (b.v - a.v) * u,
    dx: b.x - a.x, dy: b.y - a.y, dz: b.z - a.z };
}
export const duration = path => (path.length - 1) * DT;
