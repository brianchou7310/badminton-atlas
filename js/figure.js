// 球員（Microsoft Rocketbox，MIT）、球拍與羽球的外型。骨頭的位置與旋轉由 rig.js 算好，這裡只負責貼上去。
import * as THREE from '../vendor/three.module.min.js';
import { PLAYER } from '../model/player.js';
import { J } from './rig.js';

export const COL = { hot: 0xff4a1c, frame: 0xf7f6f0, grip: 0xf2f2ee, court: 0x067a52 };
const D = Math.PI / 180, V = (...a) => new THREE.Vector3(...a);

export function mat(color, { rough = .62, rim = .35, rimColor = 0xbff5e0, metal = 0, side } = {}) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, side: side ?? THREE.FrontSide }); rimLight(m, rim, rimColor); return m;
}
function rimLight(m, k, color, extra) {
  const rc = new THREE.Color(color);
  m.onBeforeCompile = s => {
    s.uniforms.uRim = { value: rc }; s.uniforms.uRimK = { value: k };
    s.fragmentShader = 'uniform vec3 uRim; uniform float uRimK;\n' + s.fragmentShader.replace('#include <opaque_fragment>', `float rimF = pow(1.0 - saturate(dot(normalize(vViewPosition), normal)), 3.5);
      outgoingLight += uRim * rimF * uRimK * (0.35 + 0.65 * saturate(normal.y * .5 + .6));\n#include <opaque_fragment>`);
    extra && extra(s);
  };
}

const bytes = (b64, T) => { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new T(u.buffer); };
const base = new URL('../model/', import.meta.url).href;

export class Figure {
  constructor(onReady) {
    this.group = new THREE.Group(); this.racket = makeRacket(); this.group.add(this.racket.group);
    const N = PLAYER.bones.length; this.idx = Object.fromEntries(PLAYER.bones.map((b, i) => [b, i]));
    this.bones = PLAYER.bones.map(() => { const b = new THREE.Bone(); b.matrixAutoUpdate = false; return b; });
    this.skel = new THREE.Skeleton(this.bones, PLAYER.bones.map(() => new THREE.Matrix4()));
    this.q = PLAYER.bones.map(() => new THREE.Quaternion()); this.p = PLAYER.bones.map(() => V());
    const tl = new THREE.TextureLoader(); let left = 6; const done = () => { if (--left === 0) onReady && onReady(); };
    const tex = (n, srgb) => { const t = tl.load(base + n, done, undefined, done); t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
    for (const part of PLAYER.parts) {
      const g = new THREE.BufferGeometry(), P = bytes(part.pos, Uint16Array), pos = new Float32Array(P.length); for (let i = 0; i < P.length; i++) { const k = i % 3; pos[i] = part.min[k] + P[i] / 65535 * (part.max[k] - part.min[k]); }
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(bytes(part.nor, Int8Array), 3, true));
      const U = bytes(part.uv, Int16Array), uv = new Float32Array(U.length); for (let i = 0; i < U.length; i++) uv[i] = U[i] / 16384; g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setAttribute('skinIndex', new THREE.BufferAttribute(bytes(part.si, Uint8Array), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(bytes(part.sw, Uint8Array), 4, true)); g.setIndex(new THREE.BufferAttribute(bytes(part.idx, Uint16Array), 1));
      const m = new THREE.MeshStandardMaterial({ map: tex(part.name + '.webp', true), normalMap: tex(part.name + '-n.webp'), roughnessMap: tex(part.name + '-r.webp'), roughness: 1, metalness: 0, envMapIntensity: .8 });
      m.normalScale.set(1, 1); rimLight(m, .32, 0xbff5e0);
      const mesh = new THREE.SkinnedMesh(g, m); mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; mesh.bind(this.skel, new THREE.Matrix4()); this.group.add(mesh);
    }
    // 手指：右手握拍、左手自然放鬆。角度單位為度，依序是三個指節
    const fist = { 1: [46, 62, 34], 2: [62, 74, 40], 3: [68, 78, 42], 4: [70, 74, 40] }, loose = { 1: [14, 22, 14], 2: [22, 28, 18], 3: [28, 32, 20], 4: [32, 34, 20] };
    this.fing = [];
    for (const [s, set] of [['R', fist], ['L', loose]]) {
      const W = J[s + '_Hand'], a = V().subVectors(J[s + '_Finger2'], W).normalize(), t = V().subVectors(J[s + '_Finger1'], J[s + '_Finger4']); t.addScaledVector(a, -t.dot(a)).normalize(); const p = V().crossVectors(t, a).multiplyScalar(s === 'R' ? 1 : -1);
      for (let f = 1; f <= 4; f++) { const dir = V().subVectors(J[`${s}_Finger${f}1`], J[`${s}_Finger${f}`]).normalize(), ax = V().crossVectors(dir, p).normalize(); ['', '1', '2'].forEach((j, i) => this.fing.push([this.idx[`${s}_Finger${f}${j}`], this.idx[i ? `${s}_Finger${f}${['', '1'][i - 1]}` : s + '_Hand'], new THREE.Quaternion().setFromAxisAngle(ax, set[f][i] * D)])); }
      // 拇指：往掌心前方對過去
      const d0 = V().subVectors(J[s + '_Finger01'], J[s + '_Finger0']).normalize(), sg = s === 'R' ? 1 : -1, ax = V().crossVectors(d0, p).normalize(), grip = s === 'R';
      const q0 = new THREE.Quaternion().setFromAxisAngle(a, sg * (grip ? 34 : 6) * D).multiply(new THREE.Quaternion().setFromAxisAngle(ax, (grip ? 16 : 4) * D));
      [q0, new THREE.Quaternion().setFromAxisAngle(V().crossVectors(d0, V().copy(t).multiplyScalar(-1).addScaledVector(p, .6)).normalize(), (grip ? 34 : 12) * D), new THREE.Quaternion().setFromAxisAngle(V().crossVectors(d0, V().copy(t).multiplyScalar(-1).addScaledVector(p, .6)).normalize(), (grip ? 38 : 14) * D)]
        .forEach((q, i) => this.fing.push([this.idx[`${s}_Finger0${['', '1', '2'][i]}`], this.idx[i ? `${s}_Finger0${['', '1'][i - 1]}` : s + '_Hand'], q]));
    }
    this.main = Object.keys(this.idx).filter(b => !/Finger/.test(b)); this.m = new THREE.Matrix4(); this.t = V(); this.B = PLAYER.bones.map(b => J[b]);
  }

  update(o, bend, dent) {
    const { p, q, B } = this;
    for (const b of this.main) { const i = this.idx[b]; p[i].copy(o.p[b]); q[i].copy(o.d[b]); }
    for (const [i, par, r] of this.fing) { q[i].copy(q[par]).multiply(r); p[i].copy(B[i]).sub(B[par]).applyQuaternion(q[par]).add(p[par]); }
    for (let i = 0; i < B.length; i++) { const m = this.bones[i].matrixWorld.makeRotationFromQuaternion(q[i]); this.t.copy(B[i]).applyMatrix4(m); m.setPosition(p[i].x - this.t.x, p[i].y - this.t.y, p[i].z - this.t.z); }
    this.skel.update();
    this.racket.group.position.copy(o.haR); this.racket.group.quaternion.copy(o.rq); this.racket.set(bend, dent, o);
  }
}

// ── 球拍：拍桿會彎、拍線會凹 ────────────────────────────────
const HEAD = .455, HW = .098, HH = .13, PW = 2 / .86;
export function makeRacket() {
  const g = new THREE.Group(), U = { uBend: { value: V() }, uDent: { value: 0 } };
  const soft = (m, strings) => { const old = m.onBeforeCompile; m.onBeforeCompile = s => { old && old.call(m, s); Object.assign(s.uniforms, U);
    s.vertexShader = 'uniform vec3 uBend; uniform float uDent;\n' + s.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = position; { float k = clamp((position.y - .09) / ${(HEAD - .09).toFixed(3)}, 0., 1.7); transformed += uBend * k * k * (3. - k) * .5;
      ${strings ? `vec2 r = vec2(position.x, position.y - ${HEAD.toFixed(3)}); float e = clamp(1. - length(r / vec2(${HW.toFixed(3)}, ${HH.toFixed(3)})), 0., 1.); transformed.z += uDent * mix(e, exp(-dot(r, r) / .0011), .55) * smoothstep(0., .25, e);` : ''} }`); }; m.customProgramCacheKey = () => 'rk' + !!strings + m.type + (m.uniformsKey || ''); return m; };
  const white = soft(mat(COL.frame, { rough: .22, rim: .3, metal: .1 })), red = soft(mat(COL.hot, { rough: .28, rim: .25 })), dark = soft(mat(0x17211e, { rough: .3, rim: .3 }));
  const pts = []; for (let i = 0; i < 72; i++) { const a = i / 72 * Math.PI * 2, e = .86; pts.push(V(Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** e * HW, Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** e * HH + HEAD, 0)); }
  const add = (geo, m) => { const x = new THREE.Mesh(geo, m); x.castShadow = true; x.frustumCulled = false; g.add(x); return x; };
  const curve = new THREE.CatmullRomCurve3(pts, true); add(new THREE.TubeGeometry(curve, 120, .0055, 10, true), white);
  // 拍框上的飾條
  for (const [a, b] of [[.08, .2], [.3, .42]]) { const c = []; for (let i = 0; i <= 14; i++) c.push(curve.getPointAt(a + (b - a) * i / 14)); add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(c), 28, .0058, 10, false), red); }
  const line = [], seg = (x0, y0, x1, y1) => { for (let i = 0; i < 14; i++) line.push(x0 + (x1 - x0) * i / 14, y0 + (y1 - y0) * i / 14, 0, x0 + (x1 - x0) * (i + 1) / 14, y0 + (y1 - y0) * (i + 1) / 14, 0); };
  const ell = k => Math.pow(Math.max(0, 1 - Math.pow(Math.min(1, k), PW)), 1 / PW);
  for (let i = -10; i <= 10; i++) { const x = i * .0089, h = HH * ell(Math.abs(x) / HW); seg(x, HEAD - h, x, HEAD + h); } for (let i = -11; i <= 11; i++) { const y = i * .0108, w = HW * ell(Math.abs(y) / HH); seg(-w, HEAD + y, w, HEAD + y); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(line, 3)); const st = new THREE.LineSegments(sg, soft(new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: .62 }), true)); st.frustumCulled = false; g.add(st);
  const cyl = (r0, r1, y0, y1, m, s = 14, n = 1) => { const x = add(new THREE.CylinderGeometry(r1, r0, y1 - y0, s, n), m); x.geometry.translate(0, (y0 + y1) / 2, 0); return x; };
  cyl(.0037, .0036, .1, HEAD - HH - .004, dark, 12, 10); cyl(.0068, .0045, .088, .118, red); cyl(.0044, .0062, HEAD - HH - .022, HEAD - HH + .003, white, 12, 3);
  // 握把布：斜向纏繞的紋路
  const cv = document.createElement('canvas'); cv.width = 128; cv.height = 256; const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 128, 256); x.strokeStyle = '#8a8f88'; x.lineWidth = 5; for (let i = -4; i < 14; i++) { x.beginPath(); x.moveTo(-10, i * 26 + 40); x.lineTo(138, i * 26 + 14); x.stroke(); } const gt = new THREE.CanvasTexture(cv); gt.colorSpace = THREE.SRGBColorSpace;
  const gm = new THREE.MeshStandardMaterial({ map: gt, color: COL.grip, roughness: .9, bumpMap: gt, bumpScale: 1.2 }); cyl(.0138, .0132, -.078, .09, gm, 8); cyl(.0168, .0152, -.09, -.076, red, 8);
  const q = new THREE.Quaternion();
  return { group: g, set(b, dent, o) { if (b) { q.copy(o.rq).invert(); U.uBend.value.set(b[0], b[1], b[2]).applyQuaternion(q); } else U.uBend.value.set(0, 0, 0); U.uDent.value = dent || 0; } };
}

export function makeShuttle() {
  const g = new THREE.Group(), skirt = new THREE.Group(); // 球頭朝 -Z（飛行方向），實際尺寸：球頭直徑 2.6 公分、裙口 6.5 公分
  const cork = new THREE.Mesh(new THREE.SphereGeometry(.013, 22, 16), mat(0xfff4e2, { rough: .55, rim: .15 })); g.add(cork);
  const body = new THREE.Mesh(new THREE.CylinderGeometry(.013, .013, .012, 24), mat(0xfff4e2, { rough: .55, rim: .15 })); body.rotation.x = Math.PI / 2; body.position.z = .006; g.add(body);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(.0132, .0132, .0035, 24), mat(COL.hot, { rough: .5 })); band.rotation.x = Math.PI / 2; band.position.z = .0095; g.add(band);
  const sh = new THREE.Shape(); sh.moveTo(-.0009, 0); sh.lineTo(-.0009, .03); sh.quadraticCurveTo(-.0078, .036, -.0082, .052); sh.quadraticCurveTo(-.007, .062, -.001, .0635); sh.quadraticCurveTo(.0068, .062, .0082, .05); sh.quadraticCurveTo(.0078, .036, .0009, .03); sh.lineTo(.0009, 0);
  const fg = new THREE.ShapeGeometry(sh, 6), fm = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: .22, side: THREE.DoubleSide, roughness: .75 }), qm = mat(0xf0eee2, { rough: .5, rim: .1 });
  for (let i = 0; i < 16; i++) { const h = new THREE.Group(), f = new THREE.Mesh(fg, fm); f.rotation.order = 'YXZ'; f.rotation.set(Math.PI / 2 - .345, .22, 0); f.position.y = .0105; const s = new THREE.Mesh(new THREE.CylinderGeometry(.0005, .0009, .062, 5), qm); s.rotation.x = Math.PI / 2 - .345; s.position.set(0, .0105 + Math.sin(.345) * .031, Math.cos(.345) * .031); h.add(f, s); h.rotation.z = i / 16 * Math.PI * 2; h.position.z = .008; skirt.add(h); }
  for (const [r, z] of [[.0172, .027], [.0208, .037]]) { const t = new THREE.Mesh(new THREE.TorusGeometry(r, .0008, 5, 32), fm); t.position.z = z; skirt.add(t); }
  g.add(skirt); g.userData.skirt = skirt; g.scale.setScalar(1.35); // 為了看得清楚，畫面上放大 1.35 倍
  return g;
}
