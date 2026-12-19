// Характер мглы по сценарию.
// Разметка живёт в тексте: data-mood у .scene-inner — характер всей сцены, data-mood у абзаца (.block) —
// с этого места и до следующей метки; «=» — снова как у сцены. Значение: id характера,
// а после «|» — ручная донастройка: густота, возврат, упрямство, беспокойство (числа через запятую).
// Читатель меток не видит: когда размеченное место доходит до середины экрана, мгла перетекает в новый характер.
(function () {
  // старые слова — от светлого к чёрному; под именем — повадка
  const PRESETS = [
    { id: 'clear', name: 'Просинь',   how: 'почти ясно, тьма отпускает сразу', p: { dens: 0.42, ret: 0.45, resist: 0.6, unrest: 0.6, top: 0.3, dust: 1.3, ash: 0.4 } },
    { id: 'haze',  name: 'Поволока',  how: 'лёгкая, течёт плавно', p: { dens: 0.7, ret: 0.7, resist: 0.8, unrest: 0.8, top: 0.7, dust: 1.1, ash: 0.7 } },
    { id: 'razv',  name: 'Разведрие', how: 'сама редеет, пока читаешь', p: { dens: 1, ret: 0.6, resist: 0.8, unrest: 0.7, top: 0.8, dust: 1.1, ash: 0.6, ebb: 1 } },
    { id: 'mgla',  name: 'Мгла',      how: 'обычная, клубится', p: { dens: 1, ret: 1, resist: 1, unrest: 1, top: 1, dust: 1, ash: 1 } },
    { id: 'sut',   name: 'Сутемь',    how: 'дышит: наползает и отступает', p: { dens: 1.1, ret: 1.2, resist: 1.1, unrest: 0.8, top: 1.1, dust: 0.9, ash: 1, breath: 1 } },
    { id: 'hmar',  name: 'Хмарь',     how: 'стоит, расступается и смыкается следом', p: { dens: 1.3, ret: 2, resist: 0.7, unrest: 0.3, top: 1.3, dust: 0.7, ash: 1.2, visc: 1 } },
    { id: 'morok', name: 'Морок',     how: 'рвётся и мечется', p: { dens: 1.1, ret: 2, resist: 0.8, unrest: 2.4, top: 1.1, dust: 0.9, ash: 1.8 } },
    { id: 'dark',  name: 'Навь',      how: 'чёрная, затягивает мгновенно', p: { dens: 1.7, ret: 4, resist: 3, unrest: 0.6, top: 1.6, dust: 0.3, ash: 0.6 } }
  ];
  const TUNE = [['dens', 'Густота', 0.3, 2, 'реже — гуще', 1], ['ret', 'Возврат', 0.3, 5, 'медленнее — быстрее затягивает', 1], ['resist', 'Упрямство', 0.4, 4, 'легко — трудно разогнать курсором', 1], ['unrest', 'Беспокойство', 0.2, 3, 'стоит — клубится и рвётся', 1],
    ['breath', 'Дыхание', 0, 2, 'нет — глубоко наползает и отступает', 0], ['visc', 'Вязкость', 0, 2, 'нет — смыкается следом за курсором', 0], ['ebb', 'Отлив', 0, 2, 'нет — быстро редеет сама', 0]];
  const TR_DEF = 4;
  const MDEF = { breath: 0, visc: 0, ebb: 0 }; // секунды перехода по умолчанию
  const byId = id => PRESETS.find(x => x.id === id);
  function parse(v) {
    if (!v || v === '=') return null;
    const [main, tr] = v.split('@'), [id, tune] = main.split('|'), pr = byId(id) || byId('mgla'), p = Object.assign({}, pr.p);
    if (tune) tune.split(',').forEach((x, i) => { const n = parseFloat(x); if (TUNE[i] && isFinite(n)) p[TUNE[i][0]] = n; });
    if (tr != null && isFinite(parseFloat(tr))) p.tr = parseFloat(tr);
    return p;
  }
  const label = v => { if (!v || v === '=') return 'как в сцене'; const [main, tr] = v.split('@'), [id, t] = main.split('|'); return ((byId(id) || {}).name || id) + (t ? ' *' : '') + (tr != null ? ' · ' + (+tr).toFixed(1) + ' с' : ''); };
  const page = () => document.querySelector('#scene-container .scene-page.current');
  // строки сцены: текст лежит в .block, а иногда прямо в .scene-inner — метка ставится на строку
  const SKIP = '.scene-title, .rate-wrap, .bookmark-ribbon, .sd-mark, .bd-om, .a-note, canvas, .block';
  const marksOf = inn => [...inn.querySelectorAll('[data-mood]')].filter(el => el !== inn);
  const TONE = { clear: '#a9b8c9', haze: '#7d8999', razv: '#6c8a8c', mgla: '#4a505c', sut: '#3a4560', hmar: '#3d3049', morok: '#5a2f3e', dark: '#0b0b0d' };
  const toneOf = v => TONE[(v || 'mgla').split(/[|@]/)[0]] || TONE.mgla;
  const inner = pg => pg && pg.querySelector(':scope > .scene-inner');

  // ── Читатель: какой характер сейчас ──
  let key = null;
  function current() {
    const pg = page(), inn = inner(pg);
    if (!inn) return '';
    let v = inn.dataset.mood || '';
    const mid = innerHeight * 0.55;
    for (const b of marksOf(inn)) {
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
    const [main, trv] = (value || '').split('@'), [id, tune] = main.split('|');
    const base = byId(id) ? byId(id).p : PRESETS[3].p, cur = Object.assign({}, MDEF, parse(value) || base);
    const trNow = trv != null ? +trv : TR_DEF;
    pop.innerHTML = '<div class="mp-h">' + title + '</div><div class="mp-list">' +
      (canInherit ? '<button type="button" data-v="=" class="' + (!value || value === '=' ? 'on' : '') + '">как в сцене' + (canInherit !== true ? ' · ' + label(canInherit) : '') + '</button>' : '') +
      PRESETS.map(pr => '<button type="button" data-v="' + pr.id + '" class="' + (pr.id === id ? 'on' : '') + '" style="--mt:' + TONE[pr.id] + '"><i></i><b>' + pr.name + '</b><span>' + pr.how + '</span></button>').join('') +
      '</div><details class="mp-tune"' + (tune || trv != null ? ' open' : '') + '><summary>тонкая настройка</summary>' +
      TUNE.map(([k, n, a, b, hint]) => '<label title="' + hint + '"><span>' + n + '</span><input type="range" min="' + a + '" max="' + b + '" step="0.05" data-k="' + k + '" value="' + cur[k] + '"><output>×' + (+cur[k]).toFixed(1) + '</output><small>' + hint + '</small></label>').join('') +
      '<label class="mp-tr" title="за сколько мгла перетекает в этот характер"><span>Переход</span><input type="range" min="0.1" max="10" step="0.1" data-tr value="' + trNow + '"><output>' + trNow.toFixed(1) + ' с</output><small>склейка — долгий наплыв</small></label>' +
      '<p class="mp-note">1 — как у обычной мглы, 0 — повадки нет. Щелчок по характеру сбрасывает ползунки к нему.</p></details>' + (value ? '<button type="button" class="mp-del" data-v="">убрать метку</button>' : '');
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
  pop.addEventListener('input', e => {
    const r = e.target.closest('input[type=range]'); if (!r) return;
    r.nextElementSibling.textContent = r.hasAttribute('data-tr') ? (+r.value).toFixed(1) + ' с' : '×' + (+r.value).toFixed(1);
  });
  pop.addEventListener('change', e => {
    const r = e.target.closest('input[type=range]');
    if (!r || !popApply) return;
    const sel = pop.querySelector('.mp-list .on:not([data-v="="])'), id = sel ? sel.dataset.v : 'mgla', pr = byId(id).p;
    const vals = TUNE.map(([k]) => +pop.querySelector('input[data-k="' + k + '"]').value);
    const tuned = TUNE.some(([k], i) => Math.abs(vals[i] - (pr[k] != null ? pr[k] : MDEF[k] || 0)) > 0.02);
    const tr = +pop.querySelector('input[data-tr]').value;
    popApply(id + (tuned ? '|' + vals.map(x => x.toFixed(2)).join(',') : '') + (Math.abs(tr - TR_DEF) > 0.05 ? '@' + tr.toFixed(1) : ''), true);
  });
  document.addEventListener('mousedown', e => { if (!pop.hidden && !pop.contains(e.target)) closePop(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) closePop(); });

  function setBlock(b, v) { if (v) b.dataset.mood = v; else delete b.dataset.mood; }
  function editBlock(b, x, y) {
    const pg = b.closest('.scene-page'), inn = inner(pg);
    if (b.classList.contains('scene-title') || b === inn) {
      openPop(x, y, 'Мгла всей сцены', inn.dataset.mood || 'mgla', (v, keep) => { setBlock(inn, v === '=' ? '' : v); save(pg); if (keep) reopen(); }, false);
    } else {
      openPop(x, y, 'Мгла с этой строки', b.dataset.mood || '', (v, keep) => { setBlock(b, v); save(pg); if (keep) reopen(); }, inn.dataset.mood || 'mgla');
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
  const isPara = b => b && b.nodeType === 1 && (b.classList.contains('scene-title') || !b.matches(SKIP));
  const blockOf = t => {
    const inn = t && t.closest && t.closest('.scene-page.current > .scene-inner'); if (!inn) return null;
    let b = t.nodeType === 1 ? t : t.parentElement;
    while (b && b.parentElement !== inn && !(b.parentElement && b.parentElement.classList.contains('block') && b.parentElement.parentElement === inn)) b = b.parentElement;
    return isPara(b) ? b : null;
  };
  // следующая строка после данной (через границу .block)
  function nextPara(el) {
    const inn = el.closest('.scene-inner'), all = [...inn.querySelectorAll(':scope > *, :scope > .block > *')].filter(isPara);
    const i = all.indexOf(el); return i >= 0 ? all[i + 1] || null : null;
  }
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
    const ir = inn.getBoundingClientRect(), marks = marksOf(inn);
    const end = (inn.querySelector(':scope > .rate-wrap') || inn).getBoundingClientRect();
    let h = '';
    const title = inn.querySelector(':scope > .scene-title');
    if (title) { const tr = title.getBoundingClientRect(), v = inn.dataset.mood || 'mgla'; h += '<button type="button" class="mm-tag mm-scene' + (inn.dataset.mood ? '' : ' is-def') + '" data-i="-1" title="Мгла всей сцены — щёлкните, чтобы сменить" style="--mt:' + toneOf(v) + ';left:' + (ir.left - GX + 26) + 'px;top:' + (tr.top + 4) + 'px"><i></i>сцена: ' + label(v) + '</button>'; }
    marks.forEach((b, i) => {
      const r = b.getBoundingClientRect(), nx = marks[i + 1], bot = nx ? nx.getBoundingClientRect().top - 4 : (inn.querySelector(':scope > .rate-wrap') ? end.top - 6 : end.bottom);
      const v = b.dataset.mood;
      if (v !== '=') h += '<div class="mm-br" style="left:' + (ir.left - GX + 34) + 'px;top:' + r.top + 'px;height:' + Math.max(12, bot - r.top) + 'px"></div>';
      const sv = v === '=' ? (inn.dataset.mood || 'mgla') : v;
      h += '<button type="button" class="mm-tag' + (v === '=' ? ' is-back' : '') + '" data-i="' + i + '" title="' + (v === '=' ? 'Отсюда снова мгла сцены' : 'Мгла с этой строки') + ' — щёлкните, чтобы сменить" style="--mt:' + toneOf(sv) + ';left:' + (ir.left - GX + 26) + 'px;top:' + (r.top + 2) + 'px"><i></i>' + (v === '=' ? '↩ ' : '') + label(v) + '</button>';
    });
    if (h !== layer._h) { layer._h = h; layer.innerHTML = h; } // без лишней перерисовки: щелчок по подписи не теряется
  }
  setInterval(refresh, 500);
  layer.addEventListener('mousedown', e => { if (e.target.closest('.mm-tag')) e.preventDefault(); });
  layer.addEventListener('click', e => {
    const t = e.target.closest('.mm-tag'); if (!t) return;
    e.stopPropagation();
    const inn = inner(page()); if (!inn) return;
    const i = +t.dataset.i, b = i < 0 ? (inn.querySelector(':scope > .scene-title') || inn) : marksOf(inn)[i];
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
        const nx = nextPara(z);
        if (nx && !nx.dataset.mood && v && v !== '=') nx.dataset.mood = '=';
        tb.style.display = 'none';
        save(pg);
      }, true);
    });
  }
  window.NPMood = { PRESETS, parse, current, label, pick: (x, y, title, value, apply) => openPop(x, y, title, value, apply, false) };
})();
