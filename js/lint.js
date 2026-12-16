// Проверка текста и «проходы»: одна проблема за раз.
// Правила ищут то, что обычно ослабляет сценарный текст: от крупного (длинные описания, экспозиция
// в лоб) к мелкому (нейрошлак, повторы, знаки). Найденное подсвечивается поверх текста
// (CSS Custom Highlight API) — в сам текст ничего не вставляется и не сохраняется.
// Свои слова, слова из документа-шпаргалки, отметки «нарочно» и «пройдено» хранятся вместе с доской
// произведения (на сервере), так что они одни на всех устройствах.
(function () {
  'use strict';
  // LINT-CORE:BEGIN — общее с сервером (tools/sync-lint.py)
  const L = '\\p{L}\\p{N}';
  const W = src => new RegExp('(?<![' + L + '])(?:' + src + ')(?![' + L + '])', 'giu');
  const ADJ = '[\\p{L}-]{2,}(?:ый|ий|ой|ая|яя|ое|ее|ые|ие|ую|юю|ого|его|ому|ему|ым|им|ых|их|ыми|ими)';
  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const plural = (n, a, b, c) => n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? b : c;
  const all = (t, re, hint) => { const out = []; re.lastIndex = 0; for (const m of t.matchAll(re)) out.push({ s: m.index, e: m.index + m[0].length, h: typeof hint === 'function' ? hint(m) : hint }); return out; };
  const SLAG = [
    [W('почти'), '«почти» — штамп: скажите точно или уберите'],
    [W('ровно'), '«ровно» — штамп-уточнение'],
    [W('форм(?:а|ы|е|у|ой|ою|ам|ами|ах)'), '«форма» — звучит как нейросеть: назовите, что именно видно'],
    [W('чуж(?:ой|ого|ому|им|ом|ая|ую|ие|их|ими)\\s+(?:звук|голос)\\p{L}*'), '«чужой звук / голос» — штамп'],
    [W('(?:пере)?со(?:бир|бра|бер)\\p{L}*'), '«собирать» в смысле «конструировать»? Скажите проще'],
    [W('сид(?:ит|ят|ел|ела|ели)'), '«сидит» — если не буквально (в нём сидит страх), замените живым глаголом'],
    [W('замира\\p{L}*|замер(?:ла|ли|ло)?'), '«замирает» — реакция по умолчанию: что персонаж делает на самом деле?'],
    [W('уход(?:ит|ят)|уш(?:ёл|ла|ли|ло)'), '«уходит» — в прямом ли смысле? (из него уходит напряжение — штамп)'],
    [W('(?:долго|так и|стоит и|сидит и|молча)\\s+смотр\\p{L}*'), 'пустая пауза-взгляд: замените живым действием'],
    [W('на\\s+(?:пол\\s?шага|пол\\s?тона|такт)'), '«на полшага / полтона / такт» — штамп-мера']
  ];
  // LINT-CORE:END

  // ── Где хранится настройка: в доске произведения (общая), до её загрузки — в браузере ──
  const cfg = () => { try { return (window.Board && window.Board.cfg && window.Board.cfg()) || {}; } catch (e) { return {}; } };
  const setCfg = o => { if (window.Board && window.Board.setCfg) window.Board.setCfg(o); };
  const parseWords = list => (list || []).map(s => String(s).trim()).filter(Boolean).map(s => {
    const m = s.split(/\s+[—–-]\s+/); return { w: m[0].trim(), h: m.slice(1).join(' — ').trim() };
  }).filter(x => x.w.length >= 2 && x.w.length <= 60);
  const own = () => {
    const c = cfg();
    if (Array.isArray(c.words)) return parseWords(c.words);
    try { return parseWords((localStorage.getItem('np-lint-words') || '').split('\n')); } catch (e) { return []; }
  };
  const docWords = () => (cfg().docWords || []).filter(x => x && x.w);

  // LINT-CORE:BEGIN — правила; этот кусок копируется в backend/Code.gs (tools/sync-lint.py), чтобы нейросеть проверяла текст теми же правилами
  const RULES = [
    // описания
    { id: 'long', g: 'Описания', name: 'Длинные описания', d: 'абзац описания длиннее 320 знаков — примерно 4 строки',
      why: 'Зритель видит кадр за секунды; длинный абзац читается как проза и тормозит темп. Делите на кадры: один абзац — одно, что видно.',
      ex: ['Комната маленькая и тесная, заставлена мебелью, обои старые, на полу ковёр, у окна письменный стол, а на столе стоит монитор…', 'Тесная комната. У окна стол, на нём пузатый монитор.'],
      find(t, c) { return c.kind === 'desc' && t.length > 320 ? [{ s: 0, e: t.length, h: 'описание на ' + t.length + ' знаков — разбейте на кадры или сократите' }] : []; } },
    { id: 'nounlist', g: 'Описания', name: '«Предмет. Перечень признаков»', d: 'короткое предложение из одного-двух слов, за ним — предложение из одних прилагательных через запятую',
      why: 'Механический приём: сначала назвать, потом перечислить. Встройте признак в действие или оставьте один, самый говорящий.',
      ex: ['Батарея. Чугунная, секционная, горячая.', 'Под окном жарит чугунная батарея — на ней сохнут носки.'],
      find(t) {
        const re = new RegExp('(?:^|[.!?…]\\s+)([\\p{Lu}][\\p{L}-]*(?:\\s[\\p{L}-]+)?)(?:\\.{1,3}|…)\\s+(' + ADJ + '(?:,\\s+' + ADJ + ')+)(?=\\s*[.!?…])', 'giu');
        const out = [];
        for (const m of t.matchAll(re)) { const s = m.index + m[0].indexOf(m[1]); out.push({ s, e: m.index + m[0].length, h: '«' + m[1] + '» и следом перечень признаков — встройте признак в действие' }); }
        return out;
      } },
    { id: 'epith', g: 'Описания', name: 'Цепочки эпитетов', d: 'три и больше прилагательных подряд через запятую',
      why: 'Перечень эпитетов размывает картинку: ни один не запоминается. Оставьте один точный или замените действием.',
      ex: ['Серый, тяжёлый, мокрый снег.', 'Мокрый снег липнет к стеклу.'],
      find(t) { return all(t, W(ADJ + '(?:,\\s+' + ADJ + ')+(?:,\\s+' + ADJ + '|,?\\s+и\\s+' + ADJ + ')'), 'цепочка эпитетов — оставьте один точный'); } },
    { id: 'metaphor', g: 'Описания', name: 'Формула «X — это Y»', d: 'метафора через «— это»; отмечается, если в сцене таких две и больше',
      why: 'Когда каждый образ сведён к «X — это Y», приём становится заметен и однообразен. Меняйте приёмы, длину и степень подробности.',
      ex: ['Кухня — это штаб. Подъезд — это граница.', 'На кухне Тихон раскладывает карту двора, как на военном совете.'],
      min: 2,
      find(t) { return all(t, /[\p{L}»")]\s+[—–-]\s+это\s+[\p{L}]+/giu, 'ещё одно «X — это Y» — смените приём'); } },
    // реплики
    { id: 'expo', g: 'Реплики', name: 'Экспозиция в лоб', d: '«как ты знаешь», «помнишь, как…», «ты же мой брат» — в репликах',
      why: 'Герой сообщает собеседнику то, что тот и так знает, — это говорит автор зрителю. Дайте сведения через конфликт, действие или деталь.',
      ex: ['— Как ты знаешь, я твой брат и вчера остался без работы.', '— Ты опять в пижаме в два часа дня? — Отстань, я теперь свободный человек.'],
      find(t, c) { return c.kind !== 'dlg' ? [] : all(t, W('как (?:ты|вы) (?:знаешь|знаете|помнишь|помните)|как (?:тебе|вам) известно|помнишь,? как|ты же (?:мой|моя|мне)|ты ведь (?:знаешь|помнишь)|как мы (?:оба|обе|все) знаем|я же (?:твой|твоя)'), 'собеседник это и так знает — это сообщение зрителю'); } },
    { id: 'addr', g: 'Реплики', name: 'Обращение по имени', d: 'реплика начинается или кончается именем собеседника; отмечается, если в сцене таких три и больше',
      why: 'В жизни мы редко зовём по имени того, с кем говорим. Частые обращения звучат как подсказка зрителю, кто есть кто.',
      ex: ['— Антон, ты где? — Здесь, Глеб.', '— Ты где? — Здесь.'],
      min: 3,
      find(t, c) {
        if (c.kind !== 'dlg' || !c.names || !c.names.size) return [];
        const out = [], a = t.match(/^\s*[—–-]?\s*([\p{Lu}][\p{L}]+)(?=,)/u), b = t.match(/,\s*([\p{Lu}][\p{L}]+)\s*[.!?…]+\s*$/u);
        if (a && c.names.has(a[1].toLowerCase())) { const s = t.indexOf(a[1]); out.push({ s, e: s + a[1].length, h: 'обращение «' + a[1] + '» — в живой речи редко' }); }
        if (b && c.names.has(b[1].toLowerCase())) { const s = t.lastIndexOf(b[1]); out.push({ s, e: s + b[1].length, h: 'обращение «' + b[1] + '» — в живой речи редко' }); }
        return out;
      } },
    { id: 'paren', g: 'Реплики', name: 'Ремарки в скобках', d: 'интонации и паузы в скобках: (сухо), (пауза). Пометки при имени вроде «(ЗА КАДРОМ)» и заглавные пометки не считаются',
      why: 'Ремарка-интонация подсказывает актёру то, что должно быть слышно из самих слов. Если без неё смысл теряется, перепишите реплику или дайте действие.',
      ex: ['ГЛЕБ: (сухо) Спасибо.', 'Глеб отворачивается к плите. ГЛЕБ: Спасибо.'],
      find(t, c) { if (c.kind === 'name') return []; return all(t, /\([^()\n]{1,60}\)/g, 'ремарка в скобках — передайте действием или словами').filter(x => { const v = t.slice(x.s, x.e); return v !== v.toUpperCase(); }); } },
    // слова
    { id: 'slag', g: 'Слова', name: 'Нейрошлак', d: 'слова-штампы из шпаргалки, ваши собственные и из документа-шпаргалки',
      why: 'Эти слова звучат как текст по умолчанию — гладко и ни о чём. Замените конкретным действием или деталью.',
      ex: ['Он почти улыбается и долго смотрит в окно.', 'Он прячет улыбку в чашку.'],
      find(t) {
        const out = [];
        SLAG.forEach(([re, h]) => out.push(...all(t, re, h)));
        own().concat(docWords()).forEach(x => out.push(...all(t, W(escRe(x.w)), '«' + x.w + '»' + (x.h ? ' — ' + x.h : ' — из вашей шпаргалки'))));
        return out.sort((a, b) => a.s - b.s);
      } },
    { id: 'amp', g: 'Слова', name: 'Усилители и «вдруг»', d: '«очень», «совсем», «буквально», «просто», «вдруг», «внезапно»…',
      why: 'Усилитель обещает силу, которой нет в самих словах; «вдруг» сообщает о неожиданности вместо того, чтобы её устроить.',
      ex: ['Он очень устал и вдруг засыпает.', 'Он засыпает посреди фразы.'],
      find(t) { return all(t, W('очень|совсем|буквально|просто|вдруг|внезапно|абсолютно|совершенно|невероятно|крайне|ужасно'), m => '«' + m[0].toLowerCase() + '» — уберите или покажите силу делом'); } },
    { id: 'lazy', g: 'Слова', name: 'Ленивые глаголы', d: '«начинает», «принимается», «пытается», «продолжает»; наречие при слабом глаголе («медленно поворачивается», «тихо говорит»)',
      why: 'На экране действие либо происходит, либо нет: «начинает делать» — это просто «делает». Наречие при слабом глаголе заменяется точным глаголом.',
      ex: ['Антон начинает медленно поворачиваться.', 'Антон оборачивается.'],
      find(t) {
        return all(t, W('начина(?:ет|ют|л|ла|ли)|приним(?:ается|аются|ался|алась)|пыта(?:ется|ются|лся|лась|лись)|продолжа(?:ет|ют|л|ла)'), m => '«' + m[0].toLowerCase() + '» — пусть просто делает')
          .concat(all(t, W('(?:тихо|медленно|быстро|громко|осторожно|спокойно|нервно|задумчиво|неуверенно|уверенно|грустно|весело|устало|тяжело)\\s+(?:говор|смотр|ид[её]т|идут|повора[чж]|поверн|произн|ответ|кива|кивн|улыба|улыбн|вздых|вздохн|сад|сел|вста|двига|гляд|оборач|оберн)\\p{L}*'), 'наречие при глаголе — найдите точный глагол')).sort((a, b) => a.s - b.s);
      } },
    { id: 'kanc', g: 'Слова', name: 'Канцелярит', d: '«является», «осуществляет», «данный», «в связи с»…; три слова на «-ание / -ение» рядом',
      why: 'Казённые обороты убивают голос — и в описании, и в реплике (если это не нарочная речь персонажа-чиновника).',
      ex: ['Данный монитор является старым.', 'Монитор старый — пузатый, ещё с кинескопом.'],
      find(t) {
        const out = all(t, W('явля(?:ется|ются|лся|лась)|осуществля\\p{L}*|данн(?:ый|ая|ое|ые|ого|ой|ом|ых|ую)|в связи с|в целях|в рамках|имеет место|производ(?:ит|ят)|в настоящее время|на сегодняшний день|в процессе'), m => '«' + m[0].toLowerCase() + '» — канцелярит');
        const ws = [...t.matchAll(/[\p{L}]+/gu)], nom = w => /(?:ани|ени)(?:е|я|ю|ем|и|й|ями|ях)$/iu.test(w);
        for (let i = 0; i < ws.length; i++) {
          if (!nom(ws[i][0])) continue;
          const win = ws.slice(i, i + 6).filter(m => nom(m[0]));
          if (win.length >= 3) { const last = win[win.length - 1]; out.push({ s: ws[i].index, e: last.index + last[0].length, h: 'три отглагольных существительных рядом — перестройте через глагол' }); i = ws.indexOf(last); }
        }
        return out.sort((a, b) => a.s - b.s);
      } },
    // ритм
    { id: 'rep', g: 'Ритм', name: 'Одно слово дважды', d: 'одно и то же слово (или однокоренное) дважды в пределах 15 слов одного абзаца',
      why: 'Невольный повтор слышен и выглядит небрежно. Нарочный повтор — приём; его отметьте «нарочно».',
      ex: ['Монитор стоит у окна. Монитор гудит.', 'Монитор стоит у окна и гудит.'],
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
            out.push({ s: m.index, e: m.index + m[0].length, w: st, marks: [[prev.i, prev.i + prev.w.length], [m.index, m.index + m[0].length]],
              h: (same ? '«' + m[0].toLowerCase() + '» дважды' : '«' + prev.w.toLowerCase() + '» и «' + m[0].toLowerCase() + '» — один корень') + (gap ? ' через ' + gap + ' ' + plural(gap, 'слово', 'слова', 'слов') : ' подряд') + ': замените одно или перестройте фразу' });
            seen.splice(seen.indexOf(prev), 1);
          } else seen.push({ st, i: m.index, wi, w: m[0] });
        }
        return out;
      } },
    { id: 'anaph', g: 'Ритм', name: 'Одинаковые начала', d: 'три предложения подряд начинаются одним словом («Он… Он… Он…») — в описаниях',
      why: 'Невольная анафора делает ритм деревянным. Объедините действия или начните иначе.',
      ex: ['Он встаёт. Он идёт к окну. Он открывает форточку.', 'Он встаёт, идёт к окну и распахивает форточку.'],
      find() { return []; } },
    { id: 'punct', g: 'Ритм', name: 'Многоточия и восклицания', d: '«!!», «?!» — всегда; многоточия и «!» — если их в сцене больше одного на 60 слов (и не меньше восьми)',
      why: 'Знаки не добавляют чувства, которого нет в словах; частые многоточия делают речь вялой, восклицания — крикливой.',
      ex: ['Ну... я не знаю... может быть!!', 'Ну, не знаю. Может быть.'],
      find(t) {
        return all(t, /[!?]{2,}|!\.\./g, 'двойной знак — оставьте один').map(x => Object.assign(x, { tag: 'hard' }))
          .concat(all(t, /\.\.\.|…/g, 'многоточие — их в сцене много').map(x => Object.assign(x, { tag: 'ell' })))
          .concat(all(t, /(?<![!?])!(?![!?.])/g, 'восклицание — их в сцене много').map(x => Object.assign(x, { tag: 'exc' })));
      } }
  ];
  const RULE = Object.fromEntries(RULES.map(r => [r.id, r]));
  function scan(text, ids, ctx) {
    ctx = ctx || { kind: 'desc' };
    const res = [];
    RULES.forEach(r => {
      if (ids && !ids.includes(r.id)) return;
      r.find(text, ctx).forEach(h => res.push({ rule: r.id, start: h.s, end: h.e, hint: h.h, tag: h.tag, w: h.w || text.slice(h.s, h.e).toLowerCase().replace(/\s+/g, ' ').slice(0, 60), marks: h.marks || [[h.s, h.e]] }));
    });
    return res;
  }
  // LINT-CORE:END
  const HL = typeof Highlight === 'function' && window.CSS && CSS.highlights;
  const SKIP = '.bd-om, .bd-sbtn, .bd-gm, .sd-mark, .a-note, .dchip, .dc-pop, .rate-wrap, .bookmark-ribbon, script, style, [contenteditable="false"]';
  function textMap(el) {
    const parts = [], tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement && n.parentElement.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
    let t = '', n;
    while ((n = tw.nextNode())) { parts.push({ n, at: t.length }); t += n.data; }
    return { t, parts };
  }
  function rangeOf(map, a, b) {
    if (!map.parts.length) return null;
    const pos = i => { let p = map.parts[0]; for (const x of map.parts) { if (x.at <= i) p = x; else break; } return [p.n, Math.min(i - p.at, p.n.data.length)]; };
    const r = document.createRange(), s = pos(a), e = pos(b);
    try { r.setStart(s[0], s[1]); r.setEnd(e[0], e[1]); } catch (err) { return null; }
    return r;
  }
  // отметки «нарочно»: место, слово, персонаж, правило в сцене
  const norm = s => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
  function ignored(h, ign) {
    return (ign || cfg().ignore || []).some(x => x && x.r === h.rule && (
      x.k === 'p' ? x.fp === h.fp : x.k === 'w' ? x.w === norm(h.w) : x.k === 'c' ? !!h.who && x.who === h.who : x.k === 's' ? x.sid === h.sid : false));
  }
  window.Lint = { RULES, scan, textMap, rangeOf, HL, ignored, own, norm };

  // ── Проходы по тексту ────────────────────────────────────
  const btn = document.getElementById('lint-btn');
  if (!btn) return;
  const panel = document.createElement('section');
  panel.className = 'lint-panel'; panel.hidden = true; panel.setAttribute('aria-label', 'Проходы по тексту');
  document.body.appendChild(panel);
  let rule = '', scope = 'scene', cur = -1, mo = null, t0 = 0, view = null, menuFor = -1, showDoc = false, docMsg = '';
  const skipped = new Set();
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const pages = () => [...document.querySelectorAll('#scene-container .scene-page')];
  const curPage = () => document.querySelector('#scene-container .scene-page.current') || pages()[0];
  const sidOf = pg => { const i = pg && pg.querySelector('.scene-inner'); return (i && i.dataset.sid) || 'i' + pages().indexOf(pg); };
  const titleOf = (pg, i) => { const t = pg.querySelector('.scene-title'); return (t && t.textContent.trim()) || 'Сцена ' + (i + 1); };
  function paragraphs(inner) {
    return [...inner.children].flatMap(el => el.classList.contains('block') ? [...el.children] : [el])
      .filter(el => !el.matches(SKIP + ', .scene-title, .scene-label') && el.textContent.trim());
  }
  // кусок текста вокруг найденного: все отметки видны, длинная середина — многоточием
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
  // одна сцена целиком: все правила, с учётом порогов по сцене и отметок «нарочно»
  function scanPage(pg) {
    const inner = pg.querySelector('.scene-inner');
    const out = { hits: [], words: 0, longest: null, hidden: 0 };
    if (!inner) return out;
    const sid = sidOf(pg), ps = paragraphs(inner);
    const names = new Set(ps.filter(p => p.classList.contains('name')).map(p => norm(p.textContent.replace(/\(.*?\)/g, '')).split(' ')[0]).filter(Boolean));
    let who = '';
    const starts = [];
    ps.forEach(p => {
      const kind = p.classList.contains('name') ? 'name' : p.classList.contains('dialogue-line') ? 'dlg' : p.classList.contains('action-line') ? 'desc' : 'other';
      if (kind === 'name') who = norm(p.textContent.replace(/\(.*?\)/g, ''));
      else if (kind === 'desc') who = '';
      const map = textMap(p);
      out.words += (map.t.match(/[\p{L}]+/gu) || []).length;
      if (kind === 'dlg' && (!out.longest || map.t.length > out.longest.n)) out.longest = { n: map.t.length, who };
      scan(map.t, null, { kind, names }).forEach(h => {
        const rs = h.marks.map(m => rangeOf(map, m[0], m[1])).filter(Boolean);
        if (!rs.length) return;
        out.hits.push(Object.assign(h, { r: rs[rs.length - 1], rs, p, sid, who: kind === 'dlg' ? who : '', fp: sid + '|' + norm(map.t.slice(Math.max(0, h.start - 20), h.end + 20)), snip: snippet(map.t, h.marks) }));
      });
      // начала предложений для «одинаковых начал»
      if (kind === 'desc') for (const m of map.t.matchAll(/(?:^|[.!?…]\s+)([\p{L}]+)/gu)) starts.push({ w: norm(m[1]), s: m.index + m[0].length - m[1].length, e: m.index + m[0].length, map, p });
      else starts.push(null);
    });
    for (let i = 2; i < starts.length; i++) {
      const a = starts[i - 2], b = starts[i - 1], c = starts[i];
      if (!a || !b || !c || a.w !== b.w || b.w !== c.w || a.w.length < 2) continue;
      const rs = [a, b, c].map(x => rangeOf(x.map, x.s, x.e)).filter(Boolean);
      out.hits.push({ rule: 'anaph', start: c.s, end: c.e, hint: 'три предложения подряд начинаются с «' + c.w + '» — объедините или начните иначе', w: c.w, marks: [[c.s, c.e]], r: rs[rs.length - 1], rs, p: c.p, sid, who: '', fp: sid + '|anaph|' + norm(c.map.t.slice(Math.max(0, c.s - 20), c.e + 20)), snip: snippet(c.map.t, [[c.s, c.e]]) });
      starts[i] = null; // не цеплять четвёртое к той же тройке
    }
    // пороги по сцене
    const cnt = (r, tag) => out.hits.filter(h => h.rule === r && (!tag || h.tag === tag)).length;
    const thr = Math.max(8, Math.round(out.words / 60));
    out.hits = out.hits.filter(h => {
      const R = RULE[h.rule];
      if (R.min && cnt(h.rule) < R.min) return false;
      if (h.rule === 'punct' && h.tag !== 'hard' && cnt('punct', h.tag) < thr) return false;
      return true;
    });
    const ign = cfg().ignore || [];
    out.hidden = out.hits.filter(h => ignored(h, ign)).length;
    out.hits = out.hits.filter(h => !ignored(h, ign));
    return out;
  }
  function collect() {
    const ps = pages(), cp = curPage();
    if (scope === 'scene') return { scenes: [Object.assign({ pg: cp, i: ps.indexOf(cp) }, scanPage(cp))] };
    return { scenes: ps.map((pg, i) => Object.assign({ pg, i }, scanPage(pg))) };
  }
  const isDone = (sid, r) => (cfg().done || []).includes(sid + ':' + r);
  function listNow() { return view ? view.scenes.flatMap(s => s.hits.filter(h => h.rule === rule && !skipped.has(h.fp))) : []; }
  function paint() {
    if (!HL) return;
    const list = listNow();
    CSS.highlights.set('lint-hit', new Highlight(...list.flatMap(h => h.rs)));
    CSS.highlights.set('lint-cur', new Highlight(...(list[cur] ? list[cur].rs : [])));
  }
  function clear() { if (HL) { CSS.highlights.delete('lint-hit'); CSS.highlights.delete('lint-cur'); } }
  const openG = new Set();
  function render() {
    view = collect();
    const list = listNow();
    if (cur >= list.length) cur = list.length - 1;
    const sc = view.scenes, one = scope === 'scene' ? sc[0] : null;
    const count = id => sc.reduce((n, s) => n + s.hits.filter(h => h.rule === id && !skipped.has(h.fp)).length, 0);
    const groups = [...new Set(RULES.map(r => r.g))];
    const R = RULE[rule];
    let html = '<header class="lint-h"><h3>Проходы по тексту</h3><button type="button" class="lint-x" data-l="close" aria-label="закрыть проходы">×</button></header>' +
      '<div class="lint-scope" role="radiogroup" aria-label="где искать"><button type="button" role="radio" data-l="scope" data-v="scene" aria-checked="' + (scope === 'scene') + '">эта сцена</button><button type="button" role="radio" data-l="scope" data-v="all" aria-checked="' + (scope === 'all') + '">весь эпизод</button></div>';
    if (!rule) html += '<p class="lint-note">Проход — один вид проблем за раз: так правка идёт быстрее и ничего не теряется. Удобный порядок — сверху вниз, от крупного к мелкому.</p>';
    // выбран проход — остальные группы свёрнуты в строку; щелчок разворачивает
    const fold = g => R && g !== R.g && !openG.has(g);
    const head = html, gs = groups.map(g => fold(g) ? '<button type="button" class="lint-gf" data-l="gopen" data-g="' + esc(g) + '" aria-expanded="false"><span>' + esc(g) + '</span><b>' + RULES.filter(r => r.g === g).reduce((n, r) => n + count(r.id), 0) + '</b></button>' : '<div class="lint-g"><p class="lint-gh">' + esc(g) + '</p><div class="lint-rules" role="radiogroup" aria-label="' + esc(g) + '">' +
      RULES.filter(r => r.g === g).map(r => {
        const n = count(r.id), done = one && isDone(sidOf(one.pg), r.id);
        return '<button type="button" role="radio" data-l="rule" data-id="' + r.id + '" aria-checked="' + (r.id === rule) + '" title="' + esc(r.d) + '"><span>' + esc(r.name) + (done ? ' <i class="lint-done" title="сцена пройдена этим проходом">✓</i>' : '') + '</span><b>' + n + '</b></button>' + (r.id === rule ? '\u0001' : '');
      }).join('') + '</div></div>');
    html = '';
    if (R) {
      html += '<div class="lint-why"><p><b>Что ищем:</b> ' + esc(R.d) + '.</p><p><b>Почему:</b> ' + esc(R.why) + '</p>' +
        '<p class="lint-ex"><span>было</span>' + esc(R.ex[0]) + '</p><p class="lint-ex is-ok"><span>стало</span>' + esc(R.ex[1]) + '</p></div>';
      if (one) {
        const n = list.length, d = one.words ? Math.round(n * 10000 / one.words) / 10 : 0;
        html += '<p class="lint-dens">' + n + ' ' + plural(n, 'находка', 'находки', 'находок') + ' · ' + String(d).replace('.', ',') + ' на 1000 слов (в сцене ' + one.words + ' ' + plural(one.words, 'слово', 'слова', 'слов') + ')' + (one.hidden ? ' · скрыто как нарочное: ' + one.hidden : '') + '</p>' +
          '<label class="lint-check"><input type="checkbox" data-l="done"' + (isDone(sidOf(one.pg), rule) ? ' checked' : '') + '> сцена пройдена этим проходом</label>';
      }
      if (list.length) html += '<div class="lint-nav"><button type="button" data-l="prev" aria-label="предыдущее">‹</button><span>' + (cur >= 0 ? cur + 1 : 0) + ' из ' + list.length + '</span><button type="button" data-l="next" aria-label="следующее">›</button></div>';
      let k = 0;
      const item = h => {
        const i = k++;
        return '<li' + (i === cur ? ' class="is-cur"' : '') + '><button type="button" class="lint-go" data-l="go" data-i="' + i + '"' + (i === cur ? ' aria-current="true"' : '') + '><span class="lint-snip">' + h.snip + '</span><small>' + esc(h.hint) + (h.who ? ' · ' + esc(h.who.toUpperCase()) : '') + '</small></button>' +
          '<div class="lint-act"><button type="button" data-l="skip" data-i="' + i + '" title="убрать из списка до перезагрузки страницы">пропустить</button><button type="button" data-l="ign" data-i="' + i + '" aria-expanded="' + (menuFor === i) + '" title="больше не показывать: это сделано нарочно">нарочно…</button></div>' +
          (menuFor === i ? '<div class="lint-ign" role="group" aria-label="что считать нарочным">' +
            '<button type="button" data-l="ignk" data-k="p" data-i="' + i + '">только это место</button>' +
            '<button type="button" data-l="ignk" data-k="w" data-i="' + i + '">«' + esc(h.w.length > 24 ? h.w.slice(0, 24) + '…' : h.w) + '» — везде</button>' +
            (h.who ? '<button type="button" data-l="ignk" data-k="c" data-i="' + i + '">у ' + esc(h.who.toUpperCase()) + ' это правило не проверять</button>' : '') +
            '<button type="button" data-l="ignk" data-k="s" data-i="' + i + '">в этой сцене это правило не проверять</button></div>' : '') + '</li>';
      };
      if (scope === 'scene') html += list.length ? '<ol class="lint-list">' + list.map(item).join('') + '</ol>' : '<p class="lint-ok">В этой сцене чисто.</p>';
      else {
        html += '<ol class="lint-scenes">' + sc.map(s => {
          const hs = s.hits.filter(h => h.rule === rule && !skipped.has(h.fp));
          return '<li><button type="button" class="lint-sh" data-l="toscene" data-p="' + s.i + '" title="открыть сцену"><span>' + esc(titleOf(s.pg, s.i)) + (isDone(sidOf(s.pg), rule) ? ' <i class="lint-done">✓</i>' : '') + '</span><b>' + (hs.length || '—') + '</b></button>' +
            (hs.length ? '<ol class="lint-list">' + hs.map(item).join('') + '</ol>' : '') + '</li>';
        }).join('') + '</ol>';
      }
    }
    // подробности прохода — сразу под выбранным проходом, а не в конце панели
    const det = html, gi = R ? groups.indexOf(R.g) : -1;
    html = head + gs.map((x, i) => i === gi && det ? x.replace('\u0001', '<div class="lint-det">' + det + '</div>') : x.replace('\u0001', '')).join('');
    if (one && one.longest && one.longest.n > 300) html += '<p class="lint-ref">Справка: самая длинная реплика в сцене — ' + esc((one.longest.who || '').toUpperCase() || 'без имени') + ', ' + one.longest.n + ' знаков. Это не замечание: длинный монолог бывает приёмом.</p>';
    const c = cfg(), ign = c.ignore || [];
    html += '<details class="lint-own"' + (showDoc ? ' open' : '') + '><summary>свои слова и шпаргалка</summary>' +
      '<p class="lint-note">Своё слово или выражение — в отдельной строке; после « — » можно написать пояснение. Ищутся в проходе «Нейрошлак». Хранятся вместе с произведением.</p>' +
      '<textarea rows="4" data-l="words" placeholder="почти — скажите точно" aria-label="свои слова-штампы">' + esc(own().map(x => x.w + (x.h ? ' — ' + x.h : '')).join('\n')) + '</textarea>' +
      '<label class="lint-doc"><span>документ-шпаргалка (ссылка на Google Документ)</span><input type="url" data-l="docurl" value="' + esc(c.doc || '') + '" placeholder="https://docs.google.com/document/d/…"></label>' +
      '<div class="lint-docrow"><button type="button" data-l="docpull">' + (c.doc ? 'обновить из документа' : 'подтянуть') + '</button><span role="status">' + esc(docMsg || (docWords().length ? 'из документа: ' + docWords().length + ' ' + plural(docWords().length, 'выражение', 'выражения', 'выражений') : '')) + '</span></div>' +
      '<p class="lint-note">В документе каждое выражение — с новой строки: «слово — пояснение» или «слово» в кавычках-ёлочках.</p>' +
      (ign.length ? '<p class="lint-gh">Отмечено как нарочное</p><ul class="lint-ignl">' + ign.map((x, i) => '<li><span>' + esc((RULE[x.r] || { name: x.r }).name) + ': ' + esc(x.k === 'p' ? 'одно место' : x.k === 'w' ? '«' + x.w + '» везде' : x.k === 'c' ? 'у ' + String(x.who).toUpperCase() : 'в одной сцене') + '</span><button type="button" data-l="unign" data-i="' + i + '" aria-label="снова показывать" title="снова показывать">×</button></li>').join('') + '</ul>' : '') +
      '</details>' +
      '<p class="lint-keys">Alt+Enter — следующая находка, Alt+Shift+Enter — предыдущая. Правьте прямо в тексте.</p>';
    panel.innerHTML = html;
    paint();
  }
  function go(i) {
    const list = listNow();
    if (!list.length) return;
    cur = (i + list.length) % list.length;
    const h = list[cur], pg = h.p.closest('.scene-page');
    const show = () => {
      h.p.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      const s = getSelection(); s.removeAllRanges(); s.addRange(h.r.cloneRange());
      menuFor = -1; render();
      const li = panel.querySelector('.lint-list li.is-cur'); if (li) li.scrollIntoView({ block: 'nearest' });
    };
    if (pg && !pg.classList.contains('current') && typeof window.showScene === 'function') { window.showScene(pages().indexOf(pg), 'next'); setTimeout(show, 350); } else show();
  }
  async function pullDoc() {
    const c = cfg(), url = ((panel.querySelector('[data-l=docurl]') || {}).value || c.doc || '').trim();
    if (!/docs\.google\.com\/document\/d\//.test(url)) { docMsg = 'нужна ссылка на Google Документ'; showDoc = true; render(); return; }
    docMsg = 'загружаю…'; showDoc = true; render();
    try {
      const r = window.Board && window.Board.lintDoc ? await window.Board.lintDoc(url) : null;
      if (!r || !r.ok) throw new Error(r && r.error === 'auth' ? 'нужен вход редактора' : (r && r.error) || 'нет ответа');
      const items = [];
      String(r.text || '').split(/\n+/).forEach(line => {
        line = line.replace(/^[\s•·*–—-]+/, '').trim();
        if (!line) return;
        const parts = line.split(/\s+[—–-]\s+/), left = parts[0], hint = parts.slice(1).join(' — ').trim();
        const q = [...left.matchAll(/«([^»]{2,40})»/g)].map(m => m[1]);
        (q.length ? q : left.length <= 40 ? [left.replace(/[«»"]/g, '')] : []).forEach(w => { w = w.trim(); if (w.length >= 2) items.push({ w, h: hint.slice(0, 160) }); });
      });
      setCfg({ doc: url, docWords: items.slice(0, 380) });
      docMsg = 'из документа «' + (r.title || '') + '»: ' + items.length + ' ' + plural(items.length, 'выражение', 'выражения', 'выражений');
    } catch (e) { docMsg = 'не удалось прочитать документ: ' + e.message; }
    render();
  }
  function open() {
    panel.hidden = false; btn.classList.add('is-on'); btn.setAttribute('aria-expanded', 'true');
    render();
    if (window.Board && window.Board.ensure) window.Board.ensure().then(() => { if (!panel.hidden) render(); }).catch(() => {});
    const box = document.getElementById('scene-container');
    if (box && !mo) { mo = new MutationObserver(() => { clearTimeout(t0); t0 = setTimeout(() => { if (!panel.hidden && !panel.contains(document.activeElement)) render(); }, 500); }); mo.observe(box, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class'] }); }
  }
  function close() { panel.hidden = true; btn.classList.remove('is-on'); btn.setAttribute('aria-expanded', 'false'); clear(); if (mo) { mo.disconnect(); mo = null; } }
  btn.addEventListener('click', () => { if (panel.hidden) open(); else close(); });
  panel.addEventListener('click', e => {
    const b = e.target.closest('[data-l]');
    if (!b || b.tagName === 'TEXTAREA' || (b.tagName === 'INPUT' && b.type !== 'checkbox')) return;
    const a = b.dataset.l, list = listNow(), h = list[+b.dataset.i];
    if (a === 'close') close();
    if (a === 'scope') { scope = b.dataset.v; cur = -1; menuFor = -1; render(); }
    if (a === 'rule') { rule = b.dataset.id; cur = -1; menuFor = -1; openG.clear(); render(); }
    if (a === 'gopen') { openG.add(b.dataset.g); render(); }
    if (a === 'next') go(cur + 1);
    if (a === 'prev') go(cur - 1);
    if (a === 'go') go(+b.dataset.i);
    if (a === 'toscene') { if (typeof window.showScene === 'function') window.showScene(+b.dataset.p, 'next'); scope = 'scene'; cur = -1; setTimeout(render, 380); }
    if (a === 'skip' && h) { skipped.add(h.fp); menuFor = -1; render(); }
    if (a === 'ign') { menuFor = menuFor === +b.dataset.i ? -1 : +b.dataset.i; render(); }
    if (a === 'ignk' && h) {
      const k = b.dataset.k, x = { k, r: h.rule };
      if (k === 'p') x.fp = h.fp; if (k === 'w') x.w = norm(h.w); if (k === 'c') x.who = h.who; if (k === 's') x.sid = h.sid;
      setCfg({ ignore: (cfg().ignore || []).concat([x]).slice(-380) });
      menuFor = -1; render();
    }
    if (a === 'unign') { const ign = (cfg().ignore || []).slice(); ign.splice(+b.dataset.i, 1); setCfg({ ignore: ign }); showDoc = true; render(); }
    if (a === 'done') {
      const one = view.scenes[0], key = sidOf(one.pg) + ':' + rule, d = (cfg().done || []).filter(x => x !== key);
      if (b.checked) d.push(key);
      setCfg({ done: d.slice(-390) }); render();
    }
    if (a === 'docpull') pullDoc();
  });
  panel.addEventListener('toggle', e => { if (e.target.matches('.lint-own')) showDoc = e.target.open; }, true);
  panel.addEventListener('change', e => {
    if (e.target.matches('[data-l=words]')) { setCfg({ words: e.target.value.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 380) }); showDoc = true; render(); }
    if (e.target.matches('[data-l=docurl]')) setCfg({ doc: e.target.value.trim() });
  });
  document.addEventListener('keydown', e => {
    if (panel.hidden) return;
    if (e.key === 'Escape' && panel.contains(document.activeElement)) { close(); return; }
    if (e.key === 'Enter' && e.altKey && rule) { e.preventDefault(); e.stopPropagation(); render(); go(e.shiftKey ? cur - 1 : cur + 1); }
  }, true);
  // проходы — инструмент редактора
  new MutationObserver(() => { const ed = document.body.classList.contains('editor-mode'); btn.hidden = !ed; if (!ed && !panel.hidden) close(); })
    .observe(document.body, { attributes: true, attributeFilter: ['class'] });
  btn.hidden = !document.body.classList.contains('editor-mode');
})();
