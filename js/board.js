// Доска сценария — только для редактора.
// Одна доска на произведение (редакцию). Эпизоды — рамки; внутри — карточки сцен со стопкой плашек
// (описание, реплика, шаг, «цель — конфликт — исход», вопрос). В плашки кладутся чеховские ружья:
// заряд → напоминания → выстрел. Между сценами — стрелки со смыслом, между любыми плашками — нити.
// Карточка может стать сценой текста (скрытой, пока её не покажут читателям); плашку можно вставить
// в текст, выделенный текст — отправить на доску. Правки сохраняются на сервер и видны второму
// редактору через пару секунд; поэлементно побеждает более поздняя правка.

(function () {
  if (IS_HOME) return;
  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => [...(el || document).querySelectorAll(s)];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const uid = p => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const clone = o => JSON.parse(JSON.stringify(o));
  const isEd = () => document.body.classList.contains('editor-mode') && hasToken();
  const myName = () => (store.ls.get('nizkiy-reader-name') || '').trim() || 'редактор';
  const sid = (() => { try { let s = sessionStorage.getItem('np-sid'); if (!s) { s = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); sessionStorage.setItem('np-sid', s); } return s; } catch (e) { return uid('s'); } })();
  const COLORS = ['#c9a227', '#6fa8a0', '#b07aa1', '#7f9cc9', '#c9785a', '#8fb070', '#a58fd0', '#d08f9b'];
  const hashOf = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
  const colorOf = s => COLORS[hashOf(s) % COLORS.length];
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  const KIND = { desc: 'описание', line: 'реплика', beat: 'шаг сцены', gcd: 'цель — конфликт — исход', q: 'вопрос' };
  const STATUS = { idea: 'идея', writing: 'пишется', done: 'готово' };
  const SENSE = { therefore: 'поэтому', but: 'но', meanwhile: 'тем временем', flashback: 'флешбэк' };
  const TYPE = { rhyme: 'рифма', contrast: 'контраст', motif: 'мотив', ref: 'отсылка', other: 'связь' };
  const STAGE = { load: 'заряд', remind: 'напоминание', fire: 'выстрел', set: 'заводка', call: 'повтор', turn: 'переворот', hint: 'намёк', show: 'зритель узнаёт', hero: 'герой узнаёт' };
  // три вида сквозных нитей: ружьё Чехова, повтор (раннер, коллбэк-шутка), факт (что знает зритель)
  const TR = {
    gun: { one: 'ружьё', many: 'Ружья', stages: ['load', 'remind', 'fire'], ph: 'новое ружьё: ключ, шрам, обещание…', menu: 'ружьё…', d: 'здесь ружьё заряжается, напоминает о себе или стреляет' },
    run: { one: 'повтор', many: 'Повторы', stages: ['set', 'call', 'turn'], ph: 'новый повтор: фраза, жест, ситуация…', menu: 'повтор, коллбэк…', d: 'шутка или деталь, которая возвращается: здесь её заводят, повторяют или переворачивают' },
    fact: { one: 'факт', many: 'Зритель знает', stages: ['hint', 'show', 'hero'], ph: 'новый факт: кто взял ключ, что Антон…', menu: 'что узнаёт зритель…', d: 'экспозиция: здесь зрителю намекают, он узнаёт сам факт или его узнаёт герой' }
  };
  const SI = s0 => SI_[s0] || I[s0] || '';
  const kindOf = g => (g && TR[g.kind] ? g.kind : 'gun');
  let trKind = 'gun';
  const VIEWS = { free: 'вручную', acts: 'акты', lines: 'линии', chars: 'персонажи' };
  // у каждого вида своя раскладка: перестановки в рядах не двигают свободную и наоборот
  const VIEW_TIP = {
    free: 'Карточки там, куда вы их положили. Эта раскладка не меняется от перестановок в других видах.',
    acts: 'Ряды по актам. Перенос в другой ряд меняет акт карточки; порядок внутри ряда — свой у этого вида.',
    lines: 'Ряды по линиям A, B, C. Перенос в другой ряд меняет линию; порядок внутри ряда — свой у этого вида.',
    chars: 'Ряд — у того, кто первым в строке «кто». Перенос в другой ряд ставит этого персонажа первым.'
  };
  const ACTS = ['Акт 1', 'Акт 2а', 'Акт 2б', 'Акт 3'];
  const LINES = ['A', 'B', 'C', ''];
  // по какому признаку карточка попадает в ряд — серым под названием ряда
  const ACT_HINT = [
    'Мир героя до перемен и событие, после которого по-старому нельзя. Примерно первая четверть.',
    'Герой пробует жить по-новому: первые победы, новые люди, правила этого мира. До середины.',
    'Ставки растут, план рушится, давление сильнее. От середины до самой низкой точки.',
    'Герой решает, действует и платит за решение. Развязка и новый порядок.'
  ];
  const LINE_HINT = {
    A: 'Главная история эпизода — то, ради чего его смотрят. Здесь у героя самая большая цель.',
    B: 'Вторая история: отношения, внутренний конфликт или другой герой. Часто через неё звучит тема.',
    C: 'Короткая третья история: повторяющаяся шутка, фоновое событие, задел на следующие эпизоды.',
    '': 'Сцены вне историй: связки, перебивки, титры.'
  };
  // коротко — для меню карточки (полный текст — во всплывающей подписи и в шапке ряда)
  const LINE_SHORT = { A: 'главная история эпизода', B: 'вторая: отношения, тема', C: 'короткая: шутка, фон, задел', '': 'связки, перебивки, титры' };
  const ACT_SHORT = ['мир героя и толчок', 'новые правила, до середины', 'после середины: всё рушится, до дна', 'решение и развязка'];
  // ряды актов — свои у каждого эпизода (главы, паузы, части); по умолчанию — четыре четверти с серединой
  const actsOf = f => {
    const own = f && Array.isArray(f.acts) && f.acts.filter(a => a && String(a.t || '').trim()).length ? f.acts.filter(a => a && String(a.t || '').trim()) : null;
    return own ? own.map(a => ({ t: String(a.t).trim(), h: String(a.h || '').trim(), s: String(a.h || '').trim() })) : ACTS.map((t, i) => ({ t, h: ACT_HINT[i], s: ACT_SHORT[i] }));
  };
  const actNo = (c, n) => Math.min(n, Math.max(1, Number(c.act) || 1));
  const actMark = (list, i) => list === null ? String(i + 1) : (/^акт\s+/i.test(list[i].t) ? list[i].t.replace(/^акт\s+/i, '') : String(i + 1));
  const HINT_TEXT = {
    shift: ['Нет сдвига ценности', 'В каждой сцене что-то меняется для героя: доверие → подозрение, надежда → отчаяние. Если к концу сцены ничего не изменилось, её можно вырезать или объединить с соседней. Заполните строку «сдвиг».'],
    chain: ['Цепь причин рвётся', 'Перед этой сценой есть другая, но стрелки от неё нет. Потяните за точку на правом краю предыдущей карточки к этой: «поэтому» — следствие, «но» — поворот. Если между сценами только «и потом», история проседает.']
  };
  const CARD_W = 264, FRAME_HEAD = 58;
  const SVG10 = b => '<svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + b + '</svg>';
  // значки этапов нитей: ружьё, повтор, факт
  const SI_ = {
    set: SVG10('<rect x="2" y="2" width="6" height="6" rx="1" fill="currentColor" stroke="none"/>'),
    call: SVG10('<rect x="2" y="2" width="6" height="6" rx="1"/>'),
    turn: SVG10('<path d="M2.2 6.5A3 3 0 1 0 2.6 3.4M2.4 1.4v2.2h2.2"/>'),
    hint: SVG10('<circle cx="5" cy="5" r="3.2" stroke-dasharray="1.6 1.4"/>'),
    show: SVG10('<path d="M.9 5s1.6-2.9 4.1-2.9S9.1 5 9.1 5 7.5 7.9 5 7.9.9 5 .9 5z"/><circle cx="5" cy="5" r="1.1" fill="currentColor" stroke="none"/>'),
    hero: SVG10('<circle cx="5" cy="3.2" r="1.7"/><path d="M1.8 9c.4-1.9 1.7-2.9 3.2-2.9S7.8 7.1 8.2 9"/>')
  };
  const I = {
    gun: '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 5.5h10l1-1.5M1.5 5.5v2h4l1 2.5h2l-1-2.5h2.5"/></svg>',
    load: '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="3.2" fill="currentColor"/></svg>',
    remind: '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="3.2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M5 1.8a3.2 3.2 0 0 1 0 6.4z" fill="currentColor"/></svg>',
    fire: '<svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><path d="M5 .8v2.4M5 6.8v2.4M.8 5h2.4M6.8 5h2.4M2 2l1.6 1.6M6.4 6.4 8 8M8 2 6.4 3.6M3.6 6.4 2 8"/></svg>',
    more: '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="3" cy="7" r="1.2" fill="currentColor"/><circle cx="7" cy="7" r="1.2" fill="currentColor"/><circle cx="11" cy="7" r="1.2" fill="currentColor"/></svg>',
    grip: '<svg width="8" height="14" viewBox="0 0 8 14" aria-hidden="true"><g fill="currentColor"><circle cx="2" cy="3" r="1"/><circle cx="6" cy="3" r="1"/><circle cx="2" cy="7" r="1"/><circle cx="6" cy="7" r="1"/><circle cx="2" cy="11" r="1"/><circle cx="6" cy="11" r="1"/></g></svg>',
    board: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="5.5" height="5" rx=".8"/><rect x="10.5" y="3" width="5.5" height="5" rx=".8"/><rect x="6" y="11" width="6" height="4.5" rx=".8"/><path d="M7.5 5.5h3M13.2 8v1.5H9V11"/></svg>',
    text: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M3 3.5h10M3 6.5h10M3 9.5h7M3 12.5h5"/></svg>',
    hint: '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2 1.6" aria-hidden="true"><circle cx="6" cy="6" r="4.6"/></svg>',
    chain: '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><path d="M5.5 8.5 4 10a2 2 0 0 1-2.8-2.8L2.7 5.7M8.5 5.5 10 4a2 2 0 0 1 2.8 2.8l-1.5 1.5M5 2.5v1.5M2.5 5h1.5M9 11.5V10M11.5 9H10"/></svg>'
  };

  // ── Движение ─────────────────────────────────────────────
  // По навыку design-motion-principles (Эмиль Ковальски — сдержанность, Якуб Крехел — шлифовка):
  // движется только то, что объясняет перемену — куда ушла карточка, откуда взялась плашка, что исчезло.
  // Набор текста, выделение, клавиатурные команды — без движения. Только transform, opacity, filter.
  // Всё отключается при «уменьшить движение» в системе.
  const motion = { flip: false, quiet: true, from: new Map(), stagger: false };
  const EASE = t => 1 - Math.pow(1 - t, 4); // быстрое начало, мягкая остановка — для «камеры»
  const still = () => motion.quiet || reduce();

  // ── Данные ───────────────────────────────────────────────
  const els = new Map();     // id → элемент
  const dirty = new Map();   // ещё не отправлено на сервер
  let rev = 0, loaded = false, people = [];
  const get = id => (id ? els.get(id) : null);
  const all = t => [...els.values()].filter(e => e.t === t);
  // на доске что-то нарисовано (персонажи и настройки проходов не в счёт)
  let sepQ = 0, keepFrame = ''; // развести рамки после раскладки (см. separateFrames)
  const drawn = () => [...els.values()].some(e => e.t === 'card' || e.t === 'frame' || e.t === 'plate' || e.t === 'text' || e.t === 'img' || e.t === 'box');
  const undoStack = [], redoStack = [];
  let tx = null, txTimer = 0;
  function record(id) {
    if (!tx) {
      tx = new Map(); undoStack.push(tx); redoStack.length = 0;
      if (undoStack.length > 200) undoStack.shift();
      clearTimeout(txTimer); txTimer = setTimeout(() => { tx = null; }, 900);
    }
    if (!tx.has(id)) tx.set(id, els.has(id) ? clone(els.get(id)) : null);
  }
  // отдельное действие (не набор текста) — его последствия на доске плавно доезжают
  function act(fn) { tx = null; clearTimeout(txTimer); motion.flip = true; const r = fn(); tx = null; return r; }
  function put(e) { e.u = Date.now(); els.set(e.id, e); dirty.set(e.id, e); changed(); }
  function create(e) { record(e.id); put(e); return e; }
  function patch(id, p) {
    const e = els.get(id);
    if (!e) return null;
    // лист правят по кускам: у каждого куска своя метка правки, у листа — список убранных кусков.
    // Скрипт сливает два листа по кускам, и правки двоих в одном листе не затирают друг друга
    if (e.t === 'box' && p.blocks) {
      const old = new Map((e.blocks || []).map(b => [b.id, JSON.stringify(b)])), now = Date.now();
      p = Object.assign({}, p, { blocks: p.blocks.map(b => old.get(b.id) === JSON.stringify(b) ? b : Object.assign({}, b, { bu: now })) });
      const keep = new Set(p.blocks.map(b => b.id)), gone = (e.blocks || []).filter(b => !keep.has(b.id)).map(b => b.id);
      if (gone.length) p.gone = [...new Set([...(e.gone || []), ...gone])].slice(-200);
    }
    record(id);
    const n = Object.assign({}, e, p);
    put(n);
    return n;
  }
  function remove(id) {
    if (!els.has(id)) return;
    record(id);
    els.delete(id);
    dirty.set(id, { id, del: 1, u: Date.now() });
    changed();
  }
  function applyTx(t, to) {
    motion.flip = true;
    const back = new Map();
    t.forEach((prev, id) => {
      back.set(id, els.has(id) ? clone(els.get(id)) : null);
      if (prev) {
        const e = clone(prev); e.u = Date.now();
        // вернуть убранный кусок листа: под новым именем, иначе скрипт помнит его убранным
        const cur = els.get(id);
        if (e.t === 'box' && cur && cur.gone) { const g = new Set(cur.gone); e.gone = cur.gone; e.blocks = (e.blocks || []).map(b => g.has(b.id) ? Object.assign({}, b, { id: uid('b'), bu: Date.now() }) : b); }
        els.set(id, e); dirty.set(id, e);
      }
      else if (els.has(id)) { els.delete(id); dirty.set(id, { id, del: 1, u: Date.now() }); }
    });
    to.push(back);
    changed();
  }
  function undo() { tx = null; const t = undoStack.pop(); if (t) applyTx(t, redoStack); else toast('Отменять нечего'); }
  function redo() { tx = null; const t = redoStack.pop(); if (t) applyTx(t, undoStack); }
  // кнопки отмены видны всегда: знать, что любое действие откатывается, — лучшее лекарство от страха нажать
  function updateUndoBtns() {
    const u = root.querySelector('[data-a=undo]'), r = root.querySelector('[data-a=redo]');
    if (u) u.disabled = !undoStack.length;
    if (r) r.disabled = !redoStack.length;
  }

  // ── Сервер ───────────────────────────────────────────────
  let syncing = false, syncT = 0, lastStatus = '';
  const cursor = { x: 0, y: 0, on: false };
  let syncP = null;
  function sync(opts) {
    if (syncing) return syncP;
    if (!hasToken()) return Promise.resolve();
    syncP = doSync(opts || {});
    return syncP;
  }
  async function doSync(opts) {
    syncing = true;
    const out = [...dirty.values()];
    dirty.clear();
    try {
      const r = await apiPost({
        action: 'board_sync', token: getToken(), scope: SCOPE, since: loaded ? rev : 0, els: out, sid, name: myName(),
        cursor: isOpen() ? { x: Math.round(cursor.x), y: Math.round(cursor.y), on: cursor.on, sel: [...sel][0] || '' } : { on: false }, bye: !!opts.bye
      });
      if (!r || !r.ok) {
        out.forEach(e => { if (!dirty.has(e.id)) dirty.set(e.id, e); });
        setStatus(r && r.error === 'auth' ? 'сессия редактора истекла — войдите снова' : 'нет связи — повторю', 'bad');
      } else {
        applyRemote(r);
        setStatus(dirty.size ? 'сохраняю…' : 'сохранено', dirty.size ? 'wait' : 'ok');
      }
    } catch (e) {
      out.forEach(x => { if (!dirty.has(x.id)) dirty.set(x.id, x); });
      setStatus('нет связи — повторю', 'bad');
    } finally { syncing = false; }
  }
  const warnedAt = {};
  function applyRemote(r) {
    if (r.full) {
      const ids = new Set(r.els.map(e => e.id));
      [...els.keys()].forEach(id => { if (!ids.has(id) && !dirty.has(id)) els.delete(id); });
    }
    let touched = false;
    r.els.forEach(e => {
      if (dirty.has(e.id)) return;
      const loc = els.get(e.id);
      if (e.del) { if (loc) { els.delete(e.id); touched = true; } return; }
      if (loc && (loc.u || 0) > (e.u || 0)) return;
      if (loc && loc.u === e.u) return;
      els.set(e.id, e); touched = true;
      // этот блок сейчас правлю я, а правка пришла от второго редактора — сказать, а не терять молча
      const fn = nodes.get(e.id);
      if (loaded && loc && fn && fn.contains(document.activeElement) && document.activeElement.isContentEditable && Date.now() - (warnedAt[e.id] || 0) > 15000) {
        warnedAt[e.id] = Date.now();
        const who = (people.find(p => p.sel === e.id) || {}).name;
        toast((who ? who : 'Второй редактор') + ' тоже правит этот блок — сохранится тот, кто правит последним');
      }
    });
    if (touched && loaded) motion.flip = true; // правки второго редактора — тоже доезжают, а не прыгают
    if (r.types) srvTypes = new Set(r.types);
    rev = r.rev;
    if (!loaded) setTimeout(() => { motion.quiet = false; }, 400); // первая загрузка — без анимации
    loaded = true;
    people = r.people || [];
    if (touched || r.full) changed(true);
    renderPeople();
  }
  function loop() {
    clearTimeout(syncT);
    const ms = isOpen() ? (document.hidden ? 8000 : 1300) : (isEd() ? 30000 : 0);
    if (!ms) return;
    syncT = setTimeout(async () => { await sync(); if (isOpen() && Date.now() - (loop.tx || 0) > 5000) { loop.tx = Date.now(); if (syncFromText()) changed(); } loop(); }, dirty.size && isOpen() ? 500 : ms);
  }

  // ── Разметка доски ───────────────────────────────────────
  const root = document.createElement('div');
  root.id = 'board';
  root.hidden = true;
  root.setAttribute('role', 'application');
  root.setAttribute('aria-label', 'Доска сценария');
  root.innerHTML =
    '<header class="bd-top">' +
      '<button type="button" class="bd-btn bd-back" data-a="close" title="к тексту (Ctrl+Shift+B)">' + I.text + '<span class="bd-t">к тексту</span></button>' +
      '<button type="button" class="bd-work" data-a="eplist" aria-haspopup="menu" title="эпизоды на доске: перейти, свернуть, развернуть"><span class="bd-work-t"></span><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4.5 3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
      '<div class="bd-tools" role="toolbar" aria-label="инструменты доски">' +
        '<button type="button" class="bd-btn bd-ur" data-a="undo" title="отменить последнее действие (Ctrl+Z)" aria-label="отменить" disabled><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 3.5 2.5 6.5l3 3"/><path d="M2.8 6.5h6.7a3.5 3.5 0 0 1 0 7H7"/></svg></button>' +
        '<button type="button" class="bd-btn bd-ur" data-a="redo" title="вернуть отменённое (Ctrl+Y)" aria-label="вернуть" disabled><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.5 3.5l3 3-3 3"/><path d="M13.2 6.5H6.5a3.5 3.5 0 0 0 0 7H9"/></svg></button>' +
        '<span class="bd-sep" aria-hidden="true"></span>' +
        '<button type="button" class="bd-btn" data-a="addmenu" aria-haspopup="menu" title="сцена (N), заметка (T), надпись (W), картинка (I), лист (B), эпизод (F)"><span class="bd-t">+ добавить</span></button>' +
        '<button type="button" class="bd-btn" data-a="cmmode" aria-pressed="false" title="комментарий (C): щёлкните по месту или блоку на доске"><span class="bd-t">комментарий</span><span class="bd-cm-n" hidden></span></button>' +
        '<button type="button" class="bd-btn" data-a="linkmode" aria-pressed="false" title="провести связь (L)"><span class="bd-t">связь</span></button>' +
        '<span class="bd-sep" aria-hidden="true"></span>' +
        '<button type="button" class="bd-btn" data-a="guns" aria-pressed="false" title="ружья Чехова, а ещё повторы и коллбэки, что знает зритель (G)">' + I.gun + '<span class="bd-t">ружья</span><span class="bd-warn-n" hidden></span></button>' +
        '<button type="button" class="bd-btn" data-a="chars" aria-pressed="false" title="персонажи: чего хотят, во что верят, как говорят"><span class="bd-t">персонажи</span></button>' +
        '<button type="button" class="bd-btn" data-a="coach" aria-pressed="false" title="помощник автора: путь с нуля, «застрял», самопроверка (H)"><span class="bd-t">помощник</span></button>' +
        '<label class="bd-search"><span class="sr">поиск по доске</span><input type="search" placeholder="поиск  /" data-a="search"></label>' +
      '</div>' +
      '<div class="bd-right">' +
        '<div class="bd-people" aria-label="кто ещё на доске"></div>' +
        '<span class="bd-status" aria-live="polite"></span>' +
        '<button type="button" class="bd-btn bd-more" data-a="more" aria-haspopup="menu" title="экспорт, версии доски, ключ для нейросети, справка"><span class="bd-t">ещё</span>' + I.more + '</button>' +
      '</div>' +
    '</header>' +
    '<div class="bd-vp" tabindex="-1">' +
      '<div class="bd-world">' +
        '<svg class="bd-links" width="1" height="1" aria-hidden="true"><defs>' +
          '<marker id="bd-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 1 9 5 0 9z" fill="context-stroke"/></marker>' +
        '</defs><g class="bd-lk"></g><path class="bd-temp" d=""/></svg>' +
        '<div class="bd-layer"></div>' +
        '<div class="bd-cursors"></div>' +
      '</div>' +
      '<div class="bd-empty" hidden>' +
        '<p class="bd-empty-t">Доска пуста</p>' +
        '<p class="bd-empty-s">Разложите готовый текст: по рамке на эпизод, по карточке на сцену — сам текст при этом не меняется.</p>' +
        '<div class="bd-empty-a"><button type="button" class="bd-pri" data-a="import">Разложить сценарий на доску</button><button type="button" class="bd-btn" data-a="copath"><span class="bd-t">пошагово с нуля</span></button><button type="button" class="bd-btn" data-a="frame"><span class="bd-t">+ пустая рамка</span></button></div>' +
        '<p class="bd-empty-k">С чистого листа: двойной щелчок по полю — карточка, <kbd>W</kbd> — надпись, <kbd>B</kbd> — лист, <kbd>C</kbd> — комментарий, картинку — перетащите файл.</p>' +
      '</div>' +
    '</div>' +
    '<div class="bd-zoom"><button type="button" class="bd-btn bd-ico" data-a="zout" aria-label="мельче (−)">−</button><button type="button" class="bd-btn bd-zv" data-a="fit" title="вся доска (0)">100%</button><button type="button" class="bd-btn bd-ico" data-a="zin" aria-label="крупнее (+)">+</button><span class="bd-zhint">рамка — выделить · Space или средняя кнопка — двигать · Ctrl+колесо — масштаб</span></div>' +
    '<p class="bd-modehint" role="status" hidden>Связь: тяните от любого блока к другому · Esc — выйти</p>' +
    '<p class="bd-modehint bd-cmhint" role="status" hidden>Щёлкните, где оставить комментарий: на блоке он поедет вместе с ним · Esc — отмена</p>' +
    '<canvas class="bd-mini" width="200" height="130" aria-label="мини-карта доски"></canvas>' +
    '<aside class="bd-side" hidden></aside>' +
    '<div class="bd-pop" role="dialog" hidden></div>';
  document.body.appendChild(root);
  const vp = $('.bd-vp', root), world = $('.bd-world', root), layer = $('.bd-layer', root), svg = $('.bd-links', root);
  const lk = $('.bd-lk', root), gunG = document.createElementNS('http://www.w3.org/2000/svg', 'g'), temp = $('.bd-temp', root), side = $('.bd-side', root), popEl = $('.bd-pop', root), mini = $('.bd-mini', root);
  const curLayer = $('.bd-cursors', root);
  const tipEl = document.createElement('div'); // подсказка к полю, которое сейчас заполняют
  tipEl.className = 'bd-tip'; tipEl.hidden = true; tipEl.setAttribute('role', 'note');
  root.appendChild(tipEl);
  const ctb = document.createElement('div');
  ctb.className = 'bd-ctb'; ctb.hidden = true; ctb.setAttribute('role', 'toolbar'); ctb.setAttribute('aria-label', 'действия с карточкой');
  root.appendChild(ctb);
  const isOpen = () => !root.hidden;
  gunG.setAttribute('class', 'bd-gunlines');
  lk.appendChild(gunG);
  const whiskG = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  whiskG.setAttribute('class', 'bd-whisk');
  svg.appendChild(whiskG);
  const guideEl = document.createElement('div'); // направляющие при перетаскивании и рамка выделения
  guideEl.className = 'bd-guides';
  world.appendChild(guideEl);

  // ── Вид: сдвиг и масштаб ─────────────────────────────────
  const VKEY = 'np-board-view@' + SCOPE;
  let view = { x: 80, y: 80, z: 1 };
  try { Object.assign(view, JSON.parse(localStorage.getItem(VKEY) || '{}')); } catch (e) {}
  let prefs = { hints: true, lint: true, gunThreads: true, level: 'new', tipN: {}, helped: {} };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem('np-board-prefs') || '{}')); } catch (e) {}
  const savePrefs = () => { try { localStorage.setItem('np-board-prefs', JSON.stringify(prefs)); } catch (e) {} };
  let viewT = 0;
  // границы доски — по содержимому с запасом: увести её в пустоту нельзя, а растёт она вместе с содержимым
  let cbox = null;
  function contentBox() {
    const rs = [...all('frame'), ...all('card').filter(c => !folded(c)), ...all('plate').filter(p => !p.card || !get(p.card)), ...[...els.values()].filter(isBlk)].map(e => nodeRect(e.id)).filter(Boolean);
    if (!rs.length) return null;
    const x0 = Math.min(...rs.map(r => r.x)), y0 = Math.min(...rs.map(r => r.y)), x1 = Math.max(...rs.map(r => r.x + r.w)), y1 = Math.max(...rs.map(r => r.y + r.h));
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  // отодвинуть «камеру» можно далеко, как в Miro: надписей уже не прочесть, но видно, где что лежит
  const minZ = () => 0.02;
  function clampView() {
    if (!cbox || drag && drag.kind !== 'pan') return;
    const r = vp.getBoundingClientRect(), z = view.z, m = Math.min(r.width, r.height) * 0.35;
    // край содержимого может уйти от края окна не дальше чем на треть окна
    const lo = x => x, xMin = r.width - m - (cbox.x + cbox.w) * z, xMax = m - cbox.x * z, yMin = r.height - m - (cbox.y + cbox.h) * z, yMax = m - cbox.y * z;
    view.x = xMin > xMax ? (xMin + xMax) / 2 : Math.min(xMax, Math.max(xMin, lo(view.x)));
    view.y = yMin > yMax ? (yMin + yMax) / 2 : Math.min(yMax, Math.max(yMin, view.y));
  }
  function applyView() {
    if (!(view.z > 0) || !isFinite(view.z) || !isFinite(view.x) || !isFinite(view.y)) Object.assign(view, { x: 80, y: 80, z: 1 });
    clampView();
    world.style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.z + ')';
    vp.style.setProperty('--iz', String(1 / view.z));
    // издалека — ступени крупности: внутри ступени размеры постоянны, раскладка пересчитывается при смене ступени
    // ступени подробности меняют только видимость (плавно), не размеры — раскладка не пересчитывается
    const lod = view.z >= 0.58 ? 0 : view.z >= 0.25 ? 1 : 2;
    vp.classList.toggle('z-far', lod > 0);
    vp.classList.toggle('z-veryfar', lod > 1);
    vp.dataset.lod = String(lod);
    $('.bd-zv', root).textContent = Math.round(view.z * 100) + '%';
    clearTimeout(viewT);
    viewT = setTimeout(() => { try { localStorage.setItem(VKEY, JSON.stringify(view)); } catch (e) {} }, 300);
    drawMini();
    if (!tipEl.hidden) tipPlace();
    if (!ctb.hidden) { const c = ctbCard(); if (c) placeCtb(c, true); } // при движении камеры сторона панели не меняется
    if (isOpen()) { renderPins(); placeCpop(); if (!fbar.hidden) placeFbar(); }
  }
  // рамка по данным и по своим карточкам (кроме тех, что сейчас переносят)
  function frameRect(f, skip) {
    let x0 = f.x || 0, y0 = f.y || 0, x1 = x0 + (f.w || 1200), y1 = y0 + (f.h || 480);
    if ((f.view || 'free') !== 'free') { const b = boxOf(f); return b || { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; }
    const head = frameHead(f);
    cardsIn(f.id).forEach(c => {
      if (skip && skip.has(c.id)) return;
      const n = nodes.get(c.id), h = n && n.offsetHeight ? n.offsetHeight : 160, w = n && n.offsetWidth ? n.offsetWidth : (c.w || CARD_W);
      x0 = Math.min(x0, (c.x || 0) - 36); y0 = Math.min(y0, (c.y || 0) - head - 20);
      x1 = Math.max(x1, (c.x || 0) + w + 36); y1 = Math.max(y1, (c.y || 0) + h + 36);
    });
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  // куда попала карточка: в рамку под ней; рядом со своей прежней — остаётся в ней, рамка дорастёт
  function frameFor(c, h, prev, skip) {
    const w = c.w || CARD_W, cx = (c.x || 0) + w / 2, cy = (c.y || 0) + Math.min(h, 120) / 2;
    const hit = framesSorted().reverse().find(f => { if (skip.has(f.id) || f.fold) return false; const r = frameRect(f, skip); return cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h; });
    if (hit) return hit;
    const pf = get(prev);
    if (pf && !skip.has(pf.id)) {
      const r = frameRect(pf, skip), x = c.x || 0, y = c.y || 0;
      const dx = Math.max(r.x - (x + w), 0, x - (r.x + r.w)), dy = Math.max(r.y - (y + h), 0, y - (r.y + r.h));
      if (Math.hypot(dx, dy) < 480) return pf;
    }
    return null;
  }
  // карточки ушли влево или вверх за край рамки — рамка сдвигается к ним (правый и нижний край на месте)
  function growFrames(ids) {
    ids.forEach(id => {
      const f = get(id);
      if (!f || (f.view || 'free') !== 'free') return;
      const r = frameRect(f), x = f.x || 0, y = f.y || 0;
      if (r.x < x || r.y < y) patch(f.id, { x: Math.min(x, r.x), y: Math.min(y, r.y), w: (f.w || 1200) + Math.max(0, x - r.x), h: (f.h || 480) + Math.max(0, y - r.y) });
    });
  }
  // прилипание при переносе: ровный отступ до соседа в ряду, выравнивание по левому краю и по верху
  const GAP = 96;
  function snapMove(d, dx, dy) {
    const L = d.start.find(s => s.id === d.lead), c = L && get(L.id);
    if (!c) return null;
    const cf = get(c.frame);
    if (cf && (cf.view || 'free') !== 'free') return null;
    const n = nodes.get(c.id), lw = n ? n.offsetWidth : (c.w || CARD_W), lh = n ? n.offsetHeight : 160;
    const nx = L.x + dx, ny = L.y + dy, th = 14 / view.z, moving = new Set(d.ids);
    let bx = null, by = null;
    all('card').forEach(o => {
      if (moving.has(o.id)) return;
      const of = get(o.frame); if (of && (of.view || 'free') !== 'free') return;
      const on = nodes.get(o.id); if (!on) return;
      const ow = on.offsetWidth, oh = on.offsetHeight, ox = o.x || 0, oy = o.y || 0;
      if (ny < oy + oh + 40 && ny + lh > oy - 40) {
        [[ox + ow + GAP, 1], [ox - lw - GAP, -1]].forEach(([x, side]) => { const dd = Math.abs(nx - x); if (dd < th && (!bx || dd < bx.d)) bx = { x, d: dd, k: 'gap', o, ow, side }; });
        const d2 = Math.abs(ny - oy); if (d2 < th && (!by || d2 < by.d)) by = { y: oy, d: d2, o, ow };
      }
      const da = Math.abs(nx - ox);
      if (da < th && Math.abs(ny - oy) < 1400 && (!bx || da < bx.d)) bx = { x: ox, d: da, k: 'align', o, oh };
    });
    if (!bx && !by) return null;
    const fx = bx ? bx.x : nx, fy = by ? by.y : ny;
    let html = '';
    if (bx && bx.k === 'gap') html += '<i class="bd-gd-gap" style="left:' + (bx.side > 0 ? bx.o.x + bx.ow : fx + lw) + 'px;top:' + (Math.max(fy, bx.o.y || 0) + 22) + 'px;width:' + GAP + 'px"></i>';
    if (bx && bx.k === 'align') { const t0 = Math.min(fy, bx.o.y || 0), t1 = Math.max(fy + lh, (bx.o.y || 0) + bx.oh); html += '<i class="bd-gd-v" style="left:' + fx + 'px;top:' + t0 + 'px;height:' + (t1 - t0) + 'px"></i>'; }
    if (by) { const x0 = Math.min(fx, by.o.x || 0), x1 = Math.max(fx + lw, (by.o.x || 0) + by.ow); html += '<i class="bd-gd-h" style="left:' + x0 + 'px;top:' + fy + 'px;width:' + (x1 - x0) + 'px"></i>'; }
    return { dx: fx - nx, dy: fy - ny, html };
  }
  // ровные отступы: карточки раскладываются по рядам, между соседями — GAP
  function alignRows(ids) {
    const cs = ids.map(get).filter(c => c && c.t === 'card' && (!get(c.frame) || (get(c.frame).view || 'free') === 'free'));
    if (cs.length < 2) { toast('Нужно хотя бы две карточки в свободной рамке'); return; }
    const groups = {};
    cs.forEach(c => (groups[c.frame || ''] = groups[c.frame || ''] || []).push(c));
    let moved = 0;
    act(() => Object.values(groups).forEach(list => {
      list.sort((a, b) => (a.y || 0) - (b.y || 0));
      const rows = [];
      list.forEach(c => { const r = rows.find(r => Math.abs((c.y || 0) - r.y) < 110); if (r) r.cs.push(c); else rows.push({ y: c.y || 0, cs: [c] }); });
      rows.forEach(r => {
        r.cs.sort((a, b) => (a.x || 0) - (b.x || 0));
        let x = r.cs[0].x || 0;
        r.cs.forEach(c => {
          const p = {};
          if ((c.x || 0) !== x) p.x = x;
          if ((c.y || 0) !== r.y) p.y = r.y;
          if (Object.keys(p).length) { patch(c.id, p); moved++; }
          const n = nodes.get(c.id);
          x += (n ? n.offsetWidth : (c.w || CARD_W)) + GAP;
        });
      });
    }));
    toast(moved ? 'Выровнено: между карточками в ряду одинаковый отступ' : 'Уже ровно');
  }
  // Длинный эпизод — не лента в одну строку, а ряды: по актам (если сцены разнесены по актам), внутри
  // акта — по ширине, при которой на экране целиком читаются названия. Ряды выравниваются по длине:
  // 20 сцен — четыре ряда по пять, а не три по шесть и огрызок. Порядок сцен — как читают.
  const ROW_GX = 44, ROW_GY = 48;
  function rowLayout(f) {
    const cs = cardsIn(f.id);
    if (!cs.length) return 0;
    const r = vp.getBoundingClientRect(), vw = r.width || innerWidth, vh = r.height || innerHeight;
    const nA = actsOf(f).length, useActs = cs.some(c => actNo(c, nA) > 1);
    const groups = [];
    cs.forEach(c => { const k = useActs ? actNo(c, nA) : 1; let g = groups.find(g => g.k === k); if (!g) groups.push(g = { k, cs: [] }); g.cs.push(c); });
    groups.sort((a, b) => a.k - b.k);
    // сколько карточек в ряду: столько, чтобы рамка целиком влезла в окно крупнее всего
    const hs = cs.map(c => { const n = nodes.get(c.id); return n ? n.offsetHeight : 160; }), avgH = hs.reduce((a, b) => a + b, 0) / hs.length;
    let K = vw < 700 ? 1 : 3, bestZ = 0;
    for (let k = vw < 700 ? 1 : 3; k <= 10; k++) {
      const rows = groups.reduce((a, g) => a + Math.ceil(g.cs.length / k), 0), per = Math.min(k, Math.max(...groups.map(g => Math.ceil(g.cs.length / Math.ceil(g.cs.length / k)))));
      const W = per * (CARD_W + ROW_GX) + 72, H = frameHead(f) + 56 + rows * (avgH + ROW_GY) + (groups.length - 1) * 32;
      const z = Math.min((vw - 120) / W, (vh - 120) / H);
      if (z > bestZ + 0.01) { bestZ = z; K = k; }
    }
    const x0 = (f.x || 0) + 36;
    let y = (f.y || 0) + frameHead(f) + 20, maxR = x0, moved = 0;
    groups.forEach((g, gi) => {
      if (gi) y += 32; // между актами — шире, чем между рядами одного акта
      const rows = Math.ceil(g.cs.length / K), per = Math.ceil(g.cs.length / rows);
      for (let i = 0; i < g.cs.length; i += per) {
        let x = x0, rowH = 0;
        g.cs.slice(i, i + per).forEach(c => {
          const n = nodes.get(c.id), w = n ? n.offsetWidth : (c.w || CARD_W), h = n ? n.offsetHeight : 160;
          if ((c.x || 0) !== x || (c.y || 0) !== y) { patch(c.id, { x, y }); moved++; }
          x += w + ROW_GX; rowH = Math.max(rowH, h);
        });
        maxR = Math.max(maxR, x - ROW_GX);
        y += rowH + ROW_GY;
      }
    });
    patch(f.id, { w: Math.max(1200, maxR - (f.x || 0) + 36), h: y - ROW_GY - (f.y || 0) + 36 });
    return moved;
  }
  // Свернуть рамку в полоску (шапка и мгла) и развернуть обратно. Рамки ниже подъезжают на освободившееся
  // место и отъезжают при развороте — ровно на разницу высот, все вместе, без перетасовки
  function foldFrame(f, on) {
    if (!f || !!f.fold === on) return;
    const n = nodes.get(f.id);
    if (!n) return;
    const fullH = on ? n.offsetHeight : (f.foldH || 600), shortNow = n.offsetHeight, top = n.offsetTop, x0 = n.offsetLeft, x1 = x0 + n.offsetWidth;
    // рамки ниже — запоминаем до перемены
    const below = all('frame').filter(o => { if (o.id === f.id) return false; const on2 = nodes.get(o.id); return on2 && on2.offsetTop > top && on2.offsetLeft <= x1 && on2.offsetLeft + on2.offsetWidth >= x0; });
    if (on) sel.forEach(id => { const c = get(id); if (c && c.frame === f.id) sel.delete(id); });
    act(() => {
      patch(f.id, on ? { fold: true, foldH: fullH } : { fold: false });
      // высоту полоски меряем по-настоящему, после отрисовки: прикидка давала сдвиг, который копился с каждым циклом
      let dy;
      if (on) { render(); motion.flip = true; dy = n.offsetHeight - fullH; } else dy = fullH - shortNow;
      below.forEach(o => {
        o = get(o.id);
        patch(o.id, { y: (o.y || 0) + dy });
        cardsIn(o.id).forEach(c => patch(c.id, { y: (c.y || 0) + dy }));
      });
    });
  }
  // панель выбранного: сколько выбрано и что с этим сделать
  const selBar = document.createElement('div');
  selBar.className = 'bd-selbar'; selBar.hidden = true; selBar.setAttribute('role', 'toolbar'); selBar.setAttribute('aria-label', 'выбранное');
  root.appendChild(selBar);
  function updateSelBar() {
    const ids = [...sel].filter(id => { const e = get(id); return e && (e.t === 'card' || e.t === 'plate' || isBlk(e)); });
    const nC = ids.filter(id => get(id).t === 'card').length;
    if (ids.length < 2) { selBar.hidden = true; return; }
    const h = '<span class="bd-selbar-n">Выбрано: ' + ids.length + '</span>' +
      (nC >= 2 ? '<button type="button" class="bd-btn" data-a="selalign" title="одинаковые отступы между карточками в каждом ряду"><span class="bd-t">выровнять отступы</span></button>' : '') +
      '<button type="button" class="bd-btn bd-danger" data-a="seldel"><span class="bd-t">удалить</span></button>' +
      '<button type="button" class="bd-btn" data-a="selnone" title="Esc"><span class="bd-t">снять выделение</span></button>';
    if (selBar.innerHTML !== h) selBar.innerHTML = h;
    selBar.hidden = false;
  }
  function toWorld(cx, cy) { const r = vp.getBoundingClientRect(); return { x: (cx - r.left - view.x) / view.z, y: (cy - r.top - view.y) / view.z }; }
  // ступени масштаба: мелко внизу, где меняется раскладка, и около 100 %, где читают
  const ZOOMS = [0.02, 0.03, 0.05, 0.08, 0.12, 0.15, 0.2, 0.25, 0.3, 0.36, 0.42, 0.5, 0.58, 0.67, 0.75, 0.85, 1, 1.1, 1.25, 1.4, 1.6, 1.8, 2, 2.25, 2.5];
  const zoomStep = (z, dir) => dir > 0 ? (ZOOMS.find(v => v > z * 1.01) || ZOOMS[ZOOMS.length - 1]) : ([...ZOOMS].reverse().find(v => v < z / 1.01) || Math.max(minZ(), z * 0.8));
  function zoomTo(cx, cy, z, anim) {
    z = Math.max(minZ(), Math.min(2.5, z));
    const r = vp.getBoundingClientRect(), sx = cx - r.left, sy = cy - r.top, wx = (sx - view.x) / view.z, wy = (sy - view.y) / view.z;
    // точка под курсором остаётся под курсором на всём пути, а не только в конце — иначе камера «плывёт» и прыгает
    moveView({ z, x: sx - wx * z, y: sy - wy * z }, anim, 170, { sx, sy, wx, wy });
  }
  function zoomAt(cx, cy, z) {
    z = Math.max(minZ(), Math.min(2.5, z));
    const r = vp.getBoundingClientRect(), wx = (cx - r.left - view.x) / view.z, wy = (cy - r.top - view.y) / view.z;
    view.z = z; view.x = cx - r.left - wx * z; view.y = cy - r.top - wy * z;
    applyView();
  }
  function bbox(list) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    list.forEach(e => { const b = boxOf(e); if (!b) return; x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); });
    return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  // «камера» плавно переезжает, когда её ведёт сам сайт (найти, показать карточку, вся доска по кнопке);
  // колесо, пальцы и клавиши — сразу, без анимации
  let camRaf = 0;
  let camTarget = 0;
  function moveView(to, anim, ms, anchor) {
    cancelAnimationFrame(camRaf);
    camTarget = anim ? to.z : 0;
    if (!(to.z > 0) || !isFinite(to.z) || !isFinite(to.x) || !isFinite(to.y)) return; // защита: не ставить камеру в бесконечность
    if (!anim || reduce() || !isOpen()) { Object.assign(view, to); applyView(); return; }
    const from = Object.assign({}, view), t0 = performance.now(), dur = ms || 320;
    (function step(now) {
      // метка кадра бывает раньше t0 (нажатие обработано в том же кадре): без нижней границы k уходит в минус и масштаб улетает
      const k = EASE(Math.max(0, Math.min(1, (now - t0) / dur)));
      // масштаб — в логарифме, чтобы приближение ощущалось равномерным
      view.z = Math.exp(Math.log(from.z) + (Math.log(to.z) - Math.log(from.z)) * k);
      if (anchor) { view.x = anchor.sx - anchor.wx * view.z; view.y = anchor.sy - anchor.wy * view.z; }
      else { view.x = from.x + (to.x - from.x) * k; view.y = from.y + (to.y - from.y) * k; }
      applyView();
      if (k < 1) camRaf = requestAnimationFrame(step); else camTarget = 0;
    })(t0);
  }
  const stopCam = () => { cancelAnimationFrame(camRaf); camTarget = 0; };
  function fitTo(b, maxZ, anim) {
    if (!b) return;
    const r = vp.getBoundingClientRect(), pad = 60;
    const z = Math.max(0.02, Math.min(maxZ || 1.2, (r.width - pad * 2) / b.w, (r.height - pad * 2) / b.h));
    moveView({ z, x: (r.width - b.w * z) / 2 - b.x * z, y: (r.height - b.h * z) / 2 - b.y * z }, anim);
  }
  // крупно — начало первого эпизода, чтобы карточки читались; вся доска — клавиша 0
  function startView() {
    const f = framesSorted()[0] || all('card')[0];
    if (!f) return;
    const r = vp.getBoundingClientRect();
    view.z = r.width < 600 ? 0.62 : 0.85;
    view.x = (r.width < 600 ? 16 : 40) - (f.x || 0) * view.z;
    view.y = Math.max(24, r.height * 0.1) - (f.y || 0) * view.z;
    applyView();
  }
  function centerOn(e, z, anim) {
    const b = boxOf(e);
    if (!b) return;
    const r = vp.getBoundingClientRect(), zz = z || view.z;
    moveView({ z: zz, x: r.width / 2 - (b.x + b.w / 2) * zz, y: r.height / 2.4 - (b.y + Math.min(b.h, 300) / 2) * zz }, anim !== false);
  }
  // где элемент на доске (мировые координаты)
  function boxOf(e) {
    if (!e) return null;
    const n = nodes.get(e.id);
    if (n && n.isConnected) {
      const wr = world.getBoundingClientRect(), r = n.getBoundingClientRect();
      if (r.width || r.height) return { x: (r.left - wr.left) / view.z, y: (r.top - wr.top) / view.z, w: r.width / view.z, h: r.height / view.z };
    }
    if (e.t === 'frame') return { x: e.x || 0, y: e.y || 0, w: e.w || 1200, h: e.h || 480 };
    if (e.t === 'card') return { x: e.x || 0, y: e.y || 0, w: e.w || CARD_W, h: 160 };
    if (e.t === 'plate' && !e.card) return { x: e.x || 0, y: e.y || 0, w: 220, h: 60 };
    return null;
  }

  // ── Порядок сцен и эпизодов ──────────────────────────────
  const framesSorted = () => all('frame').sort((a, b) => (Number(a.ep) || 1e4) - (Number(b.ep) || 1e4) || (a.y || 0) - (b.y || 0) || (a.x || 0) - (b.x || 0));
  // порядок сцен в рамке — как читают: ряд за рядом сверху вниз, в ряду слева направо. В ряд попадают
  // карточки, чей верх не дальше ROW_TOL от верха первой в ряду (небольшой разнобой по высоте — тот же ряд)
  const ROW_TOL = 120;
  function readOrder(list) {
    const byY = list.slice().sort((a, b) => (a.y || 0) - (b.y || 0) || (a.x || 0) - (b.x || 0)), rows = [];
    byY.forEach(c => { const r = rows[rows.length - 1]; if (r && (c.y || 0) - r.y < ROW_TOL) r.cs.push(c); else rows.push({ y: c.y || 0, cs: [c] }); });
    return rows.flatMap(r => r.cs.sort((a, b) => (a.x || 0) - (b.x || 0)));
  }
  const cardsIn = fid => readOrder(all('card').filter(c => c.frame === fid));
  // карточка в свёрнутой рамке: не рисуется, не входит в обзор, не ловится стрелками
  const folded = c => { const f = c && c.t === 'card' && c.frame && get(c.frame); return !!(f && f.fold); };
  function platesOf(card) {
    const order = card.order || [];
    return all('plate').filter(p => p.card === card.id).sort((a, b) => { const i = order.indexOf(a.id), j = order.indexOf(b.id); return (i < 0 ? 1e6 : i) - (j < 0 ? 1e6 : j) || (a.u || 0) - (b.u || 0); });
  }
  // порядковый ключ сцены: эпизод, затем место на доске — для проверки ружей
  function orderKey(card) {
    const f = get(card.frame), fi = framesSorted().indexOf(f);
    return (fi < 0 ? 1e4 : fi) * 1e7 + (f ? cardsIn(f.id).indexOf(card) * 1e4 : (card.x || 0));
  }
  const cardOfPlate = p => (p && p.card ? get(p.card) : null);

  // ── Ружья: состояние и предупреждения ────────────────────
  function gunInfo(g) {
    const st = [];
    all('plate').forEach(p => (p.marks || []).forEach(m => { if (m.g === g.id) { const c = cardOfPlate(p); st.push({ s: m.s, plate: p, card: c, k: c ? orderKey(c) : Infinity }); } }));
    st.sort((a, b) => a.k - b.k);
    const of = s => st.filter(x => x.s === s), warn = [], note = [], kd = kindOf(g);
    if (kd === 'gun') {
      const loads = of('load'), fires = of('fire');
      if (!loads.length && fires.length) warn.push('выстрел без заряда');
      if (loads.length && !fires.length) warn.push('не выстрелило');
      if (loads.length && fires.length && fires[0].k < loads[0].k) warn.push('выстрел раньше заряда');
    } else if (kd === 'run') {
      const sets = of('set'), calls = of('call'), turns = of('turn');
      if (!sets.length && (calls.length || turns.length)) warn.push('повтор без заводки — зритель не узнает');
      if (sets.length && calls.length && calls[0].k < sets[0].k) warn.push('повтор раньше заводки');
      if (sets.length && !calls.length && !turns.length) warn.push('заведено и брошено');
      if (calls.length >= 3 && !turns.length) warn.push('три повтора без переворота — шутка выдыхается');
    } else {
      const hints = of('hint'), shows = of('show'), heroes = of('hero');
      if (shows.length > 1) warn.push('зрителю объясняют дважды');
      if (hints.length && !shows.length && !heroes.length) warn.push('намёк без раскрытия');
      if (shows.length && heroes.length && shows[0].k < heroes[0].k) note.push('зритель знает раньше героя — напряжение: когда он узнает?');
      if (shows.length && heroes.length && heroes[0].k < shows[0].k) note.push('герой знает раньше зрителя — тайна до раскрытия');
    }
    return { st, warn, note };
  }

  // ── Отрисовка ────────────────────────────────────────────
  const nodes = new Map();
  let renderQ = 0;
  function changed(remote) {
    if (!remote) { setStatus('сохраняю…', 'wait'); if (isOpen()) { clearTimeout(syncT); syncT = setTimeout(async () => { await sync(); loop(); }, 600); } }
    cancelAnimationFrame(renderQ);
    renderQ = requestAnimationFrame(render);
    clearTimeout(textT); textT = setTimeout(markText, 400);
    clearTimeout(lintT); lintT = setTimeout(lintBoard, 300);
  }
  // ── Проверка текста в плашках: скобки, нейрошлак, длинные описания ──
  // подчёркивание поверх текста (в данные ничего не пишется) и точка на плашке со списком замечаний
  let lintT = 0;
  function lintBoard() {
    const L = window.Lint;
    if (!L || !isOpen()) return;
    const ranges = [];
    $$('.bd-plate', root).forEach(n => {
      const p = get(n.dataset.id), notes = [];
      if (p && prefs.lint) $$('[data-f]', n).forEach(f => {
        if (!f.firstChild) return;
        const map = L.textMap(f);
        const kind = (p.k || 'desc') === 'desc' && f.dataset.f === 'text' ? 'desc' : p.k === 'line' ? 'dlg' : 'other';
        L.scan(map.t, ['paren', 'slag', 'long', 'epith', 'nounlist', 'expo', 'amp', 'lazy', 'kanc'], { kind }).forEach(h => {
          if (L.ignored(Object.assign({}, h, { who: p.k === 'line' ? L.norm(p.who) : '', sid: '', fp: '' }))) return;
          const r = L.rangeOf(map, h.start, h.end); if (r) ranges.push(r); if (!notes.includes(h.hint)) notes.push(h.hint);
        });
      });
      let b = $(':scope > .bd-lint', n);
      if (notes.length && !b) { n.insertAdjacentHTML('beforeend', '<span class="bd-lint" role="img"></span>'); b = $(':scope > .bd-lint', n); }
      if (!notes.length && b) b.remove();
      if (b) { b.title = 'Проверка текста:\n' + notes.join('\n'); b.setAttribute('aria-label', 'замечаний: ' + notes.length); }
    });
    if (L.HL) { if (ranges.length) CSS.highlights.set('lint-board', new Highlight(...ranges)); else CSS.highlights.delete('lint-board'); }
  }
  function setText(el, v) { if (el && document.activeElement !== el && el.textContent !== (v || '')) el.textContent = v || ''; }
  function field(f, ph, cls, tag) { return '<' + (tag || 'span') + ' class="bd-f ' + (cls || '') + '" data-f="' + f + '" contenteditable="plaintext-only" spellcheck="true" data-ph="' + esc(ph) + '" role="textbox" aria-label="' + esc(ph) + '"></' + (tag || 'span') + '>'; }

  function frameNode(f) {
    let n = nodes.get(f.id);
    if (!n) {
      n = document.createElement('section');
      n.className = 'bd-frame';
      n.dataset.id = f.id;
      n.dataset.fresh = '1';
      n.innerHTML =
        '<span class="bd-far-f" aria-hidden="true"></span>' +
        '<header class="bd-frame-h" title="тяните за шапку, чтобы переставить эпизод вместе со сценами"><button type="button" class="bd-ico bd-fold" data-a="ffold" aria-expanded="true" aria-label="свернуть рамку"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M4 5.5 7 8.5l3-3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' + field('title', 'Эпизод', 'bd-ftitle') +
          '<span class="bd-ep"></span>' +
          '<span class="bd-fnew" hidden><button type="button" class="bd-fnew-go" data-a="fnew"></button><button type="button" class="bd-fnew-x" data-a="fnewno" aria-label="не добавлять эти сцены на доску" title="не нужно — больше не предлагать">×</button></span>' +
          '<div class="bd-seg" role="radiogroup" aria-label="вид рамки">' + Object.keys(VIEWS).map(k => '<button type="button" role="radio" data-view="' + k + '" title="' + esc(VIEW_TIP[k]) + '">' + VIEWS[k] + '</button>').join('') + '</div>' +
          '<button type="button" class="bd-ico bd-menu" data-a="fmenu" aria-label="меню рамки">' + I.more + '</button>' +
        '</header><p class="bd-fnote" hidden></p><div class="bd-mood" hidden></div><div class="bd-lanes"></div><span class="bd-resize" aria-hidden="true"></span>';
      layer.prepend(n);
      nodes.set(f.id, n); sizeWatch.observe($('.bd-frame-h', n));
    }
    setText($('[data-f=title]', n), f.title);
    // подпись под названием — только если она что-то добавляет
    const same = f.ep && String(f.title || '').trim().toLowerCase() === epName(f.ep).toLowerCase();
    const epTxt = f.ep ? (same ? '' : 'эпизод ' + f.ep) + (store.epDraft && store.epDraft[f.ep] ? (same ? '' : ' · ') + 'черновик' : '') : f.tpl ? '' : 'не связана с текстом';
    $('.bd-ep', n).textContent = epTxt;
    $('.bd-ep', n).hidden = !epTxt;
    // в тексте эпизода есть сцены, которых нет на доске (дописали после раскладки)
    const miss = missingScenes(f), fw = $('.bd-fnew', n);
    fw.hidden = !miss.length;
    if (miss.length) { const t = '+ ' + miss.length + ' ' + plural(miss.length, 'сцена', 'сцены', 'сцен') + ' из текста'; const g = $('.bd-fnew-go', n); if (g.textContent !== t) g.textContent = t; g.title = 'Нет на доске: ' + miss.map(m => m.title).join(', ') + '. Добавить карточки — каждую после предыдущей сцены'; }
    const fn = $('.bd-fnote', n); fn.hidden = !f.note; if (f.note && fn.textContent !== f.note) fn.textContent = f.note;
    $$('[data-view]', n).forEach(b => b.setAttribute('aria-checked', String((f.view || 'free') === b.dataset.view)));
    moodStrip(f, $('.bd-mood', n));
    n.style.left = (f.x || 0) + 'px'; n.style.top = (f.y || 0) + 'px'; n.style.width = (f.w || 1200) + 'px';
    if ((f.view || 'free') === 'free') { n.style.height = (f.h || 480) + 'px'; const ln = $('.bd-lanes', n); ln.innerHTML = ''; delete ln.dataset.html; }
    n.classList.toggle('is-lanes', (f.view || 'free') !== 'free');
    n.classList.toggle('is-folded', !!f.fold);
    // издалека — название эпизода (у свёрнутого — и сколько сцен) постоянного экранного размера
    const fc = cardsIn(f.id).length, ft = (f.title || 'Эпизод') + (f.fold ? ' · ' + fc + ' ' + plural(fc, 'сцена', 'сцены', 'сцен') : '');
    const ff = $('.bd-far-f', n); if (ff.textContent !== ft) ff.textContent = ft;
    const fb = $('.bd-fold', n); fb.setAttribute('aria-expanded', String(!f.fold)); fb.setAttribute('aria-label', f.fold ? 'развернуть рамку' : 'свернуть рамку'); fb.title = f.fold ? 'развернуть: показать сцены' : 'свернуть в полоску: остаются название и мгла';
    const sum = f.fold ? cardsIn(f.id).length : 0;
    $('.bd-ep', n).textContent = f.fold ? sum + ' ' + plural(sum, 'сцена', 'сцены', 'сцен') + (epTxt ? ' · ' + epTxt : '') : epTxt;
    $('.bd-ep', n).hidden = !f.fold && !epTxt;
    return n;
  }

  // ── Полоса мглы эпизода: сцены по порядку, тон — характер сцены, засечки — размеченные куски ──
  const MOOD_TONE = { clear: '#a9b8c9', haze: '#7d8999', razv: '#6c8a8c', mgla: '#4a505c', sut: '#3a4560', hmar: '#3d3049', morok: '#5a2f3e', dark: '#0b0b0d' };
  const innerTag = html => (String(html || '').match(/<div\b[^>]*class="scene-inner"[^>]*>/) || [''])[0];
  const moodOfHtml = html => ((innerTag(html).match(/\bdata-mood="([^"]*)"/) || [])[1] || '');
  function moodStrip(f, box) {
    const list = f.ep && window.NPMood ? epScenes(f.ep) : null;
    if (!list || !list.length) { box.hidden = true; return; }
    const h = list.map((sc, i) => {
      const html = String(sc.html || ''), v = moodOfHtml(html), id = (v.split(/[|@]/)[0] || 'mgla'), tag = innerTag(html);
      const body = html.slice(tag.length), ticks = [];
      const re = /\bdata-mood="([^"]*)"/g; let m;
      while ((m = re.exec(body))) ticks.push('<i class="bd-mood-t' + (m[1] === '=' ? ' is-back' : '') + '" style="left:' + (m.index / Math.max(1, body.length) * 100).toFixed(1) + '%;--mt:' + (MOOD_TONE[m[1].split(/[|@]/)[0]] || 'transparent') + '"></i>');
      const name = (sc.title || 'сцена ' + (i + 1)).replace(/<[^>]*>/g, '');
      return '<button type="button" tabindex="' + (i ? -1 : 0) + '" class="bd-mood-s' + (v ? '' : ' is-def') + '" data-i="' + i + '" style="--mt:' + (MOOD_TONE[id] || MOOD_TONE.mgla) + '" title="' + esc(name + ' — мгла: ' + (window.NPMood.label ? NPMood.label(v || 'mgla') : id) + (ticks.length ? ', внутри размечено мест: ' + ticks.length : '')) + '">' + ticks.join('') + '</button>';
    }).join('');
    const key = f.ep + '|' + h;
    if (box.dataset.k !== key) { box.innerHTML = '<span class="bd-mood-l">мгла</span><div class="bd-mood-row">' + h + '</div>'; box.dataset.k = key; box.dataset.ep = f.ep; }
    // пока мгла не размечена ни в одной сцене — тонкая черта без подписи: место то же (рамка не прыгает),
    // а щёлкнуть по сцене, чтобы задать ей мглу, по-прежнему можно
    box.classList.toggle('is-blank', !list.some(sc => /\bdata-mood="/.test(String(sc.html || ''))));
    box.hidden = false;
  }
  document.addEventListener('pointerdown', e => { if (e.target.closest && e.target.closest('.bd-mood')) e.stopPropagation(); }, true);
  // полоса мглы — одна остановка Tab, по сценам — стрелками (иначе Tab застревает в двадцати отрезках)
  document.addEventListener('keydown', e => {
    const b = e.target.closest && e.target.closest('.bd-mood-s');
    if (!b || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
    const all0 = $$('.bd-mood-s', b.parentElement), i = all0.indexOf(b), nx = all0[i + (e.key === 'ArrowRight' ? 1 : -1)];
    if (nx) { e.preventDefault(); e.stopPropagation(); b.tabIndex = -1; nx.tabIndex = 0; nx.focus(); }
  }, true);
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('.bd-mood-s');
    if (!b || !window.NPMood || !NPMood.pick) return;
    e.stopPropagation();
    const ep = +b.closest('.bd-mood').dataset.ep, i = +b.dataset.i, list = epScenes(ep);
    if (!list || !list[i]) return;
    const r = b.getBoundingClientRect();
    NPMood.pick(r.left, r.bottom + 6, 'Мгла сцены', moodOfHtml(list[i].html) || 'mgla', v => {
      editScenes(ep, data => {
        const sc = data[i]; if (!sc) return;
        const tag = innerTag(sc.html); if (!tag) return;
        let t = tag.replace(/\s*\bdata-mood="[^"]*"/, '');
        if (v && v !== '=') t = t.replace(/>$/, ' data-mood="' + v + '">');
        sc.html = sc.html.replace(tag, t);
      });
      render && render();
    });
  }, true);

  function cardNode(c) {
    let n = nodes.get(c.id);
    if (!n) {
      n = document.createElement('article');
      n.className = 'bd-card';
      n.dataset.id = c.id;
      n.dataset.fresh = '1';
      // строение: шапка (название и меню) · сведения о сцене в одну колонку подписей ·
      // стопка плашек · строка действий · переход к тексту — отдельной полосой внизу
      n.innerHTML =
        '<div class="bd-far" aria-hidden="true"><span class="bd-far-t"></span><span class="bd-far-n"></span></div>' +
        '<header class="bd-card-h">' + field('title', 'Название сцены', 'bd-title') + '<button type="button" class="bd-tedit" data-a="tedit" title="переименовать (двойной щелчок по названию)" aria-label="переименовать сцену"><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M11 2.5l2.5 2.5L6 12.5 3 13l.5-3z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg></button>' +
          '<button type="button" class="bd-ico bd-menu" data-a="cmenu" aria-label="меню карточки">' + I.more + '</button></header>' +
        '<p class="bd-chelp" hidden></p><p class="bd-cex" hidden></p>' +
        '<dl class="bd-meta">' +
          '<dt class="bd-k m-place">где</dt><dd class="m-place">' + field('place', 'ИНТ. МЕСТО — ВРЕМЯ', 'bd-place') + '</dd>' +
          '<dt class="bd-k m-who">кто</dt><dd class="bd-whos m-who"><span class="bd-tags"></span>' + field('whoadd', '+ имя', 'bd-who-add') + '</dd>' +
          '<dt class="bd-k m-shift" title="Что меняется для героя к концу сцены: было → стало">сдвиг</dt>' +
          '<dd class="bd-shift m-shift"><button type="button" class="bd-sign" data-a="sign" aria-label="знак сдвига: плюс — герою лучше, минус — хуже" title="плюс — к концу сцены герою лучше, минус — хуже"></button>' + field('from', 'было', 'bd-from') + '<span class="bd-arr" aria-hidden="true">→</span>' + field('to', 'стало', 'bd-to') + '</dd>' +
          '<dt class="bd-k bd-stt-k m-top" title="Статус: кто в сцене сверху — главнее, сильнее, ведёт — в начале и в конце. Смена верха делает сцену живой">верх</dt>' +
          '<dd class="bd-stt m-top"><button type="button" class="bd-sttb" data-a="top" data-i="0" aria-label="кто сверху в начале сцены"></button><span class="bd-arr" aria-hidden="true">→</span><button type="button" class="bd-sttb" data-a="top" data-i="1" aria-label="кто сверху в конце сцены"></button></dd>' +
        '</dl>' +
        '<ol class="bd-plates"></ol>' +
        '<footer class="bd-card-f"><button type="button" class="bd-add" data-a="addplate">+ плашка</button><button type="button" class="bd-add bd-meta-t" data-a="metashow" aria-expanded="false" title="показать пустые сведения: где, кто, сдвиг, верх">+ сведения</button><span class="bd-hints"></span><span class="bd-line-tag" hidden></span><button type="button" class="bd-chip bd-status" data-a="status" title="статус: щёлкните, чтобы сменить"></button></footer>' +
        '<button type="button" class="bd-scene" data-a="scene"></button>' +
        '<span class="bd-dot" data-dot title="потяните, чтобы связать" aria-hidden="true"></span>';
      layer.appendChild(n);
      nodes.set(c.id, n); sizeWatch.observe(n);
    }
    setText($('[data-f=title]', n), c.title);
    setText($('[data-f=place]', n), c.place);
    // персонажи — метки: тянуть на другую карточку — скопировать, на пустое место — убрать
    const th = (c.who || []).map((nm, i) => '<span class="bd-tag' + (i === 0 ? ' is-lead' : '') + '" data-tag="' + esc(nm) + '" style="--tc:' + colorOf('who:' + nm) + '" title="' + esc(charTip(nm)) + (i === 0 ? 'Ведёт сцену: по нему карточка встаёт в ряд вида «персонажи». ' : '') + 'Щелчок — карточка персонажа. Тяните, чтобы поменять порядок или скопировать на другую карточку"><span class="bd-tag-t">' + esc(nm) + '</span><button type="button" class="bd-tag-x" data-a="tagdel" aria-label="убрать ' + esc(nm) + ' из сцены">×</button></span>').join('');
    const tb = $('.bd-tags', n); if (tb.dataset.h !== th) { tb.innerHTML = th; tb.dataset.h = th; }
    setText($('[data-f=from]', n), c.from);
    setText($('[data-f=to]', n), c.to);
    const sign = $('.bd-sign', n);
    sign.textContent = c.sign === '+' ? '+' : c.sign === '-' ? '−' : '±';
    sign.dataset.v = c.sign || '';
    const lt = $('.bd-line-tag', n);
    lt.hidden = !c.line; lt.textContent = c.line ? 'линия ' + c.line : ''; lt.dataset.v = c.line || '';
    const ch = $('.bd-chelp', n);
    ch.hidden = !c.help; if (c.help && ch.textContent !== c.help) ch.textContent = c.help;
    const tpl = !!c.tpl && !(c.scene && c.scene.sid);
    // разобранный пример — пока точка каркаса пустая и автор не отказался от подсказок
    const cx = $('.bd-cex', n), exOn = !!c.ex && tpl && prefs.level !== 'pro' && !platesOf(c).some(plateFilled);
    cx.hidden = !exOn; if (exOn && cx.textContent !== 'Пример: ' + c.ex) cx.textContent = 'Пример: ' + c.ex;
    n.classList.toggle('is-tpl', tpl); n.classList.toggle('has-scene', !!(c.scene && c.scene.sid));
    // у карточки каркаса пустые сведения о сцене не показываем — только название и что это за точка
    $('.bd-meta', n).hidden = tpl && !c.place && !(c.who && c.who.length) && !c.from && !c.to && !c.sign && !n.contains(document.activeElement);
    $('.bd-shift', n).classList.toggle('is-empty', !c.from && !c.to);
    // пустые сведения в покое не показываем: карточке хватает идеи или пары плашек
    n.classList.toggle('e-place', !c.place); n.classList.toggle('e-who', !(c.who && c.who.length));
    n.classList.toggle('e-shift', !c.from && !c.to && !c.sign); n.classList.toggle('e-top', !c.top0 && !c.top1);
    // статус: кто сверху в начале и в конце
    const tops = $$('.bd-sttb', n), tv = [c.top0 || '', c.top1 || ''];
    tops.forEach((b, i) => { const t = tv[i] || 'кто?'; if (b.textContent !== t) b.textContent = t; b.classList.toggle('is-set', !!tv[i]); b.style.setProperty('--tc', tv[i] ? colorOf('who:' + tv[i]) : ''); });
    const td = $('.bd-stt', n); td.classList.toggle('is-flip', !!(tv[0] && tv[1] && tv[0] !== tv[1])); td.classList.toggle('is-empty', !tv[0] && !tv[1]);
    td.title = tv[0] && tv[1] ? (tv[0] === tv[1] ? 'верх не сменился — сцена может казаться застывшей' : 'верх сменился: ' + tv[0] + ' → ' + tv[1]) : '';
    td.hidden = $('.bd-stt-k', n).hidden = !(c.who && c.who.length) && !tv[0] && !tv[1];
    const st = $('.bd-status', n); st.textContent = STATUS[c.status || 'idea']; st.dataset.v = c.status || 'idea';
    const sc = $('.bd-scene', n), info = c.scene && c.scene.sid ? sceneBySid(c.scene.ep, c.scene.sid) : null;
    sc.dataset.v = info ? 'linked' : c.scene && c.scene.sid ? 'lost' : 'none';
    const psAll = platesOf(c), psDone = psAll.filter(p => p.done).length;
    const scTxt = info ? 'к тексту · сцена ' + (info.idx + 1) + (psAll.length ? ' · написано ' + psDone + ' из ' + psAll.length : '') + (info.draft ? ' · скрыта' : '') : c.scene && c.scene.sid ? 'сцена в тексте не найдена' : 'сделать сценой в тексте';
    if (sc.textContent !== scTxt) sc.innerHTML = '<span>' + esc(scTxt) + '</span><span class="bd-scene-i" aria-hidden="true">' + (info ? '↗' : '+') + '</span>';
    // мягкие подсказки: значок, по щелчку — объяснение
    const hints = [];
    if (prefs.hints && !tpl) {
      if (!c.from && !c.to && !c.sign) hints.push('<button type="button" class="bd-hint" data-a="hint" data-h="shift" aria-label="' + HINT_TEXT.shift[0] + '" title="' + HINT_TEXT.shift[0] + '">' + I.hint + '</button>');
      if (chainBroken(c)) hints.push('<button type="button" class="bd-hint bd-hint-chain" data-a="hint" data-h="chain" aria-label="' + HINT_TEXT.chain[0] + '" title="' + HINT_TEXT.chain[0] + '">' + I.chain + '</button>');
    }
    const hb = $('.bd-hints', n), hh = hints.join('');
    if (hb.innerHTML !== hh) hb.innerHTML = hh;
    n.style.width = (c.w || CARD_W) + 'px';
    n.classList.toggle('is-sel', sel.has(c.id));
    n.classList.toggle('is-folded', folded(c));
    // плашки
    const ol = $('.bd-plates', n), ps = platesOf(c);
    ps.forEach((p, i) => {
      const pn = plateNode(p);
      if (pn.parentNode !== ol || ol.children[i] !== pn) ol.insertBefore(pn, ol.children[i] || null);
    });
    [...ol.children].forEach(ch => { if (!ps.some(p => p.id === ch.dataset.id)) { if (!els.get(ch.dataset.id)) { nodes.delete(ch.dataset.id); exitNode(ch); } } });
    return n;
  }
  function chainBroken(c) {
    if (!c.frame) return false;
    const list = cardsIn(c.frame), i = list.indexOf(c);
    if (i <= 0) return false;
    // цепочку «поэтому / но» проверяем, только если автор начал её вести в этой рамке: сразу после
    // раскладки текста связей нет ни у одной сцены, и двадцать одинаковых значков — шум, а не подсказка
    const ids = new Set(list.map(x => x.id)), isScene = l => l.k === 'scene' && ids.has(l.b) && get(l.a) && get(l.a).t === 'card';
    if (!all('link').some(isScene)) return false;
    return !all('link').some(l => isScene(l) && l.b === c.id);
  }

  function plateNode(p) {
    let n = nodes.get(p.id);
    // вопрос к себе: сверху вопрос, ниже — поле для ответа (у старых плашек-вопросов только текст)
    const pk = (p.k || 'desc') + (p.k === 'q' && p.ask != null ? '-ask' : '');
    if (!n || n.dataset.k !== pk) {
      const old = n;
      n = document.createElement('li');
      n.className = 'bd-plate k-' + (p.k || 'desc');
      n.dataset.id = p.id;
      if (!old) n.dataset.fresh = '1';
      n.dataset.k = pk;
      let body = '';
      if (p.k === 'line') body = field('who', 'ИМЯ', 'bd-pwho') + field('text', 'реплика', 'bd-ptext', 'div');
      else if (p.k === 'gcd') body = '<p class="bd-phelp" hidden></p><div class="bd-gcd"><span class="bd-gl">цель</span>' + field('goal', 'чего хочет', '', 'div') + '<span class="bd-gl">конфликт</span>' + field('conflict', 'что мешает', '', 'div') + '<span class="bd-gl">исход</span>' + field('outcome', 'чем кончается', '', 'div') + '</div>';
      else if (p.k === 'beat') body = field('label', 'шаг: что меняется', 'bd-plabel') + '<p class="bd-phelp" hidden></p>' + field('text', 'что происходит', 'bd-ptext', 'div');
      else if (p.k === 'q' && p.ask != null) body = '<span class="bd-qmark" aria-hidden="true">?</span>' + field('ask', 'вопрос к себе', 'bd-pask', 'div') + field('text', 'ваш ответ — как получится, хоть пару слов', 'bd-ptext bd-pans', 'div') +
        '<button type="button" class="bd-qconv" data-a="qconv" hidden title="вопрос исчезнет, ответ станет обычной плашкой сцены">ответ → в описание</button>';
      else body = field('text', p.k === 'q' ? 'вопрос: а что, если…' : 'описание', 'bd-ptext', 'div');
      n.innerHTML = '<span class="bd-grip" data-grip title="перетащить" aria-hidden="true">' + I.grip + '</span>' +
        '<div class="bd-pbody">' + body + '<div class="bd-marks"></div></div>' +
        '<button type="button" class="bd-ico bd-menu" data-a="pmenu" aria-label="меню плашки">' + I.more + '</button>' +
        '<span class="bd-dot" data-dot aria-hidden="true"></span>';
      if (old) old.replaceWith(n);
      nodes.set(p.id, n);
    }
    ['text', 'who', 'goal', 'conflict', 'outcome', 'label', 'ask'].forEach(f => { const el = $('[data-f=' + f + ']', n); if (el) setText(el, p[f]); });
    const qc = $('.bd-qconv', n); if (qc) qc.hidden = !String(p.text || '').trim();
    // подсказка шаблона видна, пока плашка пустая; потом — во всплывающей подписи у названия
    const ph = $('.bd-phelp', n);
    if (ph) {
      const filled = !!(p.text || p.goal || p.conflict || p.outcome);
      ph.hidden = !p.help || filled;
      if (p.help && ph.textContent !== p.help) ph.textContent = p.help;
      const lb = $('[data-f=label]', n); if (lb) lb.title = p.help || '';
    }
    $('.bd-marks', n).innerHTML = (p.marks || []).map((m, i) => {
      const g = get(m.g);
      if (!g) return '';
      const w = gunInfo(g).warn;
      const T = TR[kindOf(g)];
      return '<button type="button" class="bd-mark k-' + kindOf(g) + ' s-' + m.s + (w.length ? ' has-warn' : '') + '" data-a="mark" data-i="' + i + '" style="--gc:' + colorOf(g.id) + '" title="' + esc(T.one + ' «' + (g.name || '…') + '» — ' + STAGE[m.s] + (w.length ? '. ' + w.join(', ') : '')) + '">' + SI(m.s) + '<span>' + esc(g.name || T.one) + '</span></button>';
    }).join('');
    n.classList.toggle('is-sel', sel.has(p.id));
    n.classList.toggle('is-hit', hits.has(p.id));
    // галочка «написано» — только у карточки, связанной со сценой: ставится и здесь, и на полях текста
    const pc = p.card && get(p.card), linked = !!(pc && pc.scene && pc.scene.sid);
    let dn = $('.bd-pdone', n);
    if (linked && !dn) { $(':scope > .bd-menu', n).insertAdjacentHTML('beforebegin', '<button type="button" class="bd-pdone" data-a="pdone" aria-label="написано в тексте" title="написано в тексте: отметка видна и на полях сцены"></button>'); dn = $('.bd-pdone', n); }
    if (!linked && dn) { dn.remove(); dn = null; }
    if (dn) dn.setAttribute('aria-pressed', String(!!p.done));
    n.classList.toggle('is-done', linked && !!p.done);
    if (!p.card) {
      n.classList.add('is-free');
      n.style.left = (p.x || 0) + 'px'; n.style.top = (p.y || 0) + 'px';
      if (n.parentNode !== layer) layer.appendChild(n);
    } else { n.classList.remove('is-free'); n.style.left = ''; n.style.top = ''; }
    return n;
  }

  // где что стояло до перерисовки — чтобы сдвинутое доехало до нового места (FLIP)
  function snapshot() {
    const m = new Map();
    nodes.forEach((n, id) => { if (n.isConnected && !n.classList.contains('is-ghost')) m.set(id, n.getBoundingClientRect()); });
    motion.from.forEach((r, id) => m.set(id, r));
    motion.from.clear();
    return m;
  }
  function play(before) {
    const moved = [], delta = new Map();
    let i = 0;
    before.forEach((b, id) => {
      const n = nodes.get(id);
      if (!n || !n.isConnected || dragIds.has(id) || n.classList.contains('is-dragging')) return;
      const a = n.getBoundingClientRect();
      delta.set(id, { n, dx: (b.left - a.left) / view.z, dy: (b.top - a.top) / view.z });
    });
    delta.forEach((d, id) => {
      // плашка в карточке едет вместе с карточкой — считаем только её собственный сдвиг
      const host = d.n.parentElement && d.n.parentElement.closest('.bd-card');
      const hd = host && delta.get(host.dataset.id);
      const dx = d.dx - (hd ? hd.dx : 0), dy = d.dy - (hd ? hd.dy : 0);
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      d.n.style.transition = 'none';
      d.n.style.translate = dx + 'px ' + dy + 'px';
      moved.push([d.n, motion.stagger ? Math.min(i++ * 14, 160) : 0]);
    });
    motion.stagger = false;
    if (!moved.length) return;
    void layer.offsetWidth;
    const dur = moved.length > 30 ? 300 : 240;
    moved.forEach(([n, delay]) => {
      n.style.transition = 'translate ' + dur + 'ms cubic-bezier(0.22, 1, 0.36, 1) ' + delay + 'ms';
      n.style.translate = '0px 0px';
    });
    // связи и нити едут вместе с карточками
    const until = performance.now() + dur + 200;
    (function follow() { drawLinks(); if (performance.now() < until) requestAnimationFrame(follow); })();
    moved.forEach(([n]) => {
      const done = () => { n.style.transition = ''; n.style.translate = ''; };
      n.addEventListener('transitionend', e => { if (e.propertyName === 'translate' && e.target === n) done(); }, { once: true });
      setTimeout(done, dur + 2000);
    });
  }
  // появление: из лёгкого размытия на место; удаление — тише появления
  function exitNode(n) {
    if (still() || !n.isConnected) { n.remove(); return; }
    const list = n.parentElement && n.parentElement.classList.contains('bd-plates') ? n.parentElement : null;
    if (list) { // плашка из стопки: призрак поверх, соседи съезжают на её место
      const card = list.closest('.bd-card'), pr = n.getBoundingClientRect(), cr = card.getBoundingClientRect();
      n.style.position = 'absolute';
      n.style.left = (pr.left - cr.left) / view.z + 'px'; n.style.top = (pr.top - cr.top) / view.z + 'px';
      n.style.width = pr.width / view.z + 'px';
      card.appendChild(n);
    }
    n.removeAttribute('data-id');
    n.classList.add('is-ghost', 'bd-exit');
    n.addEventListener('animationend', () => n.remove(), { once: true });
    setTimeout(() => n.remove(), 400); // запасной путь, если конец анимации не пришёл: призрак не висит
  }
  function enterFresh() {
    $$('[data-fresh]', layer).forEach(n => {
      n.removeAttribute('data-fresh');
      if (still()) return;
      n.classList.add('bd-enter');
      const off = () => n.classList.remove('bd-enter');
      n.addEventListener('animationend', off, { once: true });
      setTimeout(off, 1500);
    });
  }
  function render() {
    const doFlip = motion.flip && !still();
    motion.flip = false;
    const before = doFlip ? snapshot() : null;
    if (!doFlip) motion.from.clear();
    const seen = new Set();
    const frames = all('frame');
    frames.forEach(f => { frameNode(f); seen.add(f.id); });
    all('card').forEach(c => { const n = cardNode(c); seen.add(c.id); platesOf(c).forEach(p => seen.add(p.id)); n.classList.toggle('is-hit', hits.has(c.id)); });
    all('plate').filter(p => !p.card || !get(p.card)).forEach(p => { if (p.card && !get(p.card)) p = Object.assign({}, p, { card: '' }); plateNode(p); seen.add(p.id); });
    [...els.values()].filter(isBlk).forEach(e => { blkNode(e); seen.add(e.id); });
    nodes.forEach((n, id) => { if (!seen.has(id)) { nodes.delete(id); exitNode(n); } });
    // карточки: свободно — по своим координатам; в рамке с дорожками — по дорожкам
    all('card').forEach(c => {
      const f = get(c.frame), n = nodes.get(c.id);
      if (!f || (f.view || 'free') === 'free' || inFlight(c.id)) { n.style.left = (c.x || 0) + 'px'; n.style.top = (c.y || 0) + 'px'; }
    });
    // номер сцены в эпизоде — его видно издалека, когда названия уже не помещаются
    // надписи «издалека»: название и номер сцены в эпизоде
    all('card').forEach(c => { const n = nodes.get(c.id), t = n && n.querySelector('.bd-far-t'); if (t && t.textContent !== (c.title || 'без названия')) t.textContent = c.title || 'без названия'; });
    frames.forEach(f => cardsIn(f.id).forEach((c, i) => { const n = nodes.get(c.id), e = n && n.querySelector('.bd-far-n'); if (e && e.textContent !== String(i + 1)) e.textContent = String(i + 1); }));
    frames.forEach(f => {
      // свёрнутая — полоска: шапка и мгла на месте рамки, высота — по содержимому
      if (f.fold) { const n = nodes.get(f.id); if ((f.view || 'free') === 'free') { const r = frameRect(f); n.style.left = r.x + 'px'; n.style.top = r.y + 'px'; n.style.width = r.w + 'px'; } n.style.height = ''; return; }
      if ((f.view || 'free') !== 'free') { layoutLanes(f); return; }
      // свободная рамка растёт под свои карточки (на вид; размер в данных — тот, что задан)
      // свободная рамка обнимает свои карточки со всех сторон — и пока их тянут
      const n = nodes.get(f.id), r = frameRect(f);
      n.style.left = r.x + 'px'; n.style.top = r.y + 'px'; n.style.width = r.w + 'px'; n.style.height = r.h + 'px';
    });
    drawLinks();
    if (before) { play(before); clearTimeout(render.pinT); render.pinT = setTimeout(() => { renderPins(); placeCpop(); drawLinks(); }, 420); } // флажки и связи — по местам после того, как всё доехало
    enterFresh();
    cbox = contentBox();
    if (!drag) { cancelAnimationFrame(sepQ); sepQ = requestAnimationFrame(separateFrames); }
    renderCursors();
    $('.bd-empty', root).hidden = !(loaded && !drawn());
    updateWarnCount();
    if (side.dataset.panel === 'guns' && !side.hidden && !side.contains(document.activeElement)) renderGuns();
    if (side.dataset.panel === 'chars' && !side.hidden && !side.contains(document.activeElement)) renderChars();
    if (side.dataset.panel === 'coach' && !side.hidden && !side.contains(document.activeElement)) renderCoach();
    updateSelBar();
    updateCtb();
    updateUndoBtns();
    miniCollect();
    drawMini();
    if (!isOpen()) return;
    renderPins();
    placeFbar();
    if (!cpop.hidden) { if (cmOpen && !get(cmOpen)) closeThread(); else { updThread(); placeCpop(); } }
    if (side.dataset.panel === 'cmts' && !side.hidden && !side.contains(document.activeElement)) renderCmts();
  }
  function lanesOf(f) {
    const cs = cardsIn(f.id);
    if (f.view === 'acts') { const A = actsOf(f); return { list: A.map((a, i) => ({ key: i + 1, title: a.t, hint: a.h })), keyOf: c => actNo(c, A.length) }; }
    if (f.view === 'lines') return { list: LINES.map(k => ({ key: k, title: k ? 'Линия ' + k : 'Вне линий', hint: LINE_HINT[k] })), keyOf: c => (c.line || '') };
    // дорожка — у каждого, кто первым стоит хотя бы в одной сцене рамки (порядок — по первому появлению)
    const names = [];
    cs.forEach(c => { const w = c.who && c.who[0]; if (w && !names.includes(w)) names.push(w); });
    return { list: names.map(nm => ({ key: nm, title: nm, hint: 'Сцены, где ведёт ' + nm + ': это имя первое в строке «кто».' })).concat([{ key: '', title: 'Без персонажей', hint: 'В строке «кто» никого нет. Впишите имя — карточка перейдёт в его ряд.' }]), keyOf: c => (c.who && c.who[0]) || '' };
  }
  // высота шапки рамки (с пояснением, если оно есть)
  function frameHead(f) {
    const n = nodes.get(f.id);
    if (!n) return FRAME_HEAD;
    // шапка, пояснение и полоса мглы — всё, что стоит над рядами (без полосы ряды съезжали под карточки)
    const h = $('.bd-frame-h', n), note = $('.bd-fnote', n), md = $('.bd-mood', n);
    if (md && !md.hidden && frameHead.mm == null) { const cs = getComputedStyle(md); frameHead.mm = (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0); }
    const mh = md && !md.hidden ? md.offsetHeight + (frameHead.mm || 0) : 0;
    return (h ? h.offsetHeight : FRAME_HEAD) + (note && !note.hidden ? note.offsetHeight : 0) + mh;
  }
  // ряды: у каждого — шапка с названием и признаком, по которому туда кладут; карточки — ниже шапки
  // карточка сменила высоту (догрузился шрифт, развернулся текст) — ряды раскладываются сразу,
  // а не при следующем щелчке, иначе карточки «прыгают» под рукой
  let sizeQ = 0;
  const sizeWatch = new ResizeObserver(() => {
    if (sizeQ || drag) return;
    sizeQ = requestAnimationFrame(() => { sizeQ = 0; if (!ctb.hidden) { const c = ctbCard(); if (c) placeCtb(c, true); } /* карточка выросла — панель не наезжает на неё */ if (pushRows()) return; if (all('frame').some(f => (f.view || 'free') !== 'free')) render(); });
  });
  // Свободная рамка рядами: карточка выросла (плашки, текст) и легла на ряд под собой — нижние ряды
  // отъезжают вниз ровно настолько, чтобы остался обычный промежуток. Вверх сами не возвращаются,
  // чтобы ничего не двигалось под рукой, когда плашку убирают
  function pushRows() {
    if (!loaded || drag) return false;
    let moved = false;
    all('frame').forEach(f => {
      if ((f.view || 'free') !== 'free' || f.fold) return;
      const cs = cardsIn(f.id).map(c => { const n = nodes.get(c.id); return n && n.offsetHeight ? { c, x: c.x || 0, y: c.y || 0, w: n.offsetWidth, h: n.offsetHeight } : null; }).filter(Boolean);
      cs.forEach(a => {
        const under = cs.filter(b => b !== a && b.y > a.y + ROW_TOL / 2 && b.x < a.x + a.w && b.x + b.w > a.x && b.y < a.y + a.h + 24);
        if (!under.length) return;
        const top = Math.min(...under.map(b => b.y)), dy = Math.ceil(a.y + a.h + ROW_GY - top);
        if (dy <= 0) return;
        cs.forEach(b => { if (b.y >= top - 1) { b.y += dy; patch(b.c.id, { y: b.y }); moved = true; } });
      });
    });
    if (moved) changed();
    return moved;
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (nodes.size) render(); });
  const LANE_GAP = 40;
  // место в ряду вида: своё (lx), без него — по порядку сцен, как на временной шкале: n-я сцена эпизода
  // стоит на n-м месте во всех рядах
  let laneIdx = new Map();
  const lanePos = (c, f) => (c.lx && c.lx[f.view] != null ? c.lx[f.view] : (f.x || 0) + 24 + (laneIdx.get(c.id) || 0) * (CARD_W + LANE_GAP));
  function layoutLanes(f) {
    const n = nodes.get(f.id), L = lanesOf(f), cs = cardsIn(f.id);
    laneIdx = new Map(cs.map((c, i) => [c.id, i]));
    const lanes = $('.bd-lanes', n);
    const html = L.list.map(lane => '<div class="bd-lane" data-key="' + esc(lane.key) + '"><div class="bd-lane-head">' + (f.view === 'acts' ? '<button type="button" class="bd-lane-t bd-lane-ed" data-a="laneed" data-i="' + (lane.key - 1) + '" title="переименовать, добавить или убрать ряды">' + esc(lane.title) + '</button>' : '<span class="bd-lane-t">' + esc(lane.title) + '</span>') + (lane.hint ? '<span class="bd-lane-hint">' + esc(lane.hint) + '</span>' : '') + '</div></div>').join('');
    if (lanes.dataset.html !== html) { lanes.innerHTML = html; lanes.dataset.html = html; }
    const laneEls = $$('.bd-lane', lanes);
    let y = (f.y || 0) + frameHead(f), maxR = 0;
    L.list.forEach((lane, i) => {
      const el = laneEls[i], head = $('.bd-lane-head', el).offsetHeight;
      const inLane = cs.filter(c => L.keyOf(c) === lane.key);
      const top = y + head + 12;
      const h = Math.max(head + 12 + 96, ...inLane.map(c => head + 12 + nodes.get(c.id).offsetHeight + 24));
      // порядок в ряду — свой у вида (lx), без него — как в свободной раскладке; карточки не наезжают друг на друга
      let right = (f.x || 0) + 24 - LANE_GAP;
      inLane.slice().sort((a, b) => lanePos(a, f) - lanePos(b, f)).forEach(c => {
        const cn = nodes.get(c.id);
        if (inFlight(c.id)) return;
        const x = Math.round(Math.max(lanePos(c, f), right + LANE_GAP));
        cn.style.left = x + 'px'; cn.style.top = top + 'px';
        right = x + cn.offsetWidth; maxR = Math.max(maxR, right);
      });
      el.style.height = h + 'px';
      lane.y0 = y; lane.y1 = y + h;
      y += h;
    });
    n.style.height = (y - (f.y || 0) + 12) + 'px';
    n.style.width = Math.max(f.w || 1200, maxR - (f.x || 0) + 36) + 'px';
    f._lanes = L;
  }

  // ── Рамки не накладываются ────────────────────────────────
  // Видимый размер рамки бывает больше заданного (ряды актов, линий, персонажей растут под карточки,
  // свободная рамка обнимает свои карточки), поэтому после каждой раскладки рамки разводятся: какая
  // ниже — та уезжает под соседку вместе со своими сценами. Только что перенесённая рукой рамка
  // остаётся там, куда её поставили, — расступаются другие. Новые места сохраняются.
  const FRAME_GAP = 160; // с запасом: издалека название эпизода растёт вверх над рамкой
  // Доска не расползается: эпизод, свободная карточка или плашка, улетевшие дальше MAX_GAP от
  // остальных, подтягиваются к ближайшему соседу на обычный отступ. Свои промежутки до MAX_GAP
  // автор держит как хочет.
  const MAX_GAP = 900;
  const nodeRect = id => { const n = nodes.get(id); return n && n.isConnected ? { x: n.offsetLeft, y: n.offsetTop, w: n.offsetWidth, h: n.offsetHeight } : null; };
  function compactBoard() {
    const items = [
      ...all('frame').map(f => ({ e: f, r: nodeRect(f.id) })),
      ...all('card').filter(c => !get(c.frame)).map(c => ({ e: c, r: nodeRect(c.id) })),
      ...all('plate').filter(p => !p.card || !get(p.card)).map(p => ({ e: p, r: nodeRect(p.id) }))
    ].filter(x => x.r);
    if (items.length < 2) return [];
    const gapOf = (a, b) => ({ dx: Math.max(0, b.x - (a.x + a.w), a.x - (b.x + b.w)), dy: Math.max(0, b.y - (a.y + a.h), a.y - (b.y + b.h)) });
    const dist = (a, b) => { const g = gapOf(a, b); return Math.hypot(g.dx, g.dy); };
    // ядро — самое большое: обычно эпизод, вокруг которого всё и лежит
    items.sort((a, b) => b.r.w * b.r.h - a.r.w * a.r.h);
    const cluster = [items.shift()], moves = [];
    while (items.length) {
      let best = 0, bd = Infinity, near = null;
      items.forEach((it, i) => cluster.forEach(c => { const d = dist(it.r, c.r); if (d < bd) { bd = d; best = i; near = c; } }));
      const it = items.splice(best, 1)[0];
      if (bd > MAX_GAP) {
        const a = near.r, b = it.r, g = gapOf(a, b);
        let mx = 0, my = 0;
        if (g.dx > MAX_GAP || (g.dx > 0 && g.dy > MAX_GAP)) mx = b.x > a.x ? -(g.dx - FRAME_GAP) : g.dx - FRAME_GAP;
        if (g.dy > MAX_GAP || (g.dy > 0 && g.dx > MAX_GAP)) my = b.y > a.y ? -(g.dy - FRAME_GAP) : g.dy - FRAME_GAP;
        if (!mx && !my) { if (g.dx >= g.dy) mx = b.x > a.x ? -(g.dx - FRAME_GAP) : g.dx - FRAME_GAP; else my = b.y > a.y ? -(g.dy - FRAME_GAP) : g.dy - FRAME_GAP; }
        it.r = { x: b.x + mx, y: b.y + my, w: b.w, h: b.h };
        moves.push([it.e, Math.round(mx), Math.round(my)]);
      }
      cluster.push(it);
    }
    return moves;
  }
  function separateFrames() {
    if (drag || !loaded) return;
    const pulls = compactBoard();
    if (pulls.length) {
      pulls.forEach(([e, mx, my]) => {
        patch(e.id, { x: (e.x || 0) + mx, y: (e.y || 0) + my });
        if (e.t === 'frame') cardsIn(e.id).forEach(c => patch(c.id, { x: (c.x || 0) + mx, y: (c.y || 0) + my }));
      });
      changed(true);
      return; // после подтягивания — новая раскладка и снова проверка наложений
    }
    const fs = all('frame').map(f => { const n = nodes.get(f.id); return n && n.isConnected ? { f, x: n.offsetLeft, y: n.offsetTop, w: n.offsetWidth, h: n.offsetHeight } : null; }).filter(Boolean);
    if (fs.length < 2) { keepFrame = ''; return; }
    fs.sort((a, b) => (b.f.id === keepFrame) - (a.f.id === keepFrame) || a.y - b.y || a.x - b.x);
    const placed = [], moves = [];
    fs.forEach(r => {
      let dy = 0, guard = 0, hit;
      const over = p => r.x < p.x + p.w + FRAME_GAP && r.x + r.w + FRAME_GAP > p.x && r.y + dy < p.y + p.h + FRAME_GAP && r.y + dy + r.h + FRAME_GAP > p.y;
      while ((hit = placed.find(over)) && guard++ < 50) dy = hit.y + hit.h + FRAME_GAP - r.y;
      if (dy > 0) moves.push([r.f, Math.ceil(dy)]);
      placed.push({ x: r.x, y: r.y + dy, w: r.w, h: r.h });
    });
    keepFrame = '';
    if (!moves.length) return;
    moves.forEach(([f, dy]) => {
      patch(f.id, { y: (f.y || 0) + dy });
      cardsIn(f.id).forEach(c => patch(c.id, { y: (c.y || 0) + dy }));
    });
    changed(true);
  }

  // ── Связи (SVG) ──────────────────────────────────────────
  function anchor(id) {
    // карточка (или плашка в ней) в свёрнутой рамке — связь цепляется к полоске рамки: видно, что внутрь что-то ведёт
    const e0 = get(id), hostC = e0 && (e0.t === 'plate' && e0.card ? get(e0.card) : e0);
    if (hostC && hostC.t === 'card' && folded(hostC)) { const f = get(hostC.frame), fb = f && boxOf(f); return fb ? Object.assign({ folded: f.id }, fb) : null; }
    const n = nodes.get(id);
    if (!n || !n.isConnected || !n.offsetParent && !n.classList.contains('is-free')) return null;
    const e = get(id);
    return boxOf(e);
  }
  function pathBetween(a, b, l) {
    const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 }, bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const dx = bc.x - ac.x, dy = bc.y - ac.y;
    let p1, p2, c1, c2;
    if (Math.abs(dx) > Math.abs(dy) * 0.6) {
      const s = dx > 0 ? 1 : -1;
      p1 = { x: s > 0 ? a.x + a.w : a.x, y: ac.y }; p2 = { x: s > 0 ? b.x : b.x + b.w, y: bc.y };
      const k = Math.max(40, Math.abs(p2.x - p1.x) / 2);
      c1 = { x: p1.x + s * k, y: p1.y }; c2 = { x: p2.x - s * k, y: p2.y };
    } else {
      const s = dy > 0 ? 1 : -1;
      p1 = { x: ac.x, y: s > 0 ? a.y + a.h : a.y }; p2 = { x: bc.x, y: s > 0 ? b.y : b.y + b.h };
      const k = Math.max(40, Math.abs(p2.y - p1.y) / 2);
      c1 = { x: p1.x, y: p1.y + s * k }; c2 = { x: p2.x, y: p2.y - s * k };
    }
    // изгиб, заданный вручную, — вектор от конца связи до его «уса»
    if (l && l.c1) c1 = { x: p1.x + l.c1.x, y: p1.y + l.c1.y };
    if (l && l.c2) c2 = { x: p2.x + l.c2.x, y: p2.y + l.c2.y };
    const mid = { x: (p1.x + 3 * c1.x + 3 * c2.x + p2.x) / 8, y: (p1.y + 3 * c1.y + 3 * c2.y + p2.y) / 8 };
    return { d: 'M' + p1.x + ' ' + p1.y + ' C' + c1.x + ' ' + c1.y + ' ' + c2.x + ' ' + c2.y + ' ' + p2.x + ' ' + p2.y, mid, p1, p2, c1, c2 };
  }
  const linkG = new Map(), freshLinks = new Set();
  const SVGNS = 'http://www.w3.org/2000/svg';
  function drawLinks() {
    const seenL = new Set();
    all('link').forEach(l => {
      const a = anchor(l.a), b = anchor(l.b);
      if (!a || !b || (a.folded && a.folded === b.folded)) return; // оба конца в одной свёрнутой рамке — связь внутри неё
      seenL.add(l.id);
      const p = pathBetween(a, b, l);
      const cls = 'bd-l ' + (l.k === 'scene' ? 'bd-l-scene s-' + (l.sense || 'therefore') : 'bd-l-thread t-' + (l.type || 'other')) + (sel.has(l.id) ? ' is-sel' : '');
      const label = l.k === 'scene' ? (SENSE[l.sense || 'therefore'] + (l.label ? ' · ' + l.label : '')) : (l.label || '');
      let g = linkG.get(l.id);
      if (!g) {
        g = document.createElementNS(SVGNS, 'g');
        g.dataset.id = l.id;
        g.innerHTML = '<path class="bd-l-hit"/><path class="bd-l-p" pathLength="1"/><foreignObject width="180" height="26"><div class="bd-l-label" xmlns="http://www.w3.org/1999/xhtml"><span></span></div></foreignObject>';
        lk.insertBefore(g, gunG);
        linkG.set(l.id, g);
        // новая связь прочерчивается от начала к концу — видно, что откуда идёт
        if (freshLinks.has(l.id) && !still()) { g.classList.add('is-fresh'); g.addEventListener('animationend', e => { if (e.target.classList.contains('bd-l-p')) g.classList.remove('is-fresh'); }); setTimeout(() => g.classList.remove('is-fresh'), 2000); }
      }
      if (g.getAttribute('class') !== cls) g.setAttribute('class', cls + (g.classList.contains('is-fresh') ? ' is-fresh' : ''));
      const hit = g.firstChild, path = hit.nextSibling, fo = path.nextSibling;
      if (hit.getAttribute('d') !== p.d) { hit.setAttribute('d', p.d); path.setAttribute('d', p.d); }
      if (l.k === 'scene' || l.dir === 'fwd' || l.dir === 'both') path.setAttribute('marker-end', 'url(#bd-arrow)'); else path.removeAttribute('marker-end');
      if (l.dir === 'both') path.setAttribute('marker-start', 'url(#bd-arrow)'); else path.removeAttribute('marker-start');
      fo.style.display = label ? '' : 'none';
      fo.setAttribute('x', p.mid.x - 90); fo.setAttribute('y', p.mid.y - 13);
      const sp = fo.querySelector('span'); if (sp.textContent !== label) sp.textContent = label;
    });
    linkG.forEach((g, id) => { if (!seenL.has(id)) { g.remove(); linkG.delete(id); } });
    // «усы» у выбранной связи: тянуть — менять изгиб, двойной щелчок — вернуть как было
    const sl = sel.size === 1 ? get([...sel][0]) : null;
    let wh = '';
    if (sl && sl.t === 'link') {
      const a = anchor(sl.a), b = anchor(sl.b);
      if (a && b) {
        const q = pathBetween(a, b, sl);
        [[q.p1, q.c1, 1], [q.p2, q.c2, 2]].forEach(([p0, c, k]) => {
          wh += '<line x1="' + p0.x + '" y1="' + p0.y + '" x2="' + c.x + '" y2="' + c.y + '"/><circle cx="' + c.x + '" cy="' + c.y + '" r="7" data-whisk="' + k + '" data-id="' + sl.id + '"><title>тяните, чтобы изменить изгиб; двойной щелчок — как было</title></circle>';
        });
      }
    }
    if (whiskG.innerHTML !== wh) whiskG.innerHTML = wh;
    let html = '';
    if (prefs.gunThreads) {
      all('gun').forEach(g => {
        const st = gunInfo(g).st.filter(x => x.card);
        for (let i = 1; i < st.length; i++) {
          const a = anchor(st[i - 1].plate.id), b = anchor(st[i].plate.id);
          if (!a || !b) continue;
          html += '<path class="bd-gunline" style="stroke:' + colorOf(g.id) + '" d="' + pathBetween(a, b).d + '"/>';
        }
      });
    }
    if (gunG.innerHTML !== html) gunG.innerHTML = html;
  }

  // ── Кто ещё на доске ─────────────────────────────────────
  function renderPeople() {
    const box = $('.bd-people', root);
    const ps = people.filter(p => p.on || p.ai);
    box.innerHTML = ps.map(p => '<span class="bd-av" style="--pc:' + colorOf(p.sid) + '" title="' + esc(p.name + (p.ai ? ' (нейросеть)' : '')) + '">' + esc((p.name || '?').slice(0, 1).toUpperCase()) + '</span>').join('');
    renderCursors();
  }
  function renderCursors() {
    curLayer.innerHTML = people.filter(p => p.on && isOpen()).map(p =>
      '<div class="bd-cur" style="left:' + p.x + 'px;top:' + p.y + 'px;--pc:' + colorOf(p.sid) + '"><svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true"><path d="M1 1l11 6.5-5 1.2L4.5 14z" fill="currentColor" stroke="#000" stroke-opacity=".35"/></svg><span>' + esc(p.name) + '</span></div>').join('');
    $$('.is-other', layer).forEach(n => { n.classList.remove('is-other'); n.style.removeProperty('--pc'); delete n.dataset.who; });
    // чужое выделение — с именем на уголке: видно, кто держит карточку
    people.forEach(p => { const n = p.sel && nodes.get(p.sel); if (n) { n.classList.add('is-other'); n.style.setProperty('--pc', colorOf(p.sid)); n.dataset.who = p.name || 'кто-то'; } });
  }

  // ── Статус сохранения ────────────────────────────────────
  function setStatus(t, k) {
    if (t === lastStatus) return;
    lastStatus = t;
    const s = $('.bd-status', root); s.textContent = t; s.dataset.k = k || '';
  }

  // ── Мини-карта ───────────────────────────────────────────
  let miniBox = null;
  // мини-карта: прямоугольники считаются при отрисовке доски (дорого — по разметке), а при сдвиге и
  // масштабе перерисовывается только рамка обзора поверх готового слепка
  let miniRects = null;
  function miniCollect() {
    const R = e => boxOf(e);
    miniRects = {
      frames: all('frame').map(R).filter(Boolean),
      cards: all('card').filter(c => !folded(c)).map(R).filter(Boolean),
      blocks: [...els.values()].filter(e => isBlk(e) || (e.t === 'plate' && !e.card)).map(e => Object.assign({ t: e.t }, R(e))).filter(b => b.w != null),
      pins: typeof cmRoots === 'function' ? cmRoots().filter(c => !c.done || prefs.cmDone).map(c => cmPoint(c)).filter(Boolean) : []
    };
  }
  function drawMini() {
    if (!isOpen()) return;
    if (!miniRects) miniCollect();
    const ctx = mini.getContext('2d'), W = mini.width, H = mini.height;
    ctx.clearRect(0, 0, W, H);
    const all0 = [...miniRects.frames, ...miniRects.cards.filter(c => !miniRects.frames.some(f => c.x >= f.x && c.x <= f.x + f.w && c.y >= f.y && c.y <= f.y + f.h)), ...miniRects.blocks];
    let b = null;
    if (all0.length) { const x0 = Math.min(...all0.map(r => r.x)), y0 = Math.min(...all0.map(r => r.y)); b = { x: x0, y: y0, w: Math.max(...all0.map(r => r.x + r.w)) - x0, h: Math.max(...all0.map(r => r.y + r.h)) - y0 }; }
    const r = vp.getBoundingClientRect();
    const vw = { x: -view.x / view.z, y: -view.y / view.z, w: r.width / view.z, h: r.height / view.z };
    const u = b ? { x: Math.min(b.x, vw.x), y: Math.min(b.y, vw.y), w: 0, h: 0 } : vw;
    if (b) { u.w = Math.max(b.x + b.w, vw.x + vw.w) - u.x; u.h = Math.max(b.y + b.h, vw.y + vw.h) - u.y; } else { u.w = vw.w; u.h = vw.h; }
    const s = Math.min((W - 12) / u.w, (H - 12) / u.h), ox = 6 - u.x * s + (W - 12 - u.w * s) / 2, oy = 6 - u.y * s + (H - 12 - u.h * s) / 2;
    miniBox = { s, ox, oy };
    if (!drawMini.cs) drawMini.cs = {};
    const cs = getComputedStyle(root), col = k => cs.getPropertyValue(k).trim();
    ctx.fillStyle = col('--bd-mini-frame') || 'rgba(255,255,255,.08)';
    miniRects.frames.forEach(bb => ctx.fillRect(ox + bb.x * s, oy + bb.y * s, Math.max(2, bb.w * s), Math.max(2, bb.h * s)));
    ctx.fillStyle = col('--bd-mini-card') || 'rgba(255,255,255,.4)';
    miniRects.cards.forEach(bb => ctx.fillRect(ox + bb.x * s, oy + bb.y * s, Math.max(2, bb.w * s), Math.max(1.5, bb.h * s)));
    // надписи, картинки, листы, заметки — тоном потише карточек
    ctx.globalAlpha = 0.6;
    miniRects.blocks.forEach(bb => ctx.fillRect(ox + bb.x * s, oy + bb.y * s, Math.max(2, bb.w * s), Math.max(1.5, bb.h * s)));
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#4a6cf7';
    miniRects.pins.forEach(p => { ctx.beginPath(); ctx.arc(ox + p.x * s, oy + p.y * s, 2, 0, 7); ctx.fill(); });
    ctx.strokeStyle = col('--bd-accent') || '#d4af37';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(ox + vw.x * s, oy + vw.y * s, vw.w * s, vw.h * s);
  }
  function miniGo(e) {
    if (!miniBox) return;
    const r = mini.getBoundingClientRect(), vr = vp.getBoundingClientRect();
    const wx = ((e.clientX - r.left) * (mini.width / r.width) - miniBox.ox) / miniBox.s, wy = ((e.clientY - r.top) * (mini.height / r.height) - miniBox.oy) / miniBox.s;
    view.x = vr.width / 2 - wx * view.z; view.y = vr.height / 2 - wy * view.z;
    applyView();
  }
  mini.addEventListener('pointerdown', e => { miniGo(e); mini.setPointerCapture(e.pointerId); const mv = ev => miniGo(ev); mini.addEventListener('pointermove', mv); mini.addEventListener('pointerup', () => mini.removeEventListener('pointermove', mv), { once: true }); });

  // ── Выделение и поиск ────────────────────────────────────
  const sel = new Set(), hits = new Set();
  function select(id, add) {
    if (!add) sel.clear();
    if (id) { if (add && sel.has(id)) sel.delete(id); else sel.add(id); }
    changed(true);
  }
  let hitList = [], hitI = -1;
  function search(q) {
    hits.clear(); hitList = []; hitI = -1;
    q = (q || '').trim().toLowerCase();
    if (q) {
      els.forEach(e => {
        if (e.t === 'text' || e.t === 'box' || (e.t === 'cmt' && !e.re)) { const tx = richText(e.t === 'box' ? (e.blocks || []).map(b => b.html || '').join(' ') : e.html).toLowerCase(); if (e.t !== 'cmt' && tx.includes(q)) { hits.add(e.id); hitList.push(e); } return; }
        if (e.t !== 'card' && e.t !== 'plate' && e.t !== 'frame') return;
        const txt = [e.title, e.place, e.text, e.who && e.who.join ? e.who.join(' ') : e.who, e.from, e.to, e.goal, e.conflict, e.outcome, e.label].filter(Boolean).join(' ').toLowerCase();
        if (txt.includes(q)) { hits.add(e.id); hitList.push(e); }
      });
    }
    changed(true);
    return hitList.length;
  }
  function nextHit() {
    if (!hitList.length) return;
    hitI = (hitI + 1) % hitList.length;
    const e = hitList[hitI];
    const hc = e.t === 'plate' && e.card ? get(e.card) : e;
    if (folded(hc)) { foldFrame(get(hc.frame), false); setTimeout(() => centerOn(hc, Math.max(view.z, 0.8), false), 460); return; } // после того, как рамка развернулась и соседи доехали
    centerOn(e.t === 'plate' && e.card ? get(e.card) || e : e, Math.max(view.z, 0.8), false); // с клавиатуры — сразу
  }

  // ── Создание ─────────────────────────────────────────────
  function frameAt(x, y) {
    return framesSorted().reverse().find(f => { const b = boxOf(f); return b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h; }) || null;
  }
  function newCard(x, y, extra) {
    const f = frameAt(x, y);
    return create(Object.assign({ id: uid('c'), t: 'card', x: Math.round(x), y: Math.round(y), w: CARD_W, frame: f ? f.id : '', title: '', status: 'idea', order: [] }, extra || {}));
  }
  function newPlate(card, k, extra) {
    const p = create(Object.assign({ id: uid('p'), t: 'plate', card: card ? card.id : '', k: k || 'desc', text: '' }, extra || {}));
    if (card) patch(card.id, { order: (get(card.id).order || []).filter(id => get(id)).concat(p.id) });
    return p;
  }
  function nextFrameSlot() {
    const fs = all('frame');
    if (!fs.length) return { x: 0, y: 0 };
    let y = -Infinity, x = 0;
    fs.forEach(f => { const b = boxOf(f); if (b.y + b.h > y) { y = b.y + b.h; x = b.x; } });
    return { x, y: y + 140 };
  }
  function newFrame(ep, title) {
    const s = nextFrameSlot();
    return create({ id: uid('f'), t: 'frame', x: s.x, y: s.y, w: 1480, h: 520, title: title || (ep ? epName(ep) : 'Новый эпизод'), ep: ep || '', view: 'free' });
  }
  function slotInFrame(f) {
    const cs = cardsIn(f.id);
    const x = cs.length ? Math.max(...cs.map(c => (c.x || 0) + (c.w || CARD_W))) + 44 : (f.x || 0) + 36;
    if ((f.view || 'free') === 'free' && x + CARD_W > (f.x || 0) + (f.w || 1200)) patch(f.id, { w: x + CARD_W + 36 - (f.x || 0) });
    return { x, y: (f.y || 0) + frameHead(f) + 20 };
  }
  // шаблоны: у каждого шага — вопрос, на который отвечает автор
  const TPL = {
    grid: {
      name: 'Пять шагов сцены (Story Grid)',
      intro: 'Пять шагов сцены по Шону Койну: в каждой плашке — вопрос. Ответьте коротко, своими словами.',
      beats: [
        ['Побуждающее событие', 'Что в начале сцены нарушает равновесие? Случайность или чьё-то действие.'],
        ['Нарастающее осложнение', 'Что делает положение сложнее, пока не наступает поворот, после которого по-старому нельзя?'],
        ['Кризис: выбор', 'Перед каким выбором оказывается герой? Сильнее всего — между двумя плохими или двумя хорошими вариантами.'],
        ['Кульминация: решение', 'Что герой выбирает и делает?'],
        ['Развязка', 'К чему это приводит? Что к концу сцены иначе, чем в начале?']
      ]
    },
    swain: {
      name: 'Сцена и сиквел (Суэйн)',
      intro: 'Сцена по Дуайту Суэйну: герой хочет, ему мешают, выходит хуже. Следом — сиквел: как он это переживает и что решает дальше.',
      gcd: 'Цель — чего герой хочет в этой сцене. Конфликт — что мешает. Исход — чаще всего хуже, чем он хотел.',
      beats: [
        ['Реакция', 'Как герой переживает неудачу? Эмоция, не действие.'],
        ['Дилемма', 'Какие у него теперь варианты и почему ни один не хорош?'],
        ['Решение', 'Что он решает? Это решение станет целью следующей сцены.']
      ]
    }
  };
  const SNYDER = [
    ['Открывающий образ', 1, 'Первый кадр: каким мир и герой были до истории. В конце его отражает финальный образ.'],
    ['Заявленная тема', 1, 'Кто-то вскользь говорит, о чём на самом деле эпизод. Герой пока не понимает.'],
    ['Завязка', 1, 'Герой, его быт и то, чего ему не хватает.'],
    ['Катализатор', 1, 'Событие, после которого прежняя жизнь невозможна: письмо, увольнение, встреча.'],
    ['Сомнения', 1, 'Герой колеблется, идти ли. Последний шанс отказаться.'],
    ['Переход во второй акт', 2, 'Герой сам выбирает шагнуть в новое. Не случайность — решение.'],
    ['Второстепенная линия', 2, 'Начинается линия B: новый человек или отношения, через которые раскрывается тема.'],
    ['Веселье и игры', 2, 'Обещание жанра: то, ради чего пришёл зритель. Герой осваивает новый мир.'],
    ['Середина', 2, 'Ложная победа или ложное поражение. Ставки поднимаются, время начинает поджимать.'],
    ['Плохие парни наступают', 3, 'Давление снаружи и трещины внутри. Всё идёт хуже.'],
    ['Всё потеряно', 3, 'Самая низкая точка. Часто чья-то «смерть»: человека, мечты, прежнего себя.'],
    ['Тёмная ночь души', 3, 'Герой переживает потерю и наконец понимает тему.'],
    ['Переход в третий акт', 4, 'Догадка: соединение линий A и B подсказывает выход.'],
    ['Финал', 4, 'Герой применяет понятое, побеждает старый порядок и меняется сам.'],
    ['Финальный образ', 4, 'Отражение открывающего образа: видно, что изменилось.']
  ];

  // ── Связь с текстом сценария ─────────────────────────────
  const tplEl = document.createElement('template');
  // разбор сцены дорогой (через разметку), а зовут его на каждую карточку при каждой отрисовке — помним по тексту сцены
  const infoCache = new Map();
  function sceneInfo(html) {
    const key = String(html || '');
    const hit = infoCache.get(key);
    if (hit) return Object.assign({}, hit, { who: hit.who.slice() });
    const v = sceneInfo0(key);
    if (infoCache.size > 3000) infoCache.clear();
    infoCache.set(key, v);
    return Object.assign({}, v, { who: v.who.slice() });
  }
  function sceneInfo0(html) {
    tplEl.innerHTML = html || '';
    const inner = tplEl.content.querySelector('.scene-inner') || tplEl.content;
    const t = inner.querySelector('.scene-title'), l = inner.querySelector('.scene-label');
    const who = [];
    inner.querySelectorAll('.name').forEach(n => { const s = n.textContent.replace(/\(.*?\)/g, '').trim(); if (s && !who.includes(s)) who.push(s); });
    const out = { sid: inner.getAttribute && inner.getAttribute('data-sid') || '', title: t ? t.textContent.trim() : '', label: l ? l.textContent.trim() : '', who, draft: inner.getAttribute && inner.getAttribute('data-draft') === '1' };
    tplEl.innerHTML = '';
    return out;
  }
  const sidOf = html => ((String(html || '').match(/^\s*<div class="scene-inner"[^>]*\bdata-sid="([^"]+)"/) || [])[1] || '');
  // сцены эпизода в тексте, у которых нет карточки ни в одной рамке (и от которых автор не отказался)
  function missingScenes(f) {
    if (!f || !f.ep || f.tpl || !all('card').some(c => c.frame === f.id && c.scene && c.scene.sid)) return [];
    const list = epScenes(f.ep);
    if (!list || !list.length) return [];
    const have = new Set(all('card').map(c => c.scene && c.scene.sid).filter(Boolean)), skip = new Set(f.skip || []);
    // сначала отбор по метке сцены (дёшево), разбор — только у тех, кого нет на доске
    return list.map((sc, i) => ({ i, sc, sid: sidOf(sc.html) })).filter(m => !(m.sid && (have.has(m.sid) || skip.has(m.sid))))
      .map(m => { const inf = sceneInfo(m.sc.html); return { i: m.i, sid: m.sid, title: (inf.label || inf.title || m.sc.title || 'сцена ' + (m.i + 1)).replace(/<[^>]*>/g, '') }; });
  }
  // добавить их: каждая — сразу за карточкой предыдущей сцены, соседи в ряду расступаются
  function addMissing(f, dismiss) {
    const miss = missingScenes(f);
    if (!miss.length) return;
    const sids = editScenes(f.ep, data => data.map(sc => { if (!/^\s*<div class="scene-inner"/.test(sc.html)) sc.html = '<div class="scene-inner">' + sc.html + '</div>'; const h = sidOf(sc.html) || uid('s'); sc.html = withSid(sc.html, h); return h; })) || [];
    if (dismiss) { act(() => patch(f.id, { skip: [...new Set([...(f.skip || []), ...miss.map(m => sids[m.i]).filter(Boolean)])] })); toast('Больше не предлагаю эти сцены. Вернуть: Ctrl+Z'); return; }
    const list = epScenes(f.ep) || [];
    act(() => miss.forEach(m => {
      const cardOf = sid => all('card').find(c => c.frame === f.id && c.scene && c.scene.sid === sid);
      let prev = null;
      for (let j = m.i - 1; j >= 0 && !prev; j--) prev = cardOf(sids[j]);
      const cs = cardsIn(f.id), first = cs[0];
      const anchorC = prev || first, pn = anchorC && nodes.get(anchorC.id), aw = pn ? pn.offsetWidth : CARD_W;
      const x = anchorC ? (prev ? (anchorC.x || 0) + aw + ROW_GX : (anchorC.x || 0)) : (f.x || 0) + 36;
      const y = anchorC ? (anchorC.y || 0) : (f.y || 0) + frameHead(f) + 20;
      // соседи справа в том же ряду сдвигаются на ширину новой карточки
      if (anchorC) cs.filter(c => Math.abs((c.y || 0) - y) < ROW_TOL && (c.x || 0) >= x - 1).forEach(c => patch(c.id, { x: (c.x || 0) + CARD_W + ROW_GX }));
      const info = sceneInfo((list[m.i] || {}).html || '');
      create({ id: uid('c'), t: 'card', frame: f.id, x, y, w: CARD_W, title: info.label || info.title || 'Сцена ' + (m.i + 1), place: info.label ? info.title : '', who: info.who, status: 'done', order: [], scene: { ep: +f.ep, sid: sids[m.i] } });
      const right = Math.max(...cardsIn(f.id).map(c => (c.x || 0) + CARD_W));
      if (right + 36 > (f.x || 0) + (f.w || 1200)) patch(f.id, { w: right + 36 - (f.x || 0) });
    }));
    toast('На доске ' + miss.length + ' ' + plural(miss.length, 'новая карточка', 'новые карточки', 'новых карточек') + ' — Ctrl+Z вернёт');
  }
  function epList() { return $$('#episodes-list .episode-item').map(n => ({ ep: +n.dataset.ep, name: (n.querySelector('strong') || n).textContent.trim() })); }
  const epName = ep => (epList().find(x => x.ep === +ep) || {}).name || 'Эпизод ' + ep;
  let epCache = new Map(), epCacheAt = 0;
  function epScenes(ep) {
    ep = +ep;
    if (Date.now() - epCacheAt > 2500) { epCache = new Map(); epCacheAt = Date.now(); }
    if (epCache.has(ep)) return epCache.get(ep);
    const v = epScenesRaw(ep);
    epCache.set(ep, v);
    return v;
  }
  function epScenesRaw(ep) {
    if (ep === currentEpisode && document.querySelector('#scene-container .scene-page') && !document.querySelector('#scene-container .load-fail')) {
      try { return serializeEpisode(ep).map(s => ({ title: s.title, html: s.html })); } catch (e) {}
    }
    const d = typeof readDraft === 'function' ? readDraft(ep) : null;
    if (d && d.dirty && d.scenes) return d.scenes;
    const r = store.remote && store.remote.episodes && store.remote.episodes[ep];
    if (r && r.scenes) return r.scenes;
    if (d && d.scenes) return d.scenes;
    return null;
  }
  const sidIdx = new WeakMap(); // список сцен → { sid: номер }
  function sceneBySid(ep, s) {
    const list = epScenes(ep);
    if (!list) return null;
    let m = sidIdx.get(list);
    if (!m) { m = new Map(); list.forEach((x, i) => { const k = sidOf(x.html); if (k && !m.has(k)) m.set(k, i); }); sidIdx.set(list, m); }
    const idx = m.has(s) ? m.get(s) : -1;
    return idx < 0 ? null : Object.assign({ idx }, sceneInfo(list[idx].html));
  }
  // правка сцен эпизода: открыт — через страницу, иначе — через черновик и сохранение
  function editScenes(ep, fn) {
    ep = +ep;
    epCache = new Map();
    if (ep === currentEpisode && document.querySelector('#scene-container .scene-page') && !document.querySelector('#scene-container .load-fail')) {
      const data = serializeEpisode(ep).map(s => ({ title: s.title, html: s.html }));
      const res = fn(data);
      const keep = currentScene;
      scenes.length = 0; data.forEach(s => scenes.push(s));
      episodes[ep] = scenes;
      renderScenes();
      if (typeof populateScenesList === 'function') populateScenesList();
      if (typeof rehydrateEffects === 'function') rehydrateEffects();
      if (editorMode) $$('.scene-page').forEach(p => { p.contentEditable = 'true'; p.spellcheck = false; });
      store.allowEmpty = false;
      writeDraft(ep, data, true);
      scheduleSave();
      if (keep > 0 && keep < scenes.length) showScene(keep, 'next');
      epCache = new Map();
      return res;
    }
    const base = epScenes(ep);
    if (!base) return null;
    const data = clone(base);
    const res = fn(data);
    epCache = new Map();
    writeDraft(ep, data, true);
    scheduleSave();
    if (store.remote && store.remote.episodes && store.remote.episodes[ep]) store.remote.episodes[ep].scenes = data;
    return res;
  }
  // ── карточка ↔ сцена текста: название = подпись сцены, «где» = заголовок «ИНТ. …», «кто» — по репликам ──
  // Из текста на доску — при открытии доски и раз в несколько секунд (без записи в отмену: это не правка автора).
  // С доски в текст — когда правку названия или «где» закончили (ушли из поля).
  function syncFromText() {
    let n = 0;
    all('card').forEach(c => {
      if (!c.scene || !c.scene.sid) return;
      const info = sceneBySid(c.scene.ep, c.scene.sid);
      if (!info) return;
      const cn = nodes.get(c.id), editing = cn && cn.contains(document.activeElement);
      const p = {}, ts = c.tsync || {};
      // tsync — каким текст был при последнем согласии с карточкой. Текст с тех пор менялся — он и прав;
      // не менялся, а карточка другая — значит, её правят на доске (и правку отнесут в текст, когда закончат)
      if (!c.tsync) p.tsync = { title: info.label, place: info.title, who: [] };
      else {
        if (!editing && info.label && info.label !== ts.title) { if (info.label !== (c.title || '')) p.title = info.label; p.tsync = Object.assign({}, ts, p.tsync, { title: info.label }); }
        if (!editing && info.title && info.title !== ts.place) { if (info.title !== (c.place || '')) p.place = info.title; p.tsync = Object.assign({}, ts, p.tsync, { place: info.title }); }
      }
      // «кто»: добавляем тех, кто заговорил в тексте с прошлой сверки; убранного с карточки руками не возвращаем
      const who = (c.who || []).slice(), low = who.map(w => w.toLowerCase()), seen = new Set((ts.who || []).map(w => w.toLowerCase()));
      info.who.forEach(w => { if (!low.includes(w.toLowerCase()) && !seen.has(w.toLowerCase())) { who.push(w); low.push(w.toLowerCase()); } });
      if (who.length !== (c.who || []).length) p.who = who;
      if (info.who.join('\n') !== (ts.who || []).join('\n')) p.tsync = Object.assign({}, ts, p.tsync || {}, { who: info.who });
      if (Object.keys(p).length) { put(Object.assign({}, c, p)); n++; }
    });
    return n;
  }
  function setSceneField(html, f, v) {
    tplEl.innerHTML = html;
    const inner = tplEl.content.querySelector('.scene-inner');
    if (!inner) { tplEl.innerHTML = ''; return html; }
    const cls = f === 'title' ? 'scene-label' : 'scene-title';
    let el = inner.querySelector('.' + cls);
    if (!el && v) {
      el = document.createElement(f === 'title' ? 'p' : 'h2'); el.className = cls;
      const t = inner.querySelector('.scene-title');
      if (f === 'title' && t) t.after(el); else inner.prepend(el);
    }
    if (el) { if (v) el.textContent = v; else el.remove(); }
    const out = tplEl.innerHTML; tplEl.innerHTML = '';
    return out;
  }
  function pushToText(c, f) {
    if (!c || !c.scene || !c.scene.sid || (f !== 'title' && f !== 'place')) return;
    const info = sceneBySid(c.scene.ep, c.scene.sid);
    if (!info) return;
    const v = String(c[f] || '').trim(), cur = f === 'title' ? info.label : info.title;
    if (v === cur || (f === 'place' && !v)) return; // заголовок сцены пустым не делаем
    editScenes(c.scene.ep, data => { const sc = data.find(x => sidOf(x.html) === c.scene.sid); if (sc) sc.html = setSceneField(sc.html, f, v); });
    const cc = get(c.id); if (cc) put(Object.assign({}, cc, { tsync: Object.assign({}, cc.tsync || {}, { [f]: v }) }));
  }
  layer.addEventListener('focusout', e => {
    const f = e.target.closest && e.target.closest('.bd-card [data-f=title], .bd-card [data-f=place]');
    if (!f) return;
    const c = get(f.closest('.bd-card').dataset.id);
    if (c) setTimeout(() => pushToText(get(c.id), f.dataset.f), 0);
  });
  const withSid = (html, s) => sidOf(html) ? html : String(html).replace(/^\s*<div class="scene-inner"/, '<div class="scene-inner" data-sid="' + s + '"');
  function ensureSid(ep, idx) {
    const list = epScenes(ep);
    if (!list || !list[idx]) return '';
    const had = sidOf(list[idx].html);
    if (had) return had;
    const s = uid('s');
    editScenes(ep, data => { if (data[idx]) { if (!/^\s*<div class="scene-inner"/.test(data[idx].html)) data[idx].html = '<div class="scene-inner">' + data[idx].html + '</div>'; data[idx].html = withSid(data[idx].html, s); } });
    return s;
  }
  function cardFromScene(c, info) {
    const p = {};
    if (!c.title) p.title = info.label || info.title || 'Сцена';
    if (!c.place && info.title && info.label) p.place = info.title;
    if (!(c.who && c.who.length) && info.who.length) p.who = info.who;
    return p;
  }
  function ensureFrame(ep) {
    return all('frame').find(f => +f.ep === +ep) || newFrame(ep);
  }
  function cardForScene(ep, idx, open) {
    const s = ensureSid(ep, idx);
    if (!s) return null;
    let c = all('card').find(x => x.scene && x.scene.sid === s);
    if (c) return c;
    const info = sceneInfo((epScenes(ep) || [])[idx].html);
    return act(() => {
      const f = ensureFrame(ep), pos = slotInFrame(f);
      return newCard(pos.x, pos.y, Object.assign({ frame: f.id, scene: { ep: +ep, sid: s }, status: 'writing' }, cardFromScene({}, info)));
    });
  }
  // карточка → новая скрытая сцена (с черновым текстом из плашек)
  function plateToHtml(p) {
    const lines = s => String(s || '').split(/\n+/).map(x => x.trim()).filter(Boolean);
    if (p.k === 'line') return '<div class="block"><div class="name">' + esc((p.who || '').toUpperCase() || 'ИМЯ') + '</div>' + (lines(p.text).map(t => '<div class="action-line">' + esc(t) + '</div>').join('') || '<div class="action-line"><br></div>') + '</div>';
    if (p.k === 'gcd') return '<div class="block">' + [p.goal && 'Цель: ' + p.goal, p.conflict && 'Конфликт: ' + p.conflict, p.outcome && 'Исход: ' + p.outcome].filter(Boolean).map(t => '<div class="action-line">' + esc(t) + '</div>').join('') + '</div>';
    const t = lines((p.label ? p.label + ': ' : '') + (p.text || ''));
    return t.length ? '<div class="block">' + t.map(x => '<div class="action-line">' + esc(x) + '</div>').join('') + '</div>' : '';
  }
  async function makeScene(c) {
    const f = get(c.frame);
    let ep = f && f.ep ? +f.ep : 0;
    if (!ep) { toast('Сначала свяжите рамку с эпизодом: меню рамки → «эпизод»'); return; }
    const s = uid('s');
    const title = c.place || c.title || 'НОВАЯ СЦЕНА';
    // сцена начинается пустой: набросок — пунктами на полях, текст пишется рядом с ним
    const body = '<div class="block"><div class="action-line"><br></div></div>';
    const html = '<div class="scene-inner" data-sid="' + s + '" data-draft="1">' + (c.place && c.title ? '<div class="scene-label">' + esc(c.title) + '</div>' : '') + '<h2 class="scene-title">' + esc(title) + '</h2>' + body + '</div>';
    // место: после сцены карточки левее, иначе перед сценой карточки правее, иначе в конец
    const list = epScenes(ep) || [];
    const row = cardsIn(c.frame), i = row.indexOf(c);
    let at = list.length;
    for (let k = i - 1; k >= 0; k--) { const o = row[k].scene && sceneBySid(ep, row[k].scene.sid); if (o) { at = o.idx + 1; break; } }
    if (at === list.length) for (let k = i + 1; k < row.length; k++) { const o = row[k].scene && sceneBySid(ep, row[k].scene.sid); if (o) { at = o.idx; break; } }
    const ok = editScenes(ep, data => { data.splice(at, 0, { title, html }); return true; });
    if (!ok) { toast('Текст этого эпизода ещё не загружен — откройте эпизод и повторите'); return; }
    act(() => patch(c.id, { scene: { ep, sid: s }, status: c.status === 'idea' ? 'writing' : c.status }));
    toast('Сцена создана в тексте — скрыта от читателей. Набросок с доски — на полях слева', () => goText(get(c.id)), 'Писать текст');
  }
  function goText(c) {
    if (!c || !c.scene) return;
    const info = sceneBySid(c.scene.ep, c.scene.sid);
    if (!info) { toast('Сцена в тексте не найдена: её удалили или перенесли в другой эпизод'); return; }
    close();
    const ep = +c.scene.ep;
    const go = () => setTimeout(() => { showScene(info.idx, 'next'); setTimeout(() => { markText(); setTimeout(() => omFocusNext(c.id), 120); }, 450); }, 60);
    if (ep !== currentEpisode) {
      $$('.episode-item').forEach(i => i.classList.toggle('active', +i.dataset.ep === ep));
      loadEpisode(ep).then(go);
    } else go();
  }
  function plateToText(p) {
    const c = cardOfPlate(p);
    if (!c || !c.scene || !sceneBySid(c.scene.ep, c.scene.sid)) { toast('Плашка в карточке, не связанной со сценой. Сначала «сделать сценой».'); return; }
    const frag = plateToHtml(p);
    if (!frag) return;
    const info = sceneBySid(c.scene.ep, c.scene.sid), sid = c.scene.sid, ep = c.scene.ep;
    let before = null;
    editScenes(ep, data => { const h = data[info.idx].html; before = h; data[info.idx].html = /<\/div>\s*$/.test(h) ? h.replace(/<\/div>\s*$/, frag + '</div>') : h + frag; });
    // отмена возвращает сцену ровно такой, какой она была до дописывания
    toast('Дописано в конец сцены «' + (info.label || info.title) + '». Остальной текст не тронут', () => {
      if (before == null) return;
      editScenes(ep, data => { const i = data.findIndex(x => String(x.html).includes('data-sid="' + sid + '"')); if (i >= 0) data[i].html = before; });
      toast('Сцена возвращена как была');
    }, 'Отменить');
  }
  function linkScenePicker(c, anchorEl) {
    const f = get(c.frame), ep = f && +f.ep;
    if (!ep) { toast('Рамка не связана с эпизодом: меню рамки → «эпизод»'); return; }
    const list = epScenes(ep) || [];
    const taken = new Set(all('card').filter(x => x.scene && x.id !== c.id).map(x => x.scene.sid));
    pop(anchorEl, '<p class="bd-pop-h">Сцены эпизода ' + ep + '</p><div class="bd-pop-list">' +
      (list.map((s, i) => { const inf = sceneInfo(s.html); const busy = inf.sid && taken.has(inf.sid); return '<button type="button" data-i="' + i + '"' + (busy ? ' disabled title="уже на другой карточке"' : '') + '>' + (i + 1) + '. ' + esc(inf.label || inf.title || 'без заголовка') + (inf.draft ? ' <i>скрыта</i>' : '') + '</button>'; }).join('') || '<p class="bd-pop-note">в эпизоде пока нет сцен</p>') + '</div>',
      b => {
        const i = +b.dataset.i;
        const s = ensureSid(ep, i);
        const info = sceneInfo((epScenes(ep) || [])[i].html);
        act(() => patch(c.id, Object.assign({ scene: { ep, sid: s } }, cardFromScene(get(c.id), info))));
        hidePop();
      });
  }
  // разложить весь текст на доску: рамка на эпизод, карточка на сцену
  // показать эпизод: целиком, если при этом карточки читаются полностью (не дальше 60 %), иначе — с начала
  // в этом масштабе; обзор всей доски — клавиша 0
  function showFrame(f, anim) {
    const b = boxOf(f);
    if (!b) return;
    const r = vp.getBoundingClientRect(), z = Math.min(1, (r.width - 120) / b.w, (r.height - 120) / b.h);
    if (z >= 0.6) { fitTo(b, 1, anim); return; }
    const zz = r.width < 600 ? 0.62 : 0.6;
    moveView({ z: zz, x: Math.max(16, (r.width - b.w * zz) / 2) - b.x * zz, y: 24 - b.y * zz }, anim);
  }
  async function importAll() {
    // текст сценария мог ещё не прийти с сервера (доску открыли сразу по адресу)
    if (!store.remote && typeof remoteReady !== 'undefined') {
      setStatus('жду текст сценария…', 'wait');
      if (typeof startRemote === 'function') startRemote();
      await Promise.race([remoteReady, new Promise(r => setTimeout(r, 12000))]);
    }
    const eps = epList();
    let made = 0, importedFirst = '';
    const imported = [];
    motion.quiet = true; setTimeout(() => { motion.quiet = false; }, 600);
    act(() => {
      eps.forEach(e => {
        const list = epScenes(e.ep);
        if (!list || !list.length) return;
        if (all('frame').some(f => +f.ep === e.ep)) return;
        const f = newFrame(e.ep, e.name);
        // идентификаторы сценам эпизода — одной правкой
        const sids = editScenes(e.ep, data => data.map(s => { if (!/^\s*<div class="scene-inner"/.test(s.html)) s.html = '<div class="scene-inner">' + s.html + '</div>'; const h = sidOf(s.html) || uid('s'); s.html = withSid(s.html, h); return h; })) || [];
        const fresh = epScenes(e.ep) || list;
        let x = (f.x || 0) + 36;
        fresh.forEach((s, i) => {
          const info = sceneInfo(s.html);
          create({ id: uid('c'), t: 'card', frame: f.id, x, y: (f.y || 0) + FRAME_HEAD + 20, w: CARD_W, title: info.label || info.title || 'Сцена ' + (i + 1), place: info.label ? info.title : '', who: info.who, status: 'done', order: [], scene: { ep: e.ep, sid: sids[i] || info.sid } });
          x += CARD_W + 44; made++;
        });
        patch(f.id, { w: Math.max(1200, x - (f.x || 0)) });
        imported.push(f);
      });
      // высоты карточек известны только после отрисовки — рисуем сразу и раскладываем рядами
      if (imported.length) { render(); imported.forEach(rowLayout); importedFirst = imported[0].id; }
    });
    toast(made ? 'На доске ' + made + ' ' + plural(made, 'карточка', 'карточки', 'карточек') + ' — по одной на сцену' : 'В тексте пока нет сцен');
    // после раскладки виден первый эпизод целиком, с читаемыми названиями
    // после раскладки — первый эпизод: целиком, если при этом карточки читаются полностью (не дальше 60 %),
    // иначе — с начала в этом масштабе; обзор всей доски — клавиша 0
    setTimeout(() => { const f0 = get(importedFirst); if (f0) showFrame(f0); else startView(); }, 120);
  }
  const plural = (n, a, b, c) => { const m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c; };

  // ── Всплывающие меню ─────────────────────────────────────
  let popHandler = null, popAnchor = null;
  function pop(anchorEl, html, onPick, opts) {
    // меню не из панели карточки — панель на это время прячется, чтобы не торчать из-под меню
    root.classList.toggle('pop-open', !(anchorEl && anchorEl.closest && anchorEl.closest('.bd-ctb, .bd-fbar')));
    if (root.classList.contains('pop-open')) ctb.style.visibility = 'hidden';
    popEl.innerHTML = html;
    popEl.hidden = false;
    popHandler = onPick;
    popAnchor = anchorEl;
    const r = (anchorEl && anchorEl.getBoundingClientRect ? anchorEl.getBoundingClientRect() : anchorEl) || { left: innerWidth / 2, bottom: innerHeight / 2, top: innerHeight / 2 };
    const pr = root.getBoundingClientRect();
    popEl.style.left = '0px'; popEl.style.top = '0px';
    const w = popEl.offsetWidth, h = popEl.offsetHeight;
    let x = Math.min(pr.width - w - 10, Math.max(10, r.left - pr.left));
    let y = r.bottom - pr.top + 6;
    if (y + h > pr.height - 10) y = Math.max(10, r.top - pr.top - h - 6);
    popEl.style.left = x + 'px'; popEl.style.top = y + 'px';
    popEl.style.transformOrigin = (y < r.top - pr.top ? 'bottom' : 'top') + ' left';
    popEl.classList.remove('is-in'); void popEl.offsetWidth; popEl.classList.add('is-in');
    const first = popEl.querySelector('input, button:not([disabled])');
    if (first && !(opts && opts.noFocus)) setTimeout(() => first.focus(), 0);
  }
  function hidePop() { if (popAnchor && popAnchor.removeAttribute) popAnchor.removeAttribute('aria-expanded'); popEl.hidden = true; popHandler = null; popAnchor = null; if (root.classList.contains('pop-open')) { root.classList.remove('pop-open'); const c = !ctb.hidden && ctbCard(); if (c) placeCtb(c, true); } }
  popEl.addEventListener('click', e => { const b = e.target.closest('button'); if (b && popHandler && !b.disabled) popHandler(b, e); });
  popEl.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.matches('input[type=text]')) { const b = popEl.querySelector('[data-enter]'); if (b && popHandler) popHandler(b, e); }
  });
  // пункт меню может нести пояснение серым — для того, кто видит схему впервые
  const menu = items => '<div class="bd-menu-list" role="menu">' + items.map(it => it === '-' ? '<span class="bd-msep" role="separator"></span>' : it.h ? '<p class="bd-pop-h">' + esc(it.h) + '</p>' :
    '<button type="button" role="menuitem" data-m="' + it.m + '"' + (it.tip ? ' title="' + esc(it.tip) + '"' : '') + (it.on ? ' aria-checked="true"' : '') + ' class="' + (it.on ? 'is-on ' : '') + (it.danger ? 'bd-danger ' : '') + (it.d ? 'has-d' : '') + '">' + (it.d ? '<span class="bd-mi"><span>' + esc(it.t) + '</span><small>' + esc(it.d) + '</small></span>' : esc(it.t)) + (it.k ? '<kbd class="bd-mk" aria-hidden="true">' + it.k + '</kbd>' : '') + '</button>').join('') + '</div>';

  function cardMenu(c, el, ren) {
    const items = [...(ren ? [{ m: 'rename', t: 'переименовать' }, '-'] : []), { h: 'статус' }, ...Object.keys(STATUS).map(k => ({ m: 'st:' + k, t: STATUS[k], on: (c.status || 'idea') === k })), '-',
      { h: 'линия' }, ...LINES.map(k => ({ m: 'ln:' + k, t: k ? 'линия ' + k : 'вне линий', d: LINE_SHORT[k], tip: LINE_HINT[k], on: (c.line || '') === k })), '-',
      { h: 'акт' }, ...actsOf(get(c.frame)).map((a, i, A) => ({ m: 'act:' + (i + 1), t: a.t, d: a.s, tip: a.h, on: actNo(c, A.length) === i + 1 })), '-',
      { h: 'добавить шаги с подсказками' },
      { m: 'tpl:grid', t: TPL.grid.name, d: 'Пять плашек-вопросов: что запускает сцену, что её усложняет, какой выбор, какое решение, что изменилось.' },
      { m: 'tpl:swain', t: TPL.swain.name, d: 'Цель, конфликт, исход — и как герой переживает неудачу и что решает дальше.' }, '-',
      { h: 'помощник' }, { m: 'costuck', t: 'застрял с этой сценой…', d: 'Выберите, что не так, — получите способы решения.' }, { m: 'cocheck', t: 'проверить сцену' }, '-'];
    if (c.scene && c.scene.sid) items.push({ m: 'go', t: 'открыть сцену в тексте' }, { m: 'unlink', t: 'отвязать от текста', d: 'Карточка останется на доске, сцена — в тексте.' });
    else items.push({ m: 'make', t: 'сделать сценой', d: MAKE_D }, { m: 'link', t: 'связать с готовой сценой…', d: 'Карточка будет вести к сцене; текст не меняется.' });
    items.push('-', { m: 'del', t: 'удалить карточку', d: c.scene && c.scene.sid ? 'Сцена в тексте останется. Ctrl+Z вернёт карточку.' : 'Ctrl+Z вернёт.', danger: true });
    pop(el, menu(items), b => {
      const m = b.dataset.m, [k, v] = m.split(':');
      hidePop();
      if (k === 'st') act(() => patch(c.id, { status: v }));
      if (k === 'ln') act(() => patch(c.id, { line: v }));
      if (k === 'act') act(() => patch(c.id, { act: +v }));
      if (k === 'tpl') applyTpl(c, v);
      if (m === 'costuck') openCoach('stuck', c.id);
      if (m === 'cocheck') openCoach('check', c.id);
      if (m === 'go') goText(c);
      if (m === 'rename') { const t = nodes.get(c.id) && $('.bd-title', nodes.get(c.id)); if (t) setTimeout(() => editTitle(t), 0); }
      if (m === 'unlink') act(() => patch(c.id, { scene: null }));
      if (m === 'make') makeScene(c);
      if (m === 'link') linkScenePicker(c, el);
      if (m === 'del') deleteIds([c.id]);
    });
  }
  function plateMenu(p, el) {
    const pc = p.card ? get(p.card) : null, linkedInfo = pc && pc.scene && sceneBySid(pc.scene.ep, pc.scene.sid);
    const items = [{ h: 'вид — написанное не пропадёт' }, ...Object.keys(KIND).map(k => ({ m: 'k:' + k, t: KIND[k], on: (p.k || 'desc') === k })), '-',
      ...Object.keys(TR).map(k => ({ m: 'tr:' + k, t: TR[k].menu, d: TR[k].d })),
      linkedInfo ? { m: 'text', t: 'дописать в конец сцены в тексте', d: 'Сцена «' + (linkedInfo.label || linkedInfo.title || '…') + '»: написанное в ней не меняется, отменить можно сразу' }
        : { m: 'text', t: 'дописать в сцену в тексте', d: 'сначала сделайте карточку сценой — иконка «текст» над карточкой' },
      p.card ? { m: 'out', t: 'вынести на поле', d: 'станет заметкой рядом; вернуть — перетащить в карточку' } : null, '-', { m: 'del', t: 'удалить плашку', d: 'Ctrl+Z вернёт', danger: true }].filter(Boolean);
    pop(el, menu(items), b => {
      const m = b.dataset.m, [k, v] = m.split(':');
      if (k === 'tr') { gunPicker(p, el, v); return; }
      hidePop();
      if (k === 'k') act(() => patch(p.id, { k: v }));
      if (m === 'text') plateToText(p);
      if (m === 'out') act(() => { const b0 = boxOf(p) || { x: 0, y: 0 }; const c = get(p.card); if (c) patch(c.id, { order: (c.order || []).filter(x => x !== p.id) }); patch(p.id, { card: '', x: Math.round(b0.x + 30), y: Math.round(b0.y + 10) }); });
      if (m === 'del') deleteIds([p.id]);
    });
  }
  function gunPicker(p, el, kind) {
    kind = TR[kind] ? kind : 'gun';
    const T = TR[kind], guns = all('gun').filter(g => kindOf(g) === kind).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ru'));
    pop(el, '<p class="bd-pop-h">' + esc(T.one[0].toUpperCase() + T.one.slice(1)) + ' в этой плашке</p>' +
      '<div class="bd-seg bd-stage" role="radiogroup" aria-label="что здесь происходит">' + T.stages.map((k, i) => '<button type="button" role="radio" data-stage="' + k + '" aria-checked="' + (i === 0) + '">' + SI(k) + STAGE[k] + '</button>').join('') + '</div>' +
      '<div class="bd-pop-list">' + guns.map(g => '<button type="button" data-g="' + g.id + '" style="--gc:' + colorOf(g.id) + '"><span class="bd-gdot"></span>' + esc(g.name || 'без названия') + '</button>').join('') + '</div>' +
      '<div class="bd-pop-new"><input type="text" placeholder="' + esc(T.ph) + '" maxlength="80" aria-label="название"><button type="button" data-new data-enter>добавить</button></div>',
      (b) => {
        if (b.dataset.stage) { $$('[data-stage]', popEl).forEach(x => x.setAttribute('aria-checked', String(x === b))); return; }
        const stage = ($('[data-stage][aria-checked=true]', popEl) || {}).dataset.stage || T.stages[0];
        let gid = b.dataset.g;
        act(() => {
          if (b.dataset.new !== undefined) {
            const name = $('.bd-pop-new input', popEl).value.trim();
            if (!name) return;
            gid = create(kind === 'gun' ? { id: uid('g'), t: 'gun', name } : { id: uid('g'), t: 'gun', kind, name }).id;
          }
          if (!gid) return;
          trKind = kind; // панель нитей откроется на этом виде
          const cur = get(p.id);
          patch(p.id, { marks: (cur.marks || []).filter(m => m.g !== gid).concat({ g: gid, s: stage }) });
        });
        if (gid) hidePop();
      });
  }
  function markMenu(p, i, el) {
    const m = (p.marks || [])[i], g = m && get(m.g);
    if (!g) return;
    const info = gunInfo(g);
    const T = TR[kindOf(g)];
    pop(el, '<p class="bd-pop-h" style="--gc:' + colorOf(g.id) + '"><span class="bd-gdot"></span>' + T.one + ' «' + esc(g.name) + '»</p>' +
      (info.warn.length ? '<p class="bd-pop-warn">' + esc(info.warn.join(' · ')) + '</p>' : '') +
      menu([...T.stages.map(k => ({ m: 's:' + k, t: STAGE[k] + ' здесь', on: m.s === k })), '-', { m: 'panel', t: 'все места: ' + T.one }, { m: 'rm', t: 'убрать из плашки', danger: true }]),
      b => {
        const [k, v] = b.dataset.m.split(':');
        hidePop();
        if (k === 's') act(() => patch(p.id, { marks: p.marks.map((x, j) => j === i ? { g: x.g, s: v } : x) }));
        if (k === 'rm') act(() => patch(p.id, { marks: p.marks.filter((x, j) => j !== i) }));
        if (k === 'panel') openSide('guns', g.id);
      });
  }
  // редактор рядов «акты»: название и пояснение каждого, добавить, убрать, переставить
  function actsEditor(f, el, fi) {
    let list = actsOf(f).map(a => ({ t: a.t, h: a.h }));
    const draw = () => pop(el, '<p class="bd-pop-h">Ряды актов — «' + esc(f.title || 'эпизод') + '»</p>' +
      '<p class="bd-pop-d">Сцена попадает в ряд по номеру. Убрали ряд — его сцены перейдут в последний.</p>' +
      '<ol class="bd-acts-ed">' + list.map((a, i) => '<li data-i="' + i + '"><span class="bd-acts-n">' + (i + 1) + '</span><span class="bd-acts-f"><input type="text" data-k="t" value="' + esc(a.t) + '" maxlength="60" aria-label="название ряда ' + (i + 1) + '"><input type="text" data-k="h" value="' + esc(a.h) + '" maxlength="200" placeholder="что в нём происходит" aria-label="пояснение ряда ' + (i + 1) + '"></span>' +
        '<span class="bd-acts-b"><button type="button" class="bd-ico" data-x="up" aria-label="выше"' + (i ? '' : ' disabled') + '>↑</button><button type="button" class="bd-ico" data-x="rm" aria-label="убрать ряд"' + (list.length > 1 ? '' : ' disabled') + '>×</button></span></li>').join('') + '</ol>' +
      '<div class="bd-acts-a"><button type="button" class="bd-btn" data-x="add">+ ряд</button><button type="button" class="bd-btn" data-x="reset">как было</button><button type="button" class="bd-pri" data-x="ok" data-enter>готово</button></div>', handle, { noFocus: true });
    const read = () => { $$('.bd-acts-ed li', popEl).forEach(li => { const i = +li.dataset.i; list[i] = { t: $('[data-k=t]', li).value, h: $('[data-k=h]', li).value }; }); };
    function handle(b) {
      if (!b.dataset.x) return;
      read();
      const li = b.closest('li'), x = b.dataset.x, i = li ? +li.dataset.i : -1;
      if (x === 'add') list.push({ t: 'Часть ' + (list.length + 1), h: '' });
      if (x === 'up' && i > 0) list.splice(i - 1, 0, list.splice(i, 1)[0]);
      if (x === 'rm') list.splice(i, 1);
      if (x === 'reset') list = ACTS.map((t, j) => ({ t, h: ACT_HINT[j] }));
      if (x === 'ok') {
        const clean = list.filter(a => a.t.trim()).map(a => ({ t: a.t.trim().slice(0, 60), h: a.h.trim().slice(0, 200) }));
        const isDef = clean.length === ACTS.length && clean.every((a, j) => a.t === ACTS[j] && a.h === ACT_HINT[j]);
        act(() => patch(f.id, { acts: isDef || !clean.length ? null : clean }));
        hidePop(); return;
      }
      draw();
    }
    draw();
    if (fi != null) { const inp = popEl.querySelectorAll('.bd-acts-ed [data-k=t]')[fi]; if (inp) { inp.focus(); inp.select(); } }
  }
  function frameMenu(f, el) {
    const eps = epList();
    const items = [{ h: 'к какому эпизоду текста относится рамка' }, ...eps.map(e => ({ m: 'ep:' + e.ep, t: e.name, on: +f.ep === e.ep })), { m: 'newep', t: '+ новый эпизод', d: 'Появится в тексте пустым и скрытым от читателей' }, '-',
      { h: 'каркас истории' }, { m: 'copath', t: 'пошаговый путь с нуля…', d: 'Выбрать каркас: 8 фраз, круг Хармона или 15 опорных точек Снайдера — и пройти по шагам.' },
      { m: 'snyder', t: '15 опорных точек Снайдера', d: 'Отдельная рамка под этой: пятнадцать опорных точек по актам, у каждой — что она значит.' }, '-',
      { m: 'cocheck', t: 'проверить эпизод' }, { m: 'costuck', t: 'застрял с эпизодом…' }, '-'];
    if (f.ep) items.push({ m: 'go', t: 'открыть эпизод в тексте' });
    if ((f.view || 'free') === 'free') items.push({ m: 'rows', t: 'разложить рядами', d: 'Сцены по порядку: по актам, если они размечены, длинный ряд переносится, чтобы эпизод был виден целиком.' });
    if ((f.view || 'free') === 'free') items.push({ m: 'align', t: 'выровнять отступы между карточками', d: 'В каждом ряду — одинаковое расстояние, чтобы были видны подписи связей.' });
    items.push({ m: 'acts', t: 'ряды актов…', d: 'Свои части эпизода для вида «акты»: главы, рекламные паузы, акты — сколько нужно.' });
    items.push({ m: 'fit', t: 'показать рамку целиком' }, { m: 'del', t: 'удалить рамку (карточки останутся)', danger: true });
    pop(el, menu(items), b => {
      const m = b.dataset.m, [k, v] = m.split(':');
      hidePop();
      if (m === 'acts') { actsEditor(f, el); return; }
      if (k === 'ep') act(() => patch(f.id, { ep: +v, title: f.title && !/^Новый эпизод$/.test(f.title) ? f.title : epName(v) }));
      if (m === 'newep') {
        const btn = document.getElementById('add-episode');
        const before = new Set(epList().map(x => x.ep));
        if (btn) btn.click();
        const n = epList().find(x => !before.has(x.ep));
        if (n) act(() => patch(f.id, { ep: n.ep, title: f.title || n.name }));
      }
      if (m === 'snyder') { const b = boxOf(f); buildFramework('snyder', null, { x: b ? b.x : 0, y: (b ? b.y + b.h : 0) + 120 }); }
      if (m === 'copath') openCoach('path', f.id);
      if (m === 'cocheck') openCoach('check', f.id);
      if (m === 'costuck') openCoach('stuck', f.id);
      if (m === 'go') { close(); const ep = +f.ep; $$('.episode-item').forEach(i => i.classList.toggle('active', +i.dataset.ep === ep)); loadEpisode(ep); }
      if (m === 'fit') fitTo(boxOf(f), 1.2, true);
      if (m === 'align') alignRows(cardsIn(f.id).map(c => c.id));
      if (m === 'rows') { const mv = act(() => rowLayout(f)); toast(mv ? 'Разложено рядами, по порядку сцен' : 'Уже разложено'); setTimeout(() => fitTo(boxOf(f), 1, true), 60); }
      if (m === 'del') act(() => { cardsIn(f.id).forEach(c => patch(c.id, { frame: '' })); remove(f.id); });
    });
  }
  function linkMenu(l, at) {
    const items = l.k === 'scene'
      ? [{ h: 'смысл перехода' }, ...Object.keys(SENSE).map(k => ({ m: 'sense:' + k, t: SENSE[k], on: (l.sense || 'therefore') === k }))]
      : [{ h: 'вид нити' }, ...Object.keys(TYPE).map(k => ({ m: 'type:' + k, t: TYPE[k], on: (l.type || 'other') === k })), '-',
        { h: 'стрелка' }, { m: 'dir:fwd', t: 'от начала к концу →', on: (l.dir || '') === 'fwd' }, { m: 'dir:both', t: 'в обе стороны ↔', on: l.dir === 'both' }, { m: 'dir:', t: 'без стрелки', on: !l.dir }, { m: 'flip', t: 'развернуть направление' }];
    pop(at, menu(items) + '<div class="bd-pop-new"><input type="text" placeholder="подпись" maxlength="80" value="' + esc(l.label || '') + '" aria-label="подпись связи"><button type="button" data-m="label" data-enter>ок</button></div>' +
      menu(['-', { h: 'изгиб — тяните за кружки на концах «усов»' }, l.c1 || l.c2 ? { m: 'bend', t: 'вернуть изгиб как было' } : null, { m: 'del', t: 'удалить связь', danger: true }].filter(Boolean)),
      b => {
        const [k, v] = (b.dataset.m || '').split(':');
        if (k === 'sense') act(() => patch(l.id, { sense: v }));
        if (k === 'type') act(() => patch(l.id, { type: v }));
        if (k === 'dir') act(() => patch(l.id, { dir: v || '' }));
        if (k === 'flip') act(() => patch(l.id, { a: l.b, b: l.a, c1: l.c2 || null, c2: l.c1 || null }));
        if (k === 'label') act(() => patch(l.id, { label: $('.bd-pop-new input', popEl).value.trim() }));
        if (k === 'del') act(() => remove(l.id));
        if (k === 'bend') act(() => patch(l.id, { c1: null, c2: null }));
        hidePop();
      }, { noFocus: true });
  }
  const KIND_D = {
    desc: 'что видно и слышно в кадре — пойдёт в текст сцены',
    line: 'кто что говорит — пойдёт в текст сцены',
    beat: 'момент, где в сцене что-то меняется: тактика, расклад сил, новые сведения. Сцена — цепочка таких шагов. Для плана, в текст не идёт',
    gcd: 'чего хочет герой, что мешает, чем кончится — для плана',
    q: 'вопрос к себе с полем для ответа — для плана'
  };
  function addPlateMenu(c, el) {
    pop(el, menu([{ h: 'какую плашку добавить' }, ...Object.keys(KIND).map(k => ({ m: k, t: KIND[k], d: KIND_D[k] })), { h: 'вид потом можно сменить в меню плашки — написанное сохранится' }]), b => {
      hidePop();
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); // набор не должен уйти в прежнее поле
      const p = act(() => newPlate(get(c.id), b.dataset.m));
      requestAnimationFrame(() => requestAnimationFrame(() => { const n = nodes.get(p.id); const f = n && n.querySelector('[data-f=text], [data-f=label], [data-f=goal], [data-f=who]'); if (f) f.focus(); }));
    });
  }
  function deleteIds(ids) {
    const hadScene = ids.some(id => { const e = get(id); return e && e.scene && e.scene.sid; });
    act(() => ids.forEach(id => {
      const e = get(id);
      if (!e) return;
      if (e.t === 'card') platesOf(e).forEach(p => remove(p.id));
      // карточку сцены убрали с доски нарочно — эту сцену больше не предлагать как «новую из текста»
      if (e.t === 'card' && e.scene && e.scene.sid && get(e.frame)) { const f = get(e.frame); patch(f.id, { skip: [...new Set([...(f.skip || []), e.scene.sid])] }); }
      if (e.t === 'plate' && e.card) { const c = get(e.card); if (c) patch(c.id, { order: (c.order || []).filter(x => x !== id) }); }
      if (e.t === 'frame') cardsIn(id).forEach(c => patch(c.id, { frame: '' }));
      if (e.t === 'gun') all('plate').forEach(p => { if ((p.marks || []).some(m => m.g === id)) patch(p.id, { marks: p.marks.filter(m => m.g !== id) }); });
      cmDetach(id);
      all('link').forEach(l => { if (l.a === id || l.b === id || (e.t === 'card' && platesOf(e).some(p => p.id === l.a || p.id === l.b))) remove(l.id); });
      remove(id);
    }));
    sel.clear();
    toast((ids.length > 1 ? 'Удалено: ' + ids.length : 'Удалено') + (hadScene ? '. Сцены в тексте на месте' : ''), () => undo(), 'Вернуть');
  }

  // ── Боковые панели: ружья, версии, нейросеть, подсказки ──
  function openSide(panel, focusId) {
    const was = !side.hidden;
    side.dataset.panel = panel;
    side.hidden = false;
    if (!was) { side.classList.remove('is-in'); void side.offsetWidth; side.classList.add('is-in'); }
    $$('[data-a=guns]', root).forEach(b => b.setAttribute('aria-pressed', String(panel === 'guns')));
    $$('[data-a=coach]', root).forEach(b => b.setAttribute('aria-pressed', String(panel === 'coach')));
    { const c = !ctb.hidden && ctbCard(); if (c) requestAnimationFrame(() => placeCtb(c, true)); }
    $$('[data-a=chars]', root).forEach(b => b.setAttribute('aria-pressed', String(panel === 'chars')));
    if (panel === 'chars') renderChars(focusId);
    if (panel === 'coach') renderCoach();
    if (panel === 'guns') renderGuns(focusId);
    if (panel === 'versions') renderVersions();
    if (panel === 'ai') renderAi();
    if (panel === 'help') renderHelp();
    if (panel === 'cmts') renderCmts();
  }
  function closeSide() { side.hidden = true; side.dataset.panel = ''; { const c = !ctb.hidden && ctbCard(); if (c) requestAnimationFrame(() => placeCtb(c, true)); } $$('[data-a=guns], [data-a=coach], [data-a=chars]', root).forEach(b => b.setAttribute('aria-pressed', 'false')); }
  const SIDE_TABS = { coach: 'помощник', guns: 'ружья', chars: 'персонажи', help: 'справка' };
  const sideTabs = () => side.dataset.panel in SIDE_TABS ? '<nav class="bd-side-tabs" role="tablist" aria-label="панели доски">' + Object.keys(SIDE_TABS).map(k => '<button type="button" role="tab" data-a="sidetab" data-p="' + k + '" aria-selected="' + (side.dataset.panel === k) + '">' + SIDE_TABS[k] + '</button>').join('') + '</nav>' : '';
  // панели переключаются кнопками в шапке доски — второй ряд вкладок внутри панели повторял их и
  // залезал под шапку; справка — в меню «ещё»
  const sideHead = t => '<header class="bd-side-h"><h3>' + esc(t) + '</h3><button type="button" class="bd-ico" data-a="sideclose" aria-label="закрыть панель">×</button></header>';
  function updateWarnCount() {
    const n = all('gun').filter(g => gunInfo(g).warn.length).length;
    const b = $('.bd-warn-n', root);
    b.hidden = !n; b.textContent = n;
    b.title = n ? 'с замечаниями: ' + n : '';
  }
  const TR_EMPTY = {
    gun: 'Ружей пока нет. Деталь, показанная в начале, должна сработать потом. Отметьте её в плашке: меню плашки → «ружьё…».',
    run: 'Повторов пока нет. Шутка, фраза или жест, которые возвращаются: заводка → повторы → переворот (третий раз — с неожиданным поворотом). Меню плашки → «повтор, коллбэк…».',
    fact: 'Фактов пока нет. Что и когда узнаёт зритель: намёк → зритель узнаёт → герой узнаёт. Разница между зрителем и героем даёт напряжение или тайну. Меню плашки → «что узнаёт зритель…».'
  };
  function renderGuns(focusId) {
    if (focusId && get(focusId)) trKind = kindOf(get(focusId));
    const T = TR[trKind];
    const guns = all('gun').filter(g => kindOf(g) === trKind).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ru'));
    const tabs = '<div class="bd-seg bd-trtabs" role="tablist" aria-label="что отслеживаем">' + Object.keys(TR).map(k => {
      const list = all('gun').filter(g => kindOf(g) === k), w = list.filter(g => gunInfo(g).warn.length).length;
      return '<button type="button" role="tab" data-a="trtab" data-k="' + k + '" aria-selected="' + (k === trKind) + '">' + esc(TR[k].many) + (list.length ? ' <span class="bd-trn">' + list.length + '</span>' : '') + (w ? '<span class="bd-trw" title="с замечаниями: ' + w + '">' + w + '</span>' : '') + '</button>';
    }).join('') + '</div>';
    side.innerHTML = sideHead('Ружья, повторы, факты') + tabs +
      '<label class="bd-check"><input type="checkbox" data-a="gunthreads"' + (prefs.gunThreads ? ' checked' : '') + '> линии между отметками на доске</label>' +
      '<div class="bd-guns">' + (guns.map(g => {
        const info = gunInfo(g);
        return '<section class="bd-gun' + (g.id === focusId ? ' is-focus' : '') + '" data-id="' + g.id + '" style="--gc:' + colorOf(g.id) + '">' +
          '<header><span class="bd-gdot"></span>' + field('name', 'название', 'bd-gname') + '<button type="button" class="bd-ico" data-a="gundel" aria-label="удалить: ' + esc(T.one) + '">×</button></header>' +
          (info.warn.length ? '<p class="bd-gwarn">' + esc(info.warn.join(' · ')) + '</p>' : '') +
          ((info.note || []).length ? '<p class="bd-gnote">' + esc(info.note.join(' · ')) + '</p>' : '') +
          '<ol class="bd-gsteps">' + (info.st.map(x => '<li><button type="button" data-a="gungo" data-p="' + x.plate.id + '" class="s-' + x.s + '">' + SI(x.s) + '<b>' + STAGE[x.s] + '</b> ' + esc(x.card ? (x.card.title || 'без названия') + (get(x.card.frame) ? ' · ' + (get(x.card.frame).title || '') : '') : 'плашка на поле') + '</button></li>').join('') || '<li class="bd-empty-s">нигде не отмечено — меню плашки → «' + esc(T.menu) + '»</li>') + '</ol></section>';
      }).join('') || '<p class="bd-empty-s">' + esc(TR_EMPTY[trKind]) + '</p>') + '</div>';
    guns.forEach(g => { const f = $('.bd-gun[data-id="' + g.id + '"] [data-f=name]', side); if (f) f.textContent = g.name || ''; });
    if (focusId) { const s = $('.bd-gun.is-focus', side); if (s) s.scrollIntoView({ block: 'nearest' }); }
  }
  // ── Персонажи: «библия» ──────────────────────────────────
  // Имена — из строки «кто» на карточках. Для каждого: чего хочет (осознаёт), что нужно на самом деле,
  // во что ошибочно верит, статус по умолчанию, словечки и манера речи. Щелчок по метке имени на
  // карточке открывает его здесь.
  const CH_F = [
    ['want', 'хочет', 'цель, которую он сам осознаёт и добивается'],
    ['need', 'нужно на самом деле', 'чего ему не хватает, хотя он не знает'],
    ['lie', 'во что ошибочно верит', 'ложь о себе или мире, которая мешает'],
    ['tics', 'как говорит', 'словечки, ритм, темы, чего никогда не скажет'],
    ['note', 'прочее', 'внешность, привычки, история — коротко']
  ];
  const CH_ST = { up: 'обычно сверху', down: 'обычно снизу', var: 'по-разному' };
  const charTip = nm => { const ch = charOf(nm); return ch ? CH_F.filter(f => ch[f[0]]).slice(0, 3).map(f => f[1] + ': ' + String(ch[f[0]]).slice(0, 80)).join('\n') + (CH_F.some(f => ch[f[0]]) ? '\n' : '') : ''; };
  const charOf = nm => all('char').find(x => String(x.name || '').toLowerCase() === String(nm || '').toLowerCase()) || null;
  function charNames() {
    const m = new Map();
    sceneCards().forEach(c => (c.who || []).forEach(nm => { const k = nm.toLowerCase(); const r = m.get(k) || { name: nm, cards: [] }; r.cards.push(c); m.set(k, r); }));
    all('char').forEach(x => { const k = String(x.name || '').toLowerCase(); if (k && !m.has(k)) m.set(k, { name: x.name, cards: [] }); });
    return [...m.values()].sort((a, b) => b.cards.length - a.cards.length || a.name.localeCompare(b.name, 'ru'));
  }
  let chOpen = '';
  function renderChars(focus) {
    if (focus) chOpen = String(focus).toLowerCase();
    // голоса, предметы, автоответчики — отдельной группой внизу: не путаются с героями
    const all0 = charNames(), isThing = r => !!(charOf(r.name) || {}).kind;
    const list = all0.filter(r => !isThing(r)).concat(all0.filter(isThing)), firstThing = list.findIndex(isThing);
    side.innerHTML = sideHead('Персонажи') +
      '<p class="bd-side-note">Имена берутся из строки «кто» на карточках. Щелчок по имени на карточке открывает его здесь. Одно лицо под двумя написаниями — впишите в поле «имя» то, что уже есть, и они склеятся.</p>' +
      '<div class="bd-chars">' + (list.map((r, ri) => {
        const ch = charOf(r.name) || {}, k = r.name.toLowerCase(), open = k === chOpen;
        const up = r.cards.filter(c => c.top0 === r.name || c.top1 === r.name).length;
        const filled = CH_F.filter(f => ch[f[0]]).length;
        const grp = ri === firstThing ? '<p class="bd-pop-h bd-ch-grp">голоса и предметы</p>' : '';
        return grp + '<section class="bd-ch' + (open ? ' is-open' : '') + (ch.kind ? ' is-thing' : '') + '" data-name="' + esc(r.name) + '" style="--tc:' + colorOf('who:' + r.name) + '">' +
          '<button type="button" class="bd-ch-h" data-a="chtoggle" aria-expanded="' + open + '"><span class="bd-gdot"></span><b>' + esc(r.name) + '</b><span class="bd-ch-n">' + r.cards.length + ' ' + plural(r.cards.length, 'сцена', 'сцены', 'сцен') + (filled ? ' · заполнено ' + filled + ' из ' + CH_F.length : '') + '</span></button>' +
          (open ? '<div class="bd-ch-b">' +
            '<label class="bd-ch-f"><span>имя</span><input type="text" data-a="chname" value="' + esc(r.name) + '" maxlength="60" title="переименует во всех карточках; впишите уже существующее имя — два написания склеятся в одно"></label>' +
            CH_F.map(f => '<div class="bd-ch-f"><span>' + f[1] + '</span>' + field(f[0], f[2], 'bd-ch-v', 'div') + '</div>').join('') +
            '<div class="bd-ch-f"><span>кто это</span><div class="bd-seg" role="radiogroup" aria-label="кто это">' + [['', 'персонаж'], ['voice', 'голос'], ['thing', 'предмет']].map(([v, t]) => '<button type="button" role="radio" data-a="chkind" data-v="' + v + '" aria-checked="' + ((ch.kind || '') === v) + '">' + t + '</button>').join('') + '</div></div>' +
            '<div class="bd-ch-f"><span>статус</span><div class="bd-seg" role="radiogroup" aria-label="статус по умолчанию">' + Object.keys(CH_ST).map(s0 => '<button type="button" role="radio" data-a="chst" data-v="' + s0 + '" aria-checked="' + (ch.st === s0) + '">' + CH_ST[s0] + '</button>').join('') + '</div>' +
              (r.cards.length ? '<small class="bd-ch-sub">сверху в ' + up + ' из ' + r.cards.length + ' — по строке «верх» на карточках</small>' : '') + '</div>' +
            (r.cards.length ? '<div class="bd-ch-f"><span>сцены</span><div class="bd-ch-sc">' + r.cards.map(c => '<button type="button" class="bd-chip" data-a="chgo" data-id="' + c.id + '">' + esc(c.title || 'без названия') + '</button>').join('') + '</div></div>' : '') +
          '</div>' : '') + '</section>';
      }).join('') || '<p class="bd-empty-s">Персонажей пока нет. Впишите имя в строку «кто» на карточке сцены.</p>') + '</div>';
    const op = $('.bd-ch.is-open', side);
    if (op) { const ch = charOf(op.dataset.name) || {}; CH_F.forEach(f => { const fe = $('[data-f=' + f[0] + ']', op); if (fe) fe.textContent = ch[f[0]] || ''; }); if (focus) op.scrollIntoView({ block: 'nearest' }); }
  }
  function charPatch(name, o) {
    const ch = charOf(name);
    if (ch) patch(ch.id, o); else create(Object.assign({ id: uid('h'), t: 'char', name }, o));
  }
  // переименовать во всех карточках; если такое имя уже есть — это одно лицо под двумя написаниями,
  // и они склеиваются: сцены, «верх» и заполненные поля переходят к уже существующему
  function charRename(from, to) {
    to = to.trim();
    if (!to || to === from) return;
    const same = charNames().find(r => r.name.toLowerCase() === to.toLowerCase() && r.name.toLowerCase() !== from.toLowerCase());
    if (same) to = same.name;
    act(() => {
      sceneCards().forEach(c => {
        const o = {};
        if ((c.who || []).includes(from)) o.who = [...new Set(c.who.map(x => x === from ? to : x))];
        if (c.top0 === from) o.top0 = to;
        if (c.top1 === from) o.top1 = to;
        if (Object.keys(o).length) patch(c.id, o);
      });
      const ch = charOf(from), keep = same && charOf(to);
      if (ch && keep && ch.id !== keep.id) {
        const o = {}; CH_F.concat([['st'], ['kind']]).forEach(([k]) => { if (!keep[k] && ch[k]) o[k] = ch[k]; });
        if (Object.keys(o).length) patch(keep.id, o);
        remove(ch.id);
      } else if (ch) patch(ch.id, { name: to });
    });
    chOpen = to.toLowerCase(); renderChars();
    toast(same ? '«' + from + '» и «' + to + '» — теперь одно имя во всех карточках' : 'Переименовано во всех карточках', () => undo(), 'Отменить');
  }
  async function renderVersions() {
    side.innerHTML = sideHead('Версии доски') + '<p class="bd-side-note">Снимок делается раз в 15 минут, пока на доске что-то меняется. Хранятся последние 60. Откат тоже можно отменить: текущее состояние попадёт в версии.</p><div class="bd-vers"><p class="bd-empty-s">загружаю…</p></div>';
    try {
      const r = await fetch(API_URL + '?action=board_versions&scope=' + encodeURIComponent(SCOPE) + '&token=' + encodeURIComponent(getToken()) + '&t=' + Date.now()).then(x => x.json());
      const box = $('.bd-vers', side);
      if (!box) return;
      if (!r || !r.ok) { box.innerHTML = '<p class="bd-empty-s">Не получилось загрузить версии.</p>'; return; }
      box.innerHTML = (r.items.map(v => '<div class="bd-ver"><span>' + esc(new Date(v.t).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })) + '<small>' + v.cards + ' ' + plural(v.cards, 'карточка', 'карточки', 'карточек') + ', ' + v.plates + ' ' + plural(v.plates, 'плашка', 'плашки', 'плашек') + '</small></span><button type="button" class="bd-btn" data-a="restore" data-t="' + v.t + '">вернуть</button></div>').join('') || '<p class="bd-empty-s">Версий пока нет — первая появится после правок.</p>');
    } catch (e) { const box = $('.bd-vers', side); if (box) box.innerHTML = '<p class="bd-empty-s">Нет связи с сервером.</p>'; }
  }
  async function restore(t, btn) {
    if (btn.dataset.sure !== '1') { btn.dataset.sure = '1'; btn.textContent = 'точно вернуть?'; return; }
    btn.disabled = true; btn.textContent = 'возвращаю…';
    await sync();
    const r = await apiPost({ action: 'board_restore', token: getToken(), scope: SCOPE, t: +t }).catch(() => null);
    if (!r || !r.ok) { btn.disabled = false; btn.textContent = 'не вышло'; return; }
    loaded = false; dirty.clear(); undoStack.length = 0; redoStack.length = 0;
    await sync();
    toast('Доска возвращена к версии от ' + new Date(+t).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }));
    renderVersions();
  }
  async function renderAi(newKey) {
    side.innerHTML = sideHead('Нейросеть на доске') + '<div class="bd-ai"><p class="bd-empty-s">проверяю…</p></div>';
    const r = newKey ? { ok: true, on: true, at: Date.now() } : await apiPost({ action: 'board_ai', token: getToken(), op: 'status' }).catch(() => null);
    const box = $('.bd-ai', side);
    if (!box) return;
    const url = API_URL + '?action=ai&scope=' + encodeURIComponent(SCOPE) + '&ai=';
    const txt = r && r.ok ? r.text !== false : true;
    box.innerHTML = '<p class="bd-side-note">Отдельный ключ даёт нейросети работать с доской' + (txt ? ' и текстом сценария' : '') + ' короткими командами по ссылке — так это работает и в обычном чате. Настройки сайта и пароли ей недоступны. Каждый её заход записывается, и его можно откатить.</p>' +
      (newKey ? '<p class="bd-side-note"><b>Ключ показывается один раз.</b> Скопируйте подсказку и отдайте нейросети.</p><textarea class="bd-ai-txt" readonly rows="6">' + esc('Мой сценарий «' + (document.title || '') + '» на сайте. Открой ссылку — там список команд, дальше работай по нему:\n' + url + newKey + '\nСначала читай (do=board, do=scene), правь короткими командами, после правок текста проверяй do=lint.') + '</textarea><button type="button" class="bd-pri" data-a="aicopy">скопировать подсказку</button>' :
        r && r.ok && r.on ? '<p class="bd-side-note">Ключ выдан ' + esc(new Date(r.at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })) + '. Новый ключ заменит старый.</p>' : '<p class="bd-side-note">Ключа сейчас нет.</p>') +
      '<label class="bd-ai-chk"><input type="checkbox" data-a="aitext"' + (txt ? ' checked' : '') + '> нейросеть может читать и править текст сценария</label>' +
      '<div class="bd-ai-a"><button type="button" class="bd-btn" data-a="ainew">' + (r && r.on ? 'выдать новый ключ' : 'выдать ключ') + '</button>' + (r && r.on ? '<button type="button" class="bd-btn bd-danger" data-a="airevoke">отозвать ключ</button>' : '') + '</div>' +
      '<h4 class="bd-ai-h">Что делала нейросеть</h4><pre class="bd-ai-log">загружаю…</pre><button type="button" class="bd-btn" data-a="aiundo">откатить последний заход</button>';
    aiLog();
  }
  const aiCall = q => fetch(API_URL + '?action=ai&scope=' + encodeURIComponent(SCOPE) + '&token=' + encodeURIComponent(getToken()) + '&' + q).then(r => r.text()).catch(() => 'нет связи с сервером');
  async function aiLog(msg) {
    const t = await aiCall('do=log'), el = $('.bd-ai-log', side);
    if (el) el.textContent = (msg ? msg + '\n\n' : '') + t;
  }
  function renderHelp() {
    side.innerHTML = sideHead('Как устроена доска') +
      '<p class="bd-side-note"><b>Сломать здесь нечего.</b> Любое действие отменяется — стрелкой ↶ вверху или <kbd>Ctrl</kbd>+<kbd>Z</kbd>; раз в 15 минут доска сохраняет версию (меню ⋯ → версии). Текст сценария доска меняет только по двум командам — «сделать сценой» и «дописать в сцену», — и обе говорят заранее, что именно изменится.</p>' +
      '<dl class="bd-help">' +
      '<dt>Двойной щелчок по полю</dt><dd>новая карточка сцены (внутри рамки — в этом эпизоде)</dd>' +
      '<dt>Тянуть по пустому месту</dt><dd>выделить карточки и блоки рамкой; с <kbd>Shift</kbd> — добавить к выделенному. <kbd>Shift</kbd> + щелчок — добавить одну, <kbd>Ctrl</kbd>+<kbd>A</kbd> — всё. Выделенное двигается и удаляется вместе</dd>' +
      '<dt>Двигать доску</dt><dd>зажатое колёсико (средняя кнопка), пробел + тянуть, колесо мыши или два пальца на тачпаде и экране</dd>' +
      '<dt>Масштаб</dt><dd><kbd>Ctrl</kbd> + колесо, щипок, <kbd>+</kbd> <kbd>−</kbd> — по ступеням от 2 до 250&nbsp;%, <kbd>0</kbd> — вся доска</dd>' +
      '<dt>Перенос карточки</dt><dd>прилипает к ровному отступу от соседей и к их краям. <kbd>Alt</kbd> — без прилипания. Меню рамки → «выровнять отступы» разложит ряды ровно</dd>' +
      '<dt>Панель над карточкой</dt><dd>щёлкните карточку — сверху иконки: плашка, акт и линия, статус, шаги, текст, связь, помощник, удалить. Наведите на иконку — подпись</dd>' +
      '<dt>Изгиб связи</dt><dd>щёлкните по связи — у неё появятся «усы»: тяните кружки. Двойной щелчок по кружку — как было</dd>' +
      '<dt>Персонажи</dt><dd>метки в строке «кто»: перетащите на другую карточку — скопируется, на пустое место — уберётся, внутри карточки — первым станет тот, чья сцена</dd>' +
      '<dt>Точка на краю карточки или плашки</dt><dd>потяните к другой: между сценами — стрелка со смыслом, между плашками — нить</dd>' +
      '<dt>Шесть точек у плашки</dt><dd>перетащить: внутри карточки, в другую карточку или на поле</dd>' +
      '<dt>Ружья, повторы, факты</dt><dd>меню плашки → «ружьё…», «повтор, коллбэк…» или «что узнаёт зритель…». Все отметки и замечания — кнопка «ружья»</dd>' +
      '<dt>Сделать сценой</dt><dd>в тексте эпизода рамки появляется пустая скрытая сцена, а плашки карточки встают рядом на полях как набросок</dd>' +
      '<dt><kbd>N</kbd> <kbd>T</kbd> <kbd>F</kbd> <kbd>L</kbd> <kbd>G</kbd> <kbd>H</kbd></dt><dd>сцена, заметка, рамка, связь, ружья (и повторы, факты), помощник</dd>' +
      '<dt><kbd>W</kbd> надпись</dt><dd>текст в любом месте поля. Выделите слова — сверху панель: жирный, курсив, подчёркнутый, зачёркнутый, размер, цвет. Если надпись просто выбрана, размер, цвет и выравнивание меняются у всей. Уголок справа внизу — ширина</dd>' +
      '<dt><kbd>I</kbd> картинка</dt><dd>с компьютера; или перетащите файлы на доску, или вставьте из буфера (<kbd>Ctrl</kbd>+<kbd>V</kbd>). Уголок — размер, двойной щелчок — в полный размер</dd>' +
      '<dt><kbd>B</kbd> лист</dt><dd>заголовки, подзаголовки, текст и картинки одним блоком. Под листом — «+ заголовок, текст, картинка»; куски переставляются за ручку слева, меню куска — справа. Картинки можно ставить рядом в одну строку</dd>' +
      '<dt><kbd>C</kbd> комментарий</dt><dd>щёлкните по блоку или месту (или <kbd>Enter</kbd> — к выбранному). Флажок едет вместе с блоком; в ветке — ответы, картинки, ссылки на видео (YouTube, Vimeo, Rutube встают проигрывателем), «решить». Все ветки — ⋯ → «все комментарии»</dd>' +
      '<dt>Связи от любого блока</dt><dd>потяните точку на краю к другому блоку — или щёлкните точку, потом второй блок. У связей с надписями, картинками, листами — стрелка; в меню связи её можно убрать или развернуть</dd>' +
      '<dt>Помощник</dt><dd>путь с нуля по каркасу, «застрял» — способы решить типичные проблемы, вопросы для самопроверки. Подсказки в полях появляются, когда вы их заполняете</dd>' +
      '<dt><kbd>/</kbd> <kbd>0</kbd> <kbd>+</kbd> <kbd>−</kbd></dt><dd>поиск, вся доска, масштаб</dd>' +
      '<dt><kbd>Ctrl</kbd>+<kbd>Z</kbd>, <kbd>Delete</kbd>, <kbd>Esc</kbd></dt><dd>отменить, удалить выделенное, снять выделение</dd>' +
      '<dt><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>B</kbd></dt><dd>текст ↔ доска (откроется карточка текущей сцены)</dd>' +
      '</dl><label class="bd-check"><input type="checkbox" data-a="hints"' + (prefs.hints ? ' checked' : '') + '> подсказки на карточках: нет сдвига ценности, рвётся цепь причин</label>' +
      '<label class="bd-check"><input type="checkbox" data-a="lintpref"' + (prefs.lint ? ' checked' : '') + '> проверка текста в плашках: ремарки, нейрошлак, длинные описания, эпитеты, канцелярит, усилители</label>';
  }
  side.addEventListener('input', e => {
    const f = e.target.closest('[data-f]'), g = e.target.closest('.bd-gun');
    if (f && g) patch(g.dataset.id, { name: f.textContent.trim() });
    const ch = e.target.closest('.bd-ch');
    if (f && ch) { charPatch(ch.dataset.name, { [f.dataset.f]: f.textContent }); changed(); }
  });
  side.addEventListener('change', e => { if (e.target.matches('[data-cm-sd]')) { prefs.cmDone = e.target.checked; savePrefs(); renderPins(); return; } if (e.target.matches('[data-a=chname]')) charRename(e.target.closest('.bd-ch').dataset.name, e.target.value); });
  side.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('[data-a=chname]')) { e.preventDefault(); e.target.blur(); } });
  side.addEventListener('click', async e => {
    const cg = e.target.closest('[data-a=cmgo]'); if (cg) { cmGo(cg.dataset.id); return; }
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const a = b.dataset.a;
    if (a === 'sideclose') closeSide();
    if (a === 'sidetab') { openSide(b.dataset.p); return; }
    if (a === 'gunthreads') { prefs.gunThreads = b.checked; savePrefs(); changed(true); }
    if (a === 'hints') { prefs.hints = b.checked; savePrefs(); changed(true); }
    if (a === 'lintpref') { prefs.lint = b.checked; savePrefs(); lintBoard(); }
    if (a === 'gundel') deleteIds([b.closest('.bd-gun').dataset.id]);
    if (a === 'trtab') { trKind = b.dataset.k; renderGuns(); }
    if (a === 'chtoggle') { const nm = b.closest('.bd-ch').dataset.name.toLowerCase(); chOpen = chOpen === nm ? '' : nm; renderChars(); }
    if (a === 'chkind') { const nm = b.closest('.bd-ch').dataset.name; act(() => charPatch(nm, { kind: b.dataset.v || null })); renderChars(); return; }
    if (a === 'chst') { const nm = b.closest('.bd-ch').dataset.name, ch = charOf(nm); act(() => charPatch(nm, { st: ch && ch.st === b.dataset.v ? null : b.dataset.v })); renderChars(); }
    if (a === 'chgo') { const c = get(b.dataset.id); if (c) { centerOn(c, Math.max(view.z, 0.85)); select(c.id); } }
    if (a === 'gungo') { const p = get(b.dataset.p); if (p) { centerOn(p.card ? get(p.card) || p : p, Math.max(view.z, 0.85)); select(p.id); } }
    if (a === 'restore') restore(b.dataset.t, b);
    if (a === 'ainew') { b.disabled = true; const r = await apiPost({ action: 'board_ai', token: getToken(), op: 'new' }).catch(() => null); if (r && r.ok) renderAi(r.key); else { b.disabled = false; b.textContent = 'не вышло'; } }
    if (a === 'aitext') { await apiPost({ action: 'board_ai', token: getToken(), op: 'text', on: b.checked }).catch(() => null); return; }
    if (a === 'aiundo') { b.disabled = true; const t = await aiCall('do=undo'); b.disabled = false; aiLog(t); if (/^откачено/.test(t)) { sync(); if (/текст/.test(t)) toast('Текст сценария откачен — обновите страницу, если сцена открыта'); } return; }
    if (a === 'airevoke') { await apiPost({ action: 'board_ai', token: getToken(), op: 'revoke' }).catch(() => null); renderAi(); }
    if (a === 'aicopy') { const t = $('.bd-ai-txt', side); try { await navigator.clipboard.writeText(t.value); b.textContent = 'скопировано'; } catch (err) { t.select(); } }
  });

  // ── Панель карточки ──────────────────────────────────────
  // Над выбранной карточкой — иконки категорий: до любого действия один-два щелчка, а не долгий
  // список. Порядок — по частоте: плашка, место в истории, статус, шаги, текст, связь, помощник;
  // удаление отдельно в конце. Кнопки показывают текущее значение (акт · линия, цвет статуса).
  // Панель — в масштабе экрана, поэтому одинакова при любом отдалении доски.

  const MAKE_D = 'Добавит в эпизод новую пустую сцену, скрытую от читателей; плашки карточки встанут рядом на полях как набросок. Написанные сцены не меняются.';
  const CI = {
    plate: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><rect x="2.5" y="3" width="11" height="10" rx="1.5"/><path d="M8 5.8v4.4M5.8 8h4.4"/></svg>',
    steps: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.2l1 1 1.8-2M2.5 10.2l1 1 1.8-2M7.5 4.5h6M7.5 10.5h6"/></svg>',
    text: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 1.8h5.2L12.5 5v9.2H4z"/><path d="M9 2v3.2h3.3M6 8h4.5M6 10.8h4.5"/></svg>',
    link: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="3.5" cy="11.5" r="1.6"/><path d="M5 10.2C8 9.5 8 4.5 12.5 4.2"/><path d="M10.6 2.6l2 1.6-1.6 2"/></svg>',
    help: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.6 6.2a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2.9-1.2 1.6v.4"/><circle cx="8" cy="12.6" r=".5" fill="currentColor"/></svg>',
    del: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/></svg>'
  };
  let ctbId = null, linkFrom = null;
  function ctbCard() {
    if (sel.size !== 1 || (drag && drag.moved) || root.hidden) return null;
    const c = get([...sel][0]);
    return c && c.t === 'card' ? c : null;
  }
  function updateCtb() {
    const c = ctbCard();
    if (!c) { if (!ctb.hidden) { ctb.hidden = true; ctbId = null; } return; }
    const linked = !!(c.scene && c.scene.sid), tpl = isTplCard(c);
    const a = Number(c.act) || 1, ln = c.line || '';
    const h =
      '<button type="button" data-cta="plate" data-tip="добавить плашку">' + CI.plate + '</button>' +
      (tpl ? '' : '<button type="button" class="bd-ctb-place" data-cta="place" data-tip="место в истории: акт и линия"><span>акт ' + esc(actMark(actsOf(get(c.frame)), actNo(c, actsOf(get(c.frame)).length) - 1)) + '</span><span class="bd-ctb-sep">·</span><span>' + (ln ? 'линия ' + ln : 'без линии') + '</span></button>') +
      '<button type="button" class="bd-ctb-st" data-cta="status" data-v="' + (c.status || 'idea') + '" data-tip="статус: ' + STATUS[c.status || 'idea'] + '"><i></i></button>' +
      '<span class="bd-ctb-gap" aria-hidden="true"></span>' +
      (tpl ? '' : '<button type="button" data-cta="steps" data-tip="шаги сцены с подсказками">' + CI.steps + '</button>') +
      '<button type="button" class="' + (linked ? 'is-on' : '') + '" data-cta="text" data-tip="' + (linked ? 'сцена в тексте' : 'сделать сценой в тексте') + '">' + CI.text + '</button>' +
      '<button type="button" data-cta="link" data-tip="связать с другой карточкой">' + CI.link + '</button>' +
      '<button type="button" data-cta="help" data-tip="помощник: застрял, проверить">' + CI.help + '</button>' +
      '<span class="bd-ctb-gap" aria-hidden="true"></span>' +
      '<button type="button" class="bd-ctb-del" data-cta="del" data-tip="' + (linked ? 'удалить карточку — сцена в тексте останется' : 'удалить карточку — Ctrl+Z вернёт') + '">' + CI.del + '</button>';
    if (ctb.innerHTML !== h) ctb.innerHTML = h;
    const was = ctb.hidden, same = !was && ctbId === c.id;
    ctb.hidden = false;
    if (ctbId !== c.id) { ctbId = c.id; if (!reduce()) { ctb.classList.remove('is-in'); void ctb.offsetWidth; ctb.classList.add('is-in'); } }
    placeCtb(c, same); // та же карточка — та же сторона, пока камера движется
    if (was) ctb.style.visibility = '';
  }
  function placeCtb(c, keep) {
    // совсем издалека (меньше 10 %) карточка — точка, панель при ней только закрывает доску
    if (view.z < 0.1) { ctb.style.visibility = 'hidden'; return; }
    // правят надпись или лист — над ней своя панель, панели карточки рядом не место
    if (!fbar.hidden || !cpop.hidden || root.classList.contains('pop-open')) { ctb.style.visibility = 'hidden'; return; }
    const n = nodes.get(c.id);
    if (!n) return;
    const r = n.getBoundingClientRect(), pr = root.getBoundingClientRect(), vr = vp.getBoundingClientRect();
    if (r.bottom < vr.top || r.top > vr.bottom || r.right < vr.left || r.left > vr.right) { ctb.style.visibility = 'hidden'; return; }
    // открыта боковая панель — панель карточки не заходит на неё (на телефоне панель во всю ширину — не считаем)
    // место панели — без её въезда (transform), иначе в начале анимации она «правее», чем встанет
    const sr0 = !side.hidden && side.getBoundingClientRect(), sr = sr0 && sr0.width && { left: side.offsetParent === root ? pr.left + side.offsetLeft : sr0.left, right: side.offsetParent === root ? pr.left + side.offsetLeft + side.offsetWidth : sr0.right, top: sr0.top, bottom: sr0.bottom, width: sr0.width };
    const sideL = sr && sr.left > pr.left + 120 ? sr.left - pr.left : pr.width;
    if (sr && sr.width && r.right > sr.left + 24 && r.left < sr.right && r.bottom > sr.top && r.top < sr.bottom) { ctb.style.visibility = 'hidden'; return; }
    ctb.style.visibility = '';
    ctb.style.maxWidth = (sideL - 16) + 'px';
    const w = ctb.offsetWidth, h = ctb.offsetHeight;
    const x = Math.min(sideL - w - 8, Math.max(8, r.left + r.width / 2 - w / 2 - pr.left));
    let y = r.top - pr.top - h - 10, below = false;
    // сверху панель не ложится на то, что написано и нажимается в шапке рамки (название эпизода, вид,
    // меню) и в заголовках рядов — тогда она встаёт под карточку; пустую часть шапки закрыть можно
    const fn = c.frame && nodes.get(c.frame);
    const heads = fn ? [...$$('.bd-frame-h > *:not([hidden])', fn), ...$$('.bd-lane-head > *', fn)].filter(e => getComputedStyle(e).opacity !== '0').map(e => e.getBoundingClientRect()) : [];
    const ax = pr.left + x, ay = pr.top + y;
    const hits = heads.some(q => q.width && ax < q.right && ax + w > q.left && ay < q.bottom && ay + h > q.top);
    // издалека карточки мелкие и плотные: если сверху шапка, панель встаёт над шапкой рамки, а не на соседние ряды
    let lifted = false;
    if (hits && vp.dataset.lod !== '0' && !(keep && ctb.dataset.side === 'below')) {
      const top = Math.min(...heads.filter(q => q.width && ax < q.right && ax + w > q.left && ay < q.bottom && ay + h > q.top).map(q => q.top));
      const y2 = top - pr.top - h - 10;
      if (y2 >= vr.top - pr.top + 6) { y = y2; lifted = true; }
    }
    if (lifted) below = false;
    else if (keep && ctb.dataset.side) below = ctb.dataset.side === 'below' || y < vr.top - pr.top + 6;
    else below = y < vr.top - pr.top + 6 || hits;
    if (below) y = r.bottom - pr.top + 10;
    ctb.dataset.side = below ? 'below' : 'above';
    ctb.style.left = Math.round(x) + 'px'; ctb.style.top = Math.round(y) + 'px';
    ctb.classList.toggle('is-below', below);
    ctbEdge();
  }
  function ctbEdge() { ctb.classList.toggle('more-r', ctb.scrollLeft + ctb.clientWidth < ctb.scrollWidth - 2); }
  ctb.addEventListener('scroll', ctbEdge, { passive: true });
  function placePop(c, b) {
    const A = actsOf(get(c.frame)), a = actNo(c, A.length), ln = c.line || '';
    pop(b, '<p class="bd-pop-h">акт</p><div class="bd-seg bd-seg-wide" role="radiogroup" aria-label="акт">' +
        A.map((x, i) => '<button type="button" role="radio" data-m="act:' + (i + 1) + '" aria-checked="' + (a === i + 1) + '" title="' + esc(x.t + (x.h ? ': ' + x.h : '')) + '">' + esc(actMark(A, i)) + '</button>').join('') + '</div>' +
        '<p class="bd-pop-d">' + esc(A[a - 1].t + (A[a - 1].s ? ' — ' + A[a - 1].s : '')) + '</p>' +
        '<p class="bd-pop-h">линия</p><div class="bd-seg bd-seg-wide" role="radiogroup" aria-label="линия">' +
        LINES.map(k => '<button type="button" role="radio" data-m="ln:' + k + '" aria-checked="' + (ln === k) + '" title="' + esc(LINE_HINT[k]) + '">' + (k || '—') + '</button>').join('') + '</div>' +
        '<p class="bd-pop-d">' + esc((ln ? 'линия ' + ln : 'вне линий') + ' — ' + LINE_SHORT[ln]) + '</p>',
      x => {
        const [k, v] = x.dataset.m.split(':');
        act(() => patch(c.id, k === 'act' ? { act: +v } : { line: v }));
        // остаётся открытым: можно сразу выбрать и акт, и линию (кнопка на панели перерисована — берём новую)
        requestAnimationFrame(() => { const nb = $('[data-cta=place]', ctb); if (get(c.id)) placePop(get(c.id), nb || b); if (nb) nb.setAttribute('aria-expanded', 'true'); });
      }, { noFocus: true });
  }
  function ctbAction(kind, b) {
    const c = ctbCard();
    if (!c) return;
    if (kind === 'plate') addPlateMenu(c, b);
    if (kind === 'place') placePop(c, b);
    if (kind === 'status') pop(b, '<p class="bd-pop-h">статус</p><div class="bd-seg bd-seg-wide" role="radiogroup" aria-label="статус">' +
        Object.keys(STATUS).map(k => '<button type="button" role="radio" data-m="' + k + '" aria-checked="' + ((c.status || 'idea') === k) + '">' + STATUS[k] + '</button>').join('') + '</div>',
      x => { hidePop(); act(() => patch(c.id, { status: x.dataset.m })); }, { noFocus: true });
    if (kind === 'steps') pop(b, menu([{ h: 'добавить шаги с подсказками' },
        { m: 'grid', t: TPL.grid.name, d: 'Пять плашек-вопросов: что запускает сцену, что её усложняет, какой выбор, какое решение, что изменилось.' },
        { m: 'swain', t: TPL.swain.name, d: 'Цель, конфликт, исход — и как герой переживает неудачу и что решает дальше.' }]),
      x => { hidePop(); applyTpl(c, x.dataset.m); });
    if (kind === 'text') {
      const linked = c.scene && c.scene.sid;
      pop(b, menu(linked ? [{ m: 'go', t: 'открыть сцену в тексте' }, { m: 'unlink', t: 'отвязать от текста', d: 'Карточка останется на доске, сцена — в тексте.' }]
        : [{ m: 'make', t: 'сделать сценой', d: MAKE_D }, { m: 'link', t: 'связать с готовой сценой…', d: 'Карточка будет вести к сцене; текст не меняется.' }]),
      x => {
        const m = x.dataset.m;
        if (m === 'link') { linkScenePicker(c, b); return; }
        hidePop();
        if (m === 'go') goText(c);
        if (m === 'unlink') act(() => patch(c.id, { scene: null }));
        if (m === 'make') makeScene(c);
      });
    }
    if (kind === 'link') {
      hidePop();
      linkFrom = c.id; vp.classList.add('is-linkfrom');
      toast('Щёлкните карточку, к которой ведёт связь. Esc — отмена.');
    }
    if (kind === 'help') pop(b, menu([{ m: 'stuck', t: 'застрял с этой сценой…', d: 'Выберите, что не так, — получите способы решения.' }, { m: 'check', t: 'проверить сцену', d: 'Что видит доска и вопросы к себе.' }]),
      x => { hidePop(); openCoach(x.dataset.m === 'stuck' ? 'stuck' : 'check', c.id); });
    if (kind === 'del') { hidePop(); deleteIds([c.id]); }
  }
  ctb.addEventListener('pointerdown', e => e.stopPropagation());
  ctb.addEventListener('click', e => {
    const b = e.target.closest('[data-cta]');
    if (!b) return;
    if (!popEl.hidden && popAnchor === b) { hidePop(); return; } // второй щелчок закрывает
    ctbAction(b.dataset.cta, b);
    if (!popEl.hidden && popAnchor === b) b.setAttribute('aria-expanded', 'true');
  });
  // связь: между сценами — «поэтому / но», между прочим — нить; если в связи надпись, картинка или лист, у неё
  // стрелка (видно, что от чего идёт; в меню связи её можно убрать)
  function makeLink(aId, bId, e) {
    const a = get(aId), b = get(bId);
    if (!a || !b || a.id === b.id) return null;
    const scene = a.t === 'card' && b.t === 'card';
    const lid = uid('l');
    freshLinks.add(lid); setTimeout(() => freshLinks.delete(lid), 1000);
    const l = act(() => create({ id: lid, t: 'link', a: a.id, b: b.id, k: scene ? 'scene' : 'thread', sense: scene ? 'therefore' : undefined, type: scene ? undefined : 'other', dir: !scene && (isBlk(a) || isBlk(b)) ? 'fwd' : undefined, label: '' }));
    requestAnimationFrame(() => { const g = lk.querySelector('[data-id="' + l.id + '"] .bd-l-p'); const r = g ? g.getBoundingClientRect() : { left: e.clientX, top: e.clientY, bottom: e.clientY, width: 0, height: 0 }; linkMenu(l, { left: r.left + r.width / 2 - 60, top: r.top, bottom: r.top + r.height / 2 }); });
    return l;
  }
  // связь в два щелчка: первый блок → второй (любой: сцена, плашка, надпись, картинка, лист)
  function linkPick(e) {
    if (!linkFrom) return false;
    const from = linkFrom, h = e.target.closest && e.target.closest('.bd-plate, .bd-card, .bd-blk');
    linkFrom = null; vp.classList.remove('is-linkfrom');
    if (!h || h.dataset.id === from || !get(from)) { toast('Связь отменена'); return true; }
    makeLink(from, h.dataset.id, e);
    setLinkMode(false);
    return true;
  }

  // ── Помощник автора ──────────────────────────────────────
  // Четыре слоя, по минимализму Кэрролла и постепенному снятию опор: путь с нуля по каркасу (каждый шаг
  // создаёт настоящее на доске), подсказки в полях (вопрос и примеры в фокусе, гаснут, когда автор
  // справляется), «застрял» (проблема → способы решения кнопками) и самопроверка (что доска видит сама
  // и вопросы, на которые отвечает автор). Тексты — в coach-data.js.
  const CO = window.COACH || { frameworks: {}, fields: {}, problems: [], checks: {}, words: [] };
  const FW_KINDS = ['spine', 'harmon', 'truby', 'sequences', 'snyder'];
  const coach = { tab: 'path', scope: null, open: '', pick: false, applied: null, sigs: [] };
  const plateFilled = p => !!String(p.text || p.goal || p.conflict || p.outcome || '').trim();
  const isTplCard = c => !!c.tpl && !(c.scene && c.scene.sid);
  const sceneCards = () => all('card').filter(c => !isTplCard(c));
  const probById = id => CO.problems.find(p => p.id === id);
  const short = (t, n) => { t = String(t || '').trim().replace(/\s+/g, ' '); return t.length > n ? t.slice(0, n - 1).replace(/[\s,.;:—-]+\S*$/, '') + '…' : t; };

  function applyTpl(c, v) {
    const t = TPL[v];
    act(() => {
      if (t.gcd) newPlate(get(c.id), 'gcd', { help: t.gcd });
      t.beats.forEach(([label, help]) => newPlate(get(c.id), 'beat', { label, help }));
    });
    toast(t.intro);
  }
  function coachScope(id) {
    let e = get(id || [...sel][0]);
    if (e && e.t === 'plate') e = get(e.card) || null;
    if (e && e.t === 'card') return { k: 'scene', e };
    if (e && e.t === 'frame') return { k: 'episode', e };
    return { k: 'board', e: null };
  }
  function openCoach(tab, id) {
    if (tab) coach.tab = tab;
    coach.scope = coachScope(id);
    coach.pin = id || null;
    openSide('coach');
  }

  // ── каркас: построить или сменить, перенеся написанное ──
  function phOf(c) {
    if (c.ph != null) return c.ph;
    const si = SNYDER.findIndex(x => x[0] === c.title);
    if (si >= 0) return si / (SNYDER.length - 1);
    const pts = cardsIn(c.frame), i = pts.indexOf(c);
    return pts.length > 1 ? i / (pts.length - 1) : 0;
  }
  const scaffolds = () => all('frame').filter(f => FW_KINDS.includes(f.tpl)).sort((a, b) => String(b.id).localeCompare(String(a.id)));
  function buildFramework(kind, old, at) {
    const fw = CO.frameworks[kind] || {};
    const beats = kind === 'snyder' ? SNYDER.map(([t, a, h]) => [t, h, '', a]) : fw.beats;
    const n = beats.length, ob = old ? boxOf(old) : null;
    const s = ob ? { x: ob.x, y: ob.y } : at || nextFrameSlot();
    const W = fw.circle ? 1700 : kind === 'snyder' ? 1480 : 48 + n * (CARD_W + 40), H = fw.circle ? 1220 : 520;
    const nf = act(() => {
      const f = create({ id: uid('f'), t: 'frame', x: s.x, y: s.y, w: W, h: H, title: 'Каркас: ' + (fw.name || ''), ep: '', view: kind === 'snyder' ? 'acts' : 'free', tpl: kind,
        note: fw.note || 'Опорные точки истории по Блейку Снайдеру. Под каждым названием — что это за точка. Перетащите сюда карточки своих сцен или впишите, какая сцена играет эту роль, и свяжите нитью. Каркас в текст не попадает.' });
      const cards = beats.map((b, i) => {
        const ph = n > 1 ? i / (n - 1) : 0;
        let x = s.x + 24 + i * (CARD_W + 40), y = s.y + 100;
        if (fw.circle) { const ang = i / n * 2 * Math.PI, cx = s.x + W / 2, cy = s.y + 110 + 470; x = Math.round(cx + 600 * Math.sin(ang) - CARD_W / 2); y = Math.round(cy - 430 * Math.cos(ang) - 90); }
        return create({ id: uid('c'), t: 'card', frame: f.id, x, y, w: CARD_W, title: b[0], help: b[1], ex: b[2] || '', act: b[3] || 1 + Math.min(3, Math.floor(ph * 4)), ph, tpl: kind, status: 'idea', order: [] });
      });
      // у позвоночника причины видны стрелками: «но однажды» — поворот, дальше — «поэтому»
      if (kind === 'spine') cards.forEach((c, i) => { if (i >= 2) create({ id: uid('l'), t: 'link', a: cards[i - 1].id, b: c.id, k: 'scene', sense: i === 2 ? 'but' : 'therefore', label: '' }); });
      if (ob && H > ob.h) {
        // новый каркас выше прежнего — то, что стояло под ним, отъезжает вниз
        const dy = H - ob.h + 60, below = all('frame').filter(x => x.id !== f.id && x.id !== old.id && (x.y || 0) >= ob.y + ob.h - 4);
        below.forEach(x => { patch(x.id, { y: (x.y || 0) + dy }); cardsIn(x.id).forEach(c => patch(c.id, { y: (c.y || 0) + dy })); });
      }
      if (old) {
        // написанное в прежнем каркасе переезжает в ближайшую по смыслу точку нового
        const olds = cardsIn(old.id), oldIds = new Set(olds.map(c => c.id));
        all('link').forEach(l => { if (oldIds.has(l.a) && oldIds.has(l.b)) remove(l.id); });
        olds.forEach(oc => {
          const ph = phOf(oc), tgt = cards.reduce((a, c) => Math.abs(c.ph - ph) < Math.abs(a.ph - ph) ? c : a);
          const keep = platesOf(oc).filter(p => plateFilled(p) || (p.marks || []).length);
          platesOf(oc).filter(p => !keep.includes(p)).forEach(p => remove(p.id));
          keep.forEach(p => patch(p.id, { card: tgt.id }));
          if (keep.length) patch(tgt.id, { order: (get(tgt.id).order || []).concat(keep.map(p => p.id)) });
          all('link').forEach(l => { if (l.a === oc.id) patch(l.id, { a: tgt.id }); if (l.b === oc.id) patch(l.id, { b: tgt.id }); });
          remove(oc.id);
        });
        remove(old.id);
      }
      // в каждой точке — пустая плашка: писать можно сразу
      cards.forEach(c => { if (!platesOf(get(c.id)).length) newPlate(get(c.id), 'desc', { text: '' }); });
      return f;
    });
    setTimeout(() => { const bb = boxOf(nf); if (bb) fitTo({ x: bb.x, y: bb.y, w: bb.w, h: Math.min(bb.h, 1300) }, 0.9, true); }, 120);
    return nf;
  }
  function pointScenes(pt) {
    const out = [];
    all('link').forEach(l => {
      const o = l.a === pt.id ? get(l.b) : l.b === pt.id ? get(l.a) : null;
      if (o && o.t === 'card' && !isTplCard(o) && !out.includes(o)) out.push(o);
    });
    return out;
  }
  function sceneFromPoint(pt, sc) {
    const linked = cardsIn(sc.id).flatMap(pointScenes);
    let f = linked.length && get(linked[linked.length - 1].frame);
    if (!f) f = all('frame').filter(x => !x.tpl).sort((a, b) => (a.y || 0) - (b.y || 0))[0];
    const text = (platesOf(pt).find(plateFilled) || {}).text || '';
    const c = act(() => {
      if (!f) f = newFrame('', 'Новый эпизод');
      const slot = slotInFrame(f);
      const nc = create({ id: uid('c'), t: 'card', frame: f.id, x: slot.x, y: slot.y, w: CARD_W, title: short(text, 70) || pt.title, act: pt.act || 1 + Math.min(3, Math.floor(phOf(pt) * 4)), status: 'idea', order: [] });
      newPlate(nc, 'gcd');
      create({ id: uid('l'), t: 'link', a: pt.id, b: nc.id, k: 'thread', type: 'ref', label: pt.title });
      return nc;
    });
    setTimeout(() => goPlate(c, 'goal'), 60);
    toast('Сцена появилась в рамке «' + (f.title || 'эпизод') + '» и связана с точкой «' + pt.title + '» нитью. Впишите, чего хочет герой и что ему мешает.');
  }
  function goPlate(c, f) {
    centerOn(c, Math.max(view.z, 0.9)); select(c.id);
    setTimeout(() => focusField(c.id, f || 'text'), 330);
  }

  // ── что доска видит сама ──
  const UNFILM = v => CO.fields.desc && CO.fields.desc.check ? CO.fields.desc.check(v) : '';
  function nobutRuns(cs) {
    const out = new Set();
    let run = [];
    for (let i = 1; i < cs.length; i++) {
      const l = all('link').find(x => x.k === 'scene' && x.a === cs[i - 1].id && x.b === cs[i].id);
      if (l && (l.sense || 'therefore') === 'but') { run = []; continue; }
      run.push(cs[i - 1], cs[i]);
      if (new Set(run).size >= 4) run.forEach(c => out.add(c.id));
    }
    return [...out];
  }
  function findCards(v, s) {
    const pool = s.k === 'scene' ? [s.e] : s.k === 'episode' ? cardsIn(s.e.id).filter(c => !isTplCard(c)) : sceneCards();
    if (v === 'noshift') return pool.filter(c => !c.from && !c.to).map(c => c.id);
    if (v === 'chain') return pool.filter(chainBroken).map(c => c.id);
    if (v === 'nogoal') return pool.filter(c => !platesOf(c).some(p => p.k === 'gcd' && p.goal)).map(c => c.id);
    if (v === 'unfilmable') return pool.flatMap(c => platesOf(c).filter(p => (p.k || 'desc') === 'desc' && UNFILM(p.text)).map(p => p.id));
    if (v === 'nobut') {
      const fs = s.k === 'episode' ? [s.e] : s.k === 'scene' ? [get(s.e.frame)].filter(Boolean) : all('frame').filter(f => !f.tpl);
      return fs.flatMap(f => nobutRuns(cardsIn(f.id).filter(c => !isTplCard(c))));
    }
    return [];
  }
  function showIds(ids, what) {
    if (!ids.length) { toast('Таких мест не нашлось.'); return; }
    sel.clear(); ids.forEach(id => sel.add(id)); changed(true);
    const boxes = ids.map(id => { const e = get(id); return e && e.t === 'plate' && e.card ? get(e.card) : e; }).filter(Boolean);
    const b = bbox(boxes); if (b) fitTo({ x: b.x - 60, y: b.y - 60, w: b.w + 120, h: b.h + 120 }, 1, true);
    toast((what ? what + ': ' : 'Выделено: ') + ids.length);
  }
  function signals(s) {
    const out = [];
    const add = (t, ids, a) => out.push({ t, ids: ids || [], a });
    if (s.k === 'scene') {
      const c = s.e;
      if (isTplCard(c)) { add('Это точка каркаса, а не сцена. Её проверяют вопросами ниже, а сцены из неё — каждую отдельно.'); return out; }
      if (!c.from && !c.to) add('Нет сдвига: не записано, что было и что стало.', [], { a: 'field', f: 'from' });
      else if (c.from && c.to && c.from.trim().toLowerCase() === c.to.trim().toLowerCase()) add('Было и стало совпадают: сцена ничего не меняет?', [], { a: 'field', f: 'to' });
      if (!platesOf(c).some(p => p.k === 'gcd' && p.goal)) add('Не записано, чего герой хочет в сцене.', [], { a: 'gcd' });
      if (!(c.who && c.who.length)) add('Не указано, кто в сцене.', [], { a: 'field', f: 'whoadd' });
      if (chainBroken(c)) add(HINT_TEXT.chain[1], [c.id]);
      const uf = findCards('unfilmable', s); if (uf.length) add('Есть описания, которые не снять («понимает», «чувствует»).', uf);
      platesOf(c).forEach(p => (p.marks || []).forEach(m => { const g = get(m.g); if (g) { const w = gunInfo(g).warn; if (w.length) add('Ружьё «' + (g.name || '…') + '»: ' + w.join(', '), [p.id]); } }));
    } else {
      const pool = s.k === 'episode' ? cardsIn(s.e.id).filter(c => !isTplCard(c)) : sceneCards();
      if (s.k === 'episode' && s.e.tpl) {
        const empty = cardsIn(s.e.id).filter(c => !platesOf(c).some(plateFilled));
        if (empty.length) add('Пустых точек каркаса: ' + empty.length + '.', empty.map(c => c.id));
        return out;
      }
      if (!pool.length) { add(s.k === 'episode' ? 'В эпизоде ещё нет сцен.' : 'На доске ещё нет сцен.'); return out; }
      const ns = findCards('noshift', s); if (ns.length) add('Сцен без сдвига: ' + ns.length + ' из ' + pool.length + '.', ns);
      const ng = findCards('nogoal', s); if (ng.length) add('Сцен, где не записана цель героя: ' + ng.length + '.', ng);
      const ch = findCards('chain', s); if (ch.length) add('Где рвётся цепь причин (нет стрелки от предыдущей сцены): ' + ch.length + '.', ch);
      const nb = findCards('nobut', s); if (nb.length) add('Четыре сцены подряд и больше без «но»: история катится по прямой.', nb);
      const uf = findCards('unfilmable', s); if (uf.length) add('Описаний, которые не снять: ' + uf.length + '.', uf);
      const gw = all('gun').filter(g => gunInfo(g).warn.length && (s.k === 'board' || gunInfo(g).st.some(x => x.card && x.card.frame === s.e.id)));
      if (gw.length) add('Ружей, повторов и фактов с замечаниями: ' + gw.length + ' (' + gw.map(g => TR[kindOf(g)].one + ' «' + (g.name || '…') + '»').join(', ') + ').', [], { a: 'guns', k: kindOf(gw[0]) });
      if (s.k === 'board') { const loose = sceneCards().filter(c => !c.frame); if (loose.length) add('Сцен вне рамок эпизодов: ' + loose.length + '.', loose.map(c => c.id)); }
    }
    return out;
  }

  // ── панель ──
  const CO_TABS = [['path', 'Путь'], ['stuck', 'Застрял'], ['check', 'Проверка']];
  const scopeName = s => s.k === 'scene' ? 'сцена «' + esc(short(s.e.title, 40) || 'без названия') + '»' : s.k === 'episode' ? 'эпизод «' + esc(short(s.e.title, 40) || 'без названия') + '»' : 'вся история';
  function renderCoach() {
    let s = sel.size ? coachScope() : coach.pin && get(coach.pin) ? coachScope(coach.pin) : { k: 'board', e: null };
    if (sel.size) coach.pin = null;
    coach.scope = s;
    const top = side.scrollTop;
    const body = coach.tab === 'path' ? coPath() : coach.tab === 'stuck' ? coStuck(s) : coCheck(s);
    // шапка с вкладками закреплена: при прокрутке длинного списка видно, где вы
    side.innerHTML = '<div class="bd-co-head">' + sideHead('Помощник автора') +
      '<div class="bd-seg bd-co-tabs" role="tablist" aria-label="разделы помощника">' + CO_TABS.map(([k, t]) => '<button type="button" role="tab" data-a="cotab" data-v="' + k + '" aria-selected="' + (coach.tab === k) + '" aria-checked="' + (coach.tab === k) + '">' + t + '</button>').join('') + '</div></div>' +
      (coach.tab !== 'path' ? '<p class="bd-co-scope">Для чего: <b>' + scopeName(s) + '</b>' + (s.k === 'board' ? '<span>Выберите карточку или рамку — советы подстроятся под неё.</span>' : '') + '</p>' : '') +
      '<div class="bd-co-body">' + body + '</div>' +
      '<div class="bd-co-level"><span>Подсказки в полях</span><div class="bd-seg" role="radiogroup" aria-label="подсказки в полях">' +
        [['new', 'я новичок'], ['pro', 'пишу давно']].map(([k, t]) => '<button type="button" role="radio" data-a="colevel" data-v="' + k + '" aria-checked="' + (prefs.level === k) + '">' + t + '</button>').join('') + '</div>' +
        '<small>' + (prefs.level === 'pro' ? 'Вопросы и примеры скрыты, остаются только замечания.' : 'Вопрос и примеры появляются в поле, которое вы заполняете. Освоенные сворачиваются в «?».') + '</small></div>';
    side.scrollTop = top;
    const hd = $('.bd-co-head', side); if (hd) side.style.setProperty('--co-head', hd.offsetHeight + 'px');
  }
  function coPath() {
    const sc = scaffolds()[0];
    const fws = FW_KINDS.map(k => [k, CO.frameworks[k] || {}]);
    if (!sc || coach.pick) {
      return '<p class="bd-side-note">' + (sc ? 'Другой каркас займёт место нынешнего. Написанное в точках переедет в ближайшие по смыслу точки нового — ничего не пропадёт, а смену можно отменить.' :
        'Пройдите от пустой доски до сцен в тексте. Сначала выберите каркас — он появится отдельной рамкой: в каждой точке вопрос и пример. Каркас в текст сценария не попадает, передумать можно в любой момент.') + '</p>' +
        '<div class="bd-co-fws">' + fws.map(([k, f]) => '<button type="button" class="bd-co-fw' + (sc && sc.tpl === k ? ' is-cur' : '') + '" data-a="cofw" data-v="' + k + '"' + (sc && sc.tpl === k ? ' disabled' : '') + '><b>' + esc(f.name || k) + '<small>' + esc(f.short || '') + (sc && sc.tpl === k ? ' · сейчас' : '') + '</small></b><span>' + esc(f.d || '') + '</span></button>').join('') + '</div>' +
        (sc ? '<button type="button" class="bd-btn" data-a="copickno"><span class="bd-t">оставить как есть</span></button>' : '');
    }
    const fw = CO.frameworks[sc.tpl] || {};
    const pts = cardsIn(sc.id), filled = pts.filter(c => platesOf(c).some(plateFilled));
    const nextEmpty = pts.slice().sort((a, b) => phOf(a) - phOf(b)).find(c => !platesOf(c).some(plateFilled));
    const withScene = filled.filter(c => pointScenes(c).length), noScene = filled.slice().sort((a, b) => phOf(a) - phOf(b)).find(c => !pointScenes(c).length);
    const scenes = [...new Set(pts.flatMap(pointScenes))];
    const isReady = c => platesOf(c).some(p => p.k === 'gcd' && p.goal && p.conflict && p.outcome) && c.from && c.to;
    const ready = scenes.filter(isReady), notReady = scenes.find(c => !isReady(c));
    const inText = scenes.filter(c => c.scene && c.scene.sid), notText = scenes.find(c => !(c.scene && c.scene.sid));
    const steps = [
      { t: 'Каркас', done: true, n: fw.name || '', d: '' },
      { t: 'Заполнить точки', done: filled.length === pts.length, n: filled.length + ' из ' + pts.length,
        d: 'В каждой точке — одна-две фразы своими словами. Под названием точки — вопрос и пример. Порядок любой: начните с той, что видите яснее.',
        b: nextEmpty ? ['next', 'к точке «' + short(nextEmpty.title, 28) + '»', nextEmpty.id] : null },
      { t: 'Разложить на сцены', done: filled.length > 0 && withScene.length === filled.length && filled.length === pts.length, n: withScene.length + ' из ' + filled.length + ' точек',
        d: 'Из каждой точки — одна-три сцены. Карточка сцены появится в рамке эпизода и будет связана с точкой нитью.',
        b: noScene ? ['scene', 'сцена из точки «' + short(noScene.title, 24) + '»', noScene.id] : null },
      { t: 'Цель, конфликт, исход, сдвиг', done: scenes.length > 0 && ready.length === scenes.length, n: ready.length + ' из ' + scenes.length + ' сцен',
        d: 'Чего герой хочет, что мешает, чем кончилось, что было и что стало. Без этого сцена — пересказ, а не событие.',
        b: notReady ? ['ready', 'к сцене «' + short(notReady.title, 26) + '»', notReady.id] : null },
      { t: 'Текст сцены', done: scenes.length > 0 && inText.length === scenes.length, n: inText.length + ' из ' + scenes.length,
        d: 'Карточка станет скрытой сценой в тексте эпизода: плашки-описания и реплики — её черновик. Читатели не увидят, пока вы не покажете.',
        b: notText ? ['text', 'сделать сценой «' + short(notText.title, 24) + '»', notText.id] : null }
    ];
    const cur = steps.findIndex(x => !x.done);
    const html = '<p class="bd-co-fwname">Каркас: <b>' + esc(fw.name || '') + '</b><button type="button" class="bd-link" data-a="copick">сменить</button></p>' +
      '<ol class="bd-co-steps">' + steps.map((x, i) => '<li class="' + (x.done ? 'is-done' : i === cur ? 'is-now' : 'is-later') + '"><p class="bd-co-stt"><span>' + esc(x.t) + '</span><small>' + esc(x.n) + '</small></p>' +
        (i === cur ? '<p class="bd-co-std">' + esc(x.d) + '</p>' + (x.b ? '<button type="button" class="bd-pri" data-a="cogo" data-v="' + x.b[0] + '" data-id="' + x.b[2] + '">' + esc(x.b[1]) + '</button>' : '') : '') + '</li>').join('') +
        '<li class="' + (cur < 0 ? 'is-now' : 'is-later') + '"><p class="bd-co-stt"><span>Самопроверка</span></p>' + (cur < 0 ? '<p class="bd-co-std">Каркас пройден: сцены есть, у каждой цель и сдвиг, текст начат. Дальше — проверка вопросами и правка. Подсказки в полях можно убрать: «пишу давно» внизу.</p><button type="button" class="bd-pri" data-a="cotab" data-v="check">открыть проверку</button>' : '') + '</li></ol>';
    return html;
  }
  const scopeIsCard = () => !!(coach.scope && coach.scope.k === 'scene' && coach.scope.e && !isTplCard(coach.scope.e));
  // «добавить вопрос» звучало загадочно: кнопка говорит, что будет — ответить там, где пишете
  function btnLabel(x) {
    if (x.a.a === 'q') return (x.a.items.length > 1 ? 'ответить на вопросы' : 'ответить') + (scopeIsCard() ? ' в карточке' : ' на доске');
    if (x.a.a === 'col') return 'ответить' + (colWhere() || (scopeIsCard() ? ' в карточке' : ' на доске'));
    return x.btn || 'применить';
  }
  const solScore = (pid, i) => { const h = prefs.helped[pid + ':' + i]; return h ? (h.y || 0) - (h.n || 0) : 0; };
  const solsOf = p => p.sol.map((x, i) => [x, i]).sort((a, b) => solScore(p.id, b[1]) - solScore(p.id, a[1]));
  function solHtml(p, x, i) {
    const head = '<li class="bd-co-sol"><p class="bd-co-st">' + esc(x.t) + '</p>' + (x.who ? '<p class="bd-co-who">' + esc(x.who) + '</p>' : '') + '<p class="bd-co-sd">' + esc(x.d) + '</p>';
    if (x.a.a === 'col') return head + '<div class="bd-col" data-p="' + p.id + '" data-i="' + i + '">' + colInner(p, x, i) + '</div></li>';
    return head + solAct(p, x, i) + '</li>';
  }
  function solAct(p, x, i, extra) {
    const ap = coach.applied && coach.applied.p === p.id && coach.applied.i === i;
    return '<div class="bd-co-sa"><button type="button" class="bd-btn" data-a="coact" data-p="' + p.id + '" data-i="' + i + '"' + (x.a.a === 'q' || x.a.a === 'col' ? ' title="' + esc('Положит вопрос ' + (scopeIsCard() ? 'в карточку' : 'на доску') + ' с полем для ответа. Готовый ответ превращается в описание сцены.') + '"' : '') + '><span class="bd-t">' + esc(btnLabel(x)) + '</span></button>' +
      (extra || '') + (ap ? '<span class="bd-co-fb">помогло?<button type="button" class="bd-link" data-a="cohelp" data-v="y">да</button><button type="button" class="bd-link" data-a="cohelp" data-v="n">нет</button></span>' : '') + '</div>';
  }
  // ── Столкновение (Родари, Цвикки, две свои сцены): материал берётся с доски автора, поэтому
  // результат — про его историю, а не про енота и пылесос. Сначала видно, что выпало, потом — вопрос в карточку
  const COL_MODES = [['far', 'с далёким'], ['box', 'ящик'], ['pair', 'две сцены']];
  const RE_IC = '<svg class="bd-col-re" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 5.2A4.1 4.1 0 0 0 2.6 3.4M2 6.8a4.1 4.1 0 0 0 7.4 1.8"/><path d="M2.4 1.2v2.4h2.4M9.6 10.8V8.4H7.2"/></svg>';
  const rnd = a => a[Math.floor(Math.random() * a.length)];
  const cap1 = t => t ? t[0].toUpperCase() + t.slice(1) : t;
  // «ИНТ. ГАРАЖ ТИХОНА СЕМЁНЫЧА — ДЕНЬ» → «ГАРАЖ ТИХОНА СЕМЁНЫЧА»: заглавные — как в сценарии, имена в них не угадать
  function cleanPlace(v) {
    let t = String(v || '').replace(/^\s*(инт|нат)\.?(\s*\/\s*(инт|нат)\.?)?\s*/i, '');
    t = t.split(/\s+[—–-]\s+/)[0];
    const parts = t.split('/').map(x => x.trim()).filter(Boolean);
    t = (parts[parts.length - 1] || '').replace(/\s*\([^)]*\)/g, '').trim();
    return t.length > 42 ? '' : t;
  }
  // имена из текста приходят заглавными («ЕЛЕНА НИКОЛАЕВНА») — в вопросе пишем как в речи; отчества и фамилии — с большой
  function nameCase(t) {
    t = String(t || '').trim();
    if (!t || t !== t.toUpperCase() || !/[А-ЯЁA-Z]/.test(t)) return t;
    return t.toLowerCase().split(/\s+/).map((w, i) => i === 0 || /(вич|вна|ична|ыч|ов|ова|ев|ева|ин|ина|ский|ская)$/.test(w) ? cap1(w) : w).join(' ');
  }
  const colCur = () => coach.scope && coach.scope.k === 'scene' && coach.scope.e && !isTplCard(coach.scope.e) ? get(coach.scope.e.id) : null;
  function colPool(kind) {
    const cur = colCur(), out = [];
    const add = (t, src, mine) => { t = String(t || '').trim(); if (t && !out.some(o => o.t.toLowerCase() === t.toLowerCase())) out.push({ t, src, mine }); };
    const cards = all('card').filter(c => !isTplCard(c));
    if (!kind || kind === 'place') cards.forEach(c => add(cleanPlace(c.place), 'место · ' + (c === cur ? 'эта сцена' : '«' + short(c.title || 'без названия', 24) + '»'), c === cur));
    if (!kind || kind === 'who') cards.forEach(c => (c.who || []).forEach(w => add(nameCase(w), 'герой · ' + (c === cur ? 'эта сцена' : '«' + short(c.title || 'без названия', 24) + '»'), c === cur)));
    if (!kind || kind === 'thing') all('gun').filter(g => kindOf(g) === 'gun').forEach(g => add(g.name, 'ружьё'));
    return out;
  }
  // своё из этой сцены выпадает чаще: вопрос ляжет в неё
  const colPick = (pool, not) => { const p = pool.filter(x => !not || x.t !== not.t); if (!p.length) return null; const mine = p.filter(x => x.mine); return mine.length && Math.random() < 0.6 ? rnd(mine) : rnd(p); };
  const colCards = () => all('card').filter(c => !isTplCard(c));
  function colRoll(m, slot) {
    const c = coach.col && coach.col.m === m ? coach.col : (coach.col = { m, v: 0 });
    if (m === 'far') {
      if (!slot || slot === 'a') c.a = colPick(colPool(), c.a) || { t: rnd(CO.words), src: 'предмет: на доске пока нет мест, героев и ружей' };
      if (!slot || slot === 'b') { let f, n = 0; do f = rnd(CO.far).split('|'); while (c.b && f[0] === c.b.n && ++n < 9); c.b = { t: f[0], loc: f[1], gen: f[2], ins: f[3], src: 'далёкое' }; }
      c.v = 0;
    }
    if (m === 'box') {
      if (!slot || slot === 'who') c.who = colPick(colPool('who'), c.who) || { t: 'главный герой', src: 'имён в «кто» пока нет' };
      if (!slot || slot === 'place') c.place = colPick(colPool('place'), c.place) || { t: rnd(CO.far).split('|')[0], src: 'мест в «где» пока нет' };
      if (!slot || slot === 'thing') c.thing = colPick(colPool('thing'), c.thing) || { t: rnd(CO.words), src: 'ружей пока нет, из запаса' };
    }
    if (m === 'pair') {
      const cs = colCards(), cur = colCur();
      if (cs.length < 2) { c.A = c.B = null; return c; }
      if (!slot) { c.B = cur || rnd(cs); c.A = rnd(cs.filter(x => x !== c.B)); }
      else if (slot === 'A') c.A = rnd(cs.filter(x => x !== c.B && x !== c.A)) || c.A;
      else if (slot === 'B') c.B = rnd(cs.filter(x => x !== c.A && x !== c.B)) || c.B;
      // причина — раньше следствия
      if (orderKey(c.A) > orderKey(c.B)) { const t = c.A; c.A = c.B; c.B = t; }
    }
    return c;
  }
  const colVars = c => [c.a.t + ' ' + c.b.loc, c.a.t + ' вместо ' + c.b.gen, c.a.t + ' ' + c.b.ins].map(cap1);
  const colCardName = x => '«' + short(x.title || 'без названия', 34) + '»';
  function colQs(c) {
    if (c.m === 'far') return [colVars(c)[c.v || 0] + '. Какое событие или деталь это даёт в сцене?'];
    if (c.m === 'box') return [cap1(c.who.t) + ', ' + c.place.t + ' и ' + c.thing.t + ' — в одной сцене. Что случается?'];
    return c.A ? ['Как то, что случилось в ' + colCardName(c.A) + ', могло бы вызвать ' + colCardName(c.B) + '? Что для этого посеять раньше?'] : [];
  }
  // вопрос двух сцен ложится в выбранную карточку, если она в паре, иначе — в следствие
  const colTarget = c => { const cur = colCur(); return c.m === 'pair' ? (c.A && cur && (cur.id === c.A.id || cur.id === c.B.id) ? cur : c.B) : cur; };
  function colWhere() { const c = coach.col; if (!c || c.m !== 'pair' || !c.A) return ''; const t = colTarget(c); return t === colCur() ? ' в карточке' : ' в ' + colCardName(t); }
  function colInner(p, x, i) {
    if (!coach.col || coach.colKey !== p.id + ':' + i) { coach.col = null; coach.colKey = p.id + ':' + i; colRoll(x.a.m || 'far'); }
    const c = coach.col;
    const seg = '<div class="bd-seg bd-seg-wide bd-col-m" role="radiogroup" aria-label="что сталкивать">' + COL_MODES.map(([k, t]) => '<button type="button" role="radio" data-a="colm" data-v="' + k + '" aria-checked="' + (c.m === k) + '">' + t + '</button>').join('') + '</div>';
    // в ящике столбец уже назван — откуда слово, без повтора «герой», «место»
    const chip = (k, lab, w, strip) => { const src = strip ? String(w.src || '').replace(/^(герой|место|ружьё)( · )?/, '') : w.src; return '<button type="button" class="bd-col-w" data-a="colre" data-k="' + k + '" title="выпало другое"><span class="bd-col-l">' + esc(lab) + RE_IC + '</span><span class="bd-col-t">' + esc(w.t) + '</span>' + (src ? '<small>' + esc(src) + '</small>' : '') + '</button>'; };
    let draw = '', again = 'другая пара', ok = true;
    if (c.m === 'far') {
      draw = '<div class="bd-col-row">' + chip('a', 'с доски', c.a) + chip('b', 'из далёкого мира', c.b) + '</div>' +
        '<p class="bd-col-h">Как связать</p><div class="bd-col-vs" role="radiogroup" aria-label="как связать">' + colVars(c).map((t, k) => '<button type="button" role="radio" class="bd-col-v" data-a="colv" data-v="' + k + '" aria-checked="' + ((c.v || 0) === k) + '">' + esc(t) + '</button>').join('') + '</div>';
    } else if (c.m === 'box') {
      again = 'другая тройка';
      draw = '<div class="bd-col-row is-3">' + chip('who', 'герой', c.who, 1) + chip('place', 'место', c.place, 1) + chip('thing', 'предмет', c.thing, 1) + '</div>';
    } else if (c.A) {
      const ep = x => { const f = get(x.frame); return f ? (f.title || 'эпизод') : 'на поле'; };
      draw = '<div class="bd-col-pair">' + chip('A', 'причина', { t: c.A.title || 'без названия', src: ep(c.A) }) + '<span class="bd-col-arr" aria-hidden="true">↓</span>' + chip('B', 'следствие', { t: c.B.title || 'без названия', src: ep(c.B) }) + '</div>';
    } else { ok = false; draw = '<p class="bd-co-sd">Нужны хотя бы две карточки сцен.</p>'; }
    const HINT = { far: 'Слово с вашей доски и слово из далёкого мира, связанные предлогом.', box: 'Герой, место и предмет с вашей доски — то, что вы сами не стали бы сводить в одну сцену.', pair: 'Две ваши сцены, пока ничем не связанные. Как первая могла бы вызвать вторую?' };
    const hint = c.m !== (x.a.m || 'far') ? '<p class="bd-col-hint">' + HINT[c.m] + '</p>' : '';
    return seg + hint + '<div class="bd-col-draw" aria-live="polite">' + draw + '</div>' +
      (ok ? '<p class="bd-col-q">' + esc(colQs(c)[0] || '') + '</p>' + solAct(p, x, i, '<button type="button" class="bd-link" data-a="colre" data-k="">' + again + '</button>') : '');
  }
  function colRedraw(box, focusSel) {
    const p = probById(box.dataset.p), i = +box.dataset.i;
    box.innerHTML = colInner(p, p.sol[i], i);
    const f = focusSel && $(focusSel, box); if (f) f.focus();
  }
  function coStuck(s) {
    const rel = CO.problems.filter(p => p.scope.includes(s.k)), rest = CO.problems.filter(p => !p.scope.includes(s.k));
    // по ходу работы: замысел → сюжет → персонажи → сцена → диалог → смешное → описания → работа над текстом
    const grouped = list => (CO.groups || [['', '']]).map(([g, name]) => {
      const ps = list.filter(p => (p.g || '') === g || (!CO.groups && true));
      return ps.length ? (name ? '<p class="bd-co-g">' + esc(name) + '</p>' : '') + ps.map(item).join('') : '';
    }).join('');
    const item = p => {
      const on = coach.open === p.id;
      return '<section class="bd-co-p' + (on ? ' is-open' : '') + '"><button type="button" class="bd-co-pt" data-a="coprob" data-p="' + p.id + '" aria-expanded="' + on + '">' + esc(p.t) + '</button>' +
        (on ? '<div class="bd-co-pb"><p class="bd-co-why">' + esc(p.why) + '</p><ul class="bd-co-sols">' + solsOf(p).map(([x, i]) => solHtml(p, x, i)).join('') + '</ul></div>' : '') + '</section>';
    };
    return '<p class="bd-side-note">Выберите, что мешает, — появятся способы мастеров. Кнопка у способа делает первый шаг: «ответить» кладёт ' + (scopeIsCard() ? 'в карточку' : 'на доску') + ' вопрос с полем для ответа.</p>' +
      grouped(rel) + (rest.length ? '<p class="bd-pop-h bd-co-more">в другом месте доски: выберите сцену, эпизод или пустое место</p>' + grouped(rest) : '');
  }
  const BOARD_CHK = 'np-board-chk@' + SCOPE;
  function chkOf(s) {
    if (s.e) return s.e.chk || {};
    try { return JSON.parse(localStorage.getItem(BOARD_CHK) || '{}'); } catch (e) { return {}; }
  }
  function coCheck(s) {
    const sig = coach.sigs = signals(s);
    const qs = s.k === 'scene' && isTplCard(s.e) ? [] : CO.checks[s.k] || [];
    const ans = chkOf(s), yes = qs.filter(q => ans[q.id] === 'y').length, done = qs.filter(q => ans[q.id]).length;
    const ANS = [['y', 'да'], ['u', 'не уверен'], ['n', 'нет']];
    return '<p class="bd-pop-h">Что видно на доске</p>' +
      (sig.length ? '<ul class="bd-co-sig">' + sig.map((x, i) => '<li><span>' + esc(x.t) + '</span>' + (x.ids.length || x.a ? '<button type="button" class="bd-link" data-a="cosig" data-i="' + i + '">' + (x.a && x.a.a === 'gcd' ? 'добавить' : x.a && x.a.a === 'field' ? 'заполнить' : x.a && x.a.a === 'guns' ? 'открыть ружья' : 'показать') + '</button>' : '') + '</li>').join('') + '</ul>'
        : '<p class="bd-co-ok">Явных недочётов не видно. Остальное проверьте вопросами.</p>') +
      (qs.length ? '<p class="bd-pop-h">Вопросы к себе <small>' + done + ' из ' + qs.length + (done ? ', «да» — ' + yes : '') + '</small></p><ol class="bd-co-qs">' + qs.map(q => {
        const a = ans[q.id], p = probById(q.no);
        return '<li class="bd-co-q" data-v="' + (a || '') + '"><p>' + esc(q.q) + '</p><div class="bd-seg" role="radiogroup" aria-label="ответ">' +
          ANS.map(([k, t]) => '<button type="button" role="radio" data-a="coans" data-q="' + q.id + '" data-v="' + k + '" aria-checked="' + (a === k) + '">' + t + '</button>').join('') + '</div>' +
          ((a === 'n' || a === 'u') && p ? '<div class="bd-co-qfix"><p class="bd-co-why">' + esc(p.why) + '</p><ul class="bd-co-sols">' + solsOf(p).slice(0, 2).map(([x, i]) => solHtml(p, x, i)).join('') + '</ul><button type="button" class="bd-link" data-a="coprob" data-p="' + p.id + '" data-tab="stuck">все способы: «' + esc(p.t) + '»</button></div>' : '') + '</li>';
      }).join('') + '</ol>' : '');
  }
  function freeNotes(items, s) {
    const r = vp.getBoundingClientRect(), c0 = toWorld(r.left + r.width / 2, r.top + r.height / 2.4);
    const fb = s.k === 'episode' ? boxOf(s.e) : null;
    const x0 = fb ? fb.x + fb.w + 40 : c0.x - 110, y0 = fb ? fb.y : c0.y;
    return items.map((t, i) => create({ id: uid('p'), t: 'plate', card: '', k: 'q', ask: t, text: '', x: Math.round(x0), y: Math.round(y0 + i * 150) }));
  }
  function coAct(a, s) {
    let card = s.k === 'scene' ? get(s.e.id) : null;
    if (a.a === 'q' || a.a === 'col') {
      let items = a.items, into = card;
      if (a.a === 'col') { const c = coach.col; if (!c) return false; items = colQs(c); into = colTarget(c); if (!items.length) return false; }
      coach.lastQ = items.length;
      const made = act(() => into ? items.map(t => newPlate(get(into.id), 'q', { ask: t, text: '' })) : freeNotes(items, s));
      const tgt = into || made[0];
      card = into;
      // курсор — в поле ответа первого вопроса
      setTimeout(() => { centerOn(tgt, Math.max(view.z, 0.85)); const n = nodes.get(made[0].id), f = n && $('[data-f=text]', n); if (f) f.focus(); }, 80);
      toast((items.length > 1 ? 'Вопросы — ' : 'Вопрос — ') + (card ? 'в карточке' : 'на доске') + '. Ответьте под вопросом; готовый ответ можно одним щелчком превратить в описание.');
      return true;
    }
    if (a.a === 'gcd') {
      if (!card || isTplCard(card)) { toast('Выберите карточку сцены — плашка появится в ней.'); return false; }
      const p = act(() => newPlate(get(card.id), 'gcd'));
      setTimeout(() => goPlate(card, 'goal'), 60);
      return !!p;
    }
    if (a.a === 'tpl') {
      if (!card || isTplCard(card)) { toast('Выберите карточку сцены — шаги появятся в ней.'); return false; }
      applyTpl(card, a.v); centerOn(card, Math.max(view.z, 0.85)); return true;
    }
    if (a.a === 'show') { showIds(findCards(a.v, s), { noshift: 'Сцен без сдвига', chain: 'Где рвётся цепь', nogoal: 'Без цели', unfilmable: 'Не снять', nobut: 'Без «но»' }[a.v]); return true; }
    if (a.a === 'guns') { if (a.k && TR[a.k]) trKind = a.k; openSide('guns'); return true; }
    if (a.a === 'path') { coach.tab = 'path'; renderCoach(); return true; }
    if (a.a === 'check') { coach.tab = 'check'; renderCoach(); side.scrollTop = 0; return true; }
    if (a.a === 'field') { if (card) goPlate(card, a.f); return true; }
    return false;
  }
  side.addEventListener('click', e => {
    const b = e.target.closest('[data-a]');
    if (!b || side.dataset.panel !== 'coach') return;
    const a = b.dataset.a, s = coach.scope || { k: 'board' };
    if (a === 'colm' || a === 'colre') {
      const box = b.closest('.bd-col'); if (!box) return;
      if (a === 'colm') { if (coach.col.m !== b.dataset.v) { coach.col = { m: b.dataset.v, v: 0 }; colRoll(b.dataset.v); } colRedraw(box, '[data-a=colm][data-v="' + b.dataset.v + '"]'); }
      else { colRoll(coach.col.m, b.dataset.k); colRedraw(box, '[data-a=colre][data-k="' + b.dataset.k + '"]'); }
      return;
    }
    if (a === 'colv') { coach.col.v = +b.dataset.v; const box = b.closest('.bd-col'); colRedraw(box, '[data-a=colv][data-v="' + b.dataset.v + '"]'); return; }
    if (a === 'cotab') { coach.tab = b.dataset.v; coach.applied = null; renderCoach(); side.scrollTop = 0; }
    if (a === 'colevel') { prefs.level = b.dataset.v; savePrefs(); changed(true); renderCoach(); }
    if (a === 'coprob') { const id = b.dataset.p; if (b.dataset.tab) { coach.tab = 'stuck'; coach.open = id; } else coach.open = coach.open === id ? '' : id; coach.applied = null; renderCoach(); const sec = $('.bd-co-p.is-open', side); if (sec) sec.scrollIntoView({ block: 'start', behavior: reduce() ? 'auto' : 'smooth' }); }
    if (a === 'coact') { const p = probById(b.dataset.p), i = +b.dataset.i; if (p && coAct(p.sol[i].a, s)) { if (!['path', 'guns', 'check'].includes(p.sol[i].a.a)) { coach.applied = { p: p.id, i }; renderCoach(); } } }
    if (a === 'cohelp' && coach.applied) { const k = coach.applied.p + ':' + coach.applied.i, h = prefs.helped[k] = prefs.helped[k] || {}; h[b.dataset.v] = (h[b.dataset.v] || 0) + 1; savePrefs(); coach.applied = null; renderCoach(); toast(b.dataset.v === 'y' ? 'Этот способ будет выше в списке.' : 'Попробуйте следующий способ — они разные.'); }
    if (a === 'copick') { coach.pick = true; renderCoach(); }
    if (a === 'copickno') { coach.pick = false; renderCoach(); }
    if (a === 'cofw') { const old = scaffolds()[0]; coach.pick = false; buildFramework(b.dataset.v, old || null); if (old) toast('Каркас сменён, написанное перенесено.', () => undo()); renderCoach(); }
    if (a === 'cogo') {
      const el = get(b.dataset.id), sc = scaffolds()[0];
      if (!el) return;
      if (b.dataset.v === 'next') goPlate(el, 'text');
      if (b.dataset.v === 'scene' && sc) sceneFromPoint(el, sc);
      if (b.dataset.v === 'ready') { const g = platesOf(el).find(p => p.k === 'gcd'); goPlate(el, !g || !g.goal ? 'goal' : !g.conflict ? 'conflict' : !g.outcome ? 'outcome' : !el.from ? 'from' : 'to'); }
      if (b.dataset.v === 'text') makeScene(el);
    }
    if (a === 'cosig') {
      const x = coach.sigs[+b.dataset.i];
      if (!x) return;
      if (x.a) coAct(x.a, s); else showIds(x.ids);
    }
    if (a === 'coans') {
      const q = b.dataset.q, cur = chkOf(s), v = cur[q] === b.dataset.v ? '' : b.dataset.v;
      const nx = Object.assign({}, cur); if (v) nx[q] = v; else delete nx[q];
      if (s.e) act(() => patch(s.e.id, { chk: nx })); else { try { localStorage.setItem(BOARD_CHK, JSON.stringify(nx)); } catch (err) {} }
      coach.applied = null; renderCoach();
    }
  });

  // ── подсказки в полях ──
  let tipF = null, tipEx = false, tipUsed = false, tipOpen = false;
  function tipKey(f) {
    const host = f.closest('[data-id]'), e = host && get(host.dataset.id);
    if (!e) return null;
    const k = f.dataset.f;
    if (e.t === 'card') return isTplCard(e) ? null : k === 'whoadd' ? 'who' : ['title', 'place', 'from', 'to'].includes(k) ? k : null;
    if (e.t === 'plate') {
      const c = e.card && get(e.card);
      if (c && isTplCard(c)) return null;
      if (['goal', 'conflict', 'outcome'].includes(k)) return k;
      if (k === 'ask') return 'q';
      if (k === 'text') return e.k === 'line' ? 'line' : e.k === 'q' ? (e.ask != null ? 'qa' : 'q') : (e.k || 'desc') === 'desc' ? 'desc' : null;
    }
    return null;
  }
  let tipFilled = false;
  function tipShow(f) {
    // поле уже заполнено (разложенная сцена, своя давняя запись) — подсказка свёрнута в «?»: вопрос нужен пустому полю
    if (tipF !== f) { tipEx = false; tipUsed = false; tipOpen = false; tipFilled = !!f.textContent.trim(); }
    tipF = f; tipDraw();
  }
  function tipDraw() {
    const f = tipF;
    if (!f || !f.isConnected || !isOpen()) { tipHide(); return; }
    const key = tipKey(f), d = key && CO.fields[key];
    if (!d) { tipHide(); return; }
    const e = get(f.closest('[data-id]').dataset.id);
    const warn = d.check ? d.check(f.textContent, Object.assign({}, e, { [f.dataset.f]: f.textContent })) : '';
    const pro = prefs.level === 'pro', faded = ((prefs.tipN[key] || 0) >= 3 || tipFilled) && !tipOpen;
    let h = '';
    if (!pro) {
      if (faded) h += '<button type="button" class="bd-tip-more" data-t="open" aria-label="подсказка к полю" title="подсказка к полю">?</button>';
      else h += '<p class="bd-tip-q">' + esc(d.q) + '</p>' + (d.ex && d.ex.length ? (tipEx ? '<ul class="bd-tip-ex">' + d.ex.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '') + '<button type="button" class="bd-tip-b" data-t="ex">' + (tipEx ? 'скрыть примеры' : 'примеры') + '</button>' : '');
    }
    if (warn) h += '<p class="bd-tip-w">' + esc(warn) + '</p>';
    if (!h) { tipHide(true); return; }
    if (tipEl.innerHTML !== h) tipEl.innerHTML = h;
    tipEl.classList.toggle('is-mini', !!faded && !warn && !pro);
    const was = tipEl.hidden;
    tipEl.hidden = false;
    tipPlace();
    if (was && !reduce()) { tipEl.classList.remove('is-in'); void tipEl.offsetWidth; tipEl.classList.add('is-in'); }
  }
  function tipPlace() {
    if (!tipF || !tipF.isConnected) return;
    const r = tipF.getBoundingClientRect(), pr = root.getBoundingClientRect(), vr = vp.getBoundingClientRect();
    if (r.bottom < vr.top || r.top > vr.bottom) { tipEl.style.visibility = 'hidden'; return; }
    tipEl.style.visibility = '';
    const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    // сбоку от карточки, чтобы не закрывать её кнопки; нет места справа — слева, нет и там — под полем
    const card = tipF.closest('.bd-card, .bd-plate') || tipF, cr = card.getBoundingClientRect();
    let x = cr.right - pr.left + 10, y = r.top - pr.top - 4;
    // не на соседнюю карточку: на телефоне и издалека промежуток между карточками уже кнопки
    const clash = xx => [...nodes.values()].some(n => n !== card && n.isConnected && n.classList && n.classList.contains('bd-card') && (q => q.width && pr.left + xx < q.right + 4 && pr.left + xx + w > q.left - 4 && pr.top + y < q.bottom && pr.top + y + h > q.top)(n.getBoundingClientRect()));
    const mini = tipEl.classList.contains('is-mini');
    if (x + w > pr.width - 10 || (mini && clash(x))) x = cr.left - pr.left - w - 10;
    if (mini && (x < 10 || clash(x))) { // свёрнутый «?» — на правом краю карточки у своего поля, наполовину на поле доски
      tipEl.style.left = Math.round(cr.right - pr.left - w / 2) + 'px'; tipEl.style.top = Math.round(r.top - pr.top + (r.height - h) / 2) + 'px'; return;
    }
    if (x < 10) { x = Math.min(pr.width - w - 10, Math.max(10, r.left - pr.left)); y = r.bottom - pr.top + 8; if (y + h > pr.height - 10) y = Math.max(vr.top - pr.top + 6, r.top - pr.top - h - 8); }
    y = Math.min(y, pr.height - h - 10);
    tipEl.style.left = x + 'px'; tipEl.style.top = y + 'px';
  }
  function tipHide(keep) { tipEl.hidden = true; if (!keep) tipF = null; }
  tipEl.addEventListener('pointerdown', e => e.preventDefault()); // фокус остаётся в поле
  tipEl.addEventListener('click', e => {
    const b = e.target.closest('[data-t]');
    if (!b) return;
    if (b.dataset.t === 'ex') { tipEx = !tipEx; tipUsed = true; }
    if (b.dataset.t === 'open') { tipOpen = true; tipUsed = true; }
    tipDraw();
  });
  layer.addEventListener('focusin', e => { const f = e.target.closest('[data-f]'); if (f) tipShow(f); });
  layer.addEventListener('focusout', e => {
    const f = e.target.closest('[data-f]');
    if (!f) return;
    // освоенное поле: заполнено без подглядывания в примеры — в следующий раз подсказка свернётся
    const key = tipKey(f);
    if (key && f.textContent.trim() && !tipUsed && prefs.level !== 'pro') { prefs.tipN[key] = (prefs.tipN[key] || 0) + 1; savePrefs(); }
    setTimeout(() => { const a = document.activeElement; if (!a || !a.closest || !a.closest('.bd-layer [data-f]')) tipHide(); }, 0);
  });
  layer.addEventListener('input', e => { const f = e.target.closest('[data-f]'); if (f && f === tipF) tipDraw(); });

  // ── Экспорт ──────────────────────────────────────────────
  async function exportImage(kind, pdf) {
    const target = kind === 'frame' && [...sel].map(get).find(e => e && e.t === 'frame') ? [[...sel].map(get).find(e => e && e.t === 'frame')] : kind === 'view' ? null : [...all('frame'), ...all('card'), ...all('plate').filter(p => !p.card)];
    let b;
    if (target) { b = bbox(target); if (!b) { toast('На доске пока пусто'); return; } b = { x: b.x - 40, y: b.y - 40, w: b.w + 80, h: b.h + 80 }; }
    else { const r = vp.getBoundingClientRect(); b = { x: -view.x / view.z, y: -view.y / view.z, w: r.width / view.z, h: r.height / view.z }; }
    if (!window.htmlToImage) { toast('Экспорт не загрузился — обновите страницу'); return; }
    setStatus('собираю картинку…', 'wait');
    const pr = Math.max(0.4, Math.min(2, Math.sqrt(36e6 / (b.w * b.h))));
    const bg = getComputedStyle(vp).backgroundColor;
    vp.classList.add('is-export');
    try {
      const url = await htmlToImage.toPng(world, { width: b.w, height: b.h, pixelRatio: pr, backgroundColor: bg, style: { transform: 'translate(' + (-b.x) + 'px,' + (-b.y) + 'px)', transformOrigin: '0 0' }, filter: n => !(n.classList && (n.classList.contains('bd-cursors') || n.classList.contains('bd-dot'))) });
      if (pdf) {
        let pv = document.getElementById('bd-print');
        if (!pv) { pv = document.createElement('div'); pv.id = 'bd-print'; document.body.appendChild(pv); }
        pv.innerHTML = '<img alt="доска сценария" src="' + url + '">';
        document.documentElement.classList.add('bd-printing');
        await new Promise(r => { const im = pv.querySelector('img'); if (im.complete) r(); else im.onload = r; });
        window.print();
        setTimeout(() => document.documentElement.classList.remove('bd-printing'), 500);
      } else {
        const a = document.createElement('a');
        a.href = url; a.download = 'доска — ' + (document.title || 'сценарий').replace(/[\\/:*?"<>|]/g, '') + '.png';
        document.body.appendChild(a); a.click(); a.remove();
      }
      setStatus('готово', 'ok');
    } catch (e) { console.error(e); toast('Не получилось собрать картинку'); setStatus('', ''); }
    finally { vp.classList.remove('is-export'); }
  }
  // список эпизодов доски: перейти к любому (свёрнутый — развернётся), свернуть или развернуть все
  function epMenu(el) {
    const fs = framesSorted();
    if (!fs.length) { toast('На доске пока нет эпизодов'); return; }
    const items = [{ h: 'эпизоды на доске' }, ...fs.map(f => { const n = cardsIn(f.id).length; return { m: 'go:' + f.id, t: (f.title || 'без названия') + (f.fold ? ' · свёрнут' : ''), d: n + ' ' + plural(n, 'сцена', 'сцены', 'сцен') }; })];
    if (fs.length > 1) items.push('-', { m: 'fold:1', t: 'свернуть все' }, { m: 'fold:0', t: 'развернуть все' });
    pop(el, menu(items), b => {
      hidePop();
      const [k, v] = b.dataset.m.split(':');
      if (k === 'go') { const f = get(v); if (!f) return; if (f.fold) foldFrame(f, false); setTimeout(() => showFrame(get(f.id), true), f.fold ? 460 : 0); }
      // по одной, снизу вверх: каждая рамка сдвигает только тех, кто ниже, — сдвиги не складываются вкривь
      if (k === 'fold') { const on = v === '1'; framesSorted().slice().reverse().forEach(f => { foldFrame(get(f.id), on); render(); }); setTimeout(() => fitTo(bbox([...all('frame'), ...all('card').filter(c => !folded(c))]), 1, true), 90); }
    });
  }
  function moreMenu(el) {
    const fsel = [...sel].map(get).some(e => e && e.t === 'frame');
    pop(el, menu([{ h: 'экспорт' }, { m: 'png:all', t: 'вся доска — картинка' }, { m: 'png:view', t: 'что на экране — картинка' }, fsel ? { m: 'png:frame', t: 'выбранная рамка — картинка' } : null, { m: 'pdf:all', t: 'вся доска — PDF' }, '-',
      { h: 'комментарии' }, { m: 'cmts', t: 'все комментарии', d: 'список веток: открытые и решённые' }, { m: 'cmdone', t: 'показывать решённые на доске', on: !!prefs.cmDone }, '-',
      { m: 'versions', t: 'версии доски', d: 'вернуть доску, какой она была раньше' }, { m: 'ai', t: 'нейросеть на доске', d: 'выдать ключ, чтобы нейросеть читала и правила доску' }, { m: 'help', t: 'как устроена доска' }].filter(Boolean)), b => {
      hidePop();
      const [k, v] = b.dataset.m.split(':');
      if (k === 'png') exportImage(v, false);
      if (k === 'pdf') exportImage(v, true);
      if (k === 'versions' || k === 'ai' || k === 'help') openSide(k);
      if (k === 'cmts') openSide('cmts');
      if (k === 'cmdone') { prefs.cmDone = !prefs.cmDone; savePrefs(); renderPins(); toast(prefs.cmDone ? 'Решённые комментарии видны — серыми флажками' : 'Решённые комментарии спрятаны'); }
    });
  }

  // ── Подсказка с «Отменить» (общая с черновиками) ─────────
  function toast(msg, fn, label) { if (window.DraftUI) DraftUI.toast(msg, fn || null, label); }

  // ── Ввод текста в карточках ──────────────────────────────
  layer.addEventListener('input', e => {
    const f = e.target.closest('[data-f]'), host = e.target.closest('[data-id]');
    if (!f || !host) return;
    const k = f.dataset.f;
    let v = f.textContent;
    if (k === 'whoadd') { if (v.includes(',')) commitWho(f); return; }
    patch(host.dataset.id, { [k]: v });
  });
  function commitWho(f) {
    const c = get(f.closest('[data-id]').dataset.id), names = f.textContent.split(',').map(x => x.trim()).filter(Boolean);
    f.textContent = '';
    if (!c || !names.length) return;
    const who = (c.who || []).slice();
    names.forEach(nm => { if (!who.some(w => w.toLowerCase() === nm.toLowerCase())) who.push(nm); });
    act(() => patch(c.id, { who }));
  }
  layer.addEventListener('focusout', e => { const f = e.target.closest && e.target.closest('[data-f=whoadd]'); if (f && f.textContent.trim()) commitWho(f); });
  layer.addEventListener('paste', e => {
    if (!e.target.closest('[data-f]')) return;
    e.preventDefault();
    const t = (e.clipboardData || window.clipboardData).getData('text/plain');
    document.execCommand('insertText', false, t);
  });
  layer.addEventListener('keydown', e => {
    const f = e.target.closest('[data-f]');
    if (!f) return;
    if (f.dataset.f === 'whoadd') {
      if (e.key === 'Enter') { e.preventDefault(); commitWho(f); return; }
      if (e.key === 'Backspace' && !f.textContent) { const c = get(f.closest('[data-id]').dataset.id); if (c && (c.who || []).length) { e.preventDefault(); act(() => patch(c.id, { who: c.who.slice(0, -1) })); } return; }
      if (e.key === 'Escape') { f.textContent = ''; f.blur(); e.stopPropagation(); return; }
    }
    if (e.key === 'Escape') { f.blur(); e.stopPropagation(); }
    if (e.key === 'Enter' && !e.shiftKey && f.tagName === 'SPAN') { e.preventDefault(); f.blur(); }
  });

  // ── Надписи, картинки, листы ─────────────────────────────
  // Как в Miro: надпись ставится в любое место поля, картинка — сама по себе или в лист, лист —
  // столбик из заголовков, подзаголовков, текста и картинок (картинки можно ставить рядом). Текст
  // правится с начертанием, цветом и размером. От любого блока тянется связь к любому другому.
  const BLK = { text: 1, img: 1, box: 1 };
  const isBlk = e => !!(e && BLK[e.t]);
  // какие элементы хранит скрипт доски: старый скрипт новых не знает и молча их выбросит
  let srvTypes = null;
  const newOk = () => !!(srvTypes && srvTypes.has('cmt'));
  function needScript() {
    if (newOk()) return false;
    toast(srvTypes ? 'Надписи, картинки, листы и комментарии заработают после обновления скрипта доски: Code.gs → «Начать развёртывание» → «Управление» → новая версия.' : 'Доска ещё не связалась с сервером — подождите пару секунд');
    return true;
  }
  const RT_SIZES = [12, 14, 16, 20, 24, 32, 40, 48, 64, 80, 96, 128];
  const RT_COLORS = [['', 'как текст'], ['#9a9282', 'серый'], ['#d4af37', 'золотой'], ['#d0574a', 'красный'], ['#c9785a', 'рыжий'], ['#8fb070', 'зелёный'], ['#6fa8a0', 'бирюзовый'], ['#7f9cc9', 'синий'], ['#a58fd0', 'фиолетовый']];
  const BX_KINDS = { h: 'заголовок', sub: 'подзаголовок', p: 'текст' };

  // ── чистка размеченного текста: только начертание, цвет, размер, ссылки (и картинки в комментариях)
  const RT_TAG = { B: 'b', STRONG: 'b', I: 'i', EM: 'i', U: 'u', S: 's', STRIKE: 's', DEL: 's', BR: 'br', DIV: 'div', P: 'div', H1: 'div', H2: 'div', H3: 'div', H4: 'div', H5: 'div', H6: 'div', BLOCKQUOTE: 'div', PRE: 'div', LI: 'div', TR: 'div', SPAN: 'span', FONT: 'span', A: 'a', IMG: 'img' };
  const RT_COL = /^(#[0-9a-f]{3,8}|rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*(,\s*[\d.]+\s*)?\))$/i;
  const FONT_PX = { 1: 10, 2: 13, 3: 16, 4: 18, 5: 24, 6: 32, 7: 48 };
  function cleanRich(html, opt) {
    const doc = new DOMParser().parseFromString('<body>' + String(html || '') + '</body>', 'text/html');
    const out = document.createElement('div');
    const walk = (src, dst) => [...src.childNodes].forEach(n => {
      if (n.nodeType === 3) { dst.appendChild(document.createTextNode(n.nodeValue)); return; }
      if (n.nodeType !== 1) return;
      const tag = RT_TAG[n.tagName];
      if (!tag) { if (!/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|TEMPLATE|SVG|MATH|HEAD|TITLE|META|LINK)$/.test(n.tagName)) walk(n, dst); return; }
      if (tag === 'br') { dst.appendChild(document.createElement('br')); return; }
      if (tag === 'img') {
        const src0 = String(n.getAttribute('src') || '');
        if (!(opt && opt.img) || !/^https:\/\//i.test(src0)) return;
        const im = document.createElement('img'); im.src = src0; im.alt = String(n.getAttribute('alt') || '').slice(0, 200); im.loading = 'lazy';
        dst.appendChild(im); return;
      }
      if (tag === 'a') {
        const href = String(n.getAttribute('href') || '');
        if (!/^https?:\/\//i.test(href)) { walk(n, dst); return; }
        const a = document.createElement('a'); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer';
        walk(n, a); dst.appendChild(a); return;
      }
      // Google Документы оборачивают весь фрагмент в <b style="font-weight:normal"> — это не жирный
      if (tag === 'b' && /^(normal|[1-5]00)$/.test((n.style && n.style.fontWeight) || '')) { walk(n, dst); return; }
      let el = document.createElement(tag), inner = el;
      // цвет и размер, повешенные на любой тег (браузер ставит их и на <b>), — отдельным span снаружи
      if (opt && opt.paste && n.style) { if (n.style.color && greyish(n.style.color)) n.style.color = ''; n.style.fontSize = ''; n.removeAttribute('size'); if (greyish(n.getAttribute('color') || '')) n.removeAttribute('color'); }
      if (tag !== 'span' && tag !== 'div' && n.style && (n.style.color || n.style.fontSize)) {
        const sp = document.createElement('span');
        if (n.style.color && RT_COL.test(n.style.color.trim())) sp.style.color = n.style.color.trim();
        if (/px$/.test(n.style.fontSize || '')) { const v = parseFloat(n.style.fontSize); if (v >= 6 && v <= 400) sp.style.fontSize = Math.round(v) + 'px'; }
        if (sp.getAttribute('style')) { sp.appendChild(el); dst.appendChild(sp); walk(n, el); return; }
      }
      if (tag === 'span' || tag === 'div') {
        const st = n.style || {}, col = (st.color || n.getAttribute('color') || '').trim();
        let fs = parseFloat(st.fontSize) || 0;
        if (!fs && n.tagName === 'FONT' && n.getAttribute('size')) fs = FONT_PX[n.getAttribute('size')] || 0;
        if (/px$/.test(st.fontSize || '') || n.tagName === 'FONT') { if (fs >= 6 && fs <= 400) el.style.fontSize = Math.round(fs) + 'px'; }
        if (col && RT_COL.test(col)) el.style.color = col;
        // начертание, заданное стилем, — тегами (так его потом можно снять кнопкой)
        const wrap = t => { const w = document.createElement(t); inner.appendChild(w); inner = w; };
        if (/^(bold|[6-9]00)$/.test(st.fontWeight || '')) wrap('b');
        if (st.fontStyle === 'italic') wrap('i');
        if (/underline/.test(st.textDecoration || st.textDecorationLine || '')) wrap('u');
        if (/line-through/.test(st.textDecoration || st.textDecorationLine || '')) wrap('s');
        if (tag === 'span' && !el.getAttribute('style') && inner === el) { walk(n, dst); return; } // пустой span не нужен
      }
      walk(n, inner);
      dst.appendChild(el);
    });
    walk(doc.body, out);
    let h = out.innerHTML.replace(/(<br>\s*){3,}/g, '<br><br>');
    // в одной строке данных — не больше 7500 знаков: если разметка не влезла, остаётся чистый текст
    if (h.length > 7500) h = esc(out.textContent.slice(0, 7000)).replace(/\n/g, '<br>');
    return h;
  }
  // серый, чёрный, белый — цвет «по умолчанию» чужого редактора; на доске он только мешает (чёрный не виден на тёмной)
  function greyish(c) {
    const m = String(c || '').match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/) || (/^#([0-9a-f]{6})$/i.test(c) ? [0, parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)] : /^#([0-9a-f]{3})$/i.test(c) ? [0, ...c.slice(1).split('').map(x => parseInt(x + x, 16))] : null);
    if (!m) return /^(black|white|gray|grey|windowtext|inherit|initial)$/i.test(String(c).trim());
    const r = +m[1], g = +m[2], b = +m[3];
    return Math.max(r, g, b) - Math.min(r, g, b) < 28;
  }
  // адреса в тексте — ссылками (в уже экранированной строке)
  const URL_RE = /\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)\]»]/g;
  const linkify = t => String(t).replace(URL_RE, u => '<a href="' + u + '">' + u + '</a>');
  // то же для готовой разметки: только текст вне ссылок
  function linkifyNodes(root0) {
    const tw = document.createTreeWalker(root0, NodeFilter.SHOW_TEXT), list = [];
    while (tw.nextNode()) { const t = tw.currentNode; if (!t.parentElement.closest('a') && URL_RE.test(t.nodeValue)) list.push(t); URL_RE.lastIndex = 0; }
    list.forEach(t => { const sp = document.createElement('span'); sp.innerHTML = linkify(esc(t.nodeValue)); t.replaceWith(...sp.childNodes); });
  }
  const richText = html => { const d = document.createElement('div'); d.innerHTML = html || ''; return d.textContent || ''; };
  function setRich(el, html) {
    if (!el || document.activeElement === el) return;
    const h = cleanRich(html, { img: el.dataset.img === '1' });
    if (el.dataset.h !== h) { el.innerHTML = h; el.dataset.h = h; }
  }

  // ── узлы блоков
  function blkNode(e) {
    let n = nodes.get(e.id);
    if (!n || n.dataset.t !== e.t) {
      if (n) n.remove();
      n = document.createElement('div');
      n.className = 'bd-blk k-' + e.t;
      n.dataset.id = e.id; n.dataset.t = e.t; n.dataset.fresh = '1';
      if (e.t === 'text') n.innerHTML = '<div class="bd-rt bd-txt" data-rt="html" contenteditable="true" spellcheck="true" role="textbox" aria-multiline="true" aria-label="надпись" data-ph="Надпись"></div>';
      else if (e.t === 'img') n.innerHTML = '<img class="bd-img" alt="" draggable="false" decoding="async">';
      else n.innerHTML = '<div class="bd-bx"></div><div class="bd-bx-add" role="group" aria-label="добавить в лист">' +
        Object.keys(BX_KINDS).map(k => '<button type="button" data-a="bxadd" data-k="' + k + '">+ ' + BX_KINDS[k] + '</button>').join('') +
        '<button type="button" data-a="bxadd" data-k="img">+ картинка</button></div>';
      n.insertAdjacentHTML('beforeend', '<span class="bd-dot" data-dot title="потяните, чтобы связать" aria-hidden="true"></span><span class="bd-bres" data-bres title="тяните — шире или уже" aria-hidden="true"></span>');
      layer.appendChild(n);
      nodes.set(e.id, n);
    }
    n.style.left = (e.x || 0) + 'px'; n.style.top = (e.y || 0) + 'px';
    if (e.t === 'text') {
      n.style.width = e.w ? e.w + 'px' : '';
      n.classList.toggle('is-auto', !e.w);
      const t = $('.bd-txt', n);
      t.style.fontSize = (e.fs || 24) + 'px'; t.style.color = e.co || ''; t.style.textAlign = e.al || '';
      setRich(t, e.html);
    } else if (e.t === 'img') {
      n.style.width = (e.w || 320) + 'px';
      const im = $('.bd-img', n);
      im.style.aspectRatio = e.ar ? String(1 / e.ar) : '';
      if (e.src && im.getAttribute('src') !== e.src) im.src = e.src;
      im.alt = e.alt || '';
    } else {
      n.style.width = (e.w || 380) + 'px';
      renderBox(n, e);
    }
    n.classList.toggle('is-sel', sel.has(e.id));
    n.classList.toggle('is-hit', hits.has(e.id));
    return n;
  }
  const bxItemHtml = b => b.k === 'img'
    ? '<figure class="bd-bx-i k-img" data-bid="' + b.id + '"><img alt="" draggable="false" decoding="async"><span class="bd-bx-grip" data-bgrip title="тяните, чтобы переставить" aria-hidden="true">' + I.grip + '</span><button type="button" class="bd-ico bd-bx-m" data-a="bxmenu" aria-label="картинка: действия">' + I.more + '</button></figure>'
    : '<div class="bd-bx-i k-' + b.k + '" data-bid="' + b.id + '"><span class="bd-bx-grip" data-bgrip title="тяните, чтобы переставить" aria-hidden="true">' + I.grip + '</span><div class="bd-rt" data-rt="b" contenteditable="true" spellcheck="true" role="textbox" aria-label="' + BX_KINDS[b.k] + '" data-ph="' + (b.k === 'h' ? 'Заголовок' : b.k === 'sub' ? 'Подзаголовок' : 'Текст') + '"></div><button type="button" class="bd-ico bd-bx-m" data-a="bxmenu" aria-label="' + BX_KINDS[b.k] + ': действия">' + I.more + '</button></div>';
  function renderBox(n, e) {
    const list = $('.bd-bx', n), items = e.blocks || [];
    const sig = items.map(b => b.id + ':' + b.k + (b.row ? 'r' : '')).join('|');
    if (list.dataset.sig !== sig) {
      const old = new Map($$('[data-bid]', list).map(x => [x.dataset.bid, x]));
      const frag = document.createDocumentFragment();
      let row = null, prevImg = false;
      items.forEach(b => {
        let el = old.get(b.id);
        if (!el || !el.classList.contains('k-' + b.k)) { const t = document.createElement('div'); t.innerHTML = bxItemHtml(b); el = t.firstChild; }
        if (b.k === 'img') {
          // картинки подряд с пометкой «рядом» — в одну строку, высоты выравниваются по пропорциям
          if (!(b.row && prevImg && row)) { row = document.createElement('div'); row.className = 'bd-bx-row'; frag.appendChild(row); }
          row.appendChild(el); prevImg = true;
        } else { frag.appendChild(el); row = null; prevImg = false; }
      });
      list.textContent = '';
      list.appendChild(frag);
      list.dataset.sig = sig;
    }
    items.forEach(b => {
      const el = $('[data-bid="' + b.id + '"]', list);
      if (!el) return;
      if (b.k === 'img') {
        const im = $('img', el);
        if (b.src && im.getAttribute('src') !== b.src) im.src = b.src;
        im.style.aspectRatio = b.ar ? String(1 / b.ar) : '';
        el.style.flexGrow = String(b.ar ? 1 / b.ar : 1);
      } else setRich($('.bd-rt', el), b.html);
    });
    n.classList.toggle('is-empty', !items.length);
  }

  // ── создание
  const textSizeHere = () => { const want = 22 / Math.max(view.z, 0.05); return RT_SIZES.reduce((a, b) => Math.abs(b - want) < Math.abs(a - want) ? b : a, 24); };
  function newText(x, y, html) {
    if (needScript()) return null;
    // пустые надписи, из которых ушли, не копятся
    const t = act(() => {
      all('text').forEach(o => { const on = nodes.get(o.id); if (!richText(o.html).trim() && !(on && on.contains(document.activeElement))) remove(o.id); });
      return create({ id: uid('t'), t: 'text', x: Math.round(x), y: Math.round(y), html: html || '', fs: textSizeHere() });
    });
    // курсор — сразу, в этом же обработчике: иначе следующие буквы успевают сработать как клавиши доски
    render();
    editRich($('.bd-txt', nodes.get(t.id)), true);
    return t;
  }
  function newBox(x, y) {
    if (needScript()) return null;
    const k = Math.max(1, Math.min(4, 1 / Math.max(view.z, 0.25)));
    const b = act(() => create({ id: uid('x'), t: 'box', x: Math.round(x), y: Math.round(y), w: Math.round(380 * k), blocks: [{ id: uid('b'), k: 'h', html: '' }, { id: uid('b'), k: 'p', html: '' }] }));
    render();
    const n = nodes.get(b.id), r = n && $('.bd-rt', n); if (r) editRich(r, true);
    return b;
  }
  // правка размеченного текста: фокус и курсор (в конец или в точку щелчка)
  function editRich(el, end, cx, cy) {
    if (!el) return;
    // править то, что на экране мельче 11 пикселей, нельзя глазами — камера подъезжает до читаемого
    const fs = parseFloat(getComputedStyle(el).fontSize) || 16, host = el.closest('[data-id]');
    if (fs * view.z < 11 && host && get(host.dataset.id)) { centerOn(get(host.dataset.id), Math.min(2.5, 16 / fs)); cx = null; }
    el.focus();
    const sl = getSelection(), rng = cx != null && document.caretRangeFromPoint ? document.caretRangeFromPoint(cx, cy) : null;
    sl.removeAllRanges();
    if (rng && el.contains(rng.startContainer)) sl.addRange(rng);
    else { const r = document.createRange(); r.selectNodeContents(el); if (end) r.collapse(false); sl.addRange(r); }
    placeFbar();
  }
  function saveRich(el) {
    const host = el.closest('[data-id]'), e = host && get(host.dataset.id);
    if (!e) return;
    const html = cleanRich(el.innerHTML);
    el.dataset.h = html;
    if (e.t === 'text') { if (html !== (e.html || '')) patch(e.id, { html }); return; }
    if (e.t === 'box') {
      const bid = el.closest('[data-bid]').dataset.bid;
      const blocks = (e.blocks || []).map(b => b.id === bid ? Object.assign({}, b, { html }) : b);
      if (JSON.stringify(blocks) !== JSON.stringify(e.blocks || [])) patch(e.id, { blocks });
    }
  }
  layer.addEventListener('input', e => { const r = e.target.closest && e.target.closest('[data-rt]'); if (r) saveRich(r); });
  // пустая надпись, которую покинули, исчезает (как в Miro)
  layer.addEventListener('focusout', e => {
    const r = e.target.closest && e.target.closest('.bd-txt');
    setTimeout(placeFbar, 0);
    if (!r) return;
    const host = r.closest('[data-id]'), t = host && get(host.dataset.id);
    if (t && t.t === 'text' && !richText(t.html).trim() && !$('img', r)) act(() => remove(t.id));
  });
  layer.addEventListener('focusin', e => { if (e.target.closest && e.target.closest('[data-rt]')) placeFbar(); });
  document.addEventListener('selectionchange', () => { if (isOpen() && document.activeElement && document.activeElement.closest && document.activeElement.closest('#board [data-rt]')) fbarState(); });
  layer.addEventListener('keydown', e => {
    const r = e.target.closest && e.target.closest('[data-rt]');
    if (!r) return;
    if (e.key === 'Escape') { e.stopPropagation(); r.blur(); const h = r.closest('[data-id]'); if (h) select(h.dataset.id); return; }
    // в листе Enter в конце заголовка — следующий кусок текстом
    if (e.key === 'Enter' && !e.shiftKey && r.dataset.rt === 'b') {
      const it = r.closest('[data-bid]'), box = get(r.closest('[data-id]').dataset.id);
      const bi = (box.blocks || []).findIndex(b => b.id === it.dataset.bid), cur = box.blocks[bi];
      if (cur && cur.k !== 'p') {
        e.preventDefault();
        saveRich(r);
        // дальше уже пустой текст — в него; нет — новый
        const nx = box.blocks[bi + 1];
        if (nx && nx.k === 'p' && !richText(nx.html).trim()) { editRich($('[data-bid="' + nx.id + '"] .bd-rt', nodes.get(box.id)), true); return; }
        const nb = { id: uid('b'), k: 'p', html: '' }, blocks = get(box.id).blocks.slice(); blocks.splice(bi + 1, 0, nb);
        act(() => patch(box.id, { blocks }));
        setTimeout(() => editRich($('[data-bid="' + nb.id + '"] .bd-rt', nodes.get(box.id)), true), 30);
      }
    }
    // стереть пустой кусок листа — Backspace в начале
    if (e.key === 'Backspace' && r.dataset.rt === 'b' && !r.textContent && !$('img', r)) {
      const it = r.closest('[data-bid]'), box = get(r.closest('[data-id]').dataset.id), bi = (box.blocks || []).findIndex(b => b.id === it.dataset.bid);
      if (box.blocks.length > 1) {
        e.preventDefault();
        const prev = box.blocks.slice(0, bi).reverse().find(b => b.k !== 'img');
        act(() => patch(box.id, { blocks: box.blocks.filter(b => b.id !== it.dataset.bid) }));
        if (prev) setTimeout(() => editRich($('[data-bid="' + prev.id + '"] .bd-rt', nodes.get(box.id)), true), 30);
      }
    }
  }, true);
  // вставка в надпись: картинка — картинкой (в лист — следующим куском, на поле — рядом), разметка — чищеной
  layer.addEventListener('paste', e => {
    const r = e.target.closest && e.target.closest('[data-rt]');
    if (!r) return;
    const cd = e.clipboardData || window.clipboardData;
    const files = [...(cd.files || [])].filter(f => /^image\//.test(f.type));
    e.preventDefault();
    if (files.length) {
      const host = get(r.closest('[data-id]').dataset.id);
      if (host.t === 'box') addBoxImages(host, files, r.closest('[data-bid]').dataset.bid);
      else { const b = boxOf(host); addImages(files, { x: b.x + b.w + 40, y: b.y }); }
      return;
    }
    const h = cd.getData('text/html');
    if (h) document.execCommand('insertHTML', false, cleanRich(h, { paste: true }));
    else document.execCommand('insertText', false, cd.getData('text/plain'));
  });

  // ── картинки: уменьшить, если огромная, и положить на Диск
  function imgSize(src) {
    return new Promise(res => { const im = new Image(); im.onload = () => res({ w: im.naturalWidth, h: im.naturalHeight }); im.onerror = () => res(null); im.src = src; });
  }
  async function upImage(file) {
    const local = URL.createObjectURL(file);
    try {
      const sz = await imgSize(local);
      if (!sz) throw new Error('not image');
      let input = file;
      // больше 2 МБ или 2400 точек по стороне — ужимаем до 2400 (гифку не трогаем: потеряет движение)
      if (!/gif/.test(file.type) && (file.size > 2e6 || Math.max(sz.w, sz.h) > 2400)) { const d = await urlToDataUrl(local, 2400); if (d) input = d; }
      const r = await driveImage(input, file.name || 'картинка');
      return r && r.url ? { src: r.url, ar: sz.h / sz.w, w: sz.w } : null;
    } catch (e) { return null; } finally { URL.revokeObjectURL(local); }
  }
  // временная картинка на месте будущей, пока грузится
  function upGhost(x, y, w) {
    const g = document.createElement('div'); g.className = 'bd-upghost'; g.style.left = x + 'px'; g.style.top = y + 'px'; g.style.width = w + 'px';
    g.innerHTML = '<span>загружаю картинку…</span>'; guideEl.appendChild(g); return g;
  }
  // свободное место рядом с точкой: не на карточках, блоках и рамках — по спирали от точки
  function findFree(x, y, w, h) {
    const rs = [...all('frame'), ...all('card').filter(c => !folded(c)), ...[...els.values()].filter(e => isBlk(e) || (e.t === 'plate' && !e.card))].map(e => boxOf(e)).filter(Boolean);
    const pad = Math.max(64, 40 / Math.max(view.z, 0.2)), hit = (a, b) => a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;
    const step = 60 / Math.max(view.z, 0.2);
    for (let r = 0; r < 40; r++) {
      for (let k = 0; k < Math.max(1, r * 8); k++) {
        const ang = r ? k / (r * 8) * Math.PI * 2 : 0, cand = { x: x + Math.cos(ang) * r * step, y: y + Math.sin(ang) * r * step, w, h };
        if (!rs.some(b => hit(cand, b))) return { x: Math.round(cand.x), y: Math.round(cand.y) };
      }
    }
    return { x: Math.round(x), y: Math.round(y) };
  }
  // картинки пачкой — сеткой у точки броска (на свободном месте), все выбраны: можно сразу двигать вместе
  async function addImages(files, at, free) {
    if (needScript()) return;
    files = [...files].filter(f => /^image\//.test(f.type)).slice(0, 24);
    if (!files.length) return;
    const k = Math.max(1, 1 / Math.max(view.z, 0.2)), cw = Math.round(320 * k), gap = Math.round(24 * k);
    const cols = Math.ceil(Math.sqrt(files.length)), rows = Math.ceil(files.length / cols);
    const o = free ? findFree(at.x, at.y, cols * (cw + gap), rows * (cw * 0.75 + gap)) : at;
    const ghosts = files.map((f, i) => upGhost(o.x + (i % cols) * (cw + gap), o.y + Math.floor(i / cols) * (cw * 0.75 + gap), cw));
    const got = await Promise.all(files.map(upImage));
    ghosts.forEach(g => g.remove());
    const ok0 = got.map((r, i) => r ? { r, f: files[i] } : null).filter(Boolean);
    if (ok0.length < files.length) toast((files.length - ok0.length) + ' ' + plural(files.length - ok0.length, 'картинка не загрузилась', 'картинки не загрузились', 'картинок не загрузились') + ' — проверьте связь');
    if (!ok0.length) return;
    // строки сетки — по самой высокой картинке в строке, чтобы ничего не наезжало
    const wOf = r => ok0.length === 1 ? Math.round(Math.min(r.w, 480 * k)) : cw;
    let o2 = o;
    if (free) { // настоящие размеры известны только после загрузки — место ищем ещё раз
      let W = 0, H = 0;
      for (let rI = 0; rI * cols < ok0.length; rI++) { const row = ok0.slice(rI * cols, rI * cols + cols); W = Math.max(W, row.reduce((s, { r }) => s + wOf(r) + gap, -gap)); H += Math.max(...row.map(({ r }) => wOf(r) * r.ar)) + (rI ? gap : 0); }
      o2 = findFree(o.x, o.y, W, H);
    }
    const made = act(() => {
      const out = []; let y = o2.y;
      for (let rI = 0; rI * cols < ok0.length; rI++) {
        const row = ok0.slice(rI * cols, rI * cols + cols);
        let x = o2.x, rowH = 0;
        row.forEach(({ r, f }) => {
          const w = wOf(r);
          out.push(create({ id: uid('i'), t: 'img', x: Math.round(x), y: Math.round(y), w, src: r.src, ar: Math.round(r.ar * 1e4) / 1e4, alt: (f.name || '').replace(/\.\w+$/, '').slice(0, 120) }));
          x += w + gap; rowH = Math.max(rowH, w * r.ar);
        });
        y += rowH + gap;
      }
      return out;
    });
    sel.clear(); made.forEach(m => sel.add(m.id)); changed(true);
    requestAnimationFrame(() => showIfHidden(made));
  }
  // новое легло за край экрана (свободное место нашлось в стороне) — камера показывает его, масштаб тот же
  function showIfHidden(list) {
    const b = bbox(list.map(x => get(x.id)).filter(Boolean));
    if (!b) return;
    const r = vp.getBoundingClientRect(), sx = view.x + b.x * view.z, sy = view.y + b.y * view.z, sw = b.w * view.z, sh = b.h * view.z;
    if (sx >= 0 && sy >= 0 && sx + sw <= r.width && sy + sh <= r.height) return;
    if (sw > r.width - 80 || sh > r.height - 80) fitTo(b, view.z, true);
    else moveView({ z: view.z, x: r.width / 2 - (b.x + b.w / 2) * view.z, y: r.height / 2 - (b.y + b.h / 2) * view.z }, true);
  }
  async function addBoxImages(box, files, afterBid) {
    if (needScript()) return;
    files = [...files].filter(f => /^image\//.test(f.type)).slice(0, 12);
    if (!files.length) return;
    toast(files.length > 1 ? 'Загружаю картинки: ' + files.length : 'Загружаю картинку…');
    const got = (await Promise.all(files.map(upImage))).filter(Boolean);
    const cur = get(box.id);
    if (!cur || !got.length) { if (!got.length) toast('Картинка не загрузилась — проверьте связь'); return; }
    const blocks = (cur.blocks || []).slice();
    let i = afterBid ? blocks.findIndex(b => b.id === afterBid) + 1 : blocks.length;
    if (i <= 0) i = blocks.length;
    // несколько картинок сразу — одной строкой
    got.forEach((r, j) => blocks.splice(i + j, 0, { id: uid('b'), k: 'img', src: r.src, ar: Math.round(r.ar * 1e4) / 1e4, row: j > 0 ? 1 : 0 }));
    act(() => patch(cur.id, { blocks }));
  }
  // поле выбора файлов — в документе (иначе Safari и некоторые браузеры окно не открывают)
  function pickFiles(cb) {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true; inp.hidden = true;
    inp.addEventListener('change', () => { if (inp.files.length) cb(inp.files); inp.remove(); });
    inp.addEventListener('cancel', () => inp.remove());
    root.appendChild(inp);
    inp.click();
  }
  // файлы, перетащенные на доску: на лист — в лист, на поле — картинками
  vp.addEventListener('dragover', e => { if ([...(e.dataTransfer.types || [])].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
  vp.addEventListener('drop', e => {
    const fs = [...(e.dataTransfer.files || [])].filter(f => /^image\//.test(f.type));
    if (!fs.length) return;
    e.preventDefault();
    const bn = e.target.closest && e.target.closest('.bd-blk.k-box');
    if (bn) { const it = e.target.closest('[data-bid]'); addBoxImages(get(bn.dataset.id), fs, it && it.dataset.bid); return; }
    addImages(fs, toWorld(e.clientX, e.clientY), fs.length > 1);
  });
  // вставка, когда ничего не правят: картинка — картинкой у курсора, текст — надписью
  document.addEventListener('paste', e => {
    if (!isOpen()) return;
    const t = e.target, typing = t && t.closest && t.closest('input, textarea, [contenteditable=true], [contenteditable=plaintext-only]');
    if (typing) return;
    const cd = e.clipboardData;
    if (!cd) return;
    const fs = [...(cd.files || [])].filter(f => /^image\//.test(f.type));
    const at = cursor.on ? { x: cursor.x, y: cursor.y } : (() => { const r = vp.getBoundingClientRect(); return toWorld(r.left + r.width / 2, r.top + r.height / 2.4); })();
    if (fs.length) { e.preventDefault(); addImages(fs, at, true); return; }
    const txt = (cd.getData('text/plain') || '').trim();
    if (txt && newOk()) { e.preventDefault(); const h = cd.getData('text/html'); const el = newText(at.x, at.y, h ? cleanRich(h, { paste: true }) : linkify(esc(txt)).replace(/\n/g, '<br>')); if (el) select(el.id); }
  });

  // ── лист: меню куска, перестановка, добавление
  function bxMenu(box, bid, btn) {
    const bl = box.blocks || [], i = bl.findIndex(b => b.id === bid), b = bl[i];
    if (!b) return;
    const prevImg = i > 0 && bl[i - 1].k === 'img';
    const items = b.k === 'img'
      ? [...(prevImg ? [{ m: 'row', t: b.row ? 'на отдельную строку' : 'рядом с предыдущей картинкой', on: !!b.row }] : []), { m: 'open', t: 'открыть в полный размер' }, { m: 'swap', t: 'заменить картинку' }]
      : Object.keys(BX_KINDS).map(k => ({ m: 'k:' + k, t: BX_KINDS[k], on: b.k === k }));
    items.push('-', { m: 'up', t: 'выше' }, { m: 'down', t: 'ниже' }, '-', { m: 'del', t: 'убрать из листа', danger: true });
    pop(btn, menu(items), m => {
      hidePop();
      const v = m.dataset.m, cur = get(box.id), list = (cur.blocks || []).slice(), j = list.findIndex(x => x.id === bid);
      if (j < 0) return;
      if (v.startsWith('k:')) list[j] = Object.assign({}, list[j], { k: v.slice(2) });
      if (v === 'row') list[j] = Object.assign({}, list[j], { row: list[j].row ? 0 : 1 });
      if (v === 'up' && j > 0) list.splice(j - 1, 0, list.splice(j, 1)[0]);
      if (v === 'down' && j < list.length - 1) list.splice(j + 1, 0, list.splice(j, 1)[0]);
      if (v === 'del') list.splice(j, 1);
      if (v === 'open') { window.open(list[j].src, '_blank', 'noopener'); return; }
      if (v === 'swap') { pickFiles(fs => upImage(fs[0]).then(r => { if (!r) { toast('Картинка не загрузилась'); return; } const c2 = get(box.id); act(() => patch(box.id, { blocks: (c2.blocks || []).map(x => x.id === bid ? Object.assign({}, x, { src: r.src, ar: Math.round(r.ar * 1e4) / 1e4 }) : x) })); })); return; }
      act(() => patch(box.id, { blocks: list }));
    });
  }
  function bxAdd(box, k) {
    if (k === 'img') { pickFiles(fs => addBoxImages(box, fs)); return; }
    const nb = { id: uid('b'), k, html: '' };
    act(() => patch(box.id, { blocks: (get(box.id).blocks || []).concat(nb) }));
    setTimeout(() => editRich($('[data-bid="' + nb.id + '"] .bd-rt', nodes.get(box.id)), true), 30);
  }

  // ── панель начертания: над надписью или куском листа, который правят, и над выбранной надписью
  const fbar = document.createElement('div');
  fbar.className = 'bd-fbar'; fbar.hidden = true; fbar.setAttribute('role', 'toolbar'); fbar.setAttribute('aria-label', 'начертание, цвет и размер');
  root.appendChild(fbar);
  const FB_I = {
    b: '<b>Ж</b>', i: '<i>К</i>', u: '<u>Ч</u>', s: '<s>З</s>',
    al: v => '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="' + ({ left: 'M2.5 4h11M2.5 8h7M2.5 12h9', center: 'M2.5 4h11M4.5 8h7M3.5 12h9', right: 'M2.5 4h11M6.5 8h7M4.5 12h9' }[v]) + '" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" fill="none"/></svg>'
  };
  function fbarCtx() {
    const ae = document.activeElement, r = ae && ae.closest && ae.closest('#board .bd-layer [data-rt]');
    if (r) { const host = get(r.closest('[data-id]').dataset.id); return host ? { edit: r, e: host, bid: r.dataset.rt === 'b' ? r.closest('[data-bid]').dataset.bid : '' } : null; }
    const one = sel.size === 1 ? get([...sel][0]) : null;
    if (one && one.t === 'text' && !drag) return { e: one };
    return null;
  }
  function placeFbar() {
    const c = fbarCtx();
    if (!c || (view.z < 0.1 && !c.edit)) { fbar.hidden = true; return; }
    const n = nodes.get(c.e.id);
    if (!n) { fbar.hidden = true; return; }
    const sig = (c.edit ? 'E' : 'S') + c.e.t + (c.bid ? (c.e.blocks || []).find(b => b.id === c.bid).k : '');
    if (fbar.dataset.sig !== sig) {
      const kinds = c.bid ? '<span class="bd-fb-g">' + Object.keys(BX_KINDS).map(k => '<button type="button" data-fb="kind" data-v="' + k + '">' + BX_KINDS[k] + '</button>').join('') + '</span>' : '';
      const marks = '<span class="bd-fb-g">' + ['b', 'i', 'u', 's'].map(k => '<button type="button" class="bd-fb-ico" data-fb="' + k + '" aria-pressed="false" title="' + { b: 'жирный (Ctrl+B)', i: 'курсив (Ctrl+I)', u: 'подчёркнутый (Ctrl+U)', s: 'зачёркнутый' }[k] + '">' + FB_I[k] + '</button>').join('') + '</span>';
      const size = '<span class="bd-fb-g"><button type="button" class="bd-fb-size" data-fb="size" title="размер" aria-haspopup="menu"><span class="bd-fb-sz">24</span><svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="m2.5 4 2.5 2.5L7.5 4" fill="none" stroke="currentColor" stroke-width="1.3"/></svg></button>' +
        '<button type="button" class="bd-fb-col" data-fb="color" title="цвет" aria-haspopup="menu"><i></i></button></span>';
      const al = c.e.t === 'text' ? '<span class="bd-fb-g">' + ['left', 'center', 'right'].map(v => '<button type="button" class="bd-fb-ico" data-fb="al" data-v="' + v + '" aria-pressed="false" title="' + { left: 'по левому краю', center: 'по центру', right: 'по правому краю' }[v] + '">' + FB_I.al(v) + '</button>').join('') + '</span>' : '';
      fbar.innerHTML = kinds + marks + size + al;
      fbar.dataset.sig = sig;
    }
    fbar.hidden = false;
    fbarState(c);
    // над всем листом, а не над куском — иначе панель закрывает соседние куски; блок за экраном — панели нет
    const pr = root.getBoundingClientRect(), r = n.getBoundingClientRect(), vr = vp.getBoundingClientRect();
    if (r.bottom < vr.top || r.top > vr.bottom || r.right < vr.left || r.left > vr.right) { fbar.hidden = true; return; }
    const w = fbar.offsetWidth, h = fbar.offsetHeight;
    const x = Math.min(pr.width - w - 8, Math.max(8, r.left + r.width / 2 - w / 2 - pr.left));
    let y = r.top - pr.top - h - 10;
    if (y < vr.top - pr.top + 6) { y = r.bottom - pr.top + 10; if (y + h > vr.bottom - pr.top - 6) y = vr.top - pr.top + 6; } // высокий лист — панель у верхнего края экрана
    fbar.style.left = x + 'px'; fbar.style.top = y + 'px';
  }
  function fbarState(c) {
    c = c || fbarCtx();
    if (!c || fbar.hidden) return;
    const q = k => { try { return document.queryCommandState(k); } catch (e) { return false; } };
    const on = c.edit ? { b: q('bold'), i: q('italic'), u: q('underline'), s: q('strikeThrough') } : {};
    $$('[data-fb]', fbar).forEach(b => {
      const k = b.dataset.fb;
      if (on[k] != null) b.setAttribute('aria-pressed', String(on[k]));
      if (k === 'al') b.setAttribute('aria-pressed', String((c.e.al || 'left') === b.dataset.v));
      if (k === 'kind') { const cur = (c.e.blocks || []).find(x => x.id === c.bid); b.setAttribute('aria-pressed', String(!!cur && cur.k === b.dataset.v)); }
    });
    // размер и цвет — у текста под курсором, а если не правят — у всей надписи
    let fs = c.e.fs || 24, col = c.e.co || '';
    if (c.edit) {
      const s = getSelection(), nd = s.rangeCount ? s.getRangeAt(0).startContainer : null, el = nd && (nd.nodeType === 1 ? nd : nd.parentElement);
      if (el && c.edit.contains(el)) { const cs = getComputedStyle(el); fs = Math.round(parseFloat(cs.fontSize)); col = cs.color; }
    }
    const sz = $('.bd-fb-sz', fbar); if (sz) sz.textContent = fs;
    const ci = $('.bd-fb-col i', fbar); if (ci) ci.style.background = col || 'var(--bd-ink)';
  }
  fbar.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); }); // фокус остаётся в тексте
  // команда к выделенному тексту; если не правят — ко всей надписи
  function richCmd(c, fn) {
    if (c.edit) { fn(c.edit); saveRich(c.edit); fbarState(c); return; }
    const t = $('.bd-txt', nodes.get(c.e.id));
    t.focus();
    const sl = getSelection(), r = document.createRange(); r.selectNodeContents(t); sl.removeAllRanges(); sl.addRange(r);
    fn(t); saveRich(t); sl.removeAllRanges(); t.blur(); select(c.e.id);
  }
  function wrapFont(el, styleFn) {
    // размер и «цвет как у текста» — через метку size=7: браузер сам режет выделение по границам тегов
    document.execCommand('styleWithCSS', false, false);
    document.execCommand('fontSize', false, '7');
    $$('font[size="7"]', el).forEach(f => { const s = document.createElement('span'); styleFn(s); while (f.firstChild) s.appendChild(f.firstChild); f.replaceWith(s); });
  }
  fbar.addEventListener('click', e => {
    const b = e.target.closest('[data-fb]'), c = fbarCtx();
    if (!b || !c) return;
    const k = b.dataset.fb;
    if (k === 'b' || k === 'i' || k === 'u' || k === 's') {
      richCmd(c, () => { document.execCommand('styleWithCSS', false, false); document.execCommand({ b: 'bold', i: 'italic', u: 'underline', s: 'strikeThrough' }[k]); });
      return;
    }
    if (k === 'al') { act(() => patch(c.e.id, { al: b.dataset.v === 'left' ? '' : b.dataset.v })); setTimeout(placeFbar, 0); return; }
    if (k === 'kind') {
      saveRich(c.edit);
      act(() => patch(c.e.id, { blocks: (get(c.e.id).blocks || []).map(x => x.id === c.bid ? Object.assign({}, x, { k: b.dataset.v }) : x) }));
      setTimeout(() => { const r = $('[data-bid="' + c.bid + '"] .bd-rt', nodes.get(c.e.id)); if (r) editRich(r, true); }, 30);
      return;
    }
    if (k === 'size') {
      const cur = +$('.bd-fb-sz', fbar).textContent;
      pop(b, '<div class="bd-fb-sizes" role="menu">' + RT_SIZES.map(v => '<button type="button" role="menuitemradio" aria-checked="' + (v === cur) + '" data-v="' + v + '" style="font-size:' + Math.min(v, 22) + 'px">' + v + '</button>').join('') + '</div>', bb => {
        hidePop();
        const px = +bb.dataset.v;
        if (!c.edit && c.e.t === 'text') { act(() => patch(c.e.id, { fs: px, html: cleanRich(String(get(c.e.id).html || '').replace(/font-size:\s*[\d.]+px;?/g, '')) })); return; }
        if (c.edit) { c.edit.focus(); richCmd(c, el => wrapFont(el, s => { s.style.fontSize = px + 'px'; })); }
      }, { noFocus: true });
      return;
    }
    if (k === 'color') {
      pop(b, '<div class="bd-fb-cols" role="menu">' + RT_COLORS.map(([v, t]) => '<button type="button" role="menuitem" data-v="' + v + '" title="' + t + '" aria-label="' + t + '"><i style="background:' + (v || 'var(--bd-ink)') + '"></i></button>').join('') + '</div>', bb => {
        hidePop();
        const v = bb.dataset.v;
        if (!c.edit && c.e.t === 'text') { act(() => patch(c.e.id, { co: v, html: cleanRich(String(get(c.e.id).html || '').replace(/(^|[;"\s])color:\s*[^;"]+;?/g, '$1')) })); return; }
        if (c.edit) {
          c.edit.focus();
          if (v) richCmd(c, () => { document.execCommand('styleWithCSS', false, true); document.execCommand('foreColor', false, v); document.execCommand('styleWithCSS', false, false); });
          else richCmd(c, el => { const sl = getSelection(); $$('[style]', el).forEach(x => { if (sl.containsNode(x, true)) x.style.color = ''; }); }); // «как текст» — снять цвет у выделенного
        }
      }, { noFocus: true });
    }
  });

  // ── Комментарии ──────────────────────────────────────────
  // Синие флажки поверх доски, всегда одного размера на экране. Издалека — число сообщений (близкие
  // сливаются в один флажок с суммой, щелчок — приблизиться), вблизи — инициалы того, кто начал ветку.
  // Флажок привязан к блоку, на котором его поставили, и ездит вместе с ним. Ветка: ответы, «решено».
  const ME = (() => { try { let k = localStorage.getItem('np-board-me'); if (!k) { k = uid('me'); localStorage.setItem('np-board-me', k); } return k; } catch (e) { return sid; } })();
  const cmRoots = () => all('cmt').filter(c => !c.re && c.html != null);
  const cmReplies = id => all('cmt').filter(c => c.re === id).sort((a, b) => (a.at || 0) - (b.at || 0));
  const initials = nm => (String(nm || '').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('') || '?').toUpperCase();
  const personCol = nm => colorOf('cm:' + String(nm || '').toLowerCase());
  const av = nm => '<span class="bd-av" style="--pc:' + personCol(nm) + '" aria-hidden="true">' + esc(initials(nm)) + '</span>';
  function ago(t) {
    const s = (Date.now() - (t || 0)) / 1000;
    if (s < 60) return 'только что';
    if (s < 3600) return Math.floor(s / 60) + ' мин назад';
    if (s < 86400) return Math.floor(s / 3600) + ' ч назад';
    const d = new Date(t);
    return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) + (Date.now() - t > 300 * 864e5 ? ' ' + d.getFullYear() : '');
  }
  function videoEmbed(url) {
    const yt = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/);
    if (yt) return 'https://www.youtube-nocookie.com/embed/' + yt[1];
    const vm = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
    if (vm) return 'https://player.vimeo.com/video/' + vm[1];
    const rt = url.match(/rutube\.ru\/(?:video|play\/embed)\/([\w]+)/);
    if (rt) return 'https://rutube.ru/play/embed/' + rt[1];
    return null;
  }
  // текст сообщения: ссылки на видео — проигрывателем под текстом
  function msgHtml(html) {
    const d = document.createElement('div');
    d.innerHTML = cleanRich(html, { img: true });
    linkifyNodes(d);
    $$('a', d).forEach(a => { a.target = '_blank'; a.rel = 'noopener noreferrer'; });
    const h = d.innerHTML;
    const vids = [...new Set($$('a', d).map(a => videoEmbed(a.href)).filter(Boolean))];
    return h + vids.map(v => '<div class="bd-cm-vid"><iframe src="' + esc(v) + '" loading="lazy" allow="fullscreen; picture-in-picture; encrypted-media" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" title="видео"></iframe></div>').join('');
  }
  let cmMode = false, cmOpen = '', cmDraft = null;
  function setCmMode(on) {
    if (on && needScript()) on = false;
    cmMode = on;
    const b = $('[data-a=cmmode]', root); if (b) b.setAttribute('aria-pressed', String(on));
    vp.classList.toggle('is-commenting', on);
    const h = $('.bd-cmhint', root); if (h) h.hidden = !on;
    if (on && linkMode) setLinkMode(false);
  }
  // где флажок: у блока — от его левого верхнего угла, без блока — где поставили
  function cmPoint(c) {
    const t = c.on && get(c.on);
    if (t) {
      if (folded(t) || (t.t === 'plate' && t.card && folded(get(t.card)))) return null;
      const n = nodes.get(t.id);
      if (n && n.isConnected && (n.offsetWidth || n.offsetHeight)) { const b = boxOf(t); if (b) return { x: b.x + (c.dx || 0), y: b.y + (c.dy || 0) }; }
    }
    return { x: c.x || 0, y: c.y || 0 };
  }
  const pinsEl = document.createElement('div');
  pinsEl.className = 'bd-pins';
  vp.appendChild(pinsEl);
  const PIN = 30;
  function renderPins() {
    if (!isOpen()) return;
    const near = view.z >= 0.45, pts = [];
    cmRoots().forEach(c => {
      if (c.done && !prefs.cmDone && c.id !== cmOpen) return;
      const p = cmPoint(c);
      if (!p) return;
      pts.push({ id: c.id, c, sx: view.x + p.x * view.z, sy: view.y + p.y * view.z, n: 1 + cmReplies(c.id).length, wx: p.x, wy: p.y });
    });
    if (cmDraft) { const p = cmPoint(cmDraft); if (p) pts.push({ id: '_draft', draft: true, sx: view.x + p.x * view.z, sy: view.y + p.y * view.z, n: 0, wx: p.x, wy: p.y }); }
    // близкие флажки сливаются (открытый и новый — никогда)
    const cl = [];
    pts.forEach(p => {
      const solo = p.draft || p.id === cmOpen;
      // сливаются флажки ближе полутора своих размеров; общий встаёт в средней точке
      const k = !solo && cl.find(q => !q.solo && Math.hypot(q.cx - p.sx, q.cy - p.sy) < PIN * 1.5);
      if (k) { k.items.push(p); k.cx = k.items.reduce((a, q) => a + q.sx, 0) / k.items.length; k.cy = k.items.reduce((a, q) => a + q.sy, 0) / k.items.length; k.sx = k.cx; k.sy = k.cy; }
      else cl.push({ items: [p], sx: p.sx, sy: p.sy, cx: p.sx, cy: p.sy, solo });
    });
    const vr = vp.getBoundingClientRect();
    let h = '';
    cl.forEach(q => {
      if (q.sx < -PIN || q.sy < -PIN || q.sx > vr.width + PIN || q.sy > vr.height + PIN * 2) return;
      const one = q.items.length === 1 ? q.items[0] : null, sum = q.items.reduce((a, p) => a + p.n, 0);
      const st = 'transform:translate(' + Math.round(q.sx) + 'px,' + Math.round(q.sy - PIN) + 'px)';
      if (one && one.draft) { h += '<span class="bd-pin is-draft" style="' + st + '" aria-hidden="true">' + av(myName()) + '</span>'; return; }
      if (one) {
        const c = one.c, cls = 'bd-pin' + (c.done ? ' is-done' : '') + (c.id === cmOpen ? ' is-open' : '') + (near ? ' is-near' : '');
        const lbl = 'комментарий ' + (c.by || '') + ': ' + richText(c.html).slice(0, 60) + (one.n > 1 ? ' — сообщений: ' + one.n : '');
        h += '<button type="button" class="' + cls + '" data-pin="' + c.id + '" style="' + st + '" aria-label="' + esc(lbl) + '" title="' + esc(lbl) + '">' +
          (near ? av(c.by) + (one.n > 1 ? '<span class="bd-pin-n">' + one.n + '</span>' : '') : '<span class="bd-pin-c">' + one.n + '</span>') + '</button>';
      } else {
        h += '<button type="button" class="bd-pin is-many" data-pins="' + q.items.map(p => p.id).join(',') + '" style="' + st + '" aria-label="комментариев здесь: ' + q.items.length + ', сообщений: ' + sum + ' — приблизить" title="комментариев: ' + q.items.length + ' — щёлкните, чтобы приблизить"><span class="bd-pin-c">' + sum + '</span></button>';
      }
    });
    if (pinsEl.dataset.h !== h) { pinsEl.innerHTML = h; pinsEl.dataset.h = h; }
    const n = cmRoots().filter(c => !c.done).length, cb = $('[data-a=cmmode] .bd-cm-n', root);
    if (cb) { cb.hidden = !n; cb.textContent = n; }
  }
  // флажки: щелчок — открыть ветку, тянуть — переставить (на другой блок или на поле)
  let pinDrag = null;
  pinsEl.addEventListener('pointerdown', e => {
    const b = e.target.closest('.bd-pin');
    if (!b) return;
    e.stopPropagation(); e.preventDefault();
    if (b.dataset.pins) {
      const ps = b.dataset.pins.split(',').map(id => cmPoint(get(id))).filter(Boolean);
      const bb = { x: Math.min(...ps.map(p => p.x)), y: Math.min(...ps.map(p => p.y)), w: 0, h: 0 };
      bb.w = Math.max(...ps.map(p => p.x)) - bb.x; bb.h = Math.max(...ps.map(p => p.y)) - bb.y;
      const r = vp.getBoundingClientRect(), z = Math.min(1, Math.max(view.z * 2.5, Math.min((r.width - 240) / Math.max(bb.w, 1), (r.height - 240) / Math.max(bb.h, 1))));
      moveView({ z, x: r.width / 2 - (bb.x + bb.w / 2) * z, y: r.height / 2 - (bb.y + bb.h / 2) * z }, true);
      return;
    }
    if (!b.dataset.pin) return;
    pinDrag = { id: b.dataset.pin, el: b, sx: e.clientX, sy: e.clientY, moved: false };
    b.setPointerCapture(e.pointerId);
  });
  pinsEl.addEventListener('pointermove', e => {
    if (!pinDrag) return;
    if (!pinDrag.moved && Math.hypot(e.clientX - pinDrag.sx, e.clientY - pinDrag.sy) < 4) return;
    pinDrag.moved = true;
    const r = vp.getBoundingClientRect();
    pinDrag.el.style.transform = 'translate(' + Math.round(e.clientX - r.left) + 'px,' + Math.round(e.clientY - r.top - PIN) + 'px)';
    pinDrag.el.classList.add('is-dragging');
  });
  pinsEl.addEventListener('pointerup', e => {
    const d = pinDrag; pinDrag = null;
    if (!d) return;
    if (!d.moved) { openThread(d.id); return; }
    d.el.style.visibility = 'hidden';
    const under = document.elementFromPoint(e.clientX, e.clientY);
    d.el.style.visibility = '';
    act(() => patch(d.id, cmPlace(under, toWorld(e.clientX, e.clientY))));
  });
  // к чему привязать флажок в этой точке
  function cmPlace(under, w) {
    const h = under && under.closest && under.closest('.bd-plate, .bd-card, .bd-blk, .bd-frame');
    const t = h && get(h.dataset.id);
    const o = { x: Math.round(w.x), y: Math.round(w.y), on: '', dx: 0, dy: 0 };
    if (t) { const b = boxOf(t); if (b) { o.on = t.id; o.dx = Math.round(w.x - b.x); o.dy = Math.round(w.y - b.y); } }
    return o;
  }
  // щелчок, которым ставят флажок, не должен ещё и нажать кнопку под ним (меню карточки и т. п.)
  let eatClick = false;
  root.addEventListener('click', e => { if (eatClick) { eatClick = false; e.stopPropagation(); e.preventDefault(); } }, true);
  function cmStart(e) {
    if (sel.size) select(null); // панель карточки не спорит с окошком комментария
    eatClick = true; setTimeout(() => { eatClick = false; }, 600);
    const w = toWorld(e.clientX, e.clientY);
    cmDraft = Object.assign({ t: 'cmt' }, cmPlace(e.target, w));
    setCmMode(false);
    cmOpen = '';
    renderPins();
    showThread();
  }

  // ── ветка
  const cpop = document.createElement('div');
  cpop.className = 'bd-cpop'; cpop.hidden = true; cpop.setAttribute('role', 'dialog'); cpop.setAttribute('aria-label', 'комментарий');
  root.appendChild(cpop);
  const CMI = {
    img: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="6" cy="6.5" r="1.2" fill="currentColor"/><path d="m3 12 3.5-3.5 2.5 2.5 2-2 2.5 2.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>',
    vid: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3.5" width="12" height="9" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M6.8 6v4l3.4-2z" fill="currentColor"/></svg>',
    send: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13V3.5M4 7.5l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    ok: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    x: '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="m3.5 3.5 7 7m0-7-7 7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'
  };
  function openThread(id) {
    const c = get(id);
    if (!c) return;
    if (sel.size) select(null);
    cmDraft = null; cmOpen = id;
    renderPins();
    showThread();
  }
  function closeThread() {
    if (cpop.hidden) return;
    const inp = $('.bd-cp-in', cpop);
    if (cmDraft && inp && richText(inp.innerHTML).trim()) { /* недописанный комментарий не теряем молча */ toast('Комментарий не отправлен', null); }
    cpop.hidden = true; cmOpen = ''; cmDraft = null;
    renderPins();
  }
  const nameKnown = () => !!(store.ls.get('nizkiy-reader-name') || '').trim();
  function msgView(m, root0) {
    const own = m.ak === ME;
    return '<article class="bd-cm" data-cid="' + m.id + '">' + av(m.by) +
      '<div class="bd-cm-b"><p class="bd-cm-meta"><b>' + esc(m.by || 'редактор') + '</b><time datetime="' + new Date(m.at || 0).toISOString() + '" title="' + esc(new Date(m.at || 0).toLocaleString('ru-RU')) + '">' + ago(m.at) + '</time>' +
      (own ? '<button type="button" class="bd-cm-x" data-cm="' + (root0 ? 'delall' : 'del') + '" data-id="' + m.id + '" title="' + (root0 ? 'удалить ветку целиком' : 'удалить сообщение') + '">удалить</button>' : '') + '</p>' +
      '<div class="bd-cm-t">' + msgHtml(m.html) + '</div></div></article>';
  }
  // шапка и сообщения ветки пересобираются, поле ввода — никогда: иначе буквы, набранные сразу
  // после отправки, и ответ, который пишут, пока второй редактор отвечает, пропадают
  function threadHead(c, reps) {
    return cmDraft ? '<span class="bd-cp-t">Новый комментарий</span>' :
      '<span class="bd-cp-t">' + (reps.length ? (reps.length + 1) + ' ' + plural(reps.length + 1, 'сообщение', 'сообщения', 'сообщений') : 'Комментарий') + '</span>' +
      '<button type="button" class="bd-cp-b' + (c.done ? ' is-on' : '') + '" data-cm="done" aria-pressed="' + !!c.done + '" title="' + (c.done ? 'снова открыть ветку' : 'решено — флажок спрячется') + '">' + CMI.ok + '<span>' + (c.done ? 'решено' : 'решить') + '</span></button>';
  }
  function updThread() {
    const c = cmDraft || get(cmOpen);
    if (!c || cpop.hidden) return;
    const reps = cmDraft ? [] : cmReplies(c.id);
    const hh = threadHead(c, reps), hd = $('.bd-cp-hl', cpop);
    if (hd && hd.dataset.h !== hh) { hd.innerHTML = hh; hd.dataset.h = hh; }
    if (cmDraft) return;
    let ls = $('.bd-cp-list', cpop);
    if (!ls) { ls = document.createElement('div'); ls.className = 'bd-cp-list'; $('.bd-cp-h', cpop).after(ls); }
    const lh = msgView(c, true) + reps.map(m => msgView(m, false)).join('');
    if (ls.dataset.h !== lh) {
      const atEnd = !ls.dataset.h || ls.scrollHeight - ls.scrollTop - ls.clientHeight < 40;
      ls.innerHTML = lh; ls.dataset.h = lh;
      if (atEnd) ls.scrollTop = ls.scrollHeight;
    }
    const inp = $('.bd-cp-in', cpop);
    if (inp) { inp.setAttribute('aria-label', 'ответ'); inp.dataset.ph = 'Ответить…'; }
    cpop.dataset.for = cmOpen;
  }
  function showThread() {
    const c = cmDraft || get(cmOpen);
    if (!c) { cpop.hidden = true; return; }
    const key = cmOpen || '_draft';
    if (!cpop.hidden && cpop.dataset.for === key && $('.bd-cp-in', cpop)) { updThread(); placeCpop(); return; }
    cpop.innerHTML =
      '<header class="bd-cp-h"><span class="bd-cp-hl"></span><button type="button" class="bd-cp-b bd-cp-close" data-cm="close" aria-label="закрыть (Esc)" title="закрыть (Esc)">' + CMI.x + '</button></header>' +
      '<div class="bd-cp-new">' +
        '<div class="bd-cp-in bd-rt-c" contenteditable="true" role="textbox" aria-multiline="true" aria-label="' + (cmDraft ? 'комментарий' : 'ответ') + '" data-ph="' + (cmDraft ? 'Комментарий…' : 'Ответить…') + '"></div>' +
        '<div class="bd-cp-tools">' +
          ['b', 'i', 'u', 's'].map(k => '<button type="button" class="bd-fb-ico" data-cmf="' + k + '" aria-pressed="false" title="' + { b: 'жирный', i: 'курсив', u: 'подчёркнутый', s: 'зачёркнутый' }[k] + '">' + FB_I[k] + '</button>').join('') +
          '<span class="bd-cp-sep" aria-hidden="true"></span>' +
          '<button type="button" class="bd-fb-ico" data-cm="img" title="картинка: файл, или вставьте из буфера" aria-label="картинка">' + CMI.img + '</button>' +
          '<button type="button" class="bd-fb-ico" data-cm="vid" title="видео: ссылка на YouTube, Vimeo или Rutube (или просто вставьте ссылку в текст)" aria-label="видео">' + CMI.vid + '</button>' +
          '<button type="button" class="bd-cp-send" data-cm="send" title="отправить (Enter; новая строка — Shift+Enter)" aria-label="отправить" disabled>' + CMI.send + '</button>' +
        '</div>' +
        '<div class="bd-cp-url" hidden><input type="url" placeholder="ссылка на YouTube, Vimeo или Rutube" data-cm-url><button type="button" class="bd-btn" data-cm="vidok"><span class="bd-t">вставить</span></button></div>' +
        // подпись — под полем и необязательно: фокус всегда в тексте комментария
        (nameKnown() ? '' : '<label class="bd-cp-name"><span>подпись</span><input type="text" maxlength="40" placeholder="ваше имя (необязательно)" data-cm-name></label>') +
      '</div>';
    cpop.dataset.for = key;
    cpop.hidden = false;
    updThread();
    upSend();
    placeCpop();
    $('.bd-cp-in', cpop).focus();
  }
  // телефон: экранная клавиатура не закрывает шторку ветки — шторка встаёт над ней
  if (window.visualViewport) {
    const vv = () => { if (cpop.hidden || innerWidth > 600) { cpop.style.bottom = ''; return; } cpop.style.bottom = Math.max(8, innerHeight - visualViewport.height - visualViewport.offsetTop + 8) + 'px'; };
    visualViewport.addEventListener('resize', vv); visualViewport.addEventListener('scroll', vv);
  }
  function upSend() { const inp = $('.bd-cp-in', cpop), s = $('[data-cm=send]', cpop); if (inp && s) s.disabled = !richText(inp.innerHTML).trim() && !$('img', inp); }
  function placeCpop() {
    if (cpop.hidden) return;
    const c = cmDraft || get(cmOpen), p = c && cmPoint(c);
    if (!p) { closeThread(); return; }
    const pr = root.getBoundingClientRect(), vr = vp.getBoundingClientRect();
    const sx = vr.left - pr.left + view.x + p.x * view.z, sy = vr.top - pr.top + view.y + p.y * view.z;
    const w = cpop.offsetWidth, h = cpop.offsetHeight;
    let x = sx + PIN + 10;
    if (x + w > pr.width - 10) x = sx - w - 12;
    x = Math.max(10, Math.min(pr.width - w - 10, x));
    const y = Math.max(vr.top - pr.top + 10, Math.min(pr.height - h - 10, sy - PIN - 6));
    cpop.style.left = x + 'px'; cpop.style.top = y + 'px';
  }
  async function cmSend() {
    const inp = $('.bd-cp-in', cpop);
    if (!inp) return;
    const nm = $('[data-cm-name]', cpop);
    if (nm && nm.value.trim()) store.ls.set('nizkiy-reader-name', nm.value.trim());
    const dd = document.createElement('div'); dd.innerHTML = cleanRich(inp.innerHTML, { img: true }); linkifyNodes(dd);
    const html = cleanRich(dd.innerHTML, { img: true });
    if (!richText(html).trim() && !/<img/.test(html)) return;
    if ($('img[src^="blob:"], img[data-up]', inp)) { toast('Подождите: картинка ещё грузится'); return; }
    const base = { by: myName(), ak: ME, at: Date.now(), html };
    if (cmDraft) {
      const id = uid('m');
      act(() => create(Object.assign({ id, t: 'cmt', done: 0 }, cmDraft, base, { t: 'cmt' })));
      cmDraft = null; cmOpen = id;
    } else act(() => create(Object.assign({ id: uid('m'), t: 'cmt', re: cmOpen }, base)));
    inp.innerHTML = '';
    upSend();
    renderPins(); updThread(); placeCpop();
  }
  async function cmImages(files) {
    const inp = $('.bd-cp-in', cpop);
    if (!inp) return;
    for (const f of [...files].filter(x => /^image\//.test(x.type)).slice(0, 6)) {
      const tmp = document.createElement('img'); tmp.src = URL.createObjectURL(f); tmp.dataset.up = '1'; tmp.className = 'is-up';
      inp.appendChild(tmp); upSend();
      let r = null;
      try { r = await upImage(f); } catch (e) { r = null; }
      URL.revokeObjectURL(tmp.src);
      if (r) { tmp.src = r.src; delete tmp.dataset.up; tmp.className = ''; } else { tmp.remove(); toast('Картинка не загрузилась'); }
      upSend();
    }
  }
  cpop.addEventListener('mousedown', e => { if (e.target.closest('[data-cmf]')) e.preventDefault(); });
  cpop.addEventListener('click', e => {
    const f = e.target.closest('[data-cmf]');
    if (f) { const inp = $('.bd-cp-in', cpop); inp.focus(); document.execCommand('styleWithCSS', false, false); document.execCommand({ b: 'bold', i: 'italic', u: 'underline', s: 'strikeThrough' }[f.dataset.cmf]); return; }
    const b = e.target.closest('[data-cm]');
    if (!b) return;
    const k = b.dataset.cm;
    if (k === 'close') closeThread();
    if (k === 'send') cmSend();
    if (k === 'img') pickFiles(cmImages);
    if (k === 'vid') { const u = $('.bd-cp-url', cpop); u.hidden = !u.hidden; if (!u.hidden) $('input', u).focus(); }
    if (k === 'vidok') cmVideo();
    if (k === 'done') { const c = get(cmOpen); if (c) { act(() => patch(c.id, { done: c.done ? 0 : 1 })); if (!c.done && !prefs.cmDone) { toast('Ветка решена и спрятана. Показать решённые — «ещё» → «комментарии»', () => undo(), 'Вернуть'); closeThread(); } else showThread(); } }
    if (k === 'del') { act(() => remove(b.dataset.id)); showThread(); toast('Сообщение удалено', () => undo(), 'Вернуть'); }
    if (k === 'delall') { const id = b.dataset.id; act(() => { cmReplies(id).forEach(m => remove(m.id)); remove(id); }); closeThread(); toast('Ветка удалена', () => undo(), 'Вернуть'); }
  });
  function cmVideo() {
    const u = $('[data-cm-url]', cpop), v = (u.value || '').trim();
    if (!v) return;
    if (!videoEmbed(v)) { toast('Это не похоже на ссылку на YouTube, Vimeo или Rutube'); return; }
    const inp = $('.bd-cp-in', cpop);
    inp.insertAdjacentHTML('beforeend', (inp.textContent.trim() ? '<br>' : '') + '<a href="' + esc(v) + '">' + esc(v) + '</a>');
    u.value = ''; $('.bd-cp-url', cpop).hidden = true; upSend(); inp.focus();
  }
  cpop.addEventListener('input', e => { if (e.target.closest('.bd-cp-in')) upSend(); });
  cpop.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.stopPropagation(); closeThread(); return; }
    if (e.target.matches('[data-cm-url]') && e.key === 'Enter') { e.preventDefault(); cmVideo(); return; }
    if (e.target.matches('[data-cm-name]') && e.key === 'Enter') { e.preventDefault(); $('.bd-cp-in', cpop).focus(); return; }
    if (e.target.closest('.bd-cp-in') && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); cmSend(); }
  });
  cpop.addEventListener('paste', e => {
    const inp = e.target.closest('.bd-cp-in');
    if (!inp) return;
    const cd = e.clipboardData, fs = [...(cd.files || [])].filter(f => /^image\//.test(f.type));
    e.preventDefault();
    if (fs.length) { cmImages(fs); return; }
    const h = cd.getData('text/html');
    if (h) document.execCommand('insertHTML', false, cleanRich(h, { img: true, paste: true }));
    else { const t = cd.getData('text/plain'); if (/https?:\/\//.test(t)) document.execCommand('insertHTML', false, linkify(esc(t)).replace(/\n/g, '<br>')); else document.execCommand('insertText', false, t); }
  });
  cpop.addEventListener('wheel', e => e.stopPropagation(), { passive: true });
  // привязанный к удаляемому блоку флажок остаётся там, где был
  function cmDetach(id) {
    cmRoots().forEach(c => { if (c.on === id) { const p = cmPoint(c); patch(c.id, { on: '', x: Math.round(p ? p.x : c.x || 0), y: Math.round(p ? p.y : c.y || 0) }); } });
  }
  // список всех веток — в боковой панели
  function renderCmts() {
    const list = cmRoots().slice().sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0) || (b.at || 0) - (a.at || 0));
    const open = list.filter(c => !c.done).length;
    side.innerHTML = sideHead('Комментарии') +
      '<p class="bd-side-note">' + (list.length ? 'Открытых: ' + open + (list.length > open ? ', решённых: ' + (list.length - open) : '') + '. Щелчок — к флажку на доске.' : 'Комментариев пока нет.') + ' Оставить новый — кнопка «комментарий» или клавиша C, потом щелчок по месту на доске.</p>' +
      '<label class="bd-cm-showdone"><input type="checkbox" data-cm-sd' + (prefs.cmDone ? ' checked' : '') + '> показывать решённые на доске</label>' +
      '<ul class="bd-cmlist">' + list.map(c => {
        const n = 1 + cmReplies(c.id).length, t = get(c.on);
        const where = t ? (t.t === 'card' ? 'сцена «' + (t.title || 'без названия') + '»' : t.t === 'frame' ? 'эпизод «' + (t.title || '') + '»' : t.t === 'text' ? 'надпись' : t.t === 'img' ? 'картинка' : t.t === 'box' ? 'лист' : 'плашка') : 'на поле';
        return '<li><button type="button" class="bd-cmrow' + (c.done ? ' is-done' : '') + '" data-a="cmgo" data-id="' + c.id + '">' + av(c.by) +
          '<span class="bd-cmrow-b"><span class="bd-cmrow-m"><b>' + esc(c.by || 'редактор') + '</b> · ' + ago(c.at) + (c.done ? ' · решено' : '') + '</span><span class="bd-cmrow-t">' + esc(richText(c.html).slice(0, 120) || 'картинка') + '</span>' +
          '<span class="bd-cmrow-w">' + esc(where) + (n > 1 ? ' · ' + n + ' ' + plural(n, 'сообщение', 'сообщения', 'сообщений') : '') + '</span></span></button></li>';
      }).join('') + '</ul>';
  }
  function cmGo(id) {
    const c = get(id), p = c && cmPoint(c);
    if (!p) { const t = get(c && c.on); if (t && t.t === 'card' && folded(t)) { foldFrame(get(t.frame), false); setTimeout(() => cmGo(id), 460); } return; }
    if (c.done && !prefs.cmDone) { prefs.cmDone = true; savePrefs(); }
    const r = vp.getBoundingClientRect(), z = Math.max(view.z, 0.7);
    moveView({ z, x: r.width * 0.42 - p.x * z, y: r.height * 0.45 - p.y * z }, true);
    setTimeout(() => openThread(id), 340);
  }

  // ── Мышь и пальцы ────────────────────────────────────────
  let drag = null, linkMode = false;
  const dragIds = new Set();
  // карточка «в полёте» только когда её действительно тянут; простое нажатие места не меняет
  const inFlight = id => !!(drag && drag.moved && dragIds.has(id));
  const pointers = new Map();
  function setLinkMode(on) { linkMode = on; $('[data-a=linkmode]', root).setAttribute('aria-pressed', String(on)); vp.classList.toggle('is-linking', on); const h = $('.bd-modehint', root); if (h) h.hidden = !on; }
  function hostAt(cx, cy, except) {
    const n = document.elementFromPoint(cx, cy);
    const h = n && n.closest('.bd-plate, .bd-card, .bd-blk');
    return h && h.dataset.id !== except ? h : null;
  }
  // двигать доску: средней кнопкой (колёсиком) или с зажатым пробелом; левой по пустому — рамка выделения
  let spaceHeld = false;
  const startPan = e => {
    drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moved: false, cx: e.clientX, cy: e.clientY };
    vp.classList.add('is-panning');
    e.preventDefault(); vp.setPointerCapture(e.pointerId);
  };
  vp.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); }); // без автопрокрутки браузера
  vp.addEventListener('auxclick', e => { if (e.button === 1) e.preventDefault(); });
  window.addEventListener('keydown', e => {
    if (e.code !== 'Space' || !isOpen() || e.repeat && spaceHeld) return;
    const t = e.target, typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    if (typing) return;
    e.preventDefault(); spaceHeld = true; vp.classList.add('is-space');
  });
  window.addEventListener('keyup', e => { if (e.code === 'Space') { spaceHeld = false; vp.classList.remove('is-space'); } });
  window.addEventListener('blur', () => { spaceHeld = false; vp.classList.remove('is-space'); });
  vp.addEventListener('pointerdown', e => {
    stopCam();
    if (e.button === 1) { hidePop(); startPan(e); return; }
    if (e.button > 0) return;
    if (spaceHeld && e.pointerType !== 'touch') { hidePop(); startPan(e); return; }
    if (e.target.closest('.bd-l')) return; // связь — щелчком откроется её меню
    hidePop();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) { // щипок: масштаб и сдвиг
      const [a, b] = [...pointers.values()];
      drag = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), z0: view.z, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, vx: view.x, vy: view.y };
      return;
    }
    const t = e.target;
    if (linkFrom && e.button === 0) { e.preventDefault(); linkPick(e); return; }
    if (cmMode && e.button === 0) { e.preventDefault(); cmStart(e); return; }
    if (!cpop.hidden) closeThread();
    const w = toWorld(e.clientX, e.clientY);
    const wk = t.closest && t.closest('[data-whisk]');
    if (wk) {
      // двойной щелчок по усу — изгиб как было (dblclick при захвате указателя сюда не доходит)
      const now = Date.now(), key = wk.dataset.id + wk.dataset.whisk;
      if (lastWhisk.k === key && now - lastWhisk.t < 400) { lastWhisk.t = 0; e.preventDefault(); act(() => patch(wk.dataset.id, { ['c' + wk.dataset.whisk]: null })); return; }
      lastWhisk.k = key; lastWhisk.t = now;
    }
    if (wk) { const l = get(wk.dataset.id); if (l) { drag = { kind: 'whisk', id: l.id, h: wk.dataset.whisk, start: clone(l), moved: false }; e.preventDefault(); vp.setPointerCapture(e.pointerId); } return; }
    const tg = t.closest('.bd-tag');
    if (tg && !t.closest('.bd-tag-x')) { tg.classList.add('is-pressed'); drag = { kind: 'tag', name: tg.dataset.tag, from: tg.closest('.bd-card').dataset.id, el: tg, ox: e.clientX, oy: e.clientY, moved: false }; e.preventDefault(); vp.setPointerCapture(e.pointerId); return; }
    // поле в шапке карточки или рамки, ещё не в правке: потянули — двигаем карточку, щёлкнули — правим текст
    // надпись или кусок листа, который уже правят, — курсор и выделение как в редакторе
    const rt = t.closest('[data-rt]');
    if (rt && document.activeElement === rt) return;
    const blkN = t.closest('.bd-blk'), rtPend = rt && blkN && sel.size === 1 && sel.has(blkN.dataset.id) ? rt : null;
    const hf = t.closest('.bd-card-h [data-f], .bd-meta [data-f], .bd-frame-h [data-f]');
    const pendingField = hf && document.activeElement !== hf ? hf : null;
    if (!pendingField && t.closest('[data-f], button, input, label, .bd-pop')) return;
    const pl = t.closest('.bd-plate');
    if (pl && !pl.classList.contains('is-free') && !t.closest('[data-grip], [data-dot]') && !linkMode) { select(pl.dataset.id, e.shiftKey); return; }
    const dot = t.closest('[data-dot]'), host = t.closest('.bd-plate, .bd-card, .bd-blk, .bd-frame');
    if (dot || (linkMode && host && !host.classList.contains('bd-frame'))) {
      const from = (dot || t).closest('.bd-plate, .bd-card, .bd-blk');
      drag = { kind: 'link', from: from.dataset.id };
    } else if (t.closest('[data-bres]')) {
      const bn = t.closest('.bd-blk'), e0 = get(bn.dataset.id);
      select(e0.id);
      drag = { kind: 'bres', id: e0.id, w0: bn.offsetWidth, sx: w.x, start: clone(e0) };
    } else if (t.closest('[data-bgrip]')) {
      const bn = t.closest('.bd-blk'), it = t.closest('[data-bid]');
      drag = { kind: 'bxi', id: bn.dataset.id, bid: it.dataset.bid, el: it };
      it.classList.add('is-dragging');
    } else if (host && host.classList.contains('bd-blk')) {
      const b0 = get(host.dataset.id);
      if (!sel.has(b0.id)) select(b0.id, e.shiftKey);
      const ids = [...sel].filter(id => { const x = get(id); return x && (x.t === 'card' || isBlk(x) || (x.t === 'plate' && !x.card)); });
      drag = { kind: 'move', ids, sx: w.x, sy: w.y, start: ids.map(id => { const x = get(id), bb = x.t === 'card' ? boxOf(x) : null; return { id, x: bb ? bb.x : (x.x || 0), y: bb ? bb.y : (x.y || 0), dx0: x.x || 0, dy0: x.y || 0, fr: x.frame || '' }; }) };
      ids.forEach(id => { dragIds.add(id); const nn = nodes.get(id); if (nn) nn.classList.add('is-lifted'); });
    } else if (t.closest('[data-grip]')) {
      const pn = t.closest('.bd-plate'), p = get(pn.dataset.id);
      const r = pn.getBoundingClientRect();
      const ghost = pn.cloneNode(true);
      ghost.classList.add('bd-ghost'); ghost.style.width = r.width + 'px';
      root.appendChild(ghost);
      drag = { kind: 'plate', id: p.id, ghost, ox: e.clientX - r.left, oy: e.clientY - r.top };
      pn.classList.add('is-dragging');
      moveGhost(drag, e);
    } else if (t.closest('.bd-resize')) {
      const f = get(t.closest('.bd-frame').dataset.id);
      drag = { kind: 'resize', id: f.id, w0: f.w || 1200, h0: f.h || 480, sx: w.x, sy: w.y };
    } else if (host && host.classList.contains('bd-plate') && host.classList.contains('is-free')) {
      const p = get(host.dataset.id);
      select(p.id, e.shiftKey);
      drag = { kind: 'move', ids: [p.id], sx: w.x, sy: w.y, start: [{ id: p.id, x: p.x || 0, y: p.y || 0 }] };
    } else if (host && host.classList.contains('bd-card') && (t.closest('.bd-card-h, .bd-meta, .bd-card-f, .bd-shift') || !t.closest('.bd-plate'))) {
      const c = get(host.dataset.id);
      if (!sel.has(c.id)) select(c.id, e.shiftKey);
      const ids = [...sel].filter(id => get(id) && (get(id).t === 'card' || (get(id).t === 'plate' && !get(id).card)));
      const b0 = boxOf(c);
      drag = { kind: 'move', lead: c.id, ids, sx: w.x, sy: w.y, start: ids.map(id => { const x = get(id), bb = x.t === 'card' ? boxOf(x) : null; return { id, x: bb ? bb.x : (x.x || 0), y: bb ? bb.y : (x.y || 0), dx0: x.x || 0, dy0: x.y || 0, fr: x.frame || '' }; }) };
      ids.forEach(id => { dragIds.add(id); const nn = nodes.get(id); if (nn) nn.classList.add('is-lifted'); });
    } else if (host && host.classList.contains('bd-frame') && t.closest('.bd-frame-h')) {
      const f = get(host.dataset.id);
      select(f.id, e.shiftKey);
      const members = cardsIn(f.id);
      drag = { kind: 'move', ids: [f.id, ...members.map(c => c.id)], sx: w.x, sy: w.y, start: [f, ...members].map(x => ({ id: x.id, x: x.x || 0, y: x.y || 0 })), frame: f.id };
      dragIds.add(f.id); members.forEach(c => dragIds.add(c.id));
    } else {
      const ae = document.activeElement; // щелчок по пустому полю заканчивает правку текста
      if (ae && ae.closest && ae.closest('.bd-layer [data-f], .bd-layer [data-rt]')) ae.blur();
      if (e.pointerType !== 'touch') { // мышь: тянуть по пустому месту — рамка выделения (с Shift — добавить к выбранному)
        drag = { kind: 'marquee', sx: w.x, sy: w.y, base: e.shiftKey ? new Set(sel) : new Set(), shift: e.shiftKey, cx: e.clientX, cy: e.clientY };
        drag.moved = false;
        e.preventDefault(); vp.setPointerCapture(e.pointerId);
        return;
      }
      if (!e.shiftKey) { if (sel.size) select(null); }
      drag = { kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
      vp.classList.add('is-panning');
    }
    drag.moved = false;
    drag.field = pendingField || rtPend;
    drag.cx = e.clientX; drag.cy = e.clientY;
    e.preventDefault(); // не выделять текст, пока тянем
    vp.setPointerCapture(e.pointerId);
  });
  function moveGhost(d, e) { d.ghost.style.left = (e.clientX - d.ox) + 'px'; d.ghost.style.top = (e.clientY - d.oy) + 'px'; }
  let moveQ = 0;
  const tagIns = document.createElement('i'); tagIns.className = 'bd-tag-ins'; tagIns.setAttribute('aria-hidden', 'true');
  // номер места среди меток: перед первой, у которой курсор левее середины (или строкой выше)
  function tagIndexAt(tags, x, y) {
    const i = tags.findIndex(t => { const r = t.getBoundingClientRect(); return y < r.top || (y <= r.bottom && x < r.left + r.width / 2); });
    return i < 0 ? tags.length : i;
  }
  const lastWhisk = { k: '', t: 0 };
  vp.addEventListener('pointermove', e => {
    const w = toWorld(e.clientX, e.clientY);
    cursor.x = w.x; cursor.y = w.y; cursor.on = true;
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!drag) return;
    if (drag.kind === 'pinch') {
      const [a, b] = [...pointers.values()];
      if (!a || !b) return;
      const d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      view.x = drag.vx + (cx - drag.cx); view.y = drag.vy + (cy - drag.cy);
      zoomAt(cx, cy, drag.z0 * d / drag.d0);
      return;
    }
    if (drag.field && Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) < 5) return;
    if (drag.kind === 'tag') {
      if (!drag.moved && Math.hypot(e.clientX - drag.ox, e.clientY - drag.oy) < 4) return;
      if (!drag.ghost) {
        const r = drag.el.getBoundingClientRect();
        drag.ghost = drag.el.cloneNode(true); drag.ghost.classList.remove('is-pressed'); drag.ghost.classList.add('bd-ghost', 'bd-tag-ghost');
        drag.ghost.style.setProperty('--gz', String(view.z)); // в масштабе доски, как сама метка
        drag.dx = e.clientX - r.left; drag.dy = e.clientY - r.top;
        root.appendChild(drag.ghost); drag.el.classList.add('is-dragging');
      }
      drag.moved = true;
      drag.ghost.style.left = (e.clientX - drag.dx) + 'px'; drag.ghost.style.top = (e.clientY - drag.dy) + 'px';
      $$('.is-target', layer).forEach(n => n.classList.remove('is-target'));
      const cn = document.elementFromPoint(e.clientX, e.clientY), card = cn && cn.closest('.bd-card');
      if (card && card.dataset.id !== drag.from) card.classList.add('is-target');
      vp.classList.toggle('is-tag-out', !card);
      // где встанет метка — тонкая черта между соседями
      const has = card && get(card.dataset.id) && card.dataset.id !== drag.from && (get(card.dataset.id).who || []).some(x => x.toLowerCase() === drag.name.toLowerCase());
      if (card && !has) {
        const tags = $$('.bd-tag', card).filter(x => x !== drag.el), i = tagIndexAt(tags, e.clientX, e.clientY);
        const box = $('.bd-tags', card);
        if (!tagIns.isConnected || tagIns.parentNode !== box || tagIns.nextSibling !== (tags[i] || null)) box.insertBefore(tagIns, tags[i] || null);
        drag.ins = { card: card.dataset.id, i };
      } else { tagIns.remove(); drag.ins = null; }
      return;
    }
    // перенос начинается после сдвига на 3 px: дрожь руки при щелчке карточку не двигает
    if (!drag.moved && drag.kind === 'move' && drag.cx != null && Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) < 3) return;
    drag.moved = true;
    if (drag.kind === 'whisk') {
      const l = get(drag.id), a = anchor(l.a), b = anchor(l.b);
      if (!a || !b) return;
      const q = pathBetween(a, b, null), p0 = drag.h === '1' ? q.p1 : q.p2;
      els.set(l.id, Object.assign({}, l, { ['c' + drag.h]: { x: Math.round(w.x - p0.x), y: Math.round(w.y - p0.y) } }));
      cancelAnimationFrame(moveQ); moveQ = requestAnimationFrame(drawLinks);
      return;
    }
    if (drag.kind === 'marquee') {
      if (!drag.moved && Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) < 4) return;
      drag.moved = true;
      const x = Math.min(drag.sx, w.x), y = Math.min(drag.sy, w.y), mw = Math.abs(w.x - drag.sx), mh = Math.abs(w.y - drag.sy);
      guideEl.innerHTML = '<i class="bd-marquee" style="left:' + x + 'px;top:' + y + 'px;width:' + mw + 'px;height:' + mh + 'px"></i>';
      sel.clear(); drag.base.forEach(id => sel.add(id));
      [...all('card'), ...all('plate').filter(p => !p.card), ...[...els.values()].filter(isBlk)].forEach(el => { const bb = boxOf(el); if (bb && bb.x < x + mw && bb.x + bb.w > x && bb.y < y + mh && bb.y + bb.h > y) sel.add(el.id); });
      cancelAnimationFrame(moveQ); moveQ = requestAnimationFrame(() => changed(true));
      return;
    }
    if (drag.kind === 'pan') { view.x = drag.vx + e.clientX - drag.sx; view.y = drag.vy + e.clientY - drag.sy; applyView(); return; }
    if (drag.kind === 'link') {
      const a = anchor(drag.from); if (!a) return;
      temp.setAttribute('d', pathBetween(a, { x: w.x, y: w.y, w: 1, h: 1 }).d);
      $$('.is-target', layer).forEach(n => n.classList.remove('is-target'));
      const h = hostAt(e.clientX, e.clientY, drag.from); if (h) h.classList.add('is-target');
      return;
    }
    if (drag.kind === 'plate') {
      moveGhost(drag, e);
      $$('.is-target', layer).forEach(n => n.classList.remove('is-target'));
      drag.ghost.style.visibility = 'hidden';
      const n = document.elementFromPoint(e.clientX, e.clientY);
      drag.ghost.style.visibility = '';
      const card = n && n.closest('.bd-card');
      if (card) card.classList.add('is-target');
      return;
    }
    if (drag.kind === 'bres') {
      const x = get(drag.id), min = x.t === 'img' ? 40 : x.t === 'text' ? 60 : 220;
      els.set(drag.id, Object.assign({}, x, { w: Math.max(min, Math.round(drag.w0 + w.x - drag.sx)) }));
      cancelAnimationFrame(moveQ); moveQ = requestAnimationFrame(render);
      return;
    }
    if (drag.kind === 'bxi') {
      // куда встанет кусок листа — черта перед ним
      const bn = nodes.get(drag.id), items = $$('[data-bid]', bn).filter(x => x !== drag.el);
      const i = items.findIndex(x => { const r = x.getBoundingClientRect(); return e.clientY < r.top + r.height / 2 || (e.clientY <= r.bottom && e.clientX < r.left + r.width / 2 && r.width < bn.getBoundingClientRect().width * 0.8); });
      drag.to = i < 0 ? items.length : i;
      $$('.is-drop', bn).forEach(x => x.classList.remove('is-drop'));
      bn.classList.toggle('is-drop-end', drag.to === items.length);
      if (items[drag.to]) items[drag.to].classList.add('is-drop');
      return;
    }
    if (drag.kind === 'resize') {
      const nf = Object.assign({}, get(drag.id), { w: Math.max(400, Math.round(drag.w0 + w.x - drag.sx)), h: Math.max(220, Math.round(drag.h0 + w.y - drag.sy)) });
      els.set(drag.id, nf); cancelAnimationFrame(moveQ); moveQ = requestAnimationFrame(render);
      return;
    }
    if (drag.kind === 'move') {
      let dx = w.x - drag.sx, dy = w.y - drag.sy;
      const sn = e.altKey ? null : snapMove(drag, dx, dy);
      if (sn) { dx += sn.dx; dy += sn.dy; }
      guideEl.innerHTML = sn ? sn.html : '';
      drag.start.forEach(s => { const x = get(s.id); if (x) els.set(s.id, Object.assign({}, x, { x: Math.round(s.x + dx), y: Math.round(s.y + dy) })); });
      cancelAnimationFrame(moveQ); moveQ = requestAnimationFrame(render);
    }
  });
  function endDrag(e) {
    pointers.delete(e.pointerId);
    const d = drag;
    drag = null;
    dragIds.clear();
    $$('.is-lifted', layer).forEach(n => n.classList.remove('is-lifted'));
    vp.classList.remove('is-panning');
    $$('.is-target', layer).forEach(n => n.classList.remove('is-target'));
    guideEl.innerHTML = '';
    vp.classList.remove('is-tag-out');
    if (!d) return;
    if (d.kind === 'pinch') return;
    if (d.kind === 'marquee') {
      if (!d.moved && !d.shift && sel.size) select(null); // простой щелчок по пустому месту — снять выделение
      changed(true); updateSelBar(); return;
    }
    if (d.kind === 'whisk') {
      if (!d.moved) return;
      const cur = els.get(d.id);
      els.set(d.id, d.start);
      act(() => patch(d.id, { c1: cur.c1 || null, c2: cur.c2 || null }));
      return;
    }
    if (d.kind === 'tag') {
      if (d.ghost) d.ghost.remove();
      d.el.classList.remove('is-dragging', 'is-pressed');
      tagIns.remove();
      if (!d.moved) { openSide('chars', d.name); return; } // щелчок по метке — карточка персонажа
      const cn = document.elementFromPoint(e.clientX, e.clientY), cardN = cn && cn.closest('.bd-card');
      const src = get(d.from);
      if (!src) return;
      if (cardN && cardN.dataset.id !== d.from) {
        const c = get(cardN.dataset.id);
        if ((c.who || []).some(x => x.toLowerCase() === d.name.toLowerCase())) { toast('«' + d.name + '» уже в этой сцене'); return; }
        const who = (c.who || []).slice(); who.splice(d.ins && d.ins.card === c.id ? d.ins.i : who.length, 0, d.name);
        act(() => patch(c.id, { who }));
        toast('«' + d.name + '» скопирован в сцену «' + (c.title || 'без названия') + '»', () => undo());
      } else if (cardN) {
        // на ту же карточку — поменять порядок: первым идёт тот, чья сцена
        const tags = $$('.bd-tag', cardN).filter(x => x !== d.el), i = d.ins ? d.ins.i : tagIndexAt(tags, e.clientX, e.clientY);
        const order = tags.map(x => x.dataset.tag); order.splice(i, 0, d.name);
        if (order.join('\n') !== (src.who || []).join('\n')) { motion.flip = true; act(() => patch(src.id, { who: order })); }
      } else {
        act(() => patch(src.id, { who: (src.who || []).filter(x => x !== d.name) }));
        toast('«' + d.name + '» убран из сцены «' + (src.title || 'без названия') + '»', () => undo());
      }
      return;
    }
    if (d.field && !d.moved && d.field.matches('.bd-card .bd-title')) { const cn = d.field.closest('.bd-card'); select(cn.dataset.id, e.shiftKey); return; } // название сцены: щелчок выделяет, правка — двойным щелчком, карандашом или из меню
    if (d.field && !d.moved) { // щелчок по тексту — правка с курсором в месте щелчка
      d.field.focus();
      const rng = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null;
      if (rng && d.field.contains(rng.startContainer)) { const sl = getSelection(); sl.removeAllRanges(); sl.addRange(rng); }
      return;
    }
    if (d.kind === 'link') {
      temp.setAttribute('d', '');
      const h = hostAt(e.clientX, e.clientY, d.from);
      // щелчок без протяжки (в режиме L или по точке) — связь в два щелчка: теперь второй блок
      if (!h && !d.moved) { linkFrom = d.from; vp.classList.add('is-linkfrom'); toast('Теперь щёлкните второй блок · Esc — отмена'); return; }
      if (!h) return;
      makeLink(d.from, h.dataset.id, e);
      setLinkMode(false);
      return;
    }
    if (d.kind === 'plate') {
      const gr = d.ghost.getBoundingClientRect();
      d.ghost.remove();
      const pn = nodes.get(d.id); if (pn) pn.classList.remove('is-dragging');
      if (!d.moved) return;
      motion.from.set(d.id, gr); // плашка доезжает с места, где её отпустили
      const n = document.elementFromPoint(e.clientX, e.clientY);
      const cardN = n && n.closest('.bd-card');
      const p = get(d.id), from = p.card ? get(p.card) : null;
      act(() => {
        if (from) patch(from.id, { order: (get(from.id).order || []).filter(x => x !== p.id) });
        if (cardN) {
          const c = get(cardN.dataset.id);
          const items = $$('.bd-plates > .bd-plate', cardN).filter(x => x.dataset.id !== p.id);
          let idx = items.findIndex(x => { const r = x.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
          if (idx < 0) idx = items.length;
          const order = items.map(x => x.dataset.id);
          order.splice(idx, 0, p.id);
          patch(c.id, { order });
          patch(p.id, { card: c.id });
        } else {
          const w = toWorld(e.clientX - d.ox, e.clientY - d.oy);
          patch(p.id, { card: '', x: Math.round(w.x), y: Math.round(w.y) });
        }
      });
      return;
    }
    if (d.kind === 'bres') {
      const cur = els.get(d.id);
      els.set(d.id, d.start);
      if (d.moved && cur) act(() => patch(d.id, { w: cur.w }));
      else changed(true);
      return;
    }
    if (d.kind === 'bxi') {
      const bn = nodes.get(d.id);
      d.el.classList.remove('is-dragging');
      if (bn) { $$('.is-drop', bn).forEach(x => x.classList.remove('is-drop')); bn.classList.remove('is-drop-end'); }
      if (!d.moved || d.to == null) return;
      const box = get(d.id), list = (box.blocks || []).slice(), j = list.findIndex(b => b.id === d.bid);
      if (j < 0) return;
      const [it] = list.splice(j, 1);
      list.splice(d.to, 0, Object.assign({}, it, { row: 0 }));
      motion.flip = true;
      act(() => patch(box.id, { blocks: list }));
      return;
    }
    if (d.kind === 'resize') {
      const f = els.get(d.id);
      act(() => patch(d.id, { w: f.w, h: f.h }));
      return;
    }
    if (d.kind === 'move' && d.moved) {
      if (d.frame) keepFrame = d.frame;
      // положение — в общий журнал; карточка попала в рамку — теперь её
      const moving = new Set(d.ids), touched = new Set();
      act(() => { d.start.forEach(s => {
        const x = els.get(s.id); if (!x) return;
        const prev = Object.assign({}, x, { x: s.x, y: s.y });
        els.set(s.id, prev);
        const p = { x: x.x, y: x.y };
        if (x.t === 'card' && !d.frame) {
          const n = nodes.get(x.id), h = n ? n.offsetHeight : 160;
          const f = frameFor(x, h, s.fr, moving);
          p.frame = f ? f.id : '';
          if (p.frame) touched.add(p.frame);
          if (f && (f.view || 'free') !== 'free' && f._lanes) {
            // ряды: запоминаем место в ряду этого вида, свободная раскладка не трогается
            p.lx = Object.assign({}, x.lx || {}, { [f.view]: Math.round(x.x) });
            if (s.fr === f.id) { p.x = s.dx0; p.y = s.dy0; }
            const lane = (f._lanes.list || []).find(l => x.y + 30 >= l.y0 && x.y + 30 < l.y1);
            if (lane) {
              if (f.view === 'acts') p.act = lane.key;
              if (f.view === 'lines') p.line = lane.key;
              if (f.view === 'chars' && lane.key) p.who = [lane.key].concat((x.who || []).filter(w => w !== lane.key));
            }
          }
        }
        patch(s.id, p);
      }); growFrames(touched); });
    }
  }
  // поле не прокручивается — только сдвигается (браузер иногда прокручивает его к фокусу)
  vp.addEventListener('scroll', () => { if (vp.scrollLeft || vp.scrollTop) { vp.scrollLeft = 0; vp.scrollTop = 0; } });
  vp.addEventListener('pointerup', endDrag);
  window.addEventListener('pointerup', e => pointers.delete(e.pointerId));
  window.addEventListener('pointercancel', e => pointers.delete(e.pointerId));
  vp.addEventListener('pointercancel', endDrag);
  vp.addEventListener('pointerleave', () => { cursor.on = false; });
  let wheelZ = 0, wheelT = 0;
  vp.addEventListener('wheel', e => {
    if (e.target.closest('.bd-side, .bd-pop')) return;
    e.preventDefault();
    stopCam();
    if (e.ctrlKey || e.metaKey) {
      // колесо мыши (щелчками) — на соседнюю ступень, плавно; щипок тачпада — непрерывно
      const notch = e.deltaMode !== 0 || Math.abs(e.deltaY) >= 40 && Number.isInteger(e.deltaY);
      if (notch) { const base = wheelZ || view.z; wheelZ = zoomStep(base, e.deltaY < 0 ? 1 : -1); zoomTo(e.clientX, e.clientY, wheelZ, true); clearTimeout(wheelT); wheelT = setTimeout(() => { wheelZ = 0; }, 360); }
      else zoomAt(e.clientX, e.clientY, view.z * Math.exp(-e.deltaY * 0.01));
    }
    else { view.x -= e.deltaX * (e.deltaMode ? 20 : 1); view.y -= e.deltaY * (e.deltaMode ? 20 : 1); applyView(); }
  }, { passive: false });
  vp.addEventListener('dblclick', e => {
    const un = document.elementFromPoint(e.clientX, e.clientY);
    if (un && un.closest && un.closest('[data-whisk], .bd-tag, .bd-selbar')) return; // у усов свой двойной щелчок
    const under = document.elementFromPoint(e.clientX, e.clientY);
    if (!under || under.closest('.bd-card, .bd-plate, .bd-blk, .bd-pins, [data-f], button, .bd-frame-h, .bd-l')) return;
    const w = toWorld(e.clientX, e.clientY);
    const c = act(() => newCard(w.x - CARD_W / 2, w.y - 20));
    focusField(c.id, 'title');
  });
  function editTitle(t, x, y) {
    t.focus();
    const rng = x != null && document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y) : null, sl = getSelection();
    sl.removeAllRanges();
    if (rng && t.contains(rng.startContainer)) sl.addRange(rng); else { const r = document.createRange(); r.selectNodeContents(t); sl.addRange(r); }
  }
  // двойной щелчок по надписи или листу — правка с курсором в месте щелчка
  vp.addEventListener('dblclick', e => {
    const u = document.elementFromPoint(e.clientX, e.clientY), bn = u && u.closest && u.closest('.bd-blk');
    if (!bn) return;
    const r = u.closest('[data-rt]') || (bn.classList.contains('k-text') ? $('.bd-txt', bn) : null);
    if (r && document.activeElement !== r) { e.preventDefault(); select(bn.dataset.id); editRich(r, true, e.clientX, e.clientY); }
    else if (bn.classList.contains('k-img')) { const im = get(bn.dataset.id); if (im && im.src) window.open(im.src, '_blank', 'noopener'); }
  });
  vp.addEventListener('dblclick', e => { const u = document.elementFromPoint(e.clientX, e.clientY), t = u && u.closest && u.closest('.bd-card .bd-title'); if (t && document.activeElement !== t) { e.preventDefault(); editTitle(t, e.clientX, e.clientY); } });
  layer.addEventListener('contextmenu', e => {
    const t = e.target.closest('.bd-card .bd-title'); if (!t) return;
    e.preventDefault(); const c = get(t.closest('.bd-card').dataset.id); if (c) { select(c.id); cardMenu(c, t, true); }
  });
  function addAct(a, b) {
    const center = () => { const r = vp.getBoundingClientRect(); return toWorld(r.left + r.width / 2, r.top + r.height / 2.4); };
    if (a === 'frame') { const f = act(() => newFrame('', 'Новый эпизод')); centerOn(f, Math.min(view.z, 0.7)); frameMenu(f, b); }
    if (a === 'card') { const p = center(); const c = act(() => newCard(p.x - CARD_W / 2, p.y)); focusField(c.id, 'title'); }
    if (a === 'note') { const p = center(); const n = act(() => create({ id: uid('p'), t: 'plate', card: '', k: 'q', text: '', x: Math.round(p.x - 110), y: Math.round(p.y) })); focusField(n.id, 'text'); }
    // из меню — в середину экрана, но на свободное место: не поверх карточек
    if (a === 'text') { const p = center(), q = findFree(p.x - 60 / view.z, p.y, 220 / view.z, 50 / view.z), t = newText(q.x, q.y); if (t) showIfHidden([t]); }
    if (a === 'box') { const p = center(), k = Math.max(1, Math.min(4, 1 / Math.max(view.z, 0.25))), q = findFree(p.x - 190 * k, p.y, 380 * k, 200 * k), x = newBox(q.x, q.y); if (x) showIfHidden([x]); }
    if (a === 'img') { if (needScript()) return; const p = center(); pickFiles(fs => addImages(fs, { x: p.x - 160 / view.z, y: p.y }, true)); }
  }
  // поле в правку — сразу, без таймера: буквы, набранные следом, должны попасть в поле, а не в клавиши доски
  function focusField(id, f) { render(); const n = nodes.get(id), el = n && $('[data-f=' + f + ']', n); if (el) { if (el.closest('.bd-meta')) n.classList.add('show-meta'); if (el.matches('.bd-card .bd-title')) editTitle(el); else el.focus(); } }
  // клики по кнопкам на доске
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-a]');
    const lg = e.target.closest('.bd-l');
    if (lg && !b) { const l = get(lg.dataset.id); if (l) { select(l.id); linkMenu(l, { left: e.clientX - 60, top: e.clientY, bottom: e.clientY + 4 }); } return; }
    const vb = e.target.closest('[data-view]');
    if (vb) {
      const f = get(vb.closest('.bd-frame').dataset.id), v = vb.dataset.view;
      if ((f.view || 'free') === v) return;
      motion.stagger = true; act(() => patch(f.id, { view: v }));
      if (v !== 'free' && !prefs.viewTold) { prefs.viewTold = 1; savePrefs(); toast('У каждого вида своя раскладка. Перестановки в рядах не сдвинут карточки в «свободно» — вернётесь, и всё будет на своих местах.'); }
      return;
    }
    if (!b || side.contains(b)) return;
    const a = b.dataset.a, host = b.closest('[data-id]'), el = host && get(host.dataset.id);
    const center = () => { const r = vp.getBoundingClientRect(); return toWorld(r.left + r.width / 2, r.top + r.height / 2.4); };
    if (a === 'close') close();
    if (a === 'addmenu') {
      pop(b, menu([{ m: 'card', t: 'сцену', d: 'карточка сцены', k: 'N' }, { m: 'note', t: 'заметку', d: 'плашка на поле, не в сцене', k: 'T' }, { m: 'frame', t: 'эпизод', d: 'рамка для сцен', k: 'F' }, '-',
        { m: 'text', t: 'надпись', d: 'текст в любом месте поля', k: 'W' }, { m: 'img', t: 'картинку', d: 'файл, перетаскивание или буфер', k: 'I' }, { m: 'box', t: 'лист', d: 'заголовки, текст и картинки одним блоком', k: 'B' }]), m => {
        hidePop(); addAct(m.dataset.m, b);
      });
      return;
    }
    if (a === 'frame' || a === 'card' || a === 'note') { addAct(a, b); return; }
    if (a === 'linkmode') setLinkMode(!linkMode);
    if (a === 'cmmode') setCmMode(!cmMode);
    if (a === 'bxadd' && el) { bxAdd(el, b.dataset.k); return; }
    if (a === 'bxmenu' && el) { bxMenu(el, b.closest('[data-bid]').dataset.bid, b); return; }
    if (a === 'laneed') { const fr = get(b.closest('[data-id]').dataset.id); if (fr) actsEditor(fr, b, +b.dataset.i); return; }
    if (a === 'sidetab') { openSide(b.dataset.p); return; }
    if (a === 'guns') { if (!side.hidden && side.dataset.panel === 'guns') closeSide(); else openSide('guns'); }
    if (a === 'chars') { if (!side.hidden && side.dataset.panel === 'chars') closeSide(); else openSide('chars'); }
    if (a === 'coach') { if (!side.hidden && side.dataset.panel === 'coach') closeSide(); else openCoach(coach.tab); }
    if (a === 'copath') openCoach('path');
    if (a === 'undo') undo();
    if (a === 'redo') redo();
    if (a === 'selalign') alignRows([...sel]);
    if (a === 'seldel') deleteIds([...sel].filter(id => get(id)));
    if (a === 'selnone') select(null);
    if (a === 'more') moreMenu(b);
    if (a === 'eplist') epMenu(b);
    if (a === 'import') { b.disabled = true; importAll().finally(() => { b.disabled = false; }); }
    if (a === 'zin' || a === 'zout') {
      const r = vp.getBoundingClientRect();
      zoomTo(r.left + r.width / 2, r.top + r.height / 2, zoomStep(camTarget || view.z, a === 'zin' ? 1 : -1), true);
    }
    if (a === 'fit') fitTo(bbox([...all('frame'), ...all('card').filter(c => !folded(c)), ...all('plate').filter(p => !p.card), ...[...els.values()].filter(isBlk)]), 1.2, !e.detail ? false : true);
    if (!el) return;
    if (a === 'pdone' && el.t === 'plate') { act(() => patch(el.id, { done: !el.done })); return; }
    if (a === 'qconv' && el.t === 'plate') { act(() => patch(el.id, { k: 'desc', ask: null })); toast('Ответ стал описанием. Вопрос можно вернуть: Ctrl+Z', () => undo()); return; }
    if (a === 'tagdel') { const nm = b.closest('.bd-tag').dataset.tag; act(() => patch(el.id, { who: (el.who || []).filter(x => x !== nm) })); }
    if (a === 'cmenu') cardMenu(el, b);
    if (a === 'pmenu') plateMenu(el, b);
    if (a === 'fmenu') frameMenu(el, b);
    if (a === 'ffold') { foldFrame(el, !el.fold); return; }
    if (a === 'fnew') { addMissing(el); return; }
    if (a === 'fnewno') { addMissing(el, true); return; }
    if (a === 'addplate') addPlateMenu(el, b);
    if (a === 'tedit') { editTitle($('.bd-title', b.closest('.bd-card'))); return; }
    if (a === 'metashow') { const on = b.closest('.bd-card').classList.toggle('show-meta'); b.setAttribute('aria-expanded', on); b.textContent = on ? 'скрыть пустое' : '+ сведения'; }
    if (a === 'status') { const ks = Object.keys(STATUS); act(() => patch(el.id, { status: ks[(ks.indexOf(el.status || 'idea') + 1) % ks.length] })); }
    if (a === 'top') {
      const i = +b.dataset.i, key = 'top' + i, names = (el.who || []).slice();
      if (el[key] && !names.includes(el[key])) names.push(el[key]);
      pop(b, '<p class="bd-pop-h">' + (i ? 'Кто сверху в конце' : 'Кто сверху в начале') + '</p>' + menu([...names.map(nm => ({ m: 'n:' + nm, t: nm, on: el[key] === nm })), '-', { m: 'n:', t: 'не ясно', on: !el[key] }]), x => {
        const v = x.dataset.m.slice(2); hidePop(); act(() => patch(el.id, { [key]: v || null }));
      });
    }
    if (a === 'sign') act(() => patch(el.id, { sign: el.sign === '+' ? '-' : el.sign === '-' ? '' : '+' }));
    if (a === 'scene') { if (el.scene && el.scene.sid && sceneBySid(el.scene.ep, el.scene.sid)) goText(el); else if (el.scene && el.scene.sid) linkScenePicker(el, b); else makeScene(el); }
    if (a === 'mark') markMenu(el, +b.dataset.i, b);
    if (a === 'hint') { const h = HINT_TEXT[b.dataset.h]; pop(b, '<div class="bd-hintpop"><p class="bd-hintpop-h">' + esc(h[0]) + '</p><p>' + esc(h[1]) + '</p></div>', () => {}, { noFocus: true }); }
  });
  const searchIn = $('[data-a=search]', root);
  // ряд инструментов, который не влез (телефон, планшет), листается — край, за которым есть ещё, тает
  const toolsEl = $('.bd-tools', root);
  const toolsEdge = () => {
    const more = toolsEl.scrollWidth - toolsEl.clientWidth;
    toolsEl.classList.toggle('more-r', more > 2 && toolsEl.scrollLeft < more - 2);
    toolsEl.classList.toggle('more-l', toolsEl.scrollLeft > 2);
  };
  toolsEl.addEventListener('scroll', toolsEdge, { passive: true });
  addEventListener('resize', toolsEdge);
  new ResizeObserver(toolsEdge).observe(toolsEl);
  searchIn.addEventListener('input', () => { const n = search(searchIn.value); searchIn.setAttribute('aria-label', n ? 'найдено: ' + n : 'поиск по доске'); });
  searchIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); nextHit(); } if (e.key === 'Escape') { searchIn.value = ''; search(''); searchIn.blur(); } });

  // ── Клавиши ──────────────────────────────────────────────
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.code === 'KeyB') {
      if (!hasToken()) return;
      e.preventDefault();
      if (isOpen()) close(); else openFromScene();
      return;
    }
    if (!isOpen()) return;
    const typing = e.target.closest && e.target.closest('input, textarea, [contenteditable=true], [contenteditable=plaintext-only]');
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' && !typing) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY' && !typing) { e.preventDefault(); redo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyA' && !typing) { e.preventDefault(); sel.clear(); [...all('card'), ...all('plate').filter(p => !p.card), ...[...els.values()].filter(isBlk)].forEach(x => sel.add(x.id)); changed(true); return; }
    if (e.key === 'Escape' && (cmMode || !cpop.hidden)) { setCmMode(false); closeThread(); return; }
    // режим комментария с клавиатуры: Enter — к выбранному блоку (или в середину экрана)
    if (cmMode && e.key === 'Enter' && !typing) {
      e.preventDefault();
      const one = sel.size === 1 ? get([...sel][0]) : null, b = one && boxOf(one), r = vp.getBoundingClientRect();
      const w = b ? { x: b.x + b.w - 16, y: b.y + 12 } : toWorld(r.left + r.width / 2, r.top + r.height / 2);
      cmDraft = Object.assign({ t: 'cmt' }, b ? { x: Math.round(w.x), y: Math.round(w.y), on: one.id, dx: Math.round(w.x - b.x), dy: Math.round(w.y - b.y) } : { x: Math.round(w.x), y: Math.round(w.y), on: '', dx: 0, dy: 0 });
      setCmMode(false); cmOpen = ''; renderPins(); showThread();
      return;
    }
    if (e.key === 'Escape') { if (!tipEl.hidden && e.target.closest && e.target.closest('[data-f]')) tipHide(); if (!popEl.hidden) hidePop(); else if (linkFrom) { linkFrom = null; vp.classList.remove('is-linkfrom'); toast('Связь отменена'); } else if (linkMode) setLinkMode(false); else if (!side.hidden) closeSide(); else if (sel.size) select(null); return; }
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    const at = () => { const w = cursor.on ? { x: cursor.x, y: cursor.y } : (() => { const r = vp.getBoundingClientRect(); return toWorld(r.left + r.width / 2, r.top + r.height / 2.4); })(); return w; };
    if (k === 'n' || k === 'т') { e.preventDefault(); const w = at(); const c = act(() => newCard(w.x - CARD_W / 2, w.y - 20)); focusField(c.id, 'title'); }
    else if (k === 't' || k === 'е') { e.preventDefault(); const w = at(); const n = act(() => create({ id: uid('p'), t: 'plate', card: '', k: 'q', text: '', x: Math.round(w.x - 110), y: Math.round(w.y - 20) })); focusField(n.id, 'text'); }
    else if (k === 'f' || k === 'а') { e.preventDefault(); addAct('frame', $('[data-a=addmenu]', root)); }
    else if (k === 'l' || k === 'д') setLinkMode(!linkMode);
    else if (k === 'w' || k === 'ц') { e.preventDefault(); const w = at(); newText(w.x, w.y - 14 / view.z); }
    else if (k === 'b' || k === 'и') { e.preventDefault(); const w = at(); newBox(w.x, w.y); }
    else if (k === 'i' || k === 'ш') { e.preventDefault(); if (!needScript()) { const w = at(); pickFiles(fs => addImages(fs, w, true)); } }
    else if (k === 'c' || k === 'с') { e.preventDefault(); setCmMode(!cmMode); }
    else if (k === 'g' || k === 'п') $('[data-a=guns]', root).click();
    else if (k === 'h' || k === 'р') $('[data-a=coach]', root).click();
    else if (k === '/' || k === '.') { e.preventDefault(); searchIn.focus(); }
    else if (k === '0') fitTo(bbox([...all('frame'), ...all('card').filter(c => !folded(c)), ...all('plate').filter(p => !p.card), ...[...els.values()].filter(isBlk)]));
    else if (k === '+' || k === '=') $('[data-a=zin]', root).click();
    else if (k === '-') $('[data-a=zout]', root).click();
    else if ((e.key === 'Delete' || e.key === 'Backspace') && sel.size) { e.preventDefault(); deleteIds([...sel]); }
    // стрелки — по карточкам: ← → по порядку сцен, ↑ ↓ — в соседний ряд; Enter — править название
    else if (/^Arrow/.test(e.key)) {
      const cur = sel.size === 1 ? get([...sel][0]) : null;
      const cards = framesSorted().filter(f => !f.fold).flatMap(f => cardsIn(f.id)).concat(all('card').filter(c => !get(c.frame)));
      if (!cards.length) return;
      e.preventDefault();
      let next = null;
      if (!cur || cur.t !== 'card') next = cards[0];
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') next = cards[cards.indexOf(cur) + (e.key === 'ArrowRight' ? 1 : -1)];
      else {
        const dn = e.key === 'ArrowDown', cy = cur.y || 0, cx = cur.x || 0;
        const cand = cards.filter(c => c !== cur && (dn ? (c.y || 0) > cy + ROW_TOL / 2 : (c.y || 0) < cy - ROW_TOL / 2));
        cand.sort((a, b) => Math.abs((a.y || 0) - cy) - Math.abs((b.y || 0) - cy) || Math.abs((a.x || 0) - cx) - Math.abs((b.x || 0) - cx));
        const rowY = cand.length ? cand[0].y || 0 : 0;
        next = cand.filter(c => Math.abs((c.y || 0) - rowY) < ROW_TOL).sort((a, b) => Math.abs((a.x || 0) - cx) - Math.abs((b.x || 0) - cx))[0];
      }
      if (!next) return;
      select(next.id);
      const n = nodes.get(next.id), r = n && n.getBoundingClientRect(), vr = vp.getBoundingClientRect();
      if (!r || r.left < vr.left || r.right > vr.right || r.top < vr.top || r.bottom > vr.bottom) centerOn(next, Math.max(view.z, 0.6));
    }
    else if (e.key === 'Enter' && sel.size === 1) { const c = get([...sel][0]); if (c && c.t === 'card') { e.preventDefault(); focusField(c.id, 'title'); } }
  });

  // ── Открыть и закрыть ────────────────────────────────────
  function open(focus) {
    if (!hasToken()) return;
    root.hidden = false;
    root.classList.remove('is-in'); void root.offsetWidth; root.classList.add('is-in');
    document.documentElement.classList.add('board-open');
    // подсказка, как двигать и приближать, — первые три раза; дальше она только занимает угол
    prefs.zhintN = (prefs.zhintN || 0) + 1; savePrefs();
    $('.bd-zhint', root).hidden = prefs.zhintN > 3;
    $('.bd-work-t', root).textContent = (window.Works && Works.current() ? Works.current().name : 'Низкий порог');
    if (location.hash !== '#board') history.replaceState(null, '', location.pathname + location.search + '#board');
    applyView();
    if (!loaded) setStatus('загружаю…', 'wait');
    sync().then(() => {
      if (syncFromText()) changed();
      render();
      // к текущей сцене — только если её не видно; масштаб тот, что был (если с него вообще можно читать)
      if (focus) { const e = get(focus), n = e && nodes.get(e.id); if (e) { const r = n && n.getBoundingClientRect(), vr = vp.getBoundingClientRect(); if (!r || r.right < vr.left || r.left > vr.right || r.bottom < vr.top || r.top > vr.bottom) centerOn(e, view.z >= 0.25 ? view.z : 0.6); select(e.id); } }
      else if (drawn() && !localStorage.getItem(VKEY)) startView();
      loop();
    });
    setTimeout(() => vp.focus({ preventScroll: true }), 0);
  }
  function close() {
    if (!isOpen()) return;
    root.hidden = true;
    hidePop(); tipHide();
    document.documentElement.classList.remove('board-open');
    if (location.hash === '#board') history.replaceState(null, '', location.pathname + location.search);
    cursor.on = false;
    sync({ bye: false }).then(() => { apiPost({ action: 'board_flush', token: getToken(), scope: SCOPE }).catch(() => {}); loop(); });
    markText();
  }
  // из текста: карточка текущей сцены (создаётся, если её ещё нет)
  async function openFromScene() {
    if (!loaded) await sync();
    const page = document.querySelector('.scene-page.current');
    if (!drawn()) { open(); return; } // пустая доска: сначала предложим разложить весь текст
    if (!page || document.getElementById('title-screen') && !document.getElementById('title-screen').classList.contains('hidden')) { open(); return; }
    const c = cardForScene(currentEpisode, currentScene);
    open(c && c.id);
  }

  // пока открыта доска, текст сценария за ней не должен получать ввод с клавиатуры
  document.addEventListener('focusin', e => {
    if (!isOpen() || root.contains(e.target) || (e.target.closest && e.target.closest('.dr-toast, #pass-plaque, #confirm-plaque, #url-plaque'))) return;
    if (e.target.isContentEditable || e.target.closest('#scene-container, #title-screen')) vp.focus({ preventScroll: true });
  });
  // кнопка в верхней панели редактора
  const group = document.getElementById('editor-group');
  const topBtn = document.createElement('button');
  topBtn.id = 'board-btn';
  topBtn.type = 'button';
  topBtn.className = 'top-ico';
  topBtn.hidden = true;
  topBtn.setAttribute('aria-label', 'доска сценария');
  topBtn.setAttribute('data-tip', 'доска сценария · Ctrl+Shift+B');
  topBtn.innerHTML = I.board;
  topBtn.addEventListener('click', () => openFromScene());
  if (group) group.insertBefore(topBtn, document.getElementById('history-btn') || group.firstChild);
  let wasEd = null;
  function syncEd() {
    const on = isEd();
    if (on === wasEd) return;
    wasEd = on;
    topBtn.hidden = !on;
    if (on) { loop(); if (!loaded) sync().then(markText); }
    else { close(); markText(); }
  }
  new MutationObserver(syncEd).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  syncEd();
  // адрес с #board открывает доску (хеш другие скрипты на миг убирают — проверяем чуть позже)
  setTimeout(() => { if (location.hash === '#board' && hasToken()) open(); }, 900);
  window.addEventListener('hashchange', () => { if (location.hash === '#board' && hasToken() && !isOpen()) open(); });
  window.addEventListener('pagehide', () => { if (dirty.size && navigator.sendBeacon) navigator.sendBeacon(API_URL, JSON.stringify({ action: 'board_sync', token: getToken(), scope: SCOPE, since: rev, els: [...dirty.values()], sid, bye: true })); });

  // ── В тексте: кнопка «на доску» у сцены и значки ружей ───
  let textT = 0;
  // ── Набросок в полях текста ──────────────────────────────
  // Плашки карточки — пунктами слева от текста сцены, как пометки на полях. Пункт стоит напротив
  // своего абзаца (привязка — по началу абзаца, с запасом по номеру), без привязки — следом за
  // предыдущим. Галочка «написано», правка пункта идёт на доску, ручкой пункт переносят к другому
  // абзацу. Слой — поверх текста: в сцену не сохраняется (как значок доски и ружья), читатели его не видят.
  let omT = 0;
  const omSave = () => { clearTimeout(omT); omT = setTimeout(() => sync(), 700); };
  const OM_SKIP = '.bd-sbtn, .bd-gm, .bd-om, .sd-mark, .a-note, .scene-title, .scene-label, .rate-wrap, .bookmark-ribbon, .player, script, style';
  // абзацы сцены: строки внутри .block и всё, что стоит в сцене само по себе; пустые строки-отбивки не в счёт
  const omBlocks = inner => [...inner.children].flatMap(el => el.classList.contains('block') ? [...el.children] : [el])
    .filter(el => !el.matches(OM_SKIP) && !el.classList.contains('np-blank') && (el.textContent.trim() || el.querySelector('img, video, iframe, figure')));
  const omFp = el => String(el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 48);
  function omResolve(blocks, at) {
    if (!at || !blocks.length) return null;
    let best = null, bd = Infinity;
    blocks.forEach((b, i) => { if (at.t && omFp(b) === at.t && Math.abs(i - (at.i || 0)) < bd) { bd = Math.abs(i - (at.i || 0)); best = b; } });
    if (best) return best;
    return at.i != null && blocks[Math.min(at.i, blocks.length - 1)] || null;
  }
  const OM_KIND = { desc: 'описание', line: 'реплика', beat: 'шаг сцены', gcd: 'цель · конфликт · исход', q: 'вопрос к себе' };
  function omFields(p) {
    if (p.k === 'line') return '<span class="bd-on-who">' + esc((p.who || '').toUpperCase() || 'КТО') + '</span>' + omF(p, 'text', 'что говорит');
    if (p.k === 'gcd') return '<span class="bd-on-row"><i>цель</i>' + omF(p, 'goal', 'чего хочет') + '</span><span class="bd-on-row"><i>конфликт</i>' + omF(p, 'conflict', 'что мешает') + '</span><span class="bd-on-row"><i>исход</i>' + omF(p, 'outcome', 'чем кончится') + '</span>';
    if (p.k === 'beat') return '<span class="bd-on-lb"' + (p.label ? '' : ' hidden') + '>' + esc(p.label || '') + '</span>' + omF(p, 'text', 'что происходит');
    if (p.k === 'q') return (p.ask != null ? '<span class="bd-on-ask">' + esc(p.ask) + '</span>' : '') + omF(p, 'text', p.ask != null ? 'ответ' : 'вопрос');
    return omF(p, 'text', 'что происходит');
  }
  const omF = (p, f, ph) => '<span class="bd-on-f" data-of="' + f + '" contenteditable="plaintext-only" spellcheck="true" data-ph="' + esc(ph) + '">' + esc(p[f] || '') + '</span>';
  function markOutline(inner, card) {
    const page = inner.parentElement;
    let om = inner.querySelector(':scope > .bd-om');
    const ps = card ? platesOf(card) : [];
    if (!ps.length) { if (om) om.remove(); page.classList.remove('has-om'); return; }
    if (!om) {
      inner.insertAdjacentHTML('afterbegin', '<div class="bd-om" contenteditable="false" aria-label="набросок сцены с доски"></div>');
      om = inner.querySelector(':scope > .bd-om');
      ['keydown', 'keypress', 'keyup', 'beforeinput', 'input', 'paste', 'cut', 'compositionstart', 'compositionend'].forEach(t => om.addEventListener(t, e => e.stopPropagation()));
      new ResizeObserver(() => omLayout(inner)).observe(inner);
    }
    om.dataset.card = card.id;
    const done = ps.filter(p => p.done).length;
    const head = '<div class="bd-on-head"><span>набросок с доски · <b>' + done + ' из ' + ps.length + '</b></span><button type="button" class="bd-on-board" data-om="board" title="вернуться к карточке на доске">на доску ↗</button></div>';
    let next = ps.find(p => !p.done);
    // пункты пересоздаются только при смене состава; текст поля, в котором печатают, не трогаем
    const sig = ps.map(p => p.id + ':' + (p.k || 'desc') + (p.ask != null ? '?' : '')).join('|');
    if (om.dataset.sig !== sig) {
      om.dataset.sig = sig;
      om.innerHTML = head + ps.map((p, i) => '<div class="bd-on k-' + (p.k || 'desc') + '" data-pid="' + p.id + '">' +
        '<span class="bd-on-grip" data-om="grip" title="тяните к абзацу, которому соответствует пункт" aria-hidden="true">' + I.grip + '</span>' +
        '<button type="button" class="bd-on-pin" data-om="pin" title="привязать к абзацу: щёлкните значок, потом абзац" aria-label="привязать пункт к абзацу"><svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><circle cx="6" cy="6" r="3.6"/><circle cx="6" cy="6" r="0.9" fill="currentColor"/><path d="M6 .6v1.6M6 9.8v1.6M.6 6h1.6M9.8 6h1.6"/></svg></button>' +
        '<span class="bd-on-k">' + (i + 1) + ' · ' + esc(OM_KIND[p.k || 'desc']) + '</span>' +
        '<span class="bd-on-body">' + omFields(p) + '</span>' +
        '<button type="button" class="bd-on-ck" data-om="done" aria-label="написано" title="отметить: этот пункт уже написан текстом"></button></div>').join('');
    } else {
      const h = om.querySelector('.bd-on-head'); if (h && h.outerHTML !== head) h.outerHTML = head;
      ps.forEach(p => {
        const n = om.querySelector('[data-pid="' + p.id + '"]');
        if (!n) return;
        n.querySelectorAll('[data-of]').forEach(f => { if (document.activeElement !== f && f.textContent !== (p[f.dataset.of] || '')) f.textContent = p[f.dataset.of] || ''; });
        const who = n.querySelector('.bd-on-who'); if (who) who.textContent = (p.who || '').toUpperCase() || 'КТО';
        const lb = n.querySelector('.bd-on-lb'); if (lb) { lb.textContent = p.label || ''; lb.hidden = !p.label; }
        const ask = n.querySelector('.bd-on-ask'); if (ask && ask.textContent !== (p.ask || '')) ask.textContent = p.ask || '';
      });
    }
    ps.forEach(p => { const n = om.querySelector('[data-pid="' + p.id + '"]'); if (!n) return; n.classList.toggle('is-done', !!p.done); n.classList.toggle('is-next', p === next); const ck = n.querySelector('.bd-on-ck'); ck.setAttribute('aria-pressed', String(!!p.done)); });
    page.classList.add('has-om');
    omLayout(inner);
  }
  // Набросок едет вместе с экраном: вверху сцены — списком; при прокрутке вниз пункт, дошедший до
  // своего абзаца, «высаживается» и встаёт напротив него, остальные едут дальше; при прокрутке вверх
  // пункты снова подхватываются в список. Положение — непрерывная функция прокрутки, без скачков.
  function omLayout(inner) {
    const om = inner.querySelector(':scope > .bd-om'), card = om && get(om.dataset.card);
    if (!om || !card || !inner.offsetParent) return;
    if (getComputedStyle(om).position === 'static') return; // узкий экран — список над текстом
    const blocks = omBlocks(inner), ir = inner.getBoundingClientRect();
    const notes = [...inner.querySelectorAll('.a-note .a-note-t')].map(t => { const r = t.getBoundingClientRect(); return [r.top - ir.top, r.bottom - ir.top]; });
    const head = om.querySelector('.bd-on-head');
    // набросок начинается под заголовком сцены — выше поля заняты строкой навигации
    const t0 = blocks.length ? Math.max(0, blocks[0].getBoundingClientRect().top - ir.top) : 0;
    om.style.top = t0 + 'px';
    const GAPV = 10, vt = Math.max(t0, -ir.top + 96); // верх видимой части сцены (под панелью)
    const items = platesOf(card).map(p => {
      const n = om.querySelector('[data-pid="' + p.id + '"]'), b = n && omResolve(blocks, p.at);
      if (n) n.classList.toggle('is-anchored', !!b);
      return n ? { n, a: b ? b.getBoundingClientRect().top - ir.top : Infinity } : null;
    }).filter(Boolean);
    // непривязанный пункт между привязанными — его место сразу после предыдущего (в начале — у начала
    // сцены); непривязанные в хвосте едут со списком до конца сцены: это то, что ещё предстоит написать
    let lastA = -1; items.forEach((it, i) => { if (isFinite(it.a)) lastA = i; });
    let prevA = t0;
    items.forEach((it, i) => { if (isFinite(it.a)) prevA = it.a; else if (i < lastA) it.a = prevA; });
    const hh = head ? head.offsetHeight + GAPV : 0;
    items.forEach(it => { it.h = it.n.offsetHeight; });
    const stack = items.reduce((s, it) => s + it.h + GAPV, t0 + hh);
    const pad = Math.max(0, Math.round(stack - inner.offsetHeight + 24));
    inner.parentElement.style.setProperty('--om-pad', pad + 'px');
    const bottom = inner.offsetHeight + pad;
    // раскладка при данных препятствиях (пометки автора на полях и, если надо, шапка наброска)
    function place(obst) {
      let cur = vt + hh, prev = t0 + hh - GAPV;
      items.forEach(it => {
        it.list = !(it.a <= cur);
        let y = Math.max(it.list ? cur : it.a, prev + GAPV);
        for (let k = 0; k < 8; k++) { const hit = obst.find(([t, bt]) => y < bt + 6 && y + it.h > t - 6); if (!hit) break; y = hit[1] + 8; }
        it.y = y; prev = y + it.h;
        if (it.list) cur = prev + GAPV;
      });
      // внизу сцены список упирается в её конец и не уезжает дальше
      let limit = bottom;
      for (let k = items.length - 1; k >= 0; k--) {
        const it = items[k];
        if (it.list && it.y + it.h > limit) it.y = Math.max(t0, limit - it.h);
        limit = Math.min(limit, it.y - GAPV);
      }
    }
    place(notes);
    // шапка с «на доску» всегда под рукой: над первым пунктом списка, а если все на местах — у верха
    // экрана, и тогда высаженные пункты её обходят
    let hy = t0;
    if (head) {
      const f = items.find(it => it.list);
      if (f) hy = Math.max(t0, f.y - hh);
      else { hy = Math.max(t0, Math.min(vt, bottom - hh)); place(notes.concat([[hy, hy + hh - GAPV]])); }
      head.style.setProperty('--y', Math.round(hy - t0) + 'px');
    }
    items.forEach(it => {
      it.n.style.setProperty('--y', Math.round(it.y - t0) + 'px');
      const was = it.n.classList.contains('is-floating');
      it.n.classList.toggle('is-floating', it.list);
      if (was && !it.list && om.classList.contains('is-live') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        it.n.classList.remove('is-land'); void it.n.offsetWidth; it.n.classList.add('is-land');
      }
    });
  }
  let omScrollQ = 0, omLiveT = 0;
  window.addEventListener('scroll', () => {
    if (omScrollQ) return;
    omScrollQ = requestAnimationFrame(() => {
      omScrollQ = 0;
      $$('#scene-container .scene-page.has-om > .scene-inner').forEach(inner => {
        const om = inner.querySelector(':scope > .bd-om'); if (!om) return;
        om.classList.add('is-live'); clearTimeout(omLiveT); omLiveT = setTimeout(() => $$('.bd-om.is-live').forEach(x => x.classList.remove('is-live')), 160);
        omLayout(inner);
      });
    });
  }, { capture: true, passive: true });
  // поля пункта → плашка на доске
  document.addEventListener('input', e => {
    const f = e.target.closest && e.target.closest('.bd-om [data-of]');
    if (!f) return;
    const n = f.closest('[data-pid]'), p = n && get(n.dataset.pid);
    if (!p) return;
    patch(p.id, { [f.dataset.of]: f.textContent });
    changed(); omSave();
    omLayout(n.closest('.scene-inner'));
  }, true);
  document.addEventListener('keydown', e => {
    const f = e.target.closest && e.target.closest('.bd-om [data-of]');
    if (!f) return;
    if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) { e.preventDefault(); f.blur(); }
  }, true);
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('.bd-om [data-om]');
    if (!b) return;
    const om = b.closest('.bd-om'), card = get(om.dataset.card);
    if (b.dataset.om === 'board' && card) { e.preventDefault(); open(card.id); }
    if (b.dataset.om === 'done') {
      e.preventDefault();
      const p = get(b.closest('[data-pid]').dataset.pid);
      if (p) { act(() => patch(p.id, { done: !p.done })); omSave(); }
    }
  }, true);
  // ручка: перенести пункт к другому абзацу
  let omDrag = null;
  document.addEventListener('pointerdown', e => {
    const g = e.target.closest && e.target.closest('.bd-om [data-om=grip]');
    if (!g) return;
    e.preventDefault();
    const n = g.closest('[data-pid]'), inner = n.closest('.scene-inner');
    omDrag = { n, inner, y0: e.clientY, top0: parseFloat(n.style.getPropertyValue('--y')) || 0 };
    n.classList.add('is-drag');
    g.setPointerCapture && g.setPointerCapture(e.pointerId);
  }, true);
  document.addEventListener('pointermove', e => {
    if (!omDrag) return;
    omDrag.n.style.setProperty('--y', (omDrag.top0 + e.clientY - omDrag.y0) + 'px');
    const blocks = omBlocks(omDrag.inner);
    blocks.forEach(b => b.classList.remove('bd-om-target'));
    const b = blocks.find(x => { const r = x.getBoundingClientRect(); return e.clientY >= r.top - 6 && e.clientY <= r.bottom + 6; });
    if (b) b.classList.add('bd-om-target');
    omDrag.target = b || null;
  }, true);
  document.addEventListener('pointerup', e => {
    if (!omDrag) return;
    const d = omDrag; omDrag = null;
    d.n.classList.remove('is-drag');
    const blocks = omBlocks(d.inner);
    blocks.forEach(b => b.classList.remove('bd-om-target'));
    const p = get(d.n.dataset.pid), card = p && get(p.card);
    if (!p || !card) return;
    if (Math.abs(e.clientY - d.y0) < 4) { omLayout(d.inner); return; }
    omAnchor(p, card, blocks, d.target);
  }, true);
  // привязать пункт к абзацу (или открепить, если абзаца нет); плашки на доске встают в порядке текста
  function omAnchor(p, card, blocks, target) {
    const i = target ? blocks.indexOf(target) : -1;
    act(() => {
      patch(p.id, { at: i >= 0 ? { t: omFp(target), i } : null });
      const pos = q => { const b = omResolve(blocks, (q.id === p.id ? get(p.id) : q).at); return b ? blocks.indexOf(b) : null; };
      let last = -1;
      const keyed = platesOf(get(card.id)).map((q, k) => { const v = pos(q); if (v != null) last = v; return { id: q.id, key: v != null ? v : last + 0.5, k }; });
      keyed.sort((a, b) => a.key - b.key || a.k - b.k);
      patch(card.id, { order: keyed.map(x => x.id) });
    });
    omSave();
    toast(i >= 0 ? 'Пункт встал напротив абзаца' : 'Пункт откреплён и идёт со списком');
  }
  // щелчок по значку пункта, потом по абзацу — привязать; ещё раз по значку — открепить; Esc — отмена
  let omBind = null;
  function omBindStop() { if (!omBind) return; omBind.n.classList.remove('is-binding'); document.documentElement.classList.remove('om-binding'); omBind = null; }
  document.addEventListener('click', e => {
    const pin = e.target.closest && e.target.closest('.bd-om [data-om=pin]');
    if (pin) {
      e.preventDefault(); e.stopPropagation();
      const n = pin.closest('[data-pid]'), inner = n.closest('.scene-inner'), p = get(n.dataset.pid), card = p && get(p.card);
      if (!p || !card) return;
      if (omBind && omBind.n === n) { omBindStop(); if (p.at) omAnchor(p, card, omBlocks(inner), null); return; }
      omBindStop();
      omBind = { n, inner, p, card };
      n.classList.add('is-binding'); document.documentElement.classList.add('om-binding');
      toast(p.at ? 'Щёлкните абзац, напротив которого встанет пункт. Ещё раз по значку — открепить, Esc — отмена' : 'Щёлкните абзац, напротив которого встанет пункт. Esc — отмена');
      return;
    }
    if (!omBind) return;
    const blocks = omBlocks(omBind.inner), b = blocks.find(x => x.contains(e.target));
    if (b) { e.preventDefault(); e.stopPropagation(); const B = omBind; omBindStop(); omAnchor(get(B.p.id), get(B.card.id), blocks, b); }
    else if (!(e.target.closest && e.target.closest('.bd-om'))) omBindStop();
  }, true);
  document.addEventListener('keydown', e => { if (omBind && e.key === 'Escape') { e.preventDefault(); omBindStop(); } }, true);
  document.addEventListener('mouseover', e => {
    if (!omBind) return;
    $$('.bd-om-target', omBind.inner).forEach(x => x.classList.remove('bd-om-target'));
    const b = omBlocks(omBind.inner).find(x => x.contains(e.target)); if (b) b.classList.add('bd-om-target');
  });
  // «к тексту»: первый ненаписанный пункт — курсор в конец его абзаца
  function omFocusNext(cardId) {
    const om = document.querySelector('.scene-page:not([hidden]) .bd-om[data-card="' + cardId + '"]') || document.querySelector('.bd-om[data-card="' + cardId + '"]');
    const card = get(cardId);
    if (!om || !card) return;
    const inner = om.closest('.scene-inner'), blocks = omBlocks(inner);
    const p = platesOf(card).find(x => !x.done);
    const n = p && om.querySelector('[data-pid="' + p.id + '"]');
    const b = (p && omResolve(blocks, p.at)) || blocks[blocks.length - 1];
    if (b) {
      const r = document.createRange(); r.selectNodeContents(b); r.collapse(false);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      const page = inner.closest('[contenteditable=true]'); if (page) page.focus({ preventScroll: true });
      s.removeAllRanges(); s.addRange(r);
    }
    (n || om).scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    if (n) { n.classList.remove('is-flash'); void n.offsetWidth; n.classList.add('is-flash'); }
  }
  addEventListener('resize', () => { $$('#scene-container .scene-page.has-om > .scene-inner').forEach(omLayout); });

  function markText() {
    const ed = isEd();
    $$('#scene-container .scene-page > .scene-inner').forEach(inner => {
      const page = inner.parentElement, idx = +page.dataset.idx;
      let btn = inner.querySelector(':scope > .bd-sbtn');
      if (!ed) { if (btn) btn.remove(); const gm = inner.querySelector(':scope > .bd-gm'); if (gm) gm.remove(); const om = inner.querySelector(':scope > .bd-om'); if (om) om.remove(); page.classList.remove('has-om'); return; }
      if (!btn) {
        inner.insertAdjacentHTML('afterbegin', '<span class="bd-sbtn" contenteditable="false"><button type="button" class="dc-ico bd-to-b" aria-label="эта сцена на доске" title="на доске · Ctrl+Shift+B">' + I.board + '</button></span>');
        btn = inner.querySelector(':scope > .bd-sbtn');
      }
      // ружья этой сцены
      const s = inner.getAttribute('data-sid');
      const card = s && all('card').find(c => c.scene && c.scene.sid === s);
      markOutline(inner, card);
      const marks = [];
      if (card) platesOf(card).forEach(p => (p.marks || []).forEach(m => { const g = get(m.g); if (g) marks.push({ g, s: m.s }); }));
      let gm = inner.querySelector(':scope > .bd-gm');
      if (!marks.length) { if (gm) gm.remove(); return; }
      const html = '<button type="button" class="dc-ico" aria-label="ружья, повторы и факты в этой сцене: ' + marks.length + '">' + I.gun + '</button><span class="dc-pop"><span class="bd-gm-list">' +
        marks.map(m => '<span class="bd-gm-i s-' + m.s + '" style="--gc:' + colorOf(m.g.id) + '">' + SI(m.s) + esc(TR[kindOf(m.g)].one + ' · ' + STAGE[m.s] + ': ' + (m.g.name || '…')) + '</span>').join('') + '</span></span>';
      if (!gm) { inner.insertAdjacentHTML('afterbegin', '<span class="dchip bd-gm" contenteditable="false"></span>'); gm = inner.querySelector(':scope > .bd-gm'); }
      if (gm.innerHTML !== html) gm.innerHTML = html;
      inner.insertBefore(btn, inner.firstChild);
    });
  }
  const box = document.getElementById('scene-container');
  if (box) new MutationObserver(m => { if (m.some(x => [...x.addedNodes].some(n => n.classList && n.classList.contains('scene-page')))) { clearTimeout(textT); textT = setTimeout(markText, 120); } }).observe(box, { childList: true });
  document.addEventListener('click', e => {
    const b = e.target.closest('.bd-to-b');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const page = b.closest('.scene-page');
    if (page && +page.dataset.idx !== currentScene) showScene(+page.dataset.idx, 'next');
    openFromScene();
  }, true);
  document.addEventListener('mousedown', e => { if (e.target.closest('.bd-sbtn, .bd-gm')) e.preventDefault(); }, true);

  // выделенный текст → плашка на доске
  const tb = document.getElementById('toolbar');
  if (tb) {
    const sep = document.createElement('span'); sep.className = 'tb-sep'; sep.setAttribute('aria-hidden', 'true');
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'tb-board'; b.dataset.for = 'text'; b.title = 'отправить выделенное на доску плашкой'; b.textContent = 'на доску';
    tb.appendChild(sep); tb.appendChild(b);
    b.addEventListener('mousedown', e => e.preventDefault());
    b.addEventListener('click', async e => {
      e.preventDefault(); e.stopPropagation();
      const s = window.getSelection();
      const text = s ? s.toString().trim() : '';
      if (!text) return;
      const node = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement);
      const page = node && node.closest('.scene-page');
      if (!page) return;
      if (!loaded) await sync();
      const line = node.closest('.action-line, .dialogue-line');
      const prev = line && line.previousElementSibling;
      const who = prev && prev.classList.contains('name') ? prev.textContent.trim() : '';
      const c = cardForScene(currentEpisode, +page.dataset.idx);
      if (!c) return;
      act(() => newPlate(get(c.id), who ? 'line' : 'desc', { text, who }));
      if (typeof hideToolbar === 'function') hideToolbar();
      toast('На доске — новая плашка в карточке «' + (get(c.id).title || 'сцена') + '»', () => open(c.id), 'Открыть доску');
      sync();
    });
  }

  // настройки проходов по тексту живут в доске: общие для всех устройств редактора
  let cfgT = 0;
  window.Board = {
    open, close, isOpen, sync, els: () => els, toWorld,
    show: id => { const e = get(id); if (e) centerOn(e, Math.max(view.z, 0.85), false); },
    cfg: () => get('cfg-lint') || null,
    setCfg(o) {
      if (get('cfg-lint')) patch('cfg-lint', o); else create(Object.assign({ id: 'cfg-lint', t: 'cfg' }, o));
      clearTimeout(cfgT); cfgT = setTimeout(() => sync(), 600);
      clearTimeout(lintT); lintT = setTimeout(lintBoard, 200);
    },
    ensure: () => loaded ? Promise.resolve() : sync(),
    lintDoc: url => apiPost({ action: 'lint_doc', token: getToken(), url })
  };
})();
