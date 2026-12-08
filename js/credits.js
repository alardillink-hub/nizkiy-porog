// ── Сцена «Титры» ────────────────────────────────────────
// Сцена с заголовком «ТИТРЫ» при чтении становится одним экраном: по нему, как в кино,
// снизу вверх ползут титры. Колёсико прокручивает их вперёд или назад, потом они
// плавно возвращаются к обычной скорости. Поверх титров идёт игра в узком поле по центру:
//   • фигуры тетриса (← → двигать, ↑ повернуть, ↓ быстрее, пробел — уронить); полные ряды
//     стираются как на NES; стопка до верха проваливается вниз;
//   • удар фигуры о пол трясёт камеру и поднимает пыль;
//   • кроме фигур падают грузы: светящийся доллар и чёрная дыра — она при ударе
//     затягивает в точку соседние кубики;
//   • кораблик внизу: левая кнопка — выстрел; середину фигуры пули выбивают, от крайних
//     кубиков рикошетят, как от брони, и фигура проворачивается от удара;
//   • правая кнопка — у края поля появляется волк с корзинкой и ловит груз у этого края.
// Всё крупными пикселями, через фильтр старого кинескопа.
// В редакторе сцена остаётся обычной страницей, чтобы её можно было править.
(function () {
  const PLACEHOLDER = [
    ['h', 'НИЗКИЙ ПОРОГ'], ['s', 'Эпизод второй'], ['gap'],
    ['r', 'Автор сценария'], ['n', '—'], ['gap'],
    ['r', 'В ролях'], ['n', 'Глеб — …'], ['n', 'Антон — …'], ['n', 'Люся — …'], ['n', 'Денис — …'],
    ['n', 'Михалыч_Волс — …'], ['n', 'Тихон Семёныч — …'], ['gap'],
    ['r', 'Музыка'], ['n', '—'], ['gap'],
    ['r', 'Художник-постановщик'], ['n', '—'], ['gap'],
    ['r', 'Монтаж'], ['n', '—'], ['gap'], ['gap'],
    ['s', 'Текст титров появится позже.'],
  ];
  const isCreditsPage = page => {
    const h = page && page.querySelector('.scene-title');
    return !!(page && (page.querySelector('.scene-inner.credits') || (h && /^\s*титры\.?\s*$/i.test(h.textContent))));
  };

  let root = null, canvas = null, ctx = null, roll = null, active = false, raf = 0, last = 0;

  // ── титры ──
  const BASE_SPEED = 34;
  let offset = 0, extra = 0, rollH = 0;

  // ── поле ──
  const PIECES = {
    I: [[0, 1], [1, 1], [2, 1], [3, 1]], O: [[1, 0], [2, 0], [1, 1], [2, 1]], T: [[0, 1], [1, 1], [2, 1], [1, 0]],
    S: [[1, 0], [2, 0], [0, 1], [1, 1]], Z: [[0, 0], [1, 0], [1, 1], [2, 1]], J: [[0, 0], [0, 1], [1, 1], [2, 1]], L: [[2, 0], [0, 1], [1, 1], [2, 1]],
  };
  // фигуры — без цвета, серые и темнее, чтобы не спорить с текстом; оттенки чуть различаются
  const COLORS = { I: '#4a4d53', O: '#44464b', T: '#4e5056', S: '#47494e', Z: '#414247', J: '#505258', L: '#484a4f' };
  const KEYS = Object.keys(PIECES);
  // Чудны́е фигуры: со временем к тетрамино примешиваются всё более нелепые формы из тех же кубиков.
  // at — с какой секунды игры фигура может выпасть; дальше её доля плавно растёт ~25 с.
  // Рисунок: # — кубик, строки сверху вниз.
  const WEIRD = [
    { k: 'U', at: 20, rows: ['#.#', '###'] },
    { k: 'X', at: 40, rows: ['.#.', '###', '.#.'] },
    { k: 'W', at: 62, rows: ['#..', '##.', '.##'] },
    { k: 'R', at: 85, rows: ['###', '#.#', '###'] },          // рамка с дыркой
    { k: 'F', at: 110, rows: ['#.#.#', '#####'] },            // вилы
    { k: 'Y', at: 138, rows: ['#...', '##..', '.##.', '..##', '...#'] }, // лестница
    { k: 'M', at: 165, rows: ['#...#', '.###.', '#####', '#.#.#'] },     // каракатица
  ];
  WEIRD.forEach((w, i) => {
    PIECES[w.k] = [];
    w.rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch === '#') PIECES[w.k].push([x, y]); }));
    COLORS[w.k] = ['#4b4e54', '#46484e', '#4e4f56', '#45464c', '#4c4e53', '#494a50', '#4d4e54'][i];
  });
  // Разгон: за три минуты падение ускоряется с FALL до FALL_MAX, а доля чудны́х фигур растёт до WEIRD_MAX.
  const RAMP = 180, FALL_MAX = 0.24, WEIRD_MAX = 0.7;
  let gameT = 0; // секунды игры; при обвале стопки откатывается на 45 с назад
  const ramp = () => { const q = Math.min(1, gameT / RAMP); return q * q * (3 - 2 * q); };
  const fallInterval = () => FALL - (FALL - FALL_MAX) * ramp();
  function pickKey() {
    const open = WEIRD.filter(w => gameT >= w.at);
    const share = open.length ? WEIRD_MAX * Math.min(1, (gameT - WEIRD[0].at) / (RAMP - WEIRD[0].at)) : 0;
    if (Math.random() < share) {
      // свежие фигуры набирают вес постепенно, старые — полный вес
      const ws = open.map(w => Math.min(1, 0.15 + (gameT - w.at) / 25));
      let r = Math.random() * ws.reduce((a, b) => a + b, 0);
      for (let i = 0; i < open.length; i++) { r -= ws[i]; if (r <= 0) return open[i].k; }
      return open[open.length - 1].k;
    }
    return KEYS[Math.random() * KEYS.length | 0];
  }
  // грузы: доллар (2×3 клетки) и чёрная дыра (шар 3×3 без углов)
  const DOLLAR_CELLS = [[0, 0], [0, 1]]; // 1×2 клетки
  const HOLE_CELLS = [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]];
  let C = 24, cols = 16, rows = 30, fx0 = 0, board = [], piece = null, fallT = 0, lockT = 0, falling = [];
  let clearing = null, areT = 0;
  let shipX = 0, shipTX = 0, bullets = [], sparks = [], fireHeld = false, fireT = 0;
  let wolf = null, sucks = [], rings = [], shake = 0, shakeT = 0, clock = 0;
  // наезд: три пойманных доллара → фургон «ФинансДругъ», волк выбывает до следующей зачистки стакана
  let dollarsCaught = 0, raid = null, wolfOut = false, junk = null, voice = null;
  // бездействие игрока: волк иногда выходит и подгоняет; бабочка — через ~10 с
  let lastShip = -99; // когда игрок последний раз двигал кораблик или стрелял
  let lastAct = 0, firstHint = false, nextHint = 0, spawned = 0, fly = null;
  // Очки:
  //   тетрис — как на NES (нулевой уровень): 1 ряд 40, 2 — 100, 3 — 300, 4 («тетрис») — 1200;
  //            ↓ (ускорить) — 1 за каждый ряд, пробел (уронить) — 2 за ряд;
  //   стрельба — выбитый кубик 10, добил фигуру целиком — ещё 50;
  //   волк — доллар 150, обычная фигура 5 за кубик, чёрная дыра 50 (спас стопку);
  //   чёрная дыра — 5 за каждый затянутый кубик (расчистила место).
  //   Доллар, упавший на пол или сбитый, очков не даёт. Каждое начисление всплывает «+N».
  const HI_KEY = 'np-credits-hi';
  let score = 0, lines = 0, hi = 0;
  try { hi = +localStorage.getItem(HI_KEY) || 0; } catch (e) {}
  let pops = [];
  function addScore(n, x, y) {
    if (!n) return;
    score += n;
    if (score > hi) { hi = score; try { localStorage.setItem(HI_KEY, String(hi)); } catch (e) {} }
    if (x !== undefined && n >= 5) pops.push({ x, y, text: '+' + n, t: 0 });
  }
  // подсказки по управлению: по одной, по поводу, каждая — один раз за заход
  const used = { move: false, rotate: false, drop: false, fire: false, wheel: false, wolf: false };
  let hintNow = null, hintsShown = {}, hintQueue = [], hintGap = 0;
  function hint(key, text) {
    if (hintsShown[key] || hintQueue.some(h => h.key === key) || (hintNow && hintNow.key === key)) return;
    hintQueue.push({ key, text });
  }
  const FALL = 0.62;
  const REDUCE = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ── звук: синтез в духе 8-битных приставок и электронных игрушек ──
  const SOUND_KEY = 'np-credits-sound';
  let actx = null, master = null, meter = null, muted = false;
  try { muted = localStorage.getItem(SOUND_KEY) === 'off'; } catch (e) {}
  function audio() {
    if (!actx) {
      const A = window.AudioContext || window.webkitAudioContext;
      if (!A) return null;
      actx = new A();
      // громкость — чтобы звуки игры было слышно и поверх песни; компрессор не даёт им хрипеть
      const comp = actx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 6; comp.attack.value = 0.003; comp.release.value = 0.12;
      master = actx.createGain(); master.gain.value = 0.75;
      master.connect(comp); comp.connect(actx.destination);
      meter = actx.createAnalyser(); meter.fftSize = 2048; comp.connect(meter);
    }
    if (actx.state === 'suspended') actx.resume().catch(() => {});
    return actx;
  }
  function tone(type, f0, f1, dur, vol, delay) {
    const a = audio(); if (!a) return;
    const t = a.currentTime + (delay || 0);
    const o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }
  let noiseBuf = null;
  function noise(dur, vol, fFrom, fTo, delay) {
    const a = audio(); if (!a) return;
    if (!noiseBuf) { noiseBuf = a.createBuffer(1, a.sampleRate, a.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const t = a.currentTime + (delay || 0);
    const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    src.buffer = noiseBuf; f.type = 'lowpass';
    f.frequency.setValueAtTime(fFrom, t); f.frequency.exponentialRampToValueAtTime(fTo, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(f); f.connect(g); g.connect(master); src.start(t); src.stop(t + dur + 0.02);
  }
  function sfx(name) {
    if (muted || !active) return;
    switch (name) {
      case 'move': tone('square', 330, 330, 0.035, 0.18); break;
      case 'rotate': tone('square', 520, 700, 0.05, 0.18); break;
      case 'lock': tone('square', 140, 90, 0.08, 0.25); noise(0.06, 0.25, 1800, 300); break;
      case 'drop': tone('triangle', 220, 60, 0.14, 0.4); noise(0.1, 0.3, 2500, 200); break;
      case 'thud': tone('triangle', 120, 45, 0.18, 0.45); noise(0.22, 0.35, 900, 120); break;
      case 'line': [523, 659, 784, 1047].forEach((f, i) => tone('square', f, f, 0.07, 0.2, i * 0.06)); break;
      case 'tetris': [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone('square', f, f, 0.08, 0.22, i * 0.05)); noise(0.3, 0.2, 4000, 400, 0.05); break;
      case 'shoot': tone('square', 1500, 260, 0.12, 0.16); break;
      case 'hit': noise(0.18, 0.45, 3200, 150); tone('square', 180, 60, 0.12, 0.18); break;
      case 'ricochet': tone('square', 2600, 1700, 0.09, 0.14); tone('triangle', 3400, 2200, 0.12, 0.08, 0.02); break;
      case 'wolf': tone('square', 1800, 1800, 0.04, 0.12); tone('square', 1800, 1800, 0.04, 0.12, 0.09); break;
      case 'catch': tone('square', 2300, 2300, 0.05, 0.14); tone('square', 3000, 3000, 0.07, 0.14, 0.07); break;
      case 'coin': tone('square', 988, 988, 0.07, 0.2); tone('square', 1319, 1319, 0.38, 0.2, 0.07); break;
      case 'poof': [1568, 1319, 1047].forEach((f, i) => tone('square', f, f, 0.05, 0.1, i * 0.04)); break;
      case 'miss': tone('square', 400, 200, 0.18, 0.14); break;
      case 'talk': [700, 560, 760, 520, 640].forEach((f, i) => tone('square', f, f * 0.95, 0.05, 0.09, i * 0.07)); break;
      case 'hole': tone('sine', 220, 30, 1.0, 0.5); tone('sawtooth', 90, 25, 0.9, 0.14); noise(0.9, 0.3, 300, 40); break;
      case 'collapse': noise(1.1, 0.5, 1600, 60); tone('sawtooth', 300, 40, 1.0, 0.16); break;
      // наезд «ФинансДругъ»
      case 'van': tone('sawtooth', 55, 75, 1.3, 0.13); noise(1.2, 0.12, 400, 120); tone('square', 1900, 1500, 0.3, 0.04, 1.05); break;
      case 'thump': noise(0.12, 0.5, 700, 70); tone('sine', 120, 45, 0.14, 0.35); break;
      case 'swear': for (let i = 0, n = 3 + (Math.random() * 3 | 0); i < n; i++) { const f = 260 + Math.random() * 700; tone('square', f, f * (0.7 + Math.random() * 0.6), 0.05, 0.07, i * 0.055); } break;
      case 'rev': tone('sawtooth', 70, 340, 0.55, 0.16); noise(0.6, 0.25, 300, 2200); tone('sawtooth', 340, 160, 1.1, 0.1, 0.55); break;
      // бабочка-разрушитель
      case 'charge': tone('sawtooth', 80, 900, 0.7, 0.12); tone('square', 160, 1800, 0.7, 0.06, 0.05); break;
      case 'laser': tone('sawtooth', 2400, 300, 0.22, 0.13); tone('square', 1200, 150, 0.22, 0.08); noise(0.18, 0.18, 5000, 900); break;
      case 'missile': noise(0.35, 0.22, 900, 2600); tone('triangle', 300, 700, 0.3, 0.08); break;
      case 'boom': noise(0.6, 0.6, 1400, 50); tone('sine', 120, 35, 0.5, 0.5); tone('square', 90, 40, 0.25, 0.12); break;
    }
  }
  function setMuted(m) {
    muted = m;
    try { localStorage.setItem(SOUND_KEY, m ? 'off' : 'on'); } catch (e) {}
    const b = document.querySelector('.credits-sound');
    if (b) {
      b.classList.toggle('is-off', m);
      b.setAttribute('aria-pressed', String(!m));
      b.setAttribute('aria-label', m ? 'звук игры выключен' : 'звук игры включён');
      b.title = m ? 'включить звук игры' : 'выключить звук игры';
    }
  }

  function build() {
    root = document.createElement('div');
    root.id = 'credits';
    root.setAttribute('role', 'region');
    root.setAttribute('aria-label', 'Титры');
    root.hidden = true;
    const sb2 = document.querySelector('.credits-sound'); if (sb2) sb2.hidden = true;
    root.innerHTML =
      '<div class="credits-roll" aria-live="off"></div>' +
      '<canvas class="crt-game"></canvas>' +
      '<div class="crt-scan"></div><div class="crt-vignette"></div>' +
      '<button type="button" class="credits-sound" aria-pressed="true"><svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h3l4-3v10l-4-3H3z"/><path class="w1" d="M12.5 6.5a3.5 3.5 0 0 1 0 5"/><path class="w2" d="M14.5 4.5a6.3 6.3 0 0 1 0 9"/><path class="x" d="M12.5 6.5l4 5M16.5 6.5l-4 5"/></svg></button>' +
      '';
    document.body.appendChild(root);
    canvas = root.querySelector('canvas');
    ctx = canvas.getContext('2d');
    roll = root.querySelector('.credits-roll');
    // панель яркости — только для автора (вошёл в редактор), видна поверх идущей игры
    const tune = document.createElement('div');
    tune.className = 'credits-tune';
    tune.hidden = true;
    tune.setAttribute('role', 'dialog');
    tune.setAttribute('aria-label', 'яркость элементов игры');
    const LABELS = [['walls', 'границы стакана'], ['pieces', 'фигуры'], ['ship', 'самолётик'], ['bullets', 'пули'], ['wolf', 'волк'], ['chroma', 'аберрации']];
    tune.innerHTML = '<div class="ct-head"><strong>Яркость в игре</strong><button type="button" class="np-icon" data-t="close" aria-label="закрыть">×</button></div>' +
      LABELS.map(([k, t]) => '<label class="ct-row"><span>' + t + '</span><input type="range" min="0" max="250" step="5" data-k="' + k + '"><output data-o="' + k + '"></output></label>').join('') +
      '<div class="ct-acts"><button type="button" class="np-link ct-act" data-t="wolf">позвать волка</button><button type="button" class="np-link ct-act" data-t="reset">как было</button>' +
      '<button type="button" class="np-btn np-btn--primary" data-t="save">сохранить</button></div><p class="ct-status" role="status"></p>';
    root.appendChild(tune);
    const syncTune = () => LABELS.forEach(([k]) => { tune.querySelector('[data-k="' + k + '"]').value = LOOK[k]; tune.querySelector('[data-o="' + k + '"]').textContent = LOOK[k] + '%'; });
    tune._sync = syncTune;
    ['mousedown', 'pointerdown', 'wheel', 'contextmenu', 'click'].forEach(ev => tune.addEventListener(ev, e => e.stopPropagation()));
    tune.addEventListener('input', e => {
      const k = e.target.dataset.k; if (!k) return;
      LOOK[k] = +e.target.value; lookTouched = true;
      tune.querySelector('[data-o="' + k + '"]').textContent = LOOK[k] + '%';
      tune.querySelector('.ct-status').textContent = '';
    });
    tune.addEventListener('click', e => {
      const b = e.target.closest('[data-t]'); if (!b) return;
      const st = tune.querySelector('.ct-status');
      if (b.dataset.t === 'close') { tune.hidden = true; document.querySelector('.credits-tune-btn')?.setAttribute('aria-pressed', 'false'); }
      if (b.dataset.t === 'wolf') { callWolf(Math.random() < 0.5 ? 'left' : 'right', false); if (wolf) wolf.stay = 6; }
      if (b.dataset.t === 'reset') { LOOK = Object.assign({}, LOOK_DEF); lookTouched = true; syncTune(); st.textContent = ''; }
      if (b.dataset.t === 'save') {
        if (typeof saveTitle !== 'function' || typeof flushSave !== 'function') return;
        lookTouched = true;
        saveTitle();
        st.textContent = 'Сохраняю…';
        Promise.resolve(flushSave()).then(() => {
          const ok = typeof store !== 'undefined' && store.ls.get(workKey('np-title-dirty')) !== '1';
          st.textContent = ok ? 'Сохранено — так игру увидят все.' : 'Не сохранилось. Проверьте связь и нажмите ещё раз.';
        });
      }
    });
    const tb = document.createElement('button');
    tb.type = 'button';
    tb.className = 'top-ico credits-tune-btn';
    tb.hidden = true;
    tb.setAttribute('aria-pressed', 'false');
    tb.setAttribute('aria-label', 'яркость элементов игры');
    tb.dataset.tip = 'яркость в игре';
    tb.innerHTML = '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M3 5h12M3 9h12M3 13h12"/><circle cx="7" cy="5" r="1.6" fill="currentColor"/><circle cx="12" cy="9" r="1.6" fill="currentColor"/><circle cx="5.5" cy="13" r="1.6" fill="currentColor"/></svg>';
    tb.addEventListener('click', e => { e.stopPropagation(); tune.hidden = !tune.hidden; tb.setAttribute('aria-pressed', String(!tune.hidden)); if (!tune.hidden) syncTune(); });
    // кнопка звука живёт в верхней панели значков, рядом с эффектами и темой, — а не отдельным кругом
    const snd = root.querySelector('.credits-sound');
    const grp = document.getElementById('editor-group');
    if (grp) { grp.insertBefore(snd, grp.firstChild); snd.classList.add('top-ico'); snd.hidden = true; grp.insertBefore(tb, snd); }
    snd.addEventListener('click', e => { e.stopPropagation(); setMuted(!muted); if (!muted) { audio(); sfx('rotate'); } });
    snd.addEventListener('mousedown', e => e.stopPropagation());
    setMuted(muted);

    root.addEventListener('wheel', e => {
      e.preventDefault();
      const d = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
      extra = Math.max(-1400, Math.min(1400, extra + d * 2.2));
      used.wheel = true;
    }, { passive: false });
    root.addEventListener('mousemove', e => { shipTX = e.clientX - fx0; lastShip = clock; });
    root.addEventListener('pointerdown', () => { if (!muted) audio(); }, true);
    root.addEventListener('mousedown', e => {
      if (e.target.closest('a, button')) return;
      if (e.button === 0) { fireHeld = true; fire(); fireT = 0; }
      if (e.button === 2) callWolf(e.clientX < window.innerWidth / 2 ? 'left' : 'right');
    });
    window.addEventListener('mouseup', () => { fireHeld = false; });
    root.addEventListener('contextmenu', e => e.preventDefault());
    root.addEventListener('touchstart', e => {
      const t = e.touches[0]; shipTX = t.clientX - fx0;
      if (e.touches.length >= 2) callWolf(t.clientX < window.innerWidth / 2 ? 'left' : 'right'); else fire();
    }, { passive: true });
    root.addEventListener('touchmove', e => { shipTX = e.touches[0].clientX - fx0; lastShip = clock; }, { passive: true });
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', () => { if (active) resize(true); });
    document.addEventListener('visibilitychange', () => { last = 0; });
  }

  // Текст титров живёт в самой сцене — блоком .credits-text, который правится в редакторе
  // как обычный текст. Оформление строк задаёт вид в титрах:
  //   строка целиком жирная — крупное название; «реплика» — золотой подзаголовок;
  //   «табличка» — мелкая подпись (должность); обычная строка — имя; пустая — пауза.
  const esc = t => t.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  function placeholderHtml() {
    return PLACEHOLDER.map(([k, t]) => {
      if (k === 'gap') return '<div class="action-line"><br></div>';
      if (k === 'h') return '<div class="action-line"><b>' + esc(t) + '</b></div>';
      if (k === 's') return '<div class="dialogue-line">' + esc(t) + '</div>';
      if (k === 'r') return '<div class="plaque">' + esc(t) + '</div>';
      return '<div class="action-line">' + esc(t) + '</div>';
    }).join('');
  }
  function ensureBlock(page) {
    const inner = page && page.querySelector('.scene-inner');
    if (!inner || inner.querySelector('.credits-text')) return;
    const block = document.createElement('div');
    block.className = 'block credits-text';
    block.innerHTML = placeholderHtml();
    const rate = inner.querySelector('.rate-wrap');
    inner.insertBefore(block, rate || null);
  }
  function fillRoll(page) {
    const own = page && page.querySelector('.credits-text');
    const src = own && own.textContent.trim() ? own : (() => { const d = document.createElement('div'); d.innerHTML = placeholderHtml(); return d; })();
    const lines = [...src.querySelectorAll('.action-line, div.dialogue-line, .name, div.plaque, .scene-title')].filter(l => !l.parentElement.closest('.action-line, div.dialogue-line, div.plaque'));
    roll.innerHTML = lines.map(l => {
      const text = l.textContent.replace(/\s+/g, ' ').trim();
      if (!text) return '<div class="cr-gap"></div>';
      // пробелы и неразрывные пробелы по краям строки (редактор их оставляет) сдвигали строку с центра
      const html = l.innerHTML.replace(/<(?!\/?(b|i|s|strong|em|br)\b)[^>]*>/gi, '')
        .replace(/^(?:\s|&nbsp;|\u00a0|<br\s*\/?>)+/i, '').replace(/(?:\s|&nbsp;|\u00a0|<br\s*\/?>)+$/i, '')
        .replace(/(<(b|i|s|strong|em)>)(?:\s|&nbsp;|\u00a0)+/gi, '$1').replace(/(?:\s|&nbsp;|\u00a0)+(<\/(b|i|s|strong|em)>)$/i, '$1');
      const bolds = [...l.querySelectorAll('b, strong')].map(b => b.textContent).join('').replace(/\s+/g, ' ').trim();
      let cls = 'cr-n';
      if (l.matches('.scene-title') || (bolds && bolds === text)) cls = 'cr-h';
      else if (l.matches('div.dialogue-line')) cls = 'cr-s';
      else if (l.matches('div.plaque, .name')) cls = 'cr-r';
      return '<div class="' + cls + '">' + (cls === 'cr-h' ? esc(text) : html) + '</div>';
    }).join('');
  }

  // Узкое поле по центру: боковые панели (эпизоды, сцены, сноски) на него не заходят
  function panelWidth() {
    let w = 0;
    document.querySelectorAll('#menu, #scenes-panel, .side-panel').forEach(el => {
      const v = parseFloat(getComputedStyle(el).width) || 0;
      if (v < window.innerWidth * 0.6) w = Math.max(w, v);
    });
    return w;
  }
  function resize(keep) {
    const W = window.innerWidth, H = window.innerHeight;
    clearing = null;
    C = Math.max(16, Math.min(32, Math.round(H / 26)));
    const free = W - 2 * (panelWidth() + 12);
    const nc = Math.max(10, Math.min(18, Math.floor(free / C)));
    const nr = Math.floor(H / C);
    const old = board;
    board = Array.from({ length: nr }, (_, y) => Array.from({ length: nc }, (_, x) => {
      if (!keep || !old.length) return null;
      const oy = old.length - (nr - y);
      return oy >= 0 && old[oy] && x < old[oy].length ? old[oy][x] : null;
    }));
    cols = nc; rows = nr;
    fx0 = Math.round((W - cols * C) / 2);
    canvas.width = W; canvas.height = H;
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    if (!shipX) shipX = shipTX = cols * C / 2;
    if (piece) { const w = Math.max(...piece.cells.map(c => c[0])) + 1; if (piece.x + w > cols) piece.x = Math.max(0, cols - w); }
  }

  function spawn() {
    const r = Math.random();
    let p;
    if (r < 0.14) p = { kind: 'dollar', k: '$', cells: DOLLAR_CELLS.map(c => c.slice()), color: '#a8ebe3' };
    else if (r < 0.20) p = { kind: 'hole', k: 'hole', cells: HOLE_CELLS.map(c => c.slice()), color: '#14101c' };
    else { const k = pickKey(); p = { kind: 'tetro', k, cells: PIECES[k].map(c => c.slice()), color: COLORS[k] }; }
    const w = Math.max(...p.cells.map(c => c[0])) + 1, h = Math.max(...p.cells.map(c => c[1])) + 1;
    p.x = Math.floor(Math.random() * Math.max(1, cols - w + 1));
    p.y = -Math.max(3, h);
    piece = p;
    spawned++;
    if (p.kind === 'dollar') hint('dollar', 'ДОЛЛАР ЛОВИ ВОЛКОМ: ПРАВАЯ КНОПКА');
    if (p.kind === 'hole') hint('hole', 'ЧЁРНАЯ ДЫРА ЗАТЯНЕТ ВСЁ ВОКРУГ');
  }
  const solid = (x, y) => x < 0 || x >= cols || y >= rows || (y >= 0 && board[y][x]);
  function collides(p, dx, dy, cells) {
    return (cells || p.cells).some(([cx, cy]) => solid(p.x + cx + dx, p.y + cy + dy));
  }
  // dir: 1 — по часовой, −1 — против
  function rotate(dir) {
    if (!piece || piece.kind !== 'tetro' || piece.k === 'O') return false;
    dir = dir || 1;
    const xs = piece.cells.map(c => c[0]), ys = piece.cells.map(c => c[1]);
    const px = Math.round((Math.min(...xs) + Math.max(...xs)) / 2), py = Math.round((Math.min(...ys) + Math.max(...ys)) / 2);
    const rot = piece.cells.map(([x, y]) => dir > 0 ? [px - (y - py), py + (x - px)] : [px + (y - py), py - (x - px)]);
    for (const kick of [0, -1, 1, -2, 2]) if (!collides(piece, kick, 0, rot)) { piece.cells = rot; piece.x += kick; lockT = 0; sfx('rotate'); return true; }
    return false;
  }
  function move(dx) { if (piece && !collides(piece, dx, 0)) { piece.x += dx; lockT = 0; sfx('move'); } }
  function hardDrop() {
    if (!piece) return;
    // волк уже высунул корзину, и фигура летит над ней — пробел роняет её в корзину, а не на пол
    if (wolf && !wolf.talk && !wolf.caught && wolf.t < wolf.stay) {
      const g = wolfGeom();
      const band = g.left ? [0, 2] : [cols - 3, cols - 1];
      if (piece.cells.some(([cx]) => piece.x + cx >= band[0] && piece.x + cx <= band[1])) {
        const bottom = () => (Math.max(...piece.cells.map(([, cy]) => piece.y + cy)) + 1) * C;
        let n = 0;
        while (bottom() < g.by && !collides(piece, 0, 1)) { piece.y++; n++; }
        if (bottom() >= g.by - C) {
          if (piece.kind === 'tetro' && n) addScore(2 * n, (piece.x + 1.5) * C, (piece.y - 0.5) * C);
          wolfCatch();
          if (!piece) return;
        }
      }
    }
    let n = 0; while (!collides(piece, 0, 1)) { piece.y++; n++; }
    if (piece.kind === 'tetro') addScore(2 * n, (piece.x + 1.5) * C, (piece.y - 0.5) * C);
    lock(true);
  }

  // удар о пол: тряска камеры и пыль из-под кубиков, касающихся нижнего края
  function floorImpact(p, hard) {
    const onFloor = p.cells.filter(([, cy]) => p.y + cy === rows - 1);
    if (!onFloor.length) return false;
    shake = Math.max(shake, hard ? 7 : 4); shakeT = 0.28;
    onFloor.forEach(([cx]) => {
      const x = (p.x + cx) * C;
      for (let i = 0; i < 7; i++) {
        const side = Math.random() < 0.5 ? -1 : 1;
        sparks.push({ x: x + Math.random() * C, y: rows * C - 4, vx: side * (40 + Math.random() * 140), vy: -(20 + Math.random() * 90),
          t: 0.5 + Math.random() * 0.4, c: Math.random() < 0.5 ? '#a79a83' : '#c7bba3', s: 3 + (Math.random() * 3 | 0), g: 120, dust: true });
      }
    });
    return true;
  }
  function lock(hard) {
    if (!piece) return;
    const p = piece;
    const lowRow = Math.max(...p.cells.map(([, cy]) => p.y + cy));
    piece = null;
    const floor = floorImpact(p, hard);
    if (p.kind === 'dollar') { // доллар не ложится — рассыпается искрами
      p.cells.forEach(([cx, cy]) => burst((p.x + cx + 0.5) * C, (p.y + cy + 0.5) * C, '#a8ebe3', 4));
      sfx('poof'); are(lowRow); return;
    }
    if (p.kind === 'hole') { blackHole(p); are(lowRow); return; }
    sfx(floor ? 'thud' : hard ? 'drop' : 'lock');
    let over = false;
    p.cells.forEach(([cx, cy]) => { const x = p.x + cx, y = p.y + cy; if (y < 0) over = true; else board[y][x] = p.color; });
    if (over) { collapse(); return; }
    const full = [];
    for (let y = 0; y < rows; y++) if (board[y].every(Boolean)) full.push(y);
    if (full.length) {
      clearing = { rows: full, t: 0 }; sfx(full.length >= 4 ? 'tetris' : 'line');
      lines += full.length;
      addScore([0, 40, 100, 300, 1200][Math.min(4, full.length)], cols * C / 2, (Math.min(...full) + 0.2) * C);
      return;
    }
    are(lowRow);
    if (board[1].some(Boolean)) collapse();
  }
  function are(lowRow) {
    const fromBottom = rows - 1 - lowRow;
    areT = Math.min(18, 10 + (fromBottom < 2 ? 0 : 2 * Math.ceil((fromBottom - 1) / 4))) / 60;
  }
  const CLEAR_STEP = 4 / 60, CLEAR_STEPS = 5;
  function finishClear() {
    const rs = clearing.rows;
    rs.forEach(y => board[y].forEach((c, x) => c && burst((x + 0.5) * C, (y + 0.5) * C, c, 1)));
    board = board.filter((_, y) => !rs.includes(y));
    while (board.length < rows) board.unshift(Array(cols).fill(null));
    clearing = null;
    are(Math.max(...rs));
  }
  // Стакан полон — прилетает бабочка и выжигает всё лазерами и самонаводящимися ракетами.
  // Во время зачистки новых фигур нет; кончилась — игра идёт дальше с передышкой.
  let purge = null, beams = [], missiles = [], flashes = [], aimA = 0;
  function collapse() {
    if (purge) return;
    gameT = Math.max(0, gameT - 45);
    clearing = null;
    if (piece) {
      piece.cells.forEach(([cx, cy]) => { const x = piece.x + cx, y = piece.y + cy; if (y >= 0 && y < rows && x >= 0 && x < cols && !board[y][x]) board[y][x] = piece.color; });
      piece = null;
    }
    if (!fly) fly = newFly();
    fly.retarget = 99;
    purge = { t: 0, next: 0.75, side: fly.x < window.innerWidth / 2 ? -1 : 1, shots: 0, target: null };
    ui.next = 0.2; ui.rebuild = null; ui.broken.clear(); ui.req = {};
    sfx('charge');
    shake = Math.max(shake, 3); shakeT = 0.5;
  }
  // клетки стакана — экранные координаты центра
  const cellX = x => fx0 + (x + 0.5) * C, cellY = y => (y + 0.5) * C;
  function filledCells() {
    const out = [];
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (board[y][x]) out.push([x, y]);
    return out;
  }
  function pickTarget() {
    const all = filledCells();
    if (!all.length) return null;
    // сверху вниз: цель — среди верхних клеток, чтобы стакан таял с макушки
    const top = Math.min(...all.map(c => c[1]));
    const near = all.filter(c => c[1] <= top + 2);
    return near[Math.random() * near.length | 0];
  }
  function smash(x, y, power) {
    if (x < 0 || y < 0 || x >= cols || y >= rows || !board[y][x]) return false;
    const c = board[y][x];
    board[y][x] = null;
    const px = (x + 0.5) * C, py = (y + 0.5) * C;
    // осколки кубика своего цвета + раскалённые искры + дым
    for (let i = 0; i < 5; i++) sparks.push({ x: px, y: py, vx: (Math.random() - 0.5) * 520 * power, vy: (Math.random() - 0.9) * 460 * power, t: 0.6 + Math.random() * 0.5, c, s: 3 + (Math.random() * 4 | 0), g: 900 });
    for (let i = 0; i < 3; i++) sparks.push({ x: px, y: py, vx: (Math.random() - 0.5) * 700 * power, vy: (Math.random() - 0.7) * 600 * power, t: 0.25 + Math.random() * 0.35, c: Math.random() < 0.5 ? '#fff6a0' : '#ffb21e', s: 2 + (Math.random() * 2 | 0), g: 300 });
    sparks.push({ x: px, y: py, vx: (Math.random() - 0.5) * 40, vy: -30 - Math.random() * 50, t: 0.8 + Math.random() * 0.5, c: 'rgba(120,120,130,0.55)', s: 6 + (Math.random() * 5 | 0), g: -40, dust: true });
    return true;
  }
  function headPos() {
    const p = Math.max(3, C / 6);
    return [fly.x + Math.sin(aimA) * p * 5, fly.y - Math.cos(aimA) * p * 5];
  }
  function fireLaser() {
    const t = pickTarget();
    if (!t) return;
    purge.target = t;
    const [hx, hy] = headPos();
    // луч ведёт по ряду и выжигает полосу до 9 клеток (к концу боя — ряд целиком)
    const dir = Math.random() < 0.5 ? -1 : 1, len = purge.t > 3.5 ? cols : 6 + (Math.random() * 4 | 0);
    const hits = [];
    for (let i = 0; i < len; i++) { const x = (t[0] + i * dir + cols) % cols; if (board[t[1]][x]) hits.push([x, t[1]]); }
    beams.push({ x0: hx, y0: hy, hits, t: 0, life: 0.06 + hits.length * 0.03 });
    sfx('laser');
    shake = Math.max(shake, 5); shakeT = Math.max(shakeT, 0.22);
  }
  function fireMissiles(n) {
    const [hx, hy] = headPos();
    for (let i = 0; i < n; i++) {
      const t = pickTarget();
      if (!t) break;
      // вылетают веером из-под крыльев и закладывают вираж к цели
      const a = aimA + (i - (n - 1) / 2) * 0.55 + (Math.random() - 0.5) * 0.25;
      missiles.push({ x: hx, y: hy, vx: Math.sin(a) * 340, vy: -Math.cos(a) * 340, t: 0, tx: t[0], ty: t[1], trail: [] });
    }
    sfx('missile');
  }
  // ── Интерфейс под лазером: счёт и стенки стакана режутся на куски, рушатся, потом съезжаются обратно ──
  const UI_KEYS = ['wallL', 'wallR', 'scoreL', 'scoreN', 'hiL', 'hiN', 'lines'];
  const ui = { broken: new Set(), req: {}, geo: {}, debris: [], rebuild: null, next: 0 };
  const uiLeft = () => UI_KEYS.filter(k => ui.geo[k] && !ui.broken.has(k) && !ui.req[k]);
  function fireUiLaser() {
    const left = uiLeft();
    if (!left.length || !fly) return false;
    const key = left[Math.random() * left.length | 0], g = ui.geo[key];
    const tx = g.x + g.w * (0.25 + Math.random() * 0.5), ty = g.y + g.h * (0.2 + Math.random() * 0.6);
    aimA = Math.atan2(fx0 + tx - fly.x, -(ty - fly.y)); // разворот на цель
    const [hx, hy] = headPos();
    ui.req[key] = { x: tx, y: ty, ang: Math.atan2(ty - hy, fx0 + tx - hx) };
    beams.push({ x0: hx, y0: hy, hits: [], pt: [fx0 + tx, ty], t: 0, life: 0.24 });
    flashes.push({ x: fx0 + tx, y: ty, t: 0, r: C * 0.9 });
    for (let i = 0; i < 14; i++) {
      const an = Math.random() * Math.PI * 2, v = 120 + Math.random() * 420;
      sparks.push({ x: tx, y: ty, vx: Math.cos(an) * v, vy: Math.sin(an) * v - 120, t: 0.25 + Math.random() * 0.4, c: Math.random() < 0.5 ? '#fff6a0' : '#ffb21e', s: 2 + (Math.random() * 3 | 0), g: 500 });
    }
    sfx('laser');
    shake = Math.max(shake, 6); shakeT = Math.max(shakeT, 0.25);
    return true;
  }
  // клетки (x, y, w, h, цвет в координатах поля) → куски: сетка в 3–4 пикселя, разрезанная линией луча
  function shatter(cells, cut, grid) {
    const nx = -Math.sin(cut.ang), ny = Math.cos(cut.ang);
    const groups = new Map();
    cells.forEach(c => {
      const cx = c[0] + c[2] / 2, cy = c[1] + c[3] / 2;
      const side = (cx - cut.x) * nx + (cy - cut.y) * ny < 0 ? -1 : 1;
      const key = Math.floor(cx / grid) + ',' + Math.floor(cy / grid) + ',' + side;
      if (!groups.has(key)) groups.set(key, { side, cells: [] });
      groups.get(key).cells.push(c);
    });
    groups.forEach(gr => addChunk(gr.cells, cut, gr.side, nx, ny));
  }
  function addChunk(cells, cut, side, nx, ny, extra) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    cells.forEach(c => { x0 = Math.min(x0, c[0]); y0 = Math.min(y0, c[1]); x1 = Math.max(x1, c[0] + c[2]); y1 = Math.max(y1, c[1] + c[3]); });
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const dx = cx - cut.x, dy = cy - cut.y, d = Math.hypot(dx, dy) || 1;
    const kick = 140 + Math.random() * 200, away = 220 / (1 + d / (C * 2));
    ui.debris.push(Object.assign({
      cells: cells.map(c => [c[0] - cx, c[1] - cy, c[2], c[3], c[4]]),
      x: cx, y: cy, r: Math.max(x1 - x0, y1 - y0) / 2,
      vx: side * nx * kick + dx / d * away + (Math.random() - 0.5) * 80,
      vy: side * ny * kick + dy / d * away - 160 - Math.random() * 240,
      a: 0, va: (Math.random() - 0.5) * 14, delay: d / 2600, hot: 0.3,
    }, extra || {}));
  }
  // текст: пиксели берём прямо из шрифта
  function textCells(str, X, y, sc, color) {
    const out = [];
    [...str].forEach((ch, k) => (GLYPHS[ch] || GLYPHS[ch.toUpperCase()] || GLYPHS[' ']).forEach((row, j) => {
      for (let i = 0; i < 5; i++) if (row[i] === '#') out.push([X + (k * 6 + i) * sc, y + j * sc, sc, sc, color]);
    }));
    return out;
  }
  // откуда въезжает каждая часть при сборке
  function startRebuild() {
    const W = window.innerWidth, H = window.innerHeight;
    const dirs = ['L', 'R', 'T', 'B'];
    const from = {};
    UI_KEYS.forEach((k, i) => {
      const g = ui.geo[k] || { x: 0, y: 0, w: 0, h: 0 };
      const d = k.startsWith('wall') ? (Math.random() < 0.5 ? 'T' : 'B') : dirs[Math.random() * 4 | 0];
      const dx = d === 'L' ? -(fx0 + g.x + g.w + 40) : d === 'R' ? W - fx0 - g.x + 40 : 0;
      const dy = d === 'T' ? -(g.y + g.h + 40) : d === 'B' ? H - g.y + 40 : 0;
      from[k] = { dx, dy, delay: 0.15 + i * 0.09 + Math.random() * 0.12 };
    });
    ui.rebuild = { t: 0, from };
    ui.broken.clear();
    ui.debris.forEach(d => { d.fade = 0.3 + Math.random() * 0.7; });
  }
  function uiOffset(k) {
    const r = ui.rebuild && ui.rebuild.from[k];
    if (!r) return null;
    const q = Math.max(0, Math.min(1, (ui.rebuild.t - r.delay) / 0.7));
    const s = 1.4, e = 1 + (s + 1) * Math.pow(q - 1, 3) + s * Math.pow(q - 1, 2); // доезжает с лёгким перелётом
    return [Math.round(r.dx * (1 - e) / 2) * 2, Math.round(r.dy * (1 - e) / 2) * 2];
  }
  function stepUi(dt) {
    if (purge && purge.t > 1.0) {
      ui.next -= dt;
      if (ui.next <= 0 && fireUiLaser()) ui.next = 0.3 + Math.random() * 0.35;
    }
    if (ui.rebuild) {
      ui.rebuild.t += dt;
      const end = Math.max(...Object.values(ui.rebuild.from).map(f => f.delay)) + 0.75;
      if (ui.rebuild.t > end) ui.rebuild = null;
    }
    const H = window.innerHeight;
    ui.debris.forEach(d => {
      if (d.hot > 0) d.hot -= dt;
      if (d.fade != null) d.fade -= dt;
      if (d.delay > 0) { d.delay -= dt; return; }
      d.vy += 1500 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.a += d.va * dt;
      const floor = H - d.r;
      if (d.y > floor) {
        d.y = floor;
        if (d.vy > 110) {
          if (d.vy > 400 && Math.random() < 0.5) sparks.push({ x: d.x, y: H - 4, vx: (Math.random() - 0.5) * 90, vy: -20 - Math.random() * 30, t: 0.5, c: 'rgba(120,120,128,0.5)', s: 4 + (Math.random() * 3 | 0), g: -10, dust: true });
          d.vy *= -0.3; d.vx *= 0.65; d.va *= 0.55;
        } else { d.vy = 0; d.vx *= Math.exp(-dt * 9); d.va *= Math.exp(-dt * 9); }
      }
    });
    ui.debris = ui.debris.filter(d => (d.fade == null || d.fade > 0) && d.x > -fx0 - 200 && d.x < window.innerWidth + 200);
  }
  function drawDebris() {
    const STEP = Math.PI / 8; // поворот ступенями — пиксельный вид
    ui.debris.forEach(d => {
      if (d.fade != null && d.fade < 0.45 && (clock * 22 | 0) % 2) return; // гаснет, мигая
      ctx.save();
      ctx.translate(Math.round(d.x), Math.round(d.y));
      ctx.rotate(Math.round(d.a / STEP) * STEP);
      const hot = d.hot > 0.18;
      d.cells.forEach(c => { ctx.fillStyle = hot ? '#fff3b0' : c[4]; ctx.fillRect(Math.round(c[0]), Math.round(c[1]), Math.ceil(c[2]), Math.ceil(c[3])); });
      ctx.restore();
    });
  }
  // часть интерфейса: целая, разрезанная (не рисуется) или въезжает на место
  function uiPart(key, geo, cells, draw) {
    ui.geo[key] = geo;
    const rq = ui.req[key];
    if (rq) {
      delete ui.req[key];
      ui.broken.add(key);
      if (key.startsWith('wall')) {
        // стенка: кирпич под лучом колется надвое, остальные валятся следом, дальние — позже
        cells().forEach(c => {
          const cy = c[1] + c[3] / 2;
          if (Math.abs(cy - rq.y) < c[3] * 0.7) {
            const h1 = Math.max(1, Math.round(rq.y - c[1])), h2 = c[3] - h1;
            if (h1 > 1) addChunk([[c[0], c[1], c[2], h1, c[4]]], rq, -1, 0, -1);
            if (h2 > 1) addChunk([[c[0], c[1] + h1, c[2], h2, c[4]]], rq, 1, 0, 1);
          } else {
            addChunk([c], rq, cy < rq.y ? -1 : 1, 0, 0, { delay: Math.abs(cy - rq.y) / 1800, vx: (key === 'wallL' ? -1 : 1) * (20 + Math.random() * 90) + (Math.random() - 0.5) * 40, vy: -Math.random() * 60, va: (Math.random() - 0.5) * 7, hot: 0 });
          }
        });
      } else shatter(cells(), rq, geo.h / 1.5);
      return;
    }
    if (ui.broken.has(key)) return;
    const off = uiOffset(key);
    if (off) { ctx.save(); ctx.translate(off[0], off[1]); draw(); ctx.restore(); }
    else draw();
  }

  function stepPurge(dt) {
    const W = window.innerWidth, H = window.innerHeight;
    purge.t += dt;
    // где висит бабочка: сбоку от стакана, если есть место, иначе над ним
    const room = fx0 > C * 5;
    const sx = room ? (purge.side < 0 ? fx0 * 0.5 : fx0 + cols * C + (W - fx0 - cols * C) * 0.5) : W / 2;
    fly.tx = sx + Math.sin(purge.t * 1.7) * C * (room ? 1.2 : 3);
    fly.ty = (room ? H * 0.42 : H * 0.12) + Math.sin(purge.t * 2.3) * C * 1.2;
    if (purge.t > 2.6 && purge.side && room && purge.shots > 7 && !purge.swapped) { purge.side *= -1; purge.swapped = true; } // перелёт на другую сторону
    // прицел: передом к цели
    const tgt = purge.target || pickTarget();
    if (tgt) {
      const want = Math.atan2(cellX(tgt[0]) - fly.x, -(cellY(tgt[1]) - fly.y));
      let d = want - aimA; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      aimA += d * Math.min(1, dt * 12);
    }
    purge.next -= dt;
    if (purge.next <= 0 && purge.t > 0.6) {
      purge.shots++;
      if (purge.shots % 3 === 0) fireMissiles(4 + (Math.random() * 3 | 0));
      else fireLaser();
      // темп нарастает
      purge.next = Math.max(0.08, 0.26 - purge.t * 0.05);
      purge.target = pickTarget();
    }
    beams.forEach(b => {
      b.t += dt;
      // клетки сгорают одна за другой, пока луч ведёт по ряду
      const k = Math.min(b.hits.length, Math.floor(b.t / 0.03) + 1);
      for (let i = 0; i < k; i++) if (b.hits[i] && !b.hits[i].done) { b.hits[i].done = true; smash(b.hits[i][0], b.hits[i][1], 0.8); flashes.push({ x: cellX(b.hits[i][0]), y: cellY(b.hits[i][1]), t: 0, r: C * 0.9 }); }
    });
    beams = beams.filter(b => b.t < b.life);
    missiles.forEach(m => {
      m.t += dt;
      if (!board[m.ty] || !board[m.ty][m.tx]) { const t = pickTarget(); if (t) { m.tx = t[0]; m.ty = t[1]; } }
      const dx = cellX(m.tx) - m.x, dy = cellY(m.ty) - m.y, d = Math.hypot(dx, dy) || 1;
      const steer = 1800 + m.t * 4200;
      m.vx += dx / d * steer * dt; m.vy += dy / d * steer * dt;
      const sp = Math.hypot(m.vx, m.vy), max = 520 + m.t * 900;
      if (sp > max) { m.vx *= max / sp; m.vy *= max / sp; }
      m.x += m.vx * dt; m.y += m.vy * dt;
      m.trail.push([m.x, m.y]); if (m.trail.length > 14) m.trail.shift();
      if (Math.random() < 0.6) sparks.push({ x: m.x - fx0, y: m.y, vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30, t: 0.35, c: 'rgba(170,170,180,0.5)', s: 4, g: -30, dust: true });
      // врезалась в любой кубик по пути или долетела до цели — взрыв там, где она сейчас
      const gx = Math.floor((m.x - fx0) / C), gy = Math.floor(m.y / C);
      const inStack = m.t > 0.15 && gy >= 0 && gy < rows && gx >= 0 && gx < cols && board[gy][gx];
      if (inStack) { m.tx = gx; m.ty = gy; }
      if (inStack || d < C * 0.9 || m.t > 2.5) {
        m.dead = true;
        // взрыв: всё в радиусе ~1.6 клетки
        for (let y = m.ty - 3; y <= m.ty + 3; y++) for (let x = m.tx - 3; x <= m.tx + 3; x++) if (Math.hypot(x - m.tx, y - m.ty) <= 2.3) smash(x, y, 1.3);
        flashes.push({ x: m.x, y: m.y, t: 0, r: C * 2.6, boom: true });
        for (let i = 0; i < 22; i++) {
          const an = Math.random() * Math.PI * 2, v = 180 + Math.random() * 420;
          sparks.push({ x: m.x - fx0, y: m.y, vx: Math.cos(an) * v, vy: Math.sin(an) * v, t: 0.3 + Math.random() * 0.4, c: Math.random() < 0.4 ? '#fff6c8' : Math.random() < 0.5 ? '#ffc23a' : '#ff8a24', s: 2 + (Math.random() * 3 | 0), g: 250 });
        }
        sfx('boom');
        shake = Math.max(shake, 11); shakeT = Math.max(shakeT, 0.35);
      }
    });
    missiles = missiles.filter(m => !m.dead);
    // всё выжжено — бабочка улетает по своим делам, игра продолжается
    const left = filledCells().length;
    const uiDone = !uiLeft().length && !Object.keys(ui.req).length;
    if ((!left && !missiles.length && !beams.length && uiDone) || purge.t > 9) {
      if (left) for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) smash(x, y, 1);
      if (!uiDone) { while (fireUiLaser()); return; } // не успела — добивает интерфейс разом
      purge = null;
      setTimeout(startRebuild, 700); // обломки полежали — интерфейс съезжается обратно
      fly.retarget = 0.8;
      areT = 0.8;
      // стакан чист — волк оправился и снова на связи
      wolfOut = false; dollarsCaught = 0; junk = null; voice = null;
    }
  }
  // ── Наезд «ФинансДругъ» ──────────────────────────────────
  // −0.7…0: волк держит доллар; 0: оборачивается на шум; 0.2–1.4: фургон въезжает и встаёт, закрыв волка;
  // 1.4–3.2: удары и ругань; 3.2–3.6: газует; 3.6…: уезжает вперёд в клубах пыли;
  // когда пыль осела — волк лежит, корзина перевёрнута; потом уползает за край.
  const RAID = { arrive: 0.2, stop: 1.4, fight: 3.2, rev: 3.6, crawl: 6.0, gone: 8.6 };
  function vanGeom() {
    const g = wolfGeom(), W = window.innerWidth, H = window.innerHeight;
    const q = g.p, vw = Math.round(cols * C * 0.94 / q) * q, vh = Math.round(g.wh * 1.14 / q) * q;
    const dir = raid.side === 'left' ? 1 : -1;
    const wc = raid.side === 'left' ? g.x0 + g.ww / 2 : g.x0 - g.ww / 2;
    const stopX = wc - vw / 2;
    const startX = dir > 0 ? -vw - 40 : W + 40;
    const t = raid.t;
    let x;
    if (t < RAID.arrive) x = startX;
    else if (t < RAID.stop) { const k = (t - RAID.arrive) / (RAID.stop - RAID.arrive); x = startX + (stopX - startX) * (1 - Math.pow(1 - k, 3)); }
    else if (t < RAID.rev) x = stopX + (t > RAID.stop && t < RAID.fight ? (Math.random() - 0.5) * q * 0.8 : 0);
    else { const tt = t - RAID.rev; x = stopX + dir * (260 * tt + 900 * tt * tt); }
    return { q, vw, vh, x, y: H - vh, dir, wc, g };
  }
  function stepRaid(dt) {
    const r = raid;
    r.t += dt;
    if (wolf && wolf.caught && r.t > RAID.stop) wolf.caught = null; // доллар уже не его — забрали
    if (r.t > RAID.arrive && !r.vanSfx) { r.vanSfx = true; sfx('van'); }
    if (r.t > RAID.stop && r.t < RAID.fight) {
      r.hit -= dt; r.swear -= dt;
      if (r.hit <= 0) { r.hit = 0.14 + Math.random() * 0.2; sfx('thump'); shake = Math.max(shake, 3); shakeT = Math.max(shakeT, 0.12);
        const v = vanGeom(); sparks.push({ x: v.wc - fx0 + (Math.random() - 0.5) * v.vw * 0.6, y: v.y + v.vh - 4, vx: (Math.random() - 0.5) * 120, vy: -40 - Math.random() * 60, t: 0.6, c: 'rgba(130,130,138,0.5)', s: 6 + (Math.random() * 5 | 0), g: -20, dust: true }); }
      if (r.swear <= 0) { r.swear = 0.45 + Math.random() * 0.35; sfx('swear'); r.cuss = ['$!?#', '!!$%', '?!$!', '%$#!', '*!?$'][Math.random() * 5 | 0].replace(/[#%*]/g, '!'); r.cussT = 0; }
    }
    if (r.cuss) r.cussT += dt;
    if (r.t > RAID.fight && !r.revSfx) { r.revSfx = true; sfx('rev'); r.cuss = null; }
    if (r.t > RAID.rev - 0.15 && r.t < RAID.rev + 1.0) {
      // клубы пыли из-под колёс и там, где стоял фургон
      r.dust -= dt;
      if (r.dust <= 0) {
        r.dust = 0.03;
        const v = vanGeom(), H = window.innerHeight;
        const rear = v.dir > 0 ? v.x : v.x + v.vw;
        for (let i = 0; i < 3; i++) {
          const near = r.t < RAID.rev + 0.5 ? v.wc + (Math.random() - 0.5) * v.vw : rear;
          sparks.push({ x: near - fx0 + (Math.random() - 0.5) * 30, y: H - 6 - Math.random() * v.vh * 0.5, vx: -v.dir * (60 + Math.random() * 160), vy: -20 - Math.random() * 70, t: 1.3 + Math.random() * 1.2, c: Math.random() < 0.5 ? 'rgba(120,120,128,0.6)' : 'rgba(95,95,102,0.55)', s: 10 + (Math.random() * 12 | 0), g: -12, dust: true });
        }
      }
    }
    if (r.t > RAID.rev && wolf && !wolf.down) {
      // фургон тронулся — на месте волк лежит, корзина валяется вверх дном
      const g = wolfGeom();
      wolf.down = true; wolf.crawl = 0;
      junk = { x: g.bx + (g.left ? g.p * 2 : -g.p * 2), side: wolf.side };
    }
    if (wolf && wolf.down && r.t > RAID.crawl) {
      // шаг за шагом: кадр сменился — тело продвинулось на ход лапы; после цикла передышка
      const c = wolf.cr || (wolf.cr = { steps: 0, t: -0.35, rest: 0 }); // -0.35 — перевернулся и собрался с силами
      c.t += dt;
      if (c.rest > 0) c.rest -= dt;
      else if (c.t >= CRAWL_FRAME) {
        c.t -= CRAWL_FRAME;
        c.steps++;
        if (c.steps % 2 === 1) c.puff = true;                 // задняя лапа оттолкнулась — пыль
        if (c.steps % 4 === 0) c.rest = CRAWL_REST * (0.7 + Math.random() * 0.6);
      }
      wolf.crawl = 1;
    }
    if (r.t > RAID.gone + 6 || (wolf && wolf.cr && wolf.cr.gone)) { raid = null; wolf = null; wolfOut = true; }
    else if (!wolf && r.t > RAID.gone) { raid = null; wolfOut = true; }
  }
  function drawVan() {
    const v = vanGeom();
    if (v.x > window.innerWidth + 50 || v.x + v.vw < -50) return;
    const q = v.q, L = Math.round(v.vw / q), Hh = Math.round(v.vh / q);
    // в своих клетках: x от зада (0) к носу (L), y сверху вниз; нос смотрит по ходу движения
    const R = (x, y, w, h, c) => {
      ctx.fillStyle = c;
      const sx = v.dir > 0 ? v.x + x * q : v.x + v.vw - (x + w) * q;
      ctx.fillRect(Math.round(sx), Math.round(v.y + y * q), Math.round(w * q), Math.round(h * q));
    };
    const box = Math.round(L * 0.76), cab = L - box, bot = Hh - 2;
    const BODY = shade('#4f5257', LOOK.wolf), DARK = shade('#3a3c40', LOOK.wolf), EDGE = shade('#2a2b2e', LOOK.wolf), LITE = shade('#606369', LOOK.wolf);
    if (LOOK.chroma > 0) { // кайма кинескопа, как у остальных объектов
      ctx.save(); ctx.translate(-2, 0); R(0, 1, L, bot - 1, caR(0.3)); ctx.restore();
      ctx.save(); ctx.translate(2, 0); R(0, 1, L, bot - 1, caB(0.3)); ctx.restore();
    }
    R(0, 1, box, bot - 1, BODY);                       // кузов
    R(0, 0, box, 1, LITE);                              // крыша
    R(Math.round(box * 0.25), -1, Math.round(box * 0.3), 1, EDGE); // багажник на крыше
    // кабина со ступенчатым скошенным лобовым
    R(box, 3, cab - 1, bot - 3, BODY);
    for (let i = 0; i < 3; i++) R(box + cab - 1 - (2 - i), 3 + i, 1, 1, i ? BODY : EDGE);
    R(box + 1, 4, Math.round(cab * 0.55), 3, EDGE);   // боковое стекло, тонированное
    R(box + cab - 2, 5, 1, 3, shade('#24262a', LOOK.wolf)); // лобовое ребром
    R(box, 2, 1, bot - 2, DARK);                        // стык кабины и кузова
    R(Math.round(box * 0.52), 2, 1, bot - 3, DARK);    // сдвижная дверь
    R(1, 2, 1, bot - 3, DARK);                          // задние двери
    R(0, bot - 2, L, 1, DARK);                          // нижний молдинг
    R(-1, bot - 1, 2, 2, EDGE); R(L - 1, bot - 1, 2, 2, EDGE); // бамперы
    R(L - 1, bot - 4, 1, 1, shade('#cfc79a', LOOK.wolf)); // фара (неяркая)
    R(0, 3, 1, 2, shade('#7a2c2c', LOOK.wolf));       // задний фонарь
    // колёса
    [Math.round(L * 0.17), Math.round(L * 0.82)].forEach(cx => {
      R(cx - 2, bot - 1, 5, 4, '#151517'); R(cx - 3, bot, 7, 2, '#151517');
      R(cx - 1, bot, 3, 2, shade('#6a6d72', LOOK.wolf));
    });
    // надпись на борту — по кузову, читается в любую сторону
    const bx0 = v.dir > 0 ? v.x : v.x + cab * q, bwpx = box * q;
    const big = vanText('ФинансДругъ', 'bold', shade('#7c7f86', LOOK.wolf));
    const small = vanText('выездная группа', '', shade('#6b6e75', LOOK.wolf));
    const sc1 = Math.max(1, Math.min(bwpx * 0.8 / big.width, (bot * q) * 0.34 / big.height));
    const sc2 = Math.max(0.6, sc1 * 0.5);
    ctx.imageSmoothingEnabled = false;
    const ty = v.y + (bot * q) * 0.24;
    ctx.drawImage(big, Math.round(bx0 + (bwpx - big.width * sc1) / 2), Math.round(ty), Math.round(big.width * sc1), Math.round(big.height * sc1));
    ctx.drawImage(small, Math.round(bx0 + (bwpx - small.width * sc2) / 2), Math.round(ty + big.height * sc1 + q * 0.5), Math.round(small.width * sc2), Math.round(small.height * sc2));
    // ругань из-за фургона
    if (raid.cuss && raid.t < RAID.fight) speech(v.wc, v.y - q * 2, raid.cuss, raid.cussT, v.wc);
  }
  const vanTextCache = {};
  // мелкий шрифт в маленький холст — при увеличении без сглаживания получаются пиксели
  function vanText(str, weight, color) {
    const key = str + weight + color;
    if (vanTextCache[key]) return vanTextCache[key];
    const c = document.createElement('canvas'), g = c.getContext('2d');
    const font = (weight ? weight + ' ' : '') + '15px "Courier Prime", "Courier New", monospace';
    g.font = font;
    c.width = Math.ceil(g.measureText(str).width) + 2; c.height = 19;
    g.font = font; g.fillStyle = color; g.textBaseline = 'top';
    g.fillText(str, 1, 1);
    // пороговая прозрачность — края без полутонов, честные пиксели
    const im = g.getImageData(0, 0, c.width, c.height), d = im.data;
    for (let i = 3; i < d.length; i += 4) d[i] = d[i] > 110 ? 255 : 0;
    g.putImageData(im, 0, 0);
    return (vanTextCache[key] = c);
  }
  // комиксовый пузырь с хвостиком к точке tailX (для ругани и голоса волка из-за края)
  function speech(cx, bottomY, text, t, tailX) {
    const txt = pixelText(text), sc = Math.max(2, Math.round(C / 9));
    const tw = txt.width * sc, th = txt.height * sc, pad = sc * 3;
    const bw = tw + pad * 2, bh = th + pad * 2;
    let bx = Math.max(6, Math.min(window.innerWidth - bw - 6, cx - bw / 2));
    const by = bottomY - bh - sc * 4;
    const pop = Math.min(1, t / 0.1);
    if (pop <= 0) return;
    ctx.save(); ctx.globalAlpha = pop;
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(bx + sc * 2, by + sc * 2, bw, bh);
    ctx.fillStyle = '#111'; ctx.fillRect(bx + sc, by, bw - sc * 2, bh); ctx.fillRect(bx, by + sc, bw, bh - sc * 2);
    ctx.fillStyle = '#f4f1e6'; ctx.fillRect(bx + sc * 2, by + sc, bw - sc * 4, bh - sc * 2); ctx.fillRect(bx + sc, by + sc * 2, bw - sc * 2, bh - sc * 4);
    const tx = Math.max(bx + sc * 4, Math.min(bx + bw - sc * 8, tailX - sc * 2));
    for (let i = 0; i < 4; i++) {
      const w = (4 - i) * sc;
      ctx.fillStyle = '#111'; ctx.fillRect(tx - sc, by + bh - sc + i * sc, w + sc * 2, sc);
      ctx.fillStyle = '#f4f1e6'; ctx.fillRect(tx, by + bh - sc * 2 + i * sc, w, sc);
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(txt, bx + pad, by + pad, tw, th);
    ctx.restore();
  }
  function drawJunk() {
    if (!junk) return;
    const p = C / 4, H = window.innerHeight, bh = BASKET.length * p, bw = BASKET[0].length * p;
    // перевёрнутая корзина лежит чуть наискось и понемногу уходит за нижний край, не закрывая ряды
    const t = junk.t || 0, sink = Math.max(0, t - 1.2) / 3.5;
    if (sink >= 1) return;
    const tilt = (junk.side === 'left' ? -1 : 1) * 0.21;
    ctx.save();
    ctx.translate(junk.x + bw / 2, H - bh / 2 + sink * (bh + 10));
    ctx.rotate(tilt);
    ctx.scale(1, -1);
    spriteMulti(BASKET, -bw / 2, -bh / 2, p, palShade(WOLF_PAL, LOOK.wolf));
    ctx.restore();
  }
  function drawVoice() {
    if (!voice) return;
    const W = window.innerWidth, H = window.innerHeight;
    const edgeX = voice.side === 'left' ? 0 : W;
    // повыше над нижним краем — над плашкой песни и там, где была голова волка
    speech(voice.side === 'left' ? 110 : W - 110, H - Math.max(190, H * 0.3), voice.text, voice.t, voice.side === 'left' ? 24 : W - 24);
    void edgeX;
  }
  function drawPurge() {
    // лучи: широкое свечение, жёлтое тело, белая сердцевина, дрожат по толщине
    beams.forEach(b => {
      const last = b.hits.length ? b.hits[b.hits.length - 1] : null;
      const cur = b.hits[Math.min(b.hits.length - 1, Math.floor(b.t / 0.03))] || last;
      if (fly && purge) [b.x0, b.y0] = headPos(); // луч идёт из головы, даже когда бабочка сдвинулась
      if (!cur && !b.pt) return;
      const ex = b.pt ? b.pt[0] : cellX(cur[0]), ey = b.pt ? b.pt[1] : cellY(cur[1]);
      const fade = 1 - b.t / b.life, wob = 1 + Math.sin(clock * 90) * 0.25;
      ctx.lineCap = 'round';
      [[18, 'rgba(255,225,60,' + (0.18 * fade) + ')'], [9, 'rgba(255,220,40,' + (0.45 * fade) + ')'], [4, 'rgba(255,240,120,' + fade + ')'], [1.6, 'rgba(255,255,240,' + fade + ')']].forEach(([w, c]) => {
        ctx.strokeStyle = c; ctx.lineWidth = w * wob * (C / 24);
        ctx.beginPath(); ctx.moveTo(b.x0, b.y0); ctx.lineTo(ex, ey); ctx.stroke();
      });
      ctx.lineCap = 'butt';
    });
    // вспышки — пиксельное круглое свечение ступенями: яркое ядро, кольцо потусклее, край
    flashes.forEach(f => {
      const q = f.t / (f.boom ? 0.45 : 0.22);
      const r = f.boom ? f.r * (0.5 + q * 0.7) : C * 0.8;
      const a = (f.boom ? 0.6 : 0.5) * (1 - q) * (1 - q);
      if (a < 0.02) return;
      const px = Math.max(3, Math.round(C / 6));
      const cx = Math.round(f.x / px) * px, cy = Math.round(f.y / px) * px, n = Math.ceil(r / px);
      for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
        const d = Math.hypot(i, j) / n;
        if (d > 1) continue;
        ctx.fillStyle = d < 0.35 ? 'rgba(255,248,205,' + a + ')' : d < 0.7 ? 'rgba(255,205,80,' + a * 0.55 + ')' : 'rgba(255,150,40,' + a * 0.25 + ')';
        ctx.fillRect(cx + i * px, cy + j * px, px, px);
      }
    });
    missiles.forEach(m => {
      m.trail.forEach(([x, y], i) => { const a = i / m.trail.length; ctx.fillStyle = 'rgba(255,' + (140 + a * 100 | 0) + ',40,' + (a * 0.8) + ')'; const z = 2 + a * 3; ctx.fillRect(Math.round(x - z / 2), Math.round(y - z / 2), z, z); });
      const a = Math.atan2(m.vy, m.vx);
      ctx.save(); ctx.translate(m.x, m.y); ctx.rotate(a);
      const p = Math.max(2, C / 10);
      ctx.fillStyle = '#ffe24a'; ctx.fillRect(-p * 2, -p, p * 4, p * 2);
      ctx.fillStyle = '#fff8d0'; ctx.fillRect(p * 2, -p * 0.5, p, p);
      ctx.fillStyle = (clock * 30 | 0) % 2 ? '#ff7a1a' : '#ffb21e'; ctx.fillRect(-p * 3.5, -p * 0.7, p * 1.5, p * 1.4);
      ctx.restore();
    });
    // лёгкое затемнение и вспышки по краям, пока идёт зачистка
    if (purge && purge.t < 0.7) { ctx.fillStyle = 'rgba(255,240,150,' + (0.12 * Math.sin(purge.t / 0.7 * Math.PI)) + ')'; ctx.fillRect(0, 0, window.innerWidth, window.innerHeight); }
  }
  function collapseOld() {
    sfx('collapse');
    gameT = Math.max(0, gameT - 45); // передышка: обвал отбрасывает разгон назад
    clearing = null;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (board[y][x]) {
      falling.push({ x: x * C, y: y * C, vy: 40 + Math.random() * 120, vx: (Math.random() - 0.5) * 30, c: board[y][x] });
      board[y][x] = null;
    }
    if (piece) { piece.cells.forEach(([cx, cy]) => falling.push({ x: (piece.x + cx) * C, y: (piece.y + cy) * C, vy: 80, vx: 0, c: piece.color })); piece = null; }
  }
  // чёрная дыра: кубики вокруг места удара закручиваются и исчезают в точке
  function blackHole(p) {
    const ox = p.x + 1.5, oy = p.y + 1.5, cx = ox * C, cy = oy * C, R = 4.6;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      if (!board[y][x]) continue;
      const dx = x + 0.5 - ox, dy = y + 0.5 - oy, d = Math.hypot(dx, dy);
      if (d > R) continue;
      sucks.push({ x0: x * C, y0: y * C, a: Math.atan2(dy, dx), d: d * C, c: board[y][x], t: -d * 0.04, cx, cy });
      board[y][x] = null;
    }
    p.cells.forEach(([qx, qy]) => sucks.push({ x0: (p.x + qx) * C, y0: (p.y + qy) * C, a: Math.atan2(qy - 1, qx - 1), d: Math.hypot(qx - 1, qy - 1) * C, c: '#191226', t: 0, cx, cy, hole: true }));
    const eaten = sucks.filter(q => !q.hole && q.cx === cx && q.cy === cy).length;
    addScore(5 * eaten, cx, cy - C);
    rings.push({ x: cx, y: cy, t: 0 });
    shake = Math.max(shake, 6); shakeT = 0.45;
    sfx('hole');
  }

  // ── кораблик и пули ──
  function fire() { lastAct = clock; lastShip = clock; used.fire = true; bullets.push({ x: shipX, y: window.innerHeight - C - C * 0.7, vx: 0, vy: -620 }); sfx('shoot'); }
  function burst(x, y, c, n, speed) {
    for (let i = 0; i < (n || 6); i++) sparks.push({ x, y, vx: (Math.random() - 0.5) * (speed || 260), vy: (Math.random() - 0.8) * (speed || 260), t: 0.5, c, s: 4, g: 500 });
  }
  function sparksAt(x, y, dirX) {
    for (let i = 0; i < 9; i++) sparks.push({ x, y, vx: dirX * (80 + Math.random() * 220) + (Math.random() - 0.5) * 80, vy: 40 + Math.random() * 200,
      t: 0.25 + Math.random() * 0.2, c: Math.random() < 0.5 ? '#fff6c0' : '#ffb030', s: 2 + (Math.random() * 2 | 0), g: 700 });
  }
  function hitPiece(b) {
    if (!piece || b.rico) return false;
    const gx = Math.floor(b.x / C), gy = Math.floor(b.y / C);
    const i = piece.cells.findIndex(([cx, cy]) => piece.x + cx === gx && piece.y + cy === gy);
    if (i < 0) return false;
    if (piece.kind === 'hole') { burst((gx + 0.5) * C, (gy + 0.5) * C, '#6a3cff', 5, 120); return true; } // пули тонут в дыре
    if (piece.kind === 'dollar') {
      piece.cells.forEach(([cx, cy]) => burst((piece.x + cx + 0.5) * C, (piece.y + cy + 0.5) * C, '#a8ebe3', 5));
      piece = null; sfx('poof'); return true;
    }
    const xs = piece.cells.map(c => c[0]), minX = Math.min(...xs), maxX = Math.max(...xs);
    const cx = piece.cells[i][0];
    // броня: края защищены, пока цела середина фигуры; кубик неуязвим всегда
    const hasMiddle = piece.cells.some(([x]) => x > minX && x < maxX);
    if (piece.k === 'O' || (hasMiddle && (cx === minX || cx === maxX))) {
      // броня: пуля отскакивает, фигура проворачивается от удара, летят искры
      const leftSide = maxX === minX || piece.k === 'O' ? b.x < (piece.x + (minX + maxX + 1) / 2) * C : cx === minX;
      const dir = leftSide ? 1 : -1; // удар снизу по левому краю поднимает его — поворот по часовой
      b.rico = true; b.vx = (leftSide ? -1 : 1) * (260 + Math.random() * 120); b.vy = 300 + Math.random() * 140;
      b.y = (gy + 1) * C + 1;
      sparksAt(b.x, b.y, leftSide ? -1 : 1);
      sfx('ricochet');
      hint('armor', piece.k === 'O' ? 'КУБИК НЕ ПРОБИТЬ' : 'КРАЯ — БРОНЯ, ПОКА ЦЕЛА СЕРЕДИНА');
      rotate(dir);
      return false; // пуля улетает рикошетом
    }
    piece.cells.splice(i, 1);
    burst((gx + 0.5) * C, (gy + 0.5) * C, piece.color, 10);
    sfx('hit');
    if (!piece.cells.length) { addScore(60, (gx + 0.5) * C, gy * C); piece = null; } // кубик 10 + добил фигуру 50
    else addScore(10, (gx + 0.5) * C, gy * C);
    return true;
  }

  // ── волк с корзинкой ──
  const WOLF_STAY = 1.5;
  const EXCUSES = ['ДА-ДА, СЕЙЧАС', 'УЖЕ БЕГУ!', 'ЩАС-ЩАС...', 'ИДУ, ИДУ', 'ОДНУ МИНУТКУ', 'Я НА БОЛЬНИЧНОМ', 'НЕ СЕГОДНЯ', 'МИНУТОЧКУ...', 'ПОЗЖЕ, ПОЗЖЕ', 'КТО ЗДЕСЬ?'];
  function callWolf(side, talk) {
    if (raid) return;
    if (wolfOut) {
      // волк после наезда не выходит — только отвечает из-за края экрана
      if (talk) return;
      if (voice && voice.t < 1.2) return;
      lastAct = clock;
      let text; do { text = EXCUSES[Math.random() * EXCUSES.length | 0]; } while (voice && text === voice.text && EXCUSES.length > 1);
      voice = { text, t: 0, side };
      sfx('talk');
      return;
    }
    if (wolf && wolf.t < wolf.stay) return;
    if (!talk) { lastAct = clock; used.wolf = true; }
    wolf = { side, t: 0, caught: null, talk: !!talk, stay: talk ? 3.4 : WOLF_STAY };
    sfx(talk ? 'talk' : 'wolf');
  }
  // свой пиксельный волк (не мультяшный персонаж): # мех, + тень, o глаз и нос, w грудь
  const WOLF = [
    '......#......#..........',
    '......##....##..........',
    '......#+#..#+#..........',
    '......#++##++#..........',
    '.....##########.........',
    '.....####o######........',
    '.....############.......',
    '.....##############.....',
    '.....###############oo..',
    '......######++++++++....',
    '......########+.........',
    '.......######...........',
    '.......#wwww##..........',
    '......##wwwww##.........',
    '.....###wwwww######.....',
    '....####wwwww########...',
    '..+.####wwwww##.....##..',
    '.++.###wwwwww##.........',
    '++..###wwwwww##.........',
    '+...###wwwwww##.........',
    '.....###wwww###.........',
    '.....##########.........',
    '.....####..####.........',
    '.....###....###.........',
    '.....###....###.........',
    '.....###....###.........',
    '.....##......##.........',
    '.....##......##.........',
    '....###......###........',
    '...####.....#####.......',
  ];
  // избитый волк ползёт на брюхе, морда вправо; 4 кадра шага: ближняя передняя вперёд → подтянулся →
  // дальняя передняя вперёд → подтянулся. Задние лапы толкают в противофазе. Нижний ряд — земля.
const WOLF_CRAWL = [    ['....................#......#.........','....................##....##.........','....................#+#..#+#.........','....................#++##++#.........','...................##########........','.........#######...####o######.......','.......##+++++++###############......','......###########################....','.....#############################oo.','....######################++++++++...','..#########wwwwwwww#########+........','##.#.#####+wwwwwwwwww#www###.........','+....++++##............++..###.......','...+++....##...........++....###.....','++++......###.........+++......####..'],
    ['.....................................','....................#......#.........','....................##....##.........','....................#+#..#+#.........','....................#++##++#.........','...................##########........','.........#######...####o######.......','.......##+++++++###############......','......###########################....','....##############################oo.','..#########wwwwwwww#######++++++++...','##.#.#####+wwwwwwwww##www###+........','+......##+...............+##.........','.......##.................##.........','.....###...................###.......'],
    ['....................#......#.........','....................##....##.........','....................#+#..#+#.........','....................#++##++#.........','...................##########........','.........#######...####o######.......','.......##+++++++###############......','......###########################....','.....#############################oo.','....######################++++++++...','..#########wwwwwwww#########+........','##.#.#####+wwwwwwwwww#www##..........','+....###..++............##++++.......','...###....++...........##....+++.....','####......+++.........###......++++..'],
    ['.....................................','....................#......#.........','....................##....##.........','....................#+#..#+#.........','....................#++##++#.........','...................##########........','.........#######...####o######.......','.......##+++++++###############......','......###########################....','....##############################oo.','..#########wwwwwwww#######++++++++...','##.#.#####+wwwwwwwww##www###+........','+......##+...............+##.........','.......##.................##.........','.....###...................###.......']];
  const CRAWL_STEP = 5;      // на столько клеток спрайта тело уходит вперёд за кадр — ровно ход упёртой лапы
  const CRAWL_FRAME = 0.15;  // длительность кадра шага, с
  const CRAWL_REST = 0.32;   // передышка после полного цикла — избит
  const BASKET = [
    'bbbbbbbbbbbbbbbbbb',
    'bdbdbdbdbdbdbdbdbd',
    '.bbbbbbbbbbbbbbbb.',
    '.bdbdbdbdbdbdbdbd.',
    '..bbbbbbbbbbbbbb..',
    '..bdbdbdbdbdbdbd..',
    '...bbbbbbbbbbbb...',
  ];
  const WOLF_PAL = { '#': '#c9d4b8', '+': '#8f9a80', 'o': '#2a2e26', 'w': '#e4e8d6', 'b': '#d8b070', 'd': '#9c7a40' };
  // светящийся доллар 8×12 пикселей на 2×3 клетки
  const DOLLAR = [
    '...##...', '.######.', '##.##.##', '##.##...', '.#####..', '..#####.', '...##.##', '##.##.##', '.######.', '...##...', '...##...', '........',
  ];
  // волк выходит из-за края экрана, стоит на нижней кромке, корзинка заходит в поле на 3 колонки
  function wolfGeom() {
    const p = C / 4, ww = WOLF[0].length * p, wh = WOLF.length * p, H = window.innerHeight;
    const t = wolf.t, inK = Math.min(1, t / 0.3), outK = t > wolf.stay ? Math.min(1, (t - wolf.stay) / 0.35) : 0;
    const k = (1 - Math.pow(1 - inK, 3)) * (1 - outK);
    const left = wolf.side === 'left';
    const bw = BASKET[0].length * p, bh = BASKET.length * p;
    const reach = ww - 3 * p;
    const edgeL = fx0, edgeR = fx0 + cols * C;
    const restBx = left ? edgeL + 3 * C - bw : edgeR - 3 * C;
    const hideBx = left ? -bw - reach : window.innerWidth + reach;
    const bx = hideBx + (restBx - hideBx) * k;
    const x0 = left ? bx - reach : bx + bw + reach; // спина волка
    const top = H - wh * 0.8; // волк ниже: пятая часть уходит за нижний край
    return { p, ww, wh, top, x0, left, bx, by: top + 14 * p, bw, bh };
  }
  // ── лимонная бабочка: летает сама, управлять и сбить нельзя, от пуль уворачивается ──
  // лимонница (крушинница): большие передние крылья с острым кончиком и оранжевым пятном,
  // округлые задние — светлее, с оранжевой точкой; туловище и усики прежние. 18×13
  const FLY_FRAMES = [[
"......y....y......",
"##.....y..y.....##",
"#####........#####",
"#ooooo##yy##ooooo#",
"#ooooo##yy##ooooo#",
"#oooo###yy###oooo#",
".#####ggyygg#####.",
"..ggggggyygggggg..",
".gggogggyygggoggg.",
".gggggggyyggggggg.",
"..gggggg..gggggg..",
"...ggggg..ggggg...",
".....gg....gg.....",
],[
"......y....y......",
"...##..y..y..##...",
"...####....####...",
"...#ooo#yy#ooo#...",
"...#ooo#yy#ooo#...",
"...#oo##yy##oo#...",
"....###gyyg###....",
"....ggggyygggg....",
"....goggyyggog....",
"....ggggyygggg....",
".....ggg..ggg.....",
"......gg..gg......",
"..................",
],[
"......y....y......",
".......y..y.......",
"......#....#......",
"......##yy##......",
"......##yy##......",
"......##yy##......",
"......##yy##......",
"......ggyygg......",
"......ggyygg......",
"......ggyygg......",
".......g..g.......",
"..................",
"..................",
]];
  const FLY_PAL = { '#': '#f2e35a', '+': '#fff6a0', 'o': '#eea12c', 'g': '#e3ea86', 'y': '#6b5a20' };
  function newFly() {
    const W = window.innerWidth, H = window.innerHeight, e = Math.random() * 4 | 0;
    const x = e === 0 ? -60 : e === 1 ? W + 60 : Math.random() * W;
    const y = e === 2 ? -60 : e === 3 ? H + 60 : Math.random() * H * 0.8;
    return { x, y, vx: 0, vy: 0, tx: W * (0.2 + Math.random() * 0.6), ty: H * (0.15 + Math.random() * 0.5), retarget: 2 + Math.random() * 2, ph: Math.random() * 6 };
  }
  function stepFly(dt) {
    const W = window.innerWidth, H = window.innerHeight, f = fly;
    f.retarget -= dt;
    if (f.retarget <= 0) { f.tx = W * (0.08 + Math.random() * 0.84); f.ty = H * (0.08 + Math.random() * 0.62); f.retarget = 2 + Math.random() * 3; }
    let ax = (f.tx - f.x) * 0.9, ay = (f.ty - f.y) * 0.9;
    ay += Math.sin(clock * 3 + f.ph) * 160; // порхание вверх-вниз
    if (purge) { ax = (f.tx - f.x) * 14 - f.vx * 5; ay = (f.ty - f.y) * 14 - f.vy * 5; }
    // увёртывание: пуля рядом и летит к ней — резкий рывок вбок и вверх
    if (!purge) bullets.forEach(b => {
      const bx = fx0 + b.x, dx = f.x - bx, dy = f.y - b.y;
      if (Math.abs(dx) < C * 3 && dy < 0 && dy > -C * 9 && b.vy < 0) { ax += (dx >= 0 ? 1 : -1) * 5200; ay -= 900; }
    });
    f.vx += ax * dt; f.vy += ay * dt;
    const sp = Math.hypot(f.vx, f.vy), max = purge ? 1100 : 520;
    if (sp > max) { f.vx *= max / sp; f.vy *= max / sp; }
    f.vx *= Math.exp(-dt * 1.4); f.vy *= Math.exp(-dt * 1.4);
    f.x += f.vx * dt; f.y += f.vy * dt;
    f.x = Math.max(-80, Math.min(W + 80, f.x)); f.y = Math.max(-80, Math.min(H - C * 2.5, f.y));
  }
  function drawFly() {
    if (!fly) return;
    const p = Math.max(3, C / 6), seq = [0, 1, 2, 1], fr = FLY_FRAMES[seq[Math.floor(clock * (purge ? 22 : 11) + fly.ph) % 4]];
    if (!purge) aimA *= Math.exp(-0.06); // после боя плавно выпрямляется
    ctx.save();
    ctx.translate(fly.x, fly.y);
    ctx.rotate(aimA);
    if (purge) { // мягкое круглое свечение боевого режима
      const a = 0.14 + 0.07 * Math.sin(clock * 20), n = 11;
      for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
        const d = Math.hypot(i, j) / n;
        if (d > 1) continue;
        ctx.fillStyle = 'rgba(255,235,110,' + (d < 0.5 ? a : a * 0.45) + ')';
        ctx.fillRect(i * p - p / 2, j * p - p / 2, p, p);
      }
    }
    spriteMulti(fr, -9 * p, -6 * p, p, FLY_PAL);
    ctx.restore();
  }
  // ── пузырь с пиксельным текстом ──
  // свой пиксельный шрифт 5×7 (+ хвостик вниз) для фразы волка: чёткие буквы, без полутонов
  const GLYPHS = {
    'Н': ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#', '.....'],
    'а': ['.....', '.....', '.###.', '....#', '.####', '#...#', '.####', '.....'],
    'д': ['.....', '.....', '..##.', '.#.#.', '.#.#.', '#..#.', '#####', '#...#'],
    'о': ['.....', '.....', '.###.', '#...#', '#...#', '#...#', '.###.', '.....'],
    'ч': ['.....', '.....', '#...#', '#...#', '.####', '....#', '....#', '.....'],
    'т': ['.....', '.....', '#####', '..#..', '..#..', '..#..', '..#..', '.....'],
    '-': ['.....', '.....', '.....', '.....', '.###.', '.....', '.....', '.....'],
    'е': ['.....', '.....', '.###.', '#...#', '#####', '#....', '.###.', '.....'],
    'л': ['.....', '.....', '..###', '.#..#', '.#..#', '.#..#', '#...#', '.....'],
    'ь': ['.....', '.....', '#....', '#....', '####.', '#...#', '####.', '.....'],
    'у': ['.....', '.....', '#...#', '#...#', '#...#', '.####', '....#', '.###.'],
    'ф': ['..#..', '..#..', '.###.', '#.#.#', '#.#.#', '.###.', '..#..', '..#..'],
    '!': ['..#..', '..#..', '..#..', '..#..', '..#..', '.....', '..#..', '.....'],
    ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....', '.....'],
  };
  // заглавные, цифры, стрелки и знаки — для счётчиков и подсказок (строки пикселей через пробел)
  const UPPER = {
    'А': '.###. #...# #...# ##### #...# #...# #...#',
    'Б': '##### #.... #.... ####. #...# #...# ####.',
    'В': '####. #...# #...# ####. #...# #...# ####.',
    'Г': '##### #.... #.... #.... #.... #.... #....',
    'Д': '..##. .#.#. .#.#. .#.#. #..#. ##### #...#',
    'Е': '##### #.... #.... ####. #.... #.... #####',
    'Ё': '.#.#. ..... ##### #.... ####. #.... #####',
    'Ж': '#.#.# #.#.# .###. ..#.. .###. #.#.# #.#.#',
    'З': '.###. #...# ....# ..##. ....# #...# .###.',
    'И': '#...# #...# #..## #.#.# ##..# #...# #...#',
    'Й': '.#.#. #...# #..## #.#.# ##..# #...# #...#',
    'К': '#...# #..#. #.#.. ##... #.#.. #..#. #...#',
    'Л': '..### .#..# .#..# .#..# .#..# .#..# #...#',
    'М': '#...# ##.## #.#.# #.#.# #...# #...# #...#',
    'Н': '#...# #...# #...# ##### #...# #...# #...#',
    'О': '.###. #...# #...# #...# #...# #...# .###.',
    'П': '##### #...# #...# #...# #...# #...# #...#',
    'Р': '####. #...# #...# ####. #.... #.... #....',
    'С': '.###. #...# #.... #.... #.... #...# .###.',
    'Т': '##### ..#.. ..#.. ..#.. ..#.. ..#.. ..#..',
    'У': '#...# #...# #...# .#### ....# #...# .###.',
    'Ф': '..#.. .###. #.#.# #.#.# #.#.# .###. ..#..',
    'Х': '#...# #...# .#.#. ..#.. .#.#. #...# #...#',
    'Ц': '#..#. #..#. #..#. #..#. #..#. #..#. ##### ....#',
    'Ч': '#...# #...# #...# .#### ....# ....# ....#',
    'Ш': '#.#.# #.#.# #.#.# #.#.# #.#.# #.#.# #####',
    'Щ': '#.#.# #.#.# #.#.# #.#.# #.#.# #.#.# ##### ....#',
    'Ъ': '##... .#... .#... .###. .#..# .#..# .###.',
    'Ы': '#...# #...# #...# ##..# #.#.# #.#.# ##..#',
    'Ь': '#.... #.... #.... ####. #...# #...# ####.',
    'Э': '.###. #...# ....# .#### ....# #...# .###.',
    'Ю': '#..#. #.#.# #.#.# ###.# #.#.# #.#.# #..#.',
    'Я': '.#### #...# #...# .#### ..#.# .#..# #...#',
    '0': '.###. #...# #..## #.#.# ##..# #...# .###.',
    '1': '..#.. .##.. ..#.. ..#.. ..#.. ..#.. .###.',
    '2': '.###. #...# ....# ..##. .#... #.... #####',
    '3': '##### ...#. ..#.. ...#. ....# #...# .###.',
    '4': '...#. ..##. .#.#. #..#. ##### ...#. ...#.',
    '5': '##### #.... ####. ....# ....# #...# .###.',
    '6': '..##. .#... #.... ####. #...# #...# .###.',
    '7': '##### ....# ...#. ..#.. .#... .#... .#...',
    '8': '.###. #...# #...# .###. #...# #...# .###.',
    '9': '.###. #...# #...# .#### ....# ...#. .##..',
    ' ': '..... ..... ..... ..... ..... ..... .....',
    '.': '..... ..... ..... ..... ..... ..... ..#..',
    ',': '..... ..... ..... ..... ..... ..#.. ..#.. .#...',
    ':': '..... ..#.. ..#.. ..... ..#.. ..#.. .....',
    '!': '..#.. ..#.. ..#.. ..#.. ..#.. ..... ..#..',
    '?': '.###. #...# ....# ..##. ..#.. ..... ..#..',
    '-': '..... ..... ..... .###. ..... ..... .....',
    '—': '..... ..... ..... ##### ..... ..... .....',
    '·': '..... ..... ..... ..#.. ..... ..... .....',
    '<': '...#. ..#.. .#... #.... .#... ..#.. ...#.',
    '>': '.#... ..#.. ...#. ....# ...#. ..#.. .#...',
    '←': '..... ..#.. .#... ##### .#... ..#.. .....',
    '→': '..... ..#.. ...#. ##### ...#. ..#.. .....',
    '↑': '..#.. .###. #.#.# ..#.. ..#.. ..#.. ..#..',
    '↓': '..#.. ..#.. ..#.. ..#.. #.#.# .###. ..#..',
    '+': '..... ..#.. ..#.. ##### ..#.. ..#.. .....',
    '(': '...#. ..#.. .#... .#... .#... ..#.. ...#.',
    ')': '.#... ..#.. ...#. ...#. ...#. ..#.. .#...',
    '$': '..#.. .#### #.#.. .###. ..#.# ####. ..#..'
  };
  Object.keys(UPPER).forEach(k => { if (!GLYPHS[k]) GLYPHS[k] = UPPER[k].split(' '); });
  const textCache = {};
  function pixelText(str, color) {
    const key = str + '|' + (color || '#111');
    if (textCache[key]) return textCache[key];
    const chars = [...str], c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = Math.max(1, chars.length * 6 - 1); c.height = 8;
    g.fillStyle = color || '#111';
    chars.forEach((ch, k) => (GLYPHS[ch] || GLYPHS[ch.toUpperCase()] || GLYPHS[' ']).forEach((row, y) => {
      for (let x = 0; x < 5; x++) if (row[x] === '#') g.fillRect(k * 6 + x, y, 1, 1);
    }));
    return (textCache[key] = c);
  }
  // пиксельная строка с ореолами каналов, как всё остальное на экране
  function drawText(str, x, y, sc, color, align) {
    const t = pixelText(str, color), w = t.width * sc, h = t.height * sc;
    const X = Math.round(align === 'center' ? x - w / 2 : align === 'right' ? x - w : x);
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha *= 0.45;
    ctx.drawImage(pixelText(str, '#ff2a50'), X - 2, y, w, h);
    ctx.drawImage(pixelText(str, '#2a9cff'), X + 2, y, w, h);
    ctx.globalAlpha /= 0.45;
    ctx.drawImage(t, X, y, w, h);
    return w;
  }
  function drawBubble(g, text, t0) {
    const txt = pixelText(text || 'Надо что-то делать!'), sc = Math.max(2, Math.round(C / 9));
    const tw = txt.width * sc, th = txt.height * sc, pad = sc * 3;
    const bw = tw + pad * 2, bh = th + pad * 2;
    const headX = g.left ? g.x0 + 12 * g.p : g.x0 - 12 * g.p;
    let bx = g.left ? headX : headX - bw;
    bx = Math.max(6, Math.min(window.innerWidth - bw - 6, bx));
    const by = g.top - bh - g.p * 3;
    const pop = Math.min(1, ((t0 === undefined ? wolf.t - 0.3 : t0)) / 0.12);
    if (pop <= 0 || wolf.t > wolf.stay) return;
    ctx.save(); ctx.globalAlpha = pop;
    // тень, рамка со «ступенчатыми» углами, хвостик к голове
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(bx + sc * 2, by + sc * 2, bw, bh);
    ctx.fillStyle = '#111'; ctx.fillRect(bx + sc, by, bw - sc * 2, bh); ctx.fillRect(bx, by + sc, bw, bh - sc * 2);
    ctx.fillStyle = '#f4f1e6'; ctx.fillRect(bx + sc * 2, by + sc, bw - sc * 4, bh - sc * 2); ctx.fillRect(bx + sc, by + sc * 2, bw - sc * 2, bh - sc * 4);
    const tx = Math.max(bx + sc * 4, Math.min(bx + bw - sc * 8, headX - sc * 2));
    for (let i = 0; i < 4; i++) {
      const w = (4 - i) * sc, x = g.left ? tx + i * sc : tx + i * sc * 0 + (3 - i) * 0;
      ctx.fillStyle = '#111'; ctx.fillRect(x - sc, by + bh - sc + i * sc, w + sc * 2, sc);
      ctx.fillStyle = '#f4f1e6'; ctx.fillRect(x, by + bh - sc * 2 + i * sc, w, sc);
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(txt, bx + pad, by + pad, tw, th);
    ctx.restore();
  }
  function wolfCatch() {
    if (!piece || wolf.caught) return;
    const g = wolfGeom();
    const band = g.left ? [0, 2] : [cols - 3, cols - 1];
    const over = piece.cells.some(([cx]) => piece.x + cx >= band[0] && piece.x + cx <= band[1]);
    const low = Math.max(...piece.cells.map(([, cy]) => piece.y + cy));
    const bottom = (low + 1) * C;
    if (!over || bottom < g.by - 6 * C || bottom > g.by + g.p * 3) return;
    const xs = piece.cells.map(([cx]) => cx), ys = piece.cells.map(([, cy]) => cy);
    const mx = Math.min(...xs), my = Math.min(...ys);
    wolf.caught = {
      kind: piece.kind,
      cells: piece.cells.map(([cx, cy]) => [fx0 + (piece.x + cx) * C, (piece.y + cy) * C]),
      rel: piece.cells.map(([cx, cy]) => [cx - mx, cy - my]),
      w: Math.max(...xs) - mx + 1, h: Math.max(...ys) - my + 1, c: piece.color, t: 0,
    };
    piece = null;
    sfx(wolf.caught.kind === 'dollar' ? 'coin' : 'catch');
    const k = wolf.caught.kind, px = wolf.caught.cells[0][0] - fx0, py = wolf.caught.cells[0][1];
    addScore(k === 'dollar' ? 150 : k === 'hole' ? 50 : 5 * wolf.caught.cells.length, px, py);
    if (wolf.caught.kind === 'dollar' && ++dollarsCaught >= 3) {
      // третий доллар — за волком уже едут
      raid = { t: -0.7, side: wolf.side, hit: 0, swear: 0, dust: 0 };
      wolf.stay = 1e6;
      wolf.say = null;
      return;
    }
    // иногда, поймав доллар, волк радуется вслух
    if (wolf.caught.kind === 'dollar' && Math.random() < 0.55) { wolf.say = 'Ауф!'; wolf.sayT = 0; wolf.stay = Math.max(wolf.stay, wolf.t + 1.5); }
  }

  function onKey(e) {
    if (!active) return;
    const k = e.key;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(k)) return;
    if (e.target && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))) return;
    e.preventDefault(); e.stopImmediatePropagation(); // стрелки — фигурам, а не листанию сцен
    if (!muted) audio();
    lastAct = clock;
    if (!piece) return;
    if (k === 'ArrowLeft' || k === 'ArrowRight') used.move = true;
    if (k === 'ArrowUp') used.rotate = true;
    if (k === ' ') used.drop = true;
    if (k === 'ArrowLeft') move(-1);
    else if (k === 'ArrowRight') move(1);
    else if (k === 'ArrowUp') rotate(1);
    else if (k === 'ArrowDown') { if (!collides(piece, 0, 1)) { piece.y++; fallT = 0; addScore(1); } }
    else if (k === ' ') { sfx('drop'); hardDrop(); }
  }

  // ── шаг ──
  function step(dt) {
    const speed = BASE_SPEED + extra;
    extra *= Math.exp(-dt / 0.55);
    if (Math.abs(extra) < 1) extra = 0;
    offset += speed * dt;
    const H = window.innerHeight;
    if (offset > rollH + H) offset = 0;
    if (offset < 0) { offset = 0; if (extra < 0) extra = 0; }

    if (clearing) { clearing.t += dt; if (clearing.t >= CLEAR_STEP * CLEAR_STEPS) finishClear(); }
    if (areT > 0) areT -= dt;
    if (purge) stepPurge(dt);
    else { beams.forEach(b => { b.t += dt; }); beams = beams.filter(b => b.t < b.life); }
    stepUi(dt);
    // вспышки гаснут всегда — и после конца боя тоже
    flashes.forEach(f => { f.t += dt; });
    flashes = flashes.filter(f => f.t < (f.boom ? 0.45 : 0.22));
    if (!piece && !falling.length && !clearing && areT <= 0 && !sucks.length && !purge) spawn();
    gameT += dt;
    if (piece) {
      fallT += dt;
      if (fallT >= fallInterval()) { fallT = 0; if (!collides(piece, 0, 1)) { piece.y++; lockT = 0; } }
      if (piece && collides(piece, 0, 1)) { lockT += dt; if (lockT > 0.45) { lockT = 0; lock(false); } }
    }
    falling.forEach(f => { f.vy += 900 * dt; f.y += f.vy * dt; f.x += f.vx * dt; });
    falling = falling.filter(f => f.y < H + C);
    sucks.forEach(s => { s.t += dt; });
    sucks = sucks.filter(s => s.t < 0.9);
    rings.forEach(r => { r.t += dt; });
    rings = rings.filter(r => r.t < 1.0);

    shipX += (shipTX - shipX) * Math.min(1, dt * 10);
    shipX = Math.max(C * 0.8, Math.min(cols * C - C * 0.8, shipX));
    if (fireHeld) { fireT += dt; if (fireT > 0.22) { fireT = 0; fire(); } }
    // чёрная дыра затягивает пули — и летящие в неё, и пролетающие рядом
    const wells = [];
    if (piece && piece.kind === 'hole') wells.push([(piece.x + 1.5) * C, (piece.y + 1.5) * C]);
    rings.forEach(r => { if (r.t < 0.75) wells.push([r.x, r.y]); });
    bullets.forEach(b => {
      for (const [hx, hy] of wells) {
        const dx = hx - b.x, dy = hy - b.y, d = Math.hypot(dx, dy) || 1, R = C * 5;
        if (d > R) continue;
        const k = 1 - d / R;
        const pull = 14000 * k + 2600;
        b.vx += dx / d * pull * dt; b.vy += dy / d * pull * dt;
        b.vx += -dy / d * 1800 * k * dt; b.vy += dx / d * 1800 * k * dt; // закручивает по спирали
        const drag = Math.exp(-dt * 6 * k);                              // вязнет — не проскочит мимо
        b.vx *= drag; b.vy *= drag;
        b.pulled = true;
        if (d < C * 0.7) { b.dead = true; sparks.push({ x: hx, y: hy, vx: (Math.random() - 0.5) * 60, vy: (Math.random() - 0.5) * 60, t: 0.3, c: '#8a5cff', s: 3, g: 0 }); }
      }
      b.x += b.vx * dt; b.y += b.vy * dt;
    });
    bullets = bullets.filter(b => !b.dead);
    bullets = bullets.filter(b => b.y > -10 && b.y < H + 10 && b.x > -C * 4 && b.x < cols * C + C * 4 && !hitPiece(b));
    sparks.forEach(s => { s.t -= dt; s.vy += (s.g || 500) * dt; s.x += s.vx * dt; s.y += s.vy * dt; if (s.dust) s.vx *= Math.exp(-dt * 3); });
    sparks = sparks.filter(s => s.t > 0);
    pops.forEach(q => { q.t += dt; });
    pops = pops.filter(q => q.t < 1.1);
    if (shakeT > 0) shakeT -= dt; else shake = 0;

    if (raid) stepRaid(dt);
    if (junk) junk.t = (junk.t || 0) + dt;
    if (voice) { voice.t += dt; if (voice.t > 1.8) voice = null; }
    if (wolf) {
      wolf.t += dt;
      if (!wolf.talk && !raid && wolf.t > 0.3 && wolf.t < wolf.stay) wolfCatch();
      if (wolf.caught) wolf.caught.t += dt;
      if (wolf.say) wolf.sayT += dt;
      if (!wolf.talk && wolf.t > wolf.stay - 0.05 && !wolf.caught && !wolf.missed) { wolf.missed = true; sfx('miss'); hint('edge', 'ВОЛК ЛОВИТ ТОЛЬКО У КРАЯ ПОЛЯ'); }
      if (wolf.t > wolf.stay + 0.4) wolf = null;
    }
    // подсказка волка: первая фигура почти на полу, а игрок ничего не трогал;
    // потом — изредка, если игрок долго бездействует
    if (!wolf && piece && !wolfOut && !raid) {
      const low = Math.max(...piece.cells.map(([, cy]) => piece.y + cy));
      const side = Math.random() < 0.5 ? 'left' : 'right';
      if (!firstHint && spawned === 1 && lastAct === 0 && low >= rows - 3) { firstHint = true; callWolf(side, true); nextHint = clock + 25 + Math.random() * 20; }
      else if (clock - lastAct > 18 && clock > nextHint && firstHint) { callWolf(side, true); nextHint = clock + 22 + Math.random() * 30; }
      else if (!firstHint && lastAct > 0) firstHint = true; // игрок уже играет — первая подсказка не нужна
    }
    // подсказки: по времени — то, чем игрок ещё не пользовался
    if (clock > 3 && !used.move) hint('move', '← → ДВИГАТЬ ФИГУРУ');
    if (clock > 8 && !used.rotate) hint('rotate', '↑ ПОВЕРНУТЬ');
    if (clock > 13 && !used.drop) hint('drop', 'ПРОБЕЛ — УРОНИТЬ СРАЗУ');
    if (clock > 18 && !used.fire) hint('fire', 'ЛЕВАЯ КНОПКА — ВЫСТРЕЛ');
    if (clock > 26 && !used.wheel) hint('wheel', 'КОЛЁСИКО — ЛИСТАТЬ ТИТРЫ');
    if (clock > 34 && !used.wolf) hint('wolf', 'ПРАВАЯ КНОПКА — ПОЗВАТЬ ВОЛКА');
    if (purge) { /* во время боя подсказки ждут */ }
    else if (hintNow) { hintNow.t += dt; if (hintNow.t > 4.2) { hintNow = null; hintGap = 2.5; } }
    else if (hintGap > 0) hintGap -= dt;
    else if (hintQueue.length) {
      const h = hintQueue.shift();
      // подсказка про то, чем игрок уже успел воспользоваться, не нужна
      const done = { move: used.move, rotate: used.rotate, drop: used.drop, fire: used.fire, wheel: used.wheel, wolf: used.wolf };
      if (!done[h.key]) { hintNow = { key: h.key, text: h.text, t: 0 }; hintsShown[h.key] = true; }
    }
    // бабочка
    if (!fly && clock > 10) fly = newFly();
    if (fly) stepFly(dt);
    {
    }
  }

  // ── рисование: крупные пиксели, сдвиг цветовых каналов как на кинескопе ──
  // ── Яркость элементов игры (настраивает автор, хранится вместе с титулом) ──
  const LOOK_DEF = { walls: 100, pieces: 100, ship: 100, bullets: 100, wolf: 100, chroma: 100 };
  let LOOK = Object.assign({}, LOOK_DEF), lookTouched = false;
  const shadeCache = new Map();
  function shade(c, k) {
    if (k === 100 || typeof c !== 'string' || c[0] !== '#' || c.length !== 7) return c;
    const key = c + k;
    let v = shadeCache.get(key);
    if (!v) {
      const f = k / 100;
      v = '#' + [1, 3, 5].map(i => Math.max(0, Math.min(255, Math.round(parseInt(c.slice(i, i + 2), 16) * f))).toString(16).padStart(2, '0')).join('');
      shadeCache.set(key, v);
    }
    return v;
  }
  function palShade(pal, k) {
    if (k === 100) return pal;
    const o = {};
    for (const key in pal) o[key] = shade(pal[key], k);
    return o;
  }
  // цветные «хвосты» кинескопа (сдвиг каналов) у всех объектов игры — одна общая яркость
  const caR = a => 'rgba(255,30,70,' + Math.min(1, a * LOOK.chroma / 100).toFixed(3) + ')';
  const caB = a => 'rgba(30,150,255,' + Math.min(1, a * LOOK.chroma / 100).toFixed(3) + ')';
  function block(x, y, c, s, glow) {
    if (!glow) c = shade(c, LOOK.pieces);
    s = s || C;
    if (LOOK.chroma > 0) {
      ctx.fillStyle = caR(0.38); ctx.fillRect(x - 2, y, s, s);
      ctx.fillStyle = caB(0.38); ctx.fillRect(x + 2, y, s, s);
    }
    ctx.fillStyle = c; ctx.fillRect(x, y, s, s);
    ctx.fillStyle = glow ? 'rgba(170,120,255,0.55)' : 'rgba(255,255,255,0.32)'; ctx.fillRect(x + 2, y + 2, Math.max(2, s / 5), Math.max(2, s / 5));
    ctx.fillStyle = glow ? 'rgba(120,80,255,0.3)' : 'rgba(255,255,255,0.12)'; ctx.fillRect(x + 2, y + 2, s - 4, 2);
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(x, y + s - 2, s, 2); ctx.fillRect(x + s - 2, y, 2, s);
  }
  function sprite(rows_, x, y, p, color, plain) {
    if (!plain && LOOK.chroma > 0) { sprite(rows_, x - 2, y, p, caR(0.4), true); sprite(rows_, x + 2, y, p, caB(0.4), true); }
    ctx.fillStyle = color;
    rows_.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] !== '.') ctx.fillRect(Math.round(x + i * p), Math.round(y + j * p), Math.ceil(p), Math.ceil(p)); });
  }
  function spriteMulti(rows_, x, y, p, pal) {
    if (LOOK.chroma > 0) {
      sprite(rows_, x - 2, y, p, caR(0.35), true);
      sprite(rows_, x + 2, y, p, caB(0.35), true);
    }
    rows_.forEach((r, j) => { for (let i = 0; i < r.length; i++) { const c = pal[r[i]]; if (!c) continue; ctx.fillStyle = c; ctx.fillRect(Math.round(x + i * p), Math.round(y + j * p), Math.ceil(p), Math.ceil(p)); } });
  }
  function drawDollar(x, y, scale) {
    const p = C / 8 * (scale || 1);
    const pulse = 0.6 + 0.4 * Math.sin(clock * 7);
    // свечение — ступенчатыми пиксельными ореолами
    ctx.fillStyle = 'rgba(140,230,220,' + (0.10 * pulse) + ')'; ctx.fillRect(x - p * 3, y - p * 2, p * 14, p * 16);
    ctx.fillStyle = 'rgba(140,230,220,' + (0.16 * pulse) + ')'; ctx.fillRect(x - p * 1.5, y - p, p * 11, p * 14);
    sprite(DOLLAR, x, y, p, '#a8ebe3');
    ctx.fillStyle = '#eafffb'; ctx.fillRect(Math.round(x + 3 * p), Math.round(y + p), Math.ceil(p), Math.ceil(p));
  }
  function drawHole(x, y) {
    HOLE_CELLS.forEach(([cx, cy]) => block(x + cx * C, y + cy * C, cx === 1 && cy === 1 ? '#05040a' : '#191226', C, true));
    const a = 0.35 + 0.25 * Math.sin(clock * 9);
    ctx.fillStyle = 'rgba(140,90,255,' + a + ')';
    [[1, -1], [-1, 1], [3, 1], [1, 3]].forEach(([cx, cy]) => ctx.fillRect(x + cx * C + C / 2 - 2, y + cy * C + C / 2 - 2, 4, 4)); // искры вокруг
  }
  function draw() {
    const W = canvas.width, H = canvas.height;
    const k = shakeT > 0 && !REDUCE ? shakeT / 0.3 : 0;
    const sx = shake ? (Math.random() - 0.5) * 2 * shake * k : 0, sy = shake ? (Math.random() - 0.5) * 2 * shake * k : 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    roll.style.transform = 'translate(calc(-50% + ' + sx.toFixed(1) + 'px), ' + Math.round(H - offset + sy) + 'px)';
    ctx.setTransform(1, 0, 0, 1, fx0 + sx, sy);
    // стенки колодца — кирпичики
    [['wallL', o => -9 - o], ['wallR', o => cols * C + 3 + o]].forEach(([key, bx]) => {
      const bricks = () => { const out = []; for (let y = 0; y < rows; y++) { const o = (y % 2) * 3; out.push([bx(o), y * C, 6, C - 2, shade(y % 2 ? '#29292e' : '#313137', LOOK.walls)]); } return out; };
      uiPart(key, { x: bx(3), y: 0, w: 9, h: rows * C }, bricks, () => bricks().forEach(b => { ctx.fillStyle = b[4]; ctx.fillRect(b[0], b[1], b[2], b[3]); }));
    });
    const gone = clearing ? Math.min(CLEAR_STEPS, Math.floor(clearing.t / CLEAR_STEP) + 1) * Math.ceil(cols / 2 / CLEAR_STEPS) : 0;
    const mid = (cols - 1) / 2;
    for (let y = 0; y < rows; y++) {
      const wiping = clearing && clearing.rows.includes(y);
      for (let x = 0; x < cols; x++) {
        if (!board[y][x]) continue;
        if (wiping && Math.abs(x - mid) < gone) continue;
        block(x * C, y * C, board[y][x]);
      }
    }
    if (piece) {
      let gy = 0; while (!collides(piece, 0, gy + 1)) gy++;
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      piece.cells.forEach(([cx, cy]) => { const y = (piece.y + cy + gy) * C; if (y >= 0) ctx.strokeRect((piece.x + cx) * C + 1.5, y + 1.5, C - 3, C - 3); });
      if (piece.kind === 'dollar') drawDollar(piece.x * C, piece.y * C);
      else if (piece.kind === 'hole') drawHole(piece.x * C, piece.y * C);
      else piece.cells.forEach(([cx, cy]) => { const y = (piece.y + cy) * C; if (y > -C) block((piece.x + cx) * C, y, piece.color); });
    }
    falling.forEach(f => block(f.x, f.y, f.c));
    // затягивание в чёрную дыру: спираль к центру, кубики уменьшаются
    sucks.forEach(s => {
      if (s.t < 0) { block(s.x0, s.y0, s.c, C, s.hole); return; }
      const q = Math.min(1, s.t / 0.75), e = q * q;
      const a = s.a + e * 5.5, d = s.d * (1 - e);
      const size = Math.max(2, C * (1 - e * 0.92));
      block(s.cx + Math.cos(a) * d - size / 2, s.cy + Math.sin(a) * d - size / 2, s.c, size, s.hole);
    });
    rings.forEach(r => {
      const q = r.t;
      ctx.strokeStyle = 'rgba(150,100,255,' + (0.6 * (1 - q)) + ')'; ctx.lineWidth = 3;
      const rr = (q < 0.7 ? (1 - q / 0.7) * 5 : (q - 0.7) / 0.3 * 2) * C;
      ctx.strokeRect(Math.round(r.x - rr), Math.round(r.y - rr), Math.round(rr * 2), Math.round(rr * 2));
      if (q > 0.7) { ctx.fillStyle = 'rgba(230,220,255,' + Math.max(0, (1 - q) * 2) + ')'; ctx.fillRect(r.x - 3, r.y - 3, 6, 6); }
    });
    const p = C / 5;
    // кораблик стоит нижним краем на нижней кромке экрана; серый — читается на цветных фигурах
    spriteMulti(['.....aa.....', '....aaaa....', '.aaaaaaaaaa.', '############', '############'], shipX - 6 * p, H - 5 * p, p, palShade({ a: '#d2d6dc', '#': '#8e949c' }, LOOK.ship));
    bullets.forEach(b => { ctx.fillStyle = shade(b.rico ? '#cca862' : '#baccba', LOOK.bullets); ctx.fillRect(Math.round(b.x - 1.5), Math.round(b.y), 3, Math.round(C * (b.rico ? 0.3 : 0.6))); });
    sparks.forEach(s => { ctx.globalAlpha = Math.max(0, Math.min(1, s.t * 2)); ctx.fillStyle = s.c; const z = s.s || 4; ctx.fillRect(Math.round(s.x), Math.round(s.y), z, z); });
    ctx.globalAlpha = 1;
    if (clearing && clearing.rows.length >= 4 && Math.floor(clearing.t / CLEAR_STEP) % 2 === 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillRect(0, 0, cols * C, H);
    }
    // счёт вверху поля: как в «космических захватчиках» (СЧЁТ<1>, РЕКОРД) и в тетрисе (РЯДЫ-000)
    const fw = cols * C;
    // размер пикселя текста — чтобы три подписи помещались в ширину поля (на телефоне мельче)
    const ts = Math.max(1, Math.min(Math.round(C / 12), Math.floor(fw / 165))), lh = 8 * ts;
    // если поле заходит под верхнее меню сайта (телефон), счёт — ниже меню
    // если поле заходит под верхние кнопки сайта (телефон) — слева «сцены», справа панель значков — счёт ниже их
    const pad = ts * 3;
    let top0 = pad;
    ['scenes-toggle', 'editor-group'].forEach(id => {
      const el = document.getElementById(id), r = el && el.getBoundingClientRect();
      if (r && r.width && r.right > fx0 && r.left < fx0 + cols * C) top0 = Math.max(top0, r.bottom + 6);
    });
    const z = (n, k) => String(n).padStart(k, '0');
    const hud = (key, str, x, y, color, align) => {
      const w = pixelText(str, color).width * ts, X = Math.round(align === 'center' ? x - w / 2 : align === 'right' ? x - w : x);
      uiPart(key, { x: X, y, w, h: 7 * ts }, () => textCells(str, X, y, ts, color), () => drawText(str, x, y, ts, color, align));
    };
    hud('scoreL', 'СЧЁТ<1>', pad, top0, '#e9e9e2');
    hud('scoreN', z(score, 6), pad, top0 + lh + ts * 2, '#ffffff');
    hud('hiL', 'РЕКОРД', fw / 2, top0, '#e9e9e2', 'center');
    hud('hiN', z(hi, 6), fw / 2, top0 + lh + ts * 2, '#ffffff', 'center');
    hud('lines', 'РЯДЫ-' + z(lines, 3), fw - pad, top0, '#e9e9e2', 'right');
    drawDebris();
    // всплывающие очки — там, где заработаны
    pops.forEach(q => {
      ctx.save(); ctx.globalAlpha = Math.max(0, 1 - Math.max(0, q.t - 0.6) / 0.5);
      const x = Math.max(ts * 12, Math.min(fw - ts * 12, q.x));
      drawText(q.text, x, Math.round(q.y - q.t * C * 1.4), ts, '#f4efd8', 'center');
      ctx.restore();
    });
    // подсказка — плашка под счётом: размер рамки — от настоящего размера текста,
    // поля одинаковые со всех сторон, всё по целым пикселям
    if (hintNow && !purge) {
      const a = Math.min(1, hintNow.t / 0.25, (4.2 - hintNow.t) / 0.4);
      const raw = pixelText(hintNow.text);
      let sc = ts;
      while (sc > 1 && raw.width * sc + sc * 10 > fw - 8) sc--;
      const tw = raw.width * sc, inkH = 7 * sc;            // 7 строк — сами буквы без хвостиков
      const b = sc, padX = sc * 4, padY = sc * 3;
      const bw = tw + 2 * (padX + b), bh = inkH + 2 * (padY + b);
      const bx = Math.round((fw - bw) / 2), by = Math.round(top0 + lh * 2 + ts * 6);
      ctx.save(); ctx.globalAlpha = Math.max(0, a);
      ctx.fillStyle = 'rgba(8,8,12,0.86)'; ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = '#e8c547';
      ctx.fillRect(bx, by, bw, b); ctx.fillRect(bx, by + bh - b, bw, b); ctx.fillRect(bx, by, b, bh); ctx.fillRect(bx + bw - b, by, b, bh);
      drawText(hintNow.text, bx + b + padX, by + b + padY, sc, '#f4efd8');
      ctx.restore();
    }
    // волк — в координатах экрана
    ctx.setTransform(1, 0, 0, 1, sx, sy);
    drawJunk();
    if (wolf && wolf.down) {
      // сначала лежит на спине и подёргивается, потом переворачивается на брюхо и ползёт к краю
      const g = wolfGeom(), H = window.innerHeight, W = window.innerWidth, wp = palShade(WOLF_PAL, LOOK.wolf);
      const out = g.left ? -1 : 1;
      const wc = g.left ? g.x0 + g.ww / 2 : g.x0 - g.ww / 2;
      if (!wolf.cr) {
        const twitch = Math.sin(clock * 3.1) > 0.92 ? Math.sin(clock * 60) * 0.08 : 0;
        ctx.save();
        ctx.translate(wc, H - g.ww * 0.3);                 // на спине, заметная часть — за нижним краем
        if (!g.left) ctx.scale(-1, 1);
        ctx.rotate(-Math.PI / 2 + twitch);
        spriteMulti(WOLF, -g.ww / 2, -g.wh / 2, g.p, wp);
        ctx.restore();
      } else {
        const c = wolf.cr, p = g.p, cw = WOLF_CRAWL[0][0].length * p, ch = WOLF_CRAWL[0].length * p;
        const fr = c.t < 0 ? 1 : c.steps % 4;              // пока собирается — лапы под собой
        const cx = wc + out * c.steps * CRAWL_STEP * p;     // тело — строго по шагам, лапа на земле не скользит
        const top = H - ch;                                  // ступни — ровно на нижней кромке экрана
        const left = cx - cw / 2;
        ctx.save();
        if (out < 0) { ctx.translate(2 * cx, 0); ctx.scale(-1, 1); } // морда к своему краю
        spriteMulti(WOLF_CRAWL[fr], Math.round(left / p) * p, top, p, wp);
        ctx.restore();
        if (c.puff) {
          c.puff = false;
          const heel = cx - out * cw * 0.45;
          for (let i = 0; i < 2; i++) sparks.push({ x: heel - fx0, y: H - 3, vx: -out * (25 + Math.random() * 45), vy: -12 - Math.random() * 22, t: 0.55, c: 'rgba(120,120,128,0.5)', s: 4 + (Math.random() * 4 | 0), g: -10, dust: true });
        }
        if ((out > 0 && left > W + p) || (out < 0 && left + cw < -p)) c.gone = true;
      }
    }
    // пока фургон стоит на волке — волка не видно совсем (и лап под днищем тоже)
    const covered = raid && raid.t > RAID.stop - 0.08 && raid.t < RAID.rev;
    if (wolf && !wolf.down && !covered) {
      const g = wolfGeom();
      // на шум фургона волк оборачивается к краю
      const faceOut = raid && raid.t > 0;
      ctx.save();
      if (g.left && !faceOut) spriteMulti(WOLF, g.x0, g.top, g.p, palShade(WOLF_PAL, LOOK.wolf));
      else if (g.left) { ctx.translate(2 * g.x0 + g.ww, 0); ctx.scale(-1, 1); spriteMulti(WOLF, g.x0, g.top, g.p, palShade(WOLF_PAL, LOOK.wolf)); }
      else if (!faceOut) { ctx.translate(2 * g.x0, 0); ctx.scale(-1, 1); spriteMulti(WOLF, g.x0, g.top, g.p, palShade(WOLF_PAL, LOOK.wolf)); }
      else spriteMulti(WOLF, g.x0 - g.ww, g.top, g.p, palShade(WOLF_PAL, LOOK.wolf));
      ctx.restore();
      if (wolf.caught) {
        const q = Math.min(1, wolf.caught.t / 0.3), cg = wolf.caught;
        const sc = Math.min(1, (g.bw - g.p * 2) / (cg.w * C));
        const ox = g.bx + (g.bw - cg.w * C * sc) / 2, oy = g.by - cg.h * C * sc + g.p * 2;
        if (cg.kind === 'dollar') {
          const x0 = Math.min(...cg.cells.map(c => c[0])), y0 = Math.min(...cg.cells.map(c => c[1]));
          drawDollar(x0 + (ox - x0) * q, y0 + (oy - y0) * q, 1 - (1 - sc) * q);
        } else {
          cg.cells.forEach(([x, y], i) => {
            const [rx, ry] = cg.rel[i];
            const tx = ox + rx * C * sc, ty = oy + ry * C * sc;
            block(x + (tx - x) * q, y + (ty - y) * q, cg.kind === 'hole' ? '#191226' : cg.c, C * (1 - (1 - sc) * q), cg.kind === 'hole');
          });
        }
      }
      spriteMulti(BASKET, g.bx, g.by, g.p, palShade(WOLF_PAL, LOOK.wolf));
      if (wolf.talk) drawBubble(g);
      else if (wolf.say) drawBubble(g, wolf.say, wolf.sayT - 0.15);
    }
    if (raid) drawVan();
    drawVoice();
    drawPurge();
    drawFly();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  function loop(ts) {
    if (!active) { raf = 0; return; }
    const dt = last ? Math.min(0.05, (ts - last) / 1000) : 0;
    last = ts;
    clock += dt;
    step(dt);
    draw();
    raf = requestAnimationFrame(loop);
  }

  function start(page) {
    if (!root) build();
    fillRoll(page);
    root.hidden = false;
    const sb = document.querySelector('.credits-sound'); if (sb) sb.hidden = false;
    const tbn = document.querySelector('.credits-tune-btn'); if (tbn) tbn.hidden = !(typeof hasToken === 'function' && hasToken());
    document.body.classList.add('credits-on');
    if (!active) {
      active = true;
      resize(false);
      offset = 0; extra = 0; bullets = []; sparks = []; falling = []; sucks = []; rings = []; piece = null; wolf = null; areT = 0;
      clock = 0; gameT = 0; lastAct = 0; lastShip = -99; firstHint = false; nextHint = 0; spawned = 0; fly = null; purge = null; beams = []; missiles = []; flashes = []; aimA = 0; dollarsCaught = 0; raid = null; wolfOut = false; junk = null; voice = null;
      score = 0; lines = 0; pops = []; hintNow = null; hintsShown = {}; hintQueue = []; hintGap = 0;
      Object.keys(used).forEach(k => { used[k] = false; });
      last = 0;
      raf = requestAnimationFrame(loop);
    }
    rollH = roll.offsetHeight;
  }
  function stop() {
    if (!root) return;
    active = false;
    root.hidden = true;
    const sb2 = document.querySelector('.credits-sound'); if (sb2) sb2.hidden = true;
    const tb2 = document.querySelector('.credits-tune-btn'); if (tb2) tb2.hidden = true;
    const tp = root.querySelector('.credits-tune'); if (tp) tp.hidden = true;
    document.body.classList.remove('credits-on');
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }
  function sync() {
    const page = document.querySelector('.scene-page.current');
    const ts = document.getElementById('title-screen');
    const reading = !(typeof editorMode !== 'undefined' && editorMode) && (!ts || ts.classList.contains('hidden'));
    if (reading && isCreditsPage(page)) start(page);
    else {
      stop();
      // в редакторе текст титров — обычные строки на странице сцены
      if (typeof editorMode !== 'undefined' && editorMode && isCreditsPage(page)) ensureBlock(page);
    }
  }
  window.Credits = {
    sync, isCreditsPage,
    // игрок сейчас управляет корабликом — нижняя плашка песни уезжает, чтобы не закрывать его
    shipBusy: () => active && clock - lastShip < 3,
    shipRect: () => { if (!active) return null; const p = C / 5, x = fx0 + shipX, H = window.innerHeight; return { left: x - 6 * p, right: x + 6 * p, top: H - 5 * p, bottom: H }; },
    getLook: () => Object.assign({}, LOOK),
    lookTouched: () => lookTouched,
    setLook: o => { if (!o) return; LOOK = Object.assign({}, LOOK_DEF); for (const k in LOOK_DEF) if (isFinite(+o[k])) LOOK[k] = Math.max(0, Math.min(250, +o[k])); const tp = root && root.querySelector('.credits-tune'); if (tp && tp._sync) tp._sync(); },
    _pick: pickKey,
    _state: () => ({ ui, raid, wolfOut, dollarsCaught, junk, voice, purge, beams, flashes, missiles, aimA, gameT, fall: fallInterval(), active, offset, extra, cols, rows, fx0, C, piece, board, wolf, bullets, clearing, areT, shake, sucks, sparks, fly, clock, lastAct, score, lines, hi, hintNow, hintsShown }),
    _clock: v => { clock = v; },
    _set: o => { if ('piece' in o) piece = o.piece; if ('gameT' in o) gameT = o.gameT; if ('dollarsCaught' in o) dollarsCaught = o.dollarsCaught; },
    _audio: () => { if (!actx || !meter) return null; const d = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(d); let m = 0; for (const v of d) m = Math.max(m, Math.abs(v)); return { state: actx.state, peak: m };
  if (window._titleGame) window.Credits.setLook(window._titleGame); },
    _sfx: n => sfx(n),
    _lock: () => lock(false),
  };
})();
