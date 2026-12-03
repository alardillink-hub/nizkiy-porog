// ── Сцена «Титры» ────────────────────────────────────────
// Сцена с заголовком «ТИТРЫ» при чтении становится одним экраном: по нему, как в кино,
// снизу вверх ползут титры. Колёсико прокручивает их вперёд или назад, потом они
// плавно возвращаются к обычной скорости. На фоне тускло идёт игра:
//   • сверху падают фигуры тетриса (← → двигать, ↑ повернуть, ↓ быстрее, пробел — уронить),
//     ложатся внизу, полные ряды стираются; если стопка дошла до верха — проваливается вниз;
//   • внизу летает кораблик, левая кнопка мыши — выстрел, попадание выбивает кусок фигуры;
//   • правая кнопка — у ближнего края экрана появляется волк с корзинкой и ловит фигуру,
//     если та падает вдоль этого края.
// Всё рисуется крупными пикселями и пропускается через фильтр старого кинескопа.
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
  const BASE_SPEED = 34;          // пикселей в секунду, как в кино
  let offset = 0, extra = 0, rollH = 0;

  // ── игра ──
  const PIECES = {
    I: [[0, 1], [1, 1], [2, 1], [3, 1]], O: [[1, 0], [2, 0], [1, 1], [2, 1]], T: [[0, 1], [1, 1], [2, 1], [1, 0]],
    S: [[1, 0], [2, 0], [0, 1], [1, 1]], Z: [[0, 0], [1, 0], [1, 1], [2, 1]], J: [[0, 0], [0, 1], [1, 1], [2, 1]], L: [[2, 0], [0, 1], [1, 1], [2, 1]],
  };
  const COLORS = { I: '#3cbcfc', O: '#f8b800', T: '#b853f8', S: '#58d854', Z: '#f83800', J: '#4462fc', L: '#fc7460' };
  const KEYS = Object.keys(PIECES);
  let C = 24, cols = 40, rows = 30, board = [], piece = null, fallT = 0, lockT = 0, falling = [];
  let clearing = null, areT = 0; // анимация стирания рядов и пауза перед новой фигурой
  let shipX = 0, shipTX = 0, bullets = [], sparks = [], fireHeld = false, fireT = 0;
  let wolf = null; // { side, t, caught }
  const FALL = 0.62;               // секунд на ряд — неспешно


  // ── звук: синтез в духе 8-битных приставок и электронных игрушек (Web Audio, без файлов) ──
  const SOUND_KEY = 'np-credits-sound';
  let actx = null, master = null, muted = false;
  try { muted = localStorage.getItem(SOUND_KEY) === 'off'; } catch (e) {}
  function audio() {
    if (!actx) {
      const A = window.AudioContext || window.webkitAudioContext;
      if (!A) return null;
      actx = new A();
      master = actx.createGain(); master.gain.value = 0.22; master.connect(actx.destination);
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
      case 'line': [523, 659, 784, 1047].forEach((f, i) => tone('square', f, f, 0.07, 0.2, i * 0.06)); break;
      case 'tetris': [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone('square', f, f, 0.08, 0.22, i * 0.05)); noise(0.3, 0.2, 4000, 400, 0.05); break;
      case 'shoot': tone('square', 1500, 260, 0.12, 0.16); break;
      case 'hit': noise(0.18, 0.45, 3200, 150); tone('square', 180, 60, 0.12, 0.18); break;
      case 'wolf': tone('square', 1800, 1800, 0.04, 0.12); tone('square', 1800, 1800, 0.04, 0.12, 0.09); break;
      case 'catch': tone('square', 2300, 2300, 0.05, 0.14); tone('square', 3000, 3000, 0.07, 0.14, 0.07); break;
      case 'miss': tone('square', 400, 200, 0.18, 0.14); break;
      case 'collapse': noise(1.1, 0.5, 1600, 60); tone('sawtooth', 300, 40, 1.0, 0.16); break;
    }
  }
  function setMuted(m) {
    muted = m;
    try { localStorage.setItem(SOUND_KEY, m ? 'off' : 'on'); } catch (e) {}
    const b = root && root.querySelector('.credits-sound');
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
    root.innerHTML =
'<div class="crt"><canvas class="crt-game"></canvas><div class="crt-scan"></div><div class="crt-vignette"></div></div>' +
      '<div class="credits-roll" aria-live="off"></div>' +
      '<button type="button" class="credits-sound" aria-pressed="true"><svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h3l4-3v10l-4-3H3z"/><path class="w1" d="M12.5 6.5a3.5 3.5 0 0 1 0 5"/><path class="w2" d="M14.5 4.5a6.3 6.3 0 0 1 0 9"/><path class="x" d="M12.5 6.5l4 5M16.5 6.5l-4 5"/></svg></button>' +
      '<p class="credits-help">колёсико — листать · ← → ↑ ↓ пробел — фигуры · левая кнопка — выстрел · правая — волк</p>';
    document.body.appendChild(root);
    canvas = root.querySelector('canvas');
    ctx = canvas.getContext('2d');
    roll = root.querySelector('.credits-roll');
    root.querySelector('.credits-sound').addEventListener('click', e => { e.stopPropagation(); setMuted(!muted); if (!muted) { audio(); sfx('rotate'); } });
    root.querySelector('.credits-sound').addEventListener('mousedown', e => e.stopPropagation());
    setMuted(muted);

    root.addEventListener('wheel', e => {
      e.preventDefault();
      const d = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
      extra = Math.max(-1400, Math.min(1400, extra + d * 2.2));
    }, { passive: false });
    root.addEventListener('mousemove', e => { shipTX = e.clientX; });
    root.addEventListener('pointerdown', () => { if (!muted) audio(); }, true);
    root.addEventListener('mousedown', e => {
      if (e.target.closest('a, button')) return;
      if (e.button === 0) { fireHeld = true; fire(); fireT = 0; }
      if (e.button === 2) callWolf(e.clientX < window.innerWidth / 2 ? 'left' : 'right');
    });
    window.addEventListener('mouseup', () => { fireHeld = false; });
    root.addEventListener('contextmenu', e => e.preventDefault());
    // касания: вести пальцем — кораблик, касание — выстрел, двумя пальцами — волк
    root.addEventListener('touchstart', e => {
      const t = e.touches[0]; shipTX = t.clientX;
      if (e.touches.length >= 2) callWolf(t.clientX < window.innerWidth / 2 ? 'left' : 'right'); else fire();
    }, { passive: true });
    root.addEventListener('touchmove', e => { shipTX = e.touches[0].clientX; }, { passive: true });
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', () => { if (active) resize(true); });
    document.addEventListener('visibilitychange', () => { last = 0; });
  }

  function fillRoll(page) {
    const own = page && page.querySelector('.credits-text');
    if (own && own.textContent.trim()) { roll.innerHTML = own.innerHTML; return; }
    roll.innerHTML = PLACEHOLDER.map(([k, t]) => k === 'gap' ? '<div class="cr-gap"></div>' :
      '<div class="cr-' + k + '">' + t.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])) + '</div>').join('');
  }

  // ── поле ──
  function resize(keep) {
    const W = window.innerWidth, H = window.innerHeight;
    C = Math.max(16, Math.min(34, Math.round(H / 26)));
    const nc = Math.floor(W / C), nr = Math.floor(H / C);
    const old = board;
    clearing = null; // размер поля поменялся — анимация стирания прерывается
    board = Array.from({ length: nr }, (_, y) => Array.from({ length: nc }, (_, x) => {
      if (!keep || !old.length) return null;
      const oy = old.length - (nr - y); // прижимаем стопку ко дну
      return oy >= 0 && old[oy] && x < old[oy].length ? old[oy][x] : null;
    }));
    cols = nc; rows = nr;
    canvas.width = cols * C; canvas.height = rows * C;
    canvas.style.width = cols * C + 'px'; canvas.style.height = rows * C + 'px';
    if (!shipX) shipX = shipTX = W / 2;
    if (piece && (piece.x + 4 > cols)) piece.x = Math.max(0, cols - 4);
  }
  function spawn() {
    const k = KEYS[Math.random() * KEYS.length | 0];
    const cells = PIECES[k].map(c => c.slice());
    const x = Math.floor(Math.random() * Math.max(1, cols - 4));
    piece = { k, cells, x, y: -2, color: COLORS[k] };
    if (collides(piece, 0, 1)) collapse(); // стопка у самого верха — проваливается
  }
  const solid = (x, y) => x < 0 || x >= cols || y >= rows || (y >= 0 && board[y][x]);
  function collides(p, dx, dy, cells) {
    return (cells || p.cells).some(([cx, cy]) => solid(p.x + cx + dx, p.y + cy + dy));
  }
  function rotate() {
    if (!piece || piece.k === 'O') return;
    const xs = piece.cells.map(c => c[0]), ys = piece.cells.map(c => c[1]);
    const px = Math.round((Math.min(...xs) + Math.max(...xs)) / 2), py = Math.round((Math.min(...ys) + Math.max(...ys)) / 2);
    const rot = piece.cells.map(([x, y]) => [px - (y - py), py + (x - px)]);
    for (const kick of [0, -1, 1, -2, 2]) if (!collides(piece, kick, 0, rot)) { piece.cells = rot; piece.x += kick; lockT = 0; sfx('rotate'); return; }
  }
  function move(dx) { if (piece && !collides(piece, dx, 0)) { piece.x += dx; lockT = 0; sfx('move'); } }
  function hardDrop() { if (!piece) return; while (!collides(piece, 0, 1)) piece.y++; sfx('drop'); lock(true); }
  function lock(quiet) {
    if (!piece) return;
    if (!quiet) sfx('lock');
    let over = false;
    piece.cells.forEach(([cx, cy]) => {
      const x = piece.x + cx, y = piece.y + cy;
      if (y < 0) over = true; else board[y][x] = piece.color;
    });
    const lowRow = Math.max(...piece.cells.map(([, cy]) => piece.y + cy));
    piece = null;
    if (over) { collapse(); return; }
    // как в NES: полные ряды стираются анимацией из 5 шагов по 4 кадра (от середины к краям),
    // игра на это время замирает; потом всё, что выше, опускается на число стёртых рядов
    const full = [];
    for (let y = 0; y < rows; y++) if (board[y].every(Boolean)) full.push(y);
    if (full.length) {
      clearing = { rows: full, t: 0 };
      sfx(full.length >= 4 ? 'tetris' : 'line');
      return;
    }
    are(lowRow);
    if (board[1].some(Boolean)) collapse();
  }
  // пауза перед следующей фигурой (ARE): у дна 10 кадров, за каждые 4 ряда выше — ещё 2, не больше 18
  function are(lowRow) {
    const fromBottom = rows - 1 - lowRow;
    areT = Math.min(18, 10 + (fromBottom < 2 ? 0 : 2 * Math.ceil((fromBottom - 1) / 4))) / 60;
  }
  const CLEAR_STEP = 4 / 60, CLEAR_STEPS = 5;
  function finishClear() {
    const rs = clearing.rows;
    rs.forEach(y => board[y].forEach((c, x) => c && burst((x + 0.5) * C, (y + 0.5) * C, c, 1)));
    // «наивная гравитация»: ряды выше просто сдвигаются вниз, висящие кубики не осыпаются
    board = board.filter((_, y) => !rs.includes(y));
    while (board.length < rows) board.unshift(Array(cols).fill(null));
    clearing = null;
    are(Math.max(...rs));
  }
  // нагромождение до верха: всё, что лежит, проваливается вниз за край экрана
  function collapse() {
    sfx('collapse');
    clearing = null;
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (board[y][x]) {
      falling.push({ x: x * C, y: y * C, vy: 40 + Math.random() * 120, vx: (Math.random() - 0.5) * 30, c: board[y][x] });
      board[y][x] = null;
    }
    if (piece) { piece.cells.forEach(([cx, cy]) => falling.push({ x: (piece.x + cx) * C, y: (piece.y + cy) * C, vy: 80, vx: 0, c: piece.color })); piece = null; }
  }

  // ── кораблик и выстрелы ──
  function fire() { bullets.push({ x: shipX, y: window.innerHeight - C * 2.1 }); sfx('shoot'); }
  function burst(x, y, c, n) { for (let i = 0; i < (n || 6); i++) sparks.push({ x, y, vx: (Math.random() - 0.5) * 260, vy: (Math.random() - 0.8) * 260, t: 0.5, c }); }
  function hitPiece(b) {
    if (!piece) return false;
    const gx = Math.floor(b.x / C), gy = Math.floor(b.y / C);
    const i = piece.cells.findIndex(([cx, cy]) => piece.x + cx === gx && piece.y + cy === gy);
    if (i < 0) return false;
    piece.cells.splice(i, 1);
    burst((gx + 0.5) * C, (gy + 0.5) * C, piece.color, 10);
    sfx('hit');
    if (!piece.cells.length) piece = null;
    return true;
  }

  // ── волк с корзинкой ──
  function callWolf(side) {
    if (wolf && wolf.t < WOLF_STAY) return;
    wolf = { side, t: 0, caught: null };
    sfx('wolf');
  }
  const WOLF_STAY = 1.5;
  // ловит фигуру, которая падает над корзинкой (у края экрана)
  function wolfCatch() {
    if (!piece || wolf.caught) return;
    const g = wolfGeom();
    // полоса у края: от кромки экрана до дальнего края корзинки; фигура уже невысоко
    const band = g.left ? [0, Math.floor((g.bx + g.bw - 1) / C)] : [Math.floor(g.bx / C), cols - 1];
    const over = piece.cells.some(([cx]) => piece.x + cx >= band[0] && piece.x + cx <= band[1]);
    const low = Math.max(...piece.cells.map(([, cy]) => piece.y + cy));
    const bottom = (low + 1) * C;
    if (!over || bottom < g.by - 6 * C || bottom > g.by + g.p * 3) return;
    const xs = piece.cells.map(([cx]) => cx), ys = piece.cells.map(([, cy]) => cy);
    const mx = Math.min(...xs), my = Math.min(...ys);
    wolf.caught = {
      cells: piece.cells.map(([cx, cy]) => [(piece.x + cx) * C, (piece.y + cy) * C]),
      rel: piece.cells.map(([cx, cy]) => [cx - mx, cy - my]),
      w: Math.max(...xs) - mx + 1, h: Math.max(...ys) - my + 1, c: piece.color, t: 0,
    };
    piece = null;
    sfx('catch');
  }

  function onKey(e) {
    if (!active) return;
    const k = e.key;
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(k)) return;
    if (e.target && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))) return;
    e.preventDefault(); e.stopImmediatePropagation(); // стрелки — фигурам, а не листанию сцен
    if (!muted) audio();
    if (!piece) return;
    if (k === 'ArrowLeft') move(-1);
    else if (k === 'ArrowRight') move(1);
    else if (k === 'ArrowUp') rotate();
    else if (k === 'ArrowDown') { if (!collides(piece, 0, 1)) { piece.y++; fallT = 0; } }
    else if (k === ' ') hardDrop();
  }

  // ── шаг ──
  function step(dt) {
    // титры
    const speed = BASE_SPEED + extra;
    extra *= Math.exp(-dt / 0.55);
    if (Math.abs(extra) < 1) extra = 0;
    offset += speed * dt;
    const H = window.innerHeight;
    if (offset > rollH + H) offset = 0;          // прошли целиком — сначала
    if (offset < 0) { offset = 0; if (extra < 0) extra = 0; }
    roll.style.transform = 'translate(-50%, ' + Math.round(H - offset) + 'px)';

    // фигуры
    if (clearing) { clearing.t += dt; if (clearing.t >= CLEAR_STEP * CLEAR_STEPS) finishClear(); }
    if (areT > 0) areT -= dt;
    if (!piece && !falling.length && !clearing && areT <= 0) spawn();
    if (piece) {
      fallT += dt;
      if (fallT >= FALL) {
        fallT = 0;
        if (!collides(piece, 0, 1)) { piece.y++; lockT = 0; }
      }
      if (piece && collides(piece, 0, 1)) { lockT += dt; if (lockT > 0.45) { lockT = 0; lock(); } }
    }
    falling.forEach(f => { f.vy += 900 * dt; f.y += f.vy * dt; f.x += f.vx * dt; });
    falling = falling.filter(f => f.y < H + C);

    // кораблик
    shipX += (shipTX - shipX) * Math.min(1, dt * 10);
    if (fireHeld) { fireT += dt; if (fireT > 0.22) { fireT = 0; fire(); } }
    bullets.forEach(b => { b.y -= 620 * dt; });
    bullets = bullets.filter(b => b.y > -10 && !hitPiece(b));
    sparks.forEach(s => { s.t -= dt; s.vy += 500 * dt; s.x += s.vx * dt; s.y += s.vy * dt; });
    sparks = sparks.filter(s => s.t > 0);

    // волк
    if (wolf) {
      wolf.t += dt;
      if (wolf.t > 0.3 && wolf.t < WOLF_STAY) wolfCatch();
      if (wolf.caught) wolf.caught.t += dt;
      if (wolf.t > WOLF_STAY - 0.05 && !wolf.caught && !wolf.missed) { wolf.missed = true; sfx('miss'); }
      if (wolf.t > WOLF_STAY + 0.4) wolf = null;
    }
  }

  // ── рисование: крупные пиксели, как на старых экранах ──
  function block(x, y, c, s) {
    s = s || C;
    // сдвиг цветовых каналов, как на старом кинескопе: красный ореол влево, синий вправо
    ctx.fillStyle = 'rgba(255,30,70,0.38)'; ctx.fillRect(x - 2, y, s, s);
    ctx.fillStyle = 'rgba(30,150,255,0.38)'; ctx.fillRect(x + 2, y, s, s);
    ctx.fillStyle = c; ctx.fillRect(x, y, s, s);
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillRect(x + 2, y + 2, Math.max(2, s / 5), Math.max(2, s / 5));
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(x + 2, y + 2, s - 4, 2);
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(x, y + s - 2, s, 2); ctx.fillRect(x + s - 2, y, 2, s);
  }
  function sprite(rows_, x, y, p, color, plain) {
    if (!plain) { sprite(rows_, x - 2, y, p, 'rgba(255,30,70,0.4)', true); sprite(rows_, x + 2, y, p, 'rgba(30,150,255,0.4)', true); }
    ctx.fillStyle = color;
    rows_.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === '#') ctx.fillRect(Math.round(x + i * p), Math.round(y + j * p), Math.ceil(p), Math.ceil(p)); });
  }
  const SHIP = ['.....##.....', '....####....', '.##########.', '############', '############'];
  // свой пиксельный волк (не мультяшный персонаж): уши, морда, светлая грудь, хвост;
  // # мех, + тень, o глаз и нос, w грудь. Корзинка: b прутья, d переплетение.
  const WOLF = [
    "......#......#..........",
    "......##....##..........",
    "......#+#..#+#..........",
    "......#++##++#..........",
    ".....##########.........",
    ".....####o######........",
    ".....############.......",
    ".....##############.....",
    ".....###############oo..",
    "......######++++++++....",
    "......########+.........",
    ".......######...........",
    ".......#wwww##..........",
    "......##wwwww##.........",
    ".....###wwwww######.....",
    "....####wwwww########...",
    "..+.####wwwww##.....##..",
    ".++.###wwwwww##.........",
    "++..###wwwwww##.........",
    "+...###wwwwww##.........",
    ".....###wwww###.........",
    ".....##########.........",
    ".....####..####.........",
    ".....###....###.........",
    ".....###....###.........",
    ".....###....###.........",
    ".....##......##.........",
    ".....##......##.........",
    "....###......###........",
    "...####.....#####.......",
  ];
  const BASKET = [
    "bbbbbbbbbbbbbbbbbb",
    "bdbdbdbdbdbdbdbdbd",
    ".bbbbbbbbbbbbbbbb.",
    ".bdbdbdbdbdbdbdbd.",
    "..bbbbbbbbbbbbbb..",
    "..bdbdbdbdbdbdbd..",
    "...bbbbbbbbbbbb...",
  ];
  const WOLF_PAL = { '#': '#c9d4b8', '+': '#8f9a80', 'o': '#2a2e26', 'w': '#e4e8d6', 'b': '#d8b070', 'd': '#9c7a40' };
  function spriteMulti(rows_, x, y, p, pal) {
    // ореолы каналов по силуэту
    sprite(rows_.map(r => r.replace(/[^.]/g, '#')), x - 2, y, p, 'rgba(255,30,70,0.35)', true);
    sprite(rows_.map(r => r.replace(/[^.]/g, '#')), x + 2, y, p, 'rgba(30,150,255,0.35)', true);
    rows_.forEach((r, j) => { for (let i = 0; i < r.length; i++) { const c = pal[r[i]]; if (!c) continue; ctx.fillStyle = c; ctx.fillRect(Math.round(x + i * p), Math.round(y + j * p), Math.ceil(p), Math.ceil(p)); } });
  }
  // где сейчас волк и корзинка (в пикселях экрана); волк стоит на нижней кромке
  function wolfGeom() {
    const p = C / 4, ww = WOLF[0].length * p, wh = WOLF.length * p, H = window.innerHeight, Wd = canvas.width;
    const t = wolf.t, inK = Math.min(1, t / 0.3), outK = t > WOLF_STAY ? Math.min(1, (t - WOLF_STAY) / 0.35) : 0;
    const k = (1 - Math.pow(1 - inK, 3)) * (1 - outK);
    const left = wolf.side === 'left';
    const bw = BASKET[0].length * p, bh = BASKET.length * p;
    const reach = ww - 3 * p + bw; // от края экрана до дальнего края корзинки
    const x0 = left ? -reach + k * (reach + C * 0.2) : Wd + reach - k * (reach + C * 0.2); // внешний край волка
    const top = H - wh;
    const bx = left ? x0 + ww - 3 * p : x0 - (ww - 3 * p) - bw;
    const by = top + 14 * p;
    return { p, ww, wh, top, x0, left, bx, by, bw, bh };
  }
  function draw() {
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    // стираемые ряды пустеют от середины к краям, по шагу на каждые 4 кадра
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
    // «тетрис» (4 ряда сразу) — экран мигает, как на NES
    if (clearing && clearing.rows.length >= 4 && Math.floor(clearing.t / CLEAR_STEP) % 2 === 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillRect(0, 0, W, H);
    }
    if (piece) {
      // тень падения
      let gy = 0; while (!collides(piece, 0, gy + 1)) gy++;
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      piece.cells.forEach(([cx, cy]) => { const y = (piece.y + cy + gy) * C; if (y >= 0) ctx.strokeRect((piece.x + cx) * C + 1.5, y + 1.5, C - 3, C - 3); });
      piece.cells.forEach(([cx, cy]) => { const y = (piece.y + cy) * C; if (y > -C) block((piece.x + cx) * C, y, piece.color); });
    }
    falling.forEach(f => block(f.x, f.y, f.c));
    // кораблик (слоем выше стопки)
    const p = C / 5;
    sprite(SHIP, shipX - 6 * p, window.innerHeight - C * 1.6, p, '#5cf25c');
    ctx.fillStyle = '#e8ffe8';
    bullets.forEach(b => ctx.fillRect(Math.round(b.x - 1.5), Math.round(b.y), 3, Math.round(C * 0.6)));
    sparks.forEach(s => { ctx.globalAlpha = Math.max(0, s.t * 2); ctx.fillStyle = s.c; ctx.fillRect(Math.round(s.x), Math.round(s.y), 4, 4); });
    ctx.globalAlpha = 1;
    // волк: выходит из-за края, стоит на нижней кромке, корзинка — перед ним
    if (wolf) {
      const g = wolfGeom();
      ctx.save();
      if (g.left) spriteMulti(WOLF, g.x0, g.top, g.p, WOLF_PAL);
      else { ctx.translate(2 * g.x0, 0); ctx.scale(-1, 1); spriteMulti(WOLF, g.x0, g.top, g.p, WOLF_PAL); }
      ctx.restore();
      // пойманная фигура летит в корзинку и лежит в ней
      if (wolf.caught) {
        const q = Math.min(1, wolf.caught.t / 0.3), cg = wolf.caught;
        const sc = Math.min(1, (g.bw - g.p * 2) / (cg.w * C));
        const ox = g.bx + (g.bw - cg.w * C * sc) / 2, oy = g.by - cg.h * C * sc + g.p * 2;
        cg.cells.forEach(([x, y], i) => {
          const [rx, ry] = cg.rel[i];
          const tx = ox + rx * C * sc, ty = oy + ry * C * sc;
          block(x + (tx - x) * q, y + (ty - y) * q, cg.c, C * (1 - (1 - sc) * q));
        });
      }
      spriteMulti(BASKET, g.bx, g.by, g.p, WOLF_PAL);
    }
  }

  function loop(ts) {
    if (!active) { raf = 0; return; }
    const dt = last ? Math.min(0.05, (ts - last) / 1000) : 0;
    last = ts;
    step(dt);
    draw();
    raf = requestAnimationFrame(loop);
  }

  function start(page) {
    if (!root) build();
    fillRoll(page);
    root.hidden = false;
    document.body.classList.add('credits-on');
    if (!active) {
      active = true;
      resize(false);
      offset = 0; extra = 0; bullets = []; sparks = []; falling = []; piece = null; wolf = null;
      rollH = roll.offsetHeight;
      last = 0;
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduce) extra = 0;
      raf = requestAnimationFrame(loop);
    }
    rollH = roll.offsetHeight;
  }
  function stop() {
    if (!root) return;
    active = false;
    root.hidden = true;
    document.body.classList.remove('credits-on');
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }
  function sync() {
    const page = document.querySelector('.scene-page.current');
    const ts = document.getElementById('title-screen');
    const reading = !(typeof editorMode !== 'undefined' && editorMode) && (!ts || ts.classList.contains('hidden'));
    if (reading && isCreditsPage(page)) start(page); else stop();
  }
  window.Credits = { sync, isCreditsPage, _state: () => ({ active, offset, extra, cols, rows, piece, board, wolf, bullets, clearing, areT }), _lockNow: () => lock() };
})();
