// Обложка-стекло на странице песни.
// Щелчок по превью — от точки удара бегут трещины (лучи и кольцо, как от стеклобоя): у точки мелкие
// острые куски, к краям крупные, всего 10–12. Потом осколки отходят и живут в мгле: их несёт её
// течение (мелкие лёгкие — быстрее), на ходу они раздвигают тьму. Щелчок по осколку — он плывёт на своё
// место вязкой пружиной. Собранная обложка остаётся со швами до перезагрузки. Осколок, который долго
// не трогали, начинает тонуть: мутнеет, темнеет, уходит в глубину; утонул — обложку уже не собрать.
// Подмены не видно: осколки — та же загруженная картинка, обрезанная по контуру; в момент раскола
// обложка уже выровнена (наклон плавно уходит, пока бегут трещины), и куски встают пиксель в пиксель.
(function () {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const SINK_AFTER = 150, SINK_FOR = 60; // секунды: когда начинает тонуть и за сколько тонет
  const states = new Map(); // альбом → { pieces, seams, done, lost }
  const NS = 'http://www.w3.org/2000/svg';
  const rnd = (a, b) => a + Math.random() * (b - a);
  const slotStage = id => document.querySelector('#music .mu-stage--small[data-a="' + CSS.escape(id) + '"]');
  const slotSleeve = id => { const s = slotStage(id); return s && s.querySelector('.mu-sleeve--small'); };

  // ── Рисунок трещин (в долях обложки, y вниз) ──
  function crack(px, py) {
    const n = Math.random() < 0.5 ? 5 : 6, a0 = Math.random() * 6.283, step = 6.283 / n;
    const P = [px, py], rays = [];
    for (let i = 0; i < n; i++) rays.push(a0 + i * step + rnd(-0.35, 0.35) * step);
    rays.sort((a, b) => a - b);
    const edgeT = (x, y) => (x >= 0.9999 ? y : y >= 0.9999 ? 1 + (1 - x) : x <= 0.0001 ? 2 + (1 - y) : 3 + x);
    const corner = [[1, 0], [1, 1], [0, 1], [0, 0]]; // t = 0, 1, 2, 3
    const R = [], K = [], B = [], T = [];
    rays.forEach(a => {
      const dx = Math.cos(a), dy = Math.sin(a);
      let t = Infinity;
      if (dx > 0) t = Math.min(t, (1 - px) / dx); if (dx < 0) t = Math.min(t, -px / dx);
      if (dy > 0) t = Math.min(t, (1 - py) / dy); if (dy < 0) t = Math.min(t, -py / dy);
      const b = [Math.min(1, Math.max(0, px + dx * t)), Math.min(1, Math.max(0, py + dy * t))];
      const r1 = rnd(0.24, 0.36), rr = Math.min(r1, t * 0.55);
      const r = [px + dx * rr, py + dy * rr];
      const k0 = rnd(0.4, 0.7), off = rnd(-0.045, 0.045) * (t - rr > 0.2 ? 1 : 0);
      const k = [r[0] + (b[0] - r[0]) * k0 - dy * off, r[1] + (b[1] - r[1]) * k0 + dx * off];
      R.push(r); K.push(k); B.push(b); T.push(edgeT(b[0], b[1]));
    });
    const pieces = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      pieces.push([P, R[i], R[j]]);
      const poly = [R[i], K[i], B[i]];
      let t0 = T[i], t1 = T[j]; if (t1 <= t0) t1 += 4;
      for (let c = Math.ceil(t0 + 1e-6); c < t1 - 1e-6; c++) poly.push(corner[c % 4]);
      poly.push(B[j], K[j], R[j]);
      pieces.push(poly);
    }
    const lines = rays.map((_, i) => [P, R[i], K[i], B[i]]);
    const ring = R.map((r, i) => [r, R[(i + 1) % n]]);
    // у каждой линии своя толщина и свой рисунок утолщений — общий для трещины и шва
    const prof = (ray) => {
      const r = Math.random();
      return { ray, base: r < 0.3 ? rnd(0.5, 0.8) : r < 0.75 ? rnd(0.85, 1.15) : rnd(1.25, 1.65),
        f1: rnd(0.8, 2), f2: rnd(2.5, 4.5), p1: rnd(0, 6.283), p2: rnd(0, 6.283), d: rnd(0.2, 0.35) };
    };
    lines.forEach(l => { l.prof = prof(true); });
    ring.forEach(l => { l.prof = prof(false); });
    return { pieces, lines, ring, rayAngles: rays, px, py };
  }
  const area = p => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; };
  const centroid = p => { let x = 0, y = 0; p.forEach(q => { x += q[0]; y += q[1]; }); return [x / p.length, y / p.length]; };
  function inPoly(pt, p) {
    let c = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      if (((p[i][1] > pt[1]) !== (p[j][1] > pt[1])) && (pt[0] < (p[j][0] - p[i][0]) * (pt[1] - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0])) c = !c;
    }
    return c;
  }
  // лента переменной толщины вдоль ломаной: px — средняя толщина в единицах рисунка
  function ribbon(pts, w, h, px) {
    const pr = pts.prof || { ray: false, base: 1, f1: 3, f2: 8, p1: 0, p2: 0, d: 0.3 };
    const P = pts.map(q => [q[0] * w, q[1] * h]);
    const seg = []; let L = 0;
    for (let i = 1; i < P.length; i++) { const l = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]); seg.push(l); L += l; }
    if (!(L > 0)) return '';
    const step = Math.max(L / 80, Math.min(w, h) / 120), S = [];
    let acc = 0;
    for (let i = 1; i < P.length; i++) {
      const a = P[i - 1], b = P[i], l = seg[i - 1], dx = (b[0] - a[0]) / (l || 1), dy = (b[1] - a[1]) / (l || 1);
      const k = Math.max(1, Math.round(l / step));
      for (let j = (i === 1 ? 0 : 1); j <= k; j++) {
        const t = j / k;
        // на изломе нормаль — средняя двух соседних отрезков
        let nx = -dy, ny = dx;
        if (j === k && i < P.length - 1) {
          const c = P[i + 1], l2 = seg[i] || 1, ex = (c[0] - b[0]) / l2, ey = (c[1] - b[1]) / l2;
          nx = -(dy + ey); ny = dx + ex; const m = Math.hypot(nx, ny) || 1; nx /= m; ny /= m;
        }
        S.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, nx, ny, (acc + l * t) / L]);
      }
      acc += l;
    }
    const half = u => {
      const wave = 1 + pr.d * (0.65 * Math.sin(u * pr.f1 * 6.283 + pr.p1) + 0.35 * Math.sin(u * pr.f2 * 6.283 + pr.p2));
      const along = pr.ray ? 1.3 - 0.6 * u : 0.85 + 0.3 * Math.sin(u * 3.1416);   // лучи толще у точки удара
      const ends = pr.ray ? Math.min(1, 0.55 + u * 6) * Math.min(1, 0.2 + (1 - u) * 5) : Math.min(1, 0.5 + Math.min(u, 1 - u) * 6);
      return Math.max(0.12, px * pr.base * wave * along * ends) / 2;
    };
    const left = [], right = [];
    S.forEach(([x, y, nx, ny, u]) => { const r = half(u); left.push([x + nx * r, y + ny * r]); right.push([x - nx * r, y - ny * r]); });
    const f = q => q[0].toFixed(2) + ' ' + q[1].toFixed(2);
    return 'M' + left.map(f).join('L') + 'L' + right.reverse().map(f).join('L') + 'Z';
  }
  const pathOf = (pts, w, h) => 'M' + pts.map(q => (q[0] * w).toFixed(2) + ' ' + (q[1] * h).toFixed(2)).join('L');

  // ── Трещины (SVG поверх обложки) ──
  function crackSvg(cr, w, h, animate) {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'sh-cracks'); svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h); svg.setAttribute('aria-hidden', 'true');
    const g = document.createElementNS(NS, 'g');
    svg.appendChild(g);
    // трещины бегут от точки удара: круг-окно растёт из неё
    if (animate) { svg.style.setProperty('--sh-x', (cr.px * 100) + '%'); svg.style.setProperty('--sh-y', (cr.py * 100) + '%'); svg.classList.add('is-running'); }
    const add = (l) => {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', ribbon(l, w, h, 1.05));
      g.appendChild(p);
    };
    [...cr.lines, ...cr.ring].forEach(add);
    return svg;
  }
  // швы собранной обложки — золото по линиям трещин, толщина гуляет как у трещин
  function seamSvg(cr, sleeve) {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'sh-seams'); svg.setAttribute('viewBox', '0 0 100 100'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
    const W = (sleeve && sleeve.clientWidth) || 150, u = 100 / W;
    [...cr.lines, ...cr.ring].forEach(l => {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', ribbon(l, 100, 100, 1.55 * u));
      svg.appendChild(p);
    });
    return svg;
  }

  // ── Раскол ──
  function strike(stage, e) {
    const id = stage.dataset.a, sleeve = stage.querySelector('.mu-sleeve--small'), img = sleeve && sleeve.querySelector('img.mu-cover');
    if (!img || !img.complete || !img.naturalWidth || states.has(id)) return false;
    const r0 = img.getBoundingClientRect();
    const px = Math.min(0.92, Math.max(0.08, (e.clientX - r0.left) / r0.width)), py = Math.min(0.92, Math.max(0.08, (e.clientY - r0.top) / r0.height));
    const cr = crack(px, py);
    const st = { id, cr, src: img.currentSrc || img.src, pieces: [], done: false, lost: 0, born: performance.now(), svg: null };
    states.set(id, st);
    // пока бегут трещины, наклон плавно уходит — к расколу обложка ровная, и куски лягут точно
    sleeve.classList.add('is-cracking');
    const w = img.offsetWidth, h = img.offsetHeight;
    const svg = crackSvg(cr, w, h, true);
    sleeve.appendChild(svg);
    setTimeout(() => split(st), 420);
    return true;
  }
  function holder() {
    const w = window.NPMgla && NPMgla.world && NPMgla.world();
    if (w) return w;
    // мглы нет (нет WebGL) — свой слой у страницы музыки
    let f = document.getElementById('sh-world');
    const m = document.getElementById('music');
    if (!f && m) { f = document.createElement('div'); f.id = 'sh-world'; f.setAttribute('aria-hidden', 'true'); m.appendChild(f); }
    return f;
  }
  function split(st) {
    const sleeve = slotSleeve(st.id), img = sleeve && sleeve.querySelector('img.mu-cover'), host = holder();
    if (!img || !host) { states.delete(st.id); if (sleeve) sleeve.classList.remove('is-cracking'); return; }
    const r = img.getBoundingClientRect(), W = r.width, H = r.height;
    // трещины переезжают из обложки в слой осколков — тем же кадром, на том же месте
    const old = sleeve.querySelector('.sh-cracks');
    const svg = crackSvg(st.cr, W, H, false);
    svg.classList.add('sh-cracks--free');
    svg.style.left = r.left + 'px'; svg.style.top = r.top + 'px'; svg.style.width = W + 'px'; svg.style.height = H + 'px';
    host.appendChild(svg);
    st.svg = svg;
    st.cr.pieces.forEach(poly => {
      const a = area(poly), c = centroid(poly);
      const el = document.createElement('div');
      el.className = 'sh-piece';
      el.style.width = W + 'px'; el.style.height = H + 'px';
      el.style.transformOrigin = (c[0] * W).toFixed(1) + 'px ' + (c[1] * H).toFixed(1) + 'px';
      const inner = document.createElement('div');
      inner.className = 'sh-glass';
      inner.style.backgroundImage = 'url("' + st.src.replace(/"/g, '%22') + '")';
      inner.style.clipPath = 'polygon(' + poly.map(q => (q[0] * 100).toFixed(3) + '% ' + (q[1] * 100).toFixed(3) + '%').join(',') + ')';
      el.appendChild(inner);
      host.appendChild(el);
      const dir = [c[0] - st.cr.pieces[0][0][0], c[1] - st.cr.pieces[0][0][1]], dl = Math.hypot(dir[0], dir[1]) || 1;
      const small = 1 - Math.min(1, a * 4); // 1 — крошка, 0 — крупный кусок
      const sp = 1.6 + 4.5 * small;
      st.pieces.push({
        el, poly, c, a, small, x: r.left, y: r.top, W, H,
        vx: dir[0] / dl * sp, vy: dir[1] / dl * sp, rot: 0, vr: rnd(-0.6, 0.6) * (0.4 + small),
        s: 1, state: 'free', free: performance.now(), sink: 0, stirAge: 0, hx: 0, hy: 0,
        dz: 0, tx: 0, ty: 0, dp: [rnd(0, 6.28), rnd(0, 6.28), rnd(0, 6.28), rnd(0, 6.28)], df: rnd(0.6, 1.4)
      });
      paint(st.pieces[st.pieces.length - 1]);
    });
    // в тот же кадр прячем обложку: куски лежат на её месте пиксель в пиксель
    slotStage(st.id).classList.add('is-shattered');
    if (old) old.remove();
    requestAnimationFrame(() => svg.classList.add('is-fading'));
    kick();
  }

  // ── Движение ──
  // глубина: dz от −1 (ушёл вглубь — меньше, темнее, мутнее) до +1 (выплыл вперёд — крупнее, ярче, тень дальше)
  const scaleOf = p => p.s * (1 - 0.22 * p.sink) * (1 + 0.2 * (p.dz || 0));
  function paint(p) {
    const sk = p.sink, dz = p.dz || 0, sc = scaleOf(p);
    p.el.style.transform = 'translate(' + p.x.toFixed(2) + 'px,' + p.y.toFixed(2) + 'px) perspective(700px) rotateX(' + (p.tx || 0).toFixed(2) + 'deg) rotateY(' + (p.ty || 0).toFixed(2) + 'deg) rotate(' + p.rot.toFixed(2) + 'deg) scale(' + sc.toFixed(4) + ')';
    if (p.state === 'home') { if (p.el.style.filter) { p.el.style.filter = ''; p.el.style.opacity = ''; p.el.style.zIndex = ''; } return; }
    const deep = Math.max(0, -dz), lift = Math.max(0, dz);
    // свет на грани зависит и от наклона: повёрнутый к нам кусок ловит небо, отвернувшийся — гаснет
    const lit = 1 + 0.12 * dz - 0.006 * Math.abs(p.tx || 0) + 0.004 * (p.ty || 0);
    const b = (1 - 0.7 * sk) * (1 - 0.45 * deep) * lit;
    const bl = sk * 5 + deep * 1.6;
    p.el.style.filter = 'brightness(' + b.toFixed(3) + ')' + (bl > 0.05 ? ' blur(' + bl.toFixed(2) + 'px)' : '') +
      ' drop-shadow(0 ' + (5 + 12 * lift).toFixed(1) + 'px ' + (8 + 14 * lift).toFixed(1) + 'px rgba(0,0,0,' + (0.4 + 0.25 * lift).toFixed(2) + '))';
    p.el.style.opacity = sk > 0.001 ? (1 - 0.92 * sk).toFixed(3) : '';
    p.el.style.zIndex = String(Math.round((dz + 1) * 10));
  }
  let raf = 0, last = 0;
  const kick = () => { if (!raf) { last = 0; raf = requestAnimationFrame(tick); } };
  function tick(now) {
    raf = 0;
    const dt = last ? Math.min(3, (now - last) / 16.667) : 1; last = now;
    const frozen = window.NPMgla && NPMgla.frozen && NPMgla.frozen();
    let alive = false;
    states.forEach(st => {
      if (st.done) return;
      const sleeve = slotSleeve(st.id), img = sleeve && sleeve.querySelector('img.mu-cover');
      const home = img ? img.getBoundingClientRect() : null;
      let atHome = 0;
      st.pieces.forEach(p => {
        if (p.state === 'lost') return;
        if (p.state === 'home') {
          atHome++;
          if (home) { p.x = home.left; p.y = home.top; paint(p); }
          return;
        }
        alive = true;
        if (frozen) return; // мгла остановлена — осколки висят, где были
        const cx = p.x + p.c[0] * p.W, cy = p.y + p.c[1] * p.H;
        if (p.state === 'going' && home) {
          // вязкая пружина к своему месту: разгон плавный, у места тормозит без щелчка
          const k = 0.013, z = 2 * Math.sqrt(k);
          p.vx += (k * (home.left - p.x) - z * p.vx) * dt; p.vy += (k * (home.top - p.y) - z * p.vy) * dt;
          p.vr += (k * (0 - p.rot) - z * p.vr) * dt;
          p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
          p.sink = Math.max(0, p.sink - 0.03 * dt);
          const e = Math.min(1, 0.06 * dt); p.dz -= p.dz * e; p.tx -= p.tx * e; p.ty -= p.ty * e;
          if (Math.hypot(home.left - p.x, home.top - p.y) < 0.4 && Math.abs(p.rot) < 0.15 && Math.hypot(p.vx, p.vy) < 0.15 && Math.abs(p.tx) + Math.abs(p.ty) < 0.6) {
            p.state = 'home'; p.x = home.left; p.y = home.top; p.rot = 0; p.dz = p.tx = p.ty = 0; p.vx = p.vy = p.vr = 0; p.sink = 0; p.el.classList.add('is-home');
          }
        } else if (p.state === 'going') {
          p.vx *= 0.96; p.vy *= 0.96; p.x += p.vx * dt; p.y += p.vy * dt; // места нет на экране — замирает
        } else {
          // в воде: скорость догоняет течение мглы; мелкие лёгкие — подхватываются быстрее
          const f = window.NPMgla && NPMgla.flow ? NPMgla.flow(cx, cy) : [Math.sin(now / 2100 + p.c[0] * 9) * 0.15, Math.cos(now / 2600 + p.c[1] * 7) * 0.1];
          const kk = (0.008 + 0.03 * p.small) * dt;
          p.vx += (f[0] * (0.7 + 0.6 * p.small) + Math.sin(now / 1900 + p.c[1] * 11) * 0.05 - p.vx) * kk;
          p.vy += (f[1] * (0.7 + 0.6 * p.small) + Math.cos(now / 2300 + p.c[0] * 13) * 0.04 + 0.01 - p.vy) * kk;
          // мягкие стенки — от краёв окна отводит обратно, чтобы осколок всегда можно было поймать
          const m = 30 + 40 * (1 - p.small);
          if (cx < m) p.vx += (m - cx) * 0.002 * dt; if (cx > innerWidth - m) p.vx -= (cx - innerWidth + m) * 0.002 * dt;
          if (cy < m + 30) p.vy += (m + 30 - cy) * 0.002 * dt; if (cy > innerHeight - m) p.vy -= (cy - innerHeight + m) * 0.002 * dt;
          p.x += p.vx * dt; p.y += p.vy * dt;
          p.vr *= 1 - 0.004 * dt; p.rot += p.vr * dt * 0.6;
          // уходит вглубь и выплывает: медленные несоизмеримые волны, у каждого куска своя
          const T = now / 1000 * p.df, dzT = 0.75 * Math.sin(T * 0.11 + p.dp[0]) + 0.35 * Math.sin(T * 0.047 + p.dp[1]);
          const g = Math.min(1, (now - p.free) / 2500); // после раскола — постепенно
          p.dz += (Math.max(-1, Math.min(1, dzT)) * g - p.dz) * 0.02 * dt;
          p.tx += ((38 * Math.sin(T * 0.13 + p.dp[2]) + 12 * Math.sin(T * 0.31 + p.dp[0])) * g - p.tx) * 0.02 * dt;
          p.ty += ((42 * Math.sin(T * 0.1 + p.dp[3]) + 10 * Math.sin(T * 0.27 + p.dp[1])) * g - p.ty) * 0.02 * dt;
          // на ходу раздвигает тьму
          if ((p.stirAge += dt) > 4 && window.NPMgla && NPMgla.stir) {
            p.stirAge = 0;
            const spd = Math.hypot(p.vx, p.vy);
            if (spd > 0.08) NPMgla.stir(cx, cy, p.vx, p.vy, Math.min(0.35, 0.05 + spd * 0.06) * (1 - p.sink), Math.sqrt(p.a) * p.W * 0.55);
          }
          // долго не трогали — тонет
          const age = (now - p.free) / 1000;
          if (age > SINK_AFTER) {
            p.sink = Math.min(1, (age - SINK_AFTER) / SINK_FOR);
            if (p.sink >= 1) { p.state = 'lost'; p.el.remove(); st.lost++; return; }
          }
        }
        paint(p);
      });
      if (atHome === st.pieces.length && !st.lost) assemble(st);
    });
    if (alive || [...states.values()].some(s => !s.done && s.pieces.some(p => p.state === 'home'))) raf = requestAnimationFrame(tick);
  }
  // все на месте — обложка снова целая, со швами
  function assemble(st) {
    st.done = true;
    const stage = slotStage(st.id), sleeve = stage && stage.querySelector('.mu-sleeve--small');
    if (sleeve) {
      sleeve.querySelectorAll('.sh-seams').forEach(n => n.remove());
      sleeve.appendChild(seamSvg(st.cr, sleeve));
      stage.classList.remove('is-shattered');
    }
    // осколки убираем на следующий кадр — обложка уже показана под ними, шва не мелькнёт
    requestAnimationFrame(() => {
      st.pieces.forEach(p => p.el.remove());
      if (st.svg) st.svg.remove();
      // наклон возвращается плавно
      if (sleeve) { sleeve.classList.add('is-healing'); sleeve.classList.remove('is-cracking'); setTimeout(() => sleeve.classList.remove('is-healing'), 700); }
    });
  }

  // ── Щелчки ──
  const INTERACTIVE = 'a, button, input, textarea, select, label, [contenteditable="true"], [contenteditable="plaintext-only"], .mu-player, .mu-dock, #toolbar, .side-panel';
  function pieceAt(x, y) {
    for (const st of states.values()) {
      if (st.done) continue;
      for (let i = st.pieces.length - 1; i >= 0; i--) {
        const p = st.pieces[i];
        if (p.state !== 'free' && p.state !== 'going') continue;
        // точка экрана → в координаты обложки до поворота и масштаба
        const ox = p.c[0] * p.W, oy = p.c[1] * p.H, sc = scaleOf(p) * Math.max(0.5, Math.cos((p.tx || 0) * Math.PI / 180) * Math.cos((p.ty || 0) * Math.PI / 180) * 0.5 + 0.5);
        const dx = x - p.x - ox, dy = y - p.y - oy, a = -p.rot * Math.PI / 180;
        const lx = (dx * Math.cos(a) - dy * Math.sin(a)) / sc + ox, ly = (dx * Math.sin(a) + dy * Math.cos(a)) / sc + oy;
        if (inPoly([lx / p.W, ly / p.H], p.poly)) return { st, p };
      }
    }
    return null;
  }
  document.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !document.getElementById('music') || document.getElementById('music').hidden) return;
    const t = e.target;
    const stage = t.closest && t.closest('#music .mu-stage--small[data-a]');
    if (stage && !states.has(stage.dataset.a) && t.closest('.mu-sleeve--small') && !document.body.classList.contains('editor-mode')) {
      if (strike(stage, e)) { e.preventDefault(); return; }
    }
    if (!states.size || (t.closest && t.closest(INTERACTIVE))) return;
    const hit = pieceAt(e.clientX, e.clientY);
    if (!hit) return;
    e.preventDefault(); e.stopPropagation();
    const p = hit.p;
    if (p.state === 'free') { p.state = 'going'; p.vx *= 0.3; p.vy *= 0.3; kick(); }
  }, true);
  // над осколком — рука
  let hovT = 0;
  document.addEventListener('pointermove', e => {
    if (!states.size || hovT) return;
    hovT = requestAnimationFrame(() => {
      hovT = 0;
      const t = e.target, ok = !(t.closest && t.closest(INTERACTIVE)) && !!pieceAt(e.clientX, e.clientY);
      document.documentElement.classList.toggle('sh-hover', ok);
    });
  }, { passive: true });

  // страница песни перерисовалась — новая обложка тоже расколота или со швами
  // ── Дыра на месте обложки: чёрная, с рваным краем, как у бумаги ──
  // Лежит в той же объёмной обложке, но глубже самой картинки: пока обложка цела, её край чуть
  // выглядывает при наклоне; когда обложка разбита — на её месте остаётся она.
  function seeded(str) { let h = 2166136261; for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296; }
  function holeSvg(id) {
    const r = seeded('hole:' + id), pts = [];
    // обходим квадрат по краю; край гуляет волной и мелкими зубцами
    const N = 140, ph1 = r() * 6.28, ph2 = r() * 6.28;
    for (let i = 0; i < N; i++) {
      const t = i / N * 4, side = Math.floor(t), u = t - side;
      const base = [[u, 0], [1, u], [1 - u, 1], [0, 1 - u]][side];
      const nrm = [[0, -1], [1, 0], [0, 1], [-1, 0]][side];
      const wave = 0.022 * Math.sin(t * 5.1 + ph1) + 0.014 * Math.sin(t * 13.7 + ph2);
      const tooth = (r() - 0.35) * 0.022 + (r() < 0.07 ? r() * 0.03 : 0);
      // наружу — не дальше, чем прячет объём обложки в покое: целая обложка закрывает дыру, пока её не наклонят
      const o = Math.min(0.013, 0.002 + wave + tooth);
      pts.push([base[0] + nrm[0] * o, base[1] + nrm[1] * o]);
    }
    const d = 'M' + pts.map(q => (q[0] * 100).toFixed(2) + ' ' + (q[1] * 100).toFixed(2)).join('L') + 'Z';
    // светлеет только кромка нижней стороны, не доходя до углов
    const lip = pts.filter((q, i) => { const t = i / N * 4; return t > 2.14 && t < 2.86; });
    const dl = 'M' + lip.map(q => (q[0] * 100).toFixed(2) + ' ' + (q[1] * 100).toFixed(2)).join('L');
    const uid = 'shh' + Math.floor(r() * 1e9);
    return '<svg class="sh-hole" viewBox="-8 -8 116 116" preserveAspectRatio="none" aria-hidden="true"><defs>' +
      '<radialGradient id="' + uid + 'f" cx="50%" cy="50%" r="72%"><stop offset="0" stop-color="#0d0d10"/><stop offset=".55" stop-color="#050506"/><stop offset="1" stop-color="#000"/></radialGradient>' +
      '<linearGradient id="' + uid + 'l" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#9a9aa6" stop-opacity="0"/><stop offset=".35" stop-color="#9a9aa6" stop-opacity=".22"/><stop offset=".7" stop-color="#9a9aa6" stop-opacity=".12"/><stop offset="1" stop-color="#9a9aa6" stop-opacity="0"/></linearGradient></defs>' +
      '<path d="' + d + '" fill="url(#' + uid + 'f)"/>' +
      '<path d="' + dl + '" fill="none" stroke="url(#' + uid + 'l)" stroke-width="1" vector-effect="non-scaling-stroke"/></svg>';
  }
  // дыра — в слое осколков, под ними и под самой обложкой; обложка над ней качается, а дыра стоит
  const holeEls = new Map();
  function holes() {
    const host = holder(), seen = new Set();
    document.querySelectorAll('#music .mu-stage--small').forEach(stage => {
      const sl = stage.querySelector('.mu-sleeve--small'), id = stage.dataset.a || '';
      if (!host || !sl || !sl.querySelector('img.mu-cover')) return;
      seen.add(id);
      let el = holeEls.get(id);
      if (!el || el.parentNode !== host) {
        if (el) el.remove();
        const box = document.createElement('div'); box.className = 'sh-hole-box'; box.innerHTML = holeSvg(id);
        el = box; holeEls.set(id, el); host.prepend(el);
      }
      const r = sl.offsetParent ? stage.getBoundingClientRect() : null;
      if (!r || !r.width) { el.style.display = 'none'; return; }
      const w = sl.offsetWidth, h = sl.offsetHeight, x = r.left + (r.width - w) / 2, y = r.top + (r.height - h) / 2;
      el.style.display = ''; el.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)'; el.style.width = w + 'px'; el.style.height = h + 'px';
    });
    holeEls.forEach((el, id) => { if (!seen.has(id)) { el.remove(); holeEls.delete(id); } });
  }
  addEventListener('scroll', () => requestAnimationFrame(holes), { capture: true, passive: true });
  addEventListener('resize', () => requestAnimationFrame(holes));
  setInterval(holes, 400);
  function decorate() {
    holes();
    states.forEach(st => {
      const stage = slotStage(st.id);
      if (!stage) return;
      const sleeve = stage.querySelector('.mu-sleeve--small');
      if (st.done) { if (sleeve && !sleeve.querySelector('.sh-seams')) sleeve.appendChild(seamSvg(st.cr, sleeve)); }
      else { stage.classList.add('is-shattered'); if (sleeve) sleeve.classList.add('is-cracking'); kick(); }
    });
  }
  function watch() {
    const view = document.querySelector('#music .mu-view');
    if (!view) { setTimeout(watch, 500); return; }
    new MutationObserver(decorate).observe(view, { childList: true });
    decorate();
  }
  watch();
  window.NPShatter = { states, _crack: crack, _svg: crackSvg, _seam: seamSvg };
})();

// ── Щупальца из дыры под обложкой ──
// На резких громких местах песни (событие np-beat из плеера) из дыры выстреливают длинные чёрные нити:
// пучками в 2–5 сторон, не дальше полутора ширин обложки. Часть сразу прячется, часть шарит вокруг и уползает.
(function () {
  const tents = [];
  let cv = null, cx = null, raf = 0, lastBurst = 0;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  function layer() {
    const host = (window.NPMgla && NPMgla.world && NPMgla.world()) || document.getElementById('sh-world');
    if (!host) return null;
    if (!cv) { cv = document.createElement('canvas'); cv.className = 'sh-tent'; cv.setAttribute('aria-hidden', 'true'); cx = cv.getContext('2d'); }
    // над дырой, под осколками
    const holeLast = [...host.querySelectorAll('.sh-hole-box')].pop();
    if (cv.parentNode !== host || cv.previousElementSibling !== holeLast) { if (holeLast) holeLast.after(cv); else host.prepend(cv); }
    const dpr = Math.min(2, devicePixelRatio || 1), W = Math.round(innerWidth * dpr), H = Math.round(innerHeight * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return cv;
  }
  function coverRect() {
    const st = document.querySelector('#music .mu-stage--small');
    if (!st || !st.querySelector('img.mu-cover')) return null;
    const r = st.getBoundingClientRect();
    return r.width && r.bottom > 0 && r.top < innerHeight ? r : null;
  }
  document.addEventListener('np-beat', e => {
    const now = performance.now();
    if (reduce() || now - lastBurst < 800 || tents.length > 10) return;
    const r = coverRect(); if (!r || !layer()) return;
    lastBurst = now;
    const s = (e.detail && e.detail.s) || 0.8, cxp = r.left + r.width / 2, cyp = r.top + r.height / 2, side = r.width;
    // сколько сторон: обычно 2–3, изредка 4–5; стороны — в одном секторе, не во все разом
    const nG = Math.random() < 0.12 ? 4 + (Math.random() < 0.4 ? 1 : 0) : 2 + (Math.random() < 0.45 ? 1 : 0);
    const center = rnd(0, Math.PI * 2), spread = rnd(1.4, 2.6);
    for (let g = 0; g < nG; g++) {
      const ang = center + (nG === 1 ? 0 : (g / (nG - 1) - 0.5) * spread) + rnd(-0.2, 0.2);
      const n = 1 + Math.floor(Math.random() * (Math.random() < 0.5 ? 2 : 3));
      for (let k = 0; k < n; k++) {
        const a = ang + rnd(-0.22, 0.22);
        // корень — внутри дыры, ближе к краю в свою сторону
        const bx = cxp + Math.cos(a) * side * rnd(0.1, 0.38), by = cyp + Math.sin(a) * side * rnd(0.1, 0.38);
        const L = side * rnd(0.7, 1.5) * (0.7 + 0.3 * s);
        tents.push({ bx, by, a, a0: a, L, len: 0, t0: now + rnd(0, 90), mode: Math.random() < 0.45 ? 'snap' : 'probe',
          hold: rnd(500, 1500), w: rnd(2.6, 4.4), ph: rnd(0, 6.28), f: rnd(5, 9), state: 'out', ox: cxp, oy: cyp });
      }
    }
    if (!raf) raf = requestAnimationFrame(frame);
  });
  function frame(now) {
    raf = 0;
    if (!layer()) { tents.length = 0; return; }
    const r = coverRect();
    cx.clearRect(0, 0, innerWidth, innerHeight);
    for (let i = tents.length - 1; i >= 0; i--) {
      const t = tents[i], age = now - t.t0;
      if (age < 0) continue;
      // обложка уехала прокруткой — корни едут за ней
      if (r) { const ncx = r.left + r.width / 2, ncy = r.top + r.height / 2; t.bx += ncx - t.ox; t.by += ncy - t.oy; t.ox = ncx; t.oy = ncy; }
      if (t.state === 'out') {
        // выстрел: резко, с перехлёстом
        const k = Math.min(1, age / 170);
        t.len = t.L * (1 - Math.pow(1 - k, 3)) * (1 + 0.08 * Math.sin(k * Math.PI));
        if (k >= 1) { t.state = t.mode === 'snap' ? 'in' : 'probe'; t.ts = now; }
      } else if (t.state === 'probe') {
        // шарит: кончик ищет, длина дышит
        const u = (now - t.ts) / 1000;
        t.a = t.a0 + 0.5 * Math.sin(u * 2.1 + t.ph) * Math.sin(u * 0.9);
        t.len = t.L * (0.8 + 0.2 * Math.sin(u * 3.3 + t.ph));
        if (now - t.ts > t.hold) { t.state = 'in'; t.ts = now; t.lenIn = t.len; }
      } else {
        // назад: первые — мгновенно, шарившие — уползают
        const dur = t.mode === 'snap' ? 140 : 650, k = Math.min(1, (now - t.ts) / dur);
        t.len = (t.lenIn || t.L) * (1 - (t.mode === 'snap' ? k * k : k * (2 - k)));
        if (k >= 1) { tents.splice(i, 1); continue; }
      }
      draw(t, now);
      // кончик раздвигает мглу — чёрная нить проступает на просвете, а не тонет в тьме
      if (t.state !== 'in' && window.NPMgla && NPMgla.stir && ((t.st = (t.st || 0) + 1) % 3 === 0)) {
        const ex = t.bx + Math.cos(t.a) * t.len, ey = t.by + Math.sin(t.a) * t.len;
        NPMgla.stir(ex, ey, Math.cos(t.a) * 160, Math.sin(t.a) * 160, 0.35, 34);
      }
    }
    if (tents.length) raf = requestAnimationFrame(frame); else cx.clearRect(0, 0, innerWidth, innerHeight);
  }
  function draw(t, now) {
    const S = 18, T = now / 1000, pts = [];
    const ca = Math.cos(t.a), sa = Math.sin(t.a);
    for (let s = 0; s <= S; s++) {
      const u = s / S, d = u * t.len;
      // извивается волной, бегущей к кончику; кончик гуляет сильнее
      const wv = Math.sin(u * t.f - T * 9 + t.ph) * (2 + u * u * 16) + Math.sin(u * 2.3 + T * 3 + t.ph) * u * 10;
      pts.push([t.bx + ca * d - sa * wv, t.by + sa * d + ca * wv]);
    }
    cx.lineCap = 'round'; cx.lineJoin = 'round';
    for (let s = 0; s < S; s++) {
      const u = s / S, wdt = t.w * (1 - u) + 0.4;
      cx.beginPath(); cx.moveTo(pts[s][0], pts[s][1]); cx.lineTo(pts[s + 1][0], pts[s + 1][1]);
      // едва заметный холодный ореол — чтобы чёрное читалось и на чёрном
      cx.strokeStyle = 'rgba(150, 160, 175, 0.16)'; cx.lineWidth = wdt + 2.4; cx.stroke();
      cx.strokeStyle = '#020203'; cx.lineWidth = wdt; cx.stroke();
    }
  }
})();
