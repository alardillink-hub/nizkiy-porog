// Effects: scramble, glitch, censor
const CYR = 'абвгдежзийклмнопрстуфхцчшщъыьэюяё';
let effectsEnabled = true;
let glitchCanvas = null;
let glitchBuf = null;

function scrambleText(el, intensity, chance) {
  if (window.getSelection().toString()) return;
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

(function initFxBtn() {
  const btn = document.getElementById('fx-toggle');
  if (btn) { btn.style.color = '#d4af37'; btn.title = 'эффекты включены'; }
})();
document.getElementById('fx-toggle')?.addEventListener('click', () => {
  effectsEnabled = !effectsEnabled;
  const btn = document.getElementById('fx-toggle');
  btn.style.color = effectsEnabled ? '#d4af37' : '#555';
  btn.title = effectsEnabled ? 'эффекты включены' : 'эффекты выключены';
  btn.setAttribute('aria-label', btn.title);
  if (!effectsEnabled && glitchCanvas) glitchCanvas.style.opacity = '0';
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


// Local glitch: canvas over a specific element (image or text span)
const localGlitches = new Map();
function lineBox(el) {
  return el.closest('.action-line, .dialogue-line, .name, .scene-title, .scene-inner, p') || el.parentElement || el;
}
function attachLocalGlitch(el, source) {
  if (localGlitches.has(el)) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'local-glitch';
  canvas.style.cssText = 'position:absolute; top:0; pointer-events:none; z-index:2; user-select:none;';
  const isImg = source instanceof HTMLImageElement || el.classList?.contains('insert-wrap');
  const host = isImg ? el : lineBox(el);
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  host.appendChild(canvas);
  const state = { canvas, source: source || el, el, host, isImg, f: 0, vis: false, t: 0 };
  localGlitches.set(el, state);
}

function tickLocalGlitches() {
  const now = performance.now();
  localGlitches.forEach((st, el) => {
    if (!el.isConnected) { st.canvas.remove(); localGlitches.delete(el); return; }
    const host = st.host || el;
    const r = host.getBoundingClientRect();
    const inView = r.top < window.innerHeight && r.bottom > 0 && r.width > 2;
    const ramp = parseInt(el.dataset.gRamp) || 600;
    if (inView !== st.vis) { st.vis = inView; st.t = now; }
    const dt = now - st.t;
    const target = inView ? 1 : 0;
    const start = inView ? 0 : 1;
    st.f = start + (target - start) * Math.min(1, dt / Math.max(100, ramp));
    if (st.f < 0.02) { st.canvas.style.opacity = '0'; return; }
    const w = Math.max(2, Math.round(r.width));
    const h = Math.max(2, Math.round(r.height));
    if (st.canvas.width !== w || st.canvas.height !== h) {
      st.canvas.width = w; st.canvas.height = h;
    }
    st.canvas.style.left = '0';
    st.canvas.style.width = w + 'px';
    st.canvas.style.height = h + 'px';
    const ctx = st.canvas.getContext('2d', { willReadFrequently: true });
    ctx.clearRect(0, 0, w, h);
    try {
      if (!st.isImg) {
        const amt = (parseInt(el.dataset.gAmt) || 0) / 100 * st.f;
        const slice = (parseInt(el.dataset.gSlice) || 0) / 100;
        const shift = (parseInt(el.dataset.gShift) || 0) / 100;
        const wave = (parseInt(el.dataset.gWave) || 0) / 100;
        const sort = (parseInt(el.dataset.gSort) || 0) / 100;
        const rot = (parseInt(el.dataset.gRot) || 0) / 100;
        if (amt < 0.01) { st.canvas.style.opacity = '0'; return; }
        // нарезка полос — только если slice > 0
        if (slice > 0.01) {
          const bands = Math.max(1, Math.round(slice * 8));
          for (let i = 0; i < bands; i++) {
            const y = Math.random() * h;
            const bh = 1 + slice * 4;
            const a = 0.25 * amt * slice;
            ctx.fillStyle = Math.random() > 0.5
              ? 'rgba(255,40,40,' + a + ')'
              : 'rgba(40,220,255,' + a + ')';
            ctx.fillRect(0, y, w, bh);
          }
        }
        // сдвиг каналов
        if (shift > 0.01) {
          ctx.fillStyle = 'rgba(255,40,40,' + (0.35 * amt * shift) + ')';
          ctx.fillRect(shift * 6, 0, w, h);
          ctx.fillStyle = 'rgba(40,220,255,' + (0.3 * amt * shift) + ')';
          ctx.fillRect(-shift * 6, 0, w, h);
        }
        // волна / смаз
        if (wave > 0.01) {
          const rows = Math.round(4 + wave * 10);
          for (let i = 0; i < rows; i++) {
            const y = (i / rows) * h;
            const off = Math.sin(now * 0.004 + i) * wave * 12 * amt;
            ctx.fillStyle = 'rgba(255,255,255,' + (0.08 * amt * wave) + ')';
            ctx.fillRect(off, y, w, 2);
          }
        }
        // сортировка — вертикальные сдвиги полос
        if (sort > 0.02) {
          const n = Math.round(sort * 6);
          for (let i = 0; i < n; i++) {
            const y = Math.random() * h;
            ctx.fillStyle = 'rgba(200,200,220,' + (0.2 * amt * sort) + ')';
            ctx.fillRect(0, y, w * sort, 1);
          }
        }
        // коррапт
        if (rot > 0.02) {
          const dots = Math.round(rot * 30 * amt);
          for (let i = 0; i < dots; i++) {
            ctx.fillStyle = 'rgba(255,255,255,' + (0.3 * rot) + ')';
            ctx.fillRect(Math.random() * w, Math.random() * h, 2, 1);
          }
        }
        st.canvas.style.opacity = String(Math.min(1, 0.3 + amt));
        return;
      }
      if (st.source instanceof HTMLImageElement && st.source.complete && st.source.naturalWidth) {
        ctx.drawImage(st.source, 0, 0, w, h);
      } else if (false) {
        ctx.clearRect(0, 0, w, h);
        const cs = getComputedStyle(el);
        ctx.fillStyle = cs.color || '#e8e4dc';
        ctx.font = cs.font || '15px monospace';
        const text = el.innerText || '';
        const pad = 2;
        const maxW = w - pad * 2;
        const lineH = parseInt(cs.lineHeight) || 22;
        const words = text.split(/(\s+)/);
        let line = '', y = lineH;
        for (const word of words) {
          const test = line + word;
          if (ctx.measureText(test).width > maxW && line) {
            ctx.fillText(line, pad, y);
            line = word.trimStart();
            y += lineH;
            if (y > h) break;
          } else line = test;
        }
        if (line && y <= h) ctx.fillText(line, pad, y);
      }
      const shot = ctx.getImageData(0, 0, w, h);
      const f = st.f;
      const g = {
        shift: (parseInt(el.dataset.gShift) || 83) / 100 * f,
        wave: (parseInt(el.dataset.gWave) || 32) / 100 * f,
        slice: (parseInt(el.dataset.gSlice) || 4) / 100 * f,
        sort: (parseInt(el.dataset.gSort) || 11) / 100 * f,
        rot: (parseInt(el.dataset.gRot) || 0) / 100 * f,
        amt: (parseInt(el.dataset.gAmt) || 14) / 100 * f
      };
      const a = new Uint8ClampedArray(shot.data);
      const b = new Uint8ClampedArray(shot.data.length);
      let from = shot.data, to = a, tmp = b;
      const pass = (fn) => { fn(from, to); const n = to; to = from === shot.data ? tmp : from; from = n; };
      if (g.shift > 0.01) pass((s, d) => fxShift(s, d, w, h, g.shift * 12, 0.4));
      if (g.wave > 0.01) pass((s, d) => fxWave(s, d, w, h, g.wave * 16, now * 0.002));
      if (g.slice > 0.01) pass((s, d) => fxSlice(s, d, w, h, g.slice));
      if (g.sort > 0.02) pass((s, d) => fxSort(s, d, w, h, g.sort));
      if (g.rot > 0.02) pass((s, d) => fxCorrupt(s, d, w, h, g.rot));
      shot.data.set(from);
      ctx.putImageData(shot, 0, 0);
      st.canvas.style.opacity = String(Math.min(0.95, 0.4 + g.amt));
    } catch (e) {}
  });
}
window.attachLocalGlitch = attachLocalGlitch;


// Censor: pixel blocks that scatter away under the cursor
const censorState = new Map();
function setupCensor(el) {
  if (censorState.has(el)) return;
  const size = parseInt(el.dataset.censor) || 6;
  const canvas = document.createElement('canvas');
  canvas.className = 'censor-layer';
  canvas.style.cssText = 'position:absolute; inset:0; width:100%; height:100%; pointer-events:none; z-index:3;';
  if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
  el.style.display = 'inline-block';
  el.appendChild(canvas);
  const blocks = [];
  const st = { canvas, blocks, size, mx: -999, my: -999, hover: false };
  censorState.set(el, st);
  function layout() {
    const r = el.getBoundingClientRect();
    const w = Math.max(2, Math.round(r.width));
    const h = Math.max(2, Math.round(r.height));
    canvas.width = w; canvas.height = h;
    st.blocks = [];
    const s = st.size;
    for (let y = 0; y < h; y += s) {
      for (let x = 0; x < w; x += s) {
        st.blocks.push({
          x, y, hx: x, hy: y,
          ox: 0, oy: 0, tx: 0, ty: 0, op: 1,
          c: Math.random() > 0.5 ? '#1a1a1e' : '#2a2a30'
        });
      }
    }
  }
  layout();
  el.addEventListener('mousemove', e => {
    const r = el.getBoundingClientRect();
    st.mx = e.clientX - r.left;
    st.my = e.clientY - r.top;
    st.hover = true;
    const rad = st.size * 3.5;
    st.blocks.forEach(b => {
      const dx = (b.hx + st.size / 2) - st.mx;
      const dy = (b.hy + st.size / 2) - st.my;
      const d = Math.hypot(dx, dy);
      if (d < rad) {
        const push = (1 - d / rad) * st.size * 4;
        const ang = Math.atan2(dy, dx) + (Math.random() - 0.5) * 0.8;
        b.tx = Math.cos(ang) * push;
        b.ty = Math.sin(ang) * push;
        b.op = d / rad * 0.3;
      } else {
        b.tx = 0; b.ty = 0; b.op = 1;
      }
    });
  });
  el.addEventListener('mouseleave', () => {
    st.hover = false;
    st.blocks.forEach(b => { b.tx = 0; b.ty = 0; b.op = 1; });
  });
  new ResizeObserver(layout).observe(el);
}
function tickCensor() {
  censorState.forEach((st, el) => {
    if (!el.isConnected) { st.canvas.remove(); censorState.delete(el); return; }
    const ctx = st.canvas.getContext('2d');
    ctx.clearRect(0, 0, st.canvas.width, st.canvas.height);
    st.blocks.forEach(b => {
      b.ox += (b.tx - b.ox) * 0.35;
      b.oy += (b.ty - b.oy) * 0.35;
      ctx.globalAlpha = b.op;
      ctx.fillStyle = b.c;
      ctx.fillRect(b.hx + b.ox, b.hy + b.oy, st.size - 1, st.size - 1);
    });
    ctx.globalAlpha = 1;
  });
}
function initCensors() {
  document.querySelectorAll('[data-censor]').forEach(setupCensor);
}
window.initCensors = initCensors;

function startEffects() {
  if (window._fxInterval) clearInterval(window._fxInterval);
  window._fxInterval = setInterval(() => {
    tickLocalGlitches();
    tickCensor();
    document.querySelectorAll('[data-shake]').forEach(el => {
      const amp = parseFloat(el.dataset.shakeAmp) || 2;
      const speed = parseFloat(el.dataset.shakeSpeed) || 8;
      if (Math.random() > speed / 20) return;
      const j = amp * (0.4 + Math.random() * 0.6);
      const x = (Math.random() - 0.5) * 2 * j;
      const y = (Math.random() - 0.5) * 2 * j;
      el.style.transform = 'translate(' + x.toFixed(2) + 'px,' + y.toFixed(2) + 'px)';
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
  document.querySelectorAll('.fx-scramble, .fx-glitch, .fx-censor, .fx-bloom, .fx-shake, [data-scramble], [data-glitch], [data-censor], [data-bloom], [data-shake]').forEach(el => {
    const parts = [];
    if (el.dataset.scramble) parts.push('рандомизация ' + el.dataset.scramble + '%');
    if (el.dataset.glitch) parts.push('глитч ' + (el.dataset.glitchInt || '') + '%');
    if (el.dataset.censor) parts.push('цензура ' + el.dataset.censor + 'px');
    if (el.dataset.bloom) parts.push('бирюза');
    if (el.dataset.shake) parts.push('дрожание');
    el.dataset.fxTip = parts.join(', ') || 'эффект';
    el.classList.add('has-fx');
  });
}

document.addEventListener('mouseover', e => {
  if (!document.body.classList.contains('editor-mode')) return;
  const el = e.target.closest('.has-fx');
  if (!el) return;
  let tip = document.getElementById('fx-tip');
  if (!tip) {
    tip = document.createElement('div');
    tip.id = 'fx-tip';
    tip.style.cssText = 'position:fixed; z-index:90; background:#1a1a1e; color:#d4af37; font-size:0.72rem; padding:0.25rem 0.45rem; border-radius:3px; border:1px solid #333; pointer-events:none; white-space:nowrap;';
    document.body.appendChild(tip);
  }
  tip.textContent = (el.dataset.fxTip || 'эффект') + ' · Alt+клик — снять';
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
  const img = e.target.closest('img');
  if (img) {
    e.preventDefault();
    e.stopPropagation();
    if (window.clearImageFx) window.clearImageFx(img);
    return;
  }
  const el = e.target.closest('.has-fx, .fx-scramble, .fx-glitch, .fx-censor, .fx-bloom, .fx-shake, [data-glitch], [data-bloom], [data-shake], [data-scramble], [data-censor]');
  if (!el) return;
  e.preventDefault();
  e.stopPropagation();
  const parent = el.parentNode;
  if (!parent) return;
  while (el.firstChild) parent.insertBefore(el.firstChild, el);
  parent.removeChild(el);
}, true);
