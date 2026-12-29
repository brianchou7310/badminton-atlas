// 3D 舞台：球場、球網、燈光、鏡頭、球路與擊球特效。所有特效都是時間 t 的函數，所以拖曳時間軸會跟著倒帶。
import * as THREE from '../vendor/three.module.min.js';
import { evaluate, makePose } from './rig.js';
import { build } from './swing.js';
import { Figure, makeShuttle, mat, COL } from './figure.js';
import { fly, trim, at, duration } from './shuttle.js';
import { flex, tumble, vec, CONTACT } from './impact.js';
import { MOVES } from './moves.js';
import { FLIGHTS } from './flights.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const smooth = (x, a, b) => { const u = clamp((x - a) / (b - a)); return u * u * (3 - 2 * u); };
const HOT = new THREE.Color(0xff5a24), PALE = new THREE.Color(0xf4fff8);
const hot = HOT.clone().convertLinearToSRGB(), pale = PALE.clone().convertLinearToSRGB(); // 自訂著色器直接輸出 sRGB

function ribbonMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'attribute vec4 rgba; varying vec4 c; void main(){ c = rgba; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'varying vec4 c; void main(){ gl_FragColor = c; }'
  });
}
class Ribbon {
  constructor(n) {
    this.n = n; const g = new THREE.BufferGeometry();
    this.p = new Float32Array(n * 6); this.c = new Float32Array(n * 8);
    const idx = []; for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); g.setAttribute('rgba', new THREE.BufferAttribute(this.c, 4)); g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, ribbonMaterial()); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
  }
  set(i, ax, ay, az, bx, by, bz, col, a, b = a) {
    const p = this.p, c = this.c, k = i * 6, m = i * 8;
    p[k] = ax; p[k + 1] = ay; p[k + 2] = az; p[k + 3] = bx; p[k + 4] = by; p[k + 5] = bz;
    c[m] = c[m + 4] = col.r; c[m + 1] = c[m + 5] = col.g; c[m + 2] = c[m + 6] = col.b; c[m + 3] = a; c[m + 7] = b;
  }
  done() { const a = this.mesh.geometry.attributes; a.position.needsUpdate = true; a.rgba.needsUpdate = true; }
}

export class Stage {
  constructor(canvas, { alpha = true, preserve = true, shadow = 1024, pixelRatio = 1, onReady } = {}) {
    this.r = new THREE.WebGLRenderer({ canvas, alpha, antialias: true, preserveDrawingBuffer: preserve, powerPreference: 'high-performance' });
    this.r.setPixelRatio(pixelRatio);
    this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.r.toneMapping = THREE.ACESFilmicToneMapping; this.r.toneMappingExposure = 1.12;
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(32, 1, .05, 60);
    this.pose = makePose(); this.tmp = makePose();
    this.orbit = { az: 0, el: 0 }; this.view = 'side'; this.shift = 0; this.zoom = 1;
    this.camNow = null; this.t = 0;
    this.#lights(shadow); this.#court(); this.#net();
    this.fig = new Figure(onReady); this.scene.add(this.fig.group);
    this.shuttle = makeShuttle(); this.scene.add(this.shuttle);
    this.#fx();
  }

  #lights(size) {
    const s = this.scene, es = new THREE.Scene(), box = (w, h, x, y, z, k, c = 0xffffff) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); es.add(m); };
    es.background = new THREE.Color(0x0b3b2c); box(9, 4, 0, 7, 0, 7); box(3, 6, 7, 3, -3, 4, 0xfff0dc); box(3, 6, -7, 3, 3, 3, 0xd6fff0); box(14, 14, 0, -5, 0, .35, 0x0b7a52);
    const pm = new THREE.PMREMGenerator(this.r); s.environment = pm.fromScene(es, .03).texture; pm.dispose();
    s.add(new THREE.HemisphereLight(0xf2fff9, 0x1a6a4e, .75));
    const key = this.key = new THREE.DirectionalLight(0xfff1de, 2.9);
    key.castShadow = true; key.shadow.mapSize.set(size, size); key.shadow.bias = -.0006; key.shadow.normalBias = .018; key.shadow.radius = 4;
    const c = key.shadow.camera; c.left = c.bottom = -2.6; c.right = c.top = 2.6; c.near = 1; c.far = 16;
    s.add(key, key.target);
    const rim = this.rim = new THREE.DirectionalLight(0xb8ffe2, 1.7); s.add(rim, rim.target);
  }

  #court() {
    const g = new THREE.Group(); this.scene.add(g);
    // 場外：往外淡出成透明，讓後方的大字露出來
    const cv = document.createElement('canvas'); cv.width = cv.height = 256; const x = cv.getContext('2d');
    const gr = x.createRadialGradient(128, 128, 60, 128, 128, 128); gr.addColorStop(0, '#fff'); gr.addColorStop(1, '#000'); x.fillStyle = gr; x.fillRect(0, 0, 256, 256);
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(17, 26), new THREE.MeshStandardMaterial({ color: 0x032f23, roughness: 1, envMapIntensity: .1, transparent: true, alphaMap: new THREE.CanvasTexture(cv), depthWrite: false }));
    apron.rotation.x = -Math.PI / 2; apron.position.y = -.004; apron.receiveShadow = true; g.add(apron);
    // 地墊顆粒
    const n = document.createElement('canvas'); n.width = n.height = 256; const nx = n.getContext('2d'); const im = nx.createImageData(256, 256);
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < im.data.length; i += 4) { const v = 118 + rnd() * 74; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
    nx.putImageData(im, 0, 0); const bump = new THREE.CanvasTexture(n); bump.wrapS = bump.wrapT = THREE.RepeatWrapping; bump.repeat.set(16, 32);
    const mt = new THREE.Mesh(new THREE.PlaneGeometry(7.3, 14.9), new THREE.MeshStandardMaterial({ color: 0x04664a, roughness: .96, envMapIntensity: .12, bumpMap: bump, bumpScale: .5 }));
    mt.rotation.x = -Math.PI / 2; mt.receiveShadow = true; g.add(mt);
    const lm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .6, emissive: 0xffffff, emissiveIntensity: .12, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const line = (cx, cz, w, d) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), lm); m.rotation.x = -Math.PI / 2; m.position.set(cx, .003, cz); m.receiveShadow = true; g.add(m); };
    const W = .04;
    for (const s of [-1, 1]) {
      line(s * (3.05 - W / 2), 0, W, 13.4); line(s * (2.59 - W / 2), 0, W, 13.4);
      line(0, s * (6.7 - W / 2), 6.1, W); line(0, s * (5.94 - W / 2), 6.1, W); line(0, s * (1.98 + W / 2), 6.1, W);
      line(0, s * (1.98 + 6.7) / 2, W, 6.7 - 1.98);
    }
    // 落點標記
    this.land = new THREE.Mesh(new THREE.RingGeometry(.86, 1, 56), new THREE.MeshBasicMaterial({ color: HOT, toneMapped: false, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
    this.land.rotation.x = -Math.PI / 2; this.scene.add(this.land);
    this.dot = new THREE.Mesh(new THREE.CircleGeometry(.09, 32), new THREE.MeshBasicMaterial({ color: HOT, toneMapped: false, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
    this.dot.rotation.x = -Math.PI / 2; this.scene.add(this.dot);
  }

  #net() {
    const g = this.net = new THREE.Group(); this.scene.add(g);
    const post = mat(0xe9efe9, { rough: .4, rim: .3, metal: .3 });
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(.02, .02, 1.55, 14), post); p.position.set(s * 3.07, .775, 0); p.castShadow = true; g.add(p);
      const b = new THREE.Mesh(new THREE.BoxGeometry(.16, .05, .4), post); b.position.set(s * 3.12, .025, 0); g.add(b);
    }
    const sag = x => 1.55 - .026 * (1 - (x / 3.05) ** 2);
    const pts = [], N = 76, y0 = .765;
    for (let i = 0; i <= N; i++) { const x = -3.05 + 6.1 * i / N; pts.push(x, y0, 0, x, sag(x) - .07, 0); }
    for (let j = 0; j <= 18; j++) for (let i = 0; i < 24; i++) { const a = -3.05 + 6.1 * i / 24, b = -3.05 + 6.1 * (i + 1) / 24, h = x => y0 + (sag(x) - .07 - y0) * j / 18; pts.push(a, h(a), 0, b, h(b), 0); }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    g.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x06261d, transparent: true, opacity: .55 })));
    const tg = new THREE.PlaneGeometry(6.1, .075, 24, 1), pa = tg.attributes.position;
    for (let i = 0; i < pa.count; i++) pa.setY(i, sag(pa.getX(i)) - (pa.getY(i) > 0 ? 0 : .075));
    const tape = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: .7, emissive: 0xffffff, emissiveIntensity: .12 })); tape.castShadow = true; g.add(tape);
  }

  #fx() {
    this.trailIn = new Ribbon(40); this.trailOut = new Ribbon(72); this.swoosh = new Ribbon(22);
    this.scene.add(this.trailIn.mesh, this.trailOut.mesh, this.swoosh.mesh);
    const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 90), 3));
    this.dots = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0xffffff, size: .035, transparent: true, opacity: .5, depthWrite: false })); this.dots.frustumCulled = false; this.scene.add(this.dots);
    const g = this.hit = new THREE.Group(); this.scene.add(g);
    const m = c => new THREE.MeshBasicMaterial({ color: c, toneMapped: false, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide });
    this.ringB = new THREE.Mesh(new THREE.RingGeometry(.96, 1, 64), m(HOT)); g.add(this.ringB);
    g.renderOrder = 9;
  }

  // 載入一招：動作、來回球路、拍桿彎曲與羽球姿態都在這裡算好
  load(id) {
    const m = MOVES[id], F = FLIGHTS[id]; this.id = id; this.m = m; this.F = F; this.fig.setGrip(m.bh ? 'bh' : 'fh');
    const tr = this.tr = build(m, F), o = this.tmp, H = m.out ? F.c : null; evaluate(tr, 0, o);
    const c = this.contact = H ? V(...H) : o.hub.clone(), h = [c.x, c.y, c.z];
    this.in = m.in ? { path: trim(fly(m.in.from, F.vi, 5), m.in.from, h).path } : null; this.out = m.out ? { path: fly(h, F.vo), speed: F.kmh / 3.6 } : null;
    this.inT = this.in ? duration(this.in.path) : 0; this.outT = this.out ? duration(this.out.path) : 0;
    this.t0 = tr.t0; this.t1 = Math.max(tr.t1, this.out ? Math.min(this.outT + .45, 2.6) : 0);
    this.hold = null;
    // 左手捏住羽毛邊緣：u 球頭→羽毛、r 往外的方向、a 手指方向，掌心朝球
    const grab = (u, r, a, w) => { r.addScaledVector(u, -r.dot(u)).normalize(); const at = (m.serve === 'drop' ? c.clone().add(V(0, m.drop, 0)) : c.clone()).addScaledVector(u, .101).addScaledVector(r, .0405), k = this.fig.pinch, palm = r.clone().negate(); a.normalize(); palm.addScaledVector(a, -palm.dot(a)).normalize(); const t = V().crossVectors(palm, a); this.hold = { a, palm, w, wrist: at.addScaledVector(a, -k.a).addScaledVector(t, -k.t).addScaledVector(palm, -k.p) }; };
    if (m.serve === 'hold') grab(V(...F.n), V(-.45, 1, 0), V(.42, -.42, -.8), t => 1 - smooth(t, -.012, .07));
    if (m.serve === 'drop') { this.dropT = Math.sqrt(2 * m.drop / 9.81); grab(V(0, 1, .05), V(-1, 0, .1), V(.05, -.5, -.86), t => 1 - smooth(t, -this.dropT - .02, -this.dropT + .2)); }
    // 拍頭軌跡（殘影、力量環用）
    const S = this.sweep = [], dt = 1 / 240; for (let t = this.t0; t <= Math.min(this.t1, tr.t1) + .001; t += dt) { evaluate(tr, t, o, null, this.hold); S.push({ t, a: o.throat.clone(), b: o.tip.clone(), h: o.hub.clone() }); }
    let pk = 0; S.forEach((q, i) => { q.v = i ? q.h.distanceTo(S[i - 1].h) / dt : 0; if (Math.abs(q.t) < .2) pk = Math.max(pk, q.v); }); this.peak = pk || 1;
    // 拍桿彎曲：每 2 毫秒一筆
    this.fx0 = -.5; const hs = [], ax = []; for (let i = 0; i <= 500; i++) { evaluate(tr, this.fx0 + i * .002, o); hs.push([o.hub.x, o.hub.y, o.hub.z]); ax.push([o.rk.x, o.rk.y, o.rk.z]); }
    this.fx = flex(hs, ax, this.fx0, .002, this.out ? F.n : null, F.vin, F.vo);
    // 羽球離拍後的翻轉：剛離開時球頭還朝著拍面
    this.tum = null;
    if (this.out) {
      const { nrm, cross, len, mul } = vec, u = nrm(F.vo), c0 = len(F.vin) > .5 ? nrm(F.vin) : mul(F.n, -1); let a = cross(c0, u); if (len(a) < .15) a = cross(F.rk, u); a = nrm(a);
      const U = this.out.speed; this.tum = tumble(this.out.path, c0, m.tumble ? mul(a, 125) : mul(a, 16.5 * U), 1 / 240, m.tumble ? 1.2 : .9, m.tumble ? .035 : .3);
      const rel = vec.dot([0, 1, 2].map(i => F.s[i] * F.vh - F.vin[i]), F.n); this.dent = Math.max(0, rel) * CONTACT / Math.PI; // 拍線凹陷深度 = 相對速度 × 接觸時間 / π
    }
    const dp = this.dots.geometry.attributes.position; let n = 0;
    if (this.out) { const st = Math.max(1, Math.floor(this.out.path.length / 70)); for (let i = st; i < this.out.path.length && n < 90; i += st) { const q = this.out.path[i]; dp.setXYZ(n++, q.x, q.y, q.z); } }
    this.dots.geometry.setDrawRange(0, n); dp.needsUpdate = true;
    this.camNow = null; this.seek(0); return this;
  }

  bendAt(t) { const f = (t - this.fx0) / .002, i = Math.floor(f); if (i < 0 || i >= this.fx.length - 1) return null; const a = this.fx[i], b = this.fx[i + 1], u = f - i; return [0, 1, 2].map(j => a[j] + (b[j] - a[j]) * u); }
  // 擊球慢動作的長度：球翻正並晃一下需要的時間，球越慢越久
  slowEnd() { return this.out ? clamp(1.7 / this.out.speed, .016, .22) : 0; }

  // 分解動作的時間（以關鍵影格計）換成實際播放時間
  phase(u) { return this.tr.warp ? this.tr.warp.back(u) : u; }

  // 擊球點在主鏡頭的左邊（負）還是右邊（正），特寫小窗要放另一側
  get aside() { const a = this.m.cam[0] * Math.PI / 180, c = this.contact, o = this.tmp; evaluate(this.tr, 0, o); return (c.x - o.P.x) * Math.cos(a) - (c.z - o.P.z) * Math.sin(a); }

  // 拍頭速度 0–1，給力量環用
  power(t = this.t) { const S = this.sweep, i = clamp(Math.round((t - this.t0) * 240), 0, S.length - 1); return clamp((S[i].v || 0) / Math.max(this.peak, 9)); }

  ball(t) {
    const m = this.m, c = this.contact;
    if (t <= 0) {
      if (this.in) return at(this.in.path, clamp(this.inT + t, 0, this.inT));
      if (m.serve === 'hold') return { x: c.x, y: c.y, z: c.z, dx: -.1, dy: -1, dz: -.25, v: 0 };
      if (m.serve === 'drop') { const u = Math.max(0, t + this.dropT); return { x: c.x, y: c.y + m.drop - 4.905 * u * u, z: c.z, dx: 0, dy: -1, dz: -.05, v: 9.81 * u }; }
      return null;
    }
    return this.out ? at(this.out.path, Math.min(t, this.outT)) : null;
  }

  seek(t) { this.t = clamp(t, this.t0, this.t1); }

  resize(w, h, pr) { if (pr) this.r.setPixelRatio(pr); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.w = w; this.h = h; this.camNow = null; }

  #camera(dt, b) {
    const o = this.pose, m = this.m, P = o.P, [az0, el0, d0] = m.cam; let az = az0, el = el0, d = d0, tx = m.still ? m.at[0] : P.x, ty = 1.12, tz = P.z, k = 5;
    if (this.eye) { const [p, q, f] = this.eye(o); return this.#place(V(...p), V(...q), Infinity, 9, f); } // 檢查用的自訂鏡頭
    const wide = this.cam.aspect > 1;
    const v = this.view, sgn = az0 < 0 ? -1 : 1;
    if (v === 'side') { ty = Math.max(.98, P.y + .26); if (this.contact.y > 2.3 && !m.foot) ty += .14;
      // 擊球前後把鏡頭往擊球點帶，網前球的拍子才不會出鏡
      const c = this.contact, u = smooth(this.t, -.9, -.25) * (1 - smooth(this.t, .45, .95)), off = Math.hypot(c.x - P.x, c.z - P.z);
      if (!m.still && off > .35) { tx += (c.x - P.x) * .46 * u; tz += (c.z - P.z) * .46 * u; d += (off - .35) * .7 * u; } }
    else if (v === 'back') { az = 9 * sgn; el = 13; d = 6; tz -= .8; ty = 1.25; }
    else if (v === 'front') { az = 176; el = 5; d = 5.6; ty = 1.15; }
    else if (v === 'top') { az = 0; el = 80; d = wide ? 11 : 20; tx *= .3; tz = wide ? P.z - 1.2 : 1.7; ty = .3; }
    else if (v === 'close') { const u = smooth(this.t, -.9, -.4) * (1 - smooth(this.t, .35, .8)); tx = P.x + (o.hub.x - P.x) * .7; ty = P.y + (o.hub.y - P.y) * (.35 + .35 * u); tz = P.z + (o.hub.z - P.z) * .7; d = 2.7; el = 4; k = 9; }
    else if (v === 'ball' && b) {
      const l = Math.hypot(b.dx, b.dy, b.dz) || 1, L = this.t > 0 ? 1.5 : 1.9, dir = V(b.dx / l, b.dy / l, b.dz / l);
      const pos = V(b.x - dir.x * L, Math.max(.35, b.y - dir.y * L * .7 + .28), b.z - dir.z * L);
      const tg = V(b.x + dir.x * 1.2, Math.max(.2, b.y + dir.y * .6), b.z + dir.z * 1.2);
      return this.#place(pos, tg, dt, 11, 46);
    }
    if (!wide && v !== 'top' && v !== 'close') d *= 1.06;
    d *= this.zoom;
    az = (az + this.orbit.az) * Math.PI / 180; el = clamp(el + this.orbit.el, 1.5, 86) * Math.PI / 180;
    const pos = V(tx + Math.sin(az) * Math.cos(el) * d, ty + Math.sin(el) * d, tz + Math.cos(az) * Math.cos(el) * d);
    this.#place(pos, V(tx, ty, tz), dt, k, 32);
  }
  #place(pos, tg, dt, k, fov) {
    if (!this.camNow || dt === Infinity) this.camNow = { p: pos.clone(), t: tg.clone(), f: fov };
    const a = 1 - Math.exp(-k * Math.min(dt, .1)), n = this.camNow; n.p.lerp(pos, a); n.t.lerp(tg, a); n.f += (fov - n.f) * a;
    this.cam.position.copy(n.p); this.cam.fov = n.f; this.cam.lookAt(n.t);
    // 擊球瞬間的輕微震動
    const e = this.t > 0 && this.t < .16 && this.out ? (1 - this.t / .16) * Math.min(1, this.out.speed / 80) * .012 : 0;
    if (e) { this.cam.position.x += Math.sin(this.t * 310) * e; this.cam.position.y += Math.cos(this.t * 270) * e; }
    if (this.w) this.cam.setViewOffset(this.w, this.h, this.w * (this.shiftX || 0), this.h * this.shift, this.w, this.h); this.cam.updateProjectionMatrix();
  }

  render(dt = Infinity) {
    const t = this.t, o = this.pose, b = this.ball(t), ev = V();
    evaluate(this.tr, t, o, b ? ev.set(b.x, b.y, b.z) : ev.set(this.m.at[0], 1.5, -4), this.hold);
    const bend = this.bendAt(t), hc = CONTACT / 2; let dent = 0;
    if (this.out) dent = Math.abs(t) < hc ? this.dent * Math.cos(t / CONTACT * Math.PI) : t > 0 ? -this.dent * .16 * Math.exp(-t / .007) * Math.sin(t * 2 * Math.PI * 520) : 0;
    const face = this.out ? Math.sign(o.rn.x * this.F.n[0] + o.rn.y * this.F.n[1] + o.rn.z * this.F.n[2]) || 1 : 1; this.fig.update(o, bend, -dent * face);
    this.#camera(dt, b);
    const P = o.P;
    const kz = this.m.cam[0]; this.key.position.set(P.x + (kz < 0 ? -2.6 : 2.6), 7.2, P.z + (Math.abs(kz) > 60 ? -2.2 : 1.7)); this.key.target.position.set(P.x, .7, P.z);
    const cp = this.cam.position; this.rim.position.set(2 * P.x - cp.x, 3.4, 2 * P.z - cp.z); this.rim.target.position.set(P.x, 1, P.z);

    // 羽球
    const s = this.shuttle; s.visible = !!b;
    if (b) {
      s.position.set(b.x, b.y, b.z);
      const cork = V(b.dx, b.dy, b.dz); let spin = t * 14;
      if (t > -hc && this.tum) { const f = clamp(t, 0, 9) * this.tum.rate, i = Math.min(this.tum.c.length - 1, Math.floor(f)), j = Math.min(this.tum.c.length - 1, i + 1), a = this.tum.c[i], q = this.tum.c[j], u = f - i; if (i < this.tum.c.length - 1) cork.set(a[0] + (q[0] - a[0]) * u, a[1] + (q[1] - a[1]) * u, a[2] + (q[2] - a[2]) * u); spin *= this.m.slice ? 4 : 1.6; }
      else if (this.m.serve === 'hold') cork.set(-this.F.n[0], -this.F.n[1], -this.F.n[2]);
      if (cork.lengthSq() < 1e-9) cork.set(0, -1, 0); cork.normalize();
      if (this.out && Math.abs(t) < .004) { const w = 1 - clamp((Math.abs(t) - hc) / .003), hb = o.hub, e = bend || [0, 0, 0]; s.position.lerp(V(hb.x + e[0] - this.F.n[0] * dent, hb.y + e[1] - this.F.n[1] * dent, hb.z + e[2] - this.F.n[2] * dent), w); }
      s.position.addScaledVector(cork, -.0175); // 接觸點在球頭前緣
      s.up.set(0, 1, 0); if (Math.abs(cork.y) > .98) s.up.set(0, 0, 1);
      s.lookAt(s.position.x - cork.x, s.position.y - cork.y, s.position.z - cork.z); s.rotateZ(spin);
      const sq = 1 - clamp(b.v / 95) * .16; s.userData.skirt.scale.set(sq, sq, 1); // 高速時裙口會被風壓小
    }
    // 球路
    const tr = (R, path, from, to, col, w0, fade, len) => {
      const cam = this.cam.position, q = V(), tn = V(), vw = V();
      for (let i = 0; i < R.n; i++) {
        const u = i / (R.n - 1), k = from + (to - from) * u, a = at(path, k);
        tn.set(a.dx, a.dy, a.dz).normalize(); vw.set(cam.x - a.x, cam.y - a.y, cam.z - a.z).normalize(); q.crossVectors(tn, vw).normalize().multiplyScalar(w0 * (.12 + .88 * u));
        R.set(i, a.x + q.x, a.y + q.y, a.z + q.z, a.x - q.x, a.y - q.y, a.z - q.z, col, fade * clamp(1 - (to - k) / len) ** 1.3);
      } R.done();
    };
    const I = this.trailIn.mesh, O = this.trailOut.mesh;
    I.visible = !!this.in && t < .12 && t > -this.inT + .02;
    if (I.visible) { const e = Math.min(this.inT, this.inT + t); tr(this.trailIn, this.in.path, Math.max(0, e - .4), e, pale, .02, .6 * (1 - smooth(t, 0, .12)), .4); }
    O.visible = !!this.out && t > .004;
    if (O.visible) { const e = Math.min(this.outT, t), len = clamp(30 / this.out.speed, .45, 1); tr(this.trailOut, this.out.path, Math.max(0, e - len), e, hot, this.view === 'ball' ? .011 : .034, 1 - smooth(t, this.outT + .1, this.outT + .5), len); }
    this.dots.visible = !!this.out && this.view !== 'ball'; this.dots.material.opacity = .5 * smooth(t, -.05, .12);

    // 揮拍殘影
    const W = this.swoosh, S = this.sweep, sp = this.power(t); W.mesh.visible = sp > .16 && Math.abs(t) < .34;
    if (W.mesh.visible) {
      const span = clamp(2.2 / Math.max(this.peak, 1), .03, .1); const i1 = (t - this.t0) * 240;
      for (let i = 0; i < W.n; i++) {
        const u = i / (W.n - 1), f = clamp(i1 - (1 - u) * span * 240, 0, S.length - 1.001), k = Math.floor(f), g = f - k, A = S[k], B = S[k + 1];
        W.set(i, A.a.x + (B.a.x - A.a.x) * g, A.a.y + (B.a.y - A.a.y) * g, A.a.z + (B.a.z - A.a.z) * g, A.b.x + (B.b.x - A.b.x) * g, A.b.y + (B.b.y - A.b.y) * g, A.b.z + (B.b.z - A.b.z) * g, pale, u * u * .1 * sp, u * u * .55 * sp);
      } W.done();
    }

    // 擊球後的淡環：等慢動作看完才散開，不擋住拍線與球
    const H = this.hit, te = this.slowEnd(), hu = (t - te * .5) / .16; H.visible = !!this.out && hu > 0 && hu < 1;
    if (H.visible) { const k = clamp(.28 + this.out.speed / 75, .3, 1.4), e = 1 - (1 - hu) ** 3; H.position.copy(this.contact); H.quaternion.copy(this.cam.quaternion); this.ringB.scale.setScalar((.08 + .34 * e) * k); this.ringB.material.opacity = (1 - hu) ** 1.6 * .6; }
    // 落點
    const L = this.land; L.visible = this.dot.visible = !!this.out;
    if (this.out) {
      const e = this.out.path[this.out.path.length - 1]; L.position.set(e.x, .006, e.z); this.dot.position.set(e.x, .006, e.z);
      const u = (t - this.outT) / .5, on = smooth(t, -.05, .2);
      if (u > 0) { L.scale.setScalar(.12 + .5 * (1 - (1 - clamp(u)) ** 3)); L.material.opacity = Math.max(.25, 1 - clamp(u) * .75); } else { L.scale.setScalar(.24); L.material.opacity = .5 * on; }
      this.dot.material.opacity = on * .9;
    }
    this.net.visible = !(cp.z < .25 && this.view !== 'ball' && this.view !== 'top'); // 從對面看時不讓球網擋住人
    this.r.render(this.scene, this.cam);
    if (this.pip && this.pip.k > .01 && this.out) this.#closeup(b);
  }

  // 擊球瞬間的特寫：同一個畫布的角落，用第二台攝影機再畫一次
  #closeup(b) {
    const { x, y, w, k } = this.pip, r = this.r, n = this.F.n, C0 = this.pcam ||= new THREE.PerspectiveCamera(30, 1, .02, 30), s = w * k, c = this.contact, f = V(...this.F.rk), side = V().crossVectors(V(...n), f).normalize(), cz = this.cam.position.x - c.x;
    if (this.m.serve === 'hold' ? side.y > 0 : side.x * cz < 0) side.negate(); // 從主鏡頭同一側看；左手持球時改從下方看，才不會被手擋住
    // 先框住拍面與球，球拉開距離後改成跟著球，看它翻正
    const o = this.pose, e = this.bendAt(this.t) || [0, 0, 0], hb = V(o.hub.x + e[0], o.hub.y + e[1], o.hub.z + e[2]), bp = this.shuttle.position, gap = this.t > 0 ? hb.distanceTo(bp) : 0, look = hb.clone().lerp(bp, this.t > 0 ? .5 + .5 * smooth(gap, .12, .5) : .35), d = .5 + Math.min(gap, .3) * 1.1;
    C0.up.copy(Math.abs(f.y) > .5 ? f.clone().multiplyScalar(Math.sign(f.y)) : V(0, 1, 0)); C0.position.copy(look).addScaledVector(side, d).addScaledVector(V(...n), -.12 * d); C0.lookAt(look); C0.updateProjectionMatrix();
    const X = x + (w - s) / 2, Y = this.h - y - w + (w - s) / 2; r.shadowMap.autoUpdate = false; r.setScissorTest(true); r.setScissor(X, Y, s, s); r.setViewport(X, Y, s, s);
    const a = r.getClearAlpha(), vis = [this.trailIn.mesh, this.trailOut.mesh, this.swoosh.mesh, this.dots, this.hit].map(m => [m, m.visible]); vis.forEach(([m]) => { m.visible = false; }); r.setClearColor(0x0a4a38, 1); r.clear();
    r.render(this.scene, C0); vis.forEach(([m, v]) => { m.visible = v; }); r.setClearColor(0x000000, a); r.setScissorTest(false); r.setViewport(0, 0, this.w, this.h); r.shadowMap.autoUpdate = true;
  }
}
export { MOVES };
