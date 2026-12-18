// Закладка.
// Навёл курсор на «сделать закладку» — кнопка ездит за мышью по вертикали, строка текста
// напротив неё подсвечивается (полоса поверх строки: ярче и лёгкое свечение).
// Клик — красная лента от верха экрана до этой строки. Закладка привязана к тексту
// (эпизод, сцена, строка, символ), хранится в браузере читателя, по ней же делается ярлык.

(function () {
  const KEY = scopedKey('nizkiy-porog-bookmarks');
  const LINE_SEL = '.scene-title, .action-line, .dialogue-line, .name, .plaque';
  const btn = document.getElementById('bookmark-btn');
  if (!btn) return;

  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };
  const readerKey = () => (typeof getReaderId === 'function' ? getReaderId() : 'anon');
  function allMarks() { try { return JSON.parse(ls.get(KEY) || '{}'); } catch (e) { return {}; } }
  function getMark() { return allMarks()[readerKey()] || null; }
  function setMark(m) { const all = allMarks(); if (m) all[readerKey()] = m; else delete all[readerKey()]; ls.set(KEY, JSON.stringify(all)); }

  const curPage = () => document.querySelector('.scene-page.current');
  // строки сцены верхнего уровня (вложенные «Вика:» внутри строки не считаем отдельно)
  function linesOf(page) {
    return [...page.querySelectorAll(LINE_SEL)].filter(el => !el.parentElement.closest(LINE_SEL) && el.textContent.trim());
  }

  // ── Экранные строки ───────────────────────────────────────
  // Строка абзаца = прямоугольники текста с одинаковым верхом.
  function rowsOf(el) {
    const r = document.createRange();
    r.selectNodeContents(el);
    const rows = [];
    for (const q of r.getClientRects()) {
      if (q.width < 1 || q.height < 1) continue;
      const row = rows.find(x => Math.abs(x.top - q.top) < q.height * 0.5);
      if (row) { row.left = Math.min(row.left, q.left); row.right = Math.max(row.right, q.right); row.bottom = Math.max(row.bottom, q.bottom); row.top = Math.min(row.top, q.top); }
      else rows.push({ top: q.top, bottom: q.bottom, left: q.left, right: q.right });
    }
    return rows;
  }
  // Ближайшая к высоте y строка текста в текущей сцене.
  function rowAt(y) {
    const page = curPage();
    if (!page) return null;
    let best = null, bestD = Infinity;
    for (const el of linesOf(page)) {
      const b = el.getBoundingClientRect();
      if (b.bottom < y - 80 || b.top > y + 80) continue;
      for (const row of rowsOf(el)) {
        const d = Math.abs((row.top + row.bottom) / 2 - y);
        if (d < bestD) { bestD = d; best = { row, line: el, page }; }
      }
    }
    return best && bestD < 60 ? best : null;
  }

  // ── Подсветка строки ──────────────────────────────────────
  // Буквы строки подсвечиваются средствами браузера (CSS Highlight API): ярче и лёгкое
  // свечение. Страница не перестраивается. Переход между строками — три ступени яркости.
  const HL = !!(window.CSS && CSS.highlights && window.Highlight);
  const LEVELS = [1, 2, 3];
  const lit = [];            // { key, range, level, target }
  let litTimer = 0;
  function rowRange(hit) {
    const { row, line } = hit;
    const y = (row.top + row.bottom) / 2;
    const at = (x) => {
      if (document.caretRangeFromPoint) { const c = document.caretRangeFromPoint(x, y); return c && line.contains(c.startContainer) ? [c.startContainer, c.startOffset] : null; }
      if (document.caretPositionFromPoint) { const c = document.caretPositionFromPoint(x, y); return c && line.contains(c.offsetNode) ? [c.offsetNode, c.offset] : null; }
      return null;
    };
    const s0 = at(row.left + 1), e0 = at(row.right - 1);
    const r = document.createRange();
    if (!s0 || !e0) { r.selectNodeContents(line); return r; }
    r.setStart(s0[0], s0[1]);
    // конец строки: позиция у правого края указывает перед последним символом
    let en = e0[0], eo = e0[1];
    if (en.nodeType === 3 && eo < en.length) eo += 1;
    try { r.setEnd(en, eo); } catch (e) { r.selectNodeContents(line); }
    if (r.collapsed) r.selectNodeContents(line);
    return r;
  }
  function paintLit() {
    ['bm', 'bmd'].forEach(fam => LEVELS.forEach(lv => {
      const name = fam + '-' + lv;
      const rs = lit.filter(x => x.fam === fam && x.level === lv).map(x => x.range);
      if (rs.length) CSS.highlights.set(name, new Highlight(...rs));
      else CSS.highlights.delete(name);
    }));
  }
  function stepLit() {
    litTimer = 0;
    let moving = false;
    for (let i = lit.length - 1; i >= 0; i--) {
      const x = lit[i];
      if (x.level < x.target) { x.level++; moving = true; }
      else if (x.level > x.target) { x.level--; moving = true; }
      if (x.level === 0 && x.target === 0) lit.splice(i, 1);
    }
    paintLit();
    if (moving || lit.some(x => x.level !== x.target)) litTimer = setTimeout(stepLit, 34);
  }
  function kickLit() { if (!litTimer) litTimer = setTimeout(stepLit, 0); }

  const band = document.createElement('div');   // запасной вариант для браузеров без Highlight API
  band.id = 'bm-band';
  band.setAttribute('aria-hidden', 'true');
  band.innerHTML = '<i class="bm-lift"></i><i class="bm-glow"></i>';
  if (!HL) document.body.appendChild(band);

  let shown = null;
  function showBand(hit) {
    const key = hit ? hit.line.dataset.bmKey || (hit.line.dataset.bmKey = Math.random().toString(36).slice(2)) : '';
    const rowKey = hit ? key + ':' + Math.round(hit.row.top + (hit.line.closest('.scene-page')?.scrollTop || 0)) : '';
    if (HL) {
      if (shown && shown.rowKey === rowKey) return;
      lit.forEach(x => { x.target = 0; });
      if (hit) {
        const same = lit.find(x => x.key === rowKey);
        if (same) same.target = 3;
        else lit.push({ key: rowKey, range: rowRange(hit), level: 0, target: 3, fam: hit.line.matches('.dialogue-line, .name') ? 'bmd' : 'bm' });
      }
      shown = hit ? { rowKey } : null;
      kickLit();
      return;
    }
    if (!hit) { band.classList.remove('on'); shown = null; return; }
    const { row } = hit;
    const pad = 6;
    band.style.width = (row.right - row.left + pad * 2) + 'px';
    band.style.height = (row.bottom - row.top + 4) + 'px';
    band.style.transform = 'translate(' + (row.left - pad) + 'px,' + (row.top - 2) + 'px)';
    if (!shown) { band.style.transition = 'none'; void band.offsetWidth; band.style.transition = ''; }
    band.classList.add('on');
    shown = { rowKey };
  }

  // ── Кнопка ездит за мышью ─────────────────────────────────
  let active = false, raf = 0, lastY = 0;
  const arrows = [document.createElement('div'), document.createElement('div')];
  arrows[0].className = 'bookmark-arrow up';
  arrows[1].className = 'bookmark-arrow down';
  function placeArrows() {
    const r = btn.getBoundingClientRect();
    arrows[0].style.top = (r.top - 20) + 'px';
    arrows[1].style.top = (r.bottom + 13) + 'px';
    arrows.forEach(a => { a.style.left = (r.left + r.width / 2 - 5) + 'px'; });
  }
  // Поле слева от текста: невидимая полоса, где ленточка оживает и едет за мышью.
  // На устройствах без мыши (и на узком экране) — круглая кнопка внизу.
  const gutter = document.getElementById('bm-gutter');
  const touchMode = () => window.matchMedia('(hover: none), (max-width: 700px)').matches;
  function colLeft() {
    const inner = document.querySelector('.scene-page.current .scene-inner');
    const r = inner && inner.getBoundingClientRect();
    return r && r.width ? r.left : Math.max(120, window.innerWidth / 2 - 320);
  }
  let minTop = 56;
  function placeIdle() {
    const touch = touchMode();
    btn.classList.toggle('is-touch', touch);
    if (touch) { btn.style.left = ''; btn.style.top = ''; if (gutter) gutter.style.display = 'none'; return; }
    const left = colLeft();
    // центр значка — ровно над центром настоящей ленты (лента: left −56px, ширина 18px от колонки)
    const rib = document.querySelector('.scene-page.current .bookmark-ribbon');
    const rr = rib && rib.getBoundingClientRect();
    // там, где уже висит лента, места для новой нет: значок и поле — только ниже её конца,
    // чтобы по самой ленте можно было щёлкать (двойной щелчок её снимает)
    minTop = Math.max(56, rr && rr.height && rr.top < window.innerHeight ? rr.bottom + 10 : 0);
    const blocked = minTop > window.innerHeight - 60;
    btn.classList.toggle('is-blocked', blocked);
    if (blocked && active) stop();
    const cx = rr && rr.width ? rr.left + rr.width / 2 : left - 56 + 9;
    btn.style.left = Math.max(4, Math.round(cx - (btn.offsetWidth || 34) / 2)) + 'px';
    // в покое значок остаётся там, где его оставили (сначала — чуть выше середины экрана)
    const cur = parseFloat(btn.style.top);
    const want = isNaN(cur) ? window.innerHeight * 0.45 : cur;
    const maxTop = window.innerHeight - (btn.offsetHeight || 40) - 16;
    btn.style.top = Math.round(Math.max(minTop, Math.min(maxTop, want))) + 'px';
    if (gutter) {
      gutter.style.display = blocked ? 'none' : '';
      gutter.style.top = minTop + 'px';
      // у сцены с наброском с доски поле закладки — только узкая полоса у ленты, левее — пункты наброска
      const om = !!document.querySelector('.scene-page.current.has-om'), gw = om ? 62 : 112;
      gutter.style.left = Math.max(0, left - gw - 8) + 'px';
      gutter.style.width = Math.min(gw, left) + 'px';
    }
  }
  placeIdle();
  window.addEventListener('resize', placeIdle);
  let scrollRaf = 0;
  document.addEventListener('scroll', () => { if (!scrollRaf) scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; placeIdle(); }); }, { capture: true, passive: true });
  // колонка текста сдвигается, когда открываются боковые панели: ленточка — следом, сразу
  const sc = document.getElementById('scene-container');
  if (sc && window.ResizeObserver) new ResizeObserver(placeIdle).observe(sc);
  const LAYOUT = /^(margin|padding|width|max-width|left|right|transform|translate)/;
  let follow = 0;
  document.addEventListener('transitionrun', e => {
    if (!LAYOUT.test(e.propertyName) || e.target.closest?.('#bookmark-btn, #toolbar, .player')) return;
    follow = 40; // ~0,7 с покадрово, пока панель выезжает
    const tick = () => { placeIdle(); if (--follow > 0) requestAnimationFrame(tick); };
    tick();
  }, true);
  document.addEventListener('transitionend', e => { if (LAYOUT.test(e.propertyName)) placeIdle(); }, true);
  setInterval(placeIdle, 700);
  function frame() {
    raf = 0;
    const h = btn.offsetHeight || 33;
    const top = Math.max(minTop, Math.min(window.innerHeight - h - 16, lastY - h / 2));
    btn.style.top = top + 'px';
    placeIdle();
    placeArrows();
    showBand(rowAt(top + h / 2));
  }
  function schedule() { if (!raf) raf = requestAnimationFrame(frame); }
  function start(e) {
    if (active || btn.classList.contains('is-touch')) return;
    active = true;
    btn.classList.add('is-active');
    lastY = e ? e.clientY : btn.getBoundingClientRect().top + btn.offsetHeight / 2;
    arrows.forEach(a => document.body.appendChild(a));
    schedule();
  }
  function stop() {
    if (!active) return;
    active = false;
    btn.classList.remove('is-active');
    arrows.forEach(a => a.remove());
    showBand(null);
  }
  btn.addEventListener('mouseenter', start);
  if (gutter) {
    gutter.addEventListener('mouseenter', start);
    gutter.addEventListener('click', () => btn.click());
  }
  document.addEventListener('mousemove', (e) => {
    if (!active) return;
    const r = btn.getBoundingClientRect(), g = gutter && gutter.getBoundingClientRect();
    const left = Math.min(r.left, g && g.width ? g.left : r.left) - 16;
    const right = Math.max(r.right, g && g.width ? g.right : r.right) + 16;
    // увёл курсор с поля — ленточка остаётся на месте
    if (e.clientX < left || e.clientX > right) { stop(); return; }
    lastY = e.clientY;
    schedule();
  });
  document.addEventListener('mouseleave', stop);
  window.addEventListener('blur', stop);
  // прокрутка сцены под неподвижной кнопкой — строка напротив меняется
  document.addEventListener('scroll', () => { if (active) schedule(); }, true);

  // ── Якорь в тексте ────────────────────────────────────────
  function textOffset(line, node, off) {
    const w = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    let n, pos = 0;
    while ((n = w.nextNode())) { if (n === node) return pos + off; pos += n.length; }
    return 0;
  }
  function pointAt(line, off) {
    const w = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    let n, pos = 0, last = null;
    while ((n = w.nextNode())) {
      if (off < pos + n.length) return { node: n, off: off - pos };
      pos += n.length; last = n;
    }
    return last ? { node: last, off: Math.max(0, last.length - 1) } : null;
  }
  function anchorFrom(hit) {
    const { row, line, page } = hit;
    const y = (row.top + row.bottom) / 2;
    let node = null, off = 0;
    if (document.caretRangeFromPoint) {
      const c = document.caretRangeFromPoint(row.left + 2, y);
      if (c && line.contains(c.startContainer)) { node = c.startContainer; off = c.startOffset; }
    } else if (document.caretPositionFromPoint) {
      const c = document.caretPositionFromPoint(row.left + 2, y);
      if (c && line.contains(c.offsetNode)) { node = c.offsetNode; off = c.offset; }
    }
    const pages = [...document.querySelectorAll('.scene-page')];
    const lines = linesOf(page);
    const charOff = node && node.nodeType === 3 ? textOffset(line, node, off) : 0;
    return {
      episode: typeof currentEpisode !== 'undefined' ? currentEpisode : 2,
      scene: pages.indexOf(page),
      line: lines.indexOf(line),
      off: charOff,
      snippet: line.textContent.slice(charOff, charOff + 40),
      ratio: page.scrollTop / Math.max(1, page.scrollHeight - page.clientHeight),
      ts: Date.now()
    };
  }
  // Где сейчас на странице строка закладки: { page, line, y } — y от верха содержимого сцены.
  function resolve(mark) {
    const page = document.querySelectorAll('.scene-page')[mark.scene];
    if (!page) return null;
    const lines = linesOf(page);
    let line = lines[mark.line];
    let off = mark.off || 0;
    // текст могли поправить — ищем по кусочку строки
    if (mark.snippet && (!line || line.textContent.slice(off, off + mark.snippet.length) !== mark.snippet)) {
      const found = lines.find(l => l.textContent.includes(mark.snippet));
      if (found) { line = found; off = found.textContent.indexOf(mark.snippet); }
    }
    const pr = page.getBoundingClientRect();
    if (!line) return { page, line: null, y: (page.scrollHeight - page.clientHeight) * (mark.ratio ?? mark.scroll ?? 0) + page.clientHeight * 0.4 };
    const pt = pointAt(line, off);
    let rect = null;
    if (pt) {
      const r = document.createRange();
      r.setStart(pt.node, pt.off);
      r.setEnd(pt.node, Math.min(pt.node.length, pt.off + 1));
      rect = [...r.getClientRects()].find(q => q.height > 0) || null;
    }
    rect = rect || line.getBoundingClientRect();
    return { page, line, y: rect.top - pr.top + page.scrollTop + rect.height / 2 };
  }

  // ── Лента ─────────────────────────────────────────────────
  function clothPhysics(ribbon, h) {
    const segments = Math.max(16, Math.min(48, Math.round(h / 28)));
    const segH = h / segments;
    const pts = [];
    for (let i = 0; i <= segments; i++) pts.push({ x: 12, y: i * segH, px: 12, py: i * segH, pin: i === 0 });
    const path = ribbon.querySelector('path');
    let still = 0;
    // Курсор не толкает ткань сам по себе: только лёгкий импульс, пропорциональный
    // горизонтальной скорости пересечения, с жёстким потолком.
    ribbon.addEventListener('pointermove', e => {
      const r = ribbon.getBoundingClientRect();
      const my = ((e.clientY - r.top) / r.height) * h;
      const imp = Math.max(-0.9, Math.min(0.9, (e.movementX || 0) * 0.05));
      if (Math.abs(imp) < 0.02) return;
      pts.forEach((p, i) => {
        if (p.pin) return;
        const f = Math.max(0, 1 - Math.abs(p.y - my) / 140) * Math.min(1, i / 4);
        p.px -= imp * f;
      });
      still = 0; kick();
    });
    let running = false;
    function kick() { if (!running) { running = true; requestAnimationFrame(sim); } }
    function sim() {
      if (!ribbon.isConnected) { running = false; return; }
      let moved = 0;
      for (const p of pts) {
        if (p.pin) continue;
        let vx = (p.x - p.px) * 0.93;
        const vy = (p.y - p.py) * 0.93;
        vx = Math.max(-1.2, Math.min(1.2, vx));
        p.px = p.x; p.py = p.y;
        p.x += vx + (12 - p.x) * 0.025;
        p.y += vy + 0.12;
        p.x = Math.max(7, Math.min(17, p.x));
        moved += Math.abs(vx) + Math.abs(vy);
      }
      for (let k = 0; k < 3; k++) {
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i], b = pts[i + 1];
          const dx = b.x - a.x, dy = b.y - a.y, dist = Math.hypot(dx, dy) || 1;
          const diff = (segH - dist) / dist * 0.5;
          if (!a.pin) { a.x -= dx * diff; a.y -= dy * diff; }
          if (!b.pin) { b.x += dx * diff; b.y += dy * diff; }
        }
      }
      const last = pts[pts.length - 1], notch = 18;
      path.setAttribute('d', 'M' + pts.map(p => (p.x - 8).toFixed(1) + ',' + p.y.toFixed(1)).join(' L') +
        ' L' + (last.x - 10).toFixed(1) + ',' + (last.y + notch).toFixed(1) +
        ' L' + last.x.toFixed(1) + ',' + (last.y + 4).toFixed(1) +
        ' L' + (last.x + 10).toFixed(1) + ',' + (last.y + notch).toFixed(1) +
        ' L' + pts.slice().reverse().map(p => (p.x + 8).toFixed(1) + ',' + p.y.toFixed(1)).join(' L') + ' Z');
      // лента успокоилась и её не трогают — перестаём считать (не грузим процессор)
      still = moved < 0.05 ? still + 1 : 0;
      if (still > 30) { running = false; return; }
      requestAnimationFrame(sim);
    }
    kick();
  }

  function ribbonPath(h) {
    const N = Math.max(24, Math.min(400, Math.round(h / 12)));
    const L = [], R = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N, y = t * h;
      const wave = Math.sin(t * Math.PI * 1.6) * 1.8 * Math.sin(t * Math.PI);
      const hw = 7.5 - t * 1.2;
      L.push([12 - hw + wave, y]); R.push([12 + hw + wave, y]);
    }
    const notch = 16;
    return 'M' + L.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' L') +
      ' L' + (L[N][0] - 1).toFixed(1) + ',' + (h + notch) + ' L12,' + (h + 2) +
      ' L' + (R[N][0] + 1).toFixed(1) + ',' + (h + notch) +
      ' L' + R.reverse().map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' L') + ' Z';
  }

  function clearRibbons() { document.querySelectorAll('.bookmark-ribbon').forEach(r => r.remove()); dropTag(); tip = null; }

  function drawRibbons(mark) {
    clearRibbons();
    if (!mark || (typeof currentEpisode !== 'undefined' && mark.episode !== currentEpisode)) return;
    const at = resolve(mark);
    if (!at) return;
    const pages = [...document.querySelectorAll('.scene-page')];
    const bmIdx = pages.indexOf(at.page);
    pages.forEach((p, idx) => {
      if (idx > bmIdx) return;
      const inner = p.querySelector('.scene-inner') || p;
      const offset = inner.getBoundingClientRect().top - p.getBoundingClientRect().top + p.scrollTop;
      // в сценах выше — во всю высоту, в сцене закладки — до строки
      const h = idx < bmIdx ? Math.max(p.scrollHeight, p.clientHeight) : Math.max(24, at.y);
      const notch = 16;
      const ribbon = document.createElement('div');
      ribbon.className = 'bookmark-ribbon';
      ribbon.contentEditable = 'false';
      ribbon.setAttribute('aria-label', 'закладка; двойной клик — снять');
      ribbon.innerHTML = '<svg viewBox="0 0 24 ' + (h + notch + 4) + '" preserveAspectRatio="none"><path d="' + ribbonPath(h) + '"/></svg>';
      ribbon.style.height = (h + notch) + 'px';
      ribbon.style.top = (-offset) + 'px';
      ribbon.addEventListener('dblclick', (e) => { e.stopPropagation(); clearRibbons(); setMark(null); });
      inner.appendChild(ribbon);
      if (idx === bmIdx) {
        clothPhysics(ribbon, h);
        tip = { ribbon, inner, h };
        // мышь у конца ленточки — ярлычок выглядывает снова
        ribbon.addEventListener('pointermove', e => { if (e.pointerType !== 'touch' && e.clientY > ribbon.getBoundingClientRect().bottom - 90) showTag(0); });
        ribbon.addEventListener('pointerleave', () => { if (tag && tag.classList.contains('is-on') && !tagHeld) hideTag(1400); });
      }
    });
  }

  // ── Клик: поставить закладку ──────────────────────────────
  // строка для закладки: напротив ленточки; кнопкой внизу или клавишей — в верхней трети экрана
  function bookmarkAt(y, flash) {
    const hit = rowAt(y) || rowAt(y + 30) || rowAt(y - 30);
    if (!hit) return;
    if (flash) { showBand(hit); setTimeout(() => showBand(null), 900); }
    const mark = anchorFrom(hit);
    setMark(mark);
    drawRibbons(mark);
    btn.classList.add('is-done');
    setTimeout(() => btn.classList.remove('is-done'), 900);
    showTag(7000);
  }

  // ── Ярлычок у ленточки ────────────────────────────────────
  // Маленькая бирка выглядывает из-за конца ленточки (слева, на нитке) и предлагает файл-ярлык
  // к этому месту. Едет вместе с текстом; через несколько секунд сама уходит обратно за ленточку
  // (пока на неё навели или в ней фокус — ждёт). Достать снова — навести на конец ленточки.
  // Слева нет места (узкий экран) — встаёт справа от ленточки, поверх поля.
  const I_TAG = '<svg width="13" height="13" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 1.8v7.1M4.2 6.3 7 9.1l2.8-2.8M2.2 10.2v1.6c0 .4.3.7.7.7h8.2c.4 0 .7-.3.7-.7v-1.6"/></svg>';
  const I_OK = '<svg width="13" height="13" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.6 7.4 5.6 10.2 11.4 3.8"/></svg>';
  let tip = null, tag = null, tagT = 0, tagHeld = false;
  function dropTag() { clearTimeout(tagT); if (tag) tag.remove(); tag = null; tagHeld = false; btn.classList.remove('has-tag'); }
  function buildTag() {
    tag = document.createElement('div');
    tag.className = 'bm-tag';
    tag.contentEditable = 'false';
    tag.setAttribute('role', 'group'); tag.setAttribute('aria-label', 'ярлык к закладке');
    tag.innerHTML = '<button type="button" class="bm-tag-go" title="Файл-ссылка на компьютер: откроете его — и читаете с этого места">' + I_TAG + '<span>ярлык сюда</span></button>' +
      '<button type="button" class="bm-tag-x" aria-label="не нужно" title="не нужно">×</button>';
    tag.addEventListener('pointerenter', () => { tagHeld = true; clearTimeout(tagT); });
    tag.addEventListener('pointerleave', () => { tagHeld = false; hideTag(2200); });
    tag.addEventListener('focusin', () => { tagHeld = true; clearTimeout(tagT); });
    tag.addEventListener('focusout', e => { if (!tag.contains(e.relatedTarget)) { tagHeld = false; hideTag(2200); } });
    // щелчки по бирке — не по тексту и не по ленточке (двойной щелчок по ленточке её снимает)
    ['mousedown', 'click', 'dblclick'].forEach(t => tag.addEventListener(t, e => e.stopPropagation()));
    tag.querySelector('.bm-tag-x').addEventListener('click', () => hideTag(0));
    tag.querySelector('.bm-tag-go').addEventListener('click', makeShortcut);
    tag.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); hideTag(0); btn.focus({ preventScroll: true }); } });
  }
  function placeTag() {
    const t = parseFloat(tip.ribbon.style.top) || 0;
    tag.style.top = (t + tip.h - tag.offsetHeight / 2 + 2) + 'px';
    // хватает ли поля слева: ленточка на -56px от текста, бирке нужна её ширина и нитка
    const rr = tip.ribbon.getBoundingClientRect();
    tag.classList.toggle('is-right', rr.left - tag.offsetWidth - 16 < 6);
  }
  function showTag(ms) {
    if (!tip || !tip.ribbon.isConnected || document.body.classList.contains('editor-mode')) return;
    if (!tag) buildTag();
    if (tag.parentNode !== tip.inner) tip.inner.appendChild(tag);
    if (tag.classList.contains('is-done')) return; // только что сохранили — пусть договорит
    placeTag();
    clearTimeout(tagT);
    requestAnimationFrame(() => { if (tag) { tag.classList.add('is-on'); btn.classList.add('has-tag'); } });
    if (ms && !tagHeld) tagT = setTimeout(() => hideTag(0), ms);
  }
  function hideTag(ms) {
    clearTimeout(tagT);
    if (!tag) return;
    const go = () => { if (tag && !tagHeld) tag.classList.remove('is-on'); };
    if (ms) tagT = setTimeout(() => { go(); if (tag && !tag.classList.contains('is-on')) btn.classList.remove('has-tag'); }, ms);
    else { tagHeld = false; tag.classList.remove('is-on'); btn.classList.remove('has-tag'); }
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && tag && tag.classList.contains('is-on')) hideTag(0); });
  btn.addEventListener('click', () => {
    if (btn.classList.contains('is-touch') || !active) { bookmarkAt(window.innerHeight * 0.38, true); return; }
    const h = btn.offsetHeight || 33;
    bookmarkAt(btn.getBoundingClientRect().top + h / 2, false);
  });
  // клавиша B (И в русской раскладке) — закладка на строку в верхней трети экрана
  document.addEventListener('keydown', e => {
    if (e.code !== 'KeyB' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (typeof editorMode !== 'undefined' && editorMode) return;
    if (!document.querySelector('.scene-page.current')) return;
    const ts = document.getElementById('title-screen'), gate = document.getElementById('gate');
    if ((ts && !ts.classList.contains('hidden')) || (gate && !gate.hidden)) return;
    e.preventDefault();
    bookmarkAt(window.innerHeight * 0.38, true);
  });

  // ── Ярлык на компьютер ────────────────────────────────────
  function markUrl(m) {
    return location.origin + location.pathname + (IS_MAIN_SCOPE ? '' : '?w=' + SCOPE_WORK + '&r=' + SCOPE_RED) + '#bm=' + [m.episode, m.scene, m.line, m.off].join('-');
  }
  // Safari пишет файл под временным именем «….download» и дописывает его, пока ссылка жива.
  // Раньше ссылку гасили через полсекунды — файл так и оставался недокачанным «.download».
  // Теперь ссылка живёт минуту, а тип — простой поток байт, чтобы браузер не менял расширение.
  function download(name, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
    a.download = name;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 60000);
  }
  function makeShortcut() {
    const m = getMark();
    if (!m) return;
    const url = markUrl(m);
    const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
    if (mac) {
      download('Низкий порог — дочитать.webloc',
        '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n\t<key>URL</key>\n\t<string>' + url.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</string>\n</dict>\n</plist>\n');
    } else {
      download('Низкий порог — дочитать.url', '[InternetShortcut]\r\nURL=' + url + '\r\n');
    }
    if (navigator.clipboard) navigator.clipboard.writeText(url).catch(() => {});
    // бирка коротко подтверждает и уходит за ленточку
    if (tag) {
      const b = tag.querySelector('.bm-tag-go');
      tag.classList.add('is-done');
      b.innerHTML = I_OK + '<span>сохранено</span>';
      b.title = 'Ярлык скачан, ссылка скопирована';
      clearTimeout(tagT);
      tagT = setTimeout(() => {
        if (!tag) return;
        tagHeld = false; tag.classList.remove('is-on');
        setTimeout(() => { if (!tag) return; tag.classList.remove('is-done'); b.innerHTML = I_TAG + '<span>ярлык сюда</span>'; b.title = 'Файл-ссылка на компьютер: откроете его — и читаете с этого места'; }, 400);
      }, 2200);
    }
  }

  // ── Возврат к закладке ────────────────────────────────────
  function fromHash() {
    const m = location.hash.match(/^#bm=(\d+)-(\d+)-(\d+)-(\d+)/);
    if (m) return { episode: +m[1], scene: +m[2], line: +m[3], off: +m[4] };
    const old = location.hash.match(/^#bm=(\d+)_(\d+)_([\d.]+)/); // ярлыки старой версии
    if (old) return { episode: +old[1], scene: +old[2], line: -1, off: 0, ratio: +old[3] };
    return null;
  }
  function jumpTo(mark) {
    if (!mark || (typeof currentEpisode !== 'undefined' && mark.episode !== currentEpisode)) return;
    const pages = document.querySelectorAll('.scene-page');
    if (!pages[mark.scene]) return;
    if (typeof showScene === 'function' && mark.scene !== currentScene) showScene(mark.scene, 'next');
    setTimeout(() => {
      const at = resolve(mark);
      if (!at) return;
      at.page.scrollTop = Math.max(0, at.y - at.page.clientHeight * 0.4);
      drawRibbons(mark);
    }, 120);
  }
  // loadEpisode зовёт обе функции; ссылка из ярлыка главнее сохранённой закладки
  window.restoreBookmark = function () {
    const h = fromHash();
    // ярлык ведёт в другой эпизод — сначала открыть его (loadEpisode снова вызовет эту функцию)
    if (h && typeof currentEpisode !== 'undefined' && h.episode !== currentEpisode && typeof loadEpisode === 'function'
        && document.querySelector('.episode-item[data-ep="' + h.episode + '"]') && restoreBookmark._ep !== h.episode) {
      restoreBookmark._ep = h.episode;
      document.querySelectorAll('.episode-item').forEach(i => i.classList.toggle('active', +i.dataset.ep === h.episode));
      loadEpisode(h.episode);
      return;
    }
    if (h) {
      const saved = getMark();
      // ярлык со своим местом: показываем его и запоминаем как закладку
      if (!saved || saved.scene !== h.scene || saved.line !== h.line || saved.off !== h.off) {
        if (h.line >= 0) {
          const page = document.querySelectorAll('.scene-page')[h.scene];
          const line = page && linesOf(page)[h.line];
          if (line) h.snippet = line.textContent.slice(h.off, h.off + 40);
        }
        h.ts = Date.now();
        setMark(h);
      }
      jumpTo(getMark());
      return;
    }
    jumpTo(getMark());
  };
  window.restoreFromHash = function () {};

  let rT = 0;
  window.addEventListener('resize', () => {
    clearTimeout(rT);
    rT = setTimeout(() => { if (document.querySelector('.bookmark-ribbon')) drawRibbons(getMark()); }, 200);
  });

  window.Bookmark = { rowAt, resolve, getMark, drawRibbons, litState: () => lit.map(x => ({ level: x.level, text: x.range.toString() })) };
})();
