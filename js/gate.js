// Заставка с паролем перед титульным экраном.
// Три экрана с текстом и кнопкой, затем поле пароля. Пароль проверяет сервер и выдаёт
// ключ читателя; без ключа сервер не отдаёт ни текст, ни титул, ни песни.
// В редакторе («заставка») экраны правятся как титул: текст, сдвиг стрелками,
// направляющие, эффекты текста. Плюс фразы на неверный пароль и на «Уходите».

(function () {
  const gate = document.getElementById('gate');
  if (!gate) return;
  const $ = (sel) => gate.querySelector(sel);
  const el = (k) => gate.querySelector('[data-k="' + k + '"]');
  const LOCK_KEY = 'np-gate-lock';
  const FAIL_KEY = 'np-gate-fails';
  const MAX_FAILS = 5;
  const LOCK_MIN = 10;

  const DEFAULTS = {
    delays: [3, 3, 2],
    placeholder: 'пароль',
    fails: [
      'Нет. Пароль вообще не такой',
      'Нет. Даже не тепло',
      'Не-а. Это пароль от чего-то другого',
      'Нет. Попробуйте подумать ещё',
      'Мимо. Пароль вообще не про это',
      'Нет. И буквы не те, и смысл'
    ],
    leaves: [
      'Серьёзно, проваливайте',
      'Тут правда ничего нет',
      'Вы всё ещё здесь?',
      'Кликать бесполезно',
      'Дверь там',
      'Уходите. Пожалуйста',
      'Это не поможет',
      'Идите почитайте что-нибудь другое'
    ]
  };
  let cfg = JSON.parse(JSON.stringify(DEFAULTS));

  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const show = (n) => n && n.classList.add('g-on');
  function slots(keys) { gate.querySelectorAll('.g-edit').forEach(n => n.classList.toggle('g-slot', keys.includes(n.dataset.k))); }
  const hide = (n) => n && n.classList.remove('g-on');
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const lsDel = (k) => { try { localStorage.removeItem(k); } catch (e) {} };

  // ── Настройки с сервера ───────────────────────────────────
  const EDIT_KEYS = ['t0', 'b0', 't1', 'b1', 't2', 'b2', 't3', 'input', 'msg', 'leave'];
  // исходные подписи кнопок: стёртая целиком кнопка стала бы невидимой, и до пароля не дойти
  const BTN_DEFAULT = {};
  ['b0', 'b1', 'b2'].forEach(k => { const n = el(k); if (n) BTN_DEFAULT[k] = n.querySelector('span').innerHTML; });
  function cleanHtml(node) {
    const c = node.cloneNode(true);
    c.querySelectorAll('.local-glitch, canvas, .censor-layer').forEach(n => n.remove()); c.querySelectorAll('.fx-editing').forEach(n => n.classList.remove('fx-editing'));
    c.querySelectorAll('[contenteditable]').forEach(n => n.removeAttribute('contenteditable'));
    c.querySelectorAll('[data-orig]').forEach(n => { n.textContent = n.dataset.orig; });
    c.querySelectorAll('[data-shake]').forEach(n => n.style.removeProperty('transform'));
    return c.innerHTML;
  }
  function apply(g) {
    if (!g) return;
    cfg = Object.assign(JSON.parse(JSON.stringify(DEFAULTS)), g);
    if (!Array.isArray(cfg.fails) || !cfg.fails.length) cfg.fails = DEFAULTS.fails.slice();
    if (!Array.isArray(cfg.leaves) || !cfg.leaves.length) cfg.leaves = DEFAULTS.leaves.slice();
    const els = Object.assign({}, g.els || {});
    // текста экрана с паролем раньше не было — там показывался текст экрана 3; начинаем с его копии
    if (!els.t3 && els.t2) els.t3 = els.t2;
    EDIT_KEYS.forEach(k => {
      const n = el(k), d = els[k];
      if (!n || !d) return;
      const target = n.tagName === 'BUTTON' ? n.querySelector('span') : n;
      if (d.html != null && n.tagName !== 'INPUT') target.innerHTML = d.html;
      if (typeof writeOffset === 'function') writeOffset(n, d.x || 0, d.y || 0);
    });
    el('input').placeholder = cfg.placeholder || DEFAULTS.placeholder;
    if (window.rehydrateEffects) rehydrateEffects();
  }
  function collect() {
    const els = {};
    EDIT_KEYS.forEach(k => {
      const n = el(k);
      const o = typeof readOffset === 'function' ? readOffset(n) : { x: 0, y: 0 };
      const target = n.tagName === 'BUTTON' ? n.querySelector('span') : n;
      els[k] = { x: o.x, y: o.y };
      if (n.tagName !== 'INPUT') els[k].html = cleanHtml(target);
      if (BTN_DEFAULT[k] && !target.textContent.trim()) { els[k].html = BTN_DEFAULT[k]; if (!editing) target.innerHTML = BTN_DEFAULT[k]; }
    });
    return { v: 1, els, delays: cfg.delays, placeholder: cfg.placeholder, fails: cfg.fails, leaves: cfg.leaves };
  }

  // Фраза подставляется в шаблон элемента, чтобы эффекты на нём (глитч и пр.) сохранились.
  // «/» во фразе из списка — ручной перенос строки
  function setPhrase(node, text) {
    const lines = String(text).split(/\s*\/\s*/);
    // хвосты прошлой многострочной фразы убираем
    node.querySelectorAll('br.g-br').forEach(br => { const n = br.nextSibling; if (n && n.nodeType === 3) n.remove(); br.remove(); });
    const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    let t, deepest = null;
    while ((t = w.nextNode())) if (t.textContent.trim()) { deepest = t; break; }
    if (deepest) {
      const holder = deepest.parentElement;
      if (holder && holder.dataset.orig != null) {
        // у «рандомизации» текст держится строкой — переносы храним как \n
        holder.dataset.orig = lines.join('\n');
        holder.style.whiteSpace = lines.length > 1 ? 'pre-line' : '';
        deepest.textContent = lines.join('\n');
      } else {
        deepest.textContent = lines[0];
        let after = deepest;
        for (let i = 1; i < lines.length; i++) {
          const br = document.createElement('br');
          br.className = 'g-br';
          const tn = document.createTextNode(lines[i]);
          after.after(br, tn);
          after = tn;
        }
      }
      // остальные текстовые куски шаблона убираем
      const rest = [];
      const w2 = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      while ((t = w2.nextNode())) if (t !== deepest && t.textContent.trim() && !(t.previousSibling && t.previousSibling.className === 'g-br')) rest.push(t);
      rest.forEach(x => x.remove());
    } else {
      node.textContent = lines[0];
      for (let i = 1; i < lines.length; i++) {
        const br = document.createElement('br');
        br.className = 'g-br';
        node.append(br, document.createTextNode(lines[i]));
      }
    }
  }
  function pick(list, last) {
    if (list.length < 2) return list[0] || '';
    let p;
    do { p = list[Math.floor(Math.random() * list.length)]; } while (p === last);
    return p;
  }

  // ── Показ ─────────────────────────────────────────────────
  let running = false, preview = false, fails = 0, lastFail = '', lastLeave = '', busy = false;

  async function play(isPreview) {
    preview = !!isPreview;
    running = true;
    fails = preview ? 0 : Number(lsGet(FAIL_KEY) || 0);
    gate.classList.remove('g-done');
    gate.querySelectorAll('.g-on').forEach(hide);
    gate.hidden = false;
    if (!preview && Number(lsGet(LOCK_KEY) || 0) > Date.now()) { leaveMode(true); return; }
    for (let i = 0; i < 3; i++) {
      slots(['t' + i, 'b' + i]);
      await wait(i === 0 ? 400 : 200);
      if (!running) return;
      show(el('t' + i));
      await wait((cfg.delays[i] || 3) * 1000);
      if (!running) return;
      show(el('b' + i));
      el('b' + i).focus({ preventScroll: true });
      await new Promise(res => { el('b' + i)._go = res; });
      if (!running) return;
      hide(el('b' + i));
      hide(el('t' + i));
      await wait(800);
    }
    if (!running) return;
    slots(['t3', 'input', 'msg']);
    await wait(200);
    show(el('t3'));
    show(el('input'));
    el('input').value = '';
    setTimeout(() => el('input').focus(), 50);
  }

  async function submit() {
    if (busy) return;
    const input = el('input');
    const pass = input.value;
    if (!pass.trim()) { input.focus(); return; }
    busy = true;
    input.disabled = true;
    let ok = false;
    if (!preview) {
      try { const r = await enterSite(pass); ok = !!r.ok; } catch (e) { showMsg('Нет связи. Попробуйте ещё раз'); input.disabled = false; busy = false; return; }
    }
    input.disabled = false;
    busy = false;
    if (ok) { lsDel(FAIL_KEY); lsDel(LOCK_KEY); open(); return; }
    fails++;
    if (!preview) lsSet(FAIL_KEY, String(fails));
    input.value = '';
    input.classList.remove('g-shake'); void input.offsetWidth; input.classList.add('g-shake');
    if (fails >= MAX_FAILS) {
      if (!preview) { lsSet(LOCK_KEY, String(Date.now() + LOCK_MIN * 60000)); lsDel(FAIL_KEY); }
      leaveMode(false);
      return;
    }
    lastFail = pick(cfg.fails, lastFail);
    showMsg(lastFail);
    input.focus();
  }
  async function showMsg(text) {
    const m = el('msg');
    if (m.classList.contains('g-on')) { hide(m); await wait(180); }
    setPhrase(m, text);
    show(m);
  }

  async function leaveMode(instant) {
    ['t0', 't1', 't2', 't3', 'b0', 'b1', 'b2', 'input', 'msg'].forEach(k => hide(el(k)));
    if (!instant) await wait(700);
    const lv = el('leave');
    if (lv._tpl == null) lv._tpl = lv.innerHTML;
    lv.innerHTML = lv._tpl;
    slots(['leave']);
    show(lv);
    gate.classList.add('g-leaving');
  }
  // каждый клик меняет «Уходите» на другую фразу
  gate.addEventListener('click', async (e) => {
    if (!gate.classList.contains('g-leaving') || gate.classList.contains('editing')) return;
    if (e.target.closest('.g-edit-bar, .g-panel')) return;
    const lv = el('leave');
    hide(lv);
    await wait(220);
    lv.innerHTML = lv._tpl;
    lastLeave = pick(cfg.leaves, lastLeave);
    setPhrase(lv, lastLeave);
    if (window.rehydrateEffects) rehydrateEffects();
    show(lv);
  });

  function open() {
    running = false;
    if (preview) { stopEdit(); return; }
    gate.classList.add('g-done');
    if (typeof startRemote === 'function') startRemote();
    setTimeout(() => { gate.hidden = true; gate.classList.remove('g-done'); }, 900);
  }

  gate.addEventListener('click', (e) => {
    const b = e.target.closest('.g-btn');
    if (!b || gate.classList.contains('editing')) return;
    if (b._go) { const go = b._go; b._go = null; go(); }
  });
  el('input').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !gate.classList.contains('editing')) { e.preventDefault(); submit(); } });
  $('.g-go')?.addEventListener('click', () => { if (!gate.classList.contains('editing')) submit(); });

  // ── Редактор заставки ─────────────────────────────────────
  const PAGES = [
    { name: 'экран 1', on: ['t0', 'b0'] },
    { name: 'экран 2', on: ['t1', 'b1'] },
    { name: 'экран 3', on: ['t2', 'b2'] },
    { name: 'пароль', on: ['t3', 'input', 'msg'] },
    { name: 'уходите', on: ['leave'] }
  ];
  let page = 0, editing = false;
  const bar = $('.g-edit-bar');
  const panel = $('.g-panel');

  function showPage(i) {
    page = (i + PAGES.length) % PAGES.length;
    slots(PAGES[page].on);
    gate.querySelectorAll('.g-edit').forEach(n => n.classList.toggle('g-on', PAGES[page].on.includes(n.dataset.k)));
    if (PAGES[page].on.includes('msg') && !el('msg').textContent.trim()) setPhrase(el('msg'), cfg.fails[0]);
    bar.querySelector('.g-page').textContent = PAGES[page].name + ' · ' + (page + 1) + '/' + PAGES.length;
    if (typeof selectTitleBlock === 'function') selectTitleBlock(null);
    if (typeof updateAlignGuides === 'function') updateAlignGuides();
  }
  function startEdit() {
    if (editing) return;
    editing = true;
    running = false;
    gate.hidden = false;
    gate.classList.add('editing');
    gate.classList.remove('g-leaving', 'g-done');
    gate.querySelectorAll('.g-text, .g-msg, .g-leave, .g-btn span').forEach(n => { n.contentEditable = 'true'; n.spellcheck = false; });
    el('input').readOnly = true;
    el('input').value = '';
    fillPanel();
    showPage(0);
  }
  function stopEdit() {
    ['b0', 'b1', 'b2'].forEach(k => { const sp = el(k).querySelector('span'); if (!sp.textContent.trim()) { sp.innerHTML = BTN_DEFAULT[k]; markDirty(); } });
    editing = false;
    running = false;
    preview = false;
    gate.classList.remove('editing', 'g-leaving', 'g-previewing');
    gate.querySelectorAll('[contenteditable]').forEach(n => n.removeAttribute('contenteditable'));
    el('input').readOnly = false;
    panel.hidden = true;
    gate.querySelectorAll('.t-selected').forEach(n => n.classList.remove('t-selected'));
    if (typeof selectTitleBlock === 'function') selectTitleBlock(null);
    if (typeof titleSelected !== 'undefined') titleSelected = null;
    if (typeof updateAlignGuides === 'function') updateAlignGuides();
    gate.hidden = true;
  }
  function markDirty() {
    try { localStorage.setItem('np-gate-dirty', '1'); } catch (e) {}
    if (typeof scheduleSave === 'function') scheduleSave();
  }

  function fillPanel() {
    panel.querySelector('[name=fails]').value = cfg.fails.join('\n');
    panel.querySelector('[name=leaves]').value = cfg.leaves.join('\n');
    panel.querySelector('[name=d0]').value = cfg.delays[0];
    panel.querySelector('[name=d1]').value = cfg.delays[1];
    panel.querySelector('[name=d2]').value = cfg.delays[2];
    panel.querySelector('[name=ph]').value = cfg.placeholder || '';
    panel.querySelector('.g-pass-msg').textContent = '';
  }
  panel.addEventListener('input', (e) => {
    const t = e.target;
    const lines = (v) => v.split('\n').map(x => x.trim()).filter(Boolean);
    if (t.name === 'fails') cfg.fails = lines(t.value);
    else if (t.name === 'leaves') cfg.leaves = lines(t.value);
    else if (/^d[012]$/.test(t.name)) cfg.delays[+t.name[1]] = Math.max(0, Math.min(30, parseFloat(t.value) || 0));
    else if (t.name === 'ph') { cfg.placeholder = t.value; el('input').placeholder = t.value || DEFAULTS.placeholder; }
    else return;
    markDirty();
  });
  panel.querySelector('.g-pass-save').addEventListener('click', async () => {
    const inp = panel.querySelector('[name=newpass]');
    const msg = panel.querySelector('.g-pass-msg');
    const v = inp.value.trim();
    if (v.replace(/[^0-9a-zа-яё]/gi, '').length < 6) { msg.textContent = 'Нужно хотя бы 6 букв или цифр.'; return; }
    if (!confirm('Сменить пароль для входа? Все читатели, кроме тебя, должны будут ввести новый.')) return;
    msg.textContent = 'сохраняю…';
    try {
      const r = await apiPost({ action: 'set_reader_password', token: getToken(), password: v });
      if (r.ok) {
        msg.textContent = 'Готово. Новый пароль действует.';
        inp.value = '';
        const e2 = await enterSite(v); // свой ключ обновляем сразу
        if (!e2.ok) msg.textContent += ' Обнови страницу.';
      } else msg.textContent = r.error === 'auth' ? 'Вход в редактор истёк.' : 'Пароль не сменился, старый действует. Попробуй ещё раз. Код для разбора: ' + (r.error || 'нет') + '.';
    } catch (e) { msg.textContent = 'Нет связи с сервером — пароль не сменился. Проверь интернет и попробуй ещё раз.'; }
  });

  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const a = b.dataset.g;
    if (a === 'prev') showPage(page - 1);
    else if (a === 'next') showPage(page + 1);
    else if (a === 'panel') { panel.hidden = !panel.hidden; }
    else if (a === 'play') {
      // проиграть как читатель: правка выключена, пароль не проверяется
      gate.classList.remove('editing');
      gate.classList.add('g-previewing');
      gate.querySelectorAll('[contenteditable]').forEach(n => n.removeAttribute('contenteditable'));
      el('input').readOnly = false;
      panel.hidden = true;
      play(true);
    }
    else if (a === 'close') stopEdit();
  });
  // правка текста на экранах
  gate.addEventListener('input', (e) => { if (gate.classList.contains('editing') && e.target.closest('.g-edit')) markDirty(); });
  gate.addEventListener('keydown', (e) => {
    // Enter в тексте экрана — простой перенос строки, а не новый абзац
    if (gate.classList.contains('editing') && e.key === 'Enter' && e.target.closest('.g-text, .g-leave, .g-msg')) {
      e.preventDefault();
      e.stopPropagation();
      document.execCommand('insertLineBreak');
      markDirty();
      return;
    }
    // пробел и Enter в подписи кнопки не должны «нажимать» её
    if (gate.classList.contains('editing') && e.target.closest('.g-btn span') && (e.key === ' ' || e.key === 'Enter')) {
      e.stopPropagation();
      if (e.key === 'Enter') e.preventDefault();
    }
  }, true);
  // выход из просмотра — Esc
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && gate.classList.contains('g-previewing')) { running = false; stopEdit(); startEdit(); }
  });

  // ── Старт ─────────────────────────────────────────────────
  // ?guest в адресе — показать вход так, как его видит посторонний, даже если этот браузер уже впущен.
  // Сохранённый пароль при этом не стирается; после входа метка из адреса убирается.
  const guest = /[?&]guest(?:=|&|$)/.test(location.search);
  // Впущенному читателю заставка не видна — её настройки просим после текста, чтобы не занимать сервер.
  const skipGate = !guest && typeof hasAccess === 'function' && hasAccess();
  // заставка и пароль — только у «Низкого порога» и только когда его выбрали;
  // главная (экран произведений) и другие произведения обходятся без неё — их ведёт works.js
  const notHere = (typeof IS_HOME !== 'undefined' && IS_HOME) || (typeof SCOPE_WORK !== 'undefined' && SCOPE_WORK !== 'np');
  const gateLoaded = notHere ? Promise.resolve(null) : (typeof apiGet === 'function'
      ? (skipGate && typeof remoteReady !== 'undefined' ? remoteReady.then(() => apiGet('gate')) : apiGet('gate'))
      : Promise.resolve(null))
    .then(r => { if (r && r.ok && r.gate) apply(r.gate); })
    .catch(() => {});

  if (guest) { try { const q = new URLSearchParams(location.search); q.delete('guest'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); } catch (e) {} }
  if (notHere) {
    gate.hidden = true;
  } else if (skipGate) {
    gate.hidden = true;
    if (typeof startRemote === 'function') startRemote();
    if (typeof holdContent === 'function') holdContent();
  } else {
    // настройки заставки ждём недолго, иначе играем стандартную
    const gateReady = Promise.race([gateLoaded, wait(2500)]);
    if (window.NPVeil) NPVeil.hold(gateReady);
    gateReady.then(() => play(false));
  }

  window.Gate = {
    collect, apply, markDirty, startEdit, stopEdit,
    isEditing: () => gate.classList.contains('editing'),
    play
  };
})();
