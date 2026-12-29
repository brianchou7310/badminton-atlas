// Libraries.dev 元件的掛載點。每個效果獨立 try/catch，裝置不支援時只會少掉裝飾，不影響教學內容。
import { h, createRoot, useState, useEffect, BorderBeam, ThinkingOrb, WaveController, MetalFx, MetalText, VoiceRing, Liquid } from '../vendor/libraries-dev.js';

const safe = (name, f) => { try { return f(); } catch (e) { console.warn('effect off:', name, e); return null; } };
const mount = (el, node) => safe(el.id, () => { const r = createRoot(el); r.render(node); return r; });

// Thinking orbs：載入畫面與「隨機一招」
export const orb = (el, size, state, speed = 1) => mount(el, h(ThinkingOrb, { size, state, speed, theme: 'dark', 'aria-hidden': true }));

// Liquid metal：招式大字，站在球員後面
export function mega(el) {
  let root = null, last = '';
  return (text, w, hgt) => {
    const n = [...text].length, size = Math.round(Math.min(w / n * .98, hgt * (w > hgt ? .36 : .46), 330)), key = text + size;
    if (key === last || !w) return; last = key;
    safe('metal text', () => { root ||= createRoot(el); root.render(h(MetalText, { key, font: `900 ${size}px "Noto Sans TC", "PingFang TC", sans-serif`, color: '#0f5a43', theme: 'dark', strength: 1, metalOpacity: .92, shaderScale: 1.5 }, text)); });
  };
}

// Liquid metal：播放鈕的金屬環
export function playButton(el, onClick) {
  let set;
  const I = { play: 'M7 4.5v15l13-7.5z', pause: 'M6 4.5h4.4v15H6zM13.6 4.5H18v15h-4.4z' };
  function P() {
    const [on, s] = useState(false); set = s;
    return h(MetalFx, { variant: 'circle', preset: 'chromatic', theme: 'dark', strength: 1 },
      h('button', { className: 'play', id: 'play', type: 'button', onClick, 'aria-label': on ? '暫停' : '播放' }, h('svg', { viewBox: '0 0 24 24', 'aria-hidden': true }, h('path', { d: on ? I.pause : I.play }))));
  }
  mount(el, h(P)); return v => set && set(v);
}

// Voice ring：以拍頭速度驅動的光環
export const ring = (el, size, level) => mount(el, h(VoiceRing, { size, state: 'speaking', theme: 'dark', level, sensitivity: 1, speed: 1 }));

// Gooey：鏡頭選單，像水滴一樣分開
export function viewMenu(el, items, onPick) {
  const pos = [[0, -58], [0, -116], [0, -174], [-57, -29], [-57, -87], [-57, -145]];
  let ext;
  function M() {
    const [open, setOpen] = useState(false), [cur, setCur] = useState(items[0][0]); ext = setCur;
    useEffect(() => { const f = e => { if (!el.contains(e.target)) setOpen(false); }, k = e => e.key === 'Escape' && setOpen(false); addEventListener('pointerdown', f); addEventListener('keydown', k); return () => { removeEventListener('pointerdown', f); removeEventListener('keydown', k); }; }, []);
    return h(Liquid, { blur: 9, contrast: 20, fill: '#f4f7f0', shadow: '0 6px 18px rgba(0,0,0,.35)', className: open ? 'open' : '', style: { position: 'absolute', inset: 0 } },
      ...items.map(([id, label], i) => h(Liquid.Item, { key: id, className: 'vi', x: open ? pos[i][0] : 0, y: open ? pos[i][1] : 0, transition: 'bouncy', delay: open ? i * 22 : 0 },
        h('button', { type: 'button', 'aria-pressed': cur === id, tabIndex: open ? 0 : -1, 'aria-hidden': !open, style: open ? null : { color: 'transparent' }, onClick: () => { setCur(id); setOpen(false); onPick(id); } }, label))),
      h(Liquid.Item, { key: 'main', className: 'vi', x: 0, y: 0 }, h('button', { type: 'button', id: 'viewBtn', 'aria-expanded': open, 'aria-label': '切換鏡頭', onClick: () => setOpen(!open) },
        h('svg', { viewBox: '0 0 24 24', 'aria-hidden': true }, h('path', { d: open ? 'M6 6l12 12M18 6 6 18' : 'M3 8.5h4l1.6-2.5h6.8L17 8.5h4v10H3zM12 16.6a3.4 3.4 0 1 0 0-6.8 3.4 3.4 0 0 0 0 6.8z' })))));
  }
  mount(el, h(M)); return v => ext && ext(v);
}

// Border beam：滑鼠移上去或輪到播放時才出現
export function beam(el) {
  let set;
  function B() { const [s, f] = useState(null); set = f; return s && h(BorderBeam, { size: 'md', colorVariant: 'sunset', theme: 'dark', duration: 3.2, strength: 1, borderRadius: 16 }, h('div', { style: { width: s.w, height: s.h, borderRadius: 16 } })); }
  mount(el, h(B));
  return card => {
    if (!card) return el.classList.remove('on');
    const r = card.getBoundingClientRect(); el.style.left = r.left + scrollX + 'px'; el.style.top = r.top + scrollY + 'px'; set && set({ w: r.width, h: r.height }); el.classList.add('on');
  };
}

// Distortion waves：換招時從按下的按鈕掃過整個舞台
export function wave(root, content) {
  return safe('wave', () => {
    const w = new WaveController(root, content, null);
    w.update({ type: 'center', palette: 'sunset', appearance: 'dark', live: false, prewarm: false, waveStyle: {} });
    return src => safe('wave run', () => w.play(src ? { source: src } : {}));
  });
}
