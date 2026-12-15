// Произведения и редакции.
//  · Экран выбора произведения — первым после заставки (если в адресе не указано произведение).
//  · В меню эпизодов — строка «Редакция»: выбор редакции, переход ко всем произведениям.
//  · В редакторе — добавить, переименовать, удалить (с подтверждением набором названия) и
//    новая редакция на основе существующей.
// Смена произведения или редакции — переход по адресу ?w=…&r=…: страница встаёт заново
// в новой области (свои черновики, кэш, закладки), из кэша — за доли секунды.

(function () {
  const $ = (s, el) => (el || document).querySelector(s);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const isEditor = () => document.body.classList.contains('editor-mode');
  const go = (w, r) => { location.href = location.pathname + '?w=' + encodeURIComponent(w) + (r ? '&r=' + encodeURIComponent(r) : ''); };
  const goHome = () => { location.href = location.pathname; };
  const plural = (n, a, b, c) => { const m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c; };

  // ── Каталог ───────────────────────────────────────────────
  let works = (() => { try { return JSON.parse(localStorage.getItem('np-catalog') || 'null'); } catch (e) { return null; } })();
  let live = {}; // сколько человек сейчас в каждом произведении
  const DEFAULT = [{ id: 'np', name: 'Низкий порог', kind: 'мультфильм', type: 'text', access: 'password', reds: [{ id: 'main', name: 'Основная редакция' }] }];
  const listeners = [];
  function setWorks(w) {
    works = w && w.length ? w : DEFAULT;
    try { localStorage.setItem('np-catalog', JSON.stringify(works)); } catch (e) {}
    listeners.forEach(f => f());
  }
  const curWork = () => (works || DEFAULT).find(w => w.id === SCOPE_WORK) || null;
  const curRed = () => { const w = curWork(); return w && w.reds.find(r => r.id === SCOPE_RED); };
  // список произведений открыт всем — без пароля
  const catalogReady = apiGet('catalog').then(r => { if (r && r.ok) setWorks(r.works); else if (!works) setWorks(DEFAULT); })
    .catch(() => { if (!works) setWorks(DEFAULT); });
  const findW = id => (works || DEFAULT).find(w => w.id === id) || null;
  const needsPass = w => w && w.id !== 'np' && w.access === 'password' && !getReaderKey(w.id) && !hasToken();
  async function op(body) {
    const r = await apiPost(Object.assign({ action: 'catalog', token: getToken() }, body)).catch(() => null);
    if (r && r.ok) setWorks(r.works);
    return r || { ok: false, error: 'Сервер не ответил — попробуйте ещё раз' };
  }
  // Опубликовать / вернуть в черновики — с возможностью сразу отменить
  async function publish(body, draft, name) {
    const r = await apiPost(Object.assign({ action: 'publish', token: getToken(), draft }, body)).catch(() => null);
    if (!r || !r.ok) { window.DraftUI && DraftUI.toast(errText(r), null); return false; }
    await apiGet('catalog').then(x => { if (x && x.ok) setWorks(x.works); }).catch(() => {});
    window.DraftUI && DraftUI.toast(draft ? '«' + name + '» снято с публикации — видно только вам' : '«' + name + '» опубликовано — его видят все',
      () => publish(body, !draft, name));
    return true;
  }
  const errText = r => r && r.error === 'auth' ? 'Сессия редактора истекла — войдите снова' : (r && r.error) || 'Не получилось';

  // титул нового произведения, пока его не оформили: название и вид
  function defaultTitle() {
    if (SCOPE_WORK === 'np') return;
    const w = curWork();
    document.title = (w ? w.name : 'Произведение') + ' — сценарий';
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(workKey('np-title-cache')) || 'null'); } catch (e) {}
    if (cached && cached.h1) return;
    remoteReady.then(r => {
      if (r && r.title && r.title.h1) return;
      const h1 = $('#title-screen h1'), sub = $('#title-screen .sub');
      if (w && h1 && !h1.dataset.named) { h1.textContent = w.name; h1.dataset.named = '1'; }
      if (w && sub && !sub.dataset.named) { sub.textContent = w.kind || ''; sub.dataset.named = '1'; }
      document.documentElement.classList.add('title-ready');
    });
  }
  defaultTitle();
  listeners.push(defaultTitle);

  // ── Экран выбора произведения ────────────────────────────
  const wantScreen = IS_HOME;
  const scr = document.createElement('section');
  scr.id = 'works-screen';
  scr.setAttribute('aria-label', 'Выбор произведения');
  scr.hidden = !wantScreen;
  scr.innerHTML =
    '<div class="ws-inner">' +
      '<p class="ws-slug" aria-hidden="true"></p>' +
      '<h1 class="ws-sr">Произведения</h1>' +
      '<ol class="ws-list"></ol>' +
      '<div class="ws-new"></div>' +
    '</div>';
  document.body.appendChild(scr);
  if (wantScreen) document.documentElement.classList.add('works-open');
  const list = $('.ws-list', scr), newBox = $('.ws-new', scr);
  let typed = false;

  function renderWorks() {
    const ws = works || DEFAULT;
    list.innerHTML = ws.map((w, i) => {
      const n = (w.reds || []).length;
      const lock = w.access === 'password' ? 'по паролю' : '';
      const meta = [w.kind, w.type !== 'music' && n > 1 ? n + ' ' + plural(n, 'редакция', 'редакции', 'редакций') : '', lock].filter(Boolean).join(' · ');
      // черновик: читателю — название и «скоро», открыть нельзя; автору — пометка и кнопка «опубликовать»
      const soon = w.draft && !isEditor();
      return '<li class="ws-item' + (w.draft ? ' is-draft' : '') + '" data-id="' + esc(w.id) + '">' +
        '<button type="button" class="ws-open"' + (soon ? ' aria-disabled="true"' : '') + '><span class="ws-name" data-text="' + esc(w.name) + '">' + (typed ? esc(w.name) : '') + '</span>' +
          (soon ? '<span class="soon-tag">скоро</span>' : '<span class="ws-caret" aria-hidden="true"></span>') + '</button>' +
        '<div class="ws-meta">' + (w.draft && isEditor() ? '<span class="draft-tag">черновик · видно только вам</span>' : '') +
          '<span class="ws-live" data-live-for="' + esc(w.id) + '"' + (live[w.id] ? '' : ' hidden') + '>' + liveText(live[w.id]) + '</span>' + esc(meta || ' ') + '</div>' +
        (isEditor() ? '<div class="ws-tools">' +
          (w.id !== 'np' ? '<button type="button" class="ws-t' + (w.draft ? ' ws-pub' : '') + '" data-do="pub">' + (w.draft ? 'опубликовать' : 'снять с публикации') + '</button>' : '') +
          '<button type="button" class="ws-t" data-do="edit">изменить</button>' +
          (i > 0 ? '<button type="button" class="ws-t" data-do="up" aria-label="выше">выше</button>' : '') +
          (w.id !== 'np' ? '<button type="button" class="ws-t ws-danger" data-do="del">удалить</button>' : '') + '</div>' : '') +
        '<div class="ws-form" hidden></div>' +
      '</li>';
    }).join('');
    newBox.innerHTML = isEditor() ? '<button type="button" class="ws-add">+ новое произведение</button><div class="ws-form" hidden></div>' : '';
    if (!typed) typeIn();
  }
  // одно движение на экране: строка-заголовок и названия впечатываются, как на машинке
  function typeIn() {
    typed = true;
    const slug = $('.ws-slug', scr), names = [...scr.querySelectorAll('.ws-name')];
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const SLUG = 'ИНТ. АРХИВ — НОЧЬ';
    if (reduce) { slug.textContent = SLUG; names.forEach(n => { n.textContent = n.dataset.text; }); return; }
    const seq = [[slug, SLUG]].concat(names.map(n => [n, n.dataset.text]));
    let k = 0, i = 0;
    (function tick() {
      if (k >= seq.length) return;
      const [el, txt] = seq[k];
      el.textContent = txt.slice(0, ++i);
      if (i >= txt.length) { k++; i = 0; setTimeout(tick, 140); } else setTimeout(tick, k === 0 ? 34 : 26);
    })();
  }
  if (wantScreen) { renderWorks(); listeners.push(() => { if (!scr.hidden) renderWorks(); }); }

  // произведение с паролем (кроме «Низкого порога» — у него своя заставка) спрашивает пароль прямо здесь
  function choose(id) {
    const w = findW(id);
    if (!w) return;
    if (needsPass(w)) { openPass(w); return; }
    scr.classList.add('ws-leaving');
    scr.querySelectorAll('.ws-item').forEach(li => li.classList.toggle('ws-chosen', li.dataset.id === id));
    setTimeout(() => {
      if (!IS_HOME && id === SCOPE_WORK) { leaveScreen(); return; } // уже на его странице — просто открыть
      go(id);
    }, 420);
  }
  function leaveScreen() {
    scr.hidden = true;
    scr.classList.remove('ws-leaving');
    document.documentElement.classList.remove('works-open');
    startWork(findW(SCOPE_WORK));
  }
  function openPass(w) {
    const li = scr.querySelector('.ws-item[data-id="' + w.id + '"]');
    if (!li) return;
    const box = $('.ws-form', li);
    openForm(box, '<div data-form="pass" data-id="' + esc(w.id) + '">' +
      '<label class="wf-f"><span>Пароль к «' + esc(w.name) + '»</span><input type="password" name="pass" autocomplete="current-password" maxlength="200"></label>' +
      btns('Войти', 'Проверяю…') + '</div>');
    const inp = box.querySelector('input[type=password]');
    inp.focus();
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); box.querySelector('.wf-ok')?.click(); } });
  }

  scr.addEventListener('click', async (e) => {
    const li = e.target.closest('.ws-item');
    const ob = e.target.closest('.ws-open');
    if (ob) { if (ob.getAttribute('aria-disabled') !== 'true') choose(li.dataset.id); return; }
    const t = e.target.closest('[data-do]');
    if (t && li) {
      const w = (works || DEFAULT).find(x => x.id === li.dataset.id);
      if (t.dataset.do === 'pub') { await publish({ target: 'work', work: w.id }, !w.draft, w.name); return; }
      if (t.dataset.do === 'up') { await op({ op: 'work_move', id: w.id, dir: -1 }); return; }
      if (t.dataset.do === 'edit') openForm($('.ws-form', li), workForm(w));
      if (t.dataset.do === 'del') openForm($('.ws-form', li), deleteForm('work', w));
      return;
    }
    if (e.target.closest('.ws-add')) openForm($('.ws-form', newBox), workForm(null));
  });
  // стрелки — по списку
  scr.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const bs = [...scr.querySelectorAll('.ws-open')];
    const i = bs.indexOf(document.activeElement);
    const j = e.key === 'ArrowDown' ? Math.min(bs.length - 1, i + 1) : Math.max(0, i - 1);
    if (bs[j]) { e.preventDefault(); bs[j].focus(); }
  });
  if (wantScreen) setTimeout(() => { const b = scr.querySelector('.ws-open'); if (b && !document.getElementById('gate')?.offsetParent) b.focus({ preventScroll: true }); }, 900);

  // ── Формы (общие для произведений и редакций) ────────────
  function openForm(box, html) {
    document.querySelectorAll('#works-screen .ws-form, #scope-bar .ws-form').forEach(f => { if (f !== box) { f.hidden = true; f.innerHTML = ''; } });
    box.innerHTML = html;
    box.hidden = false;
    const inp = box.querySelector('input[type=text]');
    if (inp) { inp.focus(); inp.select(); }
    box.onkeydown = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); box.hidden = true; box.innerHTML = ''; }
      if (e.key === 'Enter' && e.target.matches('input[type=text]')) { e.preventDefault(); box.querySelector('.wf-ok:not(:disabled)')?.click(); }
    };
    box.onclick = async (e) => {
      if (e.target.closest('.wf-cancel')) { box.hidden = true; box.innerHTML = ''; return; }
      const ok = e.target.closest('.wf-ok');
      if (!ok || ok.disabled) return;
      ok.disabled = true;
      const label = ok.textContent;
      ok.textContent = ok.dataset.busy || 'Сохраняю…';
      const r = await submit(box);
      if (r && r.ok) { // переход submit делает сам; иначе — закрыть форму и показать новое
        box.hidden = true; box.innerHTML = '';
        listeners.forEach(f => f());
        return;
      }
      ok.disabled = false; ok.textContent = label;
      const er = box.querySelector('.wf-err');
      if (er) { er.textContent = errText(r); er.hidden = false; }
    };
    const confirmInp = box.querySelector('.wf-confirm');
    if (confirmInp) confirmInp.addEventListener('input', () => {
      const need = confirmInp.dataset.need.replace(/\s+/g, ' ').trim().toLowerCase();
      box.querySelector('.wf-ok').disabled = confirmInp.value.replace(/\s+/g, ' ').trim().toLowerCase() !== need;
    });
  }
  async function submit(box) {
    const f = box.querySelector('[data-form]'), kind = f.dataset.form, val = n => (f.querySelector('[name="' + n + '"]') || {}).value;
    if (kind === 'pass') {
      const id = f.dataset.id;
      let r;
      try { r = await enterSite(val('pass'), id); } catch (e) { r = null; }
      if (!r) return { ok: false, error: 'Нет связи — попробуйте ещё раз' };
      if (!r.ok) {
        const inp = f.querySelector('input[type=password]'); if (inp) { inp.value = ''; inp.focus(); }
        return { ok: false, error: r.error === 'busy' ? 'Слишком много попыток. Подождите десять минут' : 'Пароль не подошёл' };
      }
      if (!IS_HOME && id === SCOPE_WORK) leaveScreen(); else go(id);
      return { ok: true };
    }
    const access = (f.querySelector('input[name="access"]:checked') || {}).value;
    if (kind === 'work-new') {
      const type = (f.querySelector('input[name="type"]:checked') || {}).value || 'text';
      const r = await op({ op: 'work_add', name: val('name'), kind: val('kind'), type, access, password: access === 'password' ? val('wpass') : '' });
      if (r.ok) go(r.work, r.red || '');
      return r;
    }
    if (kind === 'work-edit') {
      const r = await op({ op: 'work_edit', id: f.dataset.id, name: val('name'), kind: val('kind'), access: f.dataset.id === 'np' ? undefined : access, password: val('wpass') || '' });
      if (r.ok && f.dataset.id === SCOPE_WORK) document.title = val('name') + ' — сценарий';
      return r;
    }
    if (kind === 'work-del') {
      const r = await op({ op: 'work_delete', id: f.dataset.id, confirm: val('confirm') });
      if (r.ok && f.dataset.id === SCOPE_WORK) goHome();
      return r;
    }
    if (kind === 'red-new') {
      const from = (f.querySelector('input[name="from"]:checked') || {}).value || '';
      const r = await op({ op: 'red_add', work: SCOPE_WORK, name: val('name'), from });
      if (r.ok) go(r.work, r.red);
      return r;
    }
    if (kind === 'red-edit') return op({ op: 'red_edit', work: SCOPE_WORK, id: f.dataset.id, name: val('name') });
    if (kind === 'red-del') {
      const r = await op({ op: 'red_delete', work: SCOPE_WORK, id: f.dataset.id, confirm: val('confirm') });
      if (r.ok && f.dataset.id === SCOPE_RED) go(SCOPE_WORK, (curWork() || { reds: [{}] }).reds[0].id);
      return r;
    }
  }
  const btns = (ok, busy, danger) => '<p class="wf-err" role="alert" hidden></p><div class="wf-btns"><button type="button" class="wf-cancel">Отмена</button><button type="button" class="wf-ok' + (danger ? ' wf-danger' : '') + '" data-busy="' + busy + '"' + (danger ? ' disabled' : '') + '>' + ok + '</button></div>';
  function workForm(w) {
    const acc = w ? (w.access === 'password' ? 'password' : 'open') : 'open';
    const radio = (name, val, label, on) => '<label><input type="radio" name="' + name + '" value="' + val + '"' + (on ? ' checked' : '') + '> ' + label + '</label>';
    const access = w && w.id === 'np'
      ? '<p class="wf-note">Вход по паролю читателей — он меняется в редакторе на заставке: «фразы, время, пароль».</p>'
      : '<fieldset class="wf-from wf-access"><legend>Кто может открыть</legend>' +
          radio('access', 'open', 'все, без пароля', acc === 'open') + radio('access', 'password', 'по паролю', acc === 'password') +
        '</fieldset>' +
        '<label class="wf-f wf-pass"' + (acc === 'password' ? '' : ' hidden') + '><span>' + (w && acc === 'password' ? 'Новый пароль (пусто — оставить прежний)' : 'Пароль') + '</span>' +
          '<input type="text" name="wpass" maxlength="80" autocomplete="off" spellcheck="false" placeholder="не короче 4 знаков"></label>';
    return '<div data-form="' + (w ? 'work-edit' : 'work-new') + '"' + (w ? ' data-id="' + esc(w.id) + '"' : '') + '>' +
      '<label class="wf-f"><span>Название</span><input type="text" name="name" maxlength="80" value="' + esc(w ? w.name : '') + '" placeholder="Например, «Медленный лифт»"></label>' +
      (w ? '' : '<fieldset class="wf-from"><legend>Что внутри</legend>' + radio('type', 'text', 'текст — эпизоды и сцены', true) + radio('type', 'music', 'музыка — альбомы и песни', false) + '</fieldset>') +
      '<label class="wf-f"><span>Подпись</span><input type="text" name="kind" maxlength="40" value="' + esc(w ? w.kind || '' : '') + '" placeholder="мультфильм, рассказ, альбом…"></label>' +
      access +
      btns(w ? 'Сохранить' : 'Создать', w ? 'Сохраняю…' : 'Создаю…') + '</div>';
  }
  // «по паролю» — показать поле пароля
  document.addEventListener('change', e => {
    if (!e.target.matches || !e.target.matches('.wf-access input[name="access"]')) return;
    const f = e.target.closest('[data-form]'), pass = f && f.querySelector('.wf-pass');
    if (pass) { pass.hidden = e.target.value !== 'password'; if (!pass.hidden) pass.querySelector('input').focus(); }
  });
  function deleteForm(type, x) {
    const what = type === 'work'
      ? 'Произведение «' + esc(x.name) + '» со всеми редакциями, эпизодами и текстом уйдёт в корзину Google Диска. Оттуда его можно вернуть в течение 30 дней.'
      : 'Редакция «' + esc(x.name) + '» со всеми эпизодами и текстом уйдёт в корзину Google Диска. Оттуда её можно вернуть в течение 30 дней.';
    return '<div data-form="' + type + '-del" data-id="' + esc(x.id) + '">' +
      '<p class="wf-warn">' + what + '</p>' +
      '<label class="wf-f"><span>Чтобы подтвердить, наберите название: ' + esc(x.name) + '</span><input type="text" name="confirm" class="wf-confirm" data-need="' + esc(x.name) + '" autocomplete="off" spellcheck="false"></label>' +
      btns('Удалить', 'Удаляю…', true) + '</div>';
  }
  function redForm() {
    const w = curWork(), n = w ? w.reds.length + 1 : 2;
    return '<div data-form="red-new">' +
      '<label class="wf-f"><span>Название</span><input type="text" name="name" maxlength="80" value="Редакция ' + n + '"></label>' +
      '<fieldset class="wf-from"><legend>Основа</legend>' +
        (w ? w.reds.map(r => '<label><input type="radio" name="from" value="' + esc(r.id) + '"' + (r.id === SCOPE_RED ? ' checked' : '') + '> копия «' + esc(r.name) + '»</label>').join('') : '') +
        '<label><input type="radio" name="from" value=""> пустая</label>' +
      '</fieldset>' +
      btns('Создать', 'Копирую…') + '</div>';
  }
  function redEditForm(r) {
    return '<div data-form="red-edit" data-id="' + esc(r.id) + '"><label class="wf-f"><span>Название редакции</span><input type="text" name="name" maxlength="80" value="' + esc(r.name) + '"></label>' + btns('Сохранить', 'Сохраняю…') + '</div>';
  }

  // ── Строка «Редакция» в меню эпизодов ────────────────────
  const menu = document.getElementById('menu');
  const bar = document.createElement('div');
  bar.id = 'scope-bar';
  menu.insertBefore(bar, menu.firstChild);
  let barOpen = false;
  function renderBar() {
    const w = curWork() || { name: 'Низкий порог', reds: [] }, r = curRed() || { name: 'Основная редакция' };
    bar.innerHTML =
      '<button type="button" class="sb-home"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M7.5 2.5 4 6l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>все произведения</button>' +
      '<div class="sb-work">' + esc(w.name) + '</div>' +
      '<div class="sb-lab" id="sb-lab">Редакция</div>' +
      '<button type="button" class="sb-cur" aria-haspopup="true" aria-expanded="' + barOpen + '" aria-labelledby="sb-lab sb-cur-t"><span id="sb-cur-t">' + esc(r.name) + '</span><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4.5 3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
      '<div class="sb-drop"' + (barOpen ? '' : ' hidden') + '>' +
        '<ul class="sb-list">' + w.reds.map((x, i) => {
          const soon = x.draft && !isEditor();
          return '<li class="sb-row' + (x.id === SCOPE_RED ? ' is-cur' : '') + (x.draft ? ' is-draft' : '') + '" data-id="' + esc(x.id) + '">' +
            '<button type="button" class="sb-go"' + (x.id === SCOPE_RED ? ' aria-current="true"' : '') + (soon ? ' aria-disabled="true"' : '') + '>' + esc(x.name) +
              (soon ? '<span class="soon-tag">скоро</span>' : x.draft ? '<span class="draft-tag">черновик</span>' : '') + '</button>' +
            (isEditor() ? '<span class="sb-tools">' +
              (w.id + '/' + x.id !== 'np/main' ? '<button type="button" class="ws-t' + (x.draft ? ' ws-pub' : '') + '" data-do="pub">' + (x.draft ? 'опубликовать' : 'скрыть') + '</button>' : '') +
              (i > 0 ? '<button type="button" class="ws-t" data-do="up" aria-label="выше: ' + esc(x.name) + '">выше</button>' : '') +
              '<button type="button" class="ws-t" data-do="edit" aria-label="переименовать: ' + esc(x.name) + '">имя</button>' +
              (w.id + '/' + x.id !== 'np/main' && w.reds.length > 1 ? '<button type="button" class="ws-t ws-danger" data-do="del" aria-label="удалить: ' + esc(x.name) + '">удалить</button>' : '') + '</span>' : '') +
            '<div class="ws-form" hidden></div>' +
          '</li>'; }).join('') + '</ul>' +
        (isEditor() ? '<button type="button" class="sb-add">+ новая редакция</button><div class="ws-form sb-newform" hidden></div>' : '') +
      '</div>';
  }
  renderBar();
  listeners.push(() => { const f = bar.querySelector('.ws-form:not([hidden])'); if (!f) renderBar(); });
  bar.addEventListener('click', async (e) => {
    if (e.target.closest('.sb-home')) { goHome(); return; }
    if (e.target.closest('.sb-cur')) { barOpen = !barOpen; renderBar(); return; }
    const row = e.target.closest('.sb-row');
    if (e.target.closest('.sb-go') && row) { if (e.target.closest('.sb-go').getAttribute('aria-disabled') === 'true') return; if (row.dataset.id !== SCOPE_RED) go(SCOPE_WORK, row.dataset.id); else { barOpen = false; renderBar(); } return; }
    const t = e.target.closest('[data-do]');
    if (t && row) {
      const r = (curWork() || { reds: [] }).reds.find(x => x.id === row.dataset.id);
      if (t.dataset.do === 'pub') { await publish({ target: 'red', work: SCOPE_WORK, red: r.id }, !r.draft, r.name); return; }
      if (t.dataset.do === 'up') { await op({ op: 'red_move', work: SCOPE_WORK, id: r.id, dir: -1 }); return; }
      if (t.dataset.do === 'edit') openForm($('.ws-form', row), redEditForm(r));
      if (t.dataset.do === 'del') openForm($('.ws-form', row), deleteForm('red', r));
      return;
    }
    if (e.target.closest('.sb-add')) openForm($('.sb-newform', bar), redForm());
  });
  // вход и выход из редактора — кнопки управления появляются и прячутся
  let wasEd = isEditor();
  new MutationObserver(() => {
    if (isEditor() === wasEd) return;
    wasEd = isEditor();
    renderBar();
    if (!scr.hidden) renderWorks();
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });

  // на титуле — тихая ссылка ко всем произведениям
  const title = document.getElementById('title-screen');
  if (title) {
    const a = document.createElement('button');
    a.type = 'button';
    a.className = 'title-home';
    a.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M7.5 2.5 4 6l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>все произведения';
    a.addEventListener('click', (e) => { e.stopPropagation(); goHome(); });
    title.appendChild(a);
  }
  // ── Страница произведения, открытая по адресу ────────────
  // «Низкий порог» ведёт заставка (gate.js). Остальные: музыка — Music; текст — сразу,
  // если открыт всем или пароль уже вводили, иначе — экран произведений с полем пароля.
  function startWork(w) {
    if (!w) return;
    if (w.type === 'music') { document.documentElement.classList.add('music-mode'); if (window.Music) Music.start(w); return; }
    if (typeof startRemote === 'function') startRemote();
  }
  if (!IS_HOME && SCOPE_WORK !== 'np') {
    const decide = () => {
      const w = findW(SCOPE_WORK);
      if (!w) return false;
      if (w.draft && !hasToken()) { goHome(); return true; } // ещё не опубликовано
      if (needsPass(w)) {
        scr.hidden = false;
        document.documentElement.classList.add('works-open');
        renderWorks();
        setTimeout(() => openPass(w), 50);
      } else startWork(w);
      return true;
    };
    if (!(works && decide())) catalogReady.then(() => { if (!decide()) goHome(); });
  }

  // сколько человек сейчас в каждом произведении (приходит вместе с отметками presence.js)
  function liveText(n) { return n ? 'сейчас ' + (n === 1 ? 'читает 1' : 'читают ' + n) : ''; }
  function setLive(c) {
    live = c || {};
    scr.querySelectorAll('.ws-live').forEach(el => { const n = live[el.dataset.liveFor] || 0; el.hidden = !n; el.textContent = liveText(n); });
  }
  window.Works = { setLive, list: () => works || DEFAULT, current: curWork, currentRed: curRed, find: findW, ready: catalogReady, publish };
})();
