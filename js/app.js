import { TECHS, CATS, LEVEL } from './data.js';
import { FLIGHTS } from './flights.js';
import { flightChart, footwork, grips, doubles, miniMap, calm } from './charts.js';

const $ = id => document.getElementById(id), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const byId = Object.fromEntries(TECHS.map(t => [t.id, t])), catName = Object.fromEntries(CATS);
const dots = n => `<span class="dots" role="img" aria-label="難度：${LEVEL[n]}">${[1, 2, 3].map(i => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span>`;
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* 無痕模式 */ } } };

const S = { id: null, t: 0, playing: !calm, rate: 0, flip: store.get('hand') === 'L', visible: true, dirty: true, hold: 0 };
const SPEEDS = [[0, '智慧慢動作'], [.25, '¼'], [.5, '½'], [1, '原速']];
let stage = null, fx = {}, mini = miniMap($('mini')), phI = -1;

// ── 靜態內容：不需要 WebGL 就能看
$('crowd').innerHTML = (() => { let s = 3, r = () => (s = s * 16807 % 2147483647) / 2147483647, o = ''; for (let i = 0; i < 150; i++) o += `<circle cx="${(r() * 800).toFixed(0)}" cy="${(290 + r() * 130).toFixed(0)}" r="${(1.2 + r() * 3.6).toFixed(1)}" fill="${r() > .86 ? '#ff5a24' : '#bfe6d4'}" opacity="${(.06 + r() * .2).toFixed(2)}"/>`; return o; })();

const check = '<svg viewBox="0 0 16 16" stroke="#ff5a24" aria-hidden="true"><path d="m2.5 8.5 4 4 7-9"/></svg>', cross = '<svg viewBox="0 0 16 16" stroke="#a9cdbd" aria-hidden="true"><path d="m3.5 3.5 9 9M12.5 3.5l-9 9"/></svg>';
function info(t) {
  const F = FLIGHTS[t.id];
  $('info').innerHTML = `<p class="one">${t.one}</p>
    ${F.kmh ? `<div class="nums"><div><b>${Math.round(F.kmh)}</b><small>球速 km/h</small></div><div><b>${Math.round(F.vh * 3.6)}</b><small>拍頭 km/h</small></div><div><b>${F.max.toFixed(1)}</b><small>最高 m</small></div><div><b>${F.net.toFixed(2)}</b><small>過網 m</small></div><div><b>${F.t.toFixed(1)}</b><small>飛行 秒</small></div></div>` : ''}
    <div><h3>什麼時候用</h3><p>${t.when}</p></div>
    <div><h3>動作要點</h3><ul>${t.key.map(k => `<li>${check}${k}</li>`).join('')}</ul></div>
    <div><h3>常見錯誤</h3><ul>${t.err.map(k => `<li>${cross}${k}</li>`).join('')}</ul></div>
    <div class="drill"><h3>怎麼練</h3><p>${t.drill}</p></div>
    <a class="yt" href="https://www.youtube.com/results?search_query=${encodeURIComponent('羽球 ' + t.zh + ' 教學')}"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="1" y="4" width="22" height="16" rx="5" fill="#ff5a24"/><path d="m10 8.5 6 3.5-6 3.5z" fill="#fff"/></svg>到 YouTube 找「${t.zh}」真人示範</a>`;
  $('info').scrollTop = 0;
}
function film(t) {
  $('film').innerHTML = t.ph.map(([at, n], i) => `<button data-t="${at}"><i style="background-image:url(media/${t.id}-s.webp);background-position:${t.ph.length > 1 ? i / (t.ph.length - 1) * 100 : 0}% 38%"></i><b>${n}</b></button>`).join('');
}

// ── 換招
function select(id, from, scroll) {
  const t = byId[id]; if (!t) return;
  const first = !S.id; S.id = id; phI = -1;
  $('tCat').innerHTML = catName[t.cat] + dots(t.lv); $('tName').textContent = t.zh; $('tEn').textContent = t.en;
  info(t); film(t); mini.set(id);
  const F = FLIGHTS[id]; $('ringBox').classList.toggle('off', !F.kmh);
  $$('.card').forEach(c => c.classList.toggle('now', c.dataset.id === id)); if (cards) rest();
  if (stage) { if (!first && !calm) fx.wave?.(from); stage.load(id); S.ph = t.ph.map(p => stage.phase(p[0])); S.t = stage.t0; S.hold = 0; if (calm || !S.playing) S.t = 0; ticks(t); fx.fit ? fx.fit() : mega(); }
  S.dirty = true;
  if (!first || scroll) { try { history.replaceState(null, '', '#' + id); } catch { /* 內嵌預覽可能不允許 */ } }
  if (scroll) $('top').scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
}
const pct = t => (t - stage.t0) / (stage.t1 - stage.t0) * 100;
const ticks = t => { $('ticks').innerHTML = FLIGHTS[t.id].kmh ? `<i style="left:calc(11px + (100% - 22px) * ${pct(0) / 100})"></i>` : ''; };
const mega = () => { const r = $('viewport').getBoundingClientRect(); fx.mega?.(byId[S.id].zh, r.width, r.height); };
const step = d => { const l = shown().length ? shown() : TECHS, i = l.findIndex(t => t.id === S.id); select(l[(i + d + l.length) % l.length].id, $(d > 0 ? 'next' : 'prev')); };

// ── 播放
const setPlay = v => { S.playing = v; fx.play?.(v); };
const toggle = () => { if (!S.playing && S.t >= stage.t1 - .01) S.t = stage.t0; setPlay(!S.playing); };
// 智慧慢動作：引拍約一半速度，揮拍再慢，球碰到拍線到翻正的那一瞬間放到最慢（用大約 1.6 秒看完）
const mix = (a, b, u) => a + (b - a) * Math.max(0, Math.min(1, u));
const rateAt = t => {
  if (S.rate) return S.rate; if (!FLIGHTS[S.id].kmh) return .7;
  const te = stage.slowEnd(), slow = (te + .003) / 1.6;
  if (t < -.3) return .66; if (t < -.12) return mix(.66, .16, (t + .3) / .18); if (t < -.003) return mix(.16, slow, ((t + .12) / .117) ** 3);
  if (t < te) return slow; return t < te + .3 ? mix(slow, .7, (t - te) / .3) : t > 1 ? 1 : .7;
};
function hud() {
  const T = byId[S.id], t = S.t; let i = 0; while (i < T.ph.length - 1 && t >= S.ph[i + 1] - (S.ph[i + 1] === 0 ? .004 : .012)) i++;
  if (i !== phI) { phI = i; $('capN').textContent = T.ph[i][1]; $('capT').textContent = T.ph[i][2]; const f = $('film'); $$('button', f).forEach((b, j) => b.classList.toggle('on', j === i)); const b = f.children[i]; if (b && f.scrollWidth > f.clientWidth) f.scrollTo({ left: b.offsetLeft - f.offsetLeft - (f.clientWidth - b.clientWidth) / 2, behavior: calm ? 'auto' : 'smooth' }); }
  const p = pct(t); $('scrub').value = p * 10; $('scrub').style.setProperty('--p', p + '%');
  const F = FLIGHTS[S.id], P = stage.pip, on = F.kmh && !S.rate && S.playing && t > -.012 && t < stage.slowEnd() * 1.12 + .004 || F.kmh && !S.playing && t > -.004 && t < stage.slowEnd() * 1.12;
  if (P) { P.k += ((on ? 1 : 0) - P.k) * .22; if (P.k < .01) P.k = 0; const e = $('pip'); e.style.opacity = P.k; e.style.transform = `scale(${P.k})`; if (P.k > 0 && P.k < .99) S.dirty = true; }
  if (F.kmh) { const b = stage.ball(t); $('kmh').textContent = t <= 0 ? 0 : Math.round(b.v * 3.6); mini.at(t); }
}
let last = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(.05, (now - last) / 1000 || 0); last = now;
  if (!S.visible || document.hidden) return;
  if (S.playing) {
    if (S.hold > 0) { S.hold -= dt; if (S.hold <= 0) { S.t = stage.t0; stage.camNow = null; $('gl').classList.remove('cut'); } else if (S.hold < .2) $('gl').classList.add('cut'); }
    else { S.t += dt * rateAt(S.t); if (S.t >= stage.t1) { S.t = stage.t1; S.hold = .7; } }
    S.dirty = true;
  } else if (S.t < stage.t1 && $('gl').classList.contains('cut')) $('gl').classList.remove('cut');
  if (!S.dirty && !(S.settle > 0)) return;
  if (S.dirty) S.settle = 1; else S.settle -= dt;
  S.dirty = false; stage.seek(S.t); stage.render(dt); hud();
}

// ── 全部技巧
const Q = { cat: 'all', lv: 0, q: '' };
const shown = () => TECHS.filter(t => (Q.cat === 'all' || t.cat === Q.cat) && (!Q.lv || t.lv === Q.lv) && (!Q.q || (t.zh + t.en + t.one + t.when + catName[t.cat]).toLowerCase().includes(Q.q)));
const cards = $('grid'), vio = new IntersectionObserver(es => es.forEach(({ target: v, isIntersecting: on }) => { if (on) { if (!v.src) { v.src = v.dataset.src; } if (!calm) v.play().catch(() => {}); } else v.pause(); }), { rootMargin: '60px', threshold: .2 });
const rest = () => { const c = cards.querySelector('.card.now:not([hidden])'); fx.beam?.(c); }; // 沒有滑鼠時，光框停在目前這招
function library() {
  $('libLead').textContent = `${TECHS.length} 招，從發球到魚躍救球。點影片就會切到上方的 3D 示範。`;
  cards.innerHTML = TECHS.map(t => `<button class="card" data-id="${t.id}"><video muted loop playsinline preload="none" poster="media/${t.id}.jpg" data-src="media/${t.id}.mp4" tabindex="-1" aria-hidden="true"></video><span>${dots(t.lv)}<b>${t.zh}</b><em>${t.en}</em></span></button>`).join('');
  $$('video', cards).forEach(v => { v.muted = true; vio.observe(v); });
  $('cats').innerHTML = CATS.map(([id, n]) => `<button data-c="${id}" aria-pressed="${id === 'all'}">${n}<sup>${id === 'all' ? TECHS.length : TECHS.filter(t => t.cat === id).length}</sup></button>`).join('');
  $('lvs').innerHTML = [1, 2, 3].map(n => `<button data-l="${n}" aria-pressed="false">${LEVEL[n]}</button>`).join('');
  const apply = () => { const ok = new Set(shown().map(t => t.id)); $$('.card', cards).forEach(c => c.hidden = !ok.has(c.dataset.id)); $('none').hidden = ok.size > 0; rest(); };
  $('cats').onclick = e => { const b = e.target.closest('button'); if (!b) return; Q.cat = b.dataset.c; $$('button', $('cats')).forEach(x => x.setAttribute('aria-pressed', x === b)); apply(); };
  $('lvs').onclick = e => { const b = e.target.closest('button'); if (!b) return; const n = +b.dataset.l; Q.lv = Q.lv === n ? 0 : n; $$('button', $('lvs')).forEach(x => x.setAttribute('aria-pressed', +x.dataset.l === Q.lv)); apply(); };
  $('q').oninput = e => { Q.q = e.target.value.trim().toLowerCase(); apply(); };
  cards.onclick = e => { const c = e.target.closest('.card'); if (c) select(c.dataset.id, null, true); };
  if (matchMedia('(hover:hover)').matches) { cards.addEventListener('pointerover', e => { const c = e.target.closest('.card'); if (c) fx.beam?.(c); }); cards.addEventListener('pointerleave', rest); }
}

// ── 控制
function controls() {
  $('speed').innerHTML = SPEEDS.map(([v, n]) => `<button data-v="${v}" aria-pressed="${v === S.rate}">${n}</button>`).join('');
  $('speed').onclick = e => { const b = e.target.closest('button'); if (!b) return; S.rate = +b.dataset.v; $$('button', $('speed')).forEach(x => x.setAttribute('aria-pressed', x === b)); if (!S.playing) toggle(); };
  const hand = () => { $('hand').textContent = S.flip ? '左手' : '右手'; $('hand').setAttribute('aria-pressed', S.flip); $('hand').setAttribute('aria-label', `目前示範${S.flip ? '左手' : '右手'}持拍，點一下切換`); $('gl').classList.toggle('flip', S.flip); $('film').classList.toggle('flip', S.flip); fx.fit?.(); };
  $('hand').onclick = () => { S.flip = !S.flip; store.set('hand', S.flip ? 'L' : 'R'); hand(); }; hand();
  $('prev').onclick = () => step(-1); $('next').onclick = () => step(1);
  $('dice').onclick = () => { let t; do t = TECHS[Math.floor(Math.random() * TECHS.length)]; while (t.id === S.id); select(t.id, $('dice')); if (!S.playing && !calm) toggle(); };
  $('scrub').oninput = e => { setPlay(false); S.hold = 0; S.t = stage.t0 + e.target.value / 1000 * (stage.t1 - stage.t0); S.dirty = true; };
  $('film').onclick = e => { const b = e.target.closest('button'); if (!b) return; setPlay(false); S.hold = 0; S.t = Math.max(stage.t0, S.ph[[...b.parentNode.children].indexOf(b)]); S.dirty = true; };
  addEventListener('keydown', e => { if (!stage || !S.visible || e.target.closest?.('input,button,a,[role=button]')) return; if (e.key === ' ') { e.preventDefault(); toggle(); } else if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1); });
  // 拖曳轉動視角
  const g = $('gl'); let d = null;
  g.onpointerdown = e => { d = { x: e.clientX, y: e.clientY, az: stage.orbit.az, el: stage.orbit.el }; g.setPointerCapture(e.pointerId); };
  g.onpointermove = e => { if (!d) return; stage.orbit.az = d.az - (e.clientX - d.x) * .45 * (S.flip ? -1 : 1); if (e.pointerType === 'mouse') stage.orbit.el = Math.max(-12, Math.min(70, d.el + (e.clientY - d.y) * .25)); S.dirty = true; };
  g.onpointerup = g.onpointercancel = () => { d = null; };
  g.ondblclick = () => { stage.orbit.az = stage.orbit.el = 0; S.dirty = true; };
}

// ── 啟動
library(); flightChart(select); footwork(); grips(); doubles(); controls();
const start = () => { const h = location.hash.slice(1); return byId[h] ? h : 'jump-smash'; };
select(start());
addEventListener('hashchange', () => { const h = location.hash.slice(1); if (byId[h] && h !== S.id) select(h, null, true); });

(async () => {
  let F = null;
  try { F = await import('./fx.js'); F.orb($('orb'), 64, 'weaving'); } catch (e) { console.warn('effects unavailable', e); }
  try {
    const { Stage } = await import('./stage.js');
    const phone = matchMedia('(max-width:760px)').matches;
    stage = await new Promise((ok, no) => { try { const s = new Stage($('gl'), { alpha: true, shadow: phone ? 1024 : 2048, onReady: () => ok(s) }); } catch (e) { no(e); } });
    stage.pip = { x: 0, y: 0, w: 0, k: 0 };
    stage.zoom = 1.1; stage.shift = .06; // 讓出下方字幕的位置
    window.__stage = stage; window.__S = S;
    const fit = () => { const r = $('viewport').getBoundingClientRect(); if (!r.width) return; { const w = Math.round(Math.min(r.width * .36, r.height * .34, 220)), pad = Math.round(Math.max(16, r.width * .024)), y = Math.round(r.height * .5 - w * .42), e = $('pip'), W = Math.round(r.width), right = stage.F && stage.F.kmh && stage.aside < 0 !== S.flip, v = $('views').getBoundingClientRect(), clash = right && v.width && y + w > v.bottom - r.top - 58, x = right ? W - w - (clash ? Math.round(r.right - v.right) + 64 : pad) : pad; stage.pip.w = w; stage.pip.y = y; stage.pip.x = S.flip ? W - x - w : x; Object.assign(e.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: w + 'px' }); } stage.resize(Math.round(r.width), Math.round(r.height), Math.min(devicePixelRatio || 1, phone ? 2 : 1.75)); S.dirty = true; mega(); };
    fx.fit = fit;
    if (F) {
      fx.play = F.playButton($('playBox'), toggle); F.orb($('diceOrb'), 20, 'solving');
      const big = matchMedia('(min-width:1040px)').matches; F.ring($('ring'), big ? 148 : 112, () => S.id && FLIGHTS[S.id].kmh ? Math.max(stage.power(S.t) * .9, S.t > 0 ? .75 * Math.exp(-S.t * 2.2) : .06) : 0);
      F.viewMenu($('views'), [['side', '側面'], ['back', '後方'], ['front', '正面'], ['top', '俯視'], ['close', '特寫'], ['ball', '跟球']], v => { stage.view = v; stage.orbit.az = stage.orbit.el = 0; S.dirty = true; });
      fx.beam = F.beam($('beam')); fx.mega = F.mega($('mega')); fx.wave = F.wave($('stage'), $('viewport'));
    } else { $('playBox').innerHTML = '<button class="play" aria-label="播放或暫停"><svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg></button>'; $('playBox').firstChild.onclick = toggle; }
    stage.load(S.id); S.ph = byId[S.id].ph.map(p => stage.phase(p[0])); S.t = calm ? 0 : Math.max(stage.t0, -1.1); ticks(byId[S.id]);
    new ResizeObserver(fit).observe($('viewport')); fit(); new ResizeObserver(rest).observe(cards); setTimeout(rest, 400);
    document.fonts?.ready.then(mega);
    new IntersectionObserver(es => { S.visible = es[0].isIntersecting; }, { threshold: .02 }).observe($('stage'));
    stage.render(); hud(); setTimeout(() => setPlay(S.playing), 60);
    requestAnimationFrame(frame); $('load').classList.add('off');
  } catch (e) { // 沒有 WebGL：改播預先輸出的影片
    console.warn('3D unavailable', e); $('load').classList.add('off'); $('deck').querySelector('.ctl').hidden = true; $('deck').querySelector('.scrub').hidden = true; $('ringBox').hidden = true; $('film').style.pointerEvents = 'none';
    const v = document.createElement('video'); Object.assign(v, { muted: true, loop: true, playsInline: true, autoplay: true }); v.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain'; $('viewport').append(v);
    const set = () => { v.src = `media/${S.id}.mp4`; v.play().catch(() => {}); $('capN').textContent = byId[S.id].ph[0][1]; $('capT').textContent = byId[S.id].ph[0][2]; }; set(); new MutationObserver(set).observe($('tName'), { childList: true, characterData: true, subtree: true });
  }
})();
