// Оценки сцен (только редактор): кто и как оценил сцену, эпизод, редакцию.
// Под кнопкой «оценить сцену» в редакторе — короткая сводка; по ней или по кнопке сверху — панель.

(function () {
  const btn = document.getElementById('ratings-btn');
  if (!btn) return;
  const VIEW_KEY = 'np-ratings-view';

  const panel = document.createElement('aside');
  panel.id = 'rt-panel';
  panel.className = 'fi-panel rt-panel';
  panel.hidden = true;
  panel.setAttribute('aria-labelledby', 'rt-title');
  panel.innerHTML =
    '<header class="fi-head">' +
      '<h3 id="rt-title">Оценки</h3>' +
      '<button type="button" class="np-icon" data-rt="close" aria-label="закрыть оценки">×</button>' +
    '</header>' +
    '<div class="np-seg fi-scope" role="radiogroup" aria-label="что показать">' +
      '<button type="button" role="radio" data-scope="scene">Сцена <span class="fi-n" data-n="scene"></span></button>' +
      '<button type="button" role="radio" data-scope="ep">Эпизод <span class="fi-n" data-n="ep"></span></button>' +
      '<button type="button" role="radio" data-scope="all">Редакция <span class="fi-n" data-n="all"></span></button>' +
    '</div>' +
    '<div class="fi-list rt-list" tabindex="-1" aria-live="polite"></div>';
  document.body.appendChild(panel);
  const list = panel.querySelector('.rt-list');

  let view = { scope: 'scene' };
  try { Object.assign(view, JSON.parse(localStorage.getItem(VIEW_KEY) || '{}')); } catch (e) {}
  let items = null, loadedAt = 0, loading = null, failed = false;
  const opened = new Set(); // раскрытые сцены в списках эпизода и редакции

  // ── Данные ───────────────────────────────────────────────

  function load(force) {
    if (!hasToken()) return Promise.resolve(items || []);
    if (!force && items && Date.now() - loadedAt < 30000) return Promise.resolve(items);
    if (loading) return loading;
    loading = apiGet('ratings&token=' + encodeURIComponent(getToken())).then(r => {
      if (!r || !r.ok || !Array.isArray(r.items)) throw new Error(r && r.error || 'bad');
      items = r.items; loadedAt = Date.now(); failed = false;
      return items;
    }).catch(() => { failed = true; return items || []; }).finally(() => { loading = null; });
    return loading;
  }

  const clean = t => (t || '').replace(/\s+/g, ' ').trim();
  const normTitle = t => clean(t).toLowerCase().replace(/[«»"']/g, '');

  function episodeOrder() {
    const order = [...document.querySelectorAll('#episodes-list .episode-item')].map(n => +n.dataset.ep).filter(Boolean);
    Object.keys((store.remote && store.remote.episodes) || {}).map(Number).forEach(n => { if (!order.includes(n)) order.push(n); });
    if (!order.includes(currentEpisode)) order.push(currentEpisode);
    return order;
  }
  // названия сцен эпизода: текущий — из текста на странице, остальные — черновик или сервер
  function sceneTitles(ep) {
    if (ep === currentEpisode) {
      return [...document.querySelectorAll('#scene-container > .scene-page')].map((p, i) =>
        clean(p.querySelector('.scene-title')?.textContent) || (scenes[i] && scenes[i].title) || 'Сцена ' + (i + 1));
    }
    const d = readDraft(ep);
    const r = store.remote && store.remote.episodes && store.remote.episodes[ep];
    const sc = d && d.dirty && d.scenes.length ? d.scenes : (r && r.scenes) || (d && d.scenes) || [];
    return sc.map((s, i) => {
      let t = s.title;
      if (!t && s.html) { const m = /<h2[^>]*class="scene-title"[^>]*>([\s\S]*?)<\/h2>/.exec(s.html); if (m) t = m[1].replace(/<[^>]+>/g, ''); }
      return clean(t) || 'Сцена ' + (i + 1);
    });
  }
  // к какой сцене относится оценка: сначала по названию (сцены могли переставить), потом по номеру
  function placeOf(r, titles) {
    const want = normTitle(r.sceneTitle);
    if (want) {
      const hits = titles.map((t, i) => normTitle(t) === want ? i : -1).filter(i => i >= 0);
      if (hits.length) return hits.includes(r.scene) ? r.scene : hits[0];
      return -1;
    }
    return Number.isInteger(r.scene) && r.scene >= 0 && r.scene < titles.length ? r.scene : -1;
  }
  // { ep: { titles, byScene: [[...]], lost: [...] } }
  function grouped() {
    const out = {};
    const eps = episodeOrder();
    eps.forEach(ep => { out[ep] = { titles: sceneTitles(ep), byScene: [], lost: [] }; });
    (items || []).forEach(r => {
      const ep = +r.ep;
      if (!out[ep]) { out[ep] = { titles: [], byScene: [], lost: [] }; eps.push(ep); }
      const g = out[ep];
      const i = placeOf(r, g.titles);
      if (i < 0) g.lost.push(r); else (g.byScene[i] || (g.byScene[i] = [])).push(r);
    });
    out._order = eps;
    return out;
  }
  const sum = arr => arr.reduce((a, r) => a + r.stars, 0);
  const avg = arr => arr.length ? sum(arr) / arr.length : 0;
  const fmt = x => x.toFixed(1).replace('.', ',').replace(',0', '');
  const plural = (n, a, b, c) => n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? b : c;
  const countLabel = n => n + ' ' + plural(n, 'оценка', 'оценки', 'оценок');

  // ── Отрисовка ────────────────────────────────────────────

  function starsEl(v, cls) {
    const s = document.createElement('span');
    s.className = 'rt-stars' + (cls ? ' ' + cls : '');
    s.setAttribute('role', 'img');
    s.setAttribute('aria-label', fmt(v) + ' из 5');
    const five = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z"/></svg>'.repeat(5);
    const on = document.createElement('span'); on.className = 'rt-stars-on'; on.innerHTML = five;
    on.style.width = (v / 5 * 100) + '%';
    const off = document.createElement('span'); off.className = 'rt-stars-off'; off.innerHTML = five;
    s.append(off, on);
    return s;
  }

  function summary(arr, title) {
    const box = document.createElement('section');
    box.className = 'rt-sum';
    if (title) {
      const h = document.createElement('div'); h.className = 'fi-scene rt-sum-title'; h.textContent = title; box.appendChild(h);
    }
    const row = document.createElement('div'); row.className = 'rt-sum-row';
    const big = document.createElement('div'); big.className = 'rt-big'; big.textContent = arr.length ? fmt(avg(arr)) : '—';
    const side = document.createElement('div'); side.className = 'rt-sum-side';
    side.appendChild(starsEl(avg(arr)));
    const n = document.createElement('div'); n.className = 'rt-count'; n.textContent = arr.length ? countLabel(arr.length) : 'оценок пока нет';
    side.appendChild(n);
    row.append(big, side);
    box.appendChild(row);
    if (arr.length) {
      const dist = document.createElement('div'); dist.className = 'rt-dist';
      const max = Math.max(1, ...[1, 2, 3, 4, 5].map(k => arr.filter(r => r.stars === k).length));
      for (let k = 5; k >= 1; k--) {
        const c = arr.filter(r => r.stars === k).length;
        const line = document.createElement('div'); line.className = 'rt-dist-row' + (c ? '' : ' is-zero');
        line.innerHTML = '<span class="rt-dist-k">' + k + '</span><span class="rt-bar"><span></span></span><span class="rt-dist-c">' + c + '</span>';
        line.querySelector('.rt-bar span').style.width = (c / max * 100) + '%';
        line.setAttribute('aria-label', k + ' ' + plural(k, 'звезда', 'звезды', 'звёзд') + ': ' + c);
        dist.appendChild(line);
      }
      box.appendChild(dist);
    }
    return box;
  }

  function card(r) {
    const art = document.createElement('article');
    art.className = 'rt-card';
    const top = document.createElement('div'); top.className = 'rt-card-top';
    top.appendChild(starsEl(r.stars, 'rt-stars--small'));
    const who = document.createElement('span'); who.className = 'rt-who';
    const lb = readerLabel(r.name);
    who.textContent = lb.name;
    if (lb.guest) who.classList.add('is-guest');
    if (r.editor) who.textContent += ' (редактор)';
    const when = document.createElement('time'); when.className = 'rt-when';
    when.dateTime = new Date(r.ts).toISOString();
    when.textContent = window.Comments && Comments.dateLabel ? Comments.dateLabel(r.ts) : new Date(r.ts).toLocaleString('ru');
    top.append(who, when);
    art.appendChild(top);
    const html = window.Comments && Comments._clean ? Comments._clean(r.html) : '';
    const box = document.createElement('div'); box.innerHTML = html;
    if (clean(box.textContent) || box.querySelector('img, iframe, audio, video')) {
      box.className = 'rt-text note-body';
      art.appendChild(box);
      try { ImageFx.mountAll(box); } catch (e) {}
    }
    return art;
  }

  function cards(arr) {
    const wrap = document.createDocumentFragment();
    arr.slice().sort((a, b) => b.ts - a.ts).forEach(r => wrap.appendChild(card(r)));
    return wrap;
  }

  function sceneRow(ep, i, title, arr) {
    const key = ep + ':' + i;
    const row = document.createElement('div');
    row.className = 'rt-row' + (arr.length ? '' : ' is-empty') + (opened.has(key) ? ' is-open' : '');
    const head = document.createElement('div'); head.className = 'rt-row-head';
    const t = document.createElement('button'); t.type = 'button'; t.className = 'rt-row-title';
    t.setAttribute('aria-expanded', opened.has(key));
    t.disabled = !arr.length;
    const name = document.createElement('span'); name.className = 'rt-row-name'; name.textContent = title; t.title = title;
    const val = document.createElement('span'); val.className = 'rt-row-val';
    if (arr.length) { val.append(starsEl(avg(arr), 'rt-stars--small')); val.insertAdjacentText('beforeend', ' ' + fmt(avg(arr)) + ' · ' + arr.length); }
    else val.textContent = 'нет оценок';
    t.append(name, val);
    const go = document.createElement('button'); go.type = 'button'; go.className = 'np-btn np-btn--small rt-go'; go.textContent = 'к сцене';
    go.setAttribute('aria-label', 'открыть сцену «' + title + '»');
    t.addEventListener('click', () => { opened.has(key) ? opened.delete(key) : opened.add(key); render(); });
    go.addEventListener('click', () => goTo(ep, i));
    head.append(t, go);
    row.appendChild(head);
    if (opened.has(key) && arr.length) {
      const body = document.createElement('div'); body.className = 'rt-row-body';
      body.appendChild(cards(arr));
      row.appendChild(body);
    }
    return row;
  }

  function lostBlock(arr) {
    const sec = document.createElement('div'); sec.className = 'rt-lost';
    const h = document.createElement('div'); h.className = 'fi-scene'; h.textContent = 'Сцены с таким названием больше нет';
    sec.appendChild(h);
    arr.slice().sort((a, b) => b.ts - a.ts).forEach(r => {
      const c = card(r);
      if (r.sceneTitle) { const p = document.createElement('p'); p.className = 'rt-was'; p.textContent = 'была: ' + r.sceneTitle; c.appendChild(p); }
      sec.appendChild(c);
    });
    return sec;
  }

  function render() {
    const keep = list.scrollTop;
    list.querySelectorAll('img').forEach(img => { try { ImageFx.unmount(img); } catch (e) {} });
    list.innerHTML = '';
    panel.querySelectorAll('[data-scope]').forEach(b => { const on = b.dataset.scope === view.scope; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', on); });
    if (!items) {
      const p = document.createElement('p'); p.className = 'fi-empty';
      p.textContent = failed ? 'Оценки не загрузились. Проверьте связь и откройте панель ещё раз.' : 'Загружаю оценки…';
      list.appendChild(p);
      return;
    }
    const g = grouped();
    const cur = g[currentEpisode];
    const sceneArr = (cur.byScene[currentScene] || []);
    const epArr = cur.byScene.flat().concat(cur.lost);
    const allArr = items;
    const nn = { scene: sceneArr.length, ep: epArr.length, all: allArr.length };
    panel.querySelectorAll('.fi-n').forEach(s => { s.textContent = nn[s.dataset.n] || ''; });

    if (failed) {
      const p = document.createElement('p'); p.className = 'rt-warn';
      p.textContent = 'Не удалось обновить — показаны оценки, загруженные раньше.';
      list.appendChild(p);
    }
    if (view.scope === 'scene') {
      list.appendChild(summary(sceneArr, cur.titles[currentScene] || ''));
      if (sceneArr.length) list.appendChild(cards(sceneArr));
      else {
        const p = document.createElement('p'); p.className = 'fi-empty';
        p.textContent = 'Эту сцену пока никто не оценил.';
        list.appendChild(p);
      }
    } else if (view.scope === 'ep') {
      list.appendChild(summary(epArr, episodeName(currentEpisode)));
      cur.titles.forEach((t, i) => list.appendChild(sceneRow(currentEpisode, i, t, cur.byScene[i] || [])));
      if (cur.lost.length) list.appendChild(lostBlock(cur.lost));
    } else {
      list.appendChild(summary(allArr, ''));
      g._order.forEach(ep => {
        const e = g[ep];
        const arr = e.byScene.flat().concat(e.lost);
        if (!arr.length) return;
        const h = document.createElement('h4'); h.className = 'fi-ep rt-ep';
        const nm = document.createElement('span'); nm.textContent = episodeName(ep);
        const v = document.createElement('span'); v.className = 'rt-row-val'; v.append(starsEl(avg(arr), 'rt-stars--small')); v.insertAdjacentText('beforeend', ' ' + fmt(avg(arr)) + ' · ' + arr.length);
        h.append(nm, v);
        list.appendChild(h);
        e.titles.forEach((t, i) => { if ((e.byScene[i] || []).length) list.appendChild(sceneRow(ep, i, t, e.byScene[i])); });
        const unrated = e.titles.filter((t, i) => !(e.byScene[i] || []).length).length;
        if (unrated) { const p = document.createElement('p'); p.className = 'rt-unrated'; p.textContent = 'без оценок: ' + unrated + ' ' + plural(unrated, 'сцена', 'сцены', 'сцен'); list.appendChild(p); }
        if (e.lost.length) list.appendChild(lostBlock(e.lost));
      });
      if (!allArr.length) { const p = document.createElement('p'); p.className = 'fi-empty'; p.textContent = 'В этой редакции оценок пока нет.'; list.appendChild(p); }
    }
    list.scrollTop = keep;
    if (window.rehydrateEffects) setTimeout(rehydrateEffects, 30);
  }

  // ── Сводка под кнопкой «оценить сцену» ───────────────────

  function chips() {
    document.querySelectorAll('.rt-chip').forEach(c => c.remove());
    if (!document.body.classList.contains('editor-mode') || !items) return;
    const g = grouped()[currentEpisode];
    document.querySelectorAll('#scene-container > .scene-page').forEach((page, i) => {
      const arr = g.byScene[i] || [];
      const wrap = page.querySelector('.rate-wrap');
      if (!wrap || !arr.length) return;
      const c = document.createElement('button');
      c.type = 'button';
      c.className = 'rt-chip';
      c.append(starsEl(avg(arr), 'rt-stars--small'));
      c.insertAdjacentText('beforeend', ' ' + fmt(avg(arr)) + ' · ' + countLabel(arr.length));
      c.setAttribute('aria-label', 'оценки сцены: ' + fmt(avg(arr)) + ' из 5, ' + countLabel(arr.length));
      c.addEventListener('click', () => { view.scope = 'scene'; save(); open(); });
      wrap.appendChild(c);
    });
  }

  // ── Переход ──────────────────────────────────────────────

  async function goTo(ep, i) {
    if (ep !== currentEpisode) {
      document.querySelectorAll('.episode-item').forEach(n => n.classList.toggle('active', +n.dataset.ep === ep));
      await loadEpisode(ep);
      if (currentEpisode !== ep) return;
    }
    if (i !== currentScene) showScene(i, i > currentScene ? 'next' : 'prev');
    if (window.matchMedia('(max-width: 760px)').matches) close();
    else { view.scope = 'scene'; save(); render(); }
  }

  // ── Открытие ─────────────────────────────────────────────

  const isOpen = () => !panel.hidden && panel.classList.contains('open');
  function open() {
    window.FnIndex && FnIndex.close();
    document.getElementById('scenes-panel')?.classList.remove('open');
    document.getElementById('menu')?.classList.remove('open');
    if (typeof layoutSidePanels === 'function') layoutSidePanels();
    panel.hidden = false;
    requestAnimationFrame(() => panel.classList.add('open'));
    document.getElementById('main')?.classList.add('fi-open');
    btn.classList.add('is-on'); btn.setAttribute('aria-expanded', 'true');
    render();
    load(true).then(() => { if (isOpen()) render(); chips(); });
    setTimeout(() => list.focus({ preventScroll: true }), 60);
  }
  function close() {
    if (panel.hidden) return;
    panel.classList.remove('open');
    if (!(window.FnIndex && FnIndex.isOpen())) document.getElementById('main')?.classList.remove('fi-open');
    btn.classList.remove('is-on'); btn.setAttribute('aria-expanded', 'false');
    setTimeout(() => { if (!panel.classList.contains('open')) { panel.hidden = true; list.innerHTML = ''; } }, 320);
  }
  function save() { try { localStorage.setItem(VIEW_KEY, JSON.stringify(view)); } catch (e) {} }

  btn.addEventListener('click', () => (isOpen() ? close() : open()));
  document.getElementById('fnindex-btn')?.addEventListener('click', close);
  ['menu-toggle', 'scenes-toggle'].forEach(id => document.getElementById(id)?.addEventListener('click', close));
  panel.querySelector('[data-rt="close"]').addEventListener('click', close);
  panel.querySelectorAll('[data-scope]').forEach(b => b.addEventListener('click', () => { view.scope = b.dataset.scope; save(); list.scrollTop = 0; render(); }));
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && isOpen() && !(window.Notes && Notes.isEditing())) close();
  });

  const wrap = (name, after) => {
    const f = window[name];
    if (typeof f !== 'function') return;
    window[name] = function () { const r = f.apply(this, arguments); after(r); return r; };
  };
  let ct = 0;
  const later = () => { clearTimeout(ct); ct = setTimeout(() => { chips(); if (isOpen()) render(); }, 200); };
  wrap('loadEpisode', p => { if (p && p.then) p.then(later); else later(); });
  wrap('showScene', () => { if (isOpen() && view.scope === 'scene') render(); });
  wrap('saveState', () => { clearTimeout(ct); ct = setTimeout(chips, 600); });

  let wasOn = null;
  const sync = () => {
    const on = document.body.classList.contains('editor-mode');
    if (on === wasOn) return;
    wasOn = on;
    btn.hidden = !on;
    if (on) load().then(chips); else { close(); chips(); }
  };
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  sync();

  window.Ratings = {
    open, close, isOpen,
    added(it) { if (items && it) { items.push(it); chips(); if (isOpen()) render(); } }
  };
})();
