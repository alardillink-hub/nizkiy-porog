// Обсуждения читателей: комментарий к месту в тексте и ответы на него.
//
// Хранятся на сервере (Code.gs → «Низкий порог — комментарии.json»), видны всем читателям.
// Запись: { id, thread, ep, scene, sceneTitle, quote, line, off, replyTo, name, editor, html, ts }.
//   thread — id первого сообщения ветки (у него thread === id).
// Место в тексте находится по цитате (quote) в сцене; подсветка — служебные <span class="cm-anchor">,
// в текст сценария они не сохраняются (serializeEpisode их снимает).
// Старые комментарии, вшитые в текст (<span class="comment-mark" data-comment …>), — тоже ветки:
// id «legacy:<время>», ответы на них хранятся на сервере.
// Писать может любой вошедший читатель (и автор), удалять — только автор (вход в редактор).

(function () {
  const $ = id => document.getElementById(id);
  const panel = $('comment-panel');
  if (!panel) return;
  const list = $('cm-list'), quoteBox = $('cm-quote'), statusEl = $('cm-status');
  const LINE_SEL = '.scene-title, .action-line, .dialogue-line, .name, .plaque, .mu-ly-line';
  // Где сейчас обсуждают: null — сцены сценария; песня — { ep: 'song:<id>', title, root() → блок текста песни }.
  // Ветка ко всей песне — сообщение без цитаты (quote пустая).
  let song = null;
  const curEp = () => (song ? song.ep : String(currentEpisode));
  const NAME_KEY = 'nizkiy-reader-name';

  let items = [];          // сообщения текущего эпизода с сервера
  let loadedEp = null;
  let serverReady = true;  // false — на сервере старый скрипт без комментариев
  let openThread = null;
  let visible = false;

  // ── Дата по-человечески ──────────────────────────────────
  const DAYS = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'];
  const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  function dateLabel(ts) {
    const d = new Date(ts);
    if (isNaN(d)) return '';
    const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    const day0 = new Date(); day0.setHours(0, 0, 0, 0);
    const diff = Math.floor((day0 - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
    if (diff === 0) return 'Сегодня, ' + hm;
    if (diff === 1) return 'Вчера, ' + hm;
    return DAYS[d.getDay()] + ', ' + d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
  }
  function fullDate(ts) {
    const d = new Date(ts);
    return isNaN(d) ? '' : DAYS[d.getDay()] + ', ' + d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() + ', ' +
      String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  // ── Безопасный HTML ──────────────────────────────────────
  // Комментарии пишут посторонние люди: оставляем только текст, форматирование, эффекты (data-*),
  // картинки, ссылки, аудио и видео с известных сайтов. Скрипты и обработчики — вон.
  const OK_TAGS = new Set(['DIV', 'P', 'BR', 'B', 'STRONG', 'I', 'EM', 'S', 'STRIKE', 'DEL', 'U', 'SPAN', 'A', 'FIGURE', 'IMG', 'IFRAME', 'AUDIO', 'VIDEO', 'SOURCE', 'UL', 'OL', 'LI', 'BLOCKQUOTE']);
  const OK_FRAME = /^https:\/\/(www\.)?(youtube(-nocookie)?\.com|player\.vimeo\.com|drive\.google\.com|docs\.google\.com)\//i;
  function clean(html) {
    const box = document.createElement('div');
    box.innerHTML = String(html || '');
    // плееры пересобираются заново (у сохранённых — встроенные обработчики)
    box.querySelectorAll('.player').forEach(p => {
      const a = p.querySelector('audio');
      if (!a) { p.remove(); return; }
      const bare = document.createElement('audio');
      if (a.dataset.drive) bare.dataset.drive = a.dataset.drive;
      else if (a.getAttribute('src')) bare.setAttribute('src', a.getAttribute('src'));
      if (a.dataset.name) bare.dataset.name = a.dataset.name;
      p.replaceWith(bare);
    });
    const walk = el => {
      [...el.children].forEach(n => {
        if (!OK_TAGS.has(n.tagName)) { n.remove(); return; }
        [...n.attributes].forEach(at => {
          const k = at.name.toLowerCase(), v = at.value;
          if (k.startsWith('on') || k === 'style' || k === 'srcdoc' || k === 'contenteditable') { n.removeAttribute(at.name); return; }
          if (k === 'href' && !/^(https?:|mailto:)/i.test(v)) n.removeAttribute(at.name);
          if (k === 'src') {
            if (n.tagName === 'IFRAME' && !OK_FRAME.test(v)) n.removeAttribute(at.name);
            else if (n.tagName !== 'IFRAME' && !/^(https:|data:image\/|data:audio\/|blob:)/i.test(v)) n.removeAttribute(at.name);
          }
          if (!/^(class|href|src|alt|title|data-[\w-]+|allow|allowfullscreen|controls|target|rel|width|height)$/.test(k)) n.removeAttribute(at.name);
        });
        if (n.tagName === 'IFRAME' && !n.getAttribute('src')) { n.remove(); return; }
        if (n.tagName === 'A') { n.target = '_blank'; n.rel = 'noopener noreferrer'; }
        walk(n);
      });
    };
    walk(box);
    return box.innerHTML;
  }
  const esc = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ── Сервер ───────────────────────────────────────────────
  async function load(ep) {
    try {
      const res = await apiGet('comments&ep=' + encodeURIComponent(ep));
      if (res && res.ok && Array.isArray(res.items)) { serverReady = true; return res.items; }
      if (res && res.error === 'unknown') serverReady = false;
    } catch (e) {}
    return null;
  }
  function errorText(res) {
    if (!res) return 'Нет связи. Текст остался здесь — попробуйте ещё раз.';
    if (res.error === 'unknown') return 'Комментарии заработают, когда автор обновит серверный скрипт сайта.';
    if (res.error === 'key') return 'Сайт вас не узнал: обновите страницу и войдите заново. Текст скопируйте, чтобы не пропал.';
    if (res.error === 'too_big') return 'Слишком большой комментарий: уберите картинку-другую.';
    if (res.error === 'empty') return 'Пустой комментарий не отправить.';
    return 'Не отправилось (' + (res.error || 'ошибка') + '). Текст остался здесь — попробуйте ещё раз.';
  }

  // ── Ветки ────────────────────────────────────────────────
  function pages() {
    if (song) { const r = song.root(); return r ? [r] : []; }
    return [...document.querySelectorAll('#scene-container .scene-page')];
  }
  function legacyThreads() {
    if (song) return [];
    return [...document.querySelectorAll('#scene-container .comment-mark')].map(span => {
      const pg = span.closest('.scene-page');
      const ts = span.dataset.ts || '';
      return {
        id: 'legacy:' + ts, thread: 'legacy:' + ts, legacy: true, span,
        scene: pages().indexOf(pg), quote: span.textContent,
        name: span.dataset.reader || 'аноним', ts: Date.parse(ts) || 0,
        html: span.dataset.commentHtml || ('<div>' + esc(span.dataset.comment || '') + '</div>')
      };
    });
  }
  function threadsMap() {
    const m = new Map();
    legacyThreads().forEach(r => m.set(r.id, [r]));
    items.slice().sort((a, b) => a.ts - b.ts).forEach(it => {
      if (it.thread === it.id) { if (!m.has(it.id)) m.set(it.id, [it]); else m.get(it.id).unshift(it); }
    });
    items.slice().sort((a, b) => a.ts - b.ts).forEach(it => {
      if (it.thread !== it.id && m.has(it.thread)) m.get(it.thread).push(it);
    });
    return m;
  }

  // ── Место в тексте ───────────────────────────────────────
  function textNodes(root) {
    const out = [];
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: n => n.parentElement.closest('.rate-wrap, .bookmark-ribbon, .sd-mark, .bd-sbtn, .bd-gm, .bd-om, .np-song, canvas, script, style') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    });
    for (let n; (n = w.nextNode());) out.push(n);
    return out;
  }
  function findRange(page, quote, lineHint) {
    const nodes = textNodes(page);
    let all = '';
    const starts = nodes.map(n => { const s = all.length; all += n.data; return s; });
    const tryFind = q => {
      if (!q) return null;
      const hits = [];
      for (let i = all.indexOf(q); i >= 0 && hits.length < 50; i = all.indexOf(q, i + 1)) hits.push(i);
      if (!hits.length) return null;
      const lines = [...page.querySelectorAll(LINE_SEL)];
      const at = pos => {
        let k = 0;
        while (k + 1 < starts.length && starts[k + 1] <= pos) k++;
        return [nodes[k], pos - starts[k]];
      };
      let best = hits[0], bestD = Infinity;
      if (hits.length > 1 && lineHint >= 0) {
        hits.forEach(h => {
          const [n] = at(h);
          const li = lines.indexOf(n.parentElement.closest(LINE_SEL));
          const d = Math.abs(li - lineHint);
          if (d < bestD) { bestD = d; best = h; }
        });
      }
      const [sn, so] = at(best), [en, eo] = at(best + q.length);
      const r = document.createRange();
      r.setStart(sn, so);
      if (eo === 0 && en !== sn) { const k = nodes.indexOf(en) - 1; r.setEnd(nodes[k], nodes[k].length); } else r.setEnd(en, eo);
      return r;
    };
    const q = String(quote || '').trim();
    return tryFind(q) || tryFind(q.slice(0, 40)) || tryFind(q.slice(-40));
  }
  function wrap(range, id) {
    const nodes = textNodes(range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentNode)
      .filter(n => range.intersectsNode(n));
    nodes.forEach(n => {
      let s = 0, e = n.length;
      if (n === range.startContainer) s = range.startOffset;
      if (n === range.endContainer) e = range.endOffset;
      if (e <= s || !n.data.slice(s, e).trim()) return;
      const mid = s > 0 ? n.splitText(s) : n;
      if (e - s < mid.length) mid.splitText(e - s);
      const span = document.createElement('span');
      span.className = 'cm-anchor';
      span.dataset.thread = id;
      mid.replaceWith(span);
      span.appendChild(mid);
    });
  }
  function unwrap(id) {
    document.querySelectorAll('.cm-anchor').forEach(a => {
      if (id && a.dataset.thread !== id) return;
      const p = a.parentNode;
      a.replaceWith(...a.childNodes);
      p && p.normalize();
    });
  }
  function pageFor(root) {
    const ps = pages();
    const p = ps[root.scene];
    const title = el => (el?.querySelector('.scene-title')?.textContent || '').trim();
    if (p && (!root.sceneTitle || title(p) === root.sceneTitle)) return p;
    return ps.find(x => root.sceneTitle && title(x) === root.sceneTitle) || p || null;
  }
  function anchorAll() {
    unwrap();
    threadsMap().forEach((msgs, id) => {
      const root = msgs[0];
      if (root.legacy || !root.quote) return; // старые ветки уже размечены в тексте; у ветки ко всей песне места нет
      const page = pageFor(root);
      if (!page) return;
      const r = findRange(page, root.quote, root.line);
      if (r) wrap(r, id);
    });
    syncBadge();
  }
  function syncBadge() {
    const btn = $('comments-toggle');
    if (!btn) return;
    const n = threadsMap().size;
    if (n) btn.dataset.count = n; else btn.removeAttribute('data-count');
    if (song && song.onCount) song.onCount(songThread() ? threadsMap().get(songThread()).length : 0);
  }

  // ── Панель ───────────────────────────────────────────────
  function canDelete() { return typeof hasToken === 'function' && hasToken(); }
  function render(id, highlightId) {
    const msgs = threadsMap().get(id);
    if (!msgs) { close(); return; }
    openThread = id;
    const root = msgs[0];
    quoteBox.textContent = root.quote ? '«' + root.quote.trim().replace(/\s+/g, ' ') + '»' : song ? 'Песня «' + song.title + '» целиком' : '';
    list.querySelectorAll('img').forEach(img => window.ImageFx && ImageFx.unmount(img));
    list.innerHTML = '';
    const byId = new Map(msgs.map(m => [m.id, m]));
    msgs.forEach(m => {
      const li = document.createElement('li');
      li.className = 'cm-item';
      li.dataset.id = m.id;
      const to = m.replyTo && byId.get(m.replyTo);
      li.innerHTML =
        '<p class="cm-name">' + esc(m.name || 'аноним') + (m.editor ? ' <span class="cm-badge">автор</span>' : '') + '</p>' +
        '<time class="cm-date" datetime="' + new Date(m.ts || 0).toISOString() + '" title="' + esc(fullDate(m.ts)) + '">' + esc(dateLabel(m.ts)) + '</time>' +
        (to ? '<span class="cm-reply-to">в ответ: ' + esc(to.name || 'аноним') + '</span>' : '') +
        '<div class="cm-body note-body"></div>' +
        '<div class="cm-acts">' +
          '<button type="button" class="cm-act" data-cm="reply-to">ответить</button>' +
          (canDelete() ? '<button type="button" class="cm-act cm-del" data-cm="delete">удалить</button>' : '') +
        '</div>';
      list.appendChild(li);
      Notes.render(li.querySelector('.cm-body'), clean(m.html));
      if (m.id === highlightId) { li.classList.add('is-new'); setTimeout(() => li.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60); }
    });
    document.querySelectorAll('.cm-anchor.is-active, .comment-mark.is-active').forEach(a => a.classList.remove('is-active'));
    if (root.legacy) root.span.classList.add('is-active');
    else document.querySelectorAll('.cm-anchor[data-thread="' + CSS.escape(id) + '"]').forEach(a => a.classList.add('is-active'));
    statusEl.textContent = serverReady ? '' : 'Ответы появятся, когда автор обновит серверный скрипт сайта.';
  }
  function show(id, highlightId) {
    if (window.Notes && Notes.isEditing() && !Notes.closeEditor()) return;
    Notes.closeReader && Notes.closeReader();
    render(id, highlightId);
    panel.hidden = false;
    void panel.offsetWidth;
    panel.classList.add('open');
    document.getElementById('main')?.classList.add('note-open');
  }
  function close() {
    if (panel.hidden) return;
    panel.classList.remove('open');
    openThread = null;
    document.querySelectorAll('.cm-anchor.is-active, .comment-mark.is-active').forEach(a => a.classList.remove('is-active'));
    setTimeout(() => { if (!panel.classList.contains('open')) { panel.hidden = true; list.querySelectorAll('img').forEach(img => window.ImageFx && ImageFx.unmount(img)); list.innerHTML = ''; } }, 320);
    if (!document.getElementById('note-panel')?.classList.contains('open') && !(window.Notes && Notes.isEditing())) document.getElementById('main')?.classList.remove('note-open');
  }

  // ── Письмо ───────────────────────────────────────────────
  function savedName() {
    try { return (document.getElementById('reader-name')?.value || '').trim() || localStorage.getItem(NAME_KEY) || ''; } catch (e) { return ''; }
  }
  function rememberName(n) {
    if (!n) return;
    try { localStorage.setItem(NAME_KEY, n); } catch (e) {}
    const inp = document.getElementById('reader-name');
    if (inp && !inp.value) inp.value = n;
  }
  async function post(item, nameTyped) {
    const name = nameTyped || savedName() || (canDelete() ? 'автор' : guestName(getReaderId()));
    if (nameTyped) rememberName(nameTyped);
    const body = { action: 'comment', key: accessKey(), item: Object.assign({ name }, item) };
    if (canDelete()) body.token = getToken();
    let res;
    try { res = await apiPost(body); } catch (e) { res = null; }
    if (res && res.ok && res.item) {
      items.push(res.item);
      return { ok: true, item: res.item };
    }
    if (res && res.error === 'unknown') serverReady = false;
    return { ok: false, message: errorText(res) };
  }
  function compose(opts, makeItem, after) {
    if (!window.Notes) return;
    const ok = Notes.openCompose({
      heading: opts.heading, placeholder: opts.placeholder, sendLabel: 'отправить',
      askName: !savedName() && !canDelete(), range: opts.range,
      onSend: async (html, name) => {
        const r = await post(makeItem(html), name);
        if (r.ok) setTimeout(() => after(r.item), 0);
        return r;
      },
      onClose: () => { if (opts.reopen && !panel.classList.contains('open') && openThread === null) show(opts.reopen); }
    });
    if (ok) { panel.classList.remove('open'); openThread = null; }
  }
  function replyTo(threadId, msgId) {
    const msgs = threadsMap().get(threadId);
    if (!msgs) return;
    const root = msgs[0], to = msgs.find(m => m.id === msgId);
    compose(
      { heading: to && to !== root ? 'Ответ: ' + (to.name || 'аноним') : 'Ответ в обсуждении', placeholder: 'Ваш ответ', reopen: threadId },
      html => root.legacy
        ? { thread: threadId, ep: String(currentEpisode), scene: root.scene, sceneTitle: (pageFor(root)?.querySelector('.scene-title')?.textContent || '').trim(), quote: root.quote, line: -1, off: 0, replyTo: msgId && msgId !== root.id ? msgId : '', html }
        : { thread: threadId, replyTo: msgId && msgId !== root.id ? msgId : '', html },
      item => { setVisible(true); show(threadId, item.id); }
    );
  }
  function startThread(range) {
    if (!range || range.collapsed) return;
    const node = range.commonAncestorContainer;
    const page = (node.nodeType === 3 ? node.parentElement : node).closest(song ? '.mu-lyrics' : '.scene-page');
    if (!page) return;
    const scene = Math.max(0, pages().indexOf(page));
    const quote = range.toString().trim().slice(0, 600);
    if (!quote) return;
    const lines = [...page.querySelectorAll(LINE_SEL)];
    const sNode = range.startContainer;
    const line = lines.indexOf((sNode.nodeType === 3 ? sNode.parentElement : sNode).closest(LINE_SEL));
    const sceneTitle = song ? song.title : (page.querySelector('.scene-title')?.textContent || '').trim();
    window.getSelection().removeAllRanges();
    compose(
      { heading: 'Новое обсуждение', placeholder: song ? 'Что вы думаете об этих строках?' : 'Что вы думаете об этом месте?', range },
      html => ({ ep: curEp(), scene, sceneTitle, quote, line, off: range.startOffset, html }),
      item => {
        const r = findRange(page, quote, line);
        if (r) wrap(r, item.id);
        syncBadge();
        setVisible(true);
        show(item.id, item.id);
      }
    );
  }
  async function remove(threadId, msgId) {
    const msgs = threadsMap().get(threadId);
    if (!msgs) return;
    const root = msgs[0];
    const isRoot = msgId === root.id;
    if (!confirm(isRoot ? 'Удалить всё обсуждение вместе с ответами?' : 'Удалить этот ответ?')) return;
    statusEl.textContent = 'Удаляю…';
    let res = null;
    if (!root.legacy || !isRoot || msgs.length > 1) {
      try { res = await apiPost({ action: 'comment_delete', token: getToken(), id: msgId }); } catch (e) {}
      if (!res || !res.ok) { statusEl.textContent = errorText(res).replace('Текст остался здесь — попробуйте ещё раз.', 'Попробуйте ещё раз.'); return; }
    }
    items = items.filter(x => x.id !== msgId && (!isRoot || x.thread !== threadId));
    if (isRoot) {
      if (root.legacy) {
        // старый комментарий вшит в текст — снимаем разметку и сохраняем сцену
        const sp = root.span;
        sp.replaceWith(...sp.childNodes);
        if (typeof saveState === 'function') saveState();
      } else unwrap(threadId);
      syncBadge();
      close();
      return;
    }
    statusEl.textContent = '';
    render(threadId);
  }

  // ── Видимость и события ──────────────────────────────────
  function setVisible(on) {
    visible = !!on;
    document.body.classList.toggle('comments-on', visible);
    if (typeof commentsEnabled !== 'undefined' && commentsEnabled !== visible) {
      commentsEnabled = visible;
      if (typeof syncCommentsBtn === 'function') syncCommentsBtn();
    }
    if (!visible) close();
  }

  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('.cm-anchor, .comment-mark');
    if (a && visible && a.closest('#scene-container, #music')) {
      if (window.getSelection().toString()) return; // выделяют текст, а не открывают обсуждение
      e.stopPropagation();
      const id = a.classList.contains('cm-anchor') ? a.dataset.thread : 'legacy:' + (a.dataset.ts || '');
      if (openThread === id && panel.classList.contains('open')) return;
      show(id);
      return;
    }
    if (panel.classList.contains('open') && !e.target.closest('#comment-panel, #footnote-editor, #url-plaque, #fx-panel, #toolbar')) close();
  }, true);
  panel.addEventListener('click', e => {
    const b = e.target.closest('[data-cm]');
    if (!b) return;
    const li = b.closest('.cm-item');
    switch (b.dataset.cm) {
      case 'close': close(); break;
      case 'reply': replyTo(openThread, null); break;
      case 'reply-to': replyTo(openThread, li.dataset.id); break;
      case 'delete': remove(openThread, li.dataset.id); break;
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && panel.classList.contains('open') && !(window.Notes && Notes.isEditing())) close();
  });

  // ── Связь с остальным сайтом ─────────────────────────────
  async function onEpisode(ep) {
    if (loadedEp !== ep) items = [];
    loadedEp = ep;
    anchorAll();
    const got = await load(ep);
    if (ep !== currentEpisode) return;
    if (got) { items = got; anchorAll(); if (openThread) render(openThread); }
  }
  // сцены перерисованы (редактор) — подсветку вернуть
  function reanchor() { if (loadedEp === currentEpisode) anchorAll(); }
  async function refresh() { if (loadedEp != null) { const got = await load(loadedEp); if (got) { items = got; anchorAll(); if (openThread) render(openThread); } } }

  // ── Песни ────────────────────────────────────────────────
  // Ветка ко всей песне — одна на песню: первое сообщение её начинает, следующие — ответы в ней.
  function songThread() {
    for (const [id, msgs] of threadsMap()) if (!msgs[0].quote) return id;
    return null;
  }
  async function onSong(o) {
    const same = song && o && song.ep === o.ep;
    song = o || null;
    if (!song) { items = []; loadedEp = null; close(); return; }
    // та же песня перерисовалась (заиграла, сменилась строка) — только вернуть подсветку
    if (same) { anchorAll(); return; }
    items = []; loadedEp = song.ep; close();
    anchorAll();
    const ep = song.ep, got = await load(ep);
    if (!song || song.ep !== ep) return;
    if (got) { items = got; anchorAll(); if (openThread) render(openThread); }
  }
  // кнопка «обсудить песню»: есть ветка — открыть её, нет — написать первое сообщение
  function discussSong() {
    if (!song) return;
    const id = songThread();
    if (id) { setVisible(true); show(id); return; }
    compose(
      { heading: 'Обсуждение песни', placeholder: 'Что вы думаете о песне?' },
      html => ({ ep: song.ep, scene: 0, sceneTitle: song.title, quote: '', line: -1, off: 0, html }),
      item => { syncBadge(); setVisible(true); show(item.id, item.id); }
    );
  }

  window.Comments = { onSong, discussSong, onEpisode, reanchor, refresh, startThread, setVisible, open: show, close, dateLabel, _items: () => items, _clean: clean };
})();
