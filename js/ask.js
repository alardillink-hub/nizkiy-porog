// «Что это было?» — обсудить текст с нейросетью.
// Кнопка стоит в конце сцены и под текстом песни. Меню: выбрать нейросеть (для сценария — ещё и что
// отдать: эту сцену или весь эпизод). Сайт нейросети открывается в новой вкладке, в чат вставлен
// вопрос (каждый раз чуть другими словами) и сам художественный текст — без служебного: без кнопок,
// сносок, пометок автора, карточек песен. Claude, ChatGPT и Grok принимают текст в адресе; DeepSeek и
// Gemini — нет: им текст кладём в буфер обмена и подсказываем вставить. Слишком длинный текст
// (адрес не пролезет) — тоже через буфер. Копия в буфере есть всегда — на всякий случай.
(function () {
  const AIS = [
    { id: 'claude', name: 'Claude', url: 'https://claude.ai/new', q: 'q' },
    { id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/', q: 'q' },
    { id: 'grok', name: 'Grok', url: 'https://grok.com/', q: 'q' },
    { id: 'deepseek', name: 'DeepSeek', url: 'https://chat.deepseek.com/' },
    { id: 'gemini', name: 'Gemini', url: 'https://gemini.google.com/app' }
  ];
  const MAX_URL = 7500; // длиннее адрес сервисы не принимают
  const SCOPE_KEY = 'np-ask-scope';
  const LINE_SEL = '.scene-title, .action-line, .dialogue-line, .name, .plaque';
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

  // ── Вопрос: каждый раз немного другими словами ──
  // кнопку нажимают читатели: просим не оценить текст, а помочь увидеть неочевидное —
  // символы и мотивы, архетипы и мифы, отсылки; несколько прочтений, подробный разбор, догадки о дальнейшем можно
  const Q = {
    open: ['Помоги увидеть, что скрыто в этом тексте', 'Давай разберёмся, что стоит за этим текстом', 'Хочу понять этот текст глубже, чем при первом чтении',
      'Помоги прочитать этот текст внимательнее'],
    script: ['какие здесь неочевидные смыслы, символы и сквозные мотивы', 'какие архетипы и мифологические модели узнаются в героях и ситуациях',
      'на какие мифы, книги, фильмы, философию и культурные коды здесь могут быть отсылки', 'что значат детали, предметы и повторы и с какими символами и мифами они перекликаются'],
    song: ['что стоит за образами и метафорами, какие в них символы', 'какие архетипы и мифологические мотивы здесь слышны',
      'на какие мифы, книги, песни и культурные коды здесь могут быть отсылки'],
    tail: ['Не оценивай текст — помоги его понять. Если прочтений может быть несколько, покажи разные.', 'Без пересказа — сразу к тому, что не лежит на поверхности. Разбери подробно, с разными прочтениями.',
      'Обрати внимание на детали, которые легко пропустить. Можно несколько трактовок — и догадки о том, к чему всё идёт.', 'Разбери подробно: где здесь символ, где архетип, где отсылка. Разные прочтения приветствуются.']
  };
  function question(kind, head) {
    return pick(Q.open) + ': ' + pick(kind === 'song' ? Q.song : Q.script) + '. ' + pick(Q.tail) + (head ? '\n\n' + head : '');
  }

  // ── Текст: только художественный ──
  function workInfo() {
    try {
      const c = JSON.parse(localStorage.getItem('np-catalog') || 'null') || [];
      const w = c.find(x => x.id === (typeof SCOPE_WORK !== 'undefined' ? SCOPE_WORK : 'np'));
      if (w) return { name: w.name, kind: w.kind || '' };
    } catch (e) {}
    return { name: typeof SCOPE_WORK !== 'undefined' && SCOPE_WORK === 'np' ? 'Низкий порог' : '', kind: '' };
  }
  function sceneText(page) {
    const inner = page.querySelector('.scene-inner') || page;
    const c = inner.cloneNode(true);
    c.querySelectorAll('[data-orig]').forEach(n => { n.textContent = n.dataset.orig; }); // «рандомизация» могла подменить буквы
    c.querySelectorAll('.rate-wrap, .bookmark-ribbon, .bm-tag, .sd-mark, .bd-sbtn, .bd-gm, .bd-om, .a-note, .dchip, .dc-pop, .np-song, .insert-wrap, .player, figure, img, video, iframe, audio, canvas, script, style, button').forEach(n => n.remove());
    const lines = [...c.querySelectorAll(LINE_SEL)].filter(el => !el.parentElement.closest(LINE_SEL));
    const out = lines.map(el => {
      const t = el.textContent.replace(/\u200b/g, '').replace(/[ \t]+/g, ' ').trim();
      if (!t) return '';
      if (el.matches('.scene-title')) return t.toUpperCase();
      if (el.matches('.name')) return t.toUpperCase();
      return t;
    });
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  function scriptData(page, scope) {
    const pages = [...document.querySelectorAll('#scene-container .scene-page')].filter(p => !p.classList.contains('is-soon'));
    const w = workInfo();
    const epEl = document.querySelector('#episodes-list .episode-item.active strong');
    const ep = (epEl ? epEl.textContent.trim() : '') || (typeof currentEpisode !== 'undefined' ? 'Эпизод ' + currentEpisode : '');
    const title = (page.querySelector('.scene-title') || {}).textContent || '';
    const head = (w.name ? '«' + w.name + '»' + (w.kind ? ', ' + w.kind : '') + '. ' : '') +
      (scope === 'episode' ? ep + ', целиком.' : ep + (title.trim() ? ', сцена «' + title.trim() + '».' : '.'));
    const body = scope === 'episode' ? pages.map(sceneText).filter(Boolean).join('\n\n\n') : sceneText(page);
    return { kind: 'script', head, body };
  }

  // ── Меню ──
  let pop = null, from = null, getData = null, scopes = null;
  function build() {
    pop = document.createElement('div');
    pop.className = 'ask-pop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Обсудить с нейросетью');
    pop.hidden = true;
    document.body.appendChild(pop);
    pop.addEventListener('click', e => {
      const s = e.target.closest('[data-scope]');
      if (s) { setScope(s.dataset.scope); return; }
      const b = e.target.closest('[data-ai]');
      if (b) go(AIS.find(a => a.id === b.dataset.ai));
    });
    pop.addEventListener('keydown', e => {
      const items = [...pop.querySelectorAll('[data-ai]')];
      const i = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const j = i < 0 ? 0 : (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; items[j].focus(); }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
      if (e.key === 'Tab') { const f = [...pop.querySelectorAll('button')]; if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); } }
    });
    document.addEventListener('pointerdown', e => { if (pop && !pop.hidden && !pop.contains(e.target) && e.target !== from && !(from && from.contains(e.target))) close(); }, true);
    addEventListener('resize', () => { if (pop && !pop.hidden) place(); });
    document.addEventListener('scroll', () => { if (pop && !pop.hidden) place(); }, true);
  }
  function scopeNow() { let s = null; try { s = localStorage.getItem(SCOPE_KEY); } catch (e) {} return scopes && scopes.some(x => x.id === s) ? s : scopes && scopes[0].id; }
  function setScope(id) {
    try { localStorage.setItem(SCOPE_KEY, id); } catch (e) {}
    pop.querySelectorAll('[data-scope]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.scope === id)));
    marks();
  }
  // пометка у нейросети: вставит сама или придётся вставить из буфера
  function marks() {
    const d = getData(scopeNow());
    const ask = question(d.kind, d.head), all = encodeURIComponent(ask + '\n\n' + d.body).length, q = encodeURIComponent(ask).length;
    const key = mac ? '⌘V' : 'Ctrl+V';
    pop.querySelectorAll('[data-ai]').forEach(b => {
      const a = AIS.find(x => x.id === b.dataset.ai);
      const self = a.q && all + a.url.length < MAX_URL, half = a.q && q + a.url.length < MAX_URL;
      b.querySelector('.ask-how').textContent = self ? '' : '+ ' + key;
      b.title = self ? 'Откроется ' + a.name + ' с текстом в поле ввода'
        : half ? 'Откроется ' + a.name + ' с вопросом; текст будет в буфере — вставьте следом'
        : 'Откроется ' + a.name + '; вопрос и текст будут в буфере — вставьте их в поле ввода';
    });
  }
  function open(btn, data, sc) {
    if (!pop) build();
    from = btn; getData = data; scopes = sc || null;
    pop.innerHTML =
      '<p class="ask-h">Обсудить с нейроночкой</p>' +
      (scopes ? '<div class="ask-seg" role="group" aria-label="что обсуждать">' + scopes.map(x => '<button type="button" data-scope="' + x.id + '" aria-pressed="false">' + x.label + '</button>').join('') + '</div>' : '') +
      '<ul class="ask-list">' + AIS.map(a => '<li><button type="button" data-ai="' + a.id + '"><span class="ask-name">' + a.name + '</span><span class="ask-how" aria-hidden="true"></span></button></li>').join('') + '</ul>' +
      '<p class="ask-note">Откроется в новой вкладке. Где стоит ' + (mac ? '⌘V' : 'Ctrl+V') + ', текст будет в буфере — вставьте его в чат.</p>';
    if (scopes) setScope(scopeNow()); else marks();
    pop.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    place();
    requestAnimationFrame(() => { pop.classList.add('is-on'); const f = pop.querySelector('[data-ai]'); if (f) f.focus({ preventScroll: true }); });
  }
  function place() {
    if (!from || !from.isConnected) { close(); return; }
    const r = from.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    let left = r.left + r.width / 2 - w / 2;
    left = Math.max(10, Math.min(left, innerWidth - w - 10));
    // над кнопкой, если помещается; иначе под ней
    let top = r.top - h - 10;
    pop.classList.toggle('is-below', top < 10);
    if (top < 10) top = Math.min(innerHeight - h - 10, r.bottom + 10);
    pop.style.left = left + 'px'; pop.style.top = top + 'px';
  }
  function close(refocus) {
    if (!pop || pop.hidden) return;
    pop.classList.remove('is-on');
    pop.hidden = true;
    if (from) { from.setAttribute('aria-expanded', 'false'); if (refocus) from.focus({ preventScroll: true }); }
  }
  function copy(text) {
    const fallback = () => {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch (e) {}
      ta.remove();
    };
    try { if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).catch(fallback); else fallback(); } catch (e) { fallback(); }
  }
  function go(ai) {
    const d = getData(scopeNow());
    if (!d || !d.body) { toast('Здесь пока нет текста, который можно обсудить.'); close(true); return; }
    const ask = question(d.kind, d.head), text = ask + '\n\n' + d.body;
    const fits = s => ai.q && encodeURIComponent(s).length + ai.url.length < MAX_URL;
    let url = ai.url, how;
    if (fits(text)) { url += '?' + ai.q + '=' + encodeURIComponent(text); how = 'all'; copy(text); }
    // текст длинный — вопрос всё равно встаёт в чат сам, а текст ждёт в буфере, вставить следом
    else if (fits(ask)) { url += '?' + ai.q + '=' + encodeURIComponent(ask + '\n\n'); how = 'ask'; copy(d.body); }
    else { how = 'none'; copy(text); }
    window.open(url, '_blank', 'noopener');
    close(true);
    const key = mac ? '⌘V' : 'Ctrl+V';
    if (how === 'ask') toast('Вопрос уже в чате ' + ai.name + ', а текст в буфере — вставьте его следом: ' + key + '.');
    else if (how === 'none') toast('Текст скопирован. В ' + ai.name + ' вставьте его в поле ввода: ' + key + '.');
  }
  function toast(t) { if (window.DraftUI) DraftUI.toast(t, null); }

  // ── Кнопки ──
  // Сцена: кнопка в конце каждой сцены (в .rate-wrap — его сайт рисует сам и в текст не сохраняет).
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('.np-ask-btn');
    if (!b) return;
    e.preventDefault();
    if (pop && !pop.hidden && from === b) { close(true); return; }
    if (b.dataset.ask === 'song') { if (window.Music && Music.askData) open(b, () => Music.askData(), null); return; }
    const page = b.closest('.scene-page');
    if (!page) return;
    open(b, scope => scriptData(page, scope), [{ id: 'scene', label: 'эта сцена' }, { id: 'episode', label: 'весь эпизод' }]);
  });

  window.NPAsk = { open, close, _sceneText: sceneText, _question: question, AIS };
})();
