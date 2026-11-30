// Effects: scramble, glitch, censor
const CYR = 'абвгдежзийклмнопрстуфхцчшщъыьэюяё';
let effectsEnabled = true;
let glitchCanvas = null;
let glitchBuf = null;

function scrambleText(el, intensity, chance) {
  if (window.getSelection().toString()) return;
  if (!el._orig) el._orig = el.textContent;
  const chars = [...el._orig];
  const n = Math.round(chars.length * intensity / 100);
  for (let i = 0; i < n; i++) {
    if (Math.random() * 100 > chance) continue;
    const idx = Math.floor(Math.random() * chars.length);
    if (/[а-яёА-ЯЁ]/.test(chars[idx])) {
      const upper = chars[idx] === chars[idx].toUpperCase();
      let ch = CYR[Math.floor(Math.random() * CYR.length)];
      chars[idx] = upper ? ch.toUpperCase() : ch;
    }
  }
  el.textContent = chars.join('');
  setTimeout(() => { if (!window.getSelection().toString()) el.textContent = el._orig; }, 150);
}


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

document.getElementById('fx-toggle')?.addEventListener('click', () => {
  effectsEnabled = !effectsEnabled;
  const btn = document.getElementById('fx-toggle');
  btn.style.color = effectsEnabled ? '#d4af37' : '#555';
  btn.title = effectsEnabled ? 'эффекты включены' : 'эффекты выключены';
  btn.setAttribute('aria-label', btn.title);
  if (!effectsEnabled && glitchCanvas) glitchCanvas.style.opacity = '0';
});

startEffects();

function startEffects() {
  if (window._fxInterval) clearInterval(window._fxInterval);
  window._fxInterval = setInterval(() => {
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
      let maxInt = 0;
      glitchEls.forEach(el => {
        const r = el.getBoundingClientRect();
        if (r.top < window.innerHeight && r.bottom > 0) {
          maxInt = Math.max(maxInt, parseInt(el.dataset.glitchInt) || 40);
        }
      });
      if (maxInt > 0) drawGlitch(maxInt);
      else if (glitchCanvas) glitchCanvas.style.opacity = '0';
    } else if (glitchCanvas) {
      glitchCanvas.style.opacity = '0';
    }
  }, 120);
}

// Editor-mode marking for effect spans
window.markEffectSpans = function markEffectSpans() {
  document.querySelectorAll('.fx-scramble, .fx-glitch, .fx-censor, [data-scramble], [data-glitch], [data-censor]').forEach(el => {
    const parts = [];
    if (el.dataset.scramble) parts.push('рандомизация ' + el.dataset.scramble + '%');
    if (el.dataset.glitch) parts.push('глитч ' + (el.dataset.glitchInt || '') + '%');
    if (el.dataset.censor) parts.push('цензура ' + el.dataset.censor + 'px');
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

document.addEventListener('click', e => {
  if (!document.body.classList.contains('editor-mode')) return;
  const el = e.target.closest('.has-fx');
  if (!el) return;
  if (e.altKey || e.detail === 2) {
    // Alt+click or double-click unwraps the effect
    const parent = el.parentNode;
    while (el.firstChild) parent.insertBefore(el.firstChild, el);
    parent.removeChild(el);
    e.preventDefault();
    e.stopPropagation();
  }
});
