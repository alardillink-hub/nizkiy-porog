// Effects: scramble, glitch, censor
const CYR = 'абвгдежзийклмнопрстуфхцчшщъыьэюяё';
let effectsEnabled = true;
let glitchCanvas = null;
let glitchBuf = null;

function scrambleText(el, intensity, chance) {
  if (window.getSelection().toString()) return;
  // текст сейчас правят — буквы не подменяем, иначе правка смешается с подменой
  const ae = document.activeElement;
  if (el.isContentEditable && ae && ae.contains(el)) return;
  if (!el.dataset.orig) el.dataset.orig = el.textContent;
  const orig = el.dataset.orig;
  const chars = [...orig];
  const n = Math.round(chars.length * intensity / 100);
  for (let i = 0; i < n; i++) {
    if (Math.random() * 100 > chance) continue;
    const idx = Math.floor(Math.random() * chars.length);
    if (/[а-яёА-ЯЁa-zA-Z]/.test(chars[idx])) {
      const upper = chars[idx] === chars[idx].toUpperCase();
      const pool = /[а-яёА-ЯЁ]/.test(chars[idx]) ? CYR : 'abcdefghijklmnopqrstuvwxyz';
      let ch = pool[Math.floor(Math.random() * pool.length)];
      chars[idx] = upper ? ch.toUpperCase() : ch;
    }
  }
  el.textContent = chars.join('');
  clearTimeout(el._scrambleT);
  el._scrambleT = setTimeout(() => {
    if (!window.getSelection().toString()) el.textContent = el.dataset.orig;
  }, 150);
}
window.restoreScrambles = function () {
  document.querySelectorAll('[data-orig]').forEach(el => { el.textContent = el.dataset.orig; });
};
// Правка текста с «рандомизацией»: перед вводом возвращаем настоящие буквы, после ввода
// запоминаем новый текст как исходный. Иначе следующее восстановление стирает правку.
document.addEventListener('focusin', e => {
  const t = e.target;
  if (!t || !t.isContentEditable) return;
  t.querySelectorAll('[data-orig]').forEach(n => { clearTimeout(n._scrambleT); n.textContent = n.dataset.orig; });
}, true);
document.addEventListener('input', e => {
  const t = e.target;
  if (!t || !t.isContentEditable) return;
  const sel = window.getSelection();
  const at = sel && sel.rangeCount ? sel.getRangeAt(0).startContainer : null;
  t.querySelectorAll('[data-orig]').forEach(n => {
    if (at && !n.contains(at) && n.textContent !== n.dataset.orig) return; // чужой, ещё подменённый кусок не трогаем
    clearTimeout(n._scrambleT);
    n.dataset.orig = n.textContent;
  });
}, true);


function ensureGlitchCanvas() {
  if (glitchCanvas) return glitchCanvas;
  glitchCanvas = document.createElement('canvas');
  glitchCanvas.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:5;mix-blend-mode:screen;opacity:0;transition:opacity 0.3s;';
  glitchCanvas.width = window.innerWidth;
  glitchCanvas.height = window.innerHeight;
  document.body.appendChild(glitchCanvas);
  glitchBuf = document.createElement('canvas');
  glitchBuf.width = glitchCanvas.width;
  glitchBuf.height = glitchCanvas.height;
  return glitchCanvas;
}

function shiftChannels(src, dst, w, h, px) {
  const dx = Math.max(1, Math.round(px));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const xr = Math.min(w - 1, x + dx);
      const xb = Math.max(0, x - dx);
      const ir = (y * w + xr) * 4;
      const ib = (y * w + xb) * 4;
      dst[i] = src[ir];
      dst[i + 1] = src[i + 1];
      dst[i + 2] = src[ib + 2];
      dst[i + 3] = src[i + 3];
    }
  }
}

function waveRows(src, dst, w, h, amp, phase) {
  const a = Math.round(amp);
  for (let y = 0; y < h; y++) {
    const off = Math.round(Math.sin(y * 0.11 + phase) * a);
    for (let x = 0; x < w; x++) {
      const sx = Math.max(0, Math.min(w - 1, x + off));
      const s = (y * w + sx) * 4;
      const d = (y * w + x) * 4;
      dst[d] = src[s]; dst[d+1] = src[s+1]; dst[d+2] = src[s+2]; dst[d+3] = src[s+3];
    }
  }
}

function sliceBands(src, dst, w, h, amount) {
  dst.set(src);
  const band = 4 + Math.floor(Math.random() * 8);
  const max = Math.max(2, Math.round(w * 0.08 * amount));
  for (let y = 0; y < h; y += band) {
    if (Math.random() > 0.3 + amount * 0.4) continue;
    const shift = Math.floor(Math.random() * max) * (Math.random() > 0.5 ? 1 : -1);
    const end = Math.min(h, y + band);
    for (let yy = y; yy < end; yy++) {
      for (let x = 0; x < w; x++) {
        const sx = (x + shift + w) % w;
        const s = (yy * w + sx) * 4;
        const d = (yy * w + x) * 4;
        dst[d] = src[s]; dst[d+1] = src[s+1]; dst[d+2] = src[s+2]; dst[d+3] = src[s+3];
      }
    }
  }
}

function drawGlitch(intensity) {
  const c = ensureGlitchCanvas();
  const ctx = c.getContext('2d');
  const amt = intensity / 100;
  c.style.opacity = amt * 0.5;
  ctx.clearRect(0, 0, c.width, c.height);

  const bands = Math.floor(amt * 12);
  for (let i = 0; i < bands; i++) {
    const y = Math.random() * c.height;
    const h = 2 + Math.random() * 8;
    const shift = (Math.random() - 0.5) * amt * 40;
    ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,0,0,${0.15 * amt})` : `rgba(0,255,255,${0.1 * amt})`;
    ctx.fillRect(shift, y, c.width, h);
  }

  if (amt > 0.3) {
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < amt * 6; i++) {
      const x = Math.random() * c.width;
      ctx.fillStyle = `rgba(${Math.random()>0.5?255:0},0,${Math.random()>0.5?255:0},${0.08 * amt})`;
      ctx.fillRect(x, 0, 2 + Math.random() * 4, c.height);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
}

function syncFxBtn() {
  const btn = document.getElementById('fx-toggle');
  if (!btn) return;
  btn.classList.toggle('is-on', effectsEnabled);
  btn.setAttribute('aria-pressed', String(effectsEnabled));
  btn.setAttribute('aria-label', effectsEnabled ? 'эффекты в тексте: включены' : 'эффекты в тексте: выключены');
  btn.dataset.tip = effectsEnabled ? 'эффекты включены' : 'эффекты выключены';
}
syncFxBtn();
document.getElementById('fx-toggle')?.addEventListener('click', () => {
  effectsEnabled = !effectsEnabled;
  syncFxBtn();
  if (!effectsEnabled && glitchCanvas) glitchCanvas.style.opacity = '0';
  if (window.ImageFx) ImageFx.refreshAll();
});

startEffects();


// Full-screen glitch ported from elven_saga Glitchify (shift/wave/slice/sort/corrupt)
function fxIdx(x, y, w) { return (y * w + x) << 2; }
function fxShift(src, dst, w, h, px, blend) {
  const dx = Math.max(1, Math.round(px));
  const keep = 1 - blend;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = fxIdx(x, y, w);
      const xr = Math.min(w - 1, x + dx);
      const xb = Math.max(0, x - dx);
      const ir = fxIdx(xr, y, w);
      const ib = fxIdx(xb, y, w);
      dst[i] = (blend * src[ir] + keep * src[i] + 0.5) | 0;
      dst[i+1] = src[i+1];
      dst[i+2] = (blend * src[ib+2] + keep * src[i+2] + 0.5) | 0;
      dst[i+3] = src[i+3];
    }
  }
}
function fxWave(src, dst, w, h, amp, phase) {
  const a = Math.round(amp);
  for (let y = 0; y < h; y++) {
    const off = Math.round(Math.sin(y * 0.11 + phase) * a);
    for (let x = 0; x < w; x++) {
      const sx = Math.max(0, Math.min(w - 1, x + off));
      const s = fxIdx(sx, y, w), d = fxIdx(x, y, w);
      dst[d] = src[s]; dst[d+1] = src[s+1]; dst[d+2] = src[s+2]; dst[d+3] = src[s+3];
    }
  }
}
function fxSlice(src, dst, w, h, amount) {
  dst.set(src);
  const band = 4 + ((Math.random() * 10) | 0);
  const max = Math.max(2, Math.round(w * 0.12 * amount));
  for (let y = 0; y < h; y += band) {
    if (Math.random() > 0.25 + amount * 0.55) continue;
    const shift = ((Math.random() * max) | 0) * (Math.random() > 0.5 ? 1 : -1);
    const end = Math.min(h, y + band);
    for (let yy = y; yy < end; yy++) {
      for (let x = 0; x < w; x++) {
        const sx = (x + shift + w) % w;
        const s = fxIdx(sx, yy, w), d = fxIdx(x, yy, w);
        dst[d] = src[s]; dst[d+1] = src[s+1]; dst[d+2] = src[s+2]; dst[d+3] = src[s+3];
      }
    }
  }
}
function fxSort(src, dst, w, h, amount) {
  dst.set(src);
  const block = 12;
  const bag = new Uint32Array(block);
  for (let y = 0; y < h; y++) {
    if (Math.random() > amount * 0.45) continue;
    for (let x = 0; x < w; x += block) {
      const n = Math.min(block, w - x);
      for (let j = 0; j < n; j++) {
        const i = fxIdx(x + j, y, w);
        const lum = (src[i] * 3 + src[i+1] * 6 + src[i+2]) | 0;
        bag[j] = (lum << 24) | (src[i] << 16) | (src[i+1] << 8) | src[i+2];
      }
      for (let a = 1; a < n; a++) {
        const v = bag[a]; let b = a;
        while (b > 0 && bag[b-1] > v) { bag[b] = bag[b-1]; b--; }
        bag[b] = v;
      }
      for (let j = 0; j < n; j++) {
        const i = fxIdx(x + j, y, w);
        const px = bag[j];
        dst[i] = (px >> 16) & 255; dst[i+1] = (px >> 8) & 255; dst[i+2] = px & 255; dst[i+3] = 255;
      }
    }
  }
}
function fxCorrupt(src, dst, w, h, amount) {
  dst.set(src);
  const block = 8;
  for (let y = 0; y < h; y += block) {
    for (let x = 0; x < w; x += block) {
      if (Math.random() > amount * 0.12) continue;
      const mode = (Math.random() * 3) | 0;
      const x1 = Math.min(w, x + block), y1 = Math.min(h, y + block);
      for (let yy = y; yy < y1; yy++) {
        for (let xx = x; xx < x1; xx++) {
          const i = fxIdx(xx, yy, w);
          if (mode === 0) dst[i] = dst[i+1] = dst[i+2] = 0;
          else if (mode === 1) { dst[i] = 255 - dst[i]; dst[i+1] = 255 - dst[i+1]; dst[i+2] = 255 - dst[i+2]; }
          else {
            const j = fxIdx(Math.min(w - 1, xx + 6), yy, w);
            dst[i] = src[j]; dst[i+1] = src[j+1]; dst[i+2] = src[j+2];
          }
        }
      }
    }
  }
}

let fxCap = null, fxA = null, fxB = null;
function captureScene(w, h) {
  if (!fxCap) fxCap = document.createElement('canvas');
  if (fxCap.width !== w || fxCap.height !== h) { fxCap.width = w; fxCap.height = h; }
  const ctx = fxCap.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#0a0a0c';
  ctx.fillRect(0, 0, w, h);
  const page = document.querySelector('.scene-page.current');
  if (!page) return ctx.getImageData(0, 0, w, h);
  const pr = page.getBoundingClientRect();
  const scale = w / Math.max(1, pr.width);
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-pr.left, -pr.top);
  ctx.fillStyle = '#e8e4dc';
  ctx.font = '16px "IBM Plex Mono", ui-monospace, monospace';
  page.querySelectorAll('.action-line, .dialogue-line, .name, .scene-title, .fx-glitch, [data-glitch]').forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) return;
    const text = el.innerText || el.textContent || '';
    if (!text.trim()) return;
    ctx.fillStyle = el.classList.contains('dialogue-line') || el.classList.contains('name') ? '#d4af37' : '#e8e4dc';
    ctx.font = (el.classList.contains('scene-title') ? 'bold 18px' : '15px') + ' "IBM Plex Mono", monospace';
    ctx.fillText(text.slice(0, 120), r.left, r.top + 16);
  });
  ctx.restore();
  return ctx.getImageData(0, 0, w, h);
}

function drawRealGlitch(g) {
  const c = ensureGlitchCanvas();
  const w = c.width, h = c.height;
  if (!fxA || fxA.length !== w * h * 4) {
    fxA = new Uint8ClampedArray(w * h * 4);
    fxB = new Uint8ClampedArray(w * h * 4);
  }
  const shot = captureScene(w, h);
  const seed = (Date.now() / 140) | 0;
  let from = shot.data, to = fxA, tmp = fxB;
  const pass = (fn) => { fn(from, to); const n = to; to = from === shot.data ? tmp : from; from = n; };
  if (g.shift > 0.01) pass((s, d) => fxShift(s, d, w, h, g.shift * 16, 0.35 + g.shift * 0.5));
  if (g.wave > 0.01) pass((s, d) => fxWave(s, d, w, h, g.wave * 26, seed * 0.17));
  if (g.slice > 0.01) pass((s, d) => fxSlice(s, d, w, h, g.slice));
  if (g.sort > 0.01) pass((s, d) => fxSort(s, d, w, h, g.sort));
  if (g.rot > 0.01) pass((s, d) => fxCorrupt(s, d, w, h, g.rot));
  const ctx = c.getContext('2d');
  const out = ctx.createImageData(w, h);
  out.data.set(from);
  ctx.putImageData(out, 0, 0);
  c.style.opacity = String(Math.min(0.9, 0.3 + g.amt * 0.7));
  c.style.mixBlendMode = 'normal';
}


// ── Глитч текста ─────────────────────────────────────────
// Тот же Glitchify, что у картинок (js/imagefx.js), только кадр — это сами буквы:
// слово, строка или абзац, к которому применён эффект, рисуется в холст ровно там,
// где стоит на странице (по буквам, с его шрифтом и цветом), и над этим растром идут
// те же проходы: сдвиг каналов, волна, нарезка полос, сортировка, коррапт.
// Фон прозрачный, поэтому каналы расходятся у самих букв, а не у прямоугольника.
// Настоящий текст остаётся на месте (выделяется, ищется, читается вслух) — пока идёт
// глитч, его заливка прозрачная. Картинки этот код не трогает: их глитч — в imagefx.js.
const localGlitches = new Map();
const TG_OWN = '.fx-shake, .fx-scramble, .fx-censor, .fx-glitch, [data-shake], [data-scramble], [data-censor], [data-glitch]';
// Защита от «отпечатков» в браузере (Firefox, Brave, расширения) может отдавать пустой или зашумлённый холст:
// тогда глитч буквами не рисуем, текст остаётся обычным.
const TG_READBACK = (() => {
  try {
    const c = document.createElement('canvas'); c.width = c.height = 4;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.fillStyle = 'rgb(200,40,120)'; x.fillRect(0, 0, 2, 4);
    const d = x.getImageData(0, 0, 4, 4).data;
    return Math.abs(d[0] - 200) < 8 && Math.abs(d[1] - 40) < 8 && d[3] > 240 && d[11] < 8;
  } catch (e) { return false; }
})();
const TG_FRAME_MS = 120;
function lineBox(el) {
  return el.closest('.action-line, .dialogue-line, .name, .scene-title, .scene-inner, .credits-text, p') || el.parentElement || el;
}
function tgRnd(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function attachLocalGlitch(el, source) {
  // картинки обслуживает js/imagefx.js (Glitchify)
  const img = source instanceof HTMLImageElement ? source
    : (el.tagName === 'IMG' ? el : (el.classList?.contains('insert-wrap') ? el.querySelector('img') : null));
  if (img || el.classList?.contains('insert-wrap')) { if (img && window.ImageFx) ImageFx.sync(img); return; }
  if (localGlitches.has(el)) return;
  el.classList.remove('glx-live'); // класс мог попасть в сохранённый текст — без холста он только прячет буквы
  const canvas = document.createElement('canvas');
  canvas.className = 'local-glitch';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:absolute; left:0; top:0; pointer-events:none; z-index:2; user-select:none; opacity:0;';
  const host = lineBox(el);
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  host.appendChild(canvas);
  const st = { canvas, el, host, f: 0, vis: false, t: performance.now(), seed: 1, last: 0, base: null, bw: 0, bh: 0, dirty: true, on: false };
  localGlitches.set(el, st);
  const mark = () => { st.dirty = true; };
  // своя смена класса glx-live (эффект прячет настоящий текст) — не правка, растр не пересобираем
  const clsKey = () => (el.getAttribute('class') || '').split(/\s+/).filter(c => c && c !== 'glx-live').sort().join(' ');
  st.cls = clsKey();
  // внутри — слово со своим «живым» эффектом (дрожание, шифровка, свой глитч, цензура): оно рисуется само,
  // его покадровые перемены растр глитча не пересобирают
  const ownLive = n => { const e = n.nodeType === 1 ? n : n.parentElement; const o = e && e.closest(TG_OWN); return !!o && o !== el && el.contains(o); };
  st.mo = new MutationObserver(ms => {
    if (ms.every(m => m.target === canvas || (m.type === 'attributes' && m.attributeName === 'class' && m.target === el && clsKey() === st.cls)
      || (ownLive(m.target) && !(m.type === 'attributes' && m.attributeName === 'class')))) return;
    st.cls = clsKey();
    mark();
  });
  st.mo.observe(el, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(mark);
}
// Растр букв: каждый знак в своей точке, координаты — от левого верхнего угла элемента
function tgBuild(st) {
  const el = st.el;
  const live = el.classList.contains('glx-live');
  if (live) el.classList.remove('glx-live'); // читаем настоящие цвет и тень
  const rects = [...el.getClientRects()].filter(q => q.width || q.height);
  const r = el.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(2, Math.ceil(r.width)), h = Math.max(2, Math.ceil(r.height) + 4);
  const c = st.src || (st.src = document.createElement('canvas'));
  c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
  const cx = c.getContext('2d', { willReadFrequently: true });
  cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cx.clearRect(0, 0, w, h);
  cx.textBaseline = 'alphabetic';
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n; (n = walker.nextNode());) {
    const pe = n.parentElement;
    if (!pe || pe.closest('canvas, .footnote-mark, sup')) continue;
    const own = pe.closest(TG_OWN);
    if (own && own !== el && el.contains(own)) continue; // слово со своим живым эффектом рисуется само
    const cs = getComputedStyle(pe);
    cx.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    cx.fillStyle = cs.color;
    const sh = cs.textShadow && cs.textShadow !== 'none' ? cs.textShadow.match(/(rgba?\([^)]*\)|#\w+)\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px/) : null;
    cx.shadowColor = sh ? sh[1] : 'transparent'; cx.shadowBlur = sh ? +sh[4] * dpr : 0;
    const mt = cx.measureText('Йg');
    const asc = mt.fontBoundingBoxAscent || parseFloat(cs.fontSize) * 0.8;
    const desc = mt.fontBoundingBoxDescent || parseFloat(cs.fontSize) * 0.2;
    const d = n.data;
    for (let i = 0; i < d.length; i++) {
      const ch = d[i];
      if (/\s/.test(ch)) continue;
      // суррогатные пары (эмодзи) — одним знаком
      const len = (ch >= '\ud800' && ch <= '\udbff') ? 2 : 1;
      range.setStart(n, i); range.setEnd(n, i + len);
      const q = range.getBoundingClientRect();
      if (q.width) cx.fillText(d.substr(i, len), q.left - r.left, q.top - r.top + (q.height - asc - desc) / 2 + asc);
      i += len - 1;
    }
  }
  if (live) el.classList.add('glx-live');
  // предумноженные каналы: так сдвиг каналов честно смешивается на прозрачном фоне
  const im = cx.getImageData(0, 0, c.width, c.height).data;
  const base = new Float32Array(im.length);
  for (let i = 0; i < im.length; i += 4) {
    const a = im[i + 3] / 255;
    base[i] = im[i] * a; base[i + 1] = im[i + 1] * a; base[i + 2] = im[i + 2] * a; base[i + 3] = im[i + 3];
  }
  let ink = 0;
  for (let i = 3; i < im.length; i += 16) if (im[i] > 24 && ++ink > 8) break;
  st.ink = ink > 8 || !/\S/.test(el.textContent);
  st.base = base; st.bw = c.width; st.bh = c.height; st.dpr = dpr; st.cssW = w; st.cssH = h; st.rw = Math.ceil(r.width); st.rh = Math.ceil(r.height);
  st.lines = rects.length; st.dirty = false;
  st.bg = (() => { for (let n = el; n && n.nodeType === 1; n = n.parentElement) { const m = getComputedStyle(n).backgroundColor.match(/rgba?\(([^)]+)\)/); if (m) { const v = m[1].split(',').map(parseFloat); if (v.length < 4 || v[3] > 0.5) return v; } } return [17, 17, 19]; })();
}
// Проходы Glitchify над предумноженным RGBA (Float32Array), ширина W включает поля по бокам
function tgShift(s, d, W, H, dx, blend) {
  const k = 1 - blend;
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const i = (row + x) << 2, ir = (row + Math.min(W - 1, x + dx)) << 2, ib = (row + Math.max(0, x - dx)) << 2;
      const ar = blend * s[ir + 3] + k * s[i + 3], ab = blend * s[ib + 3] + k * s[i + 3];
      d[i] = blend * s[ir] + k * s[i]; d[i + 1] = s[i + 1]; d[i + 2] = blend * s[ib + 2] + k * s[i + 2];
      d[i + 3] = Math.max(ar, s[i + 3], ab);
    }
  }
}
function tgWave(s, d, W, H, amp, phase, dpr) {
  for (let y = 0; y < H; y++) {
    const off = Math.round(Math.sin(y / dpr * 0.11 + phase) * amp);
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const sx = x + off, di = (row + x) << 2;
      if (sx < 0 || sx >= W) { d[di] = d[di + 1] = d[di + 2] = d[di + 3] = 0; continue; }
      const si = (row + sx) << 2;
      d[di] = s[si]; d[di + 1] = s[si + 1]; d[di + 2] = s[si + 2]; d[di + 3] = s[si + 3];
    }
  }
}
function tgSlice(s, d, W, H, amount, rand, dpr, textW) {
  d.set(s);
  const band = Math.round((4 + ((rand() * 10) | 0)) * dpr);
  const max = Math.max(2 * dpr, Math.round(Math.max(textW, 160 * dpr) * 0.12 * amount));
  for (let y = 0; y < H; y += band) {
    if (rand() > 0.06 + amount * 0.74) continue; // на малой силе — редкие полосы, но не ноль
    const shift = ((rand() * max) | 0) * (rand() > 0.5 ? 1 : -1);
    const end = Math.min(H, y + band);
    for (let yy = y; yy < end; yy++) {
      const row = yy * W;
      for (let x = 0; x < W; x++) {
        const sx = x + shift, di = (row + x) << 2;
        if (sx < 0 || sx >= W) { d[di] = d[di + 1] = d[di + 2] = d[di + 3] = 0; continue; }
        const si = (row + sx) << 2;
        d[di] = s[si]; d[di + 1] = s[si + 1]; d[di + 2] = s[si + 2]; d[di + 3] = s[si + 3];
      }
    }
  }
}
function tgSort(s, d, W, H, amount, rand, dpr) {
  d.set(s);
  const block = Math.round(12 * dpr);
  const idx = new Array(block), key = new Float32Array(block), tmp = new Float32Array(block * 4);
  for (let y = 0; y < H; y++) {
    if (rand() > amount * 0.45 / dpr) continue;
    const row = y * W;
    for (let x = 0; x < W; x += block) {
      const n = Math.min(block, W - x);
      let any = false;
      for (let j = 0; j < n; j++) { const i = (row + x + j) << 2; key[j] = s[i] * 3 + s[i + 1] * 6 + s[i + 2]; idx[j] = j; if (s[i + 3]) any = true; }
      if (!any) continue;
      const sorted = idx.slice(0, n).sort((a, b) => key[a] - key[b]);
      for (let j = 0; j < n; j++) { const i = (row + x + sorted[j]) << 2; tmp[j * 4] = s[i]; tmp[j * 4 + 1] = s[i + 1]; tmp[j * 4 + 2] = s[i + 2]; tmp[j * 4 + 3] = s[i + 3]; }
      for (let j = 0; j < n; j++) { const i = (row + x + j) << 2; d[i] = tmp[j * 4]; d[i + 1] = tmp[j * 4 + 1]; d[i + 2] = tmp[j * 4 + 2]; d[i + 3] = tmp[j * 4 + 3]; }
    }
  }
}
function tgCorrupt(s, d, W, H, amount, rand, dpr, bg) {
  d.set(s);
  const block = Math.round(8 * dpr), off = Math.round(6 * dpr);
  for (let y = 0; y < H; y += block) {
    for (let x = 0; x < W; x += block) {
      if (rand() > amount * 0.12) continue;
      const mode = (rand() * 3) | 0;
      const x1 = Math.min(W, x + block), y1 = Math.min(H, y + block);
      // в блоке, где нет букв, «битый» кусок не нужен
      let has = false;
      for (let yy = y; yy < y1 && !has; yy++) for (let xx = x; xx < x1; xx++) if (s[((yy * W + xx) << 2) + 3] > 8) { has = true; break; }
      if (!has) continue;
      for (let yy = y; yy < y1; yy++) {
        for (let xx = x; xx < x1; xx++) {
          const i = (yy * W + xx) << 2;
          if (mode === 0) { d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0; }
          else if (mode === 1) {
            // как у картинки на тёмном фоне: инверсия буквы вместе с фоном под ней
            const a = s[i + 3] / 255;
            d[i] = 255 - (s[i] + bg[0] * (1 - a)); d[i + 1] = 255 - (s[i + 1] + bg[1] * (1 - a)); d[i + 2] = 255 - (s[i + 2] + bg[2] * (1 - a)); d[i + 3] = 255;
          } else {
            const j = (yy * W + Math.min(W - 1, xx + off)) << 2;
            d[i] = s[j]; d[i + 1] = s[j + 1]; d[i + 2] = s[j + 2]; d[i + 3] = s[j + 3];
          }
        }
      }
    }
  }
}
function tgRender(st, g) {
  const dpr = st.dpr;
  // поля по бокам: сдвинутые волной и нарезкой куски не обрезаются у края слова
  const M = Math.ceil(Math.min(48, 4 + Math.max(g.shift * g.amt * 16, g.wave * g.amt * 26, g.slice * g.amt * Math.max(st.cssW, 160) * 0.12)));
  const Wc = st.bw + Math.round(2 * M * dpr), H = st.bh;
  const N = Wc * H * 4;
  if (!st.A || st.A.length !== N) { st.A = new Float32Array(N); st.B = new Float32Array(N); st.S = new Float32Array(N); st.img = new ImageData(Wc, H); }
  // базовый растр — в середину широкого кадра
  const S = st.S; S.fill(0);
  const pad = Math.round(M * dpr);
  for (let y = 0; y < H; y++) S.set(st.base.subarray(y * st.bw * 4, (y + 1) * st.bw * 4), (y * Wc + pad) * 4);
  st.seed = (st.seed + 1) >>> 0;
  const rand = tgRnd(st.seed);
  let from = S, to = st.A;
  const pass = fn => { fn(from, to); const next = to; to = from === S ? st.B : from; from = next; };
  if (g.shift * g.amt > 0.003) pass((s, d) => tgShift(s, d, Wc, H, Math.max(1, Math.round(g.shift * g.amt * 16 * dpr)), 0.35 + g.shift * 0.55));
  if (g.wave * g.amt > 0.003) pass((s, d) => tgWave(s, d, Wc, H, Math.round(g.wave * g.amt * 26 * dpr), st.seed * 0.17, dpr));
  if (g.slice * g.amt > 0.003) pass((s, d) => tgSlice(s, d, Wc, H, g.slice * g.amt, rand, dpr, st.bw));
  if (g.sort * g.amt > 0.003) pass((s, d) => tgSort(s, d, Wc, H, g.sort * g.amt, rand, dpr));
  if (g.rot * g.amt > 0.003) pass((s, d) => tgCorrupt(s, d, Wc, H, g.rot * g.amt, rand, dpr, st.bg));
  const out = st.img.data;
  let ink = 0;
  for (let i = 0; i < N; i += 4) {
    const a = from[i + 3];
    if (a < 1) { out[i + 3] = 0; continue; }
    if (a > 24) ink++;
    const k = 255 / a;
    out[i] = from[i] * k; out[i + 1] = from[i + 1] * k; out[i + 2] = from[i + 2] * k; out[i + 3] = a;
  }
  const c = st.canvas;
  if (c.width !== Wc || c.height !== H) { c.width = Wc; c.height = H; }
  c.getContext('2d').putImageData(st.img, 0, 0);
  st.M = M;
  return ink > 8;
}
function tgParams(el) {
  const v = (k, dflt) => { const x = el.dataset[k]; return x === undefined || x === '' || isNaN(+x) ? dflt : +x; };
  return { amt: v('gAmt', 40) / 100, shift: v('gShift', 83) / 100, wave: v('gWave', 32) / 100, slice: v('gSlice', 20) / 100, sort: v('gSort', 11) / 100, rot: v('gRot', 0) / 100 };
}
function tgPaused(el) {
  // выделение или курсор редактора внутри — показываем настоящий текст
  const sel = window.getSelection();
  if (sel && sel.rangeCount) {
    if (!sel.isCollapsed && sel.containsNode(el, true)) return true;
    if (document.body.classList.contains('editor-mode') && el.contains(sel.anchorNode) && document.activeElement && document.activeElement.isContentEditable) return true;
  }
  return false;
}
function tickLocalGlitches() {
  const now = performance.now();
  localGlitches.forEach((st, el) => {
    if (!el.isConnected || !(el.dataset.glitch || el.classList.contains('fx-glitch'))) { window.dropLocalGlitch(el); return; }
    if (st.canvas.parentNode !== st.host || !st.host.contains(el)) { st.host = lineBox(el); if (getComputedStyle(st.host).position === 'static') st.host.style.position = 'relative'; st.host.appendChild(st.canvas); }
    const r = el.getBoundingClientRect();
    const inView = r.top < window.innerHeight && r.bottom > 0 && r.width > 1;
    const ramp = parseInt(el.dataset.gRamp) || 600;
    if (inView !== st.vis) { st.vis = inView; st.t = now - (inView ? 0 : 0); }
    const dt = now - st.t;
    st.f = inView ? Math.min(1, dt / Math.max(100, ramp)) : Math.max(0, 1 - dt / Math.max(100, ramp));
    const g = tgParams(el);
    g.amt *= st.f;
    if (!st.nextBurst) st.nextBurst = now + 800 + Math.random() * 2500;
    if (now > st.nextBurst) { st.burst = 3 + (Math.random() * 4 | 0); st.nextBurst = now + 1500 + Math.random() * 2500; }
    if (st.burst > 0) { st.burst--; g.amt = Math.min(Math.max(g.amt, 0.6), g.amt * 3 + 0.08); }
    const off = !effectsEnabled || st.f < 0.02 || g.amt <= 0.001 || tgPaused(el) || document.hidden;
    if (off) {
      if (st.on) { st.on = false; st.canvas.style.opacity = '0'; el.classList.remove('glx-live'); }
      return;
    }
    if (st.dirty || Math.abs(Math.ceil(r.width) - st.rw) > 1 || Math.abs(Math.ceil(r.height) - st.rh) > 1 || el.getClientRects().length !== st.lines || (!st.ink && now > (st.retry || 0))) {
      try { tgBuild(st); } catch (e) { st.base = null; el.classList.remove('glx-live'); }
      if (!st.ink) st.retry = now + 1500;
    }
    // растр не получился (браузер не дал прочитать холст, шрифт не успел, текст вне вёрстки) —
    // показываем настоящий текст без эффекта, а не пустое место
    const hide = () => { if (st.on) { st.on = false; st.canvas.style.opacity = '0'; } el.classList.remove('glx-live'); };
    if (!st.base || !st.ink || !TG_READBACK) { hide(); return; }
    let drawn = false;
    try { drawn = tgRender(st, g); } catch (e) { drawn = false; }
    if (!drawn) { hide(); return; }
    const hr = st.host.getBoundingClientRect();
    const c = st.canvas;
    c.style.left = (r.left - hr.left - st.M - st.host.clientLeft) + 'px';
    c.style.top = (r.top - hr.top - st.host.clientTop) + 'px';
    c.style.width = (c.width / st.dpr) + 'px';
    c.style.height = (c.height / st.dpr) + 'px';
    if (!st.on) { st.on = true; c.style.opacity = '1'; el.classList.add('glx-live'); }
  });
}

window.attachLocalGlitch = attachLocalGlitch;
window.dropLocalGlitch = el => { const st = localGlitches.get(el); if (st) { st.mo && st.mo.disconnect(); st.canvas.remove(); el.classList.remove('glx-live'); localGlitches.delete(el); } };
window.localGlitchCanvas = el => localGlitches.get(el)?.canvas || null;


// Censor: настоящая пиксельная мозаика. Текст рисуется в скрытый холст,
// уменьшается до сетки блоков (каждый блок — средний цвет букв и фона) и
// растягивается без сглаживания. Возле курсора мозаика ступенчато мельчает
// (блок → 1/2 → 1/4) и растворяется, открывая настоящий текст под ней.
const censorState = new Map();
function censorBg(el) {
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    const c = getComputedStyle(n).backgroundColor;
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (m) { const v = m[1].split(',').map(parseFloat); if (v.length < 4 || v[3] > 0.5) return c; }
  }
  return getComputedStyle(document.body).backgroundColor || '#111';
}
function setupCensor(el) {
  if (censorState.has(el) || el.tagName === 'IMG' || el.querySelector('img')) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'censor-layer';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:absolute; left:0; top:0; width:100%; height:100%; pointer-events:none; z-index:3;';
  if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
  el.style.display = 'inline-block';
  el.appendChild(canvas);
  const st = { canvas, el, size: 6, w: 0, h: 0, dpr: 1, cols: 0, rows: 0, rev: null, mips: [], mx: -1e4, my: -1e4, hover: false, raf: 0, seed: [] };
  censorState.set(el, st);
  censorBuild(st);
  const move = e => {
    const r = el.getBoundingClientRect();
    st.mx = e.clientX - r.left; st.my = e.clientY - r.top; st.hover = true; censorKick(st);
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerenter', e => { censorBuild(st); move(e); });
  el.addEventListener('pointerleave', () => { st.hover = false; censorKick(st); });
  let t = 0;
  const rebuild = () => { clearTimeout(t); t = setTimeout(() => censorBuild(st), 60); };
  new ResizeObserver(rebuild).observe(el);
  new MutationObserver(ms => { if (ms.some(m => m.target !== canvas && !(m.addedNodes[0] === canvas))) rebuild(); })
    .observe(el, { childList: true, characterData: true, subtree: true });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(rebuild);
}
function censorBuild(st) {
  const el = st.el, r = el.getBoundingClientRect();
  const w = Math.max(2, Math.ceil(r.width)), h = Math.max(2, Math.ceil(r.height));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const size = Math.max(2, parseInt(el.dataset.censor) || 6);
  st.w = w; st.h = h; st.dpr = dpr; st.size = size;
  st.canvas.width = Math.round(w * dpr); st.canvas.height = Math.round(h * dpr);
  // 1. Текст в полном разрешении: каждое слово в том месте, где оно стоит на странице
  const src = document.createElement('canvas');
  src.width = w; src.height = h;
  const sx = src.getContext('2d');
  const bg = censorBg(el);
  sx.fillStyle = bg; sx.fillRect(0, 0, w, h);
  sx.textBaseline = 'alphabetic';
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n; (n = walker.nextNode());) {
    const cs = getComputedStyle(n.parentElement);
    sx.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    sx.fillStyle = cs.color;
    const fs = parseFloat(cs.fontSize) || 16;
    const re = /\S+/g; let m;
    while ((m = re.exec(n.data))) {
      range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length);
      const rr = range.getBoundingClientRect();
      if (!rr.width) continue;
      const base = rr.top - r.top + (rr.height + fs * 0.7) / 2;
      sx.fillText(m[0], rr.left - r.left, base, rr.width + 1);
    }
  }
  // 2. Уровни мозаики: блок, половина, четверть
  st.mips = [size, size / 2, size / 4].map(s => {
    const cs = Math.max(1, s);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w / cs)); c.height = Math.max(1, Math.ceil(h / cs));
    const cx = c.getContext('2d');
    cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
    cx.drawImage(src, 0, 0, c.width * cs, c.height * cs, 0, 0, c.width, c.height);
    return { c, s: cs };
  });
  st.cols = Math.ceil(w / size); st.rows = Math.ceil(h / size);
  const n = st.cols * st.rows;
  if (!st.rev || st.rev.length !== n) { st.rev = new Float32Array(n); st.seed = Array.from({ length: n }, () => Math.random()); }
  st.bg = bg;
  censorDraw(st);
}
function censorDraw(st) {
  const ctx = st.canvas.getContext('2d');
  const { size, cols, rows, rev, dpr } = st;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, st.w, st.h);
  ctx.imageSmoothingEnabled = false;
  const m0 = st.mips[0];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const k = j * cols + i, v = rev[k], x = i * size, y = j * size;
    if (v >= 0.98) continue;
    // уровень мозаики по степени раскрытия; у каждого блока свой порог — края рваные
    const t = Math.min(1, v + (st.seed[k] - 0.5) * 0.25 * (v > 0.02 ? 1 : 0));
    const lv = t < 0.3 ? 0 : t < 0.6 ? 1 : 2;
    const mp = st.mips[lv] || m0, s = mp.s;
    ctx.globalAlpha = t < 0.8 ? 1 : Math.max(0, 1 - (t - 0.8) / 0.18);
    // блок «перестраивается»: в переходе чуть сдвигается
    const jx = lv ? (st.seed[k] - 0.5) * v * size * 0.5 : 0;
    ctx.drawImage(mp.c, x / s, y / s, size / s, size / s, x + jx, y, size, size);
  }
  ctx.globalAlpha = 1;
}
function censorKick(st) {
  if (st.raf) return;
  const step = () => {
    st.raf = 0;
    if (!st.el.isConnected) return;
    const { size, cols, rows, rev } = st;
    const R = Math.max(size * 4, 36);
    let busy = false;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      let target = 0;
      if (st.hover) {
        const d = Math.hypot(i * size + size / 2 - st.mx, (j * size + size / 2 - st.my) * 1.3);
        target = d < R * 0.45 ? 1 : d < R ? 1 - (d - R * 0.45) / (R * 0.55) : 0;
      }
      const cur = rev[k];
      const nv = cur + (target - cur) * (target > cur ? 0.28 : 0.09);
      rev[k] = Math.abs(nv - target) < 0.004 ? target : nv;
      if (rev[k] !== target) busy = true;
    }
    censorDraw(st);
    if (busy) st.raf = requestAnimationFrame(step);
  };
  st.raf = requestAnimationFrame(step);
}
function tickCensor() {
  censorState.forEach((st, el) => { if (!el.isConnected) { st.canvas.remove(); censorState.delete(el); } });
}
function initCensors() {
  document.querySelectorAll('[data-censor]').forEach(setupCensor);
}
window.initCensors = initCensors;
window.refreshCensor = el => { const st = censorState.get(el); if (st) censorBuild(st); };
window.dropCensor = el => { const st = censorState.get(el); if (st) { cancelAnimationFrame(st.raf); st.canvas.remove(); censorState.delete(el); } };
window.censorCanvas = el => censorState.get(el)?.canvas || null;
new MutationObserver(() => setTimeout(() => censorState.forEach(censorBuild), 400))
  .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

// Шлейф дрожания: слово оставляет за собой 2–4 бледнеющие копии в прошлых положениях.
// Копии — это тени текста со сдвигом «прошлое место − нынешнее»; тени свечения сохраняются.
const TRAIL_ALPHA = [0.42, 0.26, 0.15, 0.08];
// тени шлейфа узнаются по своим прозрачностям — так их не тащит в сохранённый текст и не копит
// (браузер переписывает тени по-своему: «rgba(…) 1px 2px 0px» — узнаём оба порядка)
const TRAIL_ONE = /^\s*(?:-?[\d.]+px\s+-?[\d.]+px\s+0(?:px)?\s+rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\.(?:42|26|15|08)\s*\)|rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\.(?:42|26|15|08)\s*\)\s+-?[\d.]+px\s+-?[\d.]+px\s+0(?:px)?)\s*$/;
function stripTrail(sh) {
  // тени делим по запятым верхнего уровня (внутри rgba тоже запятые)
  const parts = [], s = String(sh || '');
  let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && !depth) { parts.push(cur); cur = ''; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  return parts.filter(p => p.trim() && !TRAIL_ONE.test(p)).map(p => p.trim()).join(', ');
}
window.stripTrail = stripTrail;
function shakeTrail(el, x, y) {
  const n = el.dataset.shakeTrail === undefined || el.dataset.shakeTrail === '' ? 3 : Math.max(0, Math.min(4, parseInt(el.dataset.shakeTrail) || 0));
  const base = stripTrail(el.style.textShadow);
  const hist = el._trail || (el._trail = []);
  if (x === null) { // стоит на месте: самая старая копия гаснет
    if (!hist.length) return;
    hist.pop();
    x = el._pos ? el._pos[0] : 0; y = el._pos ? el._pos[1] : 0;
    const parts = hist.slice(1).map((p, i) => (p[0] - x).toFixed(2) + 'px ' + (p[1] - y).toFixed(2) + 'px 0 rgba(' + el._trailRgb + ',' + TRAIL_ALPHA[i] + ')');
    el.style.textShadow = [base].concat(parts).filter(Boolean).join(', ');
    return;
  }
  el._pos = [x, y];
  if (!n || !effectsEnabled || el.classList.contains('glx-live')) {
    hist.length = 0;
    if (el.style.textShadow !== base) el.style.textShadow = base;
    return;
  }
  if (!el._trailRgb || el._trailRgbAt !== (el.style.color || '')) {
    const m = getComputedStyle(el).color.match(/\d+(\.\d+)?/g) || [200, 200, 200];
    el._trailRgb = m.slice(0, 3).join(','); el._trailRgbAt = el.style.color || '';
  }
  const parts = hist.slice(0, n).map((p, i) => (p[0] - x).toFixed(2) + 'px ' + (p[1] - y).toFixed(2) + 'px 0 rgba(' + el._trailRgb + ',' + TRAIL_ALPHA[i] + ')');
  hist.unshift([x, y]);
  hist.length = Math.min(hist.length, n + 1);
  el.style.textShadow = [base].concat(parts).filter(Boolean).join(', ');
}

function startEffects() {
  if (window._fxInterval) clearInterval(window._fxInterval);
  window._fxInterval = setInterval(() => {
    // под открытой доской текста не видно — эффекты стоят и не отнимают кадры у доски
    if (document.documentElement.classList.contains('board-open') || document.hidden) return;
    tickLocalGlitches();
    tickCensor();
    document.querySelectorAll('[data-shake]').forEach(el => {
      const amp = parseFloat(el.dataset.shakeAmp) || 2;
      const speed = parseFloat(el.dataset.shakeSpeed) || 8;
      if (Math.random() > speed / 20) { shakeTrail(el, null); return; } // стоит — шлейф тает
      const j = amp * (0.4 + Math.random() * 0.6);
      const x = (Math.random() - 0.5) * 2 * j;
      const y = (Math.random() - 0.5) * 2 * j;
      el.style.transform = 'translate(' + x.toFixed(2) + 'px,' + y.toFixed(2) + 'px)';
      shakeTrail(el, x, y);
    });
    if (!effectsEnabled) return;
    document.querySelectorAll('[data-scramble]').forEach(el => {
      const intensity = parseInt(el.dataset.scramble) || 0;
      const chance = parseInt(el.dataset.chance) || 30;
      if (intensity > 0 && el.getBoundingClientRect().top < window.innerHeight && el.getBoundingClientRect().bottom > 0) {
        scrambleText(el, intensity, chance);
      }
    });
    const glitchEls = document.querySelectorAll('[data-glitch]');
    if (glitchEls.length) {
      const now = performance.now();
      let best = null, bestF = 0;
      glitchEls.forEach(el => {
        const r = el.getBoundingClientRect();
        const inView = r.top < window.innerHeight && r.bottom > 0 && r.width > 0;
        const ramp = parseInt(el.dataset.gRamp) || 600;
        if (!el._fx) el._fx = { vis: false, t: now, f: 0 };
        const st = el._fx;
        if (inView !== st.vis) { st.vis = inView; st.t = now; }
        const dt = now - st.t;
        const target = inView ? 1 : 0;
        const start = inView ? 0 : 1;
        st.f = start + (target - start) * Math.min(1, dt / ramp);
        if (st.f > bestF) { bestF = st.f; best = el; }
      });
      if (false && best && bestF > 0.01) { // full-screen disabled, local only
        const g = {
          amt: (parseInt(best.dataset.gAmt) || 14) / 100 * bestF,
          shift: (parseInt(best.dataset.gShift) || 83) / 100 * bestF,
          wave: (parseInt(best.dataset.gWave) || 32) / 100 * bestF,
          slice: (parseInt(best.dataset.gSlice) || 4) / 100 * bestF,
          sort: (parseInt(best.dataset.gSort) || 11) / 100 * bestF,
          rot: (parseInt(best.dataset.gRot) || 0) / 100 * bestF
        };
        drawRealGlitch(g);
      } else if (glitchCanvas) { glitchCanvas.style.opacity = '0'; glitchCanvas.style.display = 'none'; }
    } else if (glitchCanvas) {
      glitchCanvas.style.opacity = '0';
    }
  }, 120);
}

// Editor-mode marking for effect spans
window.markEffectSpans = function markEffectSpans() {
  document.querySelectorAll('.fx-scramble, .fx-glitch, .fx-censor, .fx-bloom, .fx-amber, .fx-shake, [data-scramble], [data-glitch], [data-censor], [data-bloom], [data-amber], [data-shake]').forEach(el => {
    if (el.tagName === 'IMG' || el.classList.contains('insert-wrap')) return; // у картинок своя карточка эффектов
    const parts = [];
    if (el.dataset.scramble) parts.push('рандомизация ' + el.dataset.scramble + '%');
    if (el.dataset.glitch) parts.push('глитч ' + (el.dataset.glitchInt || '') + '%');
    if (el.dataset.censor) parts.push('цензура ' + el.dataset.censor + 'px');
    if (el.dataset.bloom) parts.push('бирюза');
    if (el.dataset.amber) parts.push('жёлтый');
    if (el.dataset.shake) parts.push('дрожание');
    el.dataset.fxTip = parts.join(', ') || 'эффект';
    el.classList.add('has-fx');
    window.fxApplyOrder?.(el);
  });
}

document.addEventListener('mouseover', e => {
  const tipNow = document.getElementById('fx-tip');
  if (!document.body.classList.contains('editor-mode')) { if (tipNow) tipNow.style.display = 'none'; return; }
  const el = e.target.closest('.has-fx');
  if (!el || el.tagName === 'IMG' || !el.closest('#scene-container, #title-screen')) return;
  let tip = document.getElementById('fx-tip');
  if (!tip) {
    tip = document.createElement('div');
    tip.id = 'fx-tip';
    tip.style.cssText = 'position:fixed; z-index:90; background:#1a1a1e; color:#d4af37; font-size:0.72rem; padding:0.25rem 0.45rem; border-radius:3px; border:1px solid #333; pointer-events:none; white-space:nowrap;';
    document.body.appendChild(tip);
  }
  tip.textContent = el.dataset.fxTip || 'эффект';
  const r = el.getBoundingClientRect();
  tip.style.left = Math.max(8, r.left) + 'px';
  tip.style.top = (r.top - 22) + 'px';
  tip.style.display = 'block';
});
document.addEventListener('mouseout', e => {
  const tip = document.getElementById('fx-tip');
  if (tip && !e.relatedTarget?.closest?.('.has-fx')) tip.style.display = 'none';
});

// Re-mark when editor toggles or effects applied
const _origStart = startEffects;
window.startEffects = function() { _origStart(); markEffectSpans(); };
markEffectSpans();

document.addEventListener('mousedown', e => {
  if (!document.body.classList.contains('editor-mode')) return;
  if (!e.altKey) return;
  const el = e.target.closest('.has-fx, .fx-scramble, .fx-glitch, .fx-censor, .fx-bloom, .fx-amber, .fx-shake, [data-glitch], [data-bloom], [data-amber], [data-shake], [data-scramble], [data-censor]');
  if (!el || el.tagName === 'IMG' || el.classList.contains('insert-wrap') || !el.closest('#scene-container, #title-screen')) return;
  e.preventDefault();
  e.stopPropagation();
  if (window.fxUnwrapAll) { window.fxUnwrapAll(el); return; }
  const parent = el.parentNode;
  if (!parent) return;
  while (el.firstChild) parent.insertBefore(el.firstChild, el);
  parent.removeChild(el);
}, true);
