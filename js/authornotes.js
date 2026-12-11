// Пометки автора на полях — только в редакторе.
// Пометка — div.a-note между строками сцены (вне списка строк форматирования, закладок и комментариев):
//   <div class="a-note" contenteditable="false" data-c="amber" data-s="m" data-line="1"><span class="a-note-t">Завязка</span></div>
// Читателям сервер её вырезает, а на странице без редактора она скрыта стилями.
// Слева от строки при наведении — «+»; щелчок по пометке открывает панель: текст, цвет, размер, линия.

(function () {
  const box = document.getElementById('scene-container');
  if (!box) return;
  const COLORS = [['amber', 'янтарный'], ['grey', 'серый'], ['red', 'красный'], ['teal', 'бирюзовый'], ['lilac', 'сиреневый']];
  const SIZES = [['s', 'мелкий'], ['m', 'средний'], ['l', 'крупный']];
  const ROW_SEL = '.scene-inner > .scene-label, .scene-inner > .scene-title, .scene-inner > .block > :not(.a-note), .scene-inner > .block:empty';
  const PREF = 'np-anote-pref';
  const on = () => typeof editorMode !== 'undefined' && editorMode;
  const prefs = () => { try { return Object.assign({ c: 'amber', s: 'm', line: false }, JSON.parse(localStorage.getItem(PREF) || '{}')); } catch (e) { return { c: 'amber', s: 'm', line: false }; } };
  const savePrefs = (p) => { try { localStorage.setItem(PREF, JSON.stringify(p)); } catch (e) {} };

  // ── «+» на полях ──────────────────────────────────────────
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'an-add';
  add.hidden = true;
  add.setAttribute('aria-label', 'Добавить пометку на полях');
  add.title = 'Пометка на полях';
  add.innerHTML = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M7 2.5v9M2.5 7h9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
  document.body.appendChild(add);
  let row = null;

  function currentInner() { return box.querySelector('.scene-page.current .scene-inner'); }
  function rowAt(inner, y) {
    let best = null;
    for (const el of inner.querySelectorAll(ROW_SEL)) {
      const r = el.getBoundingClientRect();
      if (!r.height) continue;
      if (y >= r.top - 4 && y <= r.bottom + 4) { best = el; break; }
      if (r.top > y) break;
    }
    return best;
  }
  function placeAdd(el, inner) {
    const r = el.getBoundingClientRect(), ir = inner.getBoundingClientRect();
    const lh = parseFloat(getComputedStyle(el).lineHeight) || 24;
    add.style.left = Math.round(ir.left - 40) + 'px';
    add.style.top = Math.round(r.top + Math.min(lh, r.height) / 2 - 13) + 'px';
    add.hidden = false;
  }
  let raf = 0, lastY = 0, lastX = 0;
  document.addEventListener('mousemove', (e) => {
    if (!on() || pop.classList.contains('open')) { if (!add.hidden) add.hidden = true; return; }
    lastX = e.clientX; lastY = e.clientY;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const inner = currentInner();
      if (!inner || e.target === add || add.contains(e.target)) return;
      const ir = inner.getBoundingClientRect();
      const page = inner.closest('.scene-page').getBoundingClientRect();
      // только над колонкой текста и левым полем страницы
      if (lastX < page.left || lastX > ir.right || lastY < page.top || lastY > page.bottom) { add.hidden = true; row = null; return; }
      const el = rowAt(inner, lastY);
      if (!el) { add.hidden = true; row = null; return; }
      row = el;
      placeAdd(el, inner);
    });
  });
  // сенсорный экран: мыши нет — «+» встаёт у строки, где стоит курсор
  let lastKey = 0;
  document.addEventListener('keydown', () => { lastKey = Date.now(); }, true);
  document.addEventListener('selectionchange', () => {
    if (!window.matchMedia('(hover: none)').matches || !on() || pop.classList.contains('open')) return;
    if (Date.now() - lastKey < 800) return; // печатают — не мельтешим
    const sel = window.getSelection();
    const inner = currentInner();
    if (!inner || !sel || !sel.rangeCount || !inner.contains(sel.anchorNode)) return;
    const rr = sel.getRangeAt(0).getBoundingClientRect();
    const y = rr.height ? rr.top + rr.height / 2 : (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement).getBoundingClientRect().top + 8;
    const el = rowAt(inner, y);
    if (!el) return;
    row = el;
    placeAdd(el, inner);
  });
  box.addEventListener('scroll', () => { add.hidden = true; }, true);
  document.addEventListener('keydown', (e) => { if (!pop.contains(e.target)) add.hidden = true; });

  add.addEventListener('mousedown', (e) => e.preventDefault()); // не сбивать курсор в тексте
  add.addEventListener('click', () => {
    if (!row || !on()) return;
    const p = prefs();
    const n = document.createElement('div');
    n.className = 'a-note';
    n.contentEditable = 'false';
    n.dataset.c = p.c;
    n.dataset.s = p.s;
    if (p.line) n.dataset.line = '1';
    n.innerHTML = '<span class="a-note-t"></span>';
    if (typeof ensureHistoryTop === 'function') ensureHistoryTop();
    row.before(n);
    add.hidden = true;
    open(n, true);
  });

  // ── Панель пометки ────────────────────────────────────────
  const pop = document.createElement('div');
  pop.className = 'an-pop';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Пометка на полях');
  pop.innerHTML =
    '<textarea class="an-text" rows="2" placeholder="Веха, мысль, напоминание" aria-label="Текст пометки"></textarea>' +
    '<div class="an-row" role="radiogroup" aria-label="Цвет">' +
      COLORS.map(([c, name]) => '<button type="button" class="an-sw" role="radio" data-c="' + c + '" aria-label="' + name + '" title="' + name + '"></button>').join('') +
    '</div>' +
    '<div class="an-row an-sizes" role="radiogroup" aria-label="Размер">' +
      SIZES.map(([s, name]) => '<button type="button" class="an-sz" role="radio" data-s="' + s + '" aria-label="' + name + '" title="' + name + '">Аа</button>').join('') +
    '</div>' +
    '<label class="an-line"><input type="checkbox"> линия через текст</label>' +
    '<div class="an-foot"><button type="button" class="an-del">Удалить</button><button type="button" class="an-done">Готово</button></div>';
  document.body.appendChild(pop);
  const ta = pop.querySelector('.an-text');
  const lineBox = pop.querySelector('.an-line input');
  let note = null, before = '';

  function syncPop() {
    pop.querySelectorAll('.an-sw').forEach(b => b.setAttribute('aria-checked', String(b.dataset.c === note.dataset.c)));
    pop.querySelectorAll('.an-sz').forEach(b => b.setAttribute('aria-checked', String(b.dataset.s === note.dataset.s)));
    lineBox.checked = note.dataset.line === '1';
  }
  function placePop() {
    const t = note.querySelector('.a-note-t');
    const r = (t && t.getBoundingClientRect().width ? t : note).getBoundingClientRect();
    const w = pop.offsetWidth, h = pop.offsetHeight;
    let left = Math.min(Math.max(12, r.right - w), window.innerWidth - w - 12);
    let top = r.bottom + 10;
    if (top + h > window.innerHeight - 12) top = Math.max(12, r.top - h - 10);
    pop.style.left = Math.round(left) + 'px';
    pop.style.top = Math.round(top) + 'px';
  }
  function open(n, fresh) {
    if (note && note !== n) close();
    note = n;
    before = fresh ? '' : n.outerHTML;
    ta.value = n.querySelector('.a-note-t').textContent;
    syncPop();
    pop.classList.add('open');
    note.classList.add('an-editing');
    placePop();
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }
  function close() {
    if (!note) return;
    const n = note;
    note = null;
    pop.classList.remove('open');
    n.classList.remove('an-editing');
    if (!n.querySelector('.a-note-t').textContent.trim()) n.remove();
    else savePrefs({ c: n.dataset.c, s: n.dataset.s, line: n.dataset.line === '1' });
    const after = n.isConnected ? n.outerHTML : '';
    if (after !== before && typeof pushHistory === 'function') pushHistory();
  }
  ta.addEventListener('input', () => { note.querySelector('.a-note-t').textContent = ta.value; placePop(); });
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); close(); }
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    e.stopPropagation(); // горячие клавиши сайта не срабатывают при наборе пометки
  });
  pop.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !note) return;
    if (b.dataset.c) note.dataset.c = b.dataset.c;
    else if (b.dataset.s) note.dataset.s = b.dataset.s;
    else if (b.classList.contains('an-del')) { note.querySelector('.a-note-t').textContent = ''; close(); return; }
    else if (b.classList.contains('an-done')) { close(); return; }
    syncPop();
    placePop();
    ta.focus();
  });
  lineBox.addEventListener('change', () => {
    if (lineBox.checked) note.dataset.line = '1'; else delete note.dataset.line;
    placePop();
    ta.focus();
  });
  pop.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || (e.key === 'Enter' && e.target === lineBox)) { e.preventDefault(); close(); }
    e.stopPropagation();
  });
  document.addEventListener('mousedown', (e) => {
    if (!note || pop.contains(e.target) || e.target.closest('.a-note') === note) return;
    close();
  }, true);

  // щелчок по пометке в тексте — правка
  box.addEventListener('mousedown', (e) => {
    const n = on() && e.target.closest('.a-note');
    if (!n) return;
    e.preventDefault();
    if (n !== note) open(n, false);
  });

  // вышли из редактора или сменили сцену/эпизод — панель и «+» прячем
  new MutationObserver(() => { if (!on()) { close(); add.hidden = true; } }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  window.AuthorNotes = { close, open };
})();
