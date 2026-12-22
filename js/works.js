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
  // уход на другую страницу — сначала тьма затягивает экран (js/veil.js)
  const nav = url => { if (window.NPVeil) NPVeil.go(url); else location.href = url; };
  const go = (w, r) => nav(location.pathname + '?w=' + encodeURIComponent(w) + (r ? '&r=' + encodeURIComponent(r) : ''));
  const goHome = () => nav(location.pathname);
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
  // список ещё не видели в этом браузере — экран открывается, когда он придёт (а не пустым)
  if (!works && window.NPVeil) NPVeil.hold(catalogReady);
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
  // заголовок вкладки по виду произведения: у музыки — «музыка», у текста — «сценарий»
  const workTitle = w => (w ? w.name : SCOPE_WORK === 'np' ? 'Низкий порог' : 'Произведение') + ' — ' + window.SITE_NAME;
  function defaultTitle() {
    if (IS_HOME) return; // на главной вкладка называется просто именем сайта
    const w = curWork();
    document.title = workTitle(w);
    if (SCOPE_WORK === 'np') return;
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
  // шрифт названия на экране выбора: свои файлы в fonts/titles (сторонние шрифты закрыты политикой сайта)
  const TITLE_FONTS = [{"g": "Пишмашинка, моно", "f": [["", "Courier Prime (как сейчас)"], ["ibm-plex-mono", "IBM Plex Mono"], ["pt-mono", "PT Mono"]]}, {"g": "Антиква", "f": [["playfair-display", "Playfair Display"], ["cormorant-garamond", "Cormorant Garamond"], ["pt-serif", "PT Serif"], ["lora", "Lora"]]}, {"g": "Гротески", "f": [["unbounded", "Unbounded"], ["manrope", "Manrope"], ["montserrat", "Montserrat"], ["rubik", "Rubik"]]}, {"g": "Декоративные", "f": [["ruslan-display", "Ruslan Display"], ["kurale", "Kurale"], ["underdog", "Underdog"], ["yeseva-one", "Yeseva One"], ["oranienbaum", "Oranienbaum"]]}];
  const fontName = id => { for (const g of TITLE_FONTS) for (const f of g.f) if (f[0] === id) return f[1]; return ''; };
  const fontCss = id => { const n = id && fontName(id); return n ? "'T " + n + "', var(--font-mono, monospace)" : ''; };
  window.NPTitleFont = fontCss; // музыке — чтобы название песни шло шрифтом проекта
  function fontField(cur) {
    return '<label class="wf-f"><span>Шрифт названия</span><select name="font">' + TITLE_FONTS.map(g => '<optgroup label="' + g.g + '">' +
      g.f.map(f => '<option value="' + f[0] + '"' + (f[0] === (cur || '') ? ' selected' : '') + (f[0] ? ' style="font-family:' + esc(fontCss(f[0])) + '"' : '') + '>' + f[1] + '</option>').join('') + '</optgroup>').join('') +
      '</select></label>';
  }
  const scr = document.createElement('section');
  scr.id = 'works-screen';
  scr.setAttribute('aria-label', 'Выбор произведения');
  scr.hidden = !wantScreen;
  const coarse = matchMedia('(pointer: coarse)').matches;
  scr.innerHTML =
    '<div class="ws-atmo" aria-hidden="true"><i class="ws-beam"></i></div>' +
    '<p class="ws-slug" aria-hidden="true"></p>' +
    '<div class="ws-inner">' +
      '<h1 class="ws-sr">Произведения</h1>' +
      '<ol class="ws-list"></ol>' +
      '<div class="ws-new"></div>' +
    '</div>' +
    '<p class="ws-hint" aria-hidden="true">' + (coarse ? 'листайте — названия проплывают через свет' : 'колесо или ↑ ↓ — листать · Enter — открыть') + '</p>';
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
      return '<li class="ws-item' + (w.draft ? ' is-draft' : '') + '" data-id="' + esc(w.id) + '"' + (fontCss(w.font) ? ' data-font="' + esc(w.font) + '" style="--wf:' + esc(fontCss(w.font)) + '"' : '') + '>' +
        '<button type="button" class="ws-open"' + (soon ? ' aria-disabled="true"' : '') + '><span class="ws-nw"><span class="ws-name" data-text="' + esc(w.name) + '">' + (typed ? esc(w.name) : '') + '</span>' +
          [1, 2, 3].map(k => '<span class="ws-ca" data-k="' + k + '" aria-hidden="true" data-t="' + (typed ? esc(w.name) : '') + '"></span>').join('') + '</span>' +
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
    const SLUG = 'ИНТ. ПОДКЛЕТ — ' + (document.documentElement.dataset.theme === 'light' ? 'ДЕНЬ' : 'НОЧЬ');
    // копии названия для хроматической аберрации повторяют то, что уже напечатано
    const put = (el, t) => { el.textContent = t; if (el.classList.contains('ws-name')) el.parentElement.querySelectorAll('.ws-ca').forEach(c => { c.dataset.t = t; }); };
    if (reduce) { slug.textContent = SLUG; names.forEach(n => put(n, n.dataset.text)); return; }
    const seq = [[slug, SLUG]].concat(names.map(n => [n, n.dataset.text]));
    let k = 0, i = 0;
    (function tick() {
      if (k >= seq.length) return;
      const [el, txt] = seq[k];
      put(el, txt.slice(0, ++i));
      if (i >= txt.length) { k++; i = 0; setTimeout(tick, 140); } else setTimeout(tick, k === 0 ? 34 : 26);
    })();
  }
  // тема сменилась — у строки сверху меняется время суток
  new MutationObserver(() => { const sl = scr && scr.querySelector('.ws-slug'); if (sl && typed) sl.textContent = 'ИНТ. ПОДКЛЕТ — ' + (document.documentElement.dataset.theme === 'light' ? 'ДЕНЬ' : 'НОЧЬ'); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  if (wantScreen) { renderWorks(); listeners.push(() => { if (!scr.hidden) renderWorks(); }); }

  // ── Барабан названий ─────────────────────────────────────
  // Названия проходят через «свет проектора»: то, что в центре экрана, — крупно и ярко, остальные
  // поворачиваются на барабане, тускнеют и уходят в глубину. Прокрутка обычная (колесо, пальцы,
  // клавиши), с мягким прилипанием к центру. Плёнка по краям бежит вместе с прокруткой.
  // При «уменьшить движение» — простой список без поворотов.
  const reduceM = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  let reelRaf = 0, reelCenter = null, scrolledOnce = false, reelSilent = false;
  function reel() {
    reelRaf = 0;
    if (scr.hidden) return;
    const H = scr.clientHeight, mid = H / 2, top = scr.getBoundingClientRect().top;
    scr.style.setProperty('--scroll', String(scr.scrollTop));
    let best = null, bd = Infinity;
    [...list.children].forEach(li => {
      const ob = li.querySelector('.ws-open');
      if (!ob) return;
      const r = li.getBoundingClientRect(), c = r.top - top + Math.min(r.height, ob.offsetHeight * 1.6) / 2;
      const d = Math.max(-1.8, Math.min(1.8, (c - mid) / (H * 0.4)));
      li._dt = d;
      if (li._d == null || reduceM()) { li._d = d; li.style.setProperty('--d', d.toFixed(3)); li.style.setProperty('--ad', Math.abs(d).toFixed(3)); }
      if (Math.abs(d) < bd) { bd = Math.abs(d); best = li; }
    });
    if (best !== reelCenter) {
      if (reelCenter) reelCenter.classList.remove('is-center');
      reelCenter = best;
      if (best) best.classList.add('is-center');
      document.dispatchEvent(new CustomEvent('np-ws-center', { detail: best }));
      alignSlug(best);
      // фокус клавиатуры идёт за светом — не бывает двух выделенных названий
      const ae = document.activeElement;
      if (best && ae && ae.matches && ae.matches('.ws-open') && list.contains(ae) && !best.contains(ae)) { reelSilent = true; best.querySelector('.ws-open').focus({ preventScroll: true }); reelSilent = false; }
    }
  }
  const reelKick = () => { if (!reelRaf) reelRaf = requestAnimationFrame(reel); };
  // надпись сверху («ИНТ. ПОДКЛЕТ — НОЧЬ») встаёт ровно по левому краю названия в центре
  function alignSlug(li) {
    const sl = scr.querySelector('.ws-slug'), nm = li && li.querySelector('.ws-name');
    if (!sl || !nm) return;
    // по самим буквам: у рамки названия бывают поля, а подпись под ним начинается там же, где буквы
    const mt = li.querySelector('.ws-meta');
    const r = (mt && mt.getBoundingClientRect().width ? mt : nm).getBoundingClientRect(); if (!r.width) return;
    // сдвиг от параллакса (transform) не трогаем: считаем от текущего положения
    const now = sl.getBoundingClientRect().left, cur = parseFloat(getComputedStyle(sl).left) || 0;
    const want = cur + (r.left - now);
    if (Math.abs(want - cur) > 0.5) sl.style.left = want.toFixed(1) + 'px';
    const hint = scr.querySelector('.ws-hint'); // подсказка внизу — на той же левой оси
    if (hint) hint.style.left = (Math.abs(want - cur) > 0.5 ? want : cur).toFixed(1) + 'px';
  }
  // барабан доворачивается не сразу — сверяемся, пока экран открыт
  setInterval(() => { if (!scr.hidden && reelCenter) alignSlug(reelCenter); }, 400);

  // ── Свет, пыль и стекло ──────────────────────────────────
  // Один цикл кадров, пока экран открыт: барабан догоняет прокрутку с мягкой инерцией, сцена чуть
  // уходит за курсором (ближние слои — сильнее, дальние — слабее), в луче проектора плавают пылинки:
  // мелкие резкие и крупные размытые пятна не в фокусе. У названия в свету — хроматическая
  // аберрация: три прохода красной и синей копии, раздвинутых от центра экрана, сильнее на рывках
  // прокрутки и мыши. Только transform/opacity и один холст; при «уменьшить движение» — покой.
  // вязкость воды: пружина почти без перелёта (k — сила толчка, c — сопротивление)
  const WATER = { k: 0.0075, c: 0.19 };
  // прокрутка: S.y — где барабан сейчас, S.to — куда его толкнули; S.v — скорость
  const S = { y: null, to: null, v: 0, own: false, idleT: 0 };
  const maxTop = () => Math.max(0, scr.scrollHeight - scr.clientHeight);
  function push(to) {
    if (S.y == null) S.y = scr.scrollTop;
    S.to = Math.max(0, Math.min(maxTop(), to));
    S.own = true; loopStart();
  }
  function centerOf(li) { const ob = li.querySelector('.ws-open') || li, r = li.getBoundingClientRect(), top = scr.getBoundingClientRect().top; return scr.scrollTop + r.top - top + Math.min(r.height, ob.offsetHeight * 1.6) / 2 - scr.clientHeight / 2; }
  // после колеса — мягко к ближайшему названию (вместо прилипания браузера, которое обрывает движение)
  const formOpen = () => !!scr.querySelector('.ws-form:not([hidden])');
  function settle() {
    // открыта форма (новое произведение, правка) — барабан не тянет к названиям, иначе форма уезжает
    if (formOpen()) return;
    let best = null, bd = Infinity;
    [...list.children].forEach(li => { if (!li.querySelector('.ws-open')) return; const d = Math.abs(centerOf(li) - (S.to == null ? scr.scrollTop : S.to)); if (d < bd) { bd = d; best = li; } });
    if (best) { if (S.y == null || !S.own) { S.y = scr.scrollTop; S.v = 0; } push(centerOf(best)); }
  }
  // пальцем прокрутили сами — когда остановились, название мягко доплывает к центру
  scr.addEventListener('scrollend', () => { if (!S.own && !reduceM() && scr.classList.contains('ws-reel')) settle(); });
  function swim(dt) {
    if (!S.own || S.to == null) return;
    const a = WATER.k * 1.3 * (S.to - S.y) - WATER.c * 1.15 * S.v;
    S.v += a * dt; S.y += S.v * dt;
    if (Math.abs(S.to - S.y) < 0.3 && Math.abs(S.v) < 0.05) { S.y = S.to; S.v = 0; S.own = false; }
    scr.scrollTop = S.y;
  }
  const P = { mx: 0, my: 0, tx: 0, ty: 0, ca: 0.3, lastY: 0, lastMx: 0, lastMy: 0, raf: 0, t: 0 };
  scr.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') return;
    P.tx = e.clientX / innerWidth * 2 - 1; P.ty = e.clientY / innerHeight * 2 - 1;
  }, { passive: true });
  scr.addEventListener('pointerleave', () => { P.tx = 0; P.ty = 0; });
  const light = () => document.documentElement.dataset.theme === 'light';
  function frame(ts) {
    P.raf = 0;
    if (scr.hidden || document.hidden) return;
    const dt = Math.min(3, P.t ? (ts - P.t) / 16.7 : 1); P.t = ts;
    const still = reduceM();
    P.mx += (P.tx - P.mx) * Math.min(1, 0.06 * dt); P.my += (P.ty - P.my) * Math.min(1, 0.06 * dt);
    for (const li of list.children) {
      if (li._dt == null) continue;
      let nd;
      if (still) nd = li._dt;
      else {
        // как под водой: толчок разгоняет, вязкость гасит — без рывков и без резкой остановки
        li._v = (li._v || 0) + (WATER.k * (li._dt - li._d) - WATER.c * (li._v || 0)) * dt;
        nd = li._d + li._v * dt;
        if (Math.abs(li._dt - nd) < 0.0004 && Math.abs(li._v) < 0.0002) { nd = li._dt; li._v = 0; }
      }
      if (Math.abs(nd - li._d) > 0.0005 || !li._set) { li._d = nd; li._set = true; li.style.setProperty('--d', nd.toFixed(3)); li.style.setProperty('--ad', Math.abs(nd).toFixed(3)); }
      // под водой: каждое название медленно плавает в своём невидимом прямоугольнике — сдвиг и
      // наклон по трём осям из суммы медленных синусов со своими фазами; наведение, фокус или открытая
      // форма плавно выравнивают его, а прокрутка барабана идёт поверх этого плавания
      const fl = li._fl || (li._fl = { ph: Array.from({ length: 10 }, () => Math.random() * 6.283), sp: 0.75 + Math.random() * 0.5, calm: 0 });
      const calmWant = still || li.classList.contains('has-form') || li.matches(':hover') ? 1 : 0;
      fl.calm += (calmWant - fl.calm) * Math.min(1, (calmWant ? 0.07 : 0.025) * dt);
      const k = 1 - fl.calm, tt = ts / 1000 * fl.sp, w = (i, a, b) => Math.sin(tt * a + fl.ph[i]) * 0.65 + Math.sin(tt * b + fl.ph[i + 5]) * 0.35;
      if (k > 0.002 || !fl.flat) {
        fl.flat = k <= 0.002;
        li.style.transform = 'translate3d(' + (w(0, 0.41, 0.23) * 11 * k).toFixed(2) + 'px,' + (w(1, 0.53, 0.29) * 7 * k).toFixed(2) + 'px,0) rotateX(' + (w(2, 0.37, 0.61) * 5 * k).toFixed(2) + 'deg) rotateY(' + (w(3, 0.31, 0.47) * 7 * k).toFixed(2) + 'deg) rotateZ(' + (w(4, 0.44, 0.27) * 1.6 * k).toFixed(2) + 'deg)';
      }
    }
    if (!still) swim(dt);
    const vy = Math.abs(scr.scrollTop - P.lastY); P.lastY = scr.scrollTop;
    const vm = Math.hypot(P.mx - P.lastMx, P.my - P.lastMy) * 60; P.lastMx = P.mx; P.lastMy = P.my;
    const want = still ? 0.3 : Math.min(1.3, 0.3 + vy * 0.04 + vm * 0.45);
    P.ca += (want - P.ca) * Math.min(1, (want > P.ca ? 0.35 : 0.06) * dt);
    // переменные — только когда изменились: в покое стиль не пересчитывается
    const vs = P.mx.toFixed(3) + ' ' + P.my.toFixed(3) + ' ' + P.ca.toFixed(2);
    if (vs !== P.vs) { P.vs = vs; const [a1, a2, a3] = vs.split(' '); scr.style.setProperty('--mx', a1); scr.style.setProperty('--my', a2); scr.style.setProperty('--ca', a3); }
    // центр «линзы» — середина экрана в координатах названия в свету
    const nw = reelCenter && reelCenter.querySelector('.ws-nw');
    if (nw) { const r = nw.getBoundingClientRect(); nw.style.setProperty('--ox', Math.round(innerWidth / 2 - r.left) + 'px'); nw.style.setProperty('--oy', Math.round(innerHeight / 2 - r.top) + 'px'); }
    if (!still) P.raf = requestAnimationFrame(frame);
  }
  const loopStart = () => { if (!P.raf && !scr.hidden && !document.hidden) { P.t = 0; P.raf = requestAnimationFrame(frame); } };
  addEventListener('resize', loopStart);
  document.addEventListener('visibilitychange', loopStart);
  scr.addEventListener('scroll', () => { if (!S.own) { S.y = scr.scrollTop; S.to = S.y; S.v = 0; } loopStart(); }, { passive: true });
  // колесо: не прыжок на шаг, а толчок — названия плывут и вязнут
  scr.addEventListener('wheel', e => {
    if (reduceM() || e.ctrlKey || !scr.classList.contains('ws-reel')) return;
    if (e.target.closest && e.target.closest('.ws-form, textarea, input, select')) return;
    e.preventDefault();
    const dy = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * scr.clientHeight : e.deltaY;
    if (S.y == null || !S.own) { S.y = scr.scrollTop; S.to = S.y; }
    push(S.to + dy * 1.1);
    clearTimeout(S.idleT); S.idleT = setTimeout(settle, 160);
  }, { passive: false });
  scr.addEventListener('pointermove', loopStart, { passive: true });
  new MutationObserver(loopStart).observe(scr, { attributes: true, attributeFilter: ['hidden'] });
  loopStart();
  if (wantScreen || !IS_HOME) {
    scr.classList.toggle('ws-reel', !reduceM());
    scr.addEventListener('scroll', () => {
      reelKick();
      if (!scrolledOnce && scr.scrollTop > 8) { scrolledOnce = true; scr.classList.add('is-scrolled'); }
    }, { passive: true });
    addEventListener('resize', reelKick);
    listeners.push(() => setTimeout(reelKick, 0));
    // клавиатура и фокус: выбранное название встаёт в центр
    scr.addEventListener('focusin', e => {
      const li = e.target.closest('.ws-item');
      if (li && e.target.matches('.ws-open') && !reelSilent) { if (reduceM()) li.scrollIntoView({ block: 'center' }); else { if (S.y == null || !S.own) { S.y = scr.scrollTop; S.v = 0; } push(centerOf(li) - scr.scrollTop + S.y); } }
    });
    // открытая форма (пароль, правка) — этот пункт без поворота, чтобы было удобно вводить
    new MutationObserver(() => { list.querySelectorAll('.ws-item').forEach(li => li.classList.toggle('has-form', !!li.querySelector('.ws-form:not([hidden])'))); reelKick(); })
      .observe(list, { subtree: true, attributes: true, attributeFilter: ['hidden'], childList: true });
    setTimeout(reelKick, 0); setTimeout(reelKick, 600);
  }

  // ── Переход к произведению ───────────────────────────────
  // Выбранное название вырастает, от него по экрану расходится волна с преломлением, буквы гаснут
  // вразнобой, экран уходит в чёрное. Пока идут эффекты, следующая страница уже готовится в фоне
  // (где браузер умеет — целиком, prerender), и из чёрного проявляется готовый экран: сначала
  // с сильной аберрацией к краям и не в фокусе, потом резкость наводится.
  const SVGNS = 'http://www.w3.org/2000/svg';
  let fxDefs = null;
  function defs() {
    if (fxDefs) return fxDefs;
    const s = document.createElementNS(SVGNS, 'svg');
    s.setAttribute('width', '0'); s.setAttribute('height', '0'); s.setAttribute('aria-hidden', 'true');
    s.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden;pointer-events:none';
    document.body.appendChild(s);
    return (fxDefs = s);
  }
  // карта смещений: кольцо (волна) или поле «от центра к краям» (аберрация)
  function fieldURL(kind) {
    const N = kind === 'ring' ? 256 : 96, c = document.createElement('canvas');
    c.width = c.height = N;
    const x = c.getContext('2d'), im = x.createImageData(N, N), d = im.data;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const u = (i + 0.5) / N * 2 - 1, v = (j + 0.5) / N * 2 - 1, r = Math.hypot(u, v), k = (j * N + i) * 4;
      let dx = 0, dy = 0;
      if (kind === 'ring') {
        // толстый гребень-линза без краёв (производная гауссианы) и слабый второй за ним — как
        // волна по стеклу; к центру и к краю круга смещение сходит на нет, поэтому линий не видно
        const g = (c, sg) => { const w = (r - c) / sg; return -w * Math.exp(-w * w); };
        const f = r < 1 ? (g(0.62, 0.15) - 0.4 * g(0.3, 0.1)) * 1.7 : 0;
        if (r > 0.001) { dx = u / r * f; dy = v / r * f; }
      } else { const p = Math.pow(Math.min(1, r / 1.2), 1.6); if (r > 0.001) { dx = u / r * p; dy = v / r * p; } }
      d[k] = 128 + Math.max(-127, Math.min(127, dx * 127)); d[k + 1] = 128 + Math.max(-127, Math.min(127, dy * 127)); d[k + 2] = 128; d[k + 3] = 255;
    }
    x.putImageData(im, 0, 0);
    return c.toDataURL();
  }
  const easeOut = t => 1 - Math.pow(1 - t, 3);
  function tween(ms, fn) {
    return new Promise(res => {
      const t0 = performance.now();
      (function step(now) { const t = Math.min(1, (now - t0) / ms); fn(t); if (t < 1) requestAnimationFrame(step); else res(); })(t0);
    });
  }
  // волна рождается вокруг самой надписи: сначала овал по её ширине и высоте (гребень — по контуру
  // слов), дальше расходится кругом на весь экран
  let ripN = 0;
  function ripple(rc, target) {
    target = target || scr;
    const tb = target.getBoundingClientRect();
    const cx = rc.left + rc.width / 2 - tb.left, cy = rc.top + rc.height / 2 - tb.top;
    const W = innerWidth, H = innerHeight, R = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) * 1.7;
    const rx0 = (rc.width / 2 + 24) / 0.62, ry0 = (rc.height / 2 + 28) / 0.62;
    const f = document.createElementNS(SVGNS, 'filter');
    const fid = 'np-ripple-' + (++ripN);
    f.id = fid;
    ['x', 'y'].forEach(a => f.setAttribute(a, '0'));
    f.setAttribute('width', W); f.setAttribute('height', H);
    f.setAttribute('filterUnits', 'userSpaceOnUse'); f.setAttribute('primitiveUnits', 'userSpaceOnUse'); f.setAttribute('color-interpolation-filters', 'sRGB');
    f.innerHTML = '<feFlood flood-color="rgb(128,128,128)" result="n"/><feImage preserveAspectRatio="none" result="i"/><feComposite in="i" in2="n" operator="over" result="m"/><feDisplacementMap in="SourceGraphic" in2="m" scale="0" xChannelSelector="R" yChannelSelector="G"/>';
    defs().appendChild(f);
    const img = f.querySelector('feImage'), dm = f.querySelector('feDisplacementMap');
    img.setAttribute('href', fieldURL('ring'));
    // фильтр делает цель опорой для fixed-потомков (крошки «Произведения» и т.п.) — без поправки они прыгают
    const fixed = target === scr ? [] : [...target.querySelectorAll('*')].filter(el => getComputedStyle(el).position === 'fixed');
    fixed.forEach(el => { el.style.translate = (-tb.left).toFixed(1) + 'px ' + (-tb.top).toFixed(1) + 'px'; });
    target.style.filter = 'url(#' + fid + ')';
    // своего цвета у волны нет — только преломление того, что под ней
    return tween(1150, t => {
      const e = 1 - Math.pow(1 - t, 2.2), rx = rx0 + (R - rx0) * e, ry = ry0 + (R - ry0) * e;
      img.setAttribute('x', cx - rx); img.setAttribute('y', cy - ry); img.setAttribute('width', 2 * rx); img.setAttribute('height', 2 * ry);
      dm.setAttribute('scale', (95 * Math.pow(1 - t, 1.4) * Math.min(1, t * 7)).toFixed(1));
    }).then(() => { if (target.style.filter === 'url("#' + fid + '")' || target.style.filter === 'url(#' + fid + ')') { target.style.filter = ''; fixed.forEach(el => { el.style.translate = ''; }); } f.remove(); });
  }
  window.NPFx = { ripple: (rc, target) => reduceM() ? Promise.resolve() : ripple(rc, target) };
  // буквы гаснут вразнобой и с разной скоростью
  function dissolve(li) {
    const nm = li && li.querySelector('.ws-name');
    if (!nm) return Promise.resolve();
    const txt = nm.textContent;
    nm.innerHTML = [...txt].map(ch => '<span class="ws-ch" style="animation-delay:' + Math.round(Math.random() * 380) + 'ms;animation-duration:' + Math.round(220 + Math.random() * 360) + 'ms">' + (ch === ' ' ? '&nbsp;' : ch.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))) + '</span>').join('');
    nm.parentElement.classList.add('is-dissolving');
    return new Promise(r => setTimeout(r, 760));
  }
  let black = null;
  function toBlack(ms) {
    black = black || document.createElement('div');
    black.className = 'np-black';
    if (!black.isConnected) document.body.appendChild(black);
    void black.offsetWidth;
    black.style.transitionDuration = ms + 'ms';
    black.classList.add('is-on');
    return new Promise(r => setTimeout(r, ms));
  }
  // следующая страница готовится, пока идут эффекты: целиком (prerender), иначе хотя бы документ
  function prepare(url) {
    try {
      if (HTMLScriptElement.supports && HTMLScriptElement.supports('speculationrules')) {
        const s = document.createElement('script');
        s.type = 'speculationrules';
        s.textContent = JSON.stringify({ prerender: [{ source: 'list', urls: [url] }] });
        document.head.appendChild(s);
        return;
      }
    } catch (e) {}
    const l = document.createElement('link'); l.rel = 'prefetch'; l.href = url; document.head.appendChild(l);
  }
  async function leaveTo(id, li) {
    const quick = reduceM();
    const url = new URL(location.pathname + '?w=' + encodeURIComponent(id), location.href).href;
    const samePage = !IS_HOME && id === SCOPE_WORK;
    if (!samePage) prepare(url);
    try { sessionStorage.setItem('np-arrive', '1'); } catch (e) {}
    let rip = null;
    if (!quick) {
      const ob = li && (li.querySelector('.ws-name') || li.querySelector('.ws-open'));
      // волна — по списку, а не по всему экрану: фильтр на экране сдвигал бы фон-мглу вместе с прокруткой (серая полоса)
      rip = ripple(ob ? ob.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight / 2, width: 0, height: 0 }, $('.ws-inner', scr));
      await new Promise(res => setTimeout(res, 260));
      await dissolve(li);
    }
    // дальше — тьма затягивает весь экран; новая страница откроется, когда дым разойдётся
    if (window.NPVeil) await NPVeil.cover(); else await toBlack(quick ? 120 : 420);
    if (rip) await rip;
    if (samePage) {
      leaveScreen();
      try { sessionStorage.removeItem('np-arrive'); } catch (e) {}
      if (window.NPVeil) requestAnimationFrame(() => NPVeil.reveal());
      else requestAnimationFrame(() => { arrive(); black.classList.remove('is-on'); });
    } else location.href = url;
  }
  // вернулись кнопкой «назад» на сохранённую страницу — без следов ухода
  addEventListener('pageshow', e => {
    if (!e.persisted) return;
    if (black) black.classList.remove('is-on');
    scr.classList.remove('ws-leaving'); scr.style.filter = '';
    scr.querySelectorAll('.ws-chosen').forEach(li => li.classList.remove('ws-chosen'));
    scr.querySelectorAll('.ws-name').forEach(n => { n.textContent = n.dataset.text; n.parentElement.classList.remove('is-dissolving'); });
  });
  // приход: из чёрного — с аберрацией к краям и не в фокусе, потом резкость
  function arrive() {
    if (reduceM() || window.NPVeil) return; // приход теперь — из расходящегося дыма (js/veil.js)
    const W = innerWidth, H = innerHeight, f = document.createElementNS(SVGNS, 'filter');
    f.id = 'np-arrive';
    ['x', 'y'].forEach(a => f.setAttribute(a, '0'));
    f.setAttribute('width', W); f.setAttribute('height', H);
    f.setAttribute('filterUnits', 'userSpaceOnUse'); f.setAttribute('primitiveUnits', 'userSpaceOnUse'); f.setAttribute('color-interpolation-filters', 'sRGB');
    f.innerHTML = '<feImage x="0" y="0" width="' + W + '" height="' + H + '" preserveAspectRatio="none" result="f"/>' +
      '<feColorMatrix in="SourceGraphic" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r"/>' +
      '<feDisplacementMap in="r" in2="f" scale="0" xChannelSelector="R" yChannelSelector="G" result="r2"/>' +
      '<feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="g"/>' +
      '<feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="b"/>' +
      '<feDisplacementMap in="b" in2="f" scale="0" xChannelSelector="R" yChannelSelector="G" result="b2"/>' +
      '<feComposite in="r2" in2="g" operator="arithmetic" k2="1" k3="1" result="rg"/>' +
      '<feComposite in="rg" in2="b2" operator="arithmetic" k2="1" k3="1" result="rgb"/>' +
      '<feGaussianBlur in="rgb" stdDeviation="0"/>';
    defs().appendChild(f);
    f.querySelector('feImage').setAttribute('href', fieldURL('field'));
    const [dr, db] = f.querySelectorAll('feDisplacementMap'), bl = f.querySelector('feGaussianBlur');
    document.body.style.filter = 'url(#np-arrive)';
    tween(1100, t => {
      const k = 1 - easeOut(t);
      dr.setAttribute('scale', (64 * k).toFixed(1)); db.setAttribute('scale', (-64 * k).toFixed(1));
      bl.setAttribute('stdDeviation', (7 * k * k).toFixed(2));
    }).then(() => { document.body.style.filter = ''; f.remove(); });
  }
  (function () {
    let flag = null;
    try { flag = sessionStorage.getItem('np-arrive'); if (flag) sessionStorage.removeItem('np-arrive'); } catch (e) {}
    if (!flag) return;
    if (document.prerendering) document.addEventListener('prerenderingchange', () => requestAnimationFrame(arrive), { once: true });
    else requestAnimationFrame(arrive);
  })();

  // произведение с паролем (кроме «Низкого порога» — у него своя заставка) спрашивает пароль прямо здесь
  function choose(id) {
    const w = findW(id);
    if (!w) return;
    if (needsPass(w)) { openPass(w); return; }
    startLeave(id);
  }
  function startLeave(id) {
    if (scr.classList.contains('ws-leaving')) return;
    scr.classList.add('ws-leaving');
    let chosen = null;
    scr.querySelectorAll('.ws-item').forEach(li => { li.classList.toggle('ws-chosen', li.dataset.id === id); if (li.dataset.id === id) chosen = li; });
    leaveTo(id, chosen);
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
    if (inp) { inp.focus({ preventScroll: true }); inp.select(); }
    // форма плавно въезжает в кадр (а не прыгает туда браузером при первом щелчке)
    if (scr.contains(box) && !scr.hidden) {
      const r = box.getBoundingClientRect(), H = scr.clientHeight;
      if (r.top < H * 0.12 || r.bottom > H * 0.92) {
        const want = scr.scrollTop + r.top - Math.max(H * 0.18, (H - r.height) / 2);
        if (reduceM()) scr.scrollTop = want; else { S.y = scr.scrollTop; S.v = 0; push(want); }
      }
    }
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
      setTimeout(() => startLeave(id), 0);
      return { ok: true };
    }
    const access = (f.querySelector('input[name="access"]:checked') || {}).value;
    if (kind === 'work-new') {
      const type = (f.querySelector('input[name="type"]:checked') || {}).value || 'text';
      const r = await op({ op: 'work_add', name: val('name'), kind: val('kind'), font: val('font'), type, access, password: access === 'password' ? val('wpass') : '' });
      // создали — остаёмся здесь: новое название встаёт в свет, дальше автор решает сам
      if (r.ok) setTimeout(() => {
        const li = list.querySelector('.ws-item[data-id="' + CSS.escape(r.work) + '"]');
        if (!li) return;
        if (reduceM()) li.scrollIntoView({ block: 'center' }); else { S.y = scr.scrollTop; S.v = 0; push(centerOf(li)); }
        const ob = li.querySelector('.ws-open'); if (ob) { reelSilent = true; ob.focus({ preventScroll: true }); reelSilent = false; }
      }, 60);
      return r;
    }
    if (kind === 'work-edit') {
      const r = await op({ op: 'work_edit', id: f.dataset.id, name: val('name'), kind: val('kind'), font: val('font'), access: f.dataset.id === 'np' ? undefined : access, password: val('wpass') || '' });
      if (r.ok && f.dataset.id === SCOPE_WORK) document.title = workTitle(Object.assign({}, findW(SCOPE_WORK), { name: val('name') }));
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
      fontField(w && w.font) +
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
      '<button type="button" class="sb-home"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M7.5 2.5 4 6l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>Произведения</button>' +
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

  // ── Путь: где вы и как подняться выше ────────────────────
  // Одно правило на всех уровнях: в левом верхнем углу — цепочка от «Произведений» до раздела,
  // в котором вы сейчас; каждое звено ведёт на свой уровень. Само место — заголовком на странице.
  const CHEV = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M7.5 2.5 4 6l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  // Путь записан сценарной строкой: «‹ ИНТ. ПОДКЛЕТ. НАЗВАНИЕ — НОЧЬ». Каждое звено — ссылка на свой
  // уровень, первое ведёт к произведениям; время суток — по теме (тёмная — ночь, светлая — день)
  function trailHtml(items, cls) {
    return '<nav class="trail trail--slug' + (cls ? ' ' + cls : '') + '" aria-label="Где вы"><ol>' + items.map((it, i) =>
      '<li>' + (i ? '<span class="trail-sep" aria-hidden="true">.</span>' : CHEV) + '<a href="' + esc(it.href) + '"' + (it.act ? ' data-trail="' + esc(it.act) + '"' : '') +
        (i ? '' : ' aria-label="Произведения"') + '>' + esc(i ? it.t : 'Инт. Подклет') + '</a></li>').join('') +
      '<li class="trail-tod" aria-hidden="true"></li></ol></nav>';
  }
  const HOME_ITEM = () => ({ t: 'Произведения', href: location.pathname });
  window.Trail = { html: trailHtml, home: HOME_ITEM };
  // текстовое произведение: на титуле — «Произведения», при чтении — ещё и название (ведёт на титул)
  const title = document.getElementById('title-screen');
  if (title && !IS_HOME) {
    const tr = document.createElement('div');
    tr.id = 'site-trail';
    document.body.appendChild(tr);
    const upd = () => {
      const w = curWork() || { name: 'Низкий порог' };
      if (w.type === 'music' || document.documentElement.classList.contains('music-mode')) { tr.innerHTML = ''; return; } // у музыки путь свой, на странице
      const reading = title.classList.contains('hidden');
      const html = trailHtml(reading ? [HOME_ITEM(), { t: w.name, href: location.pathname + location.search, act: 'title' }] : [HOME_ITEM()]);
      if (tr.innerHTML !== html) tr.innerHTML = html;
      tr.classList.toggle('is-reading', reading);
    };
    // при чтении путь стоит в одной строке с «эпизоды / сцены»: сразу за ними и до панели справа —
    // в обоих режимах на одном месте; не помещается — длинные звенья сокращаются многоточием
    const place = () => {
      if (!tr.classList.contains('is-reading')) return;
      const sc = document.getElementById('scenes-toggle'), eg = document.getElementById('editor-group');
      const sr = sc && sc.getBoundingClientRect();
      if (!sr || !sr.width) return;
      const left = Math.round(sr.right + 12);
      tr.style.setProperty('--tl', left + 'px');
      const er = eg && eg.getBoundingClientRect();
      const right = er && er.width && getComputedStyle(eg).display !== 'none' ? er.left - 16 : innerWidth - 16;
      tr.style.setProperty('--tw', Math.max(120, Math.round(right - left)) + 'px');
    };
    const upd2 = () => { upd(); place(); };
    upd2();
    listeners.push(upd2);
    new MutationObserver(upd2).observe(title, { attributes: true, attributeFilter: ['class'] });
    new MutationObserver(place).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    addEventListener('resize', place);
    if (window.ResizeObserver) { const ro = new ResizeObserver(place); ['editor-group', 'scenes-toggle'].forEach(id => { const n = document.getElementById(id); if (n) ro.observe(n); }); }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
    tr.addEventListener('click', e => {
      const a = e.target.closest('[data-trail=title]');
      if (!a) return;
      e.preventDefault(); // к титулу — без перезагрузки
      title.classList.remove('hidden');
      document.querySelectorAll('#menu.open, #scenes-panel.open').forEach(n => n.classList.remove('open'));
    });
  }
  // ── Страница произведения, открытая по адресу ────────────
  // «Низкий порог» ведёт заставка (gate.js). Остальные: музыка — Music; текст — сразу,
  // если открыт всем или пароль уже вводили, иначе — экран произведений с полем пароля.
  function startWork(w) {
    if (!w) return;
    if (w.type === 'music') { document.documentElement.classList.add('music-mode'); if (window.Music) Music.start(w); return; }
    if (typeof startRemote === 'function') startRemote();
    if (typeof holdContent === 'function') holdContent();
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
