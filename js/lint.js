// Проверка текста и «проходы»: одна проблема за раз.
// Правила ищут ремарки в скобках, нейрошлак (слова-штампы из шпаргалки автора и свои слова),
// слишком длинные описания и повторы слов рядом. Найденное подсвечивается поверх текста
// (CSS Custom Highlight API) — в сам текст ничего не вставляется и не сохраняется.
(function () {
  'use strict';
  const L = '\\p{L}\\p{N}';
  const W = src => new RegExp('(?<![' + L + '])(?:' + src + ')(?![' + L + '])', 'giu');
  const SLAG = [
    [W('почти'), '«почти» — штамп: скажите точно или уберите'],
    [W('ровно'), '«ровно» — штамп-уточнение'],
    [W('форм(?:а|ы|е|у|ой|ою|ам|ами|ах)'), '«форма» — звучит как нейросеть: назовите, что именно видно'],
    [W('чуж(?:ой|ого|ому|им|ом|ая|ой|ую|ие|их|ими)\\s+(?:звук|голос)\\p{L}*'), '«чужой звук / голос» — штамп'],
    [W('(?:пере)?со(?:бир|бра|бер)\\p{L}*'), '«собирать» в смысле «конструировать»? Скажите проще'],
    [W('сид(?:ит|ят|ел|ела|ели)'), '«сидит» — если не буквально (в нём сидит страх), замените живым глаголом'],
    [W('замира\\p{L}*|замер(?:ла|ли|ло)?'), '«замирает» — реакция по умолчанию: что персонаж делает на самом деле?'],
    [W('уход(?:ит|ят)|уш(?:ёл|ла|ли|ло)'), '«уходит» — в прямом ли смысле? (из него уходит напряжение — штамп)'],
    [W('(?:долго|так и|стоит и|сидит и|молча)\\s+смотр\\p{L}*'), 'пустая пауза-взгляд: замените живым действием'],
    [W('на\\s+(?:пол\\s?шага|пол\\s?тона|такт)'), '«на полшага / полтона / такт» — штамп-мера']
  ];
  const own = () => { try { return (localStorage.getItem('np-lint-words') || '').split('\n').map(s => s.trim()).filter(Boolean); } catch (e) { return []; } };
  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const RULES = [
    { id: 'paren', name: 'Ремарки в скобках', d: 'интонации и паузы в скобках: (сухо), (пауза). Передайте словами или действием',
      // пометки при имени — ГЛЕБ (ЗА КАДРОМ) — и заглавные пометки — это разметка сценария, не ремарки
      find(t, ctx) { const out = []; if (ctx && ctx.cue) return out; for (const m of t.matchAll(/\([^()\n]{1,60}\)/g)) if (m[0] !== m[0].toUpperCase()) out.push([m.index, m.index + m[0].length, 'ремарка в скобках — передайте действием или словами']); return out; } },
    { id: 'slag', name: 'Нейрошлак', d: 'слова-штампы из шпаргалки и ваши собственные',
      find(t) {
        const out = [];
        SLAG.forEach(([re, h]) => { re.lastIndex = 0; for (const m of t.matchAll(re)) out.push([m.index, m.index + m[0].length, h]); });
        own().forEach(w => { const re = W(escRe(w)); for (const m of t.matchAll(re)) out.push([m.index, m.index + m[0].length, '«' + w + '» — из вашей шпаргалки']); });
        return out.sort((a, b) => a[0] - b[0]);
      } },
    { id: 'long', name: 'Длинные описания', d: 'абзац описания длиннее ~4 строк: зритель видит, а не читает',
      find(t, ctx) { return ctx && ctx.desc === false ? [] : t.length > 320 ? [[0, t.length, 'описание длиннее четырёх строк — разбейте или сократите']] : []; } },
    { id: 'rep', name: 'Одно слово дважды', d: 'одно и то же слово (или однокоренное) дважды в пределах ~15 слов одного абзаца: замените одно или перестройте фразу',
      // слова от пяти букв с одинаковым началом; подсвечиваются оба, в списке видны оба
      find(t) {
        const out = [], seen = [];
        let wi = 0;
        for (const m of t.matchAll(/[\p{L}]+/gu)) {
          wi++;
          if (m[0].length < 5) continue;
          const st = m[0].toLowerCase().replace(/ё/g, 'е').slice(0, 5);
          const prev = seen.find(x => x.st === st && wi - x.wi <= 15);
          if (prev) {
            const gap = wi - prev.wi - 1, same = prev.w.toLowerCase() === m[0].toLowerCase();
            out.push([m.index, m.index + m[0].length, (same ? '«' + m[0].toLowerCase() + '» дважды' : '«' + prev.w.toLowerCase() + '» и «' + m[0].toLowerCase() + '» — один корень') + (gap ? ' через ' + gap + ' ' + (gap % 10 === 1 && gap % 100 !== 11 ? 'слово' : gap % 10 >= 2 && gap % 10 <= 4 && (gap % 100 < 12 || gap % 100 > 14) ? 'слова' : 'слов') : ' подряд') + ': замените одно или перестройте фразу', [prev.i, prev.i + prev.w.length]]);
            seen.splice(seen.indexOf(prev), 1);
          } else seen.push({ st, i: m.index, wi, w: m[0] });
        }
        return out;
      } }
  ];
  function scan(text, ids, ctx) {
    const res = [];
    RULES.forEach(r => { if (!ids || ids.includes(r.id)) r.find(text, ctx).forEach(h => res.push({ rule: r.id, start: h[0], end: h[1], hint: h[2], marks: h[3] ? [h[3], [h[0], h[1]]] : [[h[0], h[1]]] })); });
    return res;
  }
  const HL = typeof Highlight === 'function' && window.CSS && CSS.highlights;
  // текст элемента с картой «позиция → узел», без служебных вставок
  const SKIP = '.bd-om, .bd-sbtn, .bd-gm, .sd-mark, .a-note, .dchip, .dc-pop, .rate-wrap, .bookmark-ribbon, script, style, [contenteditable="false"]';
  function textMap(el) {
    const parts = [], tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement && n.parentElement.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
    let t = '', n;
    while ((n = tw.nextNode())) { parts.push({ n, at: t.length }); t += n.data; }
    return { t, parts };
  }
  function rangeOf(map, a, b) {
    const pos = i => { let p = map.parts[0]; for (const x of map.parts) { if (x.at <= i) p = x; else break; } return [p.n, Math.min(i - p.at, p.n.data.length)]; };
    if (!map.parts.length) return null;
    const r = document.createRange(), s = pos(a), e = pos(b);
    try { r.setStart(s[0], s[1]); r.setEnd(e[0], e[1]); } catch (err) { return null; }
    return r;
  }
  window.Lint = { RULES, scan, textMap, rangeOf, HL, own, setOwn(list) { try { localStorage.setItem('np-lint-words', list.join('\n')); } catch (e) {} } };

  // ── Проходы по тексту сцены ──────────────────────────────
  const btn = document.getElementById('lint-btn');
  if (!btn) return;
  const panel = document.createElement('section');
  panel.className = 'lint-panel'; panel.hidden = true; panel.setAttribute('aria-label', 'Проходы по тексту');
  document.body.appendChild(panel);
  let rule = '', hits = [], cur = -1, mo = null, t0 = 0;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const scenePage = () => document.querySelector('.scene-page.current .scene-inner');
  function paragraphs(inner) {
    return [...inner.children].flatMap(el => el.classList.contains('block') ? [...el.children] : [el])
      .filter(el => !el.matches(SKIP + ', .scene-title, .scene-label') && el.textContent.trim());
  }
  // кусок текста вокруг найденного: все отметки видны, длинная середина между ними — многоточием
  function snippet(t, marks) {
    const a = Math.max(0, marks[0][0] - 24), b = Math.min(t.length, marks[marks.length - 1][1] + 24);
    let html = a > 0 ? '…' : '', pos = a;
    marks.forEach(([s0, e0]) => {
      let mid = t.slice(pos, s0);
      if (mid.length > 70 && pos !== a) mid = mid.slice(0, 30) + ' … ' + mid.slice(-30);
      html += esc(mid) + '<mark>' + esc(t.slice(s0, e0)) + '</mark>'; pos = e0;
    });
    return html + esc(t.slice(pos, b)) + (b < t.length ? '…' : '');
  }
  function collect() {
    const inner = scenePage();
    const all = [];
    if (inner) paragraphs(inner).forEach(p => {
      const map = textMap(p), desc = p.classList.contains('action-line'), cue = p.classList.contains('name');
      scan(map.t, null, { desc, cue }).forEach(h => {
        const r = rangeOf(map, h.start, h.end);
        if (!r) return;
        const rs = h.marks.map(m => rangeOf(map, m[0], m[1])).filter(Boolean);
        all.push(Object.assign(h, { r, rs, p, snip: snippet(map.t, h.marks) }));
      });
    });
    return all;
  }
  function paint() {
    if (!HL) return;
    const list = hits.filter(h => h.rule === rule);
    CSS.highlights.set('lint-hit', new Highlight(...list.flatMap(h => h.rs)));
    CSS.highlights.set('lint-cur', new Highlight(...(list[cur] ? list[cur].rs : [])));
  }
  function clear() { if (HL) { CSS.highlights.delete('lint-hit'); CSS.highlights.delete('lint-cur'); } }
  function render() {
    hits = collect();
    const list = hits.filter(h => h.rule === rule);
    if (cur >= list.length) cur = list.length - 1;
    const count = id => hits.filter(h => h.rule === id).length;
    panel.innerHTML = '<header class="lint-h"><h3>Проходы по тексту</h3><button type="button" class="lint-x" data-l="close" aria-label="закрыть проходы">×</button></header>' +
      '<p class="lint-note">Одна проблема за раз — в текущей сцене. Подсветка не попадает в текст.</p>' +
      '<div class="lint-rules" role="radiogroup" aria-label="что ищем">' + RULES.map(r => '<button type="button" role="radio" data-l="rule" data-id="' + r.id + '" aria-checked="' + (r.id === rule) + '" title="' + esc(r.d) + '"><span>' + esc(r.name) + '</span><b>' + count(r.id) + '</b></button>').join('') + '</div>' +
      (rule ? '<p class="lint-why">' + esc(RULES.find(r => r.id === rule).d) + '</p>' : '') +
      (rule ? (list.length ? '<div class="lint-nav"><button type="button" data-l="prev" aria-label="предыдущее">‹</button><span>' + (cur >= 0 ? cur + 1 : 0) + ' из ' + list.length + '</span><button type="button" data-l="next" aria-label="следующее">›</button></div>' +
        '<ol class="lint-list">' + list.map((h, i) => '<li><button type="button" data-l="go" data-i="' + i + '"' + (i === cur ? ' aria-current="true"' : '') + '><span class="lint-snip">' + h.snip + '</span><small>' + esc(h.hint) + '</small></button></li>').join('') + '</ol>'
        : '<p class="lint-ok">В этой сцене чисто.</p>') : '<p class="lint-note">Выберите, что искать.</p>') +
      (rule === 'slag' ? '<details class="lint-own"><summary>свои слова</summary><textarea rows="4" placeholder="по одному слову или выражению в строке" aria-label="свои слова-штампы">' + esc(own().join('\n')) + '</textarea></details>' : '');
    paint();
  }
  function go(i) {
    const list = hits.filter(h => h.rule === rule);
    if (!list.length) return;
    cur = (i + list.length) % list.length;
    const h = list[cur];
    h.p.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    const s = getSelection(); s.removeAllRanges(); s.addRange(h.r.cloneRange());
    render();
  }
  function open() {
    panel.hidden = false; btn.classList.add('is-on'); btn.setAttribute('aria-expanded', 'true');
    if (!rule) rule = 'slag';
    render();
    const box = document.getElementById('scene-container');
    if (box && !mo) { mo = new MutationObserver(() => { clearTimeout(t0); t0 = setTimeout(() => { if (!panel.hidden && !panel.contains(document.activeElement)) render(); }, 500); }); mo.observe(box, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class'] }); }
  }
  function close() { panel.hidden = true; btn.classList.remove('is-on'); btn.setAttribute('aria-expanded', 'false'); clear(); if (mo) { mo.disconnect(); mo = null; } }
  btn.addEventListener('click', () => { if (panel.hidden) open(); else close(); });
  panel.addEventListener('click', e => {
    const b = e.target.closest('[data-l]');
    if (!b) return;
    const a = b.dataset.l;
    if (a === 'close') close();
    if (a === 'rule') { rule = b.dataset.id; cur = -1; render(); }
    if (a === 'next') go(cur + 1);
    if (a === 'prev') go(cur - 1);
    if (a === 'go') go(+b.dataset.i);
  });
  panel.addEventListener('input', e => { if (e.target.matches('.lint-own textarea')) { window.Lint.setOwn(e.target.value.split('\n')); clearTimeout(t0); t0 = setTimeout(() => { hits = collect(); paint(); panel.querySelectorAll('[data-l=rule] b').forEach(x => { const id = x.parentElement.dataset.id; x.textContent = hits.filter(h => h.rule === id).length; }); }, 400); } });
  panel.addEventListener('focusout', e => { if (e.target.matches('.lint-own textarea')) setTimeout(() => { if (!panel.hidden && !panel.contains(document.activeElement)) render(); }, 0); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.hidden && panel.contains(document.activeElement)) close(); });
  // проходы — инструмент редактора
  new MutationObserver(() => { const ed = document.body.classList.contains('editor-mode'); btn.hidden = !ed; if (!ed && !panel.hidden) close(); })
    .observe(document.body, { attributes: true, attributeFilter: ['class'] });
  btn.hidden = !document.body.classList.contains('editor-mode');
})();
