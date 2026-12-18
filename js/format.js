// Форматирование текста сцены: обычный, жирный, курсив, реплика, заголовок, табличка.
//
// Строка сценария — блок внутри сцены: div.action-line (обычная), div.dialogue-line (реплика),
// div.plaque (табличка), h2.scene-title (заголовок), div.scene-label (короткое название над заголовком),
// div.name (имя).
// Если выделение покрывает строки целиком, меняется тип строк. Если выделен кусок
// строки, формат накладывается на кусок: span.dialogue-line, div.plaque, b, i.
// Повторное нажатие той же кнопки снимает формат. «Обычный» снимает всё, кроме сносок и эффектов.

(function () {
  const LINE_SEL = '.action-line, .dialogue-line, .name, .plaque, .scene-title, .scene-label';
  const LINE_TYPES = { dialogue: 'dialogue-line', plaque: 'plaque', 'scene-title': 'scene-title', 'scene-label': 'scene-label', plain: 'action-line' };
  const INLINE = {
    bold: 'b, strong',
    italic: 'i, em',
    strike: 's, strike, del',
    dialogue: 'span.dialogue-line',
    plaque: '.plaque'
  };
  const ALL_INLINE = 'b, strong, i, em, s, strike, del, span.dialogue-line, u, font';
  const RICH_HOSTS = '#fn-editor, #comment-input';
  // текст к обложке альбома (js/music.js): строки и эффекты те же, что в сценарии
  const NOTE_HOST = '.mu-lb-note';

  // ── Выделение через маркеры: переживает любые перестройки DOM ──
  function placeMarkers(range) {
    const a = document.createElement('span'); a.dataset.selA = '';
    const b = document.createElement('span'); b.dataset.selB = '';
    const end = range.cloneRange(); end.collapse(false); end.insertNode(b);
    const start = range.cloneRange(); start.collapse(true); start.insertNode(a);
    return { a, b };
  }
  function rangeFrom(m) {
    const r = document.createRange();
    r.setStartAfter(m.a);
    r.setEndBefore(m.b);
    return r;
  }
  function finish(m) {
    const r = rangeFrom(m);
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    const parents = [m.a.parentNode, m.b.parentNode];
    m.a.remove(); m.b.remove();
    parents.forEach(p => p && p.normalize());
    // normalize ломает выделение — восстанавливаем по тексту
    return sel.rangeCount ? sel.getRangeAt(0) : null;
  }

  // ── Строки ──
  function lineOf(node) {
    const el = node.nodeType === 3 ? node.parentElement : node;
    if (!el) return null;
    // самая внешняя строка внутри блока сцены
    let line = el.closest(LINE_SEL);
    while (line && line.parentElement && line.parentElement.closest(LINE_SEL) && !line.parentElement.matches('.block, .scene-inner, ' + NOTE_HOST)) {
      line = line.parentElement.closest(LINE_SEL);
    }
    if (line && line.matches('span.dialogue-line, span.plaque')) line = line.parentElement.closest(LINE_SEL);
    return line;
  }
  function linesIn(range) {
    const root = range.commonAncestorContainer.nodeType === 3 ? range.commonAncestorContainer.parentElement : range.commonAncestorContainer;
    const scope = root.closest('.scene-inner') || root;
    const out = [];
    const first = lineOf(range.startContainer), last = lineOf(range.endContainer);
    if (first) out.push(first);
    scope.querySelectorAll(LINE_SEL).forEach(l => {
      if (l === first || l === last) return;
      if (l.tagName === 'SPAN') return;
      if (out.some(o => o.contains(l))) return;
      if (range.intersectsNode(l)) out.push(l);
    });
    if (last && !out.includes(last)) out.push(last);
    const uniq = out.filter((l, i, arr) => !arr.some((o, j) => j !== i && o.contains(l)));
    // строки, где не выделено ни одного символа (тройной щелчок цепляет начало следующей), не считаем
    const touched = uniq.filter(l => {
      const r = document.createRange();
      r.selectNodeContents(l);
      if (range.compareBoundaryPoints(Range.START_TO_START, r) > 0) r.setStart(range.startContainer, range.startOffset);
      if (range.compareBoundaryPoints(Range.END_TO_END, r) < 0) r.setEnd(range.endContainer, range.endOffset);
      return clean(r.toString()) !== '';
    });
    return touched.length ? touched : uniq.slice(0, 1);
  }
  const clean = (s) => s.replace(/[\s​]+/g, '');
  // выделение покрывает строки целиком?
  function coversLines(range, lines) {
    if (lines.length > 1) return true;
    if (!lines.length) return false;
    return clean(range.toString()) === clean(lines[0].textContent) && clean(range.toString()) !== '';
  }
  function splitLine(m, line) {
    const piece = (r, place) => {
      if (!clean(r.toString())) return;
      const d = line.cloneNode(false);
      d.removeAttribute('data-bm-key');
      d.appendChild(r.extractContents());
      line[place](d);
    };
    const before = document.createRange(); before.setStart(line, 0); before.setEndBefore(m.a);
    piece(before, 'before');
    const after = document.createRange(); after.setStartAfter(m.b); after.setEnd(line, line.childNodes.length);
    piece(after, 'after');
    return line;
  }
  function setLineType(line, type) {
    const cls = LINE_TYPES[type];
    if (type === 'scene-title') {
      if (line.tagName !== 'H2') line = retag(line, 'h2');
    } else if (line.tagName !== 'DIV') {
      line = retag(line, 'div');
    }
    line.className = cls;
    return line;
  }
  function retag(el, tag) {
    const n = document.createElement(tag);
    [...el.attributes].forEach(a => n.setAttribute(a.name, a.value));
    while (el.firstChild) n.appendChild(el.firstChild);
    el.replaceWith(n);
    return n;
  }
  function lineType(line) {
    if (line.matches('h2.scene-title, .scene-title')) return 'scene-title';
    if (line.matches('.scene-label')) return 'scene-label';
    if (line.matches('.dialogue-line')) return 'dialogue';
    if (line.matches('.plaque')) return 'plaque';
    return 'plain';
  }

  // ── Кусок строки ──
  function unwrap(el) {
    const p = el.parentNode;
    while (el.firstChild) p.insertBefore(el.firstChild, el);
    el.remove();
  }
  // Убирает обёртки (selector + условие) в пределах выделения, разрезая те, что торчат наружу.
  function stripInline(m, selector, test) {
    let guard = 0;
    while (guard++ < 300) {
      const range = rangeFrom(m);
      const hit = [...document.querySelectorAll(selector)].find(el =>
        el.closest('#scene-container, #title-screen, #gate, ' + NOTE_HOST + ', ' + RICH_HOSTS) && (!test || test(el)) && range.intersectsNode(el));
      if (!hit) return;
      splitOut(hit, m);
    }
  }
  const isInlinePlaque = (el) => !el.parentElement.matches('.block, .scene-inner, ' + NOTE_HOST);
  // Заголовок самой сцены — по нему строится список сцен, его кнопки строк не трогают.
  function isSceneHeading(line) {
    const inner = line.closest('.scene-inner');
    return !!inner && inner.querySelector('.scene-title') === line;
  }
  // Кусок жёлтой строки делается обычным: строка становится обычной, остальное в ней — жёлтыми кусками.
  function unDialoguePart(m, line) {
    line = setLineType(line, 'plain');
    const before = document.createRange(); before.setStart(line, 0); before.setEndBefore(m.a);
    const after = document.createRange(); after.setStartAfter(m.b); after.setEnd(line, line.childNodes.length);
    [after, before].forEach(r => {
      if (!clean(r.toString())) return;
      const s = document.createElement('span'); s.className = 'dialogue-line';
      s.appendChild(r.extractContents());
      r.insertNode(s);
    });
    stripInline(m, 'span.dialogue-line');
  }
  // Разрезает el по маркерам: часть до выделения и после остаётся в копиях el, середина — без обёртки.
  function splitOut(el, m) {
    const inA = el.contains(m.a), inB = el.contains(m.b);
    if (inA) {
      const r = document.createRange();
      r.setStart(el, 0); r.setEndBefore(m.a);
      const before = r.extractContents();
      if (clean(before.textContent) || before.querySelector?.('img, figure, .player')) {
        const c = el.cloneNode(false); c.appendChild(before); el.before(c);
      }
    }
    if (inB) {
      const r = document.createRange();
      r.setStartAfter(m.b); r.setEnd(el, el.childNodes.length);
      const after = r.extractContents();
      if (clean(after.textContent) || after.querySelector?.('img, figure, .player')) {
        const c = el.cloneNode(false); c.appendChild(after); el.after(c);
      }
    }
    unwrap(el);
  }
  function wrapInline(m, tag, cls) {
    const r = rangeFrom(m);
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    el.appendChild(r.extractContents());
    m.a.after(el);
    // вложенные такие же обёртки не нужны
    el.querySelectorAll(tag === 'b' ? 'b, strong' : tag === 'i' ? 'i, em' : tag === 's' ? 's, strike, del' : tag + (cls ? '.' + cls : '')).forEach(unwrap);
    return el;
  }
  // Весь выделенный текст лежит внутри элементов selector? Возвращает первый такой элемент.
  function insideInline(range, selector, test) {
    const n = range.commonAncestorContainer;
    const anc = (n.nodeType === 3 ? n.parentElement : n)?.closest(selector);
    if (anc && (!test || test(anc))) return anc;
    const root = n.nodeType === 3 ? n.parentElement : n;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let t, first = null, any = false;
    while ((t = w.nextNode())) {
      if (!range.intersectsNode(t) || !t.textContent.trim()) continue;
      // учитываем только реально выделенную часть
      if (t === range.endContainer && range.endOffset === 0) continue;
      if (t === range.startContainer && range.startOffset >= t.length) continue;
      any = true;
      const el = t.parentElement.closest(selector);
      if (!el || (test && !test(el))) return null;
      first = first || el;
    }
    return any ? first : null;
  }

  // ── Команды ──
  function apply(cmd) {
    const sel = getSelection();
    if (!sel.rangeCount || sel.isCollapsed) return false;
    let range = sel.getRangeAt(0);
    const host = range.commonAncestorContainer.nodeType === 3 ? range.commonAncestorContainer.parentElement : range.commonAncestorContainer;
    if (!host || !host.closest('#scene-container, #title-screen, #gate, ' + NOTE_HOST + ', ' + RICH_HOSTS)) return false;

    const lines = linesIn(range);
    const whole = coversLines(range, lines);
    const m = placeMarkers(range);

    if (cmd === 'bold' || cmd === 'italic' || cmd === 'strike') {
      const sel_ = INLINE[cmd];
      if (insideInline(rangeFrom(m), sel_)) stripInline(m, sel_);
      else { stripInline(m, sel_); wrapInline(m, { bold: 'b', italic: 'i', strike: 's' }[cmd]); }
    } else if (cmd === 'plain') {
      stripInline(m, ALL_INLINE);
      stripInline(m, '.plaque', isInlinePlaque);
      // заголовок — свойство всей строки: снимается, даже если выделено не до последней буквы
      if (whole) lines.forEach(l => setLineType(l, 'plain'));
      else if (lines.length === 1 && lineType(lines[0]) === 'dialogue') unDialoguePart(m, lines[0]);
      else lines.forEach(l => { if (lineType(l) === 'scene-title' || lineType(l) === 'scene-label') setLineType(l, 'plain'); });
    } else if (cmd === 'scene-title' || cmd === 'scene-label' || (whole && (cmd === 'dialogue' || cmd === 'plaque'))) {
      const all = lines.length > 0 && lines.every(l => lineType(l) === cmd);
      // кусок одной строки → заголовок только он: текст до и после остаётся отдельными строками
      if ((cmd === 'scene-title' || cmd === 'scene-label') && !all && !whole && lines.length === 1) lines[0] = splitLine(m, lines[0]);
      lines.forEach(l => {
        if (all) { setLineType(l, 'plain'); return; }
        const nl = setLineType(l, cmd);
        if (cmd === 'dialogue') nl.querySelectorAll('span.dialogue-line').forEach(unwrap);
      });
    } else if (cmd === 'dialogue') {
      if (lines.length === 1 && lineType(lines[0]) === 'dialogue') unDialoguePart(m, lines[0]);
      else if (insideInline(rangeFrom(m), 'span.dialogue-line')) stripInline(m, 'span.dialogue-line');
      else { stripInline(m, 'span.dialogue-line'); wrapInline(m, 'span', 'dialogue-line'); }
    } else if (cmd === 'plaque') {
      const inPl = insideInline(rangeFrom(m), '.plaque', isInlinePlaque);
      if (inPl) stripInline(m, '.plaque', isInlinePlaque);
      else if (!(lines.length === 1 && lineType(lines[0]) === 'plaque')) { stripInline(m, '.plaque', isInlinePlaque); wrapInline(m, 'div', 'plaque'); }
    }
    finish(m);
    return true;
  }

  // Какие форматы сейчас включены — для подсветки кнопок.
  function state() {
    const sel = getSelection();
    const out = {};
    if (!sel.rangeCount || sel.isCollapsed) return out;
    const range = sel.getRangeAt(0);
    const lines = linesIn(range);
    out.bold = !!insideInline(range, INLINE.bold);
    out.italic = !!insideInline(range, INLINE.italic);
    out.strike = !!insideInline(range, INLINE.strike);
    const lineAll = (t) => lines.length > 0 && lines.every(l => lineType(l) === t);
    out.dialogue = lineAll('dialogue') || !!insideInline(range, 'span.dialogue-line');
    out.plaque = lineAll('plaque') || !!insideInline(range, '.plaque', isInlinePlaque);
    out['scene-title'] = lineAll('scene-title');
    out['scene-label'] = lineAll('scene-label');
    out.footnote = !!insideInline(range, '.footnote, .technique');
    return out;
  }

  // Разметка комментария: оставляем только жирный, курсив, зачёркнутый и переносы строк.
  function sanitize(html) {
    const box = document.createElement('div');
    box.innerHTML = html || '';
    const OK = { B: 'b', STRONG: 'b', I: 'i', EM: 'i', S: 's', STRIKE: 's', DEL: 's', BR: 'br', DIV: 'div', P: 'div' };
    (function walk(node) {
      [...node.childNodes].forEach(n => {
        if (n.nodeType === 3) return;
        if (n.nodeType !== 1) { n.remove(); return; }
        walk(n);
        const tag = OK[n.tagName];
        if (!tag) { while (n.firstChild) n.parentNode.insertBefore(n.firstChild, n); n.remove(); return; }
        const c = document.createElement(tag);
        while (n.firstChild) c.appendChild(n.firstChild);
        n.replaceWith(c);
      });
    })(box);
    return box.innerHTML.trim();
  }

  window.Format = { apply, state, sanitize, RICH_HOSTS };
})();
