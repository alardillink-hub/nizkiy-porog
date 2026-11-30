// Effects: scramble, glitch, censor
const CYR = 'абвгдежзийклмнопрстуфхцчшщъыьэюяё';
let effectsEnabled = true;
let glitchCanvas = null;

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
  glitchCanvas.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:5;mix-blend-mode:screen;opacity:0;';
  glitchCanvas.width = window.innerWidth;
  glitchCanvas.height = window.innerHeight;
  document.body.appendChild(glitchCanvas);
  return glitchCanvas;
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
}

function startEffects() {
  if (window._fxInterval) clearInterval(window._fxInterval);
  window._fxInterval = setInterval(() => {
    if (!effectsEnabled) return;
    document.querySelectorAll('[data-scramble]').forEach(el => {
      const intensity = parseInt(el.dataset.scramble) || 0;
      const chance = parseInt(el.dataset.chance) || 30;
      const r = el.getBoundingClientRect();
      if (intensity > 0 && r.top < window.innerHeight && r.bottom > 0) {
        scrambleText(el, intensity, chance);
      }
    });
    const glitchEl = [...document.querySelectorAll('[data-glitch="1"]')].find(el => {
      const r = el.getBoundingClientRect();
      return r.top < window.innerHeight * 0.7 && r.bottom > window.innerHeight * 0.3;
    });
    if (glitchEl) drawGlitch(parseInt(glitchEl.dataset.glitchInt) || 50);
    else if (glitchCanvas) glitchCanvas.style.opacity = '0';
  }, 400);
}

document.getElementById('fx-toggle')?.addEventListener('click', () => {
  effectsEnabled = !effectsEnabled;
  const btn = document.getElementById('fx-toggle');
  btn.style.color = effectsEnabled ? '#d4af37' : '#555';
  btn.title = effectsEnabled ? 'эффекты включены' : 'эффекты выключены';
  if (!effectsEnabled && glitchCanvas) glitchCanvas.style.opacity = '0';
});

startEffects();
