// История входов (только редактор): кто и когда заходил, сколько пробыл, с чего, что открывал;
// отдельно — неудачные попытки пароля. Данные — с сервера (Code.gs → «история входов»), 90 дней.

(function () {
  const group = document.getElementById('editor-group');
  if (!group) return;
  const btn = document.createElement('button');
  btn.id = 'history-btn';
  btn.type = 'button';
  btn.className = 'top-ico';
  btn.hidden = true;
  btn.setAttribute('aria-label', 'история входов');
  btn.setAttribute('data-tip', 'история входов');
  btn.setAttribute('aria-haspopup', 'dialog');
  btn.setAttribute('aria-expanded', 'false');
  btn.innerHTML = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.6 9a6.4 6.4 0 1 0 1.9-4.55"/><path d="M2.4 2.8v2.9h2.9"/><path d="M9 5.4V9l2.4 1.6"/></svg>';
  const anchor = document.getElementById('pr-stack');
  group.insertBefore(btn, anchor ? anchor.nextSibling : group.firstChild);

  const panel = document.createElement('aside');
  panel.id = 'hs-panel';
  panel.className = 'fi-panel hs-panel';
  panel.hidden = true;
  panel.setAttribute('aria-labelledby', 'hs-title');
  panel.innerHTML =
    '<header class="fi-head"><h3 id="hs-title">История входов</h3>' +
      '<button type="button" class="np-icon" data-hs="close" aria-label="закрыть историю">×</button></header>' +
    '<div class="np-seg fi-scope hs-tabs" role="radiogroup" aria-label="что показать">' +
      '<button type="button" role="radio" data-tab="visits">Посещения <span class="fi-n" data-n="visits"></span></button>' +
      '<button type="button" role="radio" data-tab="fails">Неверный пароль <span class="fi-n" data-n="fails"></span></button>' +
    '</div>' +
    '<div class="fi-tools hs-tools">' +
      '<div class="fi-types" role="radiogroup" aria-label="за какой срок">' +
        [['1', 'сутки'], ['7', 'неделя'], ['30', 'месяц'], ['90', '3 месяца']].map(([d, l]) => '<button type="button" class="np-chip" role="radio" data-days="' + d + '">' + l + '</button>').join('') +
      '</div>' +
      '<label class="hs-own"><input type="checkbox" data-hs="own"> показывать мои входы</label>' +
      '<div class="hs-who" hidden></div>' +
    '</div>' +
    '<div class="fi-list hs-list" tabindex="-1" aria-live="polite"></div>';
  document.body.appendChild(panel);
  const list = panel.querySelector('.hs-list');

  let view = { tab: 'visits', days: 7, own: false, who: null };
  try { Object.assign(view, JSON.parse(localStorage.getItem('np-history-view') || '{}'), { who: null }); } catch (e) {}
  let data = null, loadedDays = 0, loading = false, failed = false;
  const open_ = new Set();
  const save = () => { try { localStorage.setItem('np-history-view', JSON.stringify({ tab: view.tab, days: view.days, own: view.own })); } catch (e) {} };

  // ── Подписи ──────────────────────────────────────────────
  const COLORS = ['#c9a227', '#6fa8a0', '#b07aa1', '#7f9cc9', '#c9785a', '#8fb070', '#a58fd0', '#d08f9b'];
  const hash = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
  const label = raw => (typeof readerLabel === 'function' ? readerLabel(raw) : { name: raw || 'Гость', guest: !raw });
  const personKey = x => x.name || x.sid;
  const DAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
  const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const hm = t => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  function dayLabel(t) {
    const d = new Date(t), d0 = new Date(); d0.setHours(0, 0, 0, 0);
    const diff = Math.floor((d0 - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
    if (diff === 0) return 'Сегодня';
    if (diff === 1) return 'Вчера';
    const s = DAYS[d.getDay()] + ', ' + d.getDate() + ' ' + MONTHS[d.getMonth()];
    return s[0].toUpperCase() + s.slice(1) + (d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '');
  }
  const dur = ms => { const m = Math.round(ms / 60000); return m < 1 ? 'меньше минуты' : m < 60 ? m + ' мин' : Math.floor(m / 60) + ' ч ' + (m % 60 ? m % 60 + ' мин' : ''); };
  const DEV = { phone: 'телефон', tablet: 'планшет', computer: 'компьютер' };
  function ua(s) {
    s = String(s || '');
    const os = /iPhone/.test(s) ? 'iPhone' : /iPad/.test(s) ? 'iPad' : /Android/.test(s) ? 'Android' : /Mac OS X|Macintosh/.test(s) ? 'Mac' : /Windows/.test(s) ? 'Windows' : /Linux/.test(s) ? 'Linux' : '';
    const br = /YaBrowser/.test(s) ? 'Яндекс Браузер' : /Edg\//.test(s) ? 'Edge' : /OPR\//.test(s) ? 'Opera' : /Firefox\//.test(s) ? 'Firefox' : /Chrome\//.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : '';
    return [os, br].filter(Boolean).join(' · ') || 'неизвестное устройство';
  }
  const workName = id => { try { const w = window.Works && Works.find(id); return w ? w.name : (id || ''); } catch (e) { return id || ''; } };
  const plural = (n, a, b, c) => { const m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c; };

  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function avatar(raw) {
    const lb = label(raw);
    const a = el('span', 'pr-av', lb.name.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase());
    a.style.setProperty('--c', COLORS[hash(raw || lb.name) % COLORS.length]);
    a.style.setProperty('--s', '28px');
    a.setAttribute('aria-hidden', 'true');
    return a;
  }

  // ── Загрузка ─────────────────────────────────────────────
  async function load(force) {
    if (loading || (!force && data && loadedDays >= view.days && Date.now() - data._at < 60000)) return;
    loading = true;
    try {
      const r = await apiGet('history&token=' + encodeURIComponent(getToken()) + '&days=' + view.days);
      if (r && r.ok) { data = r; data._at = Date.now(); loadedDays = view.days; failed = false; }
      else failed = true;
    } catch (e) { failed = true; }
    loading = false;
  }

  // ── Отрисовка ────────────────────────────────────────────
  function render() {
    panel.querySelectorAll('[data-tab]').forEach(b => { const on = b.dataset.tab === view.tab; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', on); });
    panel.querySelectorAll('[data-days]').forEach(b => { const on = +b.dataset.days === view.days; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', on); });
    panel.querySelector('[data-hs="own"]').checked = view.own;
    panel.querySelector('.hs-own').hidden = view.tab !== 'visits';
    const who = panel.querySelector('.hs-who');
    who.hidden = !view.who;
    if (view.who) {
      who.innerHTML = '';
      who.append('Только ', el('b', '', label(view.who).name), ' ');
      const x = el('button', 'np-btn np-btn--small', 'показать всех'); x.type = 'button'; x.dataset.hs = 'all';
      who.appendChild(x);
    }
    list.innerHTML = '';
    if (!data) { list.appendChild(el('p', 'fi-empty', failed ? 'История не загрузилась. Если вы только что обновили скрипт сайта — подождите минуту и откройте снова.' : 'Загружаю историю…')); return; }
    const cut = Date.now() - view.days * 864e5;
    let sessions = data.sessions.filter(s => s.last > cut && (view.own || !s.editor));
    const fails = data.fails.filter(f => f.t > cut);
    if (view.who) sessions = sessions.filter(s => personKey(s) === view.who);
    panel.querySelector('[data-n="visits"]').textContent = sessions.length || '';
    panel.querySelector('[data-n="fails"]').textContent = fails.length || '';
    if (failed) list.appendChild(el('p', 'rt-warn', 'Не удалось обновить — показаны данные, загруженные раньше.'));
    if (view.tab === 'visits') renderVisits(sessions); else renderFails(fails);
  }

  function renderVisits(sessions) {
    sessions.sort((a, b) => b.first - a.first);
    const people = new Set(sessions.map(personKey));
    const sum = el('p', 'hs-sum', sessions.length
      ? sessions.length + ' ' + plural(sessions.length, 'посещение', 'посещения', 'посещений') + ' · ' + people.size + ' ' + plural(people.size, 'человек', 'человека', 'человек')
      : '');
    if (sessions.length) list.appendChild(sum);
    if (!sessions.length) { list.appendChild(el('p', 'fi-empty', view.who ? 'За этот срок этот человек не заходил.' : 'За этот срок никто не заходил.')); return; }
    let lastDay = '';
    sessions.forEach(s => {
      const d = dayLabel(s.first);
      if (d !== lastDay) { list.appendChild(el('h4', 'fi-ep hs-day', d)); lastDay = d; }
      list.appendChild(visit(s));
    });
  }
  function visit(s) {
    const lb = label(s.name);
    const live = !s.bye && Date.now() - s.last < 150000;
    const art = el('article', 'hs-visit' + (live ? ' is-live' : ''));
    const top = el('div', 'hs-top');
    top.appendChild(avatar(s.name));
    const who = el('button', 'hs-name' + (lb.guest ? ' is-guest' : ''), lb.name);
    who.type = 'button';
    who.title = 'только этот человек';
    who.dataset.who = personKey(s);
    top.appendChild(who);
    if (s.editor) top.appendChild(el('span', 'hs-tag', 'редактор'));
    if (live) top.appendChild(el('span', 'hs-live', 'сейчас на сайте'));
    art.appendChild(top);
    art.appendChild(el('p', 'hs-when', hm(s.first) + '–' + hm(s.last) + ' · ' + dur(s.last - s.first) + ' · ' + (DEV[s.device] || 'устройство') + (s.screen ? ', ' + s.screen : '')));
    const views = (s.views || []).filter(v => v.k !== 'home');
    if (views.length) {
      // кратко: где побывал (без повторов), подробно — по времени
      const uniq = [];
      views.forEach(v => { const t = v.l; if (!uniq.includes(t)) uniq.push(t); });
      const ul = el('ul', 'hs-views');
      const opened = open_.has(s.sid);
      (opened ? views : uniq.slice(0, 3).map(l => ({ l }))).forEach(v => {
        const li = el('li', '', '');
        if (opened) li.appendChild(el('time', 'hs-t', hm(v.t)));
        li.appendChild(el('span', '', v.l));
        ul.appendChild(li);
      });
      art.appendChild(ul);
      if (uniq.length > 3 || views.length > uniq.length || opened) {
        const more = el('button', 'fi-more', opened ? 'кратко' : 'весь путь по времени' + (uniq.length > 3 ? ' (ещё ' + (uniq.length - 3) + ')' : ''));
        more.type = 'button'; more.dataset.sid = s.sid;
        art.appendChild(more);
      }
    } else art.appendChild(el('p', 'hs-none', 'ничего не открывал — только главная или заставка'));
    return art;
  }
  function renderFails(fails) {
    fails.sort((a, b) => b.t - a.t);
    if (!fails.length) { list.appendChild(el('p', 'fi-empty', 'За этот срок неверных паролей не было.')); return; }
    list.appendChild(el('p', 'hs-sum', 'Сам пароль не записывается — только когда, к чему и с какого устройства.'));
    let lastDay = '';
    fails.forEach(f => {
      const d = dayLabel(f.t);
      if (d !== lastDay) { list.appendChild(el('h4', 'fi-ep hs-day', d)); lastDay = d; }
      const art = el('article', 'hs-visit hs-fail');
      const top = el('div', 'hs-top');
      top.appendChild(el('time', 'hs-t', hm(f.t)));
      const lb = label(f.name || (f.sid ? 'anon_' + f.sid : ''));
      top.appendChild(el('span', 'hs-name-plain' + (lb.guest ? ' is-guest' : ''), lb.name));
      art.appendChild(top);
      art.appendChild(el('p', 'hs-when', '«' + (workName(f.work) || 'Низкий порог') + '» · ' + ua(f.device) + (f.screen ? ', ' + f.screen : '')));
      list.appendChild(art);
    });
  }

  // ── Открытие, события ────────────────────────────────────
  const isOpen = () => !panel.hidden && panel.classList.contains('open');
  async function open() {
    window.FnIndex && FnIndex.close(); window.Ratings && Ratings.close();
    panel.hidden = false;
    requestAnimationFrame(() => panel.classList.add('open'));
    btn.classList.add('is-on'); btn.setAttribute('aria-expanded', 'true');
    render();
    await load(true);
    if (isOpen()) render();
    setTimeout(() => list.focus({ preventScroll: true }), 60);
  }
  function close() {
    if (panel.hidden) return;
    panel.classList.remove('open');
    btn.classList.remove('is-on'); btn.setAttribute('aria-expanded', 'false');
    setTimeout(() => { if (!panel.classList.contains('open')) panel.hidden = true; }, 320);
  }
  btn.addEventListener('click', () => (isOpen() ? close() : open()));
  ['fnindex-btn', 'ratings-btn', 'menu-toggle', 'scenes-toggle'].forEach(id => document.getElementById(id)?.addEventListener('click', close));
  panel.addEventListener('click', async e => {
    const t = e.target.closest('button, input');
    if (!t) return;
    if (t.dataset.hs === 'close') { close(); return; }
    if (t.dataset.tab) { view.tab = t.dataset.tab; save(); render(); return; }
    if (t.dataset.days) { view.days = +t.dataset.days; save(); render(); await load(); render(); return; }
    if (t.dataset.hs === 'own') { view.own = t.checked; save(); render(); return; }
    if (t.dataset.hs === 'all') { view.who = null; render(); return; }
    if (t.dataset.who) { view.who = t.dataset.who; render(); list.scrollTop = 0; return; }
    if (t.dataset.sid) { open_.has(t.dataset.sid) ? open_.delete(t.dataset.sid) : open_.add(t.dataset.sid); render(); }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen()) close(); });

  let wasEd = null;
  const sync = () => {
    const on = document.body.classList.contains('editor-mode') && hasToken();
    if (on === wasEd) return;
    wasEd = on;
    btn.hidden = !on;
    if (!on) close();
  };
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  sync();
  window.History_ = { open, close, isOpen };
})();
