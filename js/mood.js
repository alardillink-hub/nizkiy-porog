// Характер мглы по сценарию.
// Разметка живёт в тексте: data-mood у .scene-inner — характер всей сцены, data-mood у абзаца (.block) —
// с этого места и до следующей метки; «=» — снова как у сцены. Значение: id характера,
// а после «|» — ручная донастройка: густота, возврат, упрямство, беспокойство (числа через запятую).
// Читатель меток не видит: когда размеченное место доходит до середины экрана, мгла перетекает в новый характер.
(function () {
  const PRESETS = [
    { id: 'clear', name: 'Ясно',  p: { dens: 0.42, ret: 0.45, resist: 0.6, unrest: 0.6, top: 0.3, dust: 1.3, ash: 0.4 } },
    { id: 'haze',  name: 'Дымка', p: { dens: 0.7, ret: 0.7, resist: 0.8, unrest: 0.8, top: 0.7, dust: 1.1, ash: 0.7 } },
    { id: 'mgla',  name: 'Мгла',  p: { dens: 1, ret: 1, resist: 1, unrest: 1, top: 1, dust: 1, ash: 1 } },
    { id: 'hmar',  name: 'Хмарь', p: { dens: 1.35, ret: 2.2, resist: 1.8, unrest: 0.35, top: 1.3, dust: 0.7, ash: 1.4 } },
    { id: 'morok', name: 'Морок', p: { dens: 1.1, ret: 2, resist: 0.8, unrest: 2.4, top: 1.1, dust: 0.9, ash: 1.8 } },
    { id: 'dark',  name: 'Тьма',  p: { dens: 1.7, ret: 4, resist: 3, unrest: 0.6, top: 1.6, dust: 0.3, ash: 0.6 } }
  ];
  const TUNE = [['dens', 'Густота', 0.3, 2], ['ret', 'Возврат', 0.3, 5], ['resist', 'Упрямство', 0.4, 4], ['unrest', 'Беспокойство', 0.2, 3]];
  const byId = id => PRESETS.find(x => x.id === id);
  function parse(v) {
    if (!v || v === '=') return null;
    const [id, tune] = v.split('|'), pr = byId(id) || byId('mgla'), p = Object.assign({}, pr.p);
    if (tune) tune.split(',').forEach((x, i) => { const n = parseFloat(x); if (TUNE[i] && isFinite(n)) p[TUNE[i][0]] = n; });
    return p;
  }
  const label = v => { if (!v || v === '=') return 'как в сцене'; const [id, t] = v.split('|'); return ((byId(id) || {}).name || id) + (t ? ' *' : ''); };
  const page = () => document.querySelector('#scene-container .scene-page.current');
  const inner = pg => pg && pg.querySelector(':scope > .scene-inner');

  // ── Читатель: какой характер сейчас ──
  let key = null;
  function current() {
    const pg = page(), inn = inner(pg);
    if (!inn) return '';
    let v = inn.dataset.mood || '';
    const mid = innerHeight * 0.55;
    for (const b of inn.querySelectorAll(':scope > [data-mood]')) {
      if (b.getBoundingClientRect().top > mid) break;
      v = b.dataset.mood === '=' ? (inn.dataset.mood || '') : b.dataset.mood;
    }
    return v;
  }
  function sync() {
    if (!window.NPMgla || !NPMgla.mood) return;
    // мгла под текстом — только на экране сцен; на других экранах — обычная
    const onScenes = !document.documentElement.classList.contains('works-open') && !document.querySelector('#music:not([hidden])');
    const v = onScenes ? current() : '';
    if (v === key) return;
    key = v; NPMgla.mood(parse(v));
  }
  setInterval(sync, 350);
  document.addEventListener('scroll', () => requestAnimationFrame(sync), { capture: true, passive: true });

  // ── Редактор ──
  const isEd = () => document.body.classList.contains('editor-mode');
  const save = pg => { if (!pg) return; window.pushHistory?.(); pg.dispatchEvent(new Event('input', { bubbles: true })); refresh(); key = null; sync(); };

  // всплывашка выбора характера
  const pop = document.createElement('div');
  pop.id = 'mood-pop'; pop.hidden = true; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Характер мглы');
  document.body.appendChild(pop);
  let popApply = null;
  function openPop(x, y, title, value, apply, canInherit) {
    popApply = apply;
    const [id, tune] = (value || '').split('|');
    const base = byId(id) ? byId(id).p : PRESETS[2].p, cur = parse(value) || base;
    pop.innerHTML = '<div class="mp-h">' + title + '</div><div class="mp-list">' +
      (canInherit ? '<button type="button" data-v="=" class="' + (!value || value === '=' ? 'on' : '') + '">как в сцене</button>' : '') +
      PRESETS.map(pr => '<button type="button" data-v="' + pr.id + '" class="' + (pr.id === id ? 'on' : '') + '">' + pr.name + '</button>').join('') +
      '</div><details class="mp-tune"' + (tune ? ' open' : '') + '><summary>тонкая настройка</summary>' +
      TUNE.map(([k, n, a, b]) => '<label><span>' + n + '</span><input type="range" min="' + a + '" max="' + b + '" step="0.05" data-k="' + k + '" value="' + cur[k] + '"></label>').join('') +
      '</details>' + (value ? '<button type="button" class="mp-del" data-v="">убрать метку</button>' : '');
    pop.hidden = false;
    const w = pop.offsetWidth, h = pop.offsetHeight;
    pop.style.left = Math.max(8, Math.min(innerWidth - w - 8, x)) + 'px';
    pop.style.top = Math.max(8, Math.min(innerHeight - h - 8, y)) + 'px';
    pop.querySelector('.on, button')?.focus();
  }
  const closePop = () => { pop.hidden = true; popApply = null; };
  pop.addEventListener('mousedown', e => e.stopPropagation());
  pop.addEventListener('click', e => {
    const b = e.target.closest('button[data-v]');
    if (!b || !popApply) return;
    popApply(b.dataset.v); closePop();
  });
  pop.addEventListener('change', e => {
    const r = e.target.closest('input[data-k]');
    if (!r || !popApply) return;
    const sel = pop.querySelector('.mp-list .on:not([data-v="="])'), id = sel ? sel.dataset.v : 'mgla';
    const vals = TUNE.map(([k]) => (+pop.querySelector('input[data-k="' + k + '"]').value).toFixed(2));
    popApply(id + '|' + vals.join(','), true);
  });
  document.addEventListener('mousedown', e => { if (!pop.hidden && !pop.contains(e.target)) closePop(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) closePop(); });

  function setBlock(b, v) { if (v) b.dataset.mood = v; else delete b.dataset.mood; }
  function editBlock(b, x, y) {
    const pg = b.closest('.scene-page'), inn = inner(pg);
    if (b.classList.contains('scene-title') || b === inn) {
      openPop(x, y, 'Мгла всей сцены', inn.dataset.mood || 'mgla', (v, keep) => { setBlock(inn, v === '=' ? '' : v); save(pg); if (keep) reopen(); }, false);
    } else {
      openPop(x, y, 'Мгла с этого места', b.dataset.mood || '', (v, keep) => { setBlock(b, v); save(pg); if (keep) reopen(); }, true);
    }
    // ползунки: окно остаётся открытым — значение пишется на каждое изменение
    function reopen() { const r = pop.getBoundingClientRect(); const open = pop.querySelector('details')?.open; editBlock(b, r.left, r.top); if (open) pop.querySelector('details').open = true; }
  }

  // метка на полях: кнопка у абзаца под курсором + постоянные значки у размеченных
  const gut = document.createElement('button');
  gut.type = 'button'; gut.id = 'mood-gut'; gut.hidden = true; gut.setAttribute('aria-label', 'мгла с этого места'); gut.dataset.tip = 'мгла с этого места';
  gut.innerHTML = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><path d="M2 6c2-1.5 4-1.5 6 0s4 1.5 6 0M2 10c2-1.5 4-1.5 6 0s4 1.5 6 0"/></svg>';
  document.body.appendChild(gut);
  let gutFor = null;
  const GX = 92; // от левого края текста: левее кнопки вставки, чтобы не наслаивались
  const isPara = b => b && b.nodeType === 1 && !b.matches('.rate-wrap, .bookmark-ribbon, .sd-mark, .bd-om, .a-note, canvas');
  const blockOf = t => { const inn = t && t.closest && t.closest('.scene-page.current > .scene-inner'); if (!inn) return null; let b = t; while (b && b.parentElement !== inn) b = b.parentElement; return isPara(b) ? b : null; };
  document.addEventListener('mouseover', e => {
    if (!isEd() || gut.contains(e.target)) return;
    const b = blockOf(e.target); if (!b) return;
    const marked = b.dataset.mood || (b.classList.contains('scene-title') && b.parentElement.dataset.mood);
    if (marked) { gut.hidden = true; return; }
    gutFor = b; const r = b.getBoundingClientRect(), ir = b.parentElement.getBoundingClientRect();
    gut.style.left = (ir.left - GX) + 'px'; gut.style.top = (r.top + 2) + 'px'; gut.hidden = false;
  });
  gut.addEventListener('mousedown', e => e.preventDefault());
  gut.addEventListener('click', e => { e.stopPropagation(); if (gutFor) { const r = gut.getBoundingClientRect(); editBlock(gutFor, r.right + 6, r.top); } });

  // значки и скобки размеченных кусков (только в редакторе)
  const layer = document.createElement('div'); layer.id = 'mood-marks'; layer.setAttribute('aria-hidden', 'true');
  document.body.appendChild(layer);
  function refresh() {
    if (!isEd()) { if (layer.firstChild) { layer.textContent = ''; layer._h = ''; } gut.hidden = true; return; }
    const pg = page(), inn = inner(pg);
    if (!inn) { layer.textContent = ''; layer._h = ''; return; }
    const ir = inn.getBoundingClientRect(), marks = [...inn.querySelectorAll(':scope > [data-mood]')];
    const end = (inn.querySelector(':scope > .rate-wrap') || inn).getBoundingClientRect();
    let h = '';
    const title = inn.querySelector(':scope > .scene-title');
    if (inn.dataset.mood && title) { const tr = title.getBoundingClientRect(); h += '<button type="button" class="mm-tag mm-scene" data-i="-1" style="left:' + (ir.left - GX + 26) + 'px;top:' + (tr.top + 4) + 'px">сцена: ' + label(inn.dataset.mood) + '</button>'; }
    marks.forEach((b, i) => {
      const r = b.getBoundingClientRect(), nx = marks[i + 1], bot = nx ? nx.getBoundingClientRect().top - 4 : (inn.querySelector(':scope > .rate-wrap') ? end.top - 6 : end.bottom);
      const v = b.dataset.mood;
      if (v !== '=') h += '<div class="mm-br" style="left:' + (ir.left - GX + 34) + 'px;top:' + r.top + 'px;height:' + Math.max(12, bot - r.top) + 'px"></div>';
      h += '<button type="button" class="mm-tag' + (v === '=' ? ' is-back' : '') + '" data-i="' + i + '" style="left:' + (ir.left - GX + 26) + 'px;top:' + (r.top + 2) + 'px">' + label(v) + '</button>';
    });
    if (h !== layer._h) { layer._h = h; layer.innerHTML = h; } // без лишней перерисовки: щелчок по подписи не теряется
  }
  setInterval(refresh, 500);
  layer.addEventListener('mousedown', e => { if (e.target.closest('.mm-tag')) e.preventDefault(); });
  layer.addEventListener('click', e => {
    const t = e.target.closest('.mm-tag'); if (!t) return;
    e.stopPropagation();
    const inn = inner(page()); if (!inn) return;
    const i = +t.dataset.i, b = i < 0 ? inn.querySelector(':scope > .scene-title') : inn.querySelectorAll(':scope > [data-mood]')[i];
    const r = t.getBoundingClientRect();
    if (b) editBlock(b, r.right + 6, r.top);
  });
  document.addEventListener('scroll', () => { gut.hidden = true; requestAnimationFrame(refresh); }, { capture: true, passive: true });

  // кнопка в панели правки: характер для выделенного куска
  const tb = document.getElementById('toolbar');
  if (tb) {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'tb-mood'; btn.textContent = 'мгла'; btn.title = 'характер мглы для выделенного куска';
    tb.appendChild(btn);
    let range = null;
    btn.addEventListener('mousedown', e => { e.preventDefault(); const s = getSelection(); range = s.rangeCount ? s.getRangeAt(0).cloneRange() : null; });
    btn.addEventListener('click', e => {
      e.stopPropagation();
      if (!range) return;
      const a = blockOf(range.startContainer.nodeType === 3 ? range.startContainer.parentElement : range.startContainer);
      const z = blockOf(range.endContainer.nodeType === 3 ? range.endContainer.parentElement : range.endContainer);
      if (!a || !z) return;
      const pg = a.closest('.scene-page'), r = btn.getBoundingClientRect();
      openPop(r.left, r.bottom + 6, 'Мгла для выделенного', a.dataset.mood && a.dataset.mood !== '=' ? a.dataset.mood : '', v => {
        if (a.classList.contains('scene-title')) return;
        setBlock(a, v === '=' ? '' : v);
        // после куска — снова как в сцене (если там своей метки нет)
        let nx = z.nextElementSibling;
        while (nx && !isPara(nx)) nx = nx.nextElementSibling;
        if (nx && nx.matches('.rate-wrap')) nx = null;
        if (nx && !nx.dataset.mood && v && v !== '=') nx.dataset.mood = '=';
        tb.style.display = 'none';
        save(pg);
      }, true);
    });
  }
  window.NPMood = { PRESETS, parse, current, label, pick: (x, y, title, value, apply) => openPop(x, y, title, value, apply, false) };
})();
