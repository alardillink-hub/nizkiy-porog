// Указатель сносок (только редактор): все сноски и приёмы сцены, эпизода или всей редакции —
// карточками с содержимым как есть. С карточки — к месту в тексте или сразу в правку.
// Ничего не хранит: данные берутся из текста на странице, черновика и ответа сервера.

(function () {
  const btn = document.getElementById('fnindex-btn');
  if (!btn) return;
  const SEL = '.footnote, .technique';
  const LINE = '.action-line, .dialogue-line, .name, .scene-title, .scene-label, .plaque, .block';
  const VIEW_KEY = 'np-fnindex-view';

  const panel = document.createElement('aside');
  panel.id = 'fn-index';
  panel.className = 'fi-panel';
  panel.hidden = true;
  panel.setAttribute('aria-labelledby', 'fi-title');
  panel.innerHTML =
    '<header class="fi-head">' +
      '<h3 id="fi-title">Сноски</h3>' +
      '<button type="button" class="np-icon" data-fi="close" aria-label="закрыть указатель сносок">×</button>' +
    '</header>' +
    '<div class="np-seg fi-scope" role="radiogroup" aria-label="где искать">' +
      '<button type="button" role="radio" data-scope="scene">Сцена <span class="fi-n" data-n="scene"></span></button>' +
      '<button type="button" role="radio" data-scope="ep">Эпизод <span class="fi-n" data-n="ep"></span></button>' +
      '<button type="button" role="radio" data-scope="all">Редакция <span class="fi-n" data-n="all"></span></button>' +
    '</div>' +
    '<div class="fi-tools">' +
      '<input type="search" class="np-input fi-q" placeholder="слово или текст сноски" aria-label="поиск по сноскам">' +
      '<div class="fi-types" role="radiogroup" aria-label="тип">' +
        '<button type="button" class="np-chip" role="radio" data-t="">все</button>' +
        '<button type="button" class="np-chip" role="radio" data-t="footnote">сноски</button>' +
        '<button type="button" class="np-chip" role="radio" data-t="technique">приёмы</button>' +
      '</div>' +
    '</div>' +
    '<div class="fi-list" tabindex="-1"></div>';
  document.body.appendChild(panel);
  const list = panel.querySelector('.fi-list');
  const qIn = panel.querySelector('.fi-q');

  let view = { scope: 'ep', type: '' };
  try { Object.assign(view, JSON.parse(localStorage.getItem(VIEW_KEY) || '{}')); } catch (e) {}
  let items = [], current = null, io = null;

  // ── Данные ───────────────────────────────────────────────

  const clean = t => (t || '').replace(/\s+/g, ' ').trim();

  function episodeOrder() {
    const order = [...document.querySelectorAll('#episodes-list .episode-item')].map(n => +n.dataset.ep).filter(Boolean);
    Object.keys((store.remote && store.remote.episodes) || {}).map(Number).forEach(n => { if (!order.includes(n)) order.push(n); });
    if (!order.includes(currentEpisode)) order.push(currentEpisode);
    return order;
  }

  // сцены эпизода как DOM-страницы: текущий — живой текст, остальные — черновик или версия сервера
  function pagesOf(ep) {
    if (ep === currentEpisode) return [...document.querySelectorAll('#scene-container > .scene-page')];
    const d = readDraft(ep);
    const r = store.remote && store.remote.episodes && store.remote.episodes[ep];
    const sc = d && d.dirty && d.scenes.length ? d.scenes : (r && r.scenes) || (d && d.scenes) || [];
    return sc.map(s => { const div = document.createElement('div'); div.innerHTML = s.html || ''; div._title = s.title; return div; });
  }

  function titleOf(page, idx) {
    const h = clean(page.querySelector('.scene-title')?.textContent);
    return h || clean(page._title) || 'Сцена ' + (idx + 1);
  }

  function context(span) {
    const line = span.closest(LINE) || span.parentElement;
    const full = line.textContent.replace(/\s+/g, ' ');
    const r = document.createRange();
    r.selectNodeContents(line);
    r.setEndBefore(span);
    const before = r.toString().replace(/\s+/g, ' ');
    const word = span.textContent.replace(/\s+/g, ' ');
    const after = full.slice(before.length + word.length);
    const cut = (s, n, left) => s.length <= n ? s : (left ? '…' + s.slice(-n).replace(/^\S*\s/, '') : s.slice(0, n).replace(/\s\S*$/, '') + '…');
    return { before: cut(before, 46, true).replace(/^\s+/, ''), word: clean(word), after: cut(after, 46, false).replace(/\s+$/, '') };
  }

  function collect() {
    const out = [];
    const eps = view.scope === 'all' ? episodeOrder() : [currentEpisode];
    eps.forEach(ep => {
      const pages = pagesOf(ep);
      pages.forEach((page, s) => {
        if (view.scope === 'scene' && s !== currentScene) return;
        const spans = [...page.querySelectorAll(SEL)];
        spans.forEach((sp, k) => {
          const type = sp.classList.contains('technique') ? 'technique' : 'footnote';
          out.push({ ep, scene: s, k, type, note: sp.dataset.note || '', ctx: context(sp), sceneTitle: titleOf(page, s),
            text: (sp.textContent + ' ' + (sp.dataset.note || '').replace(/<[^>]+>/g, ' ')).toLowerCase() });
        });
      });
    });
    return out;
  }

  function counts() {
    const cur = [...document.querySelectorAll('#scene-container > .scene-page')];
    const ep = cur.reduce((a, p) => a + p.querySelectorAll(SEL).length, 0);
    const sc = cur[currentScene] ? cur[currentScene].querySelectorAll(SEL).length : 0;
    let all = 0;
    episodeOrder().forEach(e => { all += e === currentEpisode ? ep : pagesOf(e).reduce((a, p) => a + p.querySelectorAll(SEL).length, 0); });
    return { scene: sc, ep, all };
  }

  // ── Отрисовка ────────────────────────────────────────────

  function unmountBodies() {
    if (io) { io.disconnect(); io = null; }
    list.querySelectorAll('.fi-body img').forEach(img => { try { ImageFx.unmount(img); } catch (e) {} });
    list.querySelectorAll('.fi-body audio, .fi-body video').forEach(m => { try { m.pause(); } catch (e) {} });
  }

  function fillBody(el) {
    if (el._done) return;
    el._done = true;
    const box = Notes.normalize(el._html);
    while (box.firstChild) el.appendChild(box.firstChild);
    try { ImageFx.mountAll(el); } catch (e) {}
    if (typeof driveAudioFallback === 'function') driveAudioFallback(el);
    // длинная сноска свёрнута, чтобы список читался; раскрывается кнопкой
    const more = el.parentElement.querySelector('.fi-more');
    const check = () => { if (!el.classList.contains('is-full')) more.hidden = el.scrollHeight <= el.clientHeight + 4; };
    requestAnimationFrame(check);
    el.querySelectorAll('img').forEach(img => img.addEventListener('load', check, { once: true }));
    clearTimeout(fillBody.t);
    fillBody.t = setTimeout(() => window.rehydrateEffects && rehydrateEffects(), 60);
  }

  function keyOf(it) { return it.ep + ':' + it.scene + ':' + it.k; }

  function render() {
    const keepTop = list.scrollTop;
    unmountBodies();
    items = collect();
    const q = clean(qIn.value).toLowerCase();
    const shown = items.filter(it => (!view.type || it.type === view.type) && (!q || it.text.includes(q)));
    const n = counts();
    panel.querySelectorAll('.fi-n').forEach(s => { s.textContent = n[s.dataset.n] || ''; });
    panel.querySelectorAll('[data-scope]').forEach(b => { const on = b.dataset.scope === view.scope; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', on); });
    panel.querySelectorAll('[data-t]').forEach(b => { const on = b.dataset.t === view.type; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', on); });

    list.innerHTML = '';
    if (!shown.length) {
      const p = document.createElement('p');
      p.className = 'fi-empty';
      const where = { scene: 'В этой сцене', ep: 'В этом эпизоде', all: 'В этой редакции' }[view.scope];
      const what = view.type === 'technique' ? 'приёмов' : view.type === 'footnote' ? 'сносок' : 'сносок и приёмов';
      p.textContent = q ? 'Ничего не нашлось по «' + clean(qIn.value) + '».' : where + ' ' + what + ' нет.';
      if (!q) p.insertAdjacentHTML('beforeend', '<span>Выделите слово в тексте и нажмите «сноска» на панели форматирования.</span>');
      list.appendChild(p);
      return;
    }
    io = 'IntersectionObserver' in window
      ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { fillBody(e.target); io.unobserve(e.target); } }), { root: list, rootMargin: '600px 0px' })
      : null;
    let lastEp = null, lastScene = null;
    shown.forEach(it => {
      if (view.scope === 'all' && it.ep !== lastEp) {
        const h = document.createElement('h4');
        h.className = 'fi-ep';
        h.textContent = episodeName(it.ep);
        list.appendChild(h);
        lastScene = null;
      }
      if (view.scope !== 'scene' && (it.scene !== lastScene || it.ep !== lastEp)) {
        const h = document.createElement('div');
        h.className = 'fi-scene';
        h.textContent = it.sceneTitle;
        list.appendChild(h);
      }
      lastEp = it.ep; lastScene = it.scene;
      list.appendChild(card(it));
    });
    list.scrollTop = keepTop;
  }

  function card(it) {
    const art = document.createElement('article');
    art.className = 'fi-card';
    art.dataset.type = it.type;
    art.dataset.key = keyOf(it);
    if (current === keyOf(it)) art.classList.add('is-current');
    art.innerHTML =
      '<div class="fi-top">' +
        '<button type="button" class="fi-word" title="показать в тексте"></button>' +
        '<span class="fi-kind">' + (it.type === 'technique' ? 'приём' : 'сноска') + '</span>' +
        '<span class="fi-act">' +
          '<button type="button" class="np-btn np-btn--small" data-go="show">к тексту</button>' +
          '<button type="button" class="np-btn np-btn--small" data-go="edit">править</button>' +
        '</span>' +
      '</div>' +
      '<p class="fi-ctx"></p>' +
      '<div class="fi-body note-body"></div>' +
      '<button type="button" class="fi-more" hidden aria-expanded="false">показать целиком</button>';
    art.querySelector('.fi-word').textContent = it.ctx.word || '—';
    const ctx = art.querySelector('.fi-ctx');
    ctx.append(it.ctx.before);
    const m = document.createElement('mark'); m.textContent = it.ctx.word; ctx.append(m);
    ctx.append(it.ctx.after);
    const body = art.querySelector('.fi-body');
    body._html = it.note;
    if (!it.note.replace(/<[^>]+>/g, '').trim() && !/<(img|iframe|audio|video|figure)/i.test(it.note)) {
      body._done = true;
      body.classList.add('fi-blank');
      body.textContent = 'пустая — откройте правку и допишите';
    } else if (io) io.observe(body); else fillBody(body);
    art._item = it;
    return art;
  }

  function markCurrent(key, scroll) {
    current = key;
    list.querySelectorAll('.fi-card.is-current').forEach(c => c.classList.remove('is-current'));
    const c = key && list.querySelector('.fi-card[data-key="' + key + '"]');
    if (c) { c.classList.add('is-current'); if (scroll) c.scrollIntoView({ block: 'nearest' }); }
  }

  // ── Переход к тексту ─────────────────────────────────────

  const narrow = () => window.matchMedia('(max-width: 760px)').matches;

  function findSpan(it) {
    const page = document.querySelectorAll('#scene-container > .scene-page')[it.scene];
    if (!page) return null;
    const spans = [...page.querySelectorAll(SEL)];
    const byPos = spans[it.k];
    if (byPos && clean(byPos.textContent) === it.ctx.word) return byPos;
    // пока список был открыт, текст поменялся — ищем ту же сноску по слову и содержимому
    return spans.find(s => clean(s.textContent) === it.ctx.word && (s.dataset.note || '') === it.note)
      || spans.find(s => clean(s.textContent) === it.ctx.word) || byPos || null;
  }

  async function go(it, edit) {
    if (window.Notes && Notes.isEditing() && !Notes.closeEditor(false)) return;
    if (it.ep !== currentEpisode) {
      document.querySelectorAll('.episode-item').forEach(i => i.classList.toggle('active', +i.dataset.ep === it.ep));
      await loadEpisode(it.ep);
      if (currentEpisode !== it.ep) return;
    }
    if (it.scene !== currentScene) showScene(it.scene, it.scene > currentScene ? 'next' : 'prev');
    const span = findSpan(it);
    if (!span) { render(); return; }
    markCurrent(keyOf(it));
    // правка сноски открывается справа: на экранах уже 1500 px двум панелям и тексту места не хватит
    if (narrow() || (edit && window.innerWidth < 1500)) close();
    setTimeout(() => {
      // страница сцены может ещё ехать (переход между сценами) — считаем от неё, а не от экрана
      const page = span.closest('.scene-page');
      if (page) page.scrollTop += span.getBoundingClientRect().top - page.getBoundingClientRect().top - page.clientHeight * 0.4;
      span.classList.remove('fi-flash');
      void span.offsetWidth;
      span.classList.add('fi-flash');
      setTimeout(() => span.classList.remove('fi-flash'), 1900);
      if (edit && window.Notes) Notes.openEdit(span);
    }, 140);
  }

  // ── Открытие, события ────────────────────────────────────

  function open() {
    window.Ratings && Ratings.close();
    document.getElementById('scenes-panel')?.classList.remove('open');
    document.getElementById('menu')?.classList.remove('open');
    if (typeof layoutSidePanels === 'function') layoutSidePanels();
    panel.hidden = false;
    requestAnimationFrame(() => panel.classList.add('open'));
    document.getElementById('main')?.classList.add('fi-open');
    btn.classList.add('is-on');
    btn.setAttribute('aria-expanded', 'true');
    render();
    setTimeout(() => list.focus({ preventScroll: true }), 60);
  }
  function close() {
    if (panel.hidden) return;
    panel.classList.remove('open');
    if (!(window.Ratings && Ratings.isOpen())) document.getElementById('main')?.classList.remove('fi-open');
    btn.classList.remove('is-on');
    btn.setAttribute('aria-expanded', 'false');
    setTimeout(() => { if (!panel.classList.contains('open')) { panel.hidden = true; unmountBodies(); list.innerHTML = ''; } }, 320);
  }
  const isOpen = () => !panel.hidden && panel.classList.contains('open');
  let rt = 0;
  const refresh = () => { if (!isOpen()) return; clearTimeout(rt); rt = setTimeout(render, 250); };

  btn.addEventListener('click', () => (isOpen() ? close() : open()));
  ['menu-toggle', 'scenes-toggle'].forEach(id => document.getElementById(id)?.addEventListener('click', close));
  panel.querySelector('[data-fi="close"]').addEventListener('click', close);
  panel.querySelectorAll('[data-scope]').forEach(b => b.addEventListener('click', () => {
    view.scope = b.dataset.scope; save(); list.scrollTop = 0; render();
  }));
  panel.querySelectorAll('[data-t]').forEach(b => b.addEventListener('click', () => {
    view.type = b.dataset.t; save(); list.scrollTop = 0; render();
  }));
  qIn.addEventListener('input', () => { list.scrollTop = 0; clearTimeout(rt); rt = setTimeout(render, 120); });
  function save() { try { localStorage.setItem(VIEW_KEY, JSON.stringify(view)); } catch (e) {} }

  list.addEventListener('click', (e) => {
    const c = e.target.closest('.fi-card');
    if (!c || !c._item) return;
    const more = e.target.closest('.fi-more');
    if (more) {
      const b = c.querySelector('.fi-body'), full = !b.classList.contains('is-full');
      b.classList.toggle('is-full', full);
      more.textContent = full ? 'свернуть' : 'показать целиком';
      more.setAttribute('aria-expanded', full);
      if (!full) c.scrollIntoView({ block: 'nearest' });
      return;
    }
    const g = e.target.closest('[data-go]');
    if (g) { go(c._item, g.dataset.go === 'edit'); return; }
    if (e.target.closest('.fi-word, .fi-ctx')) go(c._item, false);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !isOpen()) return;
    if (window.Notes && Notes.isEditing()) return; // сначала закрывается правка сноски
    if (document.activeElement === qIn && qIn.value) return; // Esc в поиске очищает его
    if (e.target.closest && e.target.closest('.scene-page')) return;
    close();
  });

  // клик по сноске в тексте — показать её карточку
  document.addEventListener('click', (e) => {
    if (!isOpen()) return;
    const fn = e.target.closest && e.target.closest('#scene-container ' + SEL.split(', ').join(', #scene-container '));
    if (!fn) return;
    const page = fn.closest('.scene-page');
    const s = [...document.querySelectorAll('#scene-container > .scene-page')].indexOf(page);
    const k = [...page.querySelectorAll(SEL)].indexOf(fn);
    setTimeout(() => markCurrent(currentEpisode + ':' + s + ':' + k, true), 0);
  }, true);

  // правки, смена эпизода и сцены — список следует за текстом
  const wrap = (name, after) => {
    const f = window[name];
    if (typeof f !== 'function') return;
    window[name] = function () { const r = f.apply(this, arguments); after(r); return r; };
  };
  wrap('saveState', refresh);
  wrap('loadEpisode', (p) => { if (p && p.then) p.then(refresh); else refresh(); });
  wrap('showScene', () => { if (view.scope === 'scene') refresh(); });

  // кнопка видна только в редакторе
  const sync = () => {
    const on = document.body.classList.contains('editor-mode');
    btn.hidden = !on;
    if (!on) close();
  };
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  sync();

  window.FnIndex = { open, close, isOpen, render };
})();
