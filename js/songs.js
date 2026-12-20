// Песни из каталога сайта — одна песня во многих местах.
//  · NPSong.pick({ mode: 'song' | 'dest', … }) — окно каталога: выбрать песню или альбом-назначение.
//  · Карточка песни в тексте: <div class="np-song" data-w="проект" data-t="песня"> — сайт сам
//    рисует обложку, название, плеер и текст, который загорается по таймингам.
//  · Песня, вставленная куда-то, слышна по ссылке всем, кто видит это место (NPSong.share).
(function () {
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = s => (isFinite(s) && s > 0 ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') : '0:00');
  const tok = () => (typeof getToken === 'function' ? getToken() : '') || '';
  const ed = () => document.body.classList.contains('editor-mode') && !!tok();
  const norm = s => String(s || '').toLowerCase().replace(/ё/g, 'е');

  // ── Данные ───────────────────────────────────────────────
  let cat = null, catAt = 0;
  async function catalog(fresh) {
    if (cat && !fresh && Date.now() - catAt < 60000) return cat;
    const r = await apiPost({ action: 'music_catalog', token: tok() }).catch(() => null);
    if (!r || !r.ok) throw new Error((r && r.error) || 'нет связи');
    cat = r.works; catAt = Date.now();
    return cat;
  }
  const songs = new Map();
  function song(w, t) {
    const k = w + '/' + t;
    if (!songs.has(k)) {
      const key = typeof getReaderKey === 'function' ? getReaderKey(w) : '';
      const p = fetch(API_URL + '?action=song&w=' + encodeURIComponent(w) + '&t=' + encodeURIComponent(t) + (key ? '&key=' + encodeURIComponent(key) : '') + (tok() ? '&token=' + encodeURIComponent(tok()) : ''))
        .then(r => r.json()).then(r => { if (!r || !r.ok) throw new Error((r && r.error) || 'song'); return r.song; });
      songs.set(k, p);
      p.catch(() => songs.delete(k));
    }
    return songs.get(k);
  }
  async function share(w, t) {
    const r = await apiPost({ action: 'music_share', token: tok(), w, t }).catch(() => null);
    if (r && r.ok && r.song) songs.set(w + '/' + t, Promise.resolve(r.song));
    return !!(r && r.ok);
  }
  const cover = (url, cls) => url ? '<img class="' + cls + '" src="' + esc(url) + '" alt="" loading="lazy" decoding="async">' : '<span class="' + cls + ' is-empty" aria-hidden="true"></span>';

  // ── Окно каталога ────────────────────────────────────────
  // opts: mode 'song' — выбрать песню; 'dest' — выбрать альбом. title, hint, here {w, a} — текущий альбом,
  // skip {w, t} — песня, которую переносят (её в списке не показываем), alt {label, fn} — запасной путь.
  function pick(opts) {
    opts = opts || {};
    return new Promise(resolve => {
      const dlg = document.createElement('dialog');
      dlg.className = 'nps-pick';
      dlg.setAttribute('aria-label', opts.title || 'Каталог песен');
      dlg.innerHTML =
        '<header class="nps-pick-h"><h2>' + esc(opts.title || (opts.mode === 'dest' ? 'Куда' : 'Песня из каталога')) + '</h2>' +
          '<button type="button" class="nps-x" data-x aria-label="закрыть">' +
          '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg></button></header>' +
        (opts.hint ? '<p class="nps-pick-hint">' + esc(opts.hint) + '</p>' : '') +
        '<label class="nps-find"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="6" cy="6" r="4.2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M9.2 9.2L12.5 12.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>' +
          '<input type="search" placeholder="' + (opts.mode === 'dest' ? 'альбом или проект' : 'песня, альбом или проект') + '" aria-label="поиск по каталогу" autocomplete="off"></label>' +
        '<div class="nps-list" role="listbox" aria-label="каталог"><p class="nps-empty">Загружаю каталог…</p></div>' +
        (opts.alt ? '<footer class="nps-pick-f"><button type="button" class="nps-alt" data-alt>' + esc(opts.alt.label) + '</button></footer>' : '');
      document.body.appendChild(dlg);
      const list = dlg.querySelector('.nps-list'), inp = dlg.querySelector('input');
      let works = [], done = false;
      const finish = v => { if (done) return; done = true; dlg.close(); dlg.remove(); resolve(v); };
      dlg.addEventListener('close', () => finish(null));
      dlg.addEventListener('click', e => {
        if (e.target === dlg) { finish(null); return; } // щелчок по затемнению
        if (e.target.closest('[data-x]')) { finish(null); return; }
        if (e.target.closest('[data-alt]')) { finish(null); opts.alt.fn(); return; }
        const b = e.target.closest('[data-pick]');
        if (!b || b.disabled) return;
        const v = JSON.parse(b.dataset.pick);
        finish(v);
      });
      dlg.addEventListener('keydown', e => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
        const items = [...list.querySelectorAll('[data-pick]:not([disabled])')];
        if (!items.length) return;
        e.preventDefault();
        const i = items.indexOf(document.activeElement);
        const j = e.key === 'ArrowDown' ? (i < 0 ? 0 : Math.min(items.length - 1, i + 1)) : (i <= 0 ? -1 : i - 1);
        if (j < 0) inp.focus(); else items[j].focus();
      });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') { const f = list.querySelector('[data-pick]:not([disabled])'); if (f) { e.preventDefault(); f.click(); } } });
      inp.addEventListener('input', draw);
      dlg.showModal();
      inp.focus();
      catalog().then(w => { works = w; draw(); }).catch(err => { list.innerHTML = '<p class="nps-empty">Каталог не загрузился: ' + esc(err.message) + '. Проверьте связь и откройте окно снова.</p>'; });

      function draw() {
        const q = norm(inp.value.trim());
        const hit = (...s) => !q || s.some(x => norm(x).includes(q));
        let html = '';
        works.forEach(w => {
          let body = '';
          w.albums.forEach(a => {
            if (opts.mode === 'dest') {
              if (!hit(w.name, a.title)) return;
              const here = opts.here && opts.here.w === w.id && opts.here.a === a.id;
              const n = a.tracks.length;
              body += '<button type="button" class="nps-row nps-row--album" role="option" data-pick="' + esc(JSON.stringify({ w: w.id, a: a.id, wname: w.name, aname: a.title })) + '"' + (here ? ' disabled aria-disabled="true"' : '') + '>' +
                cover(a.cover, 'nps-cv') +
                '<span class="nps-row-t">' + esc(a.title) + (a.draft ? '<em class="nps-tag">черновик</em>' : '') + '</span>' +
                '<span class="nps-row-m">' + (here ? 'здесь' : n + ' ' + (n % 10 === 1 && n % 100 !== 11 ? 'песня' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'песни' : 'песен')) + '</span></button>';
              return;
            }
            const tracks = a.tracks.filter(t => !t.ref && !(opts.skip && opts.skip.w === w.id && opts.skip.t === t.id) && hit(t.title, a.title, w.name));
            if (!tracks.length) return;
            body += '<div class="nps-al">' + cover(a.cover, 'nps-cv nps-cv--s') + '<span class="nps-al-t">' + esc(a.title) + (a.year ? ' <span class="nps-dim">' + esc(a.year) + '</span>' : '') + '</span></div>' +
              tracks.map(t => '<button type="button" class="nps-row" role="option" data-pick="' + esc(JSON.stringify({ w: w.id, t: t.id, title: t.title })) + '">' +
                '<span class="nps-row-t">' + esc(t.title) + '</span>' +
                '<span class="nps-row-m">' + (t.sync ? '<em class="nps-tag" title="строки загораются в такт">тайминги</em>' : t.lyrics ? '<em class="nps-tag">текст</em>' : '') +
                (t.audio ? (t.dur ? fmt(t.dur) : '') : '<em class="nps-tag nps-tag--off">без звука</em>') + '</span></button>').join('');
          });
          if (body) html += '<section class="nps-w"><h3 class="nps-w-t">' + esc(w.name) + '</h3>' + body + '</section>';
        });
        list.innerHTML = html || '<p class="nps-empty">' + (q ? 'Ничего не нашлось — попробуйте другое слово.' : opts.mode === 'dest' ? 'Альбомов пока нет — создайте альбом в музыкальном проекте.' : 'Песен пока нет — загрузите их в музыкальном проекте.') + '</p>';
      }
    });
  }

  // ── Карточка песни в тексте ──────────────────────────────
  let player = null, cur = null; // один звук на все карточки страницы
  function audioEl() {
    if (player) return player;
    player = NPVol.bind(new Audio());
    player.preload = 'metadata';
    player.addEventListener('timeupdate', tick);
    player.addEventListener('play', () => { paint(); document.querySelectorAll('audio').forEach(a => { if (a !== player && !a.paused) a.pause(); }); });
    player.addEventListener('pause', paint);
    player.addEventListener('ended', () => { paint(); });
    player.addEventListener('loadedmetadata', tick);
    return player;
  }
  // другой плеер на странице заиграл — карточка замолкает
  document.addEventListener('play', e => { if (player && e.target !== player && e.target.tagName === 'AUDIO' && !player.paused) player.pause(); }, true);

  function hydrate(root) {
    (root || document).querySelectorAll('.np-song[data-t]').forEach(el => {
      if (el.dataset.ready === el.dataset.w + '/' + el.dataset.t) return;
      el.dataset.ready = el.dataset.w + '/' + el.dataset.t;
      el.contentEditable = 'false';
      el.innerHTML = '<div class="nps-card is-loading"><span class="nps-cv nps-cv--c is-empty"></span><div class="nps-main"><div class="nps-t">Песня загружается…</div></div></div>';
      song(el.dataset.w, el.dataset.t).then(s => draw(el, s)).catch(err => {
        el.innerHTML = '<div class="nps-card is-missing"><div class="nps-main"><div class="nps-t">' + (err.message === 'missing' ? 'Песня удалена из каталога' : 'Песню сейчас не послушать') + '</div>' +
          '<div class="nps-m">' + (err.message === 'missing' ? 'Карточку можно убрать или заменить другой песней.' : 'Нет связи или доступа. Обновите страницу позже.') + '</div></div><div class="nps-side">' + tools() + '</div></div>';
      });
    });
  }
  const tools = () => '<span class="nps-tools"><button type="button" class="nps-tool" data-nps="swap" title="заменить песню">заменить</button><button type="button" class="nps-tool" data-nps="del" title="убрать карточку из текста" aria-label="убрать карточку">×</button></span>';
  function draw(el, s) {
    el.__song = s;
    const lines = (s.lyrics || '').split('\n'), has = !!(s.lyrics || '').trim();
    el.innerHTML =
      '<div class="nps-card">' +
        cover(s.album.cover, 'nps-cv nps-cv--c') +
        '<div class="nps-main">' +
          '<div class="nps-t">' + esc(s.title) + '</div>' +
          '<div class="nps-m"><a href="?w=' + encodeURIComponent(s.w) + '#/t/' + encodeURIComponent(s.t) + '" target="_blank" rel="noopener">' + esc(s.album.title) + '</a> · ' + esc(s.work.name) + '</div>' +
          (s.audio && s.audio.type === 'file'
            ? '<div class="nps-bar"><button type="button" class="nps-play" data-nps="play" aria-label="играть: ' + esc(s.title) + '">' +
                '<svg class="nps-i-play" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.8v8.4L10 6z" fill="currentColor"/></svg>' +
                '<svg class="nps-i-pause" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 2h2.2v8H3zM6.8 2H9v8H6.8z" fill="currentColor"/></svg></button>' +
                '<span class="nps-track" data-nps="seek" role="slider" tabindex="0" aria-label="перемотка" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></span>' +
                '<span class="nps-time">0:00 / ' + fmt(s.dur) + '</span></div>'
            : s.audio && s.audio.type === 'link' ? '<div class="nps-m"><a href="' + esc(s.audio.url) + '" target="_blank" rel="noopener noreferrer">Слушать ↗</a></div>'
            : '<div class="nps-m">Звука пока нет.</div>') +
        '</div>' +
        '<div class="nps-side">' + (has ? '<button type="button" class="nps-lyt" data-nps="ly" aria-expanded="false">текст</button>' : '') + tools() + '</div>' +
      '</div>' +
      (has ? '<div class="nps-ly" aria-hidden="true"><div class="nps-ly-in"><div class="nps-ly-sc">' + lines.map((l, i) => l.trim() ? '<p class="nps-line" data-i="' + i + '"' + (s.sync && s.sync[i] != null ? ' data-at="' + s.sync[i] + '"' : '') + '>' + esc(l) + '</p>' : '<p class="nps-gap" aria-hidden="true"></p>').join('') + '</div></div></div>' : '');
    paint();
  }
  function cardOf(el) { return el && el.closest && el.closest('.np-song'); }
  async function playCard(el) {
    const s = el.__song;
    if (!s || !s.audio || s.audio.type !== 'file') return;
    const a = audioEl();
    if (cur === el) { if (a.paused) a.play().catch(() => {}); else a.pause(); return; }
    cur = el;
    el.classList.add('is-loading'); paint();
    try { a.src = await driveAudioUrl(s.audio.id); await a.play(); } catch (e) { if (typeof toast === 'function') toast('Песня не загрузилась — попробуйте ещё раз'); }
    el.classList.remove('is-loading'); paint();
  }
  function paint() {
    document.querySelectorAll('.np-song').forEach(el => {
      const on = el === cur && player && !player.paused;
      el.classList.toggle('is-playing', on);
      const b = el.querySelector('.nps-play'); if (b) b.setAttribute('aria-label', (on ? 'пауза: ' : 'играть: ') + (el.__song ? el.__song.title : ''));
    });
    tick();
  }
  function tick() {
    if (!cur || !player || !cur.isConnected) return;
    const d = player.duration || (cur.__song && cur.__song.dur) || 0, t = player.currentTime || 0;
    const tr = cur.querySelector('.nps-track'); if (tr) { tr.style.setProperty('--p', d ? (t / d * 100).toFixed(2) + '%' : '0%'); tr.setAttribute('aria-valuenow', d ? Math.round(t / d * 100) : 0); }
    const tm = cur.querySelector('.nps-time'); if (tm) tm.textContent = fmt(t) + ' / ' + fmt(d);
    // текст: загорается строка, которую поют; прокручивается только окошко текста, не страница
    const ly = cur.querySelector('.nps-ly');
    if (!ly) return;
    let lit = null;
    ly.querySelectorAll('.nps-line[data-at]').forEach(p => { if (+p.dataset.at <= t + 0.05) lit = p; });
    ly.querySelectorAll('.nps-line').forEach(p => { p.classList.toggle('is-lit', p === lit); p.classList.toggle('is-past', !!lit && p !== lit && p.dataset.at != null && +p.dataset.at < +lit.dataset.at); });
    const sc = ly.querySelector('.nps-ly-sc');
    if (lit && cur.classList.contains('is-open') && lit !== ly.__lit) {
      ly.__lit = lit;
      const top = lit.offsetTop - sc.clientHeight / 2 + lit.offsetHeight / 2;
      sc.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  }
  function seek(el, x) {
    if (el !== cur || !player || !player.duration) return;
    const r = el.querySelector('.nps-track').getBoundingClientRect();
    player.currentTime = Math.max(0, Math.min(1, (x - r.left) / r.width)) * player.duration;
  }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-nps]');
    const el = cardOf(b);
    if (!b || !el) return;
    e.preventDefault();
    const d = b.dataset.nps;
    if (d === 'play') playCard(el);
    if (d === 'seek') { if (el !== cur) playCard(el); else seek(el, e.clientX); }
    if (d === 'ly') { const on = !el.classList.contains('is-open'); el.classList.toggle('is-open', on); b.setAttribute('aria-expanded', String(on)); const ly = el.querySelector('.nps-ly'); ly.setAttribute('aria-hidden', String(!on)); ly.__lit = null; tick(); }
    if (d === 'del' && ed()) { if (el === cur && player) player.pause(); const p = el.parentNode; el.remove(); changedText(p); }
    if (d === 'swap' && ed()) pick({ mode: 'song', title: 'Заменить песню' }).then(v => { if (!v) return; share(v.w, v.t); el.dataset.w = v.w; el.dataset.t = v.t; delete el.dataset.ready; hydrate(el.parentNode); changedText(el); });
  });
  document.addEventListener('keydown', e => {
    const t = e.target.closest && e.target.closest('.nps-track');
    if (!t || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    const el = cardOf(t); if (el !== cur || !player) return;
    e.preventDefault(); player.currentTime = Math.max(0, player.currentTime + (e.key === 'ArrowRight' ? 5 : -5));
  });
  // правка текста сценария: сохранить, как после ввода
  function changedText(node) {
    const host = node && node.closest ? node.closest('[contenteditable="true"]') : null;
    if (host) host.dispatchEvent(new Event('input', { bubbles: true }));
  }

  // вставка карточки в текст: на место курсора, отдельным абзацем
  function node(w, t) {
    const el = document.createElement('div');
    el.className = 'np-song';
    el.contentEditable = 'false';
    el.dataset.w = w; el.dataset.t = t;
    return el;
  }

  window.NPSong = { pick, catalog, song, share, hydrate, node, forget: () => { cat = null; songs.clear(); } };
  hydrate(document);
})();
