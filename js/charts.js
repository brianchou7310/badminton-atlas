// 球路圖、六點步法、握拍與雙打輪轉（全部是 SVG）
import { TECHS, GRIPS, POINTS, DOUBLES } from './data.js';
import { FLIGHTS } from './flights.js';

const $ = id => document.getElementById(id);
const HOT = '#ff5a24', LINE = '#f4f7f0', INK = '#06281e';
export const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const seen = (el, f) => { const io = new IntersectionObserver(es => es.forEach(e => f(e.isIntersecting)), { threshold: .15 }); io.observe(el); };

const curve = s => 'M' + s.map(([z, y]) => `${(-z).toFixed(2)} ${(-y).toFixed(2)}`).join('L');
const court = (c, w) => `<path d="M-6.7 0H6.7M-6.7 0v.16M6.7 0v.16M-1.98 0v.16M1.98 0v.16" stroke="${c}" stroke-width="${w}" fill="none"/><path d="M0 0V-1.55" stroke="${c}" stroke-width="${w * 1.5}"/>`;

// 沿 side 取樣點，依真實時間回傳座標（取樣點間隔時間相同）
const along = (F, t) => { const s = F.side, n = s.length - 1, f = Math.min(n, Math.max(0, t / F.t * n)), i = Math.min(n - 1, Math.floor(f)), u = f - i; return [-(s[i][0] + (s[i + 1][0] - s[i][0]) * u), -(s[i][1] + (s[i + 1][1] - s[i][1]) * u)]; };

// 舞台左下角的小球路圖
export function miniMap(svg) {
  let F;
  return {
    set(id) { F = FLIGHTS[id]; const on = !!F.side; svg.classList.toggle('off', !on); if (on) svg.innerHTML = `${court('#f4f7f0', .1)}<path d="${curve(F.side)}" fill="none" stroke="${HOT}" stroke-width=".13" stroke-linecap="round" opacity=".95"/><circle r=".3" fill="#fff"/>`; },
    at(t) { if (!F?.side) return; const c = svg.lastElementChild, [x, y] = along(F, Math.max(0, t)); c.setAttribute('cx', x); c.setAttribute('cy', y); }
  };
}

export function flightChart(load) {
  const svg = $('chart'), bars = $('bars'), cap = $('chartCap');
  const list = TECHS.filter(t => ['serve', 'rear', 'mid', 'net'].includes(t.cat)).map(t => ({ ...t, F: FLIGHTS[t.id] })).sort((a, b) => b.F.kmh - a.F.kmh);
  const mx = list[0].F.kmh; let cur, raf = 0;
  svg.innerHTML = `<rect x="-6.7" y="-8" width="13.4" height="8" fill="#e2e7d8"/>${[2, 4, 6, 8].map(m => `<path d="M-6.7 ${-m}H6.7" stroke="#cbd3bf" stroke-width=".02"/><text x="-6.6" y="${-m + .34}" font-size=".3" fill="#3f6757">${m} 公尺</text>`).join('')}${court(INK, .06)}
    <text x="-6.7" y=".62" font-size=".36" fill="${INK}">你的底線</text><text x="6.7" y=".62" font-size=".36" text-anchor="end" fill="${INK}">對手底線</text><text x="0" y=".62" font-size=".36" text-anchor="middle" fill="${INK}">球網</text>
    <g fill="none" stroke="#07503b" stroke-width=".045" opacity=".34">${list.map(t => `<path data-id="${t.id}" d="${curve(t.F.side)}"/>`).join('')}</g>
    <path id="chHot" fill="none" stroke="${HOT}" stroke-width=".13" stroke-linecap="round" stroke-linejoin="round"/><g id="chBall"><circle r=".2" fill="${HOT}"/><circle r=".11" fill="#fff"/></g>
    <g fill="none" stroke="transparent" stroke-width=".34" style="cursor:pointer">${list.map(t => `<path data-id="${t.id}" d="${curve(t.F.side)}"/>`).join('')}</g>`;
  const pick = new Set(['jump-smash', 'smash', 'slice-smash', 'stick-smash', 'bh-smash', 'clear', 'attack-clear', 'smash-lift', 'counter-drive', 'fh-drive', 'slice-drop', 'drop', 'push', 'cross-net', 'low-serve', 'net-shot']);
  bars.innerHTML = list.filter(t => pick.has(t.id)).map(t => `<button data-id="${t.id}" aria-pressed="false">${t.zh}<i style="--w:${Math.max(2, t.F.kmh / mx * 100)}%"></i><b>${Math.round(t.F.kmh)}</b></button>`).join('');
  const hot = svg.querySelector('#chHot'), ball = svg.querySelector('#chBall');
  const show = (id, move = true) => {
    cur = list.find(t => t.id === id); const F = cur.F; hot.setAttribute('d', curve(F.side));
    bars.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === id));
    cap.innerHTML = `<b>${cur.zh}</b>　出手約 ${Math.round(F.kmh)} km/h，最高 ${F.max.toFixed(1)} 公尺，飛 ${F.t.toFixed(1)} 秒落地。<button data-id="${id}">看動作</button>`;
    cancelAnimationFrame(raf); const t0 = performance.now(), L = hot.getTotalLength(); hot.style.strokeDasharray = L;
    const put = t => { const [x, y] = along(F, t); ball.setAttribute('transform', `translate(${x} ${y})`); };
    if (calm || !move) { hot.style.strokeDashoffset = 0; return put(F.t); }
    const step = now => { const t = Math.min(F.t, (now - t0) / 1000); put(t); hot.style.strokeDashoffset = L * (1 - t / F.t); if (t < F.t) raf = requestAnimationFrame(step); }; raf = requestAnimationFrame(step);
  };
  bars.onclick = e => { const b = e.target.closest('button'); if (b) show(b.dataset.id); };
  svg.onclick = e => { const id = e.target.dataset?.id; if (id) show(id); };
  cap.onclick = e => { const b = e.target.closest('button'); if (b) load(b.dataset.id, null, true); };
  show('clear', false);
}

const shoe = (x, z, a, c, n) => `<g transform="translate(${x} ${z}) rotate(${a}) scale(1.45)"><path d="M-.085 .16C-.1 .04-.13-.06-.115-.18-.1-.29.1-.29.115-.18.13-.06.1 .04.085 .16.07 .24-.07 .24-.085 .16Z" fill="${c}"/><text y=".07" font-size=".2" font-weight="800" text-anchor="middle" fill="${c === LINE ? INK : '#2a0b00'}" transform="rotate(${-a})">${n}</text></g>`;
export function footwork() {
  const svg = $('half'), info = $('stInfo'), C = [0, 3.7]; let timer = [];
  const L = (x1, y1, x2, y2) => `M${x1} ${y1}L${x2} ${y2}`;
  svg.innerHTML = `<path d="M-3.05 0H3.05V6.7H-3.05Z" fill="#06694a"/><path d="M-3.05 0V6.7H3.05V0M-2.59 0V6.7M2.59 0V6.7M-3.05 5.94H3.05M-3.05 1.98H3.05${L(0, 1.98, 0, 6.7)}" fill="none" stroke="${LINE}" stroke-width=".045"/>
    <path d="M-3.25 0H3.25" stroke="${LINE}" stroke-width=".09"/><path d="M-3.05-.1H3.05" stroke="${LINE}" stroke-width=".05" stroke-dasharray=".05 .06" opacity=".7"/><text x="0" y="-.22" font-size=".24" text-anchor="middle" fill="${LINE}">球網</text>
    <path id="fwLine" fill="none" stroke="${HOT}" stroke-width=".09" stroke-linecap="round" stroke-dasharray=".02 .2"/>
    <circle cx="${C[0]}" cy="${C[1]}" r=".42" fill="none" stroke="${LINE}" stroke-width=".05"/>
    ${POINTS.map(p => `<g class="pt" data-id="${p.id}" tabindex="0" role="button" aria-label="${p.zh}"><circle cx="${p.x}" cy="${p.z}" r=".52" fill="${INK}"/><text x="${p.x}" y="${p.z + .09}" font-size=".25" font-weight="700" text-anchor="middle" fill="${LINE}">${p.zh}</text></g>`).join('')}<g id="fwSteps" pointer-events="none"></g>`;
  const line = svg.querySelector('#fwLine'), g = svg.querySelector('#fwSteps');
  const show = (id, run = true) => {
    const p = POINTS.find(q => q.id === id); timer.forEach(clearTimeout); timer = [];
    svg.querySelectorAll('.pt').forEach(n => { const on = n.dataset.id === id; n.setAttribute('aria-pressed', on); n.firstElementChild.setAttribute('fill', on ? HOT : INK); n.lastElementChild.setAttribute('fill', on ? '#2a0b00' : LINE); });
    line.setAttribute('d', `M${C[0]} ${C[1]}L${p.x} ${p.z}`);
    const base = shoe(-.2, 3.72, -12, LINE, '左') + shoe(.2, 3.68, 12, LINE, '右');
    const all = p.path.map(([f, x, z, a], i) => shoe(x, z, a, f === 'R' ? HOT : LINE, i + 1));
    if (calm || !run) g.innerHTML = base + all.join('');
    else { g.innerHTML = base; all.forEach((s, i) => timer.push(setTimeout(() => { g.insertAdjacentHTML('beforeend', s); g.lastElementChild.animate([{ opacity: 0 }, { opacity: 1 }], 160); }, 260 + i * 330))); timer.push(setTimeout(() => show(id), 260 + all.length * 330 + 2600)); }
    info.innerHTML = `<h3>${p.zh}</h3><dl><dt>腳步</dt><dd>${p.steps}</dd><dt>常用</dt><dd>${p.use}</dd><dt>回位</dt><dd>${p.back}</dd></dl><p>橘色是右腳，白色是左腳，數字是踩下去的順序。</p>`;
  };
  let cur = 'rr'; svg.onclick = e => { const n = e.target.closest('.pt'); if (n) show(cur = n.dataset.id); };
  svg.onkeydown = e => { const n = e.target.closest('.pt'); if (n && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); show(cur = n.dataset.id); } };
  show(cur, false); seen(svg, on => { if (on) show(cur); else { timer.forEach(clearTimeout); show(cur, false); } });
}

export function grips() {
  // 八角拍柄截面：左右是寬面（與拍面平行），上下是窄面
  const W = 34, H = 42, k = 15, oct = `M${-W + k} ${-H}H${W - k}L${W} ${-H + k}V${H - k}L${W - k} ${H}H${-W + k}L${-W} ${H - k}V${-H + k}Z`;
  const edge = a => { const r = a * Math.PI / 180, c = Math.cos(r), s = -Math.sin(r); let t = 1e9; for (const [nx, ny, d] of [[1, 0, W], [-1, 0, W], [0, 1, H], [0, -1, H], ...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([x, y]) => [x * .7071, y * .7071, (W + H - k) * .7071])]) { const q = c * nx + s * ny; if (q > 0) t = Math.min(t, d / q); } return [c * t, s * t]; };
  $('gr').innerHTML = GRIPS.map(g => {
    const [tx, ty] = edge(g.thumb), [vx, vy] = edge(g.v), ta = -g.thumb, flat = g.id === 'thumb';
    const f = []; for (let i = 0; i < 4; i++) { const a = g.v - 62 - i * 34, [x, y] = edge(a); f.push(`<circle cx="${x * 1.24}" cy="${y * 1.24}" r="11.5" fill="#d99a72"/>`); }
    return `<article><svg viewBox="-92 -92 184 184" role="img" aria-label="${g.zh}：拇指與虎口位置"><path d="M0-90V90" stroke="#9db3a4" stroke-width="2.5" stroke-dasharray="5 6"/>${f.join('')}<path d="${oct}" fill="#fff" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
      <g transform="translate(${tx} ${ty}) rotate(${ta}) translate(${flat ? 13 : 14} 0)"><rect x="-12" y="${flat ? -27 : -21}" width="24" height="${flat ? 54 : 42}" rx="12" fill="${HOT}"/></g>
      <g transform="translate(${vx} ${vy}) rotate(${90 - g.v}) translate(0 -5)"><path d="M0 0-11-20H11Z" fill="${INK}"/></g></svg>
      <h3>${g.zh}<small>${g.en}</small></h3><p>${g.how}</p><p>用在：${g.use}</p></article>`;
  }).join('');
}

// 雙打：每個場景是一串 [時間, 隊友A, 隊友B, 對手C, 對手D, 球]，座標 x 為左右、y 往下為自己半場
const SC = {
  attack: [[0, [0, 5.0], [0, 2.5], [-1.4, -3.6], [1.4, -3.6], [-1.4, -3.6]], [1, [-1.2, 5.4], [-.4, 2.5], [-1.4, -3.6], [1.4, -3.6], [-1.2, 5.2]], [1.35, [-1.1, 5.1], [-.5, 2.4], [-1.4, -3.4], [1.2, -3.6], [-1.2, -3.2]], [2.0, [-.4, 4.9], [-.6, 2.1], [-1.4, -3.5], [1.2, -3.6], [-.6, 1.9]], [2.3, [0, 4.8], [-.4, 2.3], [-1.3, -3.6], [1.2, -3.6], [.2, -4.2]], [3.3, [.9, 5.3], [.3, 2.5], [-1.3, -3.6], [1.4, -3.7], [1.1, 5.1]], [3.65, [.9, 5], [.4, 2.4], [-1.3, -3.6], [1.4, -3.4], [1.4, -3.2]], [4.6, [0, 5.0], [0, 2.5], [-1.4, -3.6], [1.4, -3.6], [-1.4, -3.6]]],
  defend: [[0, [-1.4, 3.8], [1.4, 3.8], [0, -5.4], [0, -2.4], [1.4, 3.5]], [1.1, [-1.4, 3.8], [1.4, 3.8], [.9, -5.5], [.2, -2.4], [.9, -5.3]], [1.45, [-1.2, 3.7], [1.4, 3.7], [.9, -5.2], [.2, -2.4], [1.5, 3.4]], [2.5, [-1.3, 3.8], [1.2, 3.8], [-1.1, -5.5], [-.3, -2.4], [-1.1, -5.3]], [2.85, [-1.4, 3.7], [1.1, 3.7], [-1.1, -5.2], [-.3, -2.4], [-1.5, 3.4]], [3.9, [-1.4, 3.8], [1.4, 3.8], [0, -5.5], [0, -2.4], [0, -5.3]], [4.25, [-1.0, 3.7], [1.4, 3.8], [0, -5.2], [0, -2.4], [-.5, 3.4]], [4.6, [-1.4, 3.8], [1.4, 3.8], [0, -5.4], [0, -2.4], [1.4, 3.5]]],
  rotate: [[0, [-1.4, 3.8], [1.4, 3.8], [0, -5.2], [0, -2.4], [0, -5.0]], [.4, [-1.4, 3.7], [1.4, 3.8], [0, -5], [0, -2.4], [-1.3, 3.4]], [1.0, [-1.3, 3.2], [1.2, 4.1], [-.6, -4.2], [-.8, -2.0], [-1.2, -1.2]], [2.0, [-.5, 2.5], [1.1, 5.4], [-1.4, -3.6], [1.2, -3.6], [1.1, 5.2]], [2.35, [0, 2.4], [.9, 5.1], [-1.4, -3.6], [1.4, -3.5], [1.4, -3.2]], [3.3, [0, 2.4], [0, 5.0], [-1.4, -3.6], [1.4, -3.6], [.7, 1.7]], [4.1, [-1.2, 3.2], [1.2, 4.2], [0, -5.2], [0, -2.8], [0, -5.1]], [4.8, [-1.4, 3.8], [1.4, 3.8], [0, -5.2], [0, -2.4], [0, -5.0]]]
};
export function doubles() {
  $('db').innerHTML = DOUBLES.map(d => `<article><svg viewBox="-3.5 -7.1 7 14.2" data-s="${d.id}" role="img" aria-label="${d.zh}">
    <path d="M-3.05-6.7H3.05V6.7H-3.05ZM-2.59-6.7V6.7M2.59-6.7V6.7M-3.05-5.94H3.05M-3.05 5.94H3.05M-3.05-1.98H3.05M-3.05 1.98H3.05M0-6.7V-1.98M0 1.98V6.7" fill="none" stroke="${LINE}" stroke-width=".05" opacity=".8"/><path d="M-3.3 0H3.3" stroke="${LINE}" stroke-width=".12"/>
    <path class="tr" fill="none" stroke="#fff" stroke-width=".07" opacity=".8"/>
    ${[['A', HOT, '甲'], ['B', HOT, '乙'], ['C', LINE, ''], ['D', LINE, '']].map(([n, c, t]) => `<g class="p${n}"><circle r=".52" fill="${c}"/>${t ? `<text y=".2" font-size=".56" font-weight="800" text-anchor="middle" fill="#2a0b00">${t}</text>` : ''}</g>`).join('')}<circle class="bl" r=".2" fill="#fff" stroke="${INK}" stroke-width=".07"/></svg><h3>${d.zh}</h3><p>${d.text}</p></article>`).join('');
  document.querySelectorAll('#db svg').forEach(svg => {
    const K = SC[svg.dataset.s], P = ['.pA', '.pB', '.pC', '.pD'].map(s => svg.querySelector(s)), bl = svg.querySelector('.bl'), tr = svg.querySelector('.tr'), T = K[K.length - 1][0]; let raf = 0;
    const draw = t => {
      let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++; const a = K[i], b = K[i + 1], u = Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0]))), e = u * u * (3 - 2 * u), m = (p, q, k) => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
      P.forEach((n, j) => n.setAttribute('transform', `translate(${m(a[j + 1], b[j + 1], e)})`)); const q = m(a[5], b[5], 1 - (1 - u) ** 1.6), lob = b[0] - a[0] > .8 ? Math.sin(u * Math.PI) : 0;
      bl.setAttribute('cx', q[0]); bl.setAttribute('cy', q[1]); bl.setAttribute('r', .2 + lob * .16); tr.setAttribute('d', `M${a[5]}L${q}`);
    };
    draw(0); if (calm) return;
    seen(svg, on => { cancelAnimationFrame(raf); if (!on) return; const t0 = performance.now(); const f = n => { draw(((n - t0) / 1000 * .8) % T); raf = requestAnimationFrame(f); }; raf = requestAnimationFrame(f); });
  });
}
