// Кто сейчас на сайте. Каждая вкладка изредка сообщает, где читает (сцена, строка, открытая сноска).
// Редактор видит лица в верхней панели, список с местами и может «смотреть глазами» читателя:
// его экран повторяет эпизод, сцену, прокрутку и сноску того, за кем он следит.

(function () {
  const LINES = '.scene-title, .action-line, .dialogue-line, .name, .plaque, .scene-label, .block > div';
  const BEAT = 25000, BEAT_WATCHED = 2500, LIST_EVERY = 6000, LIST_FOLLOW = 2500;
  const COLORS = ['#c9a227', '#6fa8a0', '#b07aa1', '#7f9cc9', '#c9785a', '#8fb070', '#a58fd0', '#d08f9b'];

  const sid = (() => {
    try {
      let s = sessionStorage.getItem('np-sid');
      if (!s) { s = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); sessionStorage.setItem('np-sid', s); }
      return s;
    } catch (e) { return 'x' + Math.random().toString(36).slice(2, 12); }
  })();

  const isEd = () => document.body.classList.contains('editor-mode') && typeof hasToken === 'function' && hasToken();
  const curPage = () => document.querySelectorAll('#scene-container > .scene-page')[currentScene];

  // ── Что вижу я ───────────────────────────────────────────

  let lastInput = Date.now();
  ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach(t => document.addEventListener(t, () => { lastInput = Date.now(); }, { capture: true, passive: true }));

  function device() {
    const coarse = matchMedia('(pointer: coarse)').matches;
    if (!coarse) return 'computer';
    return Math.min(screen.width, screen.height) < 600 ? 'phone' : 'tablet';
  }

  function anchor(page) {
    const pr = page.getBoundingClientRect();
    const y = pr.top + 70;
    const lines = [...page.querySelectorAll(LINES)];
    for (let i = 0; i < lines.length; i++) {
      const r = lines[i].getBoundingClientRect();
      if (r.height && r.bottom > y) return { line: i, lineOff: Math.max(0, Math.min(1, (y - r.top) / r.height)) };
    }
    return { line: Math.max(0, lines.length - 1), lineOff: 0 };
  }

  // «не показывать меня другим»: автор всё равно видит всех
  const HIDE_KEY = 'np-presence-hidden';
  const hiddenMe = () => { try { return localStorage.getItem(HIDE_KEY) === '1'; } catch (e) { return false; } };
  const gateOn = () => { const g = document.getElementById('gate'); return !!g && !g.hidden && getComputedStyle(g).display !== 'none'; };
  const worksOn = () => { const w = document.getElementById('works-screen'); return !!w && !w.hidden; };
  const workName = id => { try { const w = window.Works && Works.find(id); return w ? w.name : ''; } catch (e) { return ''; } };
  function myState() {
    const base = { hidden: hiddenMe(), name: getReaderId(), work: SCOPE_WORK, idle: document.hidden || Date.now() - lastInput > 180000, device: device(), screen: innerWidth + '×' + innerHeight };
    // музыка, экран произведений, заставка — без сцен
    if (document.documentElement.classList.contains('music-mode') && window.Music) return Object.assign(base, { scope: SCOPE }, Music.where() || {});
    if (worksOn()) return Object.assign(base, { kind: 'home', work: '', label: 'выбирает произведение' });
    if (gateOn()) return Object.assign(base, { kind: 'gate', label: 'на заставке «' + (workName('np') || 'Низкий порог') + '»' });
    const page = curPage();
    const st = {
      kind: 'text', work: SCOPE_WORK, label: [workName(SCOPE_WORK), episodeName(currentEpisode)].filter(Boolean).join(' · '),
      name: getReaderId(), scope: SCOPE, ep: currentEpisode, epName: episodeName(currentEpisode),
      scene: currentScene, scenes: document.querySelectorAll('#scene-container > .scene-page').length,
      idle: document.hidden || Date.now() - lastInput > 180000, device: device(), screen: innerWidth + '×' + innerHeight
    };
    if (page) {
      st.sceneTitle = (page.querySelector('.scene-title')?.textContent || (scenes[currentScene] && scenes[currentScene].title) || '').replace(/\s+/g, ' ').trim();
      st.label += ' · ' + (st.sceneTitle || 'сцена ' + (currentScene + 1));
      Object.assign(st, anchor(page));
      const max = page.scrollHeight - page.clientHeight;
      st.progress = max > 0 ? Math.round(page.scrollTop / max * 100) / 100 : 1;
    }
    const np = document.getElementById('note-panel');
    if (np && np.classList.contains('open') && np._span && np._span.isConnected && page) {
      st.note = { word: np._span.textContent.replace(/\s+/g, ' ').trim(), k: [...page.querySelectorAll('.footnote, .technique')].indexOf(np._span) };
    }
    Object.assign(st, { name: base.name, idle: base.idle, device: base.device, screen: base.screen, hidden: base.hidden });
    if (document.getElementById('rate-plaque')?.style.display === 'block') st.panel = 'rate';
    else if (document.getElementById('menu')?.classList.contains('open')) st.panel = 'menu';
    else if (document.getElementById('scenes-panel')?.classList.contains('open')) st.panel = 'scenes';
    return st;
  }

  // ── Отметки ──────────────────────────────────────────────

  let started = false, watched = false, beatT = 0, sending = false, lastSig = '';
  let following = null; // sid того, чьими глазами смотрим

  function body(extra) {
    const b = { action: 'here', sid, state: myState(), key: getReaderKey() };
    if (hasToken()) b.token = getToken();
    return Object.assign(b, extra || {});
  }

  async function beat(extra) {
    if (!started || sending) return null;
    sending = true;
    clearTimeout(beatT);
    let r = null;
    // читатель с каждой отметкой узнаёт, кто ещё читает это произведение; на главной — сколько где
    if (!isEd()) extra = Object.assign({ list: !worksOn() && !gateOn(), counts: worksOn() }, extra || {});
    else if (worksOn()) extra = Object.assign({ counts: true }, extra || {});
    try {
      lastSent = Date.now();
      r = await apiPost(body(extra));
      if (r && r.ok) watched = !!r.watched;
      if (r && r.ok && r.counts && window.Works && Works.setLive) Works.setLive(r.counts);
      if (r && r.ok && !isEd() && Array.isArray(r.people)) gotPeople(r.people);
      else if (r && r.ok && !isEd() && (worksOn() || gateOn())) gotPeople([]);
    } catch (e) {}
    sending = false;
    schedule();
    return r;
  }
  function schedule() {
    clearTimeout(beatT);
    if (isEd()) return; // редактор шлёт отметку вместе с запросом списка
    beatT = setTimeout(() => beat(), watched ? BEAT_WATCHED : !pop.hidden ? 8000 : BEAT);
  }
  // смена места — отметка вскоре; за читателем следят — ещё и прокрутка
  let soonT = 0;
  function soon(ms) { clearTimeout(soonT); soonT = setTimeout(() => { if (!isEd()) beat(); }, ms); }
  // место поменялось — отметка вскоре; прокрутка считается десятыми долями сцены,
  // а если за читателем следят — каждой строкой
  let lastSent = 0;
  function changed() {
    if (!started || isEd()) return;
    const st = myState();
    const sig = [st.ep, st.scene, st.note && st.note.k, st.panel, st.idle, watched ? st.line : Math.round((st.progress || 0) * 10)].join('|');
    if (sig === lastSig) return;
    const big = lastSig.split('|').slice(0, 5).join('|') !== sig.split('|').slice(0, 5).join('|');
    lastSig = sig;
    const wait = big || watched ? 1200 : Math.max(1200, 8000 - (Date.now() - lastSent));
    soon(wait);
  }
  setInterval(changed, 1000);
  document.addEventListener('visibilitychange', () => { if (started && !isEd()) beat(); });
  window.addEventListener('pagehide', () => {
    if (!started) return;
    try { navigator.sendBeacon(API_URL, new Blob([JSON.stringify(body({ bye: true }))], { type: 'text/plain;charset=utf-8' })); } catch (e) {}
  });

  // отмечается каждый посетитель — и на главной, и на заставке, и в музыке
  setTimeout(() => { started = true; beat(); }, 1500);

  // ── Список для редактора ─────────────────────────────────

  let people = [], listT = 0;
  async function poll() {
    clearTimeout(listT);
    if (!started || !isEd()) return;
    const r = await beat({ list: true, watch: following || undefined });
    if (r && r.ok && Array.isArray(r.people)) gotPeople(r.people);
    listT = setTimeout(poll, following ? LIST_FOLLOW : LIST_EVERY);
  }
  function gotPeople(list) {
    list.forEach(p => { if (p.age > 70) p.idle = true; }); // давно молчит — вкладка в фоне или ушёл
    people = list.sort((a, b) => (a.idle - b.idle) || a.age - b.age);
    renderStack(); renderPop(); markScenes();
    if (following) applyFollow();
  }

  const hash = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
  const colorOf = p => COLORS[hash(p.name || p.sid) % COLORS.length];
  const nameOf = p => readerLabel(p.name || 'anon_' + p.sid).name;
  const isGuest = p => readerLabel(p.name).guest;
  const initials = p => nameOf(p).trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  const plural = (n, a, b, c) => n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? b : c;
  const ago = s => s < 20 ? 'сейчас' : s < 60 ? s + ' с назад' : Math.round(s / 60) + ' мин назад';
  const DEV = { phone: 'телефон', tablet: 'планшет', computer: 'компьютер' };

  function scopeLabel(scope) {
    if (scope === SCOPE) return '';
    try {
      const [w, r] = String(scope).split('/');
      const works = JSON.parse(localStorage.getItem('np-catalog') || '[]');
      const wk = works.find(x => x.id === w);
      const rd = wk && wk.reds.find(x => x.id === r);
      return (wk ? wk.name : w) + (rd ? ' · ' + rd.name : '');
    } catch (e) { return scope; }
  }

  function where(p) {
    if (p.kind && p.kind !== 'text') return p.label || '';
    const other = scopeLabel(p.scope);
    if (other) return 'в другой редакции: ' + other;
    const sc = p.sceneTitle || 'сцена ' + (p.scene + 1);
    return (p.epName || 'Эпизод ' + p.ep) + ' · ' + sc;
  }
  function doing(p) {
    if (p.idle) return 'отошёл · ' + ago(p.age);
    if (p.kind === 'home') return 'на главной';
    if (p.kind === 'gate') return 'вводит пароль';
    if (p.kind === 'music') return /слушает/.test(p.label || '') ? 'слушает' : 'смотрит альбомы';
    if (p.note) return 'читает сноску «' + p.note.word + '»';
    if (p.panel === 'rate') return 'оценивает сцену';
    if (p.panel === 'menu') return 'выбирает эпизод';
    if (p.panel === 'scenes') return 'листает список сцен';
    if (p.editor) return 'в редакторе';
    return 'читает · сцена ' + (p.scene + 1) + (p.scenes ? ' из ' + p.scenes : '');
  }

  function avatar(p, size) {
    const a = document.createElement('span');
    a.className = 'pr-av' + (p.idle ? ' is-idle' : '') + (following === p.sid ? ' is-followed' : '');
    a.style.setProperty('--c', colorOf(p));
    if (size) a.style.setProperty('--s', size + 'px');
    a.textContent = initials(p);
    a.setAttribute('aria-hidden', 'true');
    return a;
  }

  // лица в верхней панели
  const group = document.getElementById('editor-group');
  const stack = document.createElement('button');
  stack.type = 'button';
  stack.id = 'pr-stack';
  stack.hidden = true;
  stack.setAttribute('aria-haspopup', 'dialog');
  stack.setAttribute('aria-expanded', 'false');
  if (group) group.insertBefore(stack, group.firstChild);

  const pop = document.createElement('div');
  pop.id = 'pr-pop';
  pop.hidden = true;
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Кто сейчас на сайте');
  document.body.appendChild(pop);

  function renderStack() {
    const ed = isEd();
    // читателю лица видны, только когда кроме него кто-то есть (или он сам скрылся — чтобы мог вернуться)
    const show = ed || people.length > 0 || hiddenMe() || !pop.hidden;
    stack.hidden = !show || (!ed && (worksOn() || gateOn()));
    if (stack.hidden) return;
    stack.innerHTML = '';
    const active = people.filter(p => !p.idle).length;
    stack.setAttribute('aria-label', people.length ? 'на сайте: ' + people.length + (active < people.length ? ', активны ' + active : '') : 'на сайте никого, кроме вас');
    if (!people.length) {
      const e = document.createElement('span'); e.className = 'pr-none'; e.textContent = ed ? 'никого' : 'вы скрыты';
      stack.appendChild(e);
      return;
    }
    people.slice(0, 4).forEach(p => stack.appendChild(avatar(p)));
    if (people.length > 4) { const m = document.createElement('span'); m.className = 'pr-av pr-more'; m.textContent = '+' + (people.length - 4); stack.appendChild(m); }
  }

  function renderPop() {
    if (pop.hidden) return;
    if (!isEd()) { renderReaderPop(); return; }
    pop.innerHTML = '';
    const h = document.createElement('div'); h.className = 'pr-pop-head';
    h.textContent = people.length ? 'Сейчас на сайте · ' + people.length : 'Сейчас на сайте только вы';
    pop.appendChild(h);
    if (!people.length) {
      const p = document.createElement('p'); p.className = 'pr-empty';
      p.textContent = 'Когда кто-нибудь откроет текст, он появится здесь — с эпизодом и сценой, которую читает.';
      pop.appendChild(p);
    }
    people.forEach(p => {
      const row = document.createElement('div');
      row.className = 'pr-row' + (p.idle ? ' is-idle' : '') + (following === p.sid ? ' is-followed' : '');
      row.appendChild(avatar(p, 32));
      const t = document.createElement('div'); t.className = 'pr-row-text';
      const n = document.createElement('div'); n.className = 'pr-name' + (isGuest(p) ? ' is-guest' : ''); n.textContent = nameOf(p) + (p.editor ? ' · редактор' : '');
      const w = document.createElement('div'); w.className = 'pr-where'; w.textContent = where(p); w.title = where(p);
      const d = document.createElement('div'); d.className = 'pr-doing'; d.textContent = doing(p) + ' · ' + (DEV[p.device] || '');
      t.append(n, w);
      const isText = !p.kind || p.kind === 'text';
      if (isText && !scopeLabel(p.scope)) {
        const bar = document.createElement('div'); bar.className = 'pr-bar';
        bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', 'прочитано ' + Math.round(p.progress * 100) + '% сцены');
        const f = document.createElement('span'); f.style.width = Math.round(p.progress * 100) + '%'; f.style.background = colorOf(p);
        bar.appendChild(f); t.appendChild(bar);
      }
      t.appendChild(d);
      row.appendChild(t);
      const b = document.createElement('button'); b.type = 'button'; b.className = 'np-btn np-btn--small pr-watch';
      if (following === p.sid) { b.textContent = 'перестать'; b.addEventListener('click', stopFollow); }
      else if (p.kind === 'home' || p.kind === 'gate') b.hidden = true;
      else if (p.kind === 'music' && p.work !== SCOPE_WORK) {
        b.textContent = 'открыть'; b.title = 'перейти к этому произведению';
        b.addEventListener('click', () => { location.href = location.pathname + '?w=' + encodeURIComponent(p.work); });
      }
      else if (isText && (scopeLabel(p.scope) || worksOn() || gateOn() || document.documentElement.classList.contains('music-mode'))) {
        b.textContent = 'открыть';
        b.title = 'перейти в ту редакцию';
        b.addEventListener('click', () => {
          const [wk, rd] = String(p.scope).split('/');
          location.href = location.pathname + '?w=' + encodeURIComponent(wk) + '&r=' + encodeURIComponent(rd);
        });
      } else { b.textContent = 'смотреть'; b.addEventListener('click', () => follow(p.sid)); }
      row.appendChild(b);
      pop.appendChild(row);
    });
  }

  // список для читателя: кто ещё здесь и где читает; без слежения и подробностей
  function renderReaderPop() {
    pop.innerHTML = '';
    const h = document.createElement('div'); h.className = 'pr-pop-head';
    h.textContent = people.length ? 'Сейчас читают «' + (workName(SCOPE_WORK) || 'это') + '» · ' + people.length : 'Кроме вас, сейчас никого';
    pop.appendChild(h);
    people.forEach(p => {
      const row = document.createElement('div');
      row.className = 'pr-row' + (p.idle ? ' is-idle' : '');
      row.appendChild(avatar(p, 32));
      const t = document.createElement('div'); t.className = 'pr-row-text';
      const n = document.createElement('div'); n.className = 'pr-name' + (isGuest(p) ? ' is-guest' : ''); n.textContent = nameOf(p);
      const w = document.createElement('div'); w.className = 'pr-where';
      const wt = p.kind === 'music' ? String(p.label || '').replace(/^[^·]*·\s*/, '') : [p.epName, p.sceneTitle].filter(Boolean).join(' · ');
      w.textContent = wt; w.title = wt;
      t.append(n, w);
      if (p.idle) { const d = document.createElement('div'); d.className = 'pr-doing'; d.textContent = 'отошёл'; t.appendChild(d); }
      row.appendChild(t);
      pop.appendChild(row);
    });
    const lab = document.createElement('label'); lab.className = 'pr-hide';
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = hiddenMe();
    cb.addEventListener('change', () => {
      try { localStorage.setItem(HIDE_KEY, cb.checked ? '1' : '0'); } catch (e) {}
      beat();
      renderStack();
    });
    const tx = document.createElement('span');
    tx.innerHTML = 'не показывать меня другим читателям<small>автор сайта видит всех</small>';
    lab.append(cb, tx);
    pop.appendChild(lab);
  }

  function openPop() {
    pop.hidden = false;
    stack.setAttribute('aria-expanded', 'true');
    const r = (group || stack).getBoundingClientRect(); // под всей панелью, по её правому краю
    pop.style.top = Math.round(r.bottom + 8) + 'px';
    pop.style.right = Math.max(8, Math.round(innerWidth - r.right)) + 'px';
    renderPop();
    if (isEd()) poll(); else beat();
  }
  function closePop() { pop.hidden = true; stack.setAttribute('aria-expanded', 'false'); }
  stack.addEventListener('click', () => (pop.hidden ? openPop() : closePop()));
  document.addEventListener('pointerdown', e => { if (!pop.hidden && !pop.contains(e.target) && !stack.contains(e.target)) closePop(); }, true);

  // кружки у сцен и эпизодов в боковых списках
  function markScenes() {
    document.querySelectorAll('.pr-dots').forEach(d => d.remove());
    const here = people.filter(p => p.scope === SCOPE && !p.idle);
    document.querySelectorAll('#scenes-list .scene-item').forEach(item => {
      const at = here.filter(p => p.ep === currentEpisode && p.scene === +item.dataset.idx);
      if (at.length) item.appendChild(dots(at));
    });
    document.querySelectorAll('#episodes-list .episode-item').forEach(item => {
      const at = here.filter(p => p.ep === +item.dataset.ep);
      if (at.length) item.appendChild(dots(at));
    });
  }
  function dots(arr) {
    const d = document.createElement('span'); d.className = 'pr-dots';
    d.setAttribute('aria-label', 'здесь: ' + arr.map(nameOf).join(', '));
    d.title = arr.map(nameOf).join(', ');
    arr.slice(0, 3).forEach(p => d.appendChild(avatar(p, 18)));
    return d;
  }

  // ── Смотреть глазами ─────────────────────────────────────

  const frame = document.createElement('div'); frame.id = 'pr-frame'; frame.hidden = true;
  const pill = document.createElement('div'); pill.id = 'pr-pill'; pill.hidden = true; pill.setAttribute('role', 'status');
  document.body.append(frame, pill);
  let applying = false, appliedNote = null, lastApply = '';

  function follow(id) {
    following = id; lastApply = ''; appliedNote = null;
    closePop();
    document.body.classList.add('pr-following');
    frame.hidden = false; pill.hidden = false;
    applyFollow();
    poll();
  }
  function stopFollow() {
    if (!following) return;
    following = null;
    document.body.classList.remove('pr-following');
    frame.hidden = true; pill.hidden = true;
    if (appliedNote && window.Notes) Notes.closeReader();
    appliedNote = null;
    renderStack(); renderPop();
  }

  function renderPill(p, note) {
    pill.innerHTML = '';
    if (!p) {
      pill.append('Читатель ушёл с сайта');
      const b = document.createElement('button'); b.type = 'button'; b.className = 'pr-pill-stop'; b.textContent = 'закрыть';
      b.addEventListener('click', stopFollow); pill.appendChild(b);
      return;
    }
    pill.style.setProperty('--c', colorOf(p));
    frame.style.setProperty('--c', colorOf(p));
    pill.appendChild(avatar(p, 22));
    const t = document.createElement('span'); t.className = 'pr-pill-text';
    const n = document.createElement('b'); n.textContent = nameOf(p); if (isGuest(p)) n.className = 'is-guest';
    t.append(n, ' · ' + (note || doing(p)));
    pill.appendChild(t);
    const b = document.createElement('button'); b.type = 'button'; b.className = 'pr-pill-stop'; b.textContent = 'перестать';
    b.addEventListener('click', stopFollow);
    pill.appendChild(b);
  }

  async function applyFollow() {
    const p = people.find(x => x.sid === following);
    if (!p) { renderPill(null); return; }
    frame.classList.toggle('is-idle', !!p.idle);
    if (p.kind === 'music' && p.work === SCOPE_WORK && window.Music) {
      renderPill(p, where(p));
      const sig = p.album + '|' + p.track;
      if (sig !== lastApply) { lastApply = sig; Music.go(p.album, p.track); }
      return;
    }
    if ((p.kind && p.kind !== 'text') || scopeLabel(p.scope)) { renderPill(p, where(p)); return; }
    renderPill(p);
    const sig = [p.ep, p.scene, p.line, p.lineOff.toFixed(2), p.note && p.note.k].join('|');
    if (sig === lastApply || applying) return;
    lastApply = sig;
    applying = true;
    try {
      if (p.ep !== currentEpisode) {
        document.querySelectorAll('.episode-item').forEach(n => n.classList.toggle('active', +n.dataset.ep === p.ep));
        await loadEpisode(p.ep);
      }
      if (p.ep === currentEpisode && p.scene !== currentScene) {
        showScene(p.scene, p.scene > currentScene ? 'next' : 'prev');
        await new Promise(r => setTimeout(r, 450));
      }
      const page = curPage();
      if (page) {
        const lines = [...page.querySelectorAll(LINES)];
        const el = lines[Math.min(p.line, lines.length - 1)];
        if (el) {
          const pr = page.getBoundingClientRect(), r = el.getBoundingClientRect();
          const top = page.scrollTop + (r.top - pr.top) + p.lineOff * r.height - 70;
          programmatic = Date.now();
          page.scrollTo({ top: Math.max(0, top), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        }
        // сноска, которую он открыл, открывается и здесь
        const key = p.note ? p.note.k + ':' + p.note.word : null;
        if (key !== appliedNote && window.Notes) {
          if (p.note) {
            const span = page.querySelectorAll('.footnote, .technique')[p.note.k];
            if (span) { Notes.openReader(span); span.classList.remove('fi-flash'); void span.offsetWidth; span.classList.add('fi-flash'); }
          } else if (appliedNote) Notes.closeReader();
          appliedNote = key;
        }
      }
    } finally { applying = false; }
  }

  // своя прокрутка или переход — выходим из слежения, как в Miro
  let programmatic = 0;
  const userMove = (e) => {
    if (!following || Date.now() - programmatic < 900) return;
    if (e.type === 'keydown' && !['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Home', 'End', ' ', 'Escape'].includes(e.key)) return;
    if (e.target && e.target.closest && e.target.closest('#pr-pill, #pr-pop')) return;
    stopFollow();
  };
  ['wheel', 'touchmove', 'keydown'].forEach(t => document.addEventListener(t, userMove, { capture: true, passive: true }));
  document.addEventListener('click', e => { if (following && e.target.closest && e.target.closest('.scene-item, .episode-item, .nav-arrows, #prev-scene, #next-scene')) stopFollow(); }, true);

  // ── Вход и выход из редактора ────────────────────────────

  let wasEd = null;
  const sync = () => {
    const on = isEd();
    if (on === wasEd) return;
    wasEd = on;
    renderStack();
    if (on) { clearTimeout(beatT); setTimeout(poll, 300); }
    else { clearTimeout(listT); stopFollow(); closePop(); people = []; renderStack(); markScenes(); schedule(); }
  };
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  sync();
  // списки сцен и эпизодов перерисовываются — кружки возвращаются
  ['populateScenesList', 'showScene'].forEach(name => {
    const f = window[name];
    if (typeof f === 'function') window[name] = function () { const r = f.apply(this, arguments); setTimeout(markScenes, 0); return r; };
  });

  window.Presence = { sid, follow, stopFollow, people: () => people, poll };
})();
