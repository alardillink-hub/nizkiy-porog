// Черта у выбранного названия на экране произведений.
// Когда название встаёт в центр, из-за левого края к нему приплывает тонкая черта: её несёт течение,
// она кувыркается и кренится, как палочка в воде, и мягко садится вертикально слева от названия —
// ровно от верха названия до низа подписи. Название ушло из центра — черту уносит обратно за край,
// а к новому приплывает новая, со своей дорогой. Работает и при «уменьшить движение» (так задумано).
(function () {
  const lines = [];
  let raf = 0, last = 0, target = null;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const scr = () => document.getElementById('works-screen');

  function spot(li) {
    const nw = li && li.querySelector('.ws-nw'), meta = li && li.querySelector('.ws-meta');
    if (!nw) return null;
    const a = nw.getBoundingClientRect(), b = meta ? meta.getBoundingClientRect() : a;
    if (!a.height) return null;
    const top = a.top + a.height * 0.08, bot = Math.max(a.bottom, b.bottom);
    return { x: Math.min(a.left, b.left) - Math.max(12, a.height * 0.2), y: (top + bot) / 2, h: Math.max(16, bot - top) };
  }
  function arrive(li) {
    const s = spot(li);
    if (!s) return;
    const fromY = s.y + rnd(-0.32, 0.32) * innerHeight;
    lines.push({
      li, mode: 'in', x: -40 - rnd(0, 80), y: fromY, h: s.h, vx: rnd(260, 460), vy: rnd(-60, 60) - (fromY - s.y) * 0.25,
      a: rnd(-1.4, 1.4), w: rnd(-2.5, 2.5), t: 0, ph: [rnd(0, 6.28), rnd(0, 6.28), rnd(0, 6.28), rnd(0, 6.28)], amp: rnd(0.7, 1.3),
      el: make(s.h)
    });
    kick();
  }
  function make(h) {
    const el = document.createElement('div');
    el.className = 'ws-drift'; el.setAttribute('aria-hidden', 'true'); el.style.height = h + 'px';
    document.body.appendChild(el);
    return el;
  }
  function leave(l) {
    if (l.mode === 'out') return;
    l.mode = 'out'; l.t = 0;
    l.vx -= rnd(40, 140); l.vy += rnd(-60, 60); l.w += rnd(-2.4, 2.4);
  }
  function onCenter(li) {
    if (li === target) return;
    target = li;
    lines.forEach(leave);
    if (li && !scr()?.hidden) arrive(li);
  }
  document.addEventListener('np-ws-center', e => onCenter(e.detail));

  function step(l, dt) {
    l.t += dt;
    const T = performance.now() / 1000;
    if (l.mode === 'out') {
      // течение уносит влево: тянет, крутит, качает вверх-вниз
      l.vx += (-520 - l.vx * 0.4) * dt;
      l.vy += (110 * Math.sin(T * 0.9 + l.ph[0]) * l.amp - l.vy * 0.8) * dt;
      l.w += (2.2 * Math.sin(T * 1.3 + l.ph[1]) * l.amp - l.w * 0.6) * dt;
      l.x += l.vx * dt; l.y += l.vy * dt; l.a += l.w * dt;
      return l.x > -120 - l.h;
    }
    const s = spot(l.li);
    if (!s) { leave(l); return true; }
    l.h += (s.h - l.h) * Math.min(1, dt * 6); l.el.style.height = l.h.toFixed(1) + 'px';
    const dx = s.x - l.x, dy = s.y - l.y, dist = Math.hypot(dx, dy);
    const far = Math.min(1, dist / 260), near = 1 - Math.min(1, dist / 220);
    if (l.mode === 'sat') {
      // сидит на месте и идёт за названием, когда барабан чуть доворачивается
      l.x += dx * Math.min(1, dt * 14); l.y += dy * Math.min(1, dt * 14); l.a *= 1 - Math.min(1, dt * 10);
      return true;
    }
    // к месту — вязкая пружина; вдали сильнее течение, вблизи — успокаивается
    const k = 7, c = 2 * Math.sqrt(k) * (0.55 + 0.4 * near);
    const flowX = 260 * far * l.amp * Math.sin(T * 0.8 + l.ph[0] + l.y * 0.01);
    const flowY = 320 * far * l.amp * Math.sin(T * 0.65 + l.ph[1] + l.x * 0.012);
    l.vx += (k * dx - c * l.vx + flowX) * dt;
    l.vy += (k * dy - c * l.vy + flowY) * dt;
    // поворот: вдали крутит течение и собственный ход, у места выпрямляется всё упрямее
    const kr = 1.5 + 40 * near * near, cr = 1.2 + 8 * near;
    const twist = far * (2.6 * l.amp * Math.sin(T * 1.1 + l.ph[2]) + 0.004 * l.vy - 0.002 * l.vx * Math.sin(l.a));
    l.w += (-kr * Math.sin(l.a) - cr * l.w + twist) * dt;
    l.x += l.vx * dt; l.y += l.vy * dt; l.a += l.w * dt;
    if (dist < 0.6 && Math.hypot(l.vx, l.vy) < 6 && Math.abs(l.a) < 0.006 && Math.abs(l.w) < 0.05) { l.mode = 'sat'; l.vx = l.vy = l.w = 0; }
    return true;
  }
  function frame(now) {
    raf = 0;
    const dt = last ? Math.min(0.033, (now - last) / 1000) : 0.016; last = now;
    const S = scr();
    for (let i = lines.length - 1; i >= 0; i--) {
      const l = lines[i];
      const keep = step(l, dt) && S && !S.hidden;
      if (!keep) { l.el.remove(); lines.splice(i, 1); continue; }
      l.el.style.transform = 'translate(' + (l.x - 0.5).toFixed(2) + 'px,' + (l.y - l.h / 2).toFixed(2) + 'px) rotate(' + l.a.toFixed(4) + 'rad)';
    }
    if (S && S.hidden) target = null;
    if (lines.length) raf = requestAnimationFrame(frame); else last = 0;
  }
  function kick() { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } }
  // экран произведений открылся снова — черта приплывает к тому, что в центре
  setInterval(() => {
    const S = scr();
    if (!S || S.hidden) { if (target) { target = null; lines.forEach(leave); kick(); } return; }
    const c = S.querySelector('.ws-reel .ws-item.is-center') || S.querySelector('.ws-item.is-center');
    if (c && c !== target) onCenter(c);
  }, 300);
})();
