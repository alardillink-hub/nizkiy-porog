// Сноски и приёмы: чтение, создание, правка, медиа внутри, эффекты картинок.
//
// Сноска в тексте сцены: <span class="footnote|technique" data-type data-note="HTML">слово</span>.
// Медиа внутри HTML сноски:
//   <figure class="note-media" data-kind="img|audio|video"> <img|audio|video|iframe> </figure>
//   ссылки — обычные <a> в тексте.
// Служебные элементы редактора (кнопки на картинке, холсты эффектов) в HTML не сохраняются.

(function () {
  const $ = (id) => document.getElementById(id);
  const reader = $('note-panel');
  const readerBody = $('note-content');
  const readerTitle = $('note-title');
  const panel = $('footnote-editor');
  const body = $('fn-editor');
  const fxBox = $('fn-fx');
  const urlRow = $('fn-url');
  const urlInput = $('fn-url-input');
  const urlText = $('fn-url-text');
  const urlHint = $('fn-url-hint');
  const fileInput = $('fn-file');
  const saveBtn = panel.querySelector('[data-fn="save"]');
  const deleteBtn = panel.querySelector('[data-fn="delete"]');
  const heading = $('fn-heading');

  const st = {
    mode: null,          // 'create' | 'edit'
    range: null,         // выделение в сцене для новой сноски
    span: null,          // редактируемая сноска
    type: 'footnote',
    initial: '',
    caret: null,         // последнее положение курсора в тексте сноски
    urlKind: null,
    selected: null       // выбранная картинка
  };

  const TITLES = { footnote: 'Сноска', technique: 'Приём' };

  // ── HTML сноски ──────────────────────────────────────────

  function mediaKind(el) {
    if (el.tagName === 'IMG') return 'img';
    if (el.tagName === 'AUDIO' || el.classList.contains('player')) return 'audio';
    return 'video';
  }

  // Приводит HTML сноски (в том числе сохранённый старой версией сайта) к единому виду.
  function normalize(html) {
    const box = document.createElement('div');
    box.innerHTML = html || '';
    ImageFx.cleanHtml(box);
    box.querySelectorAll('.media-tools, .fn-runtime').forEach(n => n.remove());
    // старые сноски: голый <audio controls> → жёлтый плеер
    box.querySelectorAll('audio').forEach(a => {
      if (a.closest('.player')) return;
      const src = a.dataset.drive ? '' : (a.getAttribute('src') || '');
      a.replaceWith(buildPlayer(src, a.dataset.drive));
    });
    box.querySelectorAll('.player, img, video, iframe').forEach(m => {
      if (m.closest('figure.note-media') || (m.tagName !== 'DIV' && m.closest('.player'))) return;
      const fig = document.createElement('figure');
      fig.className = 'note-media';
      fig.dataset.kind = mediaKind(m);
      m.replaceWith(fig);
      fig.appendChild(m);
    });
    box.querySelectorAll('figure.note-media').forEach(fig => {
      fig.removeAttribute('contenteditable');
      fig.querySelectorAll('img, audio, video, iframe').forEach(m => {
        m.removeAttribute('contenteditable');
        m.removeAttribute('style');
        m.removeAttribute('draggable');
      });
    });
    box.querySelectorAll('[contenteditable]').forEach(n => n.removeAttribute('contenteditable'));
    stripStyles(box);
    box.querySelectorAll('a').forEach(a => { a.target = '_blank'; a.rel = 'noopener'; a.removeAttribute('style'); });
    return box;
  }

  // Браузер, склеивая абзацы (Backspace после картинки или пустой строки), заворачивает текст
  // в <span style="font-size…; line-height…"> — и у абзаца сбивается кегль и интервал.
  // Такие обёртки снимаем, а инлайн-стили у текстовых тегов стираем: оформление сноски — только из CSS.
  function stripStyles(root) {
    const bad = [...root.querySelectorAll('[style], font')].filter(n => !n.closest('figure.note-media, .player'));
    if (!bad.length) return; // ничего не трогаем — выделение остаётся как было
    const sel = getSelection();
    const r = sel.rangeCount && root.contains(sel.anchorNode) ? sel.getRangeAt(0) : null;
    const keep = r && [r.startContainer, r.startOffset, r.endContainer, r.endOffset];
    bad.forEach(n => {
      if (n.tagName === 'FONT' || (n.tagName === 'SPAN' && !n.className)) n.replaceWith(...n.childNodes);
      else n.removeAttribute('style');
    });
    if (keep && keep[0].isConnected && keep[2].isConnected) {
      try { const nr = document.createRange(); nr.setStart(keep[0], keep[1]); nr.setEnd(keep[2], keep[3]); sel.removeAllRanges(); sel.addRange(nr); } catch (e) {}
    }
  }

  function serialize(root) {
    const box = root.cloneNode(true);
    box.querySelectorAll('.media-tools, .fn-runtime').forEach(n => n.remove());
    box.querySelectorAll('.is-selected').forEach(n => n.classList.remove('is-selected'));
    box.querySelectorAll('.glx-live, .fx-editing').forEach(n => n.classList.remove('glx-live', 'fx-editing'));
    box.querySelectorAll('canvas.local-glitch').forEach(n => n.remove());
    ImageFx.cleanHtml(box);
    box.querySelectorAll('[contenteditable]').forEach(n => n.removeAttribute('contenteditable'));
    stripStyles(box);
    box.querySelectorAll('[draggable]').forEach(n => n.removeAttribute('draggable'));
    // дрожание: сдвиг кадра и шлейф — не часть сноски
    box.querySelectorAll('[data-shake], img').forEach(n => {
      n.style.removeProperty('transform');
      if (window.stripTrail) n.style.textShadow = stripTrail(n.style.textShadow);
    });
    box.querySelectorAll('[class=""]').forEach(n => n.removeAttribute('class'));
    box.querySelectorAll('[style=""]').forEach(n => n.removeAttribute('style'));
    box.querySelectorAll('.np-blank').forEach(n => { n.classList.remove('np-blank'); if (!n.className) n.removeAttribute('class'); });
    // пустые строки в конце
    while (box.lastChild && isBlank(box.lastChild)) box.lastChild.remove();
    return box.innerHTML.trim();
  }

  function isBlank(n) {
    if (n.nodeType === 3) return !n.textContent.trim();
    if (n.nodeType !== 1) return true;
    if (n.matches('figure, img, audio, video, iframe') || n.querySelector('figure, img, audio, video, iframe')) return false;
    return !n.textContent.trim();
  }

  function hasContent(root) {
    return !!(root.textContent.trim() || root.querySelector('figure.note-media, a[href]'));
  }

  // ── Чтение ───────────────────────────────────────────────

  function openReader(span) {
    closeEditor(true);
    const type = span.classList.contains('technique') ? 'technique' : 'footnote';
    readerTitle.textContent = TITLES[type];
    reader.dataset.type = type;
    reader._span = span; // кто сейчас на сайте и что читает — presence.js
    readerBody.innerHTML = '';
    const box = normalize(span.dataset.note || '');
    while (box.firstChild) readerBody.appendChild(box.firstChild);
    reader.classList.add('open');
    document.getElementById('main')?.classList.add('note-open');
    if (typeof noteOpen !== 'undefined') noteOpen = true;
    ImageFx.mountAll(readerBody);
    if (typeof driveAudioFallback === 'function') driveAudioFallback(readerBody);
  }

  function closeReader() {
    reader.classList.remove('open');
    if (!panelOpen()) document.getElementById('main')?.classList.remove('note-open');
    if (typeof noteOpen !== 'undefined') noteOpen = false;
    readerBody.querySelectorAll('img').forEach(img => ImageFx.unmount(img));
    readerBody.querySelectorAll('audio, video').forEach(m => { try { m.pause(); } catch (e) {} });
    readerBody.querySelectorAll('iframe').forEach(f => { f.src = f.src; }); // останавливает видео
  }

  // ── Редактор ─────────────────────────────────────────────

  function panelOpen() { return !panel.hidden; }

  // Выделение должно быть внутри одной строки сценария.
  function clampRange(range) {
    const line = (n) => (n.nodeType === 3 ? n.parentElement : n)?.closest('.action-line, .dialogue-line, .name, .scene-title, .plaque, .block, .scene-inner');
    const a = line(range.startContainer), b = line(range.endContainer);
    if (a && b && a !== b) {
      const r = range.cloneRange();
      r.setEnd(a, a.childNodes.length);
      return r;
    }
    return range.cloneRange();
  }

  function footnoteAround(range) {
    const n = range.commonAncestorContainer;
    const el = n.nodeType === 3 ? n.parentElement : n;
    return el?.closest('.footnote, .technique') || null;
  }

  function openCreate(range) {
    const existing = footnoteAround(range);
    if (existing) { openEdit(existing); return; }
    if (!range || range.collapsed) return;
    closeReader();
    st.mode = 'create';
    st.span = null;
    st.range = clampRange(range);
    setType('footnote');
    heading.textContent = 'Новая сноска';
    deleteBtn.hidden = true;
    fill('');
    showPanel();
    highlight(st.range);
  }

  // Режим «письма»: та же панель — текст, картинки, ссылки, видео, форматирование и эффекты —
  // но результат не становится сноской, а уходит в onSend(html, name) (комментарии читателей).
  function openCompose(o) {
    if (panelOpen() && !closeEditor(false)) return false;
    closeReader();
    st.mode = 'compose';
    st.span = null; st.range = null;
    st.compose = o;
    panel.dataset.mode = 'comment';
    heading.textContent = o.heading || 'Комментарий';
    saveBtn.textContent = o.sendLabel || 'отправить';
    body.dataset.placeholder = o.placeholder || 'Текст комментария';
    body.setAttribute('aria-label', 'текст комментария');
    deleteBtn.hidden = true;
    const nameRow = $('fn-name-row'), nameIn = $('fn-name');
    if (nameRow) { nameRow.hidden = !o.askName; if (nameIn) nameIn.value = ''; }
    setHint('');
    fill('');
    showPanel();
    if (o.range) highlight(o.range);
    if (o.askName && nameIn) setTimeout(() => nameIn.focus(), 30);
    return true;
  }
  async function sendCompose() {
    if (!hasContent(body) || st.sending) return;
    const nameIn = $('fn-name');
    const name = nameIn && !$('fn-name-row').hidden ? nameIn.value.trim() : '';
    const html = serialize(body);
    st.sending = true;
    saveBtn.disabled = true;
    const was = saveBtn.textContent;
    saveBtn.textContent = 'отправляю…';
    let res;
    try { res = await st.compose.onSend(html, name); } catch (e) { res = { ok: false, message: 'Нет связи. Текст остался здесь — попробуйте ещё раз.' }; }
    st.sending = false;
    saveBtn.textContent = was;
    updateSave();
    if (res && res.ok) { closeEditor(true); return; }
    $('fn-send-hint').hidden = false;
    $('fn-send-hint').textContent = (res && res.message) || 'Не отправилось. Текст остался здесь — попробуйте ещё раз.';
  }

  function openEdit(span) {
    closeReader();
    st.mode = 'edit';
    st.span = span;
    st.range = null;
    setType(span.classList.contains('technique') ? 'technique' : 'footnote');
    heading.textContent = 'Правка сноски';
    deleteBtn.hidden = false;
    fill(span.dataset.note || '');
    showPanel();
    const r = document.createRange();
    r.selectNodeContents(span);
    highlight(r);
  }

  function fill(html) {
    hideUrl();
    hideFx();
    body.innerHTML = '';
    const box = normalize(html);
    while (box.firstChild) body.appendChild(box.firstChild);
    body.querySelectorAll('figure.note-media').forEach(decorate);
    ImageFx.mountAll(body);
    if (typeof driveAudioFallback === 'function') driveAudioFallback(body);
    st.caret = null;
    st.initial = snapshot();
    updateSave();
  }

  function snapshot() { return st.type + '|' + serialize(body); }
  function dirty() { return panelOpen() && snapshot() !== st.initial; }

  function showPanel() {
    panel.hidden = false;
    requestAnimationFrame(() => panel.classList.add('open'));
    document.getElementById('main')?.classList.add('note-open');
    if (typeof hideToolbar === 'function') hideToolbar();
    placeCaretAtEnd();
  }

  function closeEditor(force) {
    if (!panelOpen()) return true;
    if (!force && dirty() && !confirm(st.mode === 'compose' ? 'Закрыть? Написанный текст пропадёт.' : 'Закрыть без сохранения? Изменения в сноске пропадут.')) return false;
    panel.classList.remove('open');
    panel.hidden = true;
    body.querySelectorAll('img').forEach(img => ImageFx.unmount(img));
    body.innerHTML = '';
    hideFx();
    hideUrl();
    clearHighlight();
    const wasCompose = st.mode === 'compose' && st.compose;
    st.mode = null; st.span = null; st.range = null; st.selected = null;
    if (wasCompose) {
      delete panel.dataset.mode;
      saveBtn.textContent = 'сохранить';
      body.dataset.placeholder = 'Текст сноски';
      body.setAttribute('aria-label', 'текст сноски');
      const sh = $('fn-send-hint'); if (sh) { sh.hidden = true; sh.textContent = ''; }
      const cb = st.compose.onClose; st.compose = null;
      if (cb) setTimeout(cb, 0);
    }
    if (!reader.classList.contains('open')) document.getElementById('main')?.classList.remove('note-open');
    return true;
  }

  function setType(type) {
    st.type = type;
    panel.dataset.type = type;
    panel.querySelectorAll('[data-fn-type]').forEach(b => {
      const on = b.dataset.fnType === type;
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.classList.toggle('is-on', on);
    });
    updateSave();
  }

  function updateSave() { saveBtn.disabled = !hasContent(body); }

  function save() {
    if (st.mode === 'compose') { sendCompose(); return; }
    if (!hasContent(body)) return;
    const html = serialize(body);
    let span = st.span;
    if (st.mode === 'create') {
      span = document.createElement('span');
      try {
        span.appendChild(st.range.extractContents());
        st.range.insertNode(span);
      } catch (e) { console.error(e); return; }
    }
    span.className = st.type === 'technique' ? 'technique' : 'footnote';
    span.dataset.type = st.type;
    span.dataset.note = html;
    closeEditor(true);
    if (typeof saveState === 'function') saveState();
  }

  function removeFootnote() {
    const span = st.span;
    if (!span) return;
    if (!confirm('Удалить сноску? Слово в тексте останется.')) return;
    const parent = span.parentNode;
    while (span.firstChild) parent.insertBefore(span.firstChild, span);
    span.remove();
    parent.normalize();
    closeEditor(true);
    if (typeof saveState === 'function') saveState();
  }

  // Подсветка слова, к которому относится сноска (без правки текста сцены).
  function highlight(range) {
    try {
      if (window.CSS && CSS.highlights && window.Highlight) CSS.highlights.set('fn-target', new Highlight(range));
    } catch (e) {}
  }
  function clearHighlight() {
    try { if (window.CSS && CSS.highlights) CSS.highlights.delete('fn-target'); } catch (e) {}
  }

  // ── Курсор и вставка ─────────────────────────────────────

  document.addEventListener('selectionchange', () => {
    if (!panelOpen()) return;
    const sel = getSelection();
    if (sel.rangeCount && body.contains(sel.anchorNode)) st.caret = sel.getRangeAt(0).cloneRange();
  });

  // Возвращает курсор туда, где он был до кнопок вставки.
  function restoreCaret() {
    body.focus({ preventScroll: true });
    const sel = getSelection();
    if (st.caret && body.contains(st.caret.startContainer)) {
      sel.removeAllRanges();
      sel.addRange(st.caret.cloneRange());
    }
  }

  function placeCaretAtEnd() {
    body.focus({ preventScroll: true });
    const r = document.createRange();
    r.selectNodeContents(body);
    r.collapse(false);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    st.caret = r.cloneRange();
  }

  // Вставляет блок (картинку, плеер) в место курсора, разрывая строку.
  function insertBlock(node) {
    let r = st.caret && body.contains(st.caret.startContainer) ? st.caret.cloneRange() : null;
    if (!r) { r = document.createRange(); r.selectNodeContents(body); r.collapse(false); }
    r.deleteContents();
    // поднимаемся до прямого потомка body, чтобы figure не оказалась внутри строки
    let container = r.startContainer;
    let top = container === body ? null : container;
    while (top && top.parentNode !== body) top = top.parentNode;
    if (top && top.nodeType === 1 && top.matches('figure.note-media')) {
      top.after(node);
    } else if (top) {
      const tail = document.createRange();
      tail.setStart(r.startContainer, r.startOffset);
      tail.setEnd(top, top.nodeType === 3 ? top.length : top.childNodes.length);
      const rest = tail.extractContents();
      top.after(node);
      if (rest.textContent.trim() || (rest.querySelector && rest.querySelector('img, figure'))) {
        const holder = document.createElement('div');
        holder.appendChild(rest);
        node.after(holder);
      }
      if (top.nodeType === 1 ? isBlank(top) : !top.textContent.trim()) top.remove();
    } else {
      r.insertNode(node);
    }
    // после блока нужна строка, чтобы можно было писать дальше
    if (!node.nextSibling) {
      const line = document.createElement('div');
      line.appendChild(document.createElement('br'));
      node.after(line);
    }
    const after = document.createRange();
    after.setStart(node.nextSibling, 0);
    after.collapse(true);
    body.focus({ preventScroll: true });
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(after);
    st.caret = after.cloneRange();
    updateSave();
  }

  function insertLink(url, text) {
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    let r = st.caret && body.contains(st.caret.startContainer) ? st.caret.cloneRange() : null;
    if (r && !r.collapsed && !text) {
      a.appendChild(r.extractContents());
      r.insertNode(a);
    } else {
      a.textContent = text || url;
      if (!r) { r = document.createRange(); r.selectNodeContents(body); r.collapse(false); }
      r.deleteContents();
      r.insertNode(a);
      a.after(document.createTextNode(' '));
    }
    const after = document.createRange();
    after.setStartAfter(a.nextSibling || a);
    after.collapse(true);
    body.focus({ preventScroll: true });
    getSelection().removeAllRanges();
    getSelection().addRange(after);
    st.caret = after.cloneRange();
    updateSave();
  }

  function makeFigure(kind, media) {
    const fig = document.createElement('figure');
    fig.className = 'note-media';
    fig.dataset.kind = kind;
    fig.appendChild(media);
    decorate(fig);
    return fig;
  }

  // Кнопки поверх медиа в редакторе. В сохранённый HTML не попадают.
  function decorate(fig) {
    fig.setAttribute('contenteditable', 'false');
    fig.querySelector('.media-tools')?.remove();
    const tools = document.createElement('span');
    tools.className = 'media-tools';
    tools.innerHTML = '<button type="button" class="np-chip media-move" data-media="move" aria-label="перенести: тяните в нужное место">перенести</button>' +
      (fig.dataset.kind === 'img' ? '<button type="button" class="np-chip" data-media="fx">эффекты</button>' : '') +
      '<button type="button" class="np-chip np-chip--danger" data-media="del" aria-label="удалить">удалить</button>';
    fig.appendChild(tools);
    fig.querySelectorAll('img').forEach(i => { i.draggable = false; });
  }

  // ── Перенос картинки (и любого медиа) внутри сноски ──────
  // Мышью — прямо за картинку; на любом устройстве — за кнопку «перенести».
  // Бросить можно между абзацами или внутрь абзаца — после любой его строки: абзац делится там надвое.
  const dropLine = document.createElement('div');
  dropLine.className = 'fn-drop-line';
  dropLine.hidden = true;
  document.body.appendChild(dropLine);
  let drag = null;

  function topNodes(skip) {
    return [...body.childNodes].filter(n => n !== skip && !(n.nodeType === 3 && !n.textContent.trim()) && n.nodeType !== 8);
  }
  function nodeRects(n) {
    const r = document.createRange();
    r.selectNodeContents(n);
    const rs = [...r.getClientRects()].filter(q => q.width || q.height);
    return rs.length ? rs : (n.nodeType === 1 ? [n.getBoundingClientRect()] : []);
  }
  // строки абзаца: прямоугольники, сгруппированные по вертикали
  function lineBoxes(n) {
    const out = [];
    nodeRects(n).forEach(q => {
      const l = out.find(o => Math.abs(o.top - q.top) < 4 || (q.top < o.bottom - 2 && q.bottom > o.top + 2));
      if (l) { l.top = Math.min(l.top, q.top); l.bottom = Math.max(l.bottom, q.bottom); l.left = Math.min(l.left, q.left); l.right = Math.max(l.right, q.right); }
      else out.push({ top: q.top, bottom: q.bottom, left: q.left, right: q.right });
    });
    return out.sort((a, b) => a.top - b.top);
  }
  // куда упадёт: {before: узел | null (в конец)} или {split: узел, line: номер строки, после которой делим}
  function dropTarget(y) {
    const nodes = topNodes(drag.fig);
    const box = body.getBoundingClientRect();
    if (!nodes.length) return { before: null, y: box.top + 12 };
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const isMedia = n.nodeType === 1 && n.matches('figure');
      const lines = isMedia ? [n.getBoundingClientRect()] : lineBoxes(n);
      if (!lines.length) continue;
      const top = lines[0].top, bottom = lines[lines.length - 1].bottom;
      if (y < (isMedia || lines.length === 1 ? (top + bottom) / 2 : (lines[0].top + lines[0].bottom) / 2)) return { before: n, y: top - 4 };
      if (y > bottom) continue;
      if (isMedia || lines.length === 1 || y > (lines[lines.length - 1].top + bottom) / 2) return { before: nodes[i + 1] || null, y: bottom + 4 };
      // внутри абзаца: делим после той строки, к нижней границе которой ближе
      let k = 0, best = Infinity;
      for (let j = 0; j < lines.length - 1; j++) { const d = Math.abs(y - lines[j].bottom); if (d < best) { best = d; k = j; } }
      return { split: n, line: k, lines, y: (lines[k].bottom + lines[k + 1].top) / 2 };
    }
    const last = nodes[nodes.length - 1], lr = nodeRects(last);
    return { before: null, y: (lr.length ? lr[lr.length - 1].bottom : box.bottom - 12) + 4 };
  }
  // точка в тексте — начало строки line+1 абзаца n
  function splitPoint(n, t) {
    const next = t.lines[t.line + 1];
    const yy = (next.top + next.bottom) / 2;
    let r = null;
    if (document.caretRangeFromPoint) r = document.caretRangeFromPoint(next.left + 1, yy);
    else if (document.caretPositionFromPoint) { const c = document.caretPositionFromPoint(next.left + 1, yy); if (c) { r = document.createRange(); r.setStart(c.offsetNode, c.offset); } }
    return r && n.contains(r.startContainer) || (r && r.startContainer === n) ? r : null;
  }
  function placeFigure(t) {
    const fig = drag.fig;
    if (t.split) {
      const n = t.split, at = splitPoint(n, t);
      if (!at) return false;
      // строка оборвалась на дефисе — не режем слово, переносим его целиком вниз
      const tc = at.startContainer;
      if (tc.nodeType === 3 && at.startOffset > 0 && !/\s/.test(tc.data[at.startOffset - 1])) {
        const k = tc.data.slice(0, at.startOffset).search(/\s\S*$/);
        if (k >= 0) at.setStart(tc, k + 1);
      }
      const tail = document.createRange();
      tail.setStart(at.startContainer, at.startOffset);
      tail.setEnd(n, n.nodeType === 3 ? n.length : n.childNodes.length);
      const rest = tail.extractContents();
      const holder = document.createElement('div');
      holder.appendChild(rest);
      // концы разрезанных строк — без висящих пробелов и переносов
      const first = document.createTreeWalker(holder, NodeFilter.SHOW_TEXT).nextNode();
      if (first) first.textContent = first.textContent.replace(/^\s+/, '');
      while (holder.firstChild && holder.firstChild.nodeName === 'BR') holder.firstChild.remove();
      if (n.nodeType === 3) n.textContent = n.textContent.replace(/\s+$/, '');
      else { while (n.lastChild && n.lastChild.nodeName === 'BR') n.lastChild.remove(); const tw = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); let l = null, x; while ((x = tw.nextNode())) l = x; if (l) l.textContent = l.textContent.replace(/\s+$/, ''); }
      n.after(fig);
      if (holder.textContent.trim() || holder.querySelector('img, figure, a')) fig.after(holder);
    } else if (t.before) t.before.before(fig);
    else body.appendChild(fig);
    return true;
  }
  function scrollHost() {
    let el = body.parentElement;
    while (el && el !== document.body) { const o = getComputedStyle(el).overflowY; if ((o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight) return el; el = el.parentElement; }
    return document.scrollingElement;
  }
  function dragMove(e) {
    if (!drag) return;
    if (!drag.on) {
      if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 6) return;
      drag.on = true;
      drag.fig.classList.add('is-dragging');
      document.documentElement.classList.add('fn-dragging');
    }
    e.preventDefault();
    drag.y = e.clientY;
    const host = drag.host, hr = host === document.scrollingElement ? { top: 0, bottom: innerHeight } : host.getBoundingClientRect();
    if (e.clientY < hr.top + 40) host.scrollTop -= 14; else if (e.clientY > hr.bottom - 40) host.scrollTop += 14;
    showDrop();
  }
  function showDrop() {
    const t = drag.target = dropTarget(drag.y);
    const br = body.getBoundingClientRect();
    dropLine.hidden = false;
    dropLine.style.left = (br.left + 8) + 'px';
    dropLine.style.width = (br.width - 16) + 'px';
    dropLine.style.top = (t.y - 1) + 'px';
  }
  function dragEnd(e, cancel) {
    if (!drag) return;
    const d = drag; drag = null;
    window.removeEventListener('pointermove', dragMove);
    window.removeEventListener('pointerup', dragUp);
    window.removeEventListener('pointercancel', dragCancel);
    window.removeEventListener('keydown', dragKey, true);
    dropLine.hidden = true;
    d.fig.classList.remove('is-dragging');
    document.documentElement.classList.remove('fn-dragging');
    if (!d.on) return;
    // клик после переноса не должен открывать эффекты
    const eat = ev => { ev.stopPropagation(); ev.preventDefault(); };
    window.addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', eat, true), 50);
    if (cancel) return;
    drag = d; // placeFigure читает drag.fig
    const okMove = d.target && placeFigure(d.target);
    drag = null;
    if (okMove) {
      // соседние пустые строки, оставшиеся на старом месте, — по одной
      body.querySelectorAll(':scope > .np-blank + .np-blank').forEach(n => n.remove());
      updateSave();
    }
  }
  const dragUp = e => dragEnd(e, false);
  const dragCancel = e => dragEnd(e, true);
  const dragKey = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dragEnd(e, true); } };
  body.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || drag) return;
    const fig = e.target.closest('figure.note-media');
    if (!fig || !body.contains(fig)) return;
    const handle = e.target.closest('[data-media="move"]');
    const onPic = !e.target.closest('.media-tools, audio, video, iframe, .player') && e.pointerType === 'mouse';
    if (!handle && !onPic) return;
    if (handle) e.preventDefault();
    drag = { fig, x0: e.clientX, y0: e.clientY, y: e.clientY, on: false, target: null, host: scrollHost() };
    if (handle) { drag.on = true; fig.classList.add('is-dragging'); document.documentElement.classList.add('fn-dragging'); showDrop(); }
    window.addEventListener('pointermove', dragMove, { passive: false });
    window.addEventListener('pointerup', dragUp);
    window.addEventListener('pointercancel', dragCancel);
    window.addEventListener('keydown', dragKey, true);
  });
  body.addEventListener('dragstart', e => { if (e.target.closest && e.target.closest('figure.note-media')) e.preventDefault(); });

  function videoEmbed(url) {
    const yt = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/);
    if (yt) return 'https://www.youtube.com/embed/' + yt[1];
    const vm = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
    if (vm) return 'https://player.vimeo.com/video/' + vm[1];
    const rt = url.match(/rutube\.ru\/video\/([\w]+)/);
    if (rt) return 'https://rutube.ru/play/embed/' + rt[1];
    return null;
  }

  const URL_UI = {
    img:   { ph: 'ссылка на картинку', hint: 'Можно и файлом, и вставкой из буфера прямо в текст.', file: 'image/*' },
    audio: { ph: 'ссылка на аудиофайл (.mp3, .ogg, .wav)', hint: 'Файл с компьютера ляжет на твой Google Диск, до 20 МБ.', file: 'audio/*,.mp3,.ogg,.wav,.m4a,.flac,.opus' },
    video: { ph: 'ссылка на YouTube, Vimeo, Rutube или файл .mp4', hint: 'Файл с компьютера ляжет на твой Google Диск, до 30 МБ.', file: 'video/*,.mp4,.webm,.mov,.m4v' },
    link:  { ph: 'адрес ссылки', hint: 'Если в тексте выделены слова, ссылкой станут они.', text: true }
  };

  function showUrl(kind) {
    st.urlKind = kind;
    const ui = URL_UI[kind];
    urlRow.hidden = false;
    urlRow.dataset.kind = kind;
    urlInput.value = '';
    urlInput.placeholder = ui.ph;
    setHint(ui.hint);
    panel.querySelector('[data-fn="url-file"]').hidden = !ui.file;
    if (ui.file) fileInput.accept = ui.file;
    urlText.hidden = !ui.text;
    urlText.value = '';
    if (ui.text && st.caret && !st.caret.collapsed) urlText.placeholder = 'текст: «' + st.caret.toString().slice(0, 40) + '»';
    else urlText.placeholder = 'текст ссылки (необязательно)';
    panel.querySelectorAll('[data-fn-insert]').forEach(b => b.classList.toggle('is-on', b.dataset.fnInsert === kind));
    urlInput.focus();
  }
  function hideUrl() {
    urlRow.hidden = true;
    st.urlKind = null;
    panel.querySelectorAll('[data-fn-insert]').forEach(b => b.classList.remove('is-on'));
  }
  function setHint(text, bad) {
    urlHint.textContent = text || '';
    urlHint.hidden = !text;
    urlHint.classList.toggle('is-bad', !!bad);
  }

  function submitUrl() {
    const kind = st.urlKind;
    let url = urlInput.value.trim();
    if (!url) { urlInput.focus(); return; }
    if (!/^(https?:|data:|blob:)/i.test(url)) url = 'https://' + url.replace(/^\/+/, '');
    if (kind === 'img') {
      const img = new Image();
      setHint('загружаю…');
      img.onload = () => {
        const el = document.createElement('img');
        el.src = url;
        el.alt = '';
        insertBlock(makeFigure('img', el));
        hideUrl();
        driveSwap(el);
      };
      img.onerror = () => setHint('Картинка не загрузилась. Проверь, что ссылка ведёт прямо на файл картинки.', true);
      img.src = url;
      return;
    }
    if (kind === 'audio') {
      insertBlock(makeFigure('audio', buildPlayer(url)));
    } else if (kind === 'video') {
      const embed = videoEmbed(url);
      let el;
      if (embed) {
        el = document.createElement('iframe');
        el.src = embed;
        el.loading = 'lazy';
        el.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
        el.setAttribute('allowfullscreen', '');
      } else if (/\.(mp4|webm|ogv|mov)(\?|#|$)/i.test(url)) {
        el = document.createElement('video');
        el.controls = true;
        el.preload = 'metadata';
        el.src = url;
      } else {
        setHint('Не похоже на видео. Подойдёт ссылка на YouTube, Vimeo, Rutube или на файл .mp4/.webm.', true);
        return;
      }
      insertBlock(makeFigure('video', el));
    } else if (kind === 'link') {
      insertLink(url, urlText.value.trim());
    }
    hideUrl();
  }

  function resizeToDataUrl(file, maxW = 960, maxH = 960) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const src = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(src);
        const k = Math.min(maxW / img.width, maxH / img.height, 1);
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k);
        c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        const png = /png|gif|webp/.test(file.type);
        resolve(c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.85));
      };
      img.onerror = reject;
      img.src = src;
    });
  }

  async function insertImageFile(file) {
    try {
      const url = await resizeToDataUrl(file, 1600, 1600);
      const el = document.createElement('img');
      el.src = url;
      el.alt = '';
      insertBlock(makeFigure('img', el));
      hideUrl();
      driveSwap(el);
    } catch (e) {
      setHint('Не получилось прочитать файл картинки.', true);
    }
  }
  // картинка уже в тексте — кладём на Google Диск и подменяем адрес
  function driveSwap(el) {
    if (typeof adoptImageEl !== 'function') return;
    adoptImageEl(el, () => { if (typeof updateSave === 'function') updateSave(); body.dispatchEvent(new Event('input', { bubbles: true })); });
  }

  // Любой файл: картинка встраивается в текст, аудио и видео уходят на Диск.
  let uploading = false;
  async function insertFile(file) {
    if (/^image\//.test(file.type)) { insertImageFile(file); return; }
    if (typeof uploadMedia !== 'function') {
      if (urlRow.hidden) showUrl('video');
      setHint('Аудио и видео с компьютера заработают после переезда на новый скрипт. Пока — ссылкой.', true);
      return;
    }
    if (uploading) return;
    if (urlRow.hidden) showUrl(/^audio\//.test(file.type) || /\.(mp3|ogg|wav|m4a|flac|opus)$/i.test(file.name) ? 'audio' : 'video');
    uploading = true;
    urlRow.classList.add('is-busy');
    urlRow.querySelectorAll('button, input').forEach(n => n.disabled = true);
    saveBtn.disabled = true;
    setHint('Загружаю «' + file.name + '» на Google Диск… Большой файл может грузиться минуту.');
    const res = await uploadMedia(file);
    uploading = false;
    urlRow.classList.remove('is-busy');
    urlRow.querySelectorAll('button, input').forEach(n => n.disabled = false);
    updateSave();
    if (!res.ok) { setHint(res.message, true); return; }
    let el;
    if (res.kind === 'audio') {
      el = buildPlayer('', res.id, file.name);
    } else {
      el = document.createElement('iframe');
      el.src = res.preview;
      el.allow = 'autoplay; fullscreen';
      el.setAttribute('allowfullscreen', '');
      el.dataset.drive = res.id;
    }
    insertBlock(makeFigure(res.kind, el));
    if (typeof driveAudioFallback === 'function') driveAudioFallback(body);
    hideUrl();
  }

  // ── Эффекты картинки ─────────────────────────────────────

  const FX = [
    { id: 'glitch', name: 'Глитч', flag: 'glitch', fields: [
      ['gAmt', 'сила', 0, 100], ['gShift', 'сдвиг каналов', 0, 100], ['gWave', 'волна', 0, 100],
      ['gSlice', 'срезы', 0, 100], ['gSort', 'сортировка', 0, 100], ['gRot', 'порча', 0, 100]] },
    { id: 'censor', name: 'Цензура', flag: 'censor', fields: [['censor', 'размер пикселя', 2, 32]] },
    { id: 'bloom', name: 'Бирюза', flag: 'bloom', fields: [
      ['bloomRadius', 'радиус', 1, 30], ['bloomInt', 'свечение', 0, 100], ['bloomBright', 'яркость', 0, 100]] },
    { id: 'shake', name: 'Дрожание', flag: 'shake', fields: [['shakeAmp', 'амплитуда', 1, 20], ['shakeSpeed', 'скорость', 1, 30]] }
  ];

  function fxOn(img, fx) { return ImageFx.has(img, fx.id); }

  // Последние настройки каждого эффекта картинки: новый эффект того же типа начинается с них
  const LAST_KEY = 'np-fx-last-img';
  function lastFx() { try { return JSON.parse(localStorage.getItem(LAST_KEY) || '{}'); } catch (e) { return {}; } }
  function rememberFx(id, k, v) {
    const all = lastFx();
    (all[id] = all[id] || {})[k] = v;
    try { localStorage.setItem(LAST_KEY, JSON.stringify(all)); } catch (e) {}
  }
  function enableFx(img, fx) {
    const p = ImageFx.paramsEl(img), last = lastFx()[fx.id] || {};
    const start = (k, min, max) => last[k] !== undefined && !isNaN(+last[k])
      ? String(Math.min(max, Math.max(min, +last[k]))) : String(ImageFx.DEFAULTS[k]);
    if (fx.id !== 'censor') p.dataset[fx.flag] = '1';
    fx.fields.forEach(([k, , min, max]) => { if (p.dataset[k] === undefined || p.dataset[k] === '') p.dataset[k] = start(k, min, max); });
  }
  function disableFx(img, fx) {
    const p = ImageFx.paramsEl(img);
    delete p.dataset[fx.flag];
    fx.fields.forEach(([k]) => delete p.dataset[k]);
  }

  // Карточка эффектов. host — куда рисовать, onChange — что делать после правки.
  function renderFxCard(host, img, onChange, onClose) {
    const p = ImageFx.paramsEl(img);
    const anyOn = FX.some(fx => fxOn(img, fx));
    host.innerHTML =
      '<div class="fx-card-head"><span class="fx-card-title">Эффекты картинки</span>' +
      '<button type="button" class="np-btn np-btn--small" data-fxc="close">готово</button></div>' +
      FX.map(fx => {
        const on = fxOn(img, fx);
        return '<section class="fx-row' + (on ? ' is-on' : '') + '" data-fx-id="' + fx.id + '">' +
          '<label class="fx-switch"><input type="checkbox" data-fxc="toggle"' + (on ? ' checked' : '') + '><span>' + fx.name + '</span></label>' +
          (on ? '<div class="fx-fields">' + fx.fields.map(([k, label, min, max]) => {
            const v = ImageFx.num(p, k);
            return '<label class="fx-field"><span class="fx-field-label">' + label + '</span>' +
              '<output>' + v + '</output>' +
              '<input type="range" min="' + min + '" max="' + max + '" step="1" value="' + v + '" data-k="' + k + '"></label>';
          }).join('') + '</div>' : '') +
        '</section>';
      }).join('') +
      (anyOn ? '<button type="button" class="np-link" data-fxc="clear">снять все эффекты</button>' : '');

    host.querySelectorAll('[data-fxc="toggle"]').forEach(box => box.addEventListener('change', () => {
      const fx = FX.find(f => f.id === box.closest('.fx-row').dataset.fxId);
      if (box.checked) enableFx(img, fx); else disableFx(img, fx);
      ImageFx.sync(img);
      onChange();
      renderFxCard(host, img, onChange, onClose);
      host.querySelector('.fx-row[data-fx-id="' + fx.id + '"] input[type=checkbox]')?.focus();
    }));
    host.querySelectorAll('input[type=range]').forEach(r => r.addEventListener('input', () => {
      ImageFx.paramsEl(img).dataset[r.dataset.k] = r.value;
      rememberFx(r.closest('.fx-row').dataset.fxId, r.dataset.k, r.value);
      r.previousElementSibling.textContent = r.value;
      ImageFx.sync(img);
      onChange();
    }));
    host.querySelector('[data-fxc="clear"]')?.addEventListener('click', () => {
      FX.forEach(fx => disableFx(img, fx));
      ImageFx.sync(img);
      onChange();
      renderFxCard(host, img, onChange, onClose);
    });
    host.querySelector('[data-fxc="close"]').addEventListener('click', onClose);
  }

  function selectImage(img) {
    body.querySelectorAll('figure.is-selected').forEach(f => f.classList.remove('is-selected'));
    st.selected = img;
    const fig = img.closest('figure.note-media');
    fig?.classList.add('is-selected');
    fxBox.hidden = false;
    renderFxCard(fxBox, img, () => {}, hideFx);
    fxBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function hideFx() {
    fxBox.hidden = true;
    fxBox.innerHTML = '';
    body.querySelectorAll('figure.is-selected').forEach(f => f.classList.remove('is-selected'));
    st.selected = null;
  }

  // ── Картинки в самой сцене ───────────────────────────────

  const floatBox = document.createElement('div');
  floatBox.id = 'img-fx-float';
  floatBox.className = 'fx-card fx-float';
  floatBox.hidden = true;
  document.body.appendChild(floatBox);
  let floatImg = null;

  function openSceneImageFx(img) {
    closeSceneImageFx();
    floatImg = img;
    img.classList.add('fx-selected');
    floatBox.hidden = false;
    renderFxCard(floatBox, img, () => { if (typeof saveState === 'function') saveState(); }, closeSceneImageFx);
  }
  function closeSceneImageFx() {
    if (floatImg) floatImg.classList.remove('fx-selected');
    floatImg = null;
    floatBox.hidden = true;
    floatBox.innerHTML = '';
  }

  // ── События ──────────────────────────────────────────────

  panel.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) {
      const img = e.target.closest('#fn-editor figure.note-media img');
      if (img) { e.preventDefault(); selectImage(img); return; }
      if (e.target.closest('#fn-editor') && !e.target.closest('figure')) hideFx();
      return;
    }
    if (t.dataset.fnType) { setType(t.dataset.fnType); return; }
    if (t.dataset.fnInsert) { st.urlKind === t.dataset.fnInsert ? hideUrl() : showUrl(t.dataset.fnInsert); return; }
    if (t.dataset.media) {
      const fig = t.closest('figure.note-media');
      if (t.dataset.media === 'move') return;
      if (t.dataset.media === 'fx') selectImage(fig.querySelector('img'));
      else {
        const img = fig.querySelector('img');
        if (img) { ImageFx.unmount(img); if (st.selected === img) hideFx(); }
        fig.remove();
        updateSave();
      }
      return;
    }
    switch (t.dataset.fn) {
      case 'close': case 'cancel': closeEditor(false); break;
      case 'save': save(); break;
      case 'delete': removeFootnote(); break;
      case 'url-ok': submitUrl(); break;
      case 'url-cancel': hideUrl(); restoreCaret(); break;
      case 'url-file': fileInput.click(); break;
    }
  });
  // кнопки не должны забирать выделение из текста сноски
  panel.addEventListener('mousedown', (e) => {
    if (e.target.closest('button') && !e.target.closest('#fn-url')) e.preventDefault();
  });

  fileInput.addEventListener('change', () => {
    const f = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (f) insertFile(f);
  });

  urlRow.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); submitUrl(); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hideUrl(); restoreCaret(); }
  });

  body.addEventListener('input', () => { if (typeof fixEllipses === 'function') fixEllipses(body); stripStyles(body); updateSave(); });
  // Backspace в начале абзаца / Delete в конце: пустую строку рядом убираем сами,
  // а картинку не трогаем (раньше браузер мог стереть её вместе со строкой).
  body.addEventListener('keydown', (e) => {
    if ((e.key !== 'Backspace' && e.key !== 'Delete') || e.ctrlKey || e.metaKey || e.altKey) return;
    const sel = getSelection();
    if (!sel.rangeCount || !sel.isCollapsed || !body.contains(sel.anchorNode)) return;
    let top = sel.anchorNode === body ? body.childNodes[sel.anchorOffset] || null : sel.anchorNode;
    while (top && top.parentNode !== body) top = top.parentNode;
    if (!top) return;
    const back = e.key === 'Backspace';
    const edge = document.createRange();
    if (back) { edge.setStart(top, 0); edge.setEnd(sel.anchorNode, sel.anchorOffset); }
    else { edge.setStart(sel.anchorNode, sel.anchorOffset); edge.setEnd(top, top.nodeType === 3 ? top.length : top.childNodes.length); }
    if (edge.toString() !== '' && !(top.nodeType === 1 && isBlank(top))) return; // курсор не на краю абзаца
    let nb = back ? top.previousSibling : top.nextSibling;
    while (nb && nb.nodeType === 3 && !nb.textContent.trim()) nb = back ? nb.previousSibling : nb.nextSibling;
    if (!nb) return;
    if (nb.nodeType === 1 && nb.matches('figure.note-media')) {
      e.preventDefault();
      const other = back ? top.nextSibling : top.previousSibling;
      if (top.nodeType === 1 && isBlank(top) && other && !(other.nodeType === 1 && other.matches('figure'))) {
        top.remove();
        const r = document.createRange();
        r.selectNodeContents(other); r.collapse(back);
        sel.removeAllRanges(); sel.addRange(r);
        updateSave();
      }
      return;
    }
    if (isBlank(nb)) { e.preventDefault(); nb.remove(); updateSave(); }
  });
  body.addEventListener('paste', async (e) => {
    const items = [...(e.clipboardData?.items || [])];
    const imgItem = items.find(i => i.type.startsWith('image/'));
    e.preventDefault();
    if (imgItem) {
      const f = imgItem.getAsFile();
      if (f) insertImageFile(f);
      return;
    }
    // только текст: чужие стили в сноску не тащим
    const text = e.clipboardData.getData('text/plain');
    document.execCommand('insertText', false, text);
  });
  body.addEventListener('drop', (e) => {
    const f = [...(e.dataTransfer?.files || [])][0];
    if (!f) return;
    e.preventDefault();
    // курсор туда, куда бросили
    const r = document.caretRangeFromPoint ? document.caretRangeFromPoint(e.clientX, e.clientY) : null;
    if (r && body.contains(r.startContainer)) st.caret = r;
    insertFile(f);
  });
  body.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); save(); }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!floatBox.hidden) { closeSceneImageFx(); return; }
    if (panelOpen()) {
      if (!fxBox.hidden) { hideFx(); return; }
      if (!urlRow.hidden) { hideUrl(); return; }
      closeEditor(false);
      return;
    }
    if (reader.classList.contains('open')) closeReader();
  });

  // Клик по сноске в тексте.
  document.addEventListener('click', (e) => {
    const fn = e.target.closest('.footnote, .technique');
    if (fn && fn.closest('#scene-container')) {
      e.stopPropagation();
      if (typeof editorMode !== 'undefined' && editorMode) {
        if (panelOpen() && st.span === fn) return;
        if (panelOpen() && !closeEditor(false)) return;
        openEdit(fn);
      } else {
        openReader(fn);
      }
      return;
    }
    if (reader.classList.contains('open') && !e.target.closest('#note-panel')) closeReader();
    // картинки в сцене (режим редактора)
    if (typeof editorMode !== 'undefined' && editorMode) {
      const img = e.target.closest('#scene-container img');
      if (img && !e.target.closest('.insert-wrap button')) { e.preventDefault(); openSceneImageFx(img); return; }
      if (!floatBox.hidden && !e.target.closest('#img-fx-float')) closeSceneImageFx();
    }
  });

  reader.querySelector('[data-note="close"]')?.addEventListener('click', closeReader);

  // Показать сохранённый HTML (сноски/комментария) в любом контейнере: медиа, плееры, эффекты.
  function render(container, html) {
    container.querySelectorAll('img').forEach(img => ImageFx.unmount(img));
    container.innerHTML = '';
    const box = normalize(html);
    while (box.firstChild) container.appendChild(box.firstChild);
    ImageFx.mountAll(container);
    if (typeof driveAudioFallback === 'function') driveAudioFallback(container);
    if (window.rehydrateEffects) rehydrateEffects();
  }

  window.Notes = {
    openCompose, render,
    insertFile,
    openCreate, openEdit, openReader, closeReader,
    closeEditor: (force) => closeEditor(!!force),
    isEditing: panelOpen,
    closeSceneImageFx,
    normalize, serialize
  };
})();
