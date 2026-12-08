// Эффекты картинок: глитч (порт Glitchify из elven_saga), цензура, бирюза, дрожание.
//
// Параметры живут в data-атрибутах самой <img> и сохраняются вместе с текстом:
//   data-glitch="1" data-g-amt data-g-shift data-g-wave data-g-slice data-g-sort data-g-rot  (0–100)
//   data-censor="<размер пикселя>"
//   data-bloom="1" data-bloom-radius data-bloom-int data-bloom-bright
//   data-shake="1" data-shake-amp data-shake-speed
// Всё остальное (обёртка .fx-stage, холст) создаётся при показе и в текст не попадает.

(function () {
  const DEFAULTS = {
    gAmt: 40, gShift: 83, gWave: 32, gSlice: 20, gSort: 11, gRot: 0,
    censor: 8,
    bloomRadius: 8, bloomInt: 60, bloomBright: 70,
    shakeAmp: 3, shakeSpeed: 8
  };
  const FRAME_MS = 140;       // как в Glitchify
  const WORK_W = 480;         // рабочая ширина кадра, как в Glitchify

  // Старые вставки в сцене хранили параметры на обёртке .insert-wrap.
  function paramsEl(img) {
    const wrap = img.closest('.insert-wrap');
    return wrap && wrap.dataset.glitch && !img.dataset.glitch ? wrap : img;
  }
  function num(el, key) {
    const v = el.dataset[key];
    if (v === undefined || v === '' || isNaN(+v)) return DEFAULTS[key];
    return +v;
  }
  function has(img, kind) {
    const p = paramsEl(img);
    if (kind === 'glitch') return !!p.dataset.glitch;
    if (kind === 'censor') return p.dataset.censor !== undefined && p.dataset.censor !== '';
    return !!p.dataset[kind];
  }
  function hasAny(img) { return has(img, 'glitch') || has(img, 'censor') || has(img, 'bloom') || has(img, 'shake'); }

  // ── Glitchify: пиксельные проходы ─────────────────────────
  function rnd(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const idx = (x, y, w) => (y * w + x) << 2;

  function shiftChannels(src, dst, w, h, px, blend) {
    const dx = Math.max(1, Math.round(px));
    const keep = 1 - blend;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = idx(x, y, w);
        const ir = idx(Math.min(w - 1, x + dx), y, w);
        const ib = idx(Math.max(0, x - dx), y, w);
        dst[i] = (blend * src[ir] + keep * src[i] + 0.5) | 0;
        dst[i + 1] = src[i + 1];
        dst[i + 2] = (blend * src[ib + 2] + keep * src[i + 2] + 0.5) | 0;
        dst[i + 3] = src[i + 3];
      }
    }
  }
  function waveRows(src, dst, w, h, amp, phase) {
    const a = Math.round(amp);
    for (let y = 0; y < h; y++) {
      const off = Math.round(Math.sin(y * 0.11 + phase) * a);
      for (let x = 0; x < w; x++) {
        const s = idx(Math.max(0, Math.min(w - 1, x + off)), y, w);
        const d = idx(x, y, w);
        dst[d] = src[s]; dst[d + 1] = src[s + 1]; dst[d + 2] = src[s + 2]; dst[d + 3] = src[s + 3];
      }
    }
  }
  function sliceBands(src, dst, w, h, amount, rand) {
    const band = 4 + ((rand() * 10) | 0);
    const max = Math.max(2, Math.round(w * 0.12 * amount));
    dst.set(src);
    for (let y = 0; y < h; y += band) {
      if (rand() > 0.25 + amount * 0.55) continue;
      const shift = ((rand() * max) | 0) * (rand() > 0.5 ? 1 : -1);
      const end = Math.min(h, y + band);
      for (let yy = y; yy < end; yy++) {
        for (let x = 0; x < w; x++) {
          const s = idx((x + shift + w) % w, yy, w);
          const d = idx(x, yy, w);
          dst[d] = src[s]; dst[d + 1] = src[s + 1]; dst[d + 2] = src[s + 2]; dst[d + 3] = src[s + 3];
        }
      }
    }
  }
  function sortRows(src, dst, w, h, amount, rand) {
    const block = 12;
    dst.set(src);
    const bag = new Uint32Array(block);
    for (let y = 0; y < h; y++) {
      if (rand() > amount * 0.45) continue;
      for (let x = 0; x < w; x += block) {
        const n = Math.min(block, w - x);
        for (let j = 0; j < n; j++) {
          const i = idx(x + j, y, w);
          const lum = (src[i] * 3 + src[i + 1] * 6 + src[i + 2]) | 0;
          bag[j] = ((lum << 24) | (src[i] << 16) | (src[i + 1] << 8) | src[i + 2]) >>> 0;
        }
        for (let a = 1; a < n; a++) {
          const v = bag[a]; let b = a;
          while (b > 0 && bag[b - 1] > v) { bag[b] = bag[b - 1]; b--; }
          bag[b] = v;
        }
        for (let j = 0; j < n; j++) {
          const i = idx(x + j, y, w);
          const px = bag[j];
          dst[i] = (px >> 16) & 255; dst[i + 1] = (px >> 8) & 255; dst[i + 2] = px & 255; dst[i + 3] = 255;
        }
      }
    }
  }
  function corrupt(src, dst, w, h, amount, rand) {
    const block = 8;
    dst.set(src);
    for (let y = 0; y < h; y += block) {
      for (let x = 0; x < w; x += block) {
        if (rand() > amount * 0.12) continue;
        const mode = (rand() * 3) | 0;
        const x1 = Math.min(w, x + block), y1 = Math.min(h, y + block);
        for (let yy = y; yy < y1; yy++) {
          for (let xx = x; xx < x1; xx++) {
            const i = idx(xx, yy, w);
            if (mode === 0) { dst[i] = dst[i + 1] = dst[i + 2] = 0; }
            else if (mode === 1) { dst[i] = 255 - dst[i]; dst[i + 1] = 255 - dst[i + 1]; dst[i + 2] = 255 - dst[i + 2]; }
            else {
              const j = idx(Math.min(w - 1, xx + 6), yy, w);
              dst[i] = src[j]; dst[i + 1] = src[j + 1]; dst[i + 2] = src[j + 2];
            }
          }
        }
      }
    }
  }
  function applyPixels(src, a, b, w, h, g, seed) {
    const rand = rnd(seed);
    let from = src, to = a;
    const pass = (fn) => { fn(from, to); const next = to; to = from === src ? b : from; from = next; };
    const amt = g.amt;
    if (g.shift * amt > 0.02) pass((s, d) => shiftChannels(s, d, w, h, g.shift * amt * 16, 0.35 + g.shift * 0.55));
    if (g.wave * amt > 0.02) pass((s, d) => waveRows(s, d, w, h, g.wave * amt * 26, seed * 0.17));
    if (g.slice * amt > 0.02) pass((s, d) => sliceBands(s, d, w, h, g.slice * amt, rand));
    if (g.sort * amt > 0.02) pass((s, d) => sortRows(s, d, w, h, g.sort * amt, rand));
    if (g.rot * amt > 0.02) pass((s, d) => corrupt(s, d, w, h, g.rot * amt, rand));
    return from;
  }

  // ── Те же проходы без чтения пикселей ──────────────────────
  // Картинки с чужих сайтов без CORS браузер не даёт читать. Рисовать их можно,
  // поэтому повторяем цепочку операциями рисования. Сортировка тут приближённая:
  // вместо сортировки по яркости ряд размазывается внутри блока.
  const tmpA = document.createElement('canvas');
  const tmpB = document.createElement('canvas');
  function sized(c, w, h) { if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } return c.getContext('2d'); }

  function channel(ctx, from, w, h, color, dx, alpha) {
    const t = sized(tmpB, w, h);
    t.globalCompositeOperation = 'source-over';
    t.clearRect(0, 0, w, h);
    t.drawImage(from, 0, 0);
    t.globalCompositeOperation = 'multiply';
    t.fillStyle = color;
    t.fillRect(0, 0, w, h);
    t.globalCompositeOperation = 'destination-in';
    t.drawImage(from, 0, 0);
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(tmpB, dx, 0);
    // края заполняем крайним столбцом, как clamp в пиксельной версии
    if (dx < 0) ctx.drawImage(tmpB, w - 1, 0, 1, h, w + dx, 0, -dx, h);
    if (dx > 0) ctx.drawImage(tmpB, 0, 0, 1, h, 0, 0, dx, h);
    ctx.globalAlpha = 1;
  }
  function applyDraw(ctx, w, h, g, seed) {
    const rand = rnd(seed);
    const amt = g.amt;
    const snap = () => { const t = sized(tmpA, w, h); t.globalCompositeOperation = 'copy'; t.drawImage(ctx.canvas, 0, 0); t.globalCompositeOperation = 'source-over'; return tmpA; };
    if (g.shift * amt > 0.02) {
      const src = snap();
      const dx = Math.max(1, Math.round(g.shift * amt * 16));
      const blend = 0.35 + g.shift * 0.55;
      ctx.clearRect(0, 0, w, h);
      channel(ctx, src, w, h, '#00ff00', 0, 1);
      channel(ctx, src, w, h, '#ff0000', 0, 1 - blend);
      channel(ctx, src, w, h, '#ff0000', -dx, blend);
      channel(ctx, src, w, h, '#0000ff', 0, 1 - blend);
      channel(ctx, src, w, h, '#0000ff', dx, blend);
      ctx.globalCompositeOperation = 'source-over';
    }
    if (g.wave * amt > 0.02) {
      const src = snap();
      const a = Math.round(g.wave * amt * 26);
      ctx.clearRect(0, 0, w, h);
      for (let y = 0; y < h; y++) {
        const off = Math.round(Math.sin(y * 0.11 + seed * 0.17) * a);
        ctx.drawImage(src, 0, y, w, 1, -off, y, w, 1);
        if (off > 0) ctx.drawImage(src, w - 1, y, 1, 1, w - off, y, off, 1);
        if (off < 0) ctx.drawImage(src, 0, y, 1, 1, 0, y, -off, 1);
      }
    }
    if (g.slice * amt > 0.02) {
      const src = snap();
      const amount = g.slice * amt;
      const band = 4 + ((rand() * 10) | 0);
      const max = Math.max(2, Math.round(w * 0.12 * amount));
      for (let y = 0; y < h; y += band) {
        if (rand() > 0.25 + amount * 0.55) continue;
        const shift = ((rand() * max) | 0) * (rand() > 0.5 ? 1 : -1);
        const bh = Math.min(band, h - y);
        ctx.clearRect(0, y, w, bh);
        ctx.drawImage(src, 0, y, w, bh, -shift, y, w, bh);
        ctx.drawImage(src, 0, y, w, bh, -shift + (shift > 0 ? w : -w), y, w, bh);
      }
    }
    if (g.sort * amt > 0.02) {
      const src = snap();
      const amount = g.sort * amt;
      for (let y = 0; y < h; y++) {
        if (rand() > amount * 0.45) continue;
        for (let x = 0; x < w; x += 12) {
          const n = Math.min(12, w - x);
          ctx.drawImage(src, x + ((rand() * n) | 0), y, 1, 1, x, y, n, 1);
        }
      }
    }
    if (g.rot * amt > 0.02) {
      const src = snap();
      const amount = g.rot * amt;
      for (let y = 0; y < h; y += 8) {
        for (let x = 0; x < w; x += 8) {
          if (rand() > amount * 0.12) continue;
          const mode = (rand() * 3) | 0;
          const bw = Math.min(8, w - x), bh = Math.min(8, h - y);
          if (mode === 0) { ctx.fillStyle = '#000'; ctx.fillRect(x, y, bw, bh); }
          else if (mode === 1) {
            ctx.globalCompositeOperation = 'difference';
            ctx.fillStyle = '#fff'; ctx.fillRect(x, y, bw, bh);
            ctx.globalCompositeOperation = 'source-over';
          } else {
            ctx.drawImage(src, Math.min(w - 1, x + 6), y, Math.max(1, Math.min(bw, w - x - 6)), bh, x, y, bw, bh);
          }
        }
      }
    }
  }

  // ── Состояние каждой картинки ──────────────────────────────
  const live = new Map();

  function stageOf(img) {
    const p = img.parentElement;
    return p && p.classList.contains('fx-stage') ? p : null;
  }
  function ensureStage(img) {
    let stage = stageOf(img);
    if (!stage) {
      stage = document.createElement('span');
      stage.className = 'fx-stage';
      stage.setAttribute('contenteditable', 'false');
      img.parentNode.insertBefore(stage, img);
      stage.appendChild(img);
    }
    return stage;
  }

  // Картинку с чужого сайта пробуем загрузить второй раз с CORS, чтобы читать пиксели.
  function probeReadable(st) {
    const img = st.img;
    const src = img.currentSrc || img.src;
    if (!src) return;
    if (st.probedSrc === src) return;
    st.probedSrc = src;
    st.readable = null;
    st.copy = null;
    const test = (im) => {
      try {
        const c = sized(tmpA, 1, 1);
        c.drawImage(im, 0, 0, 1, 1);
        c.getImageData(0, 0, 1, 1);
        return true;
      } catch (e) { return false; }
    };
    if (img.complete && img.naturalWidth && test(img)) { st.readable = img; return; }
    if (/^(data|blob):/.test(src)) return;
    const copy = new Image();
    copy.crossOrigin = 'anonymous';
    copy.onload = () => { if (st.probedSrc === src && test(copy)) st.readable = copy; };
    copy.src = src;
    st.copy = copy;
  }

  function sync(img) {
    if (!img || !img.isConnected) return;
    if (!hasAny(img)) { unmount(img); return; }
    const p = paramsEl(img);
    const stage = ensureStage(img);
    let st = live.get(img);
    if (!st) {
      st = { img, stage, canvas: null, seed: 1, a: null, b: null, readable: null, probedSrc: null, drawn: false };
      live.set(img, st);
    }
    st.stage = stage;

    // бирюза и дрожание — CSS на всей сцене картинки
    if (has(img, 'bloom')) {
      const r = num(p, 'bloomRadius'), glow = num(p, 'bloomInt') / 100, bright = num(p, 'bloomBright');
      stage.style.filter = 'drop-shadow(0 0 ' + r + 'px rgba(60,220,210,' + glow + ')) brightness(' + (1 + bright / 180) + ') saturate(1.4)';
    } else stage.style.filter = '';
    if (has(img, 'shake') && effectsOn()) {
      const amp = num(p, 'shakeAmp'), speed = Math.max(1, num(p, 'shakeSpeed'));
      stage.style.setProperty('--shake', amp + 'px');
      stage.style.animation = 'imgShake ' + (1.2 / Math.max(1, speed / 4)).toFixed(3) + 's linear infinite';
    } else { stage.style.animation = ''; stage.style.removeProperty('--shake'); }

    const needCanvas = has(img, 'censor') || (has(img, 'glitch') && effectsOn());
    if (needCanvas) {
      if (!st.canvas) {
        st.canvas = document.createElement('canvas');
        st.canvas.className = 'fx-canvas';
        st.canvas.setAttribute('aria-hidden', 'true');
        stage.appendChild(st.canvas);
        st.drawn = false;
      }
      probeReadable(st);
      draw(st);
    } else if (st.canvas) {
      st.canvas.remove();
      st.canvas = null;
      img.style.removeProperty('opacity');
    }
  }

  function unmount(img) {
    const st = live.get(img);
    live.delete(img);
    if (st && st.canvas) st.canvas.remove();
    img.style.removeProperty('opacity');
    const stage = stageOf(img);
    if (stage) {
      stage.querySelectorAll('canvas').forEach(c => c.remove());
      stage.parentNode.insertBefore(img, stage);
      stage.remove();
    }
  }

  function effectsOn() { return typeof effectsEnabled === 'undefined' || effectsEnabled; }

  function draw(st) {
    const img = st.img;
    const canvas = st.canvas;
    if (!canvas || !img.complete || !img.naturalWidth) return;
    const dw = img.clientWidth, dh = img.clientHeight;
    if (dw < 2 || dh < 2) return;
    const w = Math.min(WORK_W, Math.round(dw));
    const h = Math.max(2, Math.round(w * dh / dw));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w; canvas.height = h;
      st.a = new Uint8ClampedArray(w * h * 4);
      st.b = new Uint8ClampedArray(w * h * 4);
    }
    const p = paramsEl(img);
    const source = st.readable || img;
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, w, h);

    // цензура: крупные пиксели (работает и для картинок без CORS)
    if (has(img, 'censor')) {
      const px = Math.max(2, num(p, 'censor')) * w / dw;
      const sw = Math.max(1, Math.round(w / px)), sh = Math.max(1, Math.round(h / px));
      const t = sized(tmpA, sw, sh);
      t.imageSmoothingEnabled = true;
      t.clearRect(0, 0, sw, sh);
      t.drawImage(source, 0, 0, sw, sh);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tmpA, 0, 0, sw, sh, 0, 0, w, h);
      ctx.imageSmoothingEnabled = true;
    } else {
      ctx.drawImage(source, 0, 0, w, h);
    }

    if (has(img, 'glitch') && effectsOn()) {
      const g = {
        amt: num(p, 'gAmt') / 100, shift: num(p, 'gShift') / 100, wave: num(p, 'gWave') / 100,
        slice: num(p, 'gSlice') / 100, sort: num(p, 'gSort') / 100, rot: num(p, 'gRot') / 100
      };
      st.seed = (st.seed + 1) >>> 0;
      let pixelOk = false;
      if (st.readable) {
        try {
          const shot = ctx.getImageData(0, 0, w, h);
          shot.data.set(applyPixels(shot.data, st.a, st.b, w, h, g, st.seed));
          ctx.putImageData(shot, 0, 0);
          pixelOk = true;
        } catch (e) { st.readable = null; }
      }
      if (!pixelOk) applyDraw(ctx, w, h, g, st.seed);
    }
    if (!st.drawn) { st.drawn = true; img.style.opacity = '0'; }
  }

  function inView(el) {
    const r = el.getBoundingClientRect();
    return r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth && r.width > 1;
  }

  setInterval(() => {
    if (document.hidden) return;
    live.forEach((st, img) => {
      if (!img.isConnected) { live.delete(img); return; }
      if (!st.canvas) return;
      if (!has(img, 'glitch') && st.drawn) {
        // одна цензура: перерисовываем только при смене размера
        if (st.canvas.width === Math.min(WORK_W, Math.round(img.clientWidth))) return;
      }
      if (!inView(img)) return;
      draw(st);
    });
  }, FRAME_MS);

  function mountAll(root) {
    (root || document).querySelectorAll('img').forEach(img => {
      if (hasAny(img)) {
        if (img.complete) sync(img);
        else img.addEventListener('load', () => sync(img), { once: true });
      }
    });
  }

  // Переключатель «эффекты» (звёздочка): движение выключаем, цензуру и бирюзу оставляем.
  function refreshAll() { live.forEach((st, img) => sync(img)); }

  // HTML без служебных обёрток — для сохранения.
  function cleanHtml(root) {
    root.querySelectorAll('.fx-stage').forEach(stage => {
      const img = stage.querySelector('img');
      if (img) stage.parentNode.insertBefore(img, stage);
      stage.remove();
    });
    root.querySelectorAll('canvas.fx-canvas, canvas.img-glitch, canvas.local-glitch, .img-fx-copy').forEach(n => n.remove());
    root.querySelectorAll('.img-fx-wrap').forEach(w => { while (w.firstChild) w.parentNode.insertBefore(w.firstChild, w); w.remove(); });
    root.querySelectorAll('img').forEach(img => {
      img.style.removeProperty('opacity');
      img.style.removeProperty('filter');
      img.style.removeProperty('animation');
      if (img.dataset.shake) img.style.removeProperty('transform');
      img.style.removeProperty('image-rendering');
      img.classList.remove('fx-selected', 'has-fx', 'fx-glitch', 'fx-bloom', 'fx-shake', 'fx-censor');
      img.removeAttribute('data-fx-tip');
      if (!img.getAttribute('style')) img.removeAttribute('style');
      if (!img.getAttribute('class')) img.removeAttribute('class');
    });
    return root;
  }

  window.ImageFx = { DEFAULTS, sync, unmount, mountAll, refreshAll, cleanHtml, has, num, paramsEl };
})();
