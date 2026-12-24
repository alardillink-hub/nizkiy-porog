// Музыкальное произведение: альбомы → песни.
//  · Дискография — обложки альбомов; альбом — обложка, описание, список песен; песня — плеер,
//    описание, текст (если расставлены тайминги — строка загорается, когда её поют).
//  · Звук — файл на Google Диске (играет свой плеер, внизу остаётся мини-плеер)
//    или ссылка на площадку (YouTube, SoundCloud, Bandcamp, Яндекс Музыка, Spotify — их плеер).
//  · В редакторе всё правится на месте и сохраняется само; тайминги ставятся по ходу песни пробелом.
// Адреса внутри: #/a/<альбом>, #/t/<песня>.

(function () {
  const $ = (s, el) => (el || document).querySelector(s);
  const isEd = () => document.body.classList.contains('editor-mode') && hasToken();
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = s => (isFinite(s) && s > 0 ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') : '—');
  const plural = (n, a, b, c) => { const m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c; };
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const uid = p => p + Math.random().toString(36).slice(2, 8);

  let W = null;                 // произведение из каталога
  let albums = [], rev = 0;
  let route = { a: null, t: null };
  let root, view, dock, bg, statusEl;

  // ── Безопасный HTML описаний ─────────────────────────────
  const RICH_OK = new Set(['P', 'DIV', 'BR', 'B', 'STRONG', 'I', 'EM', 'S', 'U', 'A', 'SPAN', 'UL', 'OL', 'LI', 'BLOCKQUOTE']);
  function cleanRich(html) {
    const box = document.createElement('div');
    box.innerHTML = String(html || '');
    (function walk(el) {
      [...el.children].forEach(n => {
        if (!RICH_OK.has(n.tagName)) { n.replaceWith(document.createTextNode(n.textContent)); return; }
        [...n.attributes].forEach(a => {
          const k = a.name.toLowerCase();
          if (n.tagName === 'A' && k === 'href' && /^https?:\/\//i.test(a.value)) return;
          n.removeAttribute(a.name);
        });
        if (n.tagName === 'A') { n.target = '_blank'; n.rel = 'noopener noreferrer'; }
        walk(n);
      });
    })(box);
    return box.innerHTML;
  }

  // ── Данные ───────────────────────────────────────────────
  const findAlbum = id => albums.find(a => a.id === id) || null;
  function findTrack(id) {
    for (const a of albums) { const t = a.tracks.find(x => x.id === id); if (t) return { a, t }; }
    return null;
  }
  // обложка — всегда строка-адрес (раньше в альбом мог попасть объект)
  function fixAlbums(list) {
    (list || []).forEach(a => {
      if (typeof a.cover !== 'string') a.cover = a.cover && typeof a.cover.url === 'string' ? a.cover.url : '';
      if (!Array.isArray(a.tracks)) a.tracks = [];
      // тайминги, сохранённые старым сервером: у пустых строк вместо «нет отметки» стоял 0 — возвращаем «нет»
      a.tracks.forEach(t => {
        if (!Array.isArray(t.sync)) return;
        const ly = (t.lyrics || '').split('\n');
        let first = true;
        t.sync = t.sync.map((v, i) => { if (v == null || !(ly[i] || '').trim()) return null; if (v === 0 && !first) return null; first = false; return v; });
      });
    });
    return list || [];
  }
  // песня-ссылка ({ id, ref: {w, t} }) получает поля оригинала; _ref — откуда она (для подписи и перехода)
  function applyRefs(list, refs) {
    (list || []).forEach(a => (a.tracks || []).forEach(t => {
      if (!t.ref) return;
      const src = refs && refs[t.ref.w + '/' + t.ref.t];
      if (!src) return;
      if (src.missing) { Object.assign(t, { title: t.title || 'Песня удалена', dur: 0, audio: null, lyrics: '', sync: null, desc: '' }); t._ref = { missing: true }; return; }
      Object.assign(t, { title: src.title, dur: src.dur, audio: src.audio, lyrics: src.lyrics, sync: src.sync, desc: src.desc });
      t._ref = { w: src.w, t: src.t, album: src.album.title, work: src.work.name, cover: src.album.cover };
    }));
    return list;
  }
  let musicLoaded = false;
  async function load() {
    const k = getReaderKey(W.id), tok = getToken();
    const url = API_URL + '?action=music&w=' + encodeURIComponent(W.id) + (k ? '&key=' + encodeURIComponent(k) : '') + (tok ? '&token=' + encodeURIComponent(tok) : '') + '&t=' + Date.now();
    const cacheKey = 'np-music@' + W.id;
    let had = false;
    try { const c = JSON.parse(localStorage.getItem(cacheKey) || 'null'); if (c && c.albums) { albums = fixAlbums(c.albums); rev = c.rev || 0; render(); had = true; } } catch (e) {}
    const req = fetch(url).then(x => x.json());
    // альбомов ещё нет в браузере — экран открывается, когда они придут и лягут (а не «пусто», потом альбом)
    if (!had && window.NPVeil) NPVeil.hold(req.catch(() => null).then(() => new Promise(r => setTimeout(r, 30))));
    try {
      const r = await req;
      if (r && r.ok) {
        musicLoaded = true;
        if (!dirty) { albums = fixAlbums(applyRefs(r.albums, r.refs)); rev = r.rev || 0; }
        try { localStorage.setItem(cacheKey, JSON.stringify({ albums: applyRefs(r.albums, r.refs), rev: r.rev })); } catch (e) {}
        render();
      } else if (r && r.error === 'draft') { location.href = location.pathname; }
      else if (r && r.error === 'key') { setReaderKey('', W.id); location.href = location.pathname; }
    } catch (e) { musicLoaded = true; if (!albums.length) { view.innerHTML = '<p class="mu-empty">Не получилось загрузить альбомы. Проверьте связь и обновите страницу.</p>'; } }
  }

  // ── Сохранение (редактор) ────────────────────────────────
  let dirty = false, saveT = 0, saving = false, again = false;
  function syncLocalRefs() {
    const by = {};
    albums.forEach(al => al.tracks.forEach(x => { if (!x.ref) by[x.id] = { t: x, a: al }; }));
    albums.forEach(al => al.tracks.forEach(x => {
      if (!x.ref || x.ref.w !== W.id) return;
      const o = by[x.ref.t];
      if (!o) { x._ref = { missing: true }; x.audio = null; return; }
      Object.assign(x, { title: o.t.title, dur: o.t.dur, audio: o.t.audio, lyrics: o.t.lyrics, sync: o.t.sync, desc: o.t.desc });
      x._ref = { w: W.id, t: o.t.id, album: o.a.title, work: W.name, cover: o.a.cover };
    }));
  }
  function changed(rerender) {
    syncLocalRefs();
    dirty = true;
    status('изменения не сохранены', 'wait');
    clearTimeout(saveT);
    saveT = setTimeout(save, 1200);
    if (rerender) render();
  }
  // дождаться сохранения (перед переносом песни в другой проект — сервер должен видеть то же, что и вы)
  async function flush() {
    clearTimeout(saveT);
    for (let i = 0; i < 40 && (dirty || saving); i++) { if (!saving) await save(); else await new Promise(r => setTimeout(r, 250)); }
    return !dirty;
  }
  async function save() {
    if (saving) { again = true; return; }
    saving = true;
    status('сохраняю…', 'wait');
    let r = null;
    try { r = await apiPost({ action: 'music_save', token: getToken(), work: W.id, albums, baseRev: rev }); } catch (e) {}
    saving = false;
    if (r && r.ok) {
      rev = r.rev; dirty = again;
      try { localStorage.setItem('np-music@' + W.id, JSON.stringify({ albums, rev })); } catch (e) {}
      status(again ? 'сохраняю…' : 'сохранено', 'ok');
      if (again) { again = false; save(); }
    } else if (r && r.conflict) {
      status('альбомы правили в другом окне — обновите страницу', 'bad');
    } else if (r && r.error === 'auth') {
      status('вход редактора истёк — войдите снова', 'bad');
    } else {
      status('не сохранилось, пробую снова…', 'bad');
      setTimeout(save, 5000);
    }
  }
  function status(text, kind) {
    if (!statusEl) return;
    statusEl.textContent = text;
    statusEl.dataset.kind = kind || '';
    statusEl.hidden = !isEd();
  }
  window.addEventListener('beforeunload', e => {
    if (lyOpen && lyOpen.text !== lyOpen.start) lyCommit(true); // в модель и в черновик; сохранение уже пошло
    if (dirty) { e.preventDefault(); e.returnValue = ''; }
  });

  // ── Цвет альбома ─────────────────────────────────────────
  // средний «живой» цвет обложки: тёмные и серые пиксели не считаются
  function accentFrom(img) {
    try {
      const c = document.createElement('canvas'); c.width = c.height = 40;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(img, 0, 0, 40, 40);
      const d = x.getImageData(0, 0, 40, 40).data;
      let r = 0, g = 0, b = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) {
        const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
        if (mx < 50 || mx - mn < 28) continue;
        const w = (mx - mn) / 255;
        r += d[i] * w; g += d[i + 1] * w; b += d[i + 2] * w; n += w;
      }
      if (!n) return '';
      const h = v => Math.round(v / n).toString(16).padStart(2, '0');
      return '#' + h(r) + h(g) + h(b);
    } catch (e) { return ''; }
  }
  function applyAccent(a) {
    const acc = (a && a.accent) || '#d4af37';
    root.style.setProperty('--mu-acc', acc);
    bg.style.setProperty('--mu-acc', acc);
    const cover = a && typeof a.cover === 'string' ? a.cover : '';
    bg.classList.toggle('has-cover', !!cover);
    bg.style.backgroundImage = cover ? 'url("' + cover.replace(/"/g, '%22') + '")' : '';
  }

  // ── Звук ─────────────────────────────────────────────────
  const audio = NPVol.bind(new Audio());
  audio.preload = 'metadata';
  let playing = null;            // { a, t } — что стоит в плеере
  let loadingId = null;
  const peaksCache = new Map();  // id песни → пики для волны

  function embedOf(url) {
    let m;
    if ((m = url.match(/(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/))) return { src: 'https://www.youtube.com/embed/' + m[1], h: 'video', name: 'YouTube' };
    if (/soundcloud\.com\//.test(url)) return { src: 'https://w.soundcloud.com/player/?url=' + encodeURIComponent(url) + '&color=%23d4af37&auto_play=false&visual=false&show_comments=false', h: 166, name: 'SoundCloud' };
    if ((m = url.match(/music\.yandex\.(?:ru|com|by|kz)\/album\/(\d+)\/track\/(\d+)/))) return { src: 'https://music.yandex.ru/iframe/#track/' + m[2] + '/' + m[1], h: 180, name: 'Яндекс Музыке' };
    if ((m = url.match(/music\.yandex\.(?:ru|com|by|kz)\/album\/(\d+)\/?$/))) return { src: 'https://music.yandex.ru/iframe/#album/' + m[1], h: 450, name: 'Яндекс Музыке' };
    if ((m = url.match(/open\.spotify\.com\/(track|album)\/(\w+)/))) return { src: 'https://open.spotify.com/embed/' + m[1] + '/' + m[2], h: m[1] === 'track' ? 152 : 380, name: 'Spotify' };
    if (/bandcamp\.com\/EmbeddedPlayer\//.test(url)) return { src: url.replace(/^http:/, 'https:'), h: 120, name: 'Bandcamp' };
    return null;
  }
  const hostName = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return 'сайте'; } };
  const playable = t => t && t.audio && t.audio.type === 'file';

  async function play(a, t) {
    if (!playable(t)) { go('t', t.id); return; }
    if (playing && playing.t.id === t.id) { if (audio.paused) audio.play().catch(() => {}); return; }
    playing = { a, t };
    loadingId = t.id;
    audio.pause();
    updateUI();
    try {
      const url = await driveAudioUrl(t.audio.id);
      if (loadingId !== t.id) return;
      audio.src = url;
      loadingId = null;
      await audio.play().catch(() => {});
      if (!peaksCache.has(t.id)) wave(t.id, url);
    } catch (e) {
      loadingId = null;
      toast('Песня не загрузилась. Проверьте связь и нажмите ещё раз.');
    }
    updateUI();
  }
  function toggle(a, t) {
    if (playing && playing.t.id === t.id && !loadingId) { if (audio.paused) audio.play().catch(() => {}); else audio.pause(); }
    else play(a, t);
  }
  function step(dir) {
    if (!playing) return;
    const list = playing.a.tracks.filter(playable);
    const i = list.findIndex(x => x.id === playing.t.id);
    const n = list[i + dir];
    // страницу за песней ведём, только если открыта игравшая песня и сейчас ничего не правят:
    // в редакторе следующая песня играет в плеере внизу, а вы остаётесь там, где работаете
    const follow = route.t === playing.t.id && !isEd() && !lyOpen && !recording;
    if (n) { play(playing.a, n); if (follow) go('t', n.id); }
  }
  audio.addEventListener('ended', () => step(1));
  ['play', 'pause', 'loadedmetadata'].forEach(ev => audio.addEventListener(ev, () => {
    if (ev === 'loadedmetadata' && playing && !playing.t.dur && isFinite(audio.duration)) {
      playing.t.dur = Math.round(audio.duration);
      if (isEd()) changed(false);
    }
    updateUI();
  }));

  // волна: пики громкости из самого файла
  async function wave(id, url) {
    try {
      const buf = await fetch(url).then(r => r.arrayBuffer());
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctx = new Ctx();
      const data = await new Promise((res, rej) => ctx.decodeAudioData(buf, res, rej));
      ctx.close && ctx.close();
      const ch = data.getChannelData(0), N = 180, size = Math.floor(ch.length / N), peaks = [];
      let max = 0;
      for (let i = 0; i < N; i++) {
        let s = 0;
        for (let j = i * size, e = j + size; j < e; j += 16) s = Math.max(s, Math.abs(ch[j]));
        peaks.push(s); max = Math.max(max, s);
      }
      peaksCache.set(id, peaks.map(v => (max ? v / max : 0)));
      drawWave();
    } catch (e) {}
  }
  // Живая дорожка: тонкая линия времени, из которой у бегунка вырастают светящиеся столбики звука.
  // Они качаются и раздвигают мглу вокруг; там, откуда ушёл цвет, волосок отмирает: сереет и безвольно
  // повисает под черту той же длины. Курсор, касаясь, их шевелит.
  // Высоту берём из пиков самого файла (живой анализ звука ломается на чужих адресах файлов).
  const WPAD = 20;
  const SEG = 5, SEG_K = [6, 8, 10.5, 13, 16]; // звенья от корня к кончику: кончик мягче и быстрее — вянет сверху
  const viz = { id: null, t: 0, raf: 0, stirAge: 0, mx: -1e4, my: -1e4, mvx: 0, mt: 0 };
  window.NPViz = viz; // для отладки дорожки
  function vizReset(N, id) {
    // мёртвый волосок — цепочка из SEG звеньев: углы A, скорости W, свой изгиб в покое R (как у водоросли)
    const hm = new Float32Array(N), fq = new Float32Array(N);
    for (let i = 0; i < N; i++) { hm[i] = Math.random() < 0.12 ? 1.25 + Math.random() * 0.25 : 0.65 + Math.random() * 0.55; fq[i] = 0.7 + Math.random() * 0.8; }
    Object.assign(viz, { id, N, hm, fq, v: new Float32Array(N), kick: 0, emb: [], dry: new Uint8Array(N), spd: new Float32Array(N), lag: new Float32Array(N), lastDry: 0, pk: new Float32Array(N), age: new Float32Array(N), lastBar: -1, e: new Float32Array(N), L: new Float32Array(N), dead: new Uint8Array(N), A: new Float32Array(N * SEG), W: new Float32Array(N * SEG), R: new Float32Array(N * SEG), push: new Float32Array(N) });
  }
  // качание живого волоска: своя частота, вперёд по ходу песни клонится сильнее, чем назад
  const swayOf = (i, e, T) => Math.sin(T * 2.3 * viz.fq[i] + i * 0.9) * (2 + e * 7) + Math.sin(T * 4.1 + i * 0.37) * 1.5 + viz.push[i] + e * 4;
  // ── Второй вид дорожки — «самописец»: бегунок — перо, оно дрожит по громкости и процарапывает запись
  // на закопчённой ленте. Позади остаётся борозда; свежая ещё тёплая, остывает до серого. Выбор вида — vizMode.
  let vizMode = 'hairs'; try { vizMode = localStorage.getItem('np-viz') === 'pen' ? 'pen' : 'hairs'; } catch (e) {}
  const pen = { id: null, w: 0, lo: null, hi: null, hot: null, y: 0, vy: 0, last: -1, st: 0 };
  function drawPen(x, o) {
    const { w, h, isCur, live, p, acc, peaks, base, now, dt, T, c } = o;
    const W = Math.max(1, Math.round(w)), amp0 = Math.min(30, base - 8), DN = 0.7; // вниз — короче: там строка времени
    if (pen.id !== route.t || pen.w !== W) {
      Object.assign(pen, { id: route.t, w: W, lo: new Float32Array(W), hi: new Float32Array(W), hot: new Float32Array(W), er: new Float32Array(W), eraseTo: -1, last: -1, y: 0, vy: 0 });
    }
    const px = Math.min(W - 1, Math.floor(p * W));
    const ampAt = k => { const v = peaks ? peaks[Math.min(peaks.length - 1, Math.floor(k / W * peaks.length))] : 0.5; return amp0 * (0.12 + 0.88 * Math.sqrt(v)); };
    // открыли песню посреди игры — уже записанное не пустое: дописываем по громкости, как будто перо там прошло
    if (isCur && pen.last < 0 && px > 0) {
      for (let k = 0; k < px; k++) { const a = ampAt(k) * (0.45 + 0.55 * Math.random()); pen.lo[k] = -a * DN * (0.5 + 0.5 * Math.random()); pen.hi[k] = a * (0.6 + 0.4 * Math.random()); }
      pen.last = px;
    }
    // перемотали назад — запись впереди пера стирается
    // перемотали назад — запись впереди пера не исчезает разом, а быстро растворяется справа налево
    if (pen.last > px) {
      const span = pen.last - px;
      for (let k = px + 1; k <= pen.last; k++) if (!pen.er[k]) pen.er[k] = now + (pen.last - k) / span * 320 + Math.random() * 60;
      pen.eraseTo = Math.max(pen.eraseTo, pen.last); pen.last = px;
    }
    if (live) {
      // перо: рывками к случайной цели в пределах громкости, с отдачей — как стрелка сейсмографа
      const a = ampAt(px);
      if (Math.random() < dt * 38) pen.tg = (Math.random() * 2 - 1) * a * (Math.random() < 0.15 ? 1 : 0.65);
      pen.vy += ((pen.tg || 0) - pen.y) * 900 * dt - pen.vy * 26 * dt;
      pen.y = Math.max(-amp0 * DN, Math.min(amp0, pen.y + pen.vy * dt));
      // кадр перескочил через несколько столбцов — перо успело там подёргаться: дописываем дрожь, а не одну и ту же черту
      // большой скачок — это перемотка: перепрыгнутое дописываем холодным, без свечения
      const jump = px - pen.last > 12;
      for (let k = Math.max(0, pen.last + 1); k < px; k++) { const a = ampAt(k) * (0.3 + 0.7 * Math.random()); pen.lo[k] = -a * DN * Math.random(); pen.hi[k] = a * Math.random(); pen.hot[k] = jump ? 0 : now; }
      for (let k = Math.max(0, pen.last + 1); k <= px; k++) pen.er[k] = 0; // перо пишет поверх растворяющегося — новое не гасим
      pen.lo[px] = Math.min(0, pen.y); pen.hi[px] = Math.max(0, pen.y);
      pen.lo[px] = Math.min(pen.lo[px], pen.y); pen.hi[px] = Math.max(pen.hi[px], pen.y); pen.hot[px] = now;
      pen.last = px;
      if (window.NPMgla && NPMgla.stir && ++pen.st >= 5 && Math.abs(pen.y) > amp0 * 0.4) {
        pen.st = 0; const r = c.getBoundingClientRect();
        NPMgla.stir(r.left + WPAD + px, r.top + base - pen.y, 0, -pen.vy * 0.3, 0.25, 30);
      }
    }
    // лента: тонкая линия; запись — вертикальные царапины, свежие тёплые, остывшие — серые
    x.fillStyle = 'rgba(216, 211, 200, 0.14)'; x.fillRect(0, base, w, 1);
    const light = document.documentElement.dataset.theme === 'light';
    const warmCols = [];
    let erasing = false;
    for (let k = 0; k <= Math.min(Math.max(pen.last, pen.eraseTo), W - 1); k++) {
      let lo = pen.lo[k], hi = pen.hi[k]; if (hi - lo < 0.5) continue;
      let ea = 1;
      if (pen.er[k]) {
        const f = (now - pen.er[k]) / 260;
        if (f >= 1) { pen.lo[k] = pen.hi[k] = pen.hot[k] = pen.er[k] = 0; continue; }
        erasing = true;
        if (f > 0) {
          // рассыпается: тускнеет, оседает к линии, редеет
          if (Math.random() < f * 0.7) continue;
          ea = 1 - f; const sh = 1 - f * 0.7; hi *= sh; lo *= sh;
        }
      }
      x.fillStyle = light ? 'rgba(40, 38, 34, ' + (0.55 * ea).toFixed(3) + ')' : 'rgba(205, 200, 190, ' + ((0.32 + 0.1 * (k % 3 === 0)) * ea).toFixed(3) + ')';
      x.fillRect(k, base - hi, 1, hi - lo);
      const age = (now - pen.hot[k]) / 2600;
      if (pen.hot[k] && age < 1) warmCols.push(k, (1 - age) * (1 - age));
    }
    // только что записанное светится: цвет альбома и блум; у каждого столбика своя яркость — затухание
    // непрерывное. Блум — те же столбики на маленьком холсте (в 4 раза меньше), растянутые обратно: мягкое
    // размытие без ступенек и без дорогой тени на каждый столбик
    if (warmCols.length) {
      const S = 4, gw = Math.ceil((w + 2 * WPAD) / S), gh = Math.ceil(h / S);
      if (!pen.g) { pen.g = document.createElement('canvas'); pen.gx = pen.g.getContext('2d'); }
      if (pen.g.width !== gw || pen.g.height !== gh) { pen.g.width = gw; pen.g.height = gh; }
      const g = pen.gx; g.clearRect(0, 0, gw, gh); g.fillStyle = acc;
      for (let j = 0; j < warmCols.length; j += 2) {
        const k = warmCols[j], wv = warmCols[j + 1];
        g.globalAlpha = wv; g.fillRect((k + WPAD) / S - 0.5, (base - pen.hi[k]) / S - 0.5, 1.5, (pen.hi[k] - pen.lo[k]) / S + 1);
      }
      x.save(); x.globalCompositeOperation = 'lighter'; x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
      x.globalAlpha = 0.9; x.drawImage(pen.g, -WPAD - S, -S, gw * S + 2 * S, gh * S + 2 * S);
      x.globalAlpha = 0.6; x.drawImage(pen.g, -WPAD - 2 * S, -2 * S, gw * S + 4 * S, gh * S + 4 * S);
      x.fillStyle = acc;
      for (let j = 0; j < warmCols.length; j += 2) { const k = warmCols[j]; x.globalAlpha = warmCols[j + 1] * 0.95; x.fillRect(k, base - pen.hi[k], 1, pen.hi[k] - pen.lo[k]); }
      x.restore();
    }
    // перо: тонкий рычаг сверху наискось и острый кончик на записи
    if (isCur) {
      const tx = p * w, ty = base - pen.y;
      x.strokeStyle = light ? 'rgba(30, 28, 26, 0.7)' : 'rgba(230, 225, 214, 0.75)'; x.lineWidth = 1;
      x.beginPath(); x.moveTo(tx + 26, 2); x.lineTo(tx, ty); x.stroke();
      x.fillStyle = acc; x.beginPath(); x.arc(tx, ty, live ? 1.8 : 1.4, 0, 6.283); x.fill();
    }
    if (!erasing) pen.eraseTo = -1;
    if ((erasing || (!live && Math.abs(pen.vy) > 1)) && !live && !viz.raf) viz.raf = requestAnimationFrame(() => { viz.raf = 0; drawWave(); });
    if (!live) pen.vy *= 0.8;
  }
  function drawWave() {
    const c = $('.mu-wave', view);
    if (!c || !route.t) return;
    const peaks = peaksCache.get(route.t);
    const dpr = Math.min(2, devicePixelRatio || 1);
    // холст шире дорожки на WPAD с каждой стороны: свет бегунка и волоски у краёв не обрезаются
    const cw = c.clientWidth, w = cw - 2 * WPAD, h = c.clientHeight;
    if (w <= 0) return;
    if (c.width !== Math.round(cw * dpr)) { c.width = Math.round(cw * dpr); c.height = Math.round(h * dpr); }
    const x = c.getContext('2d');
    x.setTransform(dpr, 0, 0, dpr, WPAD * dpr, 0);
    x.clearRect(-WPAD, 0, cw, h);
    const isCur = playing && playing.t.id === route.t, live = isCur && !audio.paused;
    const p = isCur && audio.duration ? audio.currentTime / audio.duration : 0;
    const acc = getComputedStyle(root).getPropertyValue('--mu-acc').trim() || '#d4af37';
    // мёртвые — почти цвет фона: в тёмной теме чуть светлее, в светлой чуть темнее; усохшие — ещё ближе к фону, с бурым оттенком
    const light = document.documentElement.dataset.theme === 'light';
    const deadCol = light ? 'rgb(206, 203, 195)' : 'rgb(38, 37, 36)', deadDry = light ? 'rgb(196, 186, 170)' : 'rgb(30, 27, 24)';
    const N = peaks ? peaks.length : 90, base = Math.round(h * 0.5), gap = w / N, maxL = base - 6;
    if (viz.id !== route.t || viz.N !== N) vizReset(N, route.t);
    const now = performance.now(), dt = Math.min(0.05, (now - (viz.t || now)) / 1000); viz.t = now;
    const T = now / 1000, ph = p * N;
    if (vizMode === 'pen') { drawPen(x, { w, h, isCur, live, p, acc, peaks, base, now, dt, T, c }); return; }
    // курсор у дорожки: где он сейчас и как быстро ведут
    const cmx = viz.mx, cmy = viz.my, cvx = now - viz.mt < 120 ? viz.mvx : 0;
    // линия времени: пройденное — цветом альбома, впереди — тускло
    x.lineCap = 'round';
    let busy = false;
    for (let i = 0; i < N; i++) {
      const d = i + 0.5 - ph, cx = (i + 0.5) * gap;
      // перемотали назад — впереди бегунка мёртвых нет, всё снова может вырасти
      if (d > 0.5 && viz.dead[i]) { viz.dead[i] = 0; viz.L[i] = 0; viz.e[i] = 0; }
      // касание курсора: толчок пропорционален скорости мыши и близости
      const near = Math.abs(cmx - cx) < 16 && cmy > base - maxL - 8 && cmy < base + maxL + 8 ? 1 - Math.abs(cmx - cx) / 16 : 0;
      if (near && cvx) {
        viz.push[i] = Math.max(-16, Math.min(16, viz.push[i] + cvx * 0.7 * near));
        if (viz.dead[i]) for (let k = 0; k < SEG; k++) viz.W[i * SEG + k] += cvx * 0.09 * near * (0.4 + k * 0.3);
      }
      viz.push[i] *= Math.max(0, 1 - dt * 3.2);
      if (Math.abs(viz.push[i]) > 0.05) busy = true;
      if (!viz.dead[i]) {
        let tg = 0;
        if (live && d < 1.6 && d > -4) {
          // выстреливает, когда бегунок уже рядом, и держится, пока он над ним; громкие места — выше, у каждого свой рост
          // впереди — выстреливает, у бегунка — в полную силу, позади ещё пару мгновений горит и пляшет
          const a = d > 0 ? 1 - d / 1.6 : d > -1 ? 1 : 1 - 0.12 * (-d - 1);
          const v = peaks ? peaks[i] : 0.5;
          const jit = 0.85 + 0.15 * Math.sin(T * 4 * viz.fq[i] + i * 2.1);
          tg = Math.max(0, Math.min(1.3, (0.35 + 0.6 * Math.sqrt(v)) * viz.hm[i] * (d > 0 ? a * a : a) * jit * (1 + 0.5 * viz.kick)));
        }
        // пружина с перехлёстом: рывок вверх и дрожь, а не медленное всплывание
        // быстрый подъём, медленный спад — без пружины: она на частых кадрах дрожала и не давала вырасти
        viz.e[i] = Math.max(0, Math.min(1.1, viz.e[i] + (tg - viz.e[i]) * Math.min(1, dt * (tg > viz.e[i] ? 9 : 3))));
        const e = viz.e[i];
        viz.pk[i] = Math.max(viz.pk[i], e);
        viz.L[i] = e * maxL;
        // цвет ушёл: бегунок позади и свечение только начало спадать — волосок отмирает той длины, какой был
        // бегунок прошёл — волосок отмирает сразу, той высоты, до какой успел дорасти
        if (d < -4 && e * maxL > 3) {
          viz.dead[i] = 1; viz.age[i] = now;
          // отмирают неравномерно: у каждого своя задержка и своя скорость падения
          viz.lag[i] = Math.random() < 0.35 ? 80 + Math.random() * 380 : 0;
          viz.spd[i] = 0.55 + Math.random() * 0.9;
          // усохшие идут пятнами: после усохшего следующий чаще тоже усыхает, иначе — редко
          viz.dry[i] = Math.random() < (viz.lastDry ? 0.55 : 0.1) ? 1 : 0; viz.lastDry = viz.dry[i];
          // изгиб в покое: S-образный, у каждого свой — висит не верёвкой, а увядшей водорослью;
          // усохший — скрючен дугой в одну сторону
          const amp = 0.25 + Math.random() * 0.35, ph0 = Math.random() * 6.28, curl = (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.25);
          // стартует с того же наклона, что был у живого, и уже чуть согнутым — без подмены на прямую палку
          // звенья встают ровно по той кривой, какой волосок был живым, — никакого скачка формы в миг смерти
          const swN = swayOf(i, e, T), lenN = e * maxL;
          const qx = u => 2 * (1 - u) * u * (-swN * 0.6) + u * u * swN, qy = u => -(2 * (1 - u) * u * lenN * 0.55 + u * u * lenN);
          for (let k = 0; k < SEG; k++) {
            const j = i * SEG + k, u0 = k / SEG, u1 = (k + 1) / SEG;
            viz.A[j] = Math.atan2(qx(u1) - qx(u0), -(qy(u1) - qy(u0)));
            viz.W[j] = -1.2 - 0.5 * k; viz.R[j] = viz.dry[i] ? curl * (k + 0.6) : amp * Math.sin(ph0 + k * 1.25);
          }
        }
        else if (e > 0.012) {
          busy = true;
          const len = Math.min(e, 1.45) * maxL;
          const sway = swayOf(i, e, T);
          // искры с кончиков сильных волосков — летят вверх и гаснут
          if (live && e > 0.55 && viz.emb.length < 50 && Math.random() < dt * 4 * e) viz.emb.push({ x: cx + sway, y: base - len, vx: (Math.random() - 0.3) * 18, vy: -25 - Math.random() * 45 * e, t: now, life: 500 + Math.random() * 700 });
          const tipX = cx + sway, tipY = base - len;
          const path = () => { x.beginPath(); x.moveTo(cx, base); x.quadraticCurveTo(cx - sway * 0.6, base - len * 0.55, tipX, tipY); };
          x.globalCompositeOperation = 'lighter';
          x.strokeStyle = acc; x.globalAlpha = 0.16 * e + 0.04; x.lineWidth = Math.max(3, gap * 1.6); path(); x.stroke();
          x.globalAlpha = 0.55 + 0.45 * e; x.lineWidth = Math.max(1.2, gap * 0.42); path(); x.stroke();
          x.globalAlpha = 0.35 * e; x.fillStyle = '#fff6dc'; x.beginPath(); x.arc(tipX, tipY, 1 + e * 1.4, 0, 6.283); x.fill();
          x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
        }
      }
      if (viz.dead[i]) {
        // мёртвый волосок: звенья клонятся влево и вниз (к −π); кончик мягче и быстрее, поэтому сначала
        // сгибается верх, потом валится весь; в покое держит свой изгиб
        // усохший ещё и съёживается — до трёх четвертей длины
        const shr = viz.dry[i] ? 1 - 0.28 * Math.min(1, (now - viz.age[i]) / 1600) : 1;
        if (viz.dry[i] && shr > 0.721) busy = true;
        const L = viz.L[i] * shr, sl = L / SEG, held = now - viz.age[i] < viz.lag[i];
        let px = cx, py = base, prevA = 0, moving = false;
        x.beginPath(); x.moveTo(px, py);
        for (let k = 0; k < SEG; k++) {
          const j = i * SEG + k, tgt = -Math.PI + viz.R[j] + viz.push[i] * 0.03;
          const K = SEG_K[k] * viz.spd[i];
          if (held) { prevA = viz.A[j]; const a = viz.A[j], nx = px + Math.sin(a) * sl, ny = py - Math.cos(a) * sl; x.lineTo(nx, ny); px = nx; py = ny; moving = true; continue; }
          // пружина к цели + связь с предыдущим звеном (не ломается углом) + вязкость
          viz.W[j] += (K * (tgt - viz.A[j]) * 0.35 + 6 * (prevA - viz.A[j]) * (k ? 1 : 0) - 2.2 * viz.W[j]) * dt;
          viz.A[j] += viz.W[j] * dt;
          if (Math.abs(viz.W[j]) > 0.02) moving = true;
          const a = viz.A[j], nx = px + Math.sin(a) * sl, ny = py - Math.cos(a) * sl;
          x.quadraticCurveTo(px + Math.sin(a) * sl * 0.5 + Math.cos(a) * 0.6, py - Math.cos(a) * sl * 0.5, nx, ny);
          px = nx; py = ny; prevA = a;
        }
        if (moving) busy = true;
        // свечение живого гаснет на самом мёртвом волоске (тот же ореол, та же искра) — без мигания в миг смерти;
        // затем остаётся почти цвет фона
        const fade = Math.min(1, (now - viz.age[i]) / 450), e0 = viz.e[i];
        x.lineJoin = 'round';
        x.strokeStyle = viz.dry[i] ? deadDry : deadCol; x.globalAlpha = 0.5 * Math.min(1, fade * 1.4);
        x.lineWidth = Math.max(1, gap * 0.36); x.stroke();
        if (fade < 1) {
          busy = true; const k = 1 - fade;
          x.globalCompositeOperation = 'lighter'; x.strokeStyle = acc;
          x.globalAlpha = (0.16 * e0 + 0.04) * k; x.lineWidth = Math.max(3, gap * 1.6); x.stroke();
          x.globalAlpha = (0.55 + 0.45 * e0) * k; x.lineWidth = Math.max(1.2, gap * 0.42); x.stroke();
          x.globalAlpha = 0.35 * e0 * k; x.fillStyle = '#fff6dc'; x.beginPath(); x.arc(px, py, 1 + e0 * 1.4, 0, 6.283); x.fill();
          x.globalCompositeOperation = 'source-over';
        }
        x.globalAlpha = 1;
      }
    }
    // сама черта — поверх корней волосков, чтобы они её не перебивали
    x.fillStyle = 'rgba(216, 211, 200, 0.18)'; x.fillRect(0, base, w, 1);
    x.fillStyle = acc; x.globalAlpha = 0.75; x.fillRect(0, base, p * w, 1); x.globalAlpha = 1;
    // конвульсии: изредка какой-нибудь мёртвый волосок дёргается
    if (live && Math.random() < dt * 1.6) {
      const cands = []; for (let i = 0; i < Math.min(N, Math.floor(ph)); i++) if (viz.dead[i] && now - viz.age[i] > 1500) cands.push(i);
      if (cands.length) {
        const i = cands[Math.floor(Math.random() * cands.length)], s = (Math.random() < 0.5 ? -1 : 1) * (2.5 + Math.random() * 4);
        for (let k = 1; k < SEG; k++) viz.W[i * SEG + k] += s * (k / SEG) * (Math.random() * 0.6 + 0.7) * (k % 2 ? 1 : -0.6);
      }
    }
    // резкий и громкий момент песни — сигнал для щупалец из дыры под обложкой
    if (live && peaks) {
      const ci = Math.min(N - 1, Math.floor(ph));
      if (ci !== viz.lastBar) {
        if (viz.lastBar >= 0 && ci === viz.lastBar + 1) {
          let avg = 0; for (let k = 1; k <= 4; k++) avg += peaks[Math.max(0, ci - k)] / 4;
          const v = peaks[ci], jump = v - avg;
          if ((v > 0.72 && jump > 0.18) || (v > 0.93 && v >= peaks[Math.max(0, ci - 1)])) viz.kick = 1;
          if ((v > 0.72 && jump > 0.18) || (v > 0.93 && v >= peaks[Math.max(0, ci - 1)])) document.dispatchEvent(new CustomEvent('np-beat', { detail: { s: Math.min(1, v * 0.6 + jump) } }));
        }
        viz.lastBar = ci;
      }
    }
    viz.kick = Math.max(0, viz.kick - dt * 2.5);
    if (viz.emb.length) {
      busy = true;
      x.globalCompositeOperation = 'lighter'; x.fillStyle = acc;
      viz.emb = viz.emb.filter(p => {
        const k = (now - p.t) / p.life; if (k >= 1) return false;
        p.vy *= 1 - dt * 0.8; p.x += (p.vx + Math.sin((now + p.t) / 170) * 10) * dt; p.y += p.vy * dt;
        x.globalAlpha = (1 - k) * 0.85; x.beginPath(); x.arc(p.x, p.y, 0.6 + (1 - k) * 0.9, 0, 6.283); x.fill();
        return true;
      });
      x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
    }
    // бегунок — светящаяся точка; блум вокруг мерцает, пока песня играет
    if (isCur) {
      const px = p * w, py = base + 0.5;
      const fl = live ? 0.62 + 0.22 * Math.sin(T * 7.3) * Math.sin(T * 3.1 + 1) + 0.16 * Math.sin(T * 17.9) : 0.45;
      const R = (9 + 7 * fl) * (1 + 0.8 * viz.kick);
      x.globalCompositeOperation = 'lighter';
      const gr = x.createRadialGradient(px, py, 0, px, py, R);
      gr.addColorStop(0, 'rgba(255, 246, 220,' + (0.9 * fl).toFixed(3) + ')');
      gr.addColorStop(0.25, acc); gr.addColorStop(1, 'rgba(0,0,0,0)');
      x.globalAlpha = 0.55 * fl + 0.15; x.fillStyle = gr; x.beginPath(); x.arc(px, py, R, 0, 6.283); x.fill();
      x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
      x.fillStyle = '#fff6dc'; x.beginPath(); x.arc(px, py, 2.4, 0, 6.283); x.fill();
    }
    // мглу вокруг раздвигают самые сильные столбики у бегунка
    if (live && window.NPMgla && NPMgla.stir && ++viz.stirAge >= 4) {
      viz.stirAge = 0;
      const r = c.getBoundingClientRect();
      for (let k = -1; k <= 1; k++) {
        const i = Math.max(0, Math.min(N - 1, Math.round(ph - 1 + k * 2))), e = viz.e[i];
        if (e < 0.1) continue;
        const sx = r.left + WPAD + (i + 0.5) * gap, sy = r.top + base - e * maxL;
        NPMgla.stir(sx, sy, Math.sin(T * 2.3 + i) * 40, -60 - 120 * e, 0.12 + 0.3 * e, 26 + 40 * e);
      }
    }
    // догорают, падают и качаются и без песни — дорисовываем, пока всё не успокоится
    if (busy && !live && !viz.raf) viz.raf = requestAnimationFrame(() => { viz.raf = 0; drawWave(); });
  }
  // Значок «играет» в списке песен — те же волоски в миниатюре: пучок из пяти, растут из черты
  // по громкости текущего места песни, светятся и качаются
  let eqRaf = 0;
  const eqHm = [0.75, 1.1, 0.9, 1.25, 0.7], eqV = new Float32Array(5), eqE = new Float32Array(5);
  function eqTick() {
    eqRaf = 0;
    const cs = view ? view.querySelectorAll('.mu-row.is-playing .mu-eq') : [];
    if (!cs.length || audio.paused) return;
    const T = performance.now() / 1000, pk = playing && peaksCache.get(playing.t.id);
    const p = audio.duration ? audio.currentTime / audio.duration : 0;
    const v = pk ? pk[Math.min(pk.length - 1, Math.floor(p * pk.length))] : 0.6;
    const acc = getComputedStyle(root).getPropertyValue('--mu-acc').trim() || '#d4af37';
    for (let k = 0; k < 5; k++) {
      const tg = (0.3 + 0.7 * v) * eqHm[k] * (0.6 + 0.4 * Math.abs(Math.sin(T * (5 + k * 1.7) + k * 2.1)));
      eqV[k] += ((tg - eqE[k]) * 320 - eqV[k] * 16) / 60; eqE[k] = Math.max(0, Math.min(1.3, eqE[k] + eqV[k] / 60));
    }
    if (vizMode === 'pen') { eqPen(cs, v, acc); eqRaf = requestAnimationFrame(eqTick); return; }
    cs.forEach(c => {
      const x = c.getContext('2d'), W = c.width, H = c.height, base = H - 4;
      x.clearRect(0, 0, W, H); x.lineCap = 'round';
      x.fillStyle = acc; x.globalAlpha = 0.5; x.fillRect(4, base, W - 8, 1.5);
      for (let k = 0; k < 5; k++) {
        const cx = 9 + k * 7.5, e = eqE[k], len = e * (base - 4), sw = Math.sin(T * 2.6 + k * 1.3) * (2 + e * 4) + e * 2.5;
        const path = () => { x.beginPath(); x.moveTo(cx, base); x.quadraticCurveTo(cx - sw * 0.6, base - len * 0.55, cx + sw, base - len); };
        x.globalCompositeOperation = 'lighter'; x.strokeStyle = acc;
        x.globalAlpha = 0.18 * e + 0.05; x.lineWidth = 5; path(); x.stroke();
        x.globalAlpha = 0.6 + 0.4 * Math.min(1, e); x.lineWidth = 1.8; path(); x.stroke();
        x.globalAlpha = 0.45 * Math.min(1, e); x.fillStyle = '#fff6dc'; x.beginPath(); x.arc(cx + sw, base - len, 1.6, 0, 6.283); x.fill();
        x.globalCompositeOperation = 'source-over';
      }
      x.globalAlpha = 1;
    });
    eqRaf = requestAnimationFrame(eqTick);
  }
  // самописец в миниатюре: лента бежит влево, перо у правого края дёргается по громкости,
  // свежая запись светится цветом альбома и остывает до серого
  const eqTr = { hi: new Float32Array(40), lo: new Float32Array(40), y: 0, vy: 0, tg: 0, acc: 0, t: 0 };
  function eqPen(cs, v, acc) {
    const now = performance.now(), dt = Math.min(0.05, (now - (eqTr.t || now)) / 1000); eqTr.t = now;
    if (Math.random() < dt * 30) eqTr.tg = (Math.random() * 2 - 1) * (0.3 + 0.7 * Math.sqrt(v));
    eqTr.vy += (eqTr.tg - eqTr.y) * 900 * dt - eqTr.vy * 26 * dt; eqTr.y = Math.max(-1, Math.min(1, eqTr.y + eqTr.vy * dt));
    // лента сдвигается на один столбик примерно 40 раз в секунду
    eqTr.acc += dt * 40;
    while (eqTr.acc >= 1) { eqTr.acc -= 1; eqTr.hi.copyWithin(0, 1); eqTr.lo.copyWithin(0, 1); eqTr.hi[39] = 0; eqTr.lo[39] = 0; }
    eqTr.hi[39] = Math.max(eqTr.hi[39], eqTr.y); eqTr.lo[39] = Math.min(eqTr.lo[39], eqTr.y);
    cs.forEach(c => {
      const x = c.getContext('2d'), W = c.width, H = c.height, mid = H / 2, A = H / 2 - 3, x0 = 2;
      x.clearRect(0, 0, W, H);
      x.fillStyle = 'rgba(216, 211, 200, 0.18)'; x.fillRect(0, mid, W, 1);
      for (let k = 0; k < 40; k++) {
        const hi = eqTr.hi[k], lo = eqTr.lo[k]; if (hi - lo < 0.02) continue;
        const warm = Math.pow(k / 39, 3), px = x0 + k * 1.05;
        x.fillStyle = 'rgba(205, 200, 190, 0.4)'; x.globalAlpha = 1; x.fillRect(px, mid - hi * A, 1, (hi - lo) * A || 1);
        x.globalCompositeOperation = 'lighter'; x.fillStyle = acc; x.globalAlpha = warm; x.fillRect(px, mid - hi * A, 1, (hi - lo) * A || 1);
        x.globalAlpha = warm * 0.25; x.fillRect(px - 1, mid - hi * A - 1, 3, (hi - lo) * A + 2);
        x.globalCompositeOperation = 'source-over';
      }
      x.globalAlpha = 1;
      // перо
      const tx = x0 + 39 * 1.05, ty = mid - eqTr.y * A;
      x.strokeStyle = 'rgba(230, 225, 214, 0.7)'; x.lineWidth = 1; x.beginPath(); x.moveTo(tx + 6, 1); x.lineTo(tx, ty); x.stroke();
      x.fillStyle = acc; x.beginPath(); x.arc(tx, ty, 1.6, 0, 6.283); x.fill();
    });
  }
  audio.addEventListener('play', () => { if (!eqRaf) eqRaf = requestAnimationFrame(eqTick); });
  // курсор над дорожкой — запоминаем положение и скорость, волоски сами решат, задело ли их
  addEventListener('pointermove', e => {
    if (!view || !e.target.matches || !e.target.matches('.mu-wave')) { viz.mx = -1e4; return; }
    const r = e.target.getBoundingClientRect(), nx = e.clientX - r.left - WPAD, ny = e.clientY - r.top, now = performance.now();
    if (viz.mt && now - viz.mt < 100 && viz.mx > -1e3) viz.mvx = (nx - viz.mx) / Math.max(8, now - viz.mt) * 16;
    viz.mx = nx; viz.my = ny; viz.mt = now;
    if (audio.paused && !viz.raf) viz.raf = requestAnimationFrame(() => { viz.raf = 0; drawWave(); });
  }, { passive: true });

  // текущее время → кадр интерфейса
  let raf = 0;
  function tick() {
    raf = 0;
    if (playing && route.t === playing.t.id) {
      const tm = $('.mu-time', view);
      if (tm) tm.textContent = fmt(audio.currentTime) + ' / ' + fmt(audio.duration || playing.t.dur);
      drawWave();
      syncLyrics();
    }
    const bar = $('.mu-dock-bar span', dock);
    if (bar && audio.duration) bar.style.width = (audio.currentTime / audio.duration * 100) + '%';
    if (!audio.paused) raf = requestAnimationFrame(tick);
  }
  audio.addEventListener('play', () => { if (!raf) raf = requestAnimationFrame(tick); });
  audio.addEventListener('seeked', () => { if (!raf) raf = requestAnimationFrame(tick); });

  // ── Текст песни в такт ───────────────────────────────────
  let litLine = -1, userScrolled = 0;
  // «следить за текстом»: камера едет за поющейся строкой, только если читатель сам это включил
  let follow = false; try { follow = localStorage.getItem('np-follow') === '1'; } catch (e) {}
  function syncLyrics() {
    const t = findTrack(route.t);
    if (!t || !t.t.sync || recording) return;
    const now = audio.currentTime, ly = (t.t.lyrics || '').split('\n');
    let k = -1;
    // строка без текста не загорается; ноль у строки после первой — это не отметка (так сохранялись пустые)
    t.t.sync.forEach((v, i) => { if (v != null && (ly[i] || '').trim() && (v > 0 || k < 0) && v <= now + 0.15) k = i; });
    // строка та же и уже подсвечена — ничего не делаем; страницу перерисовали — подсветим снова
    if (k === litLine && (k < 0 || (lineEl(k) && lineEl(k).classList.contains('is-lit')))) return;
    litLine = k;
    const lines = [...view.querySelectorAll('.mu-ly-line')];
    lines.forEach(el => { const i = +el.dataset.i; el.classList.toggle('is-lit', i === k); el.classList.toggle('is-past', i < k); });
    const on = lineEl(k);
    // в редакторе экран за песней не едет: вы правите название, описание или текст, и страница не должна уходить из-под рук
    if (on && follow && !isEd() && Date.now() - userScrolled > 4000) glideTo(on);
  }
  // плавная докрутка к строке: своя анимация с мягким началом и концом, а не рывок браузера;
  // новая строка во время движения просто сдвигает цель
  let glide = null;
  function glideTo(el) {
    const box = document.getElementById('music') || document.scrollingElement;
    const r = el.getBoundingClientRect(), br = box === document.scrollingElement ? { top: 0, height: innerHeight } : box.getBoundingClientRect();
    const target = Math.max(0, Math.min(box.scrollHeight - box.clientHeight, box.scrollTop + (r.top - br.top) - (br.height - r.height) / 2 + br.height * 0.08));
    if (reduce()) { box.scrollTop = target; return; }
    const from = box.scrollTop;
    if (Math.abs(target - from) < 2) return;
    if (glide) { glide.to = target; return; }
    glide = { from, to: target, t0: performance.now(), box };
    // пока камера едет к строке — время мглы и частиц ускоряется, потом возвращается
    if (window.NPMgla && NPMgla.warp && audio && !audio.paused) NPMgla.warp(2.6, 1500);
    const D = 900, ease = x => x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    (function step(now) {
      if (!glide) return;
      const g = glide, k = Math.min(1, (now - g.t0) / D);
      g.box.scrollTop = g.from + (g.to - g.from) * ease(k);
      if (k < 1) requestAnimationFrame(step); else glide = null;
    })(glide.t0);
  }
  ['wheel', 'touchmove'].forEach(ev => window.addEventListener(ev, () => { userScrolled = Date.now(); glide = null; }, { passive: true }));

  const lineEl = i => view.querySelector('.mu-ly-line[data-i="' + i + '"]');
  // запись таймингов: песня с начала, пробел (или кнопка) отмечает начало следующей строки
  let recording = null;
  // from — дорасставить с этой строки: остальные отметки остаются, звук — чуть раньше предыдущей отметки
  let pickRec = null;
  function startRecord(a, t, from) {
    const lines = (t.lyrics || '').split('\n'), part = from != null && Array.isArray(t.sync);
    pickRec = null;
    recording = { t, lines, i: part ? from : 0, from: part ? from : 0, part, n: 0, sync: part ? lines.map((l, i) => t.sync[i] == null ? null : t.sync[i]) : lines.map(() => null) };
    let at = 0;
    if (part) for (let i = from - 1; i >= 0; i--) if (t.sync[i] != null) { at = Math.max(0, t.sync[i] - 1.5); break; }
    litLine = -1;
    renderSong();
    if (!playing || playing.t.id !== t.id) play(a, t).then(() => { audio.currentTime = at; });
    else { audio.currentTime = at; audio.play().catch(() => {}); }
    nextRecLine();
  }
  function nextRecLine() {
    if (!recording) return;
    while (recording.i < recording.lines.length && !recording.lines[recording.i].trim()) recording.i++;
    view.querySelectorAll('.mu-ly-line').forEach(el => { el.classList.toggle('is-next', +el.dataset.i === recording.i); });
    const nx = lineEl(recording.i);
    if (nx) glideTo(nx);
    const hint = $('.mu-rec-hint', view);
    if (hint) hint.textContent = recording.i < recording.lines.length ? 'Строка ' + (recording.lines.slice(0, recording.i + 1).filter(s => s.trim()).length) + ' из ' + recording.lines.filter(s => s.trim()).length + ': нажмите пробел, когда её начнут петь' + (recording.part ? '. «Готово» — сохранить отмеченное, остальные отметки останутся как были' : '') : 'Все строки отмечены';
  }
  function stamp() {
    if (!recording) return;
    if (recording.i >= recording.lines.length) { finishRecord(true); return; }
    let v = Math.max(0, Math.round((audio.currentTime - 0.12) * 100) / 100);
    // строка не может начаться раньше предыдущей отмеченной
    for (let j = recording.i - 1; j >= 0; j--) if (recording.sync[j] != null) { v = Math.max(v, Math.round((recording.sync[j] + 0.05) * 100) / 100); break; }
    recording.sync[recording.i] = v;
    recording.n++;
    lineEl(recording.i)?.classList.add('is-past');
    recording.i++;
    nextRecLine();
    if (recording.i >= recording.lines.length) finishRecord(true);
  }
  function finishRecord(keep) {
    if (!recording) return;
    if (keep && recording.part && !recording.n) keep = false;
    if (keep) {
      // дорасстановка: следующие строки со старыми отметками раньше только что поставленной — их отметки уже неверны
      if (recording.part) { const last = recording.sync[recording.i - 1]; for (let j = recording.i; j < recording.sync.length; j++) if (recording.sync[j] != null && last != null && recording.sync[j] < last) recording.sync[j] = null; }
      recording.t.sync = recording.sync; changed(false);
      toast(recording.part ? 'Тайминги дорасставлены: строк — ' + recording.n + '. Остальные отметки на месте' : 'Тайминги сохранены: строки будут загораться в такт');
    }
    recording = null;
    renderSong();
  }
  document.addEventListener('keydown', e => {
    if (!root || root.hidden) return;
    if (recording && (e.code === 'Space' || e.key === ' ')) { e.preventDefault(); stamp(); return; }
    if (recording && e.key === 'Escape') { e.preventDefault(); finishRecord(false); return; }
    if (pickRec && e.key === 'Escape') { e.preventDefault(); pickRec = null; renderSong(); return; }
    const typing = e.target.closest && e.target.closest('input, textarea, [contenteditable="true"], [contenteditable="plaintext-only"]');
    if (!typing && (e.code === 'Space') && playing) { e.preventDefault(); toggle(playing.a, playing.t); }
  });

  // ── Маршруты ─────────────────────────────────────────────
  function go(kind, id) {
    const h = kind ? '#/' + kind + '/' + id : '#/';
    if (location.hash !== h) location.hash = h; else readRoute();
  }
  let lastRouteKey = null;
  // ── Обложка крупно ───────────────────────────────────────
  // Пластинка уезжает в конверт, а сама обложка вырастает из своего места: тот же наклон, блик, тень,
  // та же пластинка внутри, вокруг расходится волна. Крупная тоже поворачивается за курсором и чуть
  // дышит. Всё движение — пружины с вязким затуханием, как под водой: ни рывка на старте, ни резкой
  // остановки; закрытие посреди полёта разворачивает её плавно, с той же скорости.
  // Технически это двойник, нарисованный сразу в крупном размере (чёткий), который сначала сжат до
  // маленькой обложки; глубина и перспектива у него в том же масштабе, поэтому на старте он неотличим.
  // Справа — текст к обложке (о группе, кто работал над альбомом): правится той же панелью, что сценарий.
  const NOTE_CLS = /^(action-line|dialogue-line|plaque|scene-title|name|fx-(scramble|glitch|censor|bloom|amber|shake))$/;
  const NOTE_TAGS = { DIV: 1, H2: 1, SPAN: 1, B: 1, STRONG: 1, I: 1, EM: 1, S: 1, STRIKE: 1, DEL: 1, BR: 1, A: 1 };
  function cleanNote(html) {
    const box = document.createElement('div');
    box.innerHTML = String(html || '');
    // «рандомизация» могла подменить буквы на миг — сохраняем настоящие
    box.querySelectorAll('[data-orig]').forEach(n => { n.textContent = n.dataset.orig; });
    box.querySelectorAll('canvas, script, style, iframe, object, embed, svg, img, video, audio').forEach(n => n.remove());
    (function walk(el) {
      [...el.childNodes].forEach(n => {
        if (n.nodeType === 8) { n.remove(); return; }
        if (n.nodeType !== 1) return;
        walk(n);
        if (!NOTE_TAGS[n.tagName]) { n.replaceWith(...n.childNodes); return; }
        [...n.attributes].forEach(at => {
          const k = at.name.toLowerCase();
          if (k === 'class') { const c = at.value.split(/\s+/).filter(x => NOTE_CLS.test(x)).join(' '); if (c) n.setAttribute('class', c); else n.removeAttribute('class'); return; }
          if (k === 'href' && n.tagName === 'A' && /^https?:\/\//i.test(at.value)) return;
          if (/^data-[a-z][a-z0-9-]*$/.test(k) && !/^data-(orig|sel-a|sel-b)$/.test(k) && /^[\w,.\-]{0,40}$/.test(at.value)) return;
          n.removeAttribute(at.name);
        });
        if (n.tagName === 'A') { n.target = '_blank'; n.rel = 'noopener noreferrer'; }
      });
    })(box);
    // строка текста — всегда блок: голый текст наверху становится обычной строкой
    let line = null;
    [...box.childNodes].forEach(n => {
      const block = n.nodeType === 1 && /^(DIV|H2)$/.test(n.tagName);
      if (block) { line = null; if (!n.className) n.className = 'action-line'; return; }
      if (n.nodeType === 3 && !n.data.trim() && !line) { n.remove(); return; }
      if (!line) { line = document.createElement('div'); line.className = 'action-line'; n.before(line); }
      line.appendChild(n);
    });
    const html2 = box.innerHTML.trim();
    return box.textContent.replace(/[\s\u200b]+/g, '') ? html2 : '';
  }
  let lb = null;
  function openCover(img) {
    if (lb) return;
    const a = findAlbum(route.a);
    if (!a) return;
    const ed = isEd(), still = reduce();
    let sl0 = img.closest('.mu-3d'), st0 = img.closest('.mu-stage');
    const showNote = ed || !!a.note;
    // где маленькая обложка стоит в раскладке (без наклона)
    const home = () => { const r = st0.getBoundingClientRect(); return { x: r.left, y: r.top, w: sl0.offsetWidth || r.width }; };
    let h0 = home();
    const disc0 = sl0.querySelector('.mu-disc'), dcs = disc0 ? getComputedStyle(disc0) : null;
    const dtr = dcs ? String(dcs.translate || '0').split(' ')[0] : '0';
    const discPx = /%$/.test(dtr) ? parseFloat(dtr) / 100 * disc0.offsetWidth : parseFloat(dtr) || 0;
    const discRot = dcs && dcs.rotate && dcs.rotate !== 'none' ? dcs.rotate : '';

    const ov = document.createElement('div');
    ov.className = 'mu-lb' + (showNote ? ' has-note' : '');
    ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', img.alt || 'обложка');
    ov.innerHTML =
      '<div class="mu-lb-fly"><div class="mu-lb-persp"><div class="mu-sleeve mu-sleeve--big mu-3d mu-lb-sleeve">' +
        '<img class="mu-cover" alt="' + esc(img.alt || '') + '" src="' + esc(img.currentSrc || img.src) + '"><span class="mu-glare" aria-hidden="true"></span><span class="mu-disc" aria-hidden="true"></span>' +
      '</div></div></div>' +
      (showNote ? '<div class="mu-lb-note"' + (ed ? ' contenteditable="true" spellcheck="true" data-ph="О группе, кто играл, кто рисовал обложку…" aria-label="текст к обложке"' : '') + '></div>' : '') +
      '<button type="button" class="mu-lb-x" aria-label="закрыть обложку">×</button>';
    const fly = $('.mu-lb-fly', ov), persp = $('.mu-lb-persp', ov), sl = $('.mu-lb-sleeve', ov), disc = $('.mu-disc', sl), note = $('.mu-lb-note', ov);
    if (discRot) disc.style.rotate = discRot;
    if (note) {
      note.innerHTML = a.note ? cleanNote(a.note) : '<div class="action-line"><br></div>';
    }

    // куда встаёт: с текстом — левее центра, текст справа; без текста — в центр
    let G = null;
    function place() {
      const vw = innerWidth, vh = innerHeight, narrow = vw < 760;
      let W, X, Y;
      const cap = Math.max(img.naturalWidth || 0, h0.w * 1.6);
      if (showNote && !narrow) {
        const tw = Math.min(400, Math.max(250, vw * 0.27)), gap = Math.min(80, Math.max(32, vw * 0.045));
        W = Math.min(vh * 0.8, vw - tw - gap - 96, cap);
        X = (vw - (W + gap + tw)) / 2; Y = (vh - W) / 2;
        Object.assign(note.style, { left: X + W + gap + 'px', top: vh / 2 + 'px', width: tw + 'px', maxHeight: W + 'px', bottom: '' });
        note.classList.remove('is-below');
      } else if (showNote) {
        W = Math.min(vw - 40, vh * 0.5, cap); X = (vw - W) / 2; Y = Math.max(20, vh * 0.05);
        Object.assign(note.style, { left: '20px', top: Y + W + 28 + 'px', width: vw - 40 + 'px', maxHeight: '', bottom: '20px' });
        note.classList.add('is-below');
      } else {
        W = Math.min(vw * 0.88, vh * 0.86, cap); X = (vw - W) / 2; Y = (vh - W) / 2;
      }
      G = { W, X, Y, K: W / h0.w };
      Object.assign(fly.style, { left: X + 'px', top: Y + 'px', width: W + 'px', height: W + 'px' });
      // глубина и перспектива — в масштабе обложки: сжатый двойник выглядит как маленькая
      sl.style.setProperty('--k', G.K.toFixed(4));
      persp.style.perspective = (1050 * G.K).toFixed(0) + 'px';
    }
    place();

    // пружины: p — путь от маленькой к крупной, остальное — наклон, приближение, блик, пластинка
    const sp = (x) => ({ x, v: 0 });
    const S = { p: sp(still ? 1 : 0), rx: sp(tilt.rx), ry: sp(tilt.ry), s: sp(tilt.s), g: sp(tilt.g), gx: sp(tilt.gx), gy: sp(tilt.gy), d: sp(discPx) };
    const K = { p: [0.016, 1], rx: [0.009, 0.8], ry: [0.009, 0.8], s: [0.012, 0.9], g: [0.02, 1], gx: [0.02, 1], gy: [0.02, 1], d: [0.03, 1] };
    const ptr = { x: 0, y: 0, has: false };
    let open = true, raf = 0, last = 0, t0 = performance.now(), noteOn = false;
    const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
    function targets(t) {
      if (!open) return { p: 0, rx: tilt.rx, ry: tilt.ry, s: tilt.s, g: tilt.g, gx: tilt.gx, gy: tilt.gy, d: 0 };
      const T = { p: 1, rx: 0, ry: 0, s: 1, g: 0.15, gx: 50, gy: 30, d: 0 };
      if (still) return T;
      if (ptr.has && fine) {
        const cx = G.X + G.W / 2, cy = G.Y + G.W / 2, half = G.W / 2;
        const over = Math.abs(ptr.x - cx) <= half && Math.abs(ptr.y - cy) <= half;
        if (over) {
          const nx = clamp1((ptr.x - cx) / half), ny = clamp1((ptr.y - cy) / half);
          Object.assign(T, { ry: nx * 6, rx: -ny * 6, g: 0.85, gx: 50 + nx * 45, gy: 50 + ny * 45 });
        } else {
          const nx = clamp1((ptr.x - cx) / innerWidth * 2), ny = clamp1((ptr.y - cy) / innerHeight * 2);
          Object.assign(T, { ry: nx * 2.4, rx: -ny * 2.4, g: 0.25, gx: 50 + nx * 30, gy: 30 + ny * 30 });
        }
      }
      // дыхание: медленный дрейф, как у предмета в толще воды
      const u = (t - t0) / 1000;
      T.rx += Math.sin(u * 0.71) * 0.9 + Math.sin(u * 0.29 + 1.3) * 0.5;
      T.ry += Math.sin(u * 0.53 + 0.6) * 1.2 + Math.sin(u * 0.23 + 2.1) * 0.6;
      return T;
    }
    function paint() {
      const p = S.p.x, sc = h0.w / G.W + (1 - h0.w / G.W) * p;
      const tx = (h0.x - G.X) * (1 - p), ty = (h0.y - G.Y) * (1 - p);
      fly.style.transform = 'translate(' + tx.toFixed(2) + 'px,' + ty.toFixed(2) + 'px) scale(' + sc.toFixed(5) + ')';
      const st = sl.style;
      st.setProperty('--rx', S.rx.x.toFixed(3) + 'deg'); st.setProperty('--ry', S.ry.x.toFixed(3) + 'deg');
      st.setProperty('--rxn', S.rx.x.toFixed(3)); st.setProperty('--ryn', S.ry.x.toFixed(3));
      st.setProperty('--s', S.s.x.toFixed(4)); st.setProperty('--g', Math.max(0, S.g.x).toFixed(3));
      st.setProperty('--gx', S.gx.x.toFixed(1) + '%'); st.setProperty('--gy', S.gy.x.toFixed(1) + '%');
      disc.style.translate = Math.max(0, S.d.x).toFixed(2) + 'px 0';
      disc.style.opacity = S.d.x < 0.5 && p > 0.5 ? '0' : '';
      ov.style.setProperty('--p', Math.max(0, Math.min(1, p)).toFixed(4));
      const nOn = open && p > 0.55;
      if (nOn !== noteOn) { noteOn = nOn; ov.classList.toggle('is-on', nOn); }
    }
    function frame(t) {
      raf = 0;
      const dt = last ? Math.min(3, (t - last) / 16.667) : 1; last = t;
      const T = targets(t);
      let moving = false;
      for (const k in S) {
        const o = S[k], [kk, z] = K[k];
        o.v += (kk * (T[k] - o.x) - 2 * Math.sqrt(kk) * z * o.v) * dt;
        o.x += o.v * dt;
        if (Math.abs(T[k] - o.x) > 0.002 || Math.abs(o.v) > 0.002) moving = true; else { o.x = T[k]; o.v = 0; }
      }
      paint();
      if (!open && S.p.x <= 0.003 && Math.abs(S.p.v) < 0.003) { done(); return; }
      // открытая обложка дышит всё время; без дыхания (уменьшить движение) цикл засыпает
      if (moving || (open && !still)) raf = requestAnimationFrame(frame);
    }
    const kick = () => { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } };

    // маленькая обложка прячется: дальше это она же, только крупно
    const hideHome = () => { st0.classList.add('is-lifted'); };
    hideHome();
    document.body.classList.add('mu-lb-open');
    root.appendChild(ov);
    if (note && window.rehydrateEffects) try { rehydrateEffects(); } catch (e) {}
    paint();
    kick();
    if (window.NPFx && !still) window.NPFx.ripple({ left: h0.x, top: h0.y, width: h0.w, height: h0.w }, view);

    const onMove = e => { ptr.x = e.clientX; ptr.y = e.clientY; ptr.has = true; kick(); };
    const onResize = () => { h0 = home(); place(); paint(); kick(); };
    document.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('resize', onResize);
    const back0 = document.activeElement;
    function done() {
      cancelAnimationFrame(raf); raf = 0;
      if (note) note.querySelectorAll('[data-glitch], .fx-glitch').forEach(el => window.dropLocalGlitch && window.dropLocalGlitch(el));
      ov.remove();
      st0.classList.remove('is-lifted');
      if (back0 && back0.isConnected && back0.focus) back0.focus({ preventScroll: true });
    }
    lb = {
      ov,
      // страница перерисовалась (заиграла песня, пришли данные) — прячем новую маленькую обложку
      rebind() {
        const s2 = $('.mu-stage', view), l2 = s2 && $('.mu-3d', s2);
        if (!s2 || !l2) return;
        st0.classList.remove('is-lifted'); st0 = s2; sl0 = l2;
        if (open) hideHome(); else st0.classList.add('is-lifted');
        h0 = home(); place();
      },
      close(now) {
        if (!lb) return;
        lb = null; open = false;
        document.body.classList.remove('mu-lb-open');
        document.removeEventListener('keydown', key, true);
        window.removeEventListener('resize', onResize);
        document.removeEventListener('pointermove', onMove);
        if (typeof window.closeFxPanel === 'function') try { window.closeFxPanel(); } catch (e) {}
        const tb = document.getElementById('toolbar'); if (tb) tb.style.display = 'none';
        if (note && document.activeElement && note.contains(document.activeElement)) document.activeElement.blur();
        h0 = home();
        // маленькая сейчас наклонена туда же, куда смотрит курсор — двойник приходит в тот же наклон
        if (now || still) { done(); return; }
        ov.classList.add('is-closing');
        kick();
      }
    };
    const key = e => {
      if (e.key === 'Escape') {
        const fx = document.getElementById('fx-panel');
        if (fx && !fx.hidden) return; // сначала закрываются настройки эффекта
        e.preventDefault(); e.stopPropagation(); lb && lb.close(); return;
      }
      if ((e.key === 'Enter' || e.key === ' ') && !(e.target.closest && e.target.closest('.mu-lb-note'))) { e.preventDefault(); e.stopPropagation(); lb && lb.close(); }
    };
    document.addEventListener('keydown', key, true);
    ov.addEventListener('click', e => { if (e.target.closest('.mu-lb-note')) return; lb && lb.close(); });
    // колесо над затемнением не листает страницу под ним; текст справа листается сам
    ov.addEventListener('wheel', e => { if (!(e.target.closest && e.target.closest('.mu-lb-note'))) e.preventDefault(); }, { passive: false });
    if (note && ed) {
      note.addEventListener('input', () => { a.note = cleanNote(note.innerHTML); changed(false); });
      note.addEventListener('paste', e => {
        e.preventDefault();
        const t = (e.clipboardData || window.clipboardData).getData('text/plain');
        document.execCommand('insertText', false, t);
      });
      note.addEventListener('focusout', () => { if (!note.textContent.replace(/[\s\u200b]+/g, '') && !note.querySelector('.action-line')) note.innerHTML = '<div class="action-line"><br></div>'; });
    }
    $('.mu-lb-x', ov).focus({ preventScroll: true });
  }
  function readRoute() {
    const m = location.hash.match(/^#\/(a|t)\/([\w-]+)/);
    route = { a: m && m[1] === 'a' ? m[2] : null, t: m && m[1] === 't' ? m[2] : null };
    if (lb) lb.close(true);
    if (lyOpen && route.t !== lyOpen.tid) lyCommit();
    if (pickRec && route.t !== pickRec) pickRec = null;
    if (recording && route.t !== recording.t.id) { recording = null; toast('Расстановка таймингов прервана: вы ушли со страницы песни. Отмеченные строки не сохранены.'); }
    litLine = -1;
    // альбом ↔ песня — мягкая смена кадра, а не мгновенная подмена страницы
    const key = (route.a || '') + '|' + (route.t || ''), moved = lastRouteKey != null && key !== lastRouteKey;
    lastRouteKey = key;
    const swap = () => {
      const sy = root ? root.scrollTop : 0;
      render();
      // та же страница (перерисовка) — прокрутку и курсор не трогаем; другая — наверх и фокус на неё
      if (moved) { window.scrollTo(0, 0); if (root) root.scrollTop = 0; view.focus({ preventScroll: true }); } else if (root) root.scrollTop = sy;
      if (focusNew && route.t === focusNew) {
        const el = $('.mu-song .mu-title', view);
        if (el && el.isContentEditable) { el.focus(); const rg = document.createRange(); rg.selectNodeContents(el); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(rg); }
      }
      focusNew = '';
    };
    if (moved && document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      document.documentElement.classList.add('vt-quick');
      const vt = document.startViewTransition(swap);
      vt.finished.finally(() => document.documentElement.classList.remove('vt-quick'));
    } else swap();
  }
  window.addEventListener('hashchange', () => { if (root && !root.hidden) readRoute(); });

  // ── Отрисовка ────────────────────────────────────────────
  function render() {
    if (!root) return;
    status(statusEl.textContent || 'сохранено', statusEl.dataset.kind);
    document.documentElement.classList.toggle('mu-on-song', !!route.t);
    if (!route.t && window.Comments && Comments.onSong) Comments.onSong(null);
    if (route.t) renderSong();
    else if (route.a && findAlbum(route.a) && (isEd() || !findAlbum(route.a).draft)) renderAlbum();
    else if (albums.length === 1 && !isEd() && !albums[0].draft) { route.a = albums[0].id; renderAlbum(); }
    else renderHome();
    updateDock();
    syncSwirl();
    initTilt();
    if (lb) lb.rebind();
    if (!audio.paused && !eqRaf) eqRaf = requestAnimationFrame(eqTick);
    // вкладка: песня — проект, альбом — проект, или просто проект
    const ft = route.t && findTrack(route.t), fa = route.a && findAlbum(route.a);
    npTitle(ft ? ft.t.title : fa ? fa.title : '', W && W.name);
  }

  // ── Обложка в объёме ─────────────────────────────────────
  // По навыку lightweight-3d-effects (freshtechbro/claudedesignskills, раздел Vanilla-Tilt): небольшой угол,
  // перспектива ~1000px, слои на разной глубине (конверт ближе, пластинка дальше) дают параллакс, блик идёт
  // за курсором, на касаниях и при «уменьшить движение» наклона нет. Без библиотеки: один цикл с мягким догоном.
  // Курсор над обложкой — она приближается и наклоняется сильнее; в стороне — едва поворачивается к нему.
  const tilt = { rx: 0, ry: 0, s: 1, gx: 50, gy: 30, g: 0, bx: 0, by: 0 };
  const tiltTo = Object.assign({}, tilt);
  let tiltRaf = 0, tiltEl = null, tiltStage = null, tiltNear = false;
  const TILT_MAX = 11, TILT_AMB = 3.5, TILT_ZOOM = 1.16;
  const clamp1 = v => Math.max(-1, Math.min(1, v));
  function tiltPaint() {
    if (!tiltEl) return;
    const st = tiltEl.style;
    st.setProperty('--rx', tilt.rx.toFixed(2) + 'deg'); st.setProperty('--ry', tilt.ry.toFixed(2) + 'deg');
    st.setProperty('--rxn', tilt.rx.toFixed(2)); st.setProperty('--ryn', tilt.ry.toFixed(2));
    st.setProperty('--s', tilt.s.toFixed(4)); st.setProperty('--gx', tilt.gx.toFixed(1) + '%'); st.setProperty('--gy', tilt.gy.toFixed(1) + '%'); st.setProperty('--g', tilt.g.toFixed(3));
    bg.style.translate = tilt.bx.toFixed(1) + 'px ' + tilt.by.toFixed(1) + 'px';
  }
  // пружина с вязким затуханием (как у крупной обложки): разгон плавный, остановка без щелчка
  const tiltV = {}, TILT_K = { s: [0.03, 0.9], bx: [0.008, 1], by: [0.008, 1] };
  let tiltLast = 0;
  function tiltStep(t) {
    const dt = tiltLast ? Math.min(3, (t - tiltLast) / 16.667) : 1; tiltLast = t;
    let moving = false;
    for (const k in tilt) {
      const [kk, z] = TILT_K[k] || [0.022, 0.85];
      let v = tiltV[k] || 0;
      v += (kk * (tiltTo[k] - tilt[k]) - 2 * Math.sqrt(kk) * z * v) * dt;
      tilt[k] += v * dt;
      if (Math.abs(tiltTo[k] - tilt[k]) < 0.002 && Math.abs(v) < 0.002) { tilt[k] = tiltTo[k]; v = 0; } else moving = true;
      tiltV[k] = v;
    }
    tiltPaint();
    tiltRaf = moving ? requestAnimationFrame(tiltStep) : 0;
    if (!tiltRaf) tiltLast = 0;
  }
  const tiltKick = () => { if (!tiltRaf) tiltRaf = requestAnimationFrame(tiltStep); };
  function tiltMove(e) {
    if (!tiltEl || !tiltEl.isConnected || e.pointerType === 'touch') return;
    const r = tiltStage.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const near = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (near) {
      const nx = clamp1((e.clientX - cx) / (r.width / 2)), ny = clamp1((e.clientY - cy) / (r.height / 2));
      Object.assign(tiltTo, { ry: nx * TILT_MAX, rx: -ny * TILT_MAX, s: TILT_ZOOM, gx: 50 + nx * 45, gy: 50 + ny * 45, g: 1 });
    } else {
      const nx = clamp1((e.clientX - cx) / innerWidth * 2), ny = clamp1((e.clientY - cy) / innerHeight * 2);
      Object.assign(tiltTo, { ry: nx * TILT_AMB, rx: -ny * TILT_AMB, s: 1, gx: 50 + nx * 30, gy: 30 + ny * 30, g: 0.25 });
    }
    // фон-обложка уходит чуть в противоположную сторону — глубина за конвертом
    tiltTo.bx = -((e.clientX / innerWidth) - 0.5) * 24; tiltTo.by = -((e.clientY / innerHeight) - 0.5) * 18;
    if (near !== tiltNear) { tiltNear = near; tiltStage.classList.toggle('is-near', near); }
    tiltKick();
  }
  function tiltRest() { Object.assign(tiltTo, { rx: 0, ry: 0, s: 1, g: 0, gx: 50, gy: 30, bx: 0, by: 0 }); if (tiltStage) tiltStage.classList.remove('is-near'); tiltNear = false; tiltKick(); }
  let tiltBound = false;
  function initTilt() {
    tiltStage = $('.mu-stage', view); tiltEl = tiltStage && $('.mu-3d', tiltStage);
    const on = !!tiltEl && !reduce() && matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (!on) { tiltEl = null; if (bg) bg.style.translate = ''; return; }
    tiltStage.classList.add('is-js');
    if (tiltNear) tiltStage.classList.add('is-near');
    tiltPaint(); // после перерисовки — с того же наклона, без рывка
    if (!tiltBound) {
      tiltBound = true;
      document.addEventListener('pointermove', tiltMove, { passive: true });
      document.documentElement.addEventListener('pointerleave', tiltRest);
      window.addEventListener('blur', tiltRest);
    }
  }

  const coverHtml = (a, cls) => typeof a.cover === 'string' && a.cover
    ? '<img class="' + cls + '" src="' + esc(a.cover) + '" alt="Обложка альбома «' + esc(a.title) + '»" crossorigin="anonymous" decoding="async">'
    : '<div class="' + cls + ' mu-nocover" aria-hidden="true"><span>' + esc((a.title || '?').slice(0, 1)) + '</span></div>';
  const albumMeta = a => {
    const n = a.tracks.length, sec = a.tracks.reduce((s, t) => s + (t.dur || 0), 0);
    return [a.year, n ? n + ' ' + plural(n, 'песня', 'песни', 'песен') : 'пока без песен', sec ? Math.max(1, Math.round(sec / 60)) + ' мин' : ''].filter(Boolean).join(' · ');
  };
  const back = (label, hash) => '<a class="mu-back" href="' + hash + '"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M7.5 2.5 4 6l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>' + esc(label) + '</a>';

  // путь в левом верхнем углу — как на всех уровнях сайта
  const trail = items => (window.Trail ? Trail.html([Trail.home()].concat(items), 'trail--music') : '');
  function renderHome() {
    applyAccent(albums[0]);
    bg.classList.remove('has-cover');
    view.innerHTML =
      '<header class="mu-head">' +
        trail([]) +
        '<h1 class="mu-work">' + esc(W.name) + '</h1>' +
        (W.kind ? '<p class="mu-kind">' + esc(W.kind) + '</p>' : '') +
      '</header>' +
      '<ul class="mu-grid">' + albums.map(a => (a.draft && !isEd())
        // черновик альбома: читателю — конверт без обложки, название и «скоро»
        ? '<li class="mu-tile is-soon"><div class="mu-tile-link" aria-disabled="true">' +
            '<span class="mu-sleeve">' + coverHtml(a, 'mu-tile-cover') + '</span>' +
            '<span class="mu-tile-title">' + esc(a.title) + '</span>' +
            '<span class="mu-tile-meta"><span class="soon-tag">скоро</span></span>' +
          '</div></li>'
        : '<li class="mu-tile' + (a.draft ? ' is-draft' : '') + '"' + (a.accent ? ' style="--mu-acc:' + esc(a.accent) + '"' : '') + '><a href="#/a/' + esc(a.id) + '" class="mu-tile-link">' +
          '<span class="mu-sleeve">' + coverHtml(a, 'mu-tile-cover') + '<span class="mu-disc" aria-hidden="true"></span></span>' +
          '<span class="mu-tile-title">' + esc(a.title) + '</span>' +
          '<span class="mu-tile-meta">' + (a.draft ? '<span class="draft-tag">черновик</span>' : '') + esc(albumMeta(a)) + '</span>' +
        '</a></li>').join('') +
        (isEd() ? '<li class="mu-tile mu-tile-add"><button type="button" class="mu-add-album" data-do="album-add"><span class="mu-plus" aria-hidden="true">+</span>новый альбом</button></li>' : '') +
      '</ul>' +
      (!albums.length && !isEd() ? '<p class="mu-empty">Альбомов пока нет.</p>' : '');
    typeTitle($('.mu-work', view));
  }
  let typedOnce = false;
  function typeTitle(el) {
    if (!el || typedOnce || reduce()) return;
    typedOnce = true;
    const txt = el.textContent;
    el.textContent = '';
    el.setAttribute('aria-label', txt);
    let i = 0;
    (function t() { el.textContent = txt.slice(0, ++i); if (i < txt.length) setTimeout(t, 38); })();
  }

  function renderAlbum() {
    const a = findAlbum(route.a);
    prefetchShelf();
    applyAccent(a);
    const ed = isEd();
    const curA = playing && playing.a.id === a.id;
    view.innerHTML =
      '<article class="mu-album' + (curA && !audio.paused ? ' is-spinning' : '') + '">' +
        trail(albums.length > 1 || ed ? [{ t: W.name, href: '#/' }] : []) +
        '<div class="mu-album-art">' +
          '<div class="mu-stage"><div class="mu-sleeve mu-sleeve--big mu-3d' + (coverBusy === a.id ? ' is-uploading' : '') + '">' + coverHtml(a, 'mu-cover') + '<span class="mu-glare" aria-hidden="true"></span><span class="mu-disc" aria-hidden="true"></span>' + (coverBusy === a.id ? '<span class="mu-cover-busy" role="status">загружаю на Диск…</span>' : '') + '</div></div>' +
          (ed ? '<div class="mu-cover-tools"><button type="button" class="mu-tool" data-do="cover"' + (coverBusy === a.id ? ' disabled' : '') + '>' + (a.cover ? 'сменить обложку' : 'добавить обложку') + '</button>' +
            (a.cover && coverBusy !== a.id ? '<button type="button" class="mu-tool" data-do="cover-del">убрать</button>' : '') +
            // свой цвет альбома: кнопка «плей», живые волоски, пройденная часть дорожки
            '<label class="mu-acc-pick" title="цвет альбома: кнопка «плей», волоски, дорожка"><input type="color" data-acc value="' + esc(/^#[0-9a-f]{6}$/i.test(a.accent || '') ? a.accent : '#d4af37') + '" aria-label="цвет альбома"><span>цвет</span></label>' +
            (a.cover ? '<button type="button" class="mu-tool" data-do="acc-auto">цвет из обложки</button>' : '') + '</div>' : '') +
        '</div>' +
        '<div class="mu-album-body">' +
          (ed && a.draft && window.DraftUI ? '<div class="mu-draft">' + DraftUI.chip('mu-dchip', 'альбом не опубликован', 'Альбом слышите только вы', 'Опубликовать альбом', ' data-do="album-pub"') + '</div>' : '') +
          '<h1 class="mu-title"' + (ed ? ' contenteditable="plaintext-only" spellcheck="false" data-field="title" aria-label="название альбома"' : '') + '>' + esc(a.title) + '</h1>' +
          '<p class="mu-meta">' + (ed ? '<input class="mu-year" data-field="year" value="' + esc(a.year) + '" placeholder="год" maxlength="12" aria-label="год"> · ' + esc(albumMeta(a).replace(/^\d{3,4} · /, '')) : esc(albumMeta(a))) + '</p>' +
          (a.desc || ed ? '<div class="mu-desc"' + (ed ? ' contenteditable="true" data-field="desc" data-ph="Пара слов об альбоме — о чём он, как писался" aria-label="описание альбома"' : '') + '>' + cleanRich(a.desc) + '</div>' : '') +
          '<ol class="mu-tracks">' + a.tracks.map((t, i) => trackRow(a, t, i, ed)).join('') + '</ol>' +
          (ed ? '<div class="mu-album-tools"><button type="button" class="mu-tool mu-tool--strong" data-do="track-add">+ песня</button>' +
            '<button type="button" class="mu-tool mu-tool--strong" data-do="track-cat">+ песня из каталога</button>' +
            (albums.length > 1 ? '<button type="button" class="mu-tool" data-do="album-left">раньше в дискографии</button>' : '') +
            (a.draft ? '' : '<button type="button" class="mu-tool" data-do="album-hide">снять с публикации</button>') +
            '<button type="button" class="mu-tool mu-danger" data-do="album-del">удалить альбом</button></div><div class="mu-confirm" hidden></div>' : '') +
        '</div>' +
      '</article>';
  }
  const REF_ICON = '<svg class="mu-ref-i" width="11" height="11" viewBox="0 0 12 12" aria-hidden="true"><path d="M5 3H3.5A1.5 1.5 0 0 0 2 4.5v4A1.5 1.5 0 0 0 3.5 10h4A1.5 1.5 0 0 0 9 8.5V7M7 2h3v3M10 2L5.5 6.5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const MORE_ICON = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="3" cy="7" r="1.2" fill="currentColor"/><circle cx="7" cy="7" r="1.2" fill="currentColor"/><circle cx="11" cy="7" r="1.2" fill="currentColor"/></svg>';
  function trackRow(a, t, i, ed) {
    const cur = playing && playing.t.id === t.id;
    const state = cur ? (loadingId === t.id ? 'is-loading' : audio.paused ? 'is-paused' : 'is-playing') : '';
    return '<li class="mu-row ' + state + (ed ? ' is-ed' : '') + '" data-id="' + esc(t.id) + '">' +
      (ed ? '<button type="button" class="mu-grip" data-do="grip" aria-label="переставить: ' + esc(t.title) + '. Тяните мышью или жмите ↑ ↓" title="тяните, чтобы переставить песню">' +
        '<svg width="8" height="14" viewBox="0 0 8 14" aria-hidden="true"><g fill="currentColor"><circle cx="2" cy="3" r="1"/><circle cx="6" cy="3" r="1"/><circle cx="2" cy="7" r="1"/><circle cx="6" cy="7" r="1"/><circle cx="2" cy="11" r="1"/><circle cx="6" cy="11" r="1"/></g></svg></button>' : '') +
      '<button type="button" class="mu-row-play" data-do="play" aria-label="' + (cur && !audio.paused ? 'пауза: ' : 'играть: ') + esc(t.title) + '"' + (t.audio ? '' : ' disabled') + '>' +
        '<span class="mu-num">' + (i + 1) + '</span>' +
        '<svg class="mu-i-play" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.8v8.4L10 6z" fill="currentColor"/></svg>' +
        '<svg class="mu-i-pause" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 2h2.2v8H3zM6.8 2H9v8H6.8z" fill="currentColor"/></svg>' +
        '<canvas class="mu-eq" width="48" height="36" aria-hidden="true"></canvas>' +
      '</button>' +
      '<a class="mu-row-title" href="#/t/' + esc(t.id) + '">' + esc(t.title) + (t._ref && !t._ref.missing && ed ? '<span class="mu-ext mu-refmark" title="та же песня, что в «' + esc(t._ref.album) + '» — правится там">' + REF_ICON + esc(t._ref.album) + '</span>' : t._ref && t._ref.missing ? '<span class="mu-ext">песня удалена</span>' : '') + (t.audio && t.audio.type === 'link' ? '<span class="mu-ext">' + esc(hostName(t.audio.url)) + '</span>' : '') + (!t.audio ? '<span class="mu-ext">без звука</span>' : '') + '</a>' +
      '<span class="mu-dur">' + (t.dur ? fmt(t.dur) : '') + '</span>' +
      (ed ? '<span class="mu-row-tools">' +
        (i > 0 ? '<button type="button" class="mu-tool" data-do="up" aria-label="выше: ' + esc(t.title) + '">↑</button>' : '') +
        (i < a.tracks.length - 1 ? '<button type="button" class="mu-tool" data-do="down" aria-label="ниже: ' + esc(t.title) + '">↓</button>' : '') +
        '<button type="button" class="mu-tool mu-more" data-do="tmenu" aria-haspopup="menu" aria-label="ещё: ' + esc(t.title) + '" title="переместить, добавить ещё в альбом">' + MORE_ICON + '</button>' +
        '<button type="button" class="mu-tool mu-danger" data-do="track-del" aria-label="' + (t.ref ? 'убрать из альбома: ' : 'удалить: ') + esc(t.title) + '">×</button></span>' : '') +
    '</li>';
  }

  // перерисовка страницы песни (играет следующая, загрузился звук, пришли данные) не теряет правку:
  // открытый редактор текста открывается снова с набранным, курсор в поле остаётся на месте
  function renderSong() {
    const ta = lyOpen && $('.mu-ly-input', view), ae = document.activeElement;
    const keepLy = lyOpen && ta ? { had: ae === ta, sel: [ta.selectionStart, ta.selectionEnd] } : lyOpen ? { had: false } : null;
    const fld = ae && ae.closest && view.contains(ae) && ae.closest('[data-field]');
    let caret = null;
    if (fld) { try { const sl = getSelection(); if (fld.tagName === 'INPUT') caret = [fld.selectionStart, fld.selectionEnd]; else if (sl.rangeCount) { const r = sl.getRangeAt(0), pre = r.cloneRange(); pre.selectNodeContents(fld); pre.setEnd(r.endContainer, r.endOffset); caret = pre.toString().length; } } catch (e) {} }
    // обложка-превью при перерисовке не пересоздаётся: та же картинка — тот же элемент (иначе она мигает)
    const oldStage = $('.mu-stage--small', view), oldSrc = oldStage && ($('img.mu-cover', oldStage) || {}).src;
    renderSong0();
    const nst = $('.mu-stage--small', view);
    if (oldStage && nst && oldStage.dataset.a === nst.dataset.a && oldSrc && oldSrc === ($('img.mu-cover', nst) || {}).src) nst.replaceWith(oldStage);
    const f = findTrack(route.t);
    if (lyOpen && f && f.t.id === lyOpen.tid && isEd()) lyricsEditor(f.t, keepLy);
    if (fld) {
      const nf = $('[data-field="' + fld.dataset.field + '"]', view);
      if (nf && nf !== fld) {
        nf.focus({ preventScroll: true });
        try {
          if (nf.tagName === 'INPUT') nf.setSelectionRange(caret[0], caret[1]);
          else if (caret != null) { const w = document.createTreeWalker(nf, NodeFilter.SHOW_TEXT); let left = caret, n; while ((n = w.nextNode())) { if (left <= n.length) { const r = document.createRange(); r.setStart(n, left); r.collapse(true); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(r); break; } left -= n.length; } }
        } catch (e) {}
      }
    }
  }
  // обсуждение — у самой песни: песня-ссылка из этого же проекта обсуждается там же, где оригинал
  const songKey = t => (t.ref && t.ref.w === W.id ? t.ref.t : t.id);
  const DISCUSS_ICON = '<svg width="14" height="14" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4.2h12v7.6H8.2L5 14.6v-2.8H3z"/></svg>';
  function songCount(n) {
    const b = $('.mu-discuss', view);
    if (!b) return;
    const c = $('.mu-dc-n', b);
    c.hidden = !n; c.textContent = n ? String(n) : '';
    b.setAttribute('aria-label', n ? 'обсуждение песни: ' + n + ' ' + plural(n, 'сообщение', 'сообщения', 'сообщений') : 'обсудить песню');
  }
  // текст для «Что это было?»: название и слова песни, без служебного
  function askData() {
    const f = route.t && findTrack(route.t);
    if (!f) return null;
    const { a, t } = f;
    const head = 'Песня «' + t.title + '»' + (a.title ? ' из альбома «' + a.title + '»' : '') + (W && W.name ? ' (' + W.name + ')' : '') + '.';
    const body = t.lyrics ? t.title.toUpperCase() + '\n\n' + t.lyrics.replace(/\n{3,}/g, '\n\n').trim() : '';
    return { kind: 'song', head, body };
  }
  function renderSong0() {
    const f = findTrack(route.t);
    // ссылка на песню при первой загрузке: ждём альбомы, а не сбрасываем адрес
    if (!f && !musicLoaded) { view.innerHTML = '<p class="mu-empty">Загружаю песню…</p>'; return; }
    if (!f) { route.t = null; render(); return; }
    const { a, t } = f;
    applyAccent(a);
    const ed0 = isEd(), ed = ed0 && !t.ref; // песня-ссылка правится в оригинале
    const lines = (t.lyrics || '').split('\n');
    const synced = !!t.sync && !recording;
    const picking = ed && pickRec === t.id && !recording && !!t.sync && playable(t);
    const cur = playing && playing.t.id === t.id;
    const emb = t.audio && t.audio.type === 'link' ? embedOf(t.audio.url) : null;
    const idx = a.tracks.indexOf(t);
    view.innerHTML =
      '<article class="mu-song">' +
        '<header class="mu-song-head">' +
          trail((albums.length > 1 || ed ? [{ t: W.name, href: '#/' }] : []).concat({ t: a.title, href: '#/a/' + a.id })) +
          '<div class="mu-song-top">' +
            // превью — в том же объёме, что крупная обложка альбома (наклон за курсором, блик), размер прежний
            '<div class="mu-stage mu-stage--small" data-a="' + esc(a.id) + '"><div class="mu-sleeve mu-sleeve--small mu-3d">' + coverHtml(a, 'mu-cover') + '<span class="mu-glare" aria-hidden="true"></span></div></div>' +
            '<div class="mu-song-hd">' + (ed0 ? '<p class="mu-song-n">' : '') + (ed0 ? '<button type="button" class="mu-tool mu-more" data-do="tmenu" aria-haspopup="menu" aria-label="ещё: переместить, добавить в альбом" title="переместить, добавить ещё в альбом">' + MORE_ICON + '</button></p>' : '') +
            '<h1 class="mu-title"' + (ed ? ' contenteditable="plaintext-only" spellcheck="false" data-field="ttitle" aria-label="название песни"' : '') + '>' + esc(t.title) + '</h1></div>' +
          '</div>' +
        '</header>' +
        (ed0 && t._ref ? '<div class="mu-refnote">' + (t._ref.missing ? '<p>Оригинал этой песни удалён. Уберите её из альбома или замените другой.</p>' :
          '<p>' + REF_ICON + 'Это та же песня, что в альбоме «' + esc(t._ref.album) + '»' + (t._ref.w !== W.id ? ' (' + esc(t._ref.work) + ')' : '') + '. Текст, звук и тайминги правятся там — здесь изменения видны сразу.</p>' +
          '<a class="mu-tool mu-tool--strong" href="' + (t._ref.w === W.id ? '#/t/' + esc(t._ref.t) : '?w=' + encodeURIComponent(t._ref.w) + '#/t/' + encodeURIComponent(t._ref.t)) + '">открыть оригинал</a>') + '</div>' : '') +
        (playable(t) ?
          '<div class="mu-player' + (cur && !audio.paused ? ' is-playing' : '') + (cur && loadingId === t.id ? ' is-loading' : '') + '">' +
            '<button type="button" class="mu-big-play" data-do="song-play" aria-label="' + (cur && !audio.paused ? 'пауза' : 'играть') + '">' +
              '<svg class="mu-i-play" width="18" height="18" viewBox="0 0 12 12" aria-hidden="true"><path d="M3.2 1.6v8.8L10.6 6z" fill="currentColor"/></svg>' +
              '<svg class="mu-i-pause" width="16" height="16" viewBox="0 0 12 12" aria-hidden="true"><path d="M3.2 1.8h1.9v8.4H3.2zM6.9 1.8h1.9v8.4H6.9z" fill="currentColor"/></svg>' +
              '<span class="mu-spin" aria-hidden="true"></span>' +
            '</button>' +
            '<div class="mu-scrub"><canvas class="mu-wave" role="slider" tabindex="0" aria-label="перемотка" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"></canvas>' +
            '<div class="mu-scrub-row"><span class="mu-time">' + (cur ? fmt(audio.currentTime) + ' / ' + fmt(audio.duration || t.dur) : '0:00 / ' + fmt(t.dur)) + '</span>' + (isEd() ? '<button type="button" class="mu-tool mu-vizmode" data-do="vizmode" title="вид дорожки — пока выбираем">' + (vizMode === 'pen' ? 'самописец' : 'волоски') + '</button>' : '') + (t.sync && t.lyrics ? '<button type="button" class="mu-tool mu-follow" data-do="follow" aria-pressed="' + follow + '" title="страница едет за строкой, которая поётся">следить за текстом</button>' : '') + NPVol.html() +
              '<span class="mu-skip"><button type="button" class="mu-tool" data-do="prev" aria-label="предыдущая песня"' + (idx > 0 ? '' : ' disabled') + '>‹ пред.</button>' + (a.tracks.length > 1 ? '<span class="mu-skip-n">' + (idx + 1) + ' из ' + a.tracks.length + '</span>' : '') +
              '<button type="button" class="mu-tool" data-do="next" aria-label="следующая песня"' + (idx < a.tracks.length - 1 ? '' : ' disabled') + '>след. ›</button></span></div></div>' +
          '</div>'
        : emb ? '<div class="mu-embed' + (emb.h === 'video' ? ' is-video' : '') + '"><iframe src="' + esc(emb.src) + '" title="Плеер ' + esc(emb.name) + '" loading="lazy" allow="autoplay; encrypted-media; fullscreen" ' + (emb.h !== 'video' ? 'height="' + emb.h + '"' : '') + ' referrerpolicy="strict-origin-when-cross-origin"></iframe></div>'
        : t.audio && t.audio.type === 'link' ? '<p class="mu-extlink"><a href="' + esc(t.audio.url) + '" target="_blank" rel="noopener noreferrer">Слушать на ' + esc(hostName(t.audio.url)) + ' ↗</a></p>'
        : '<p class="mu-nosound">' + (ed ? 'Звука пока нет — добавьте файл или ссылку ниже.' : 'Эту песню пока нельзя послушать.') + '</p>') +
        (ed ? audioEditor(t) : '') +
        (t.desc || ed ? '<div class="mu-desc"' + (ed ? ' contenteditable="true" data-field="tdesc" data-ph="Описание песни: история, кто играл, что важно услышать" aria-label="описание песни"' : '') + '>' + cleanRich(t.desc) + '</div>' : '') +
        '<section class="mu-lyrics' + (synced ? ' is-synced' : '') + (recording ? ' is-recording' : '') + '" aria-label="Текст песни">' +
          (ed && !recording ? '<div class="mu-ly-tools">' +
            '<button type="button" class="mu-tool" data-do="ly-edit">' + (t.lyrics ? 'править текст' : '+ текст песни') + '</button>' +
            (t.lyrics && playable(t) && t.sync ? '<button type="button" class="mu-tool mu-tool--strong" data-do="rec-pick" aria-pressed="' + (picking ? 'true' : 'false') + '">' + (picking ? 'не дорасставлять' : 'дорасставить с нужной строки') + '</button>' : '') +
            (t.lyrics && playable(t) ? '<button type="button" class="mu-tool" data-do="rec">' + (t.sync ? 'расставить все заново' : 'расставить тайминги') + '</button>' : '') +
            (t.sync ? '<button type="button" class="mu-tool" data-do="sync-del">убрать тайминги</button>' : '') + '</div>' +
            (picking ? '<p class="mu-pick-hint" role="status">Щёлкните строку, с которой продолжить: песня начнётся чуть раньше неё. Строки без отметки подчёркнуты пунктиром.</p>' : '') : '') +
          (recording ? '<div class="mu-rec"><p class="mu-rec-hint" role="status"></p><div class="mu-rec-btns"><button type="button" class="mu-rec-stamp" data-do="stamp">строка ↵ <kbd>пробел</kbd></button>' + (recording.part ? '<button type="button" class="mu-tool mu-tool--strong" data-do="rec-done">готово</button>' : '') + '<button type="button" class="mu-tool" data-do="rec-stop">отмена <kbd>Esc</kbd></button></div></div>' : '') +
          '<div class="mu-ly-text">' + (t.lyrics ? lines.map((l, i) => l.trim()
            ? '<p class="mu-ly-line' + (ed && t.sync && t.sync[i] == null && !recording ? ' no-sync' : '') + (picking ? ' is-pick' : '') + '" data-i="' + i + '"' + (picking ? ' role="button" tabindex="0" title="дорасставить тайминги с этой строки"' : synced && t.sync[i] != null ? ' role="button" tabindex="0" title="перейти к строке"' : '') + '>' + esc(l) + '</p>'
            : '<p class="mu-ly-gap" aria-hidden="true"></p>').join('') : (ed ? '' : '')) + '</div>' +
        '</section>' +
        // под текстом: обсудить с нейросетью и с людьми
        (!recording ? '<footer class="mu-after">' +
          (t.lyrics ? '<button type="button" class="np-ask-btn" data-ask="song" aria-haspopup="dialog" aria-expanded="false" data-tip="Обсудить с нейроночкой">Что это было?</button>' : '') +
          '<button type="button" class="mu-discuss" data-do="discuss" aria-label="обсудить песню">' + DISCUSS_ICON + '<span>обсудить песню</span><span class="mu-dc-n" hidden></span></button>' +
        '</footer>' : '') +
      '</article>';
    if (window.Comments && Comments.onSong) Comments.onSong({ ep: 'song:' + songKey(t), title: t.title, root: () => $('.mu-lyrics .mu-ly-text', view), onCount: songCount });
    if (recording) nextRecLine();
    requestAnimationFrame(() => { drawWave(); syncLyrics(); });
  }
  function audioEditor(t) {
    return '<div class="mu-src">' +
      '<p class="mu-src-now">' + (t.audio ? (t.audio.type === 'file' ? 'Звук: файл ' + esc(t.audio.name || '') : 'Звук: ссылка на ' + esc(hostName(t.audio.url))) : 'Звук не выбран') + '</p>' +
      '<div class="mu-src-btns"><label class="mu-tool mu-tool--strong mu-file">загрузить файл<input type="file" accept="audio/*" data-do="file"></label>' +
      '<button type="button" class="mu-tool" data-do="link">вставить ссылку</button>' +
      (t.audio ? '<button type="button" class="mu-tool mu-danger" data-do="audio-del">убрать звук</button>' : '') + '</div>' +
      '<p class="mu-src-hint">Файл — mp3, m4a, wav до 20 МБ; ляжет на ваш Google Диск. Ссылка — YouTube, SoundCloud, Яндекс Музыка, Spotify или код плеера Bandcamp.</p>' +
      '<div class="mu-confirm" hidden></div>' +
    '</div>';
  }

  // ── Мини-плеер ───────────────────────────────────────────
  function updateDock() {
    if (!dock) return;
    const show = playing && route.t !== playing.t.id;
    dock.hidden = !show;
    if (!show) return;
    const { a, t } = playing;
    dock.innerHTML =
      '<a class="mu-dock-info" href="#/t/' + esc(t.id) + '">' + (a.cover ? '<img src="' + esc(a.cover) + '" alt="">' : '<span class="mu-dock-nc"></span>') +
        '<span><b>' + esc(t.title) + '</b><small>' + esc(a.title) + '</small></span></a>' +
      '<button type="button" class="mu-dock-btn" data-do="dock-toggle" aria-label="' + (audio.paused ? 'играть' : 'пауза') + '">' +
        (audio.paused ? '<svg width="14" height="14" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 1.8v8.4L10 6z" fill="currentColor"/></svg>' : '<svg width="14" height="14" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 2h2.2v8H3zM6.8 2H9v8H6.8z" fill="currentColor"/></svg>') + '</button>' +
      '<button type="button" class="mu-dock-btn" data-do="dock-next" aria-label="следующая">›</button>' +
      NPVol.html() +
      '<span class="mu-dock-bar" aria-hidden="true"><span></span></span>';
  }
  // тьма на фоне закручивается вокруг пластинки, пока та крутится; песня встала или ушли с альбома — перестаёт
  function syncSwirl() {
    if (!window.NPMgla || !NPMgla.swirl) return;
    const art = view && view.querySelector('.mu-album.is-spinning');
    NPMgla.swirl(art ? art.querySelector('.mu-sleeve--big .mu-disc') || art.querySelector('.mu-disc') : null);
  }
  function updateUI() {
    if (!view) return;
    // точечно: строки альбома и кнопка плеера, без перерисовки текста (чтобы не сбить правку)
    view.querySelectorAll('.mu-row').forEach(r => {
      const cur = playing && playing.t.id === r.dataset.id;
      r.classList.toggle('is-loading', !!(cur && loadingId === r.dataset.id));
      r.classList.toggle('is-playing', !!(cur && !loadingId && !audio.paused));
      r.classList.toggle('is-paused', !!(cur && !loadingId && audio.paused));
    });
    const art = $('.mu-album', view);
    if (art) art.classList.toggle('is-spinning', !!(playing && playing.a.id === route.a && !audio.paused));
    syncSwirl();
    const pl = $('.mu-player', view);
    if (pl) {
      const cur = playing && playing.t.id === route.t;
      pl.classList.toggle('is-playing', !!(cur && !audio.paused));
      pl.classList.toggle('is-loading', !!(cur && loadingId === route.t));
      const b = $('.mu-big-play', pl); if (b) b.setAttribute('aria-label', cur && !audio.paused ? 'пауза' : 'играть');
    }
    updateDock();
    if (!raf && !audio.paused) raf = requestAnimationFrame(tick);
  }

  let toastT = 0;
  function toast(text) {
    let t = $('.mu-toast', root);
    if (!t) { t = document.createElement('div'); t.className = 'mu-toast'; t.setAttribute('role', 'status'); root.appendChild(t); }
    t.textContent = text; t.classList.add('is-on');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('is-on'), 3800);
  }

  // ── Действия ─────────────────────────────────────────────
  function confirmBox(box, text, okLabel, onOk) {
    box.hidden = false;
    box.innerHTML = '<p>' + esc(text) + '</p><div class="wf-btns"><button type="button" class="wf-cancel">Отмена</button><button type="button" class="wf-ok wf-danger">' + esc(okLabel) + '</button></div>';
    box.querySelector('.wf-cancel').onclick = () => { box.hidden = true; box.innerHTML = ''; };
    box.querySelector('.wf-ok').onclick = () => { box.hidden = true; onOk(); };
    box.querySelector('.wf-cancel').focus();
  }
  function linkBox(box, onOk) {
    box.hidden = false;
    box.innerHTML = '<label class="wf-f"><span>Ссылка на песню</span><input type="url" placeholder="https://…" spellcheck="false"></label><p class="wf-err" hidden></p><div class="wf-btns"><button type="button" class="wf-cancel">Отмена</button><button type="button" class="wf-ok">Готово</button></div>';
    const inp = box.querySelector('input');
    inp.focus();
    const ok = () => {
      let v = inp.value.trim();
      const m = v.match(/src="(https:\/\/[^"]+)"/); if (m) v = m[1]; // вставили код плеера целиком
      if (!/^https:\/\/\S+$/.test(v)) { const e = box.querySelector('.wf-err'); e.textContent = 'Нужна ссылка, начинающаяся с https://'; e.hidden = false; return; }
      box.hidden = true; onOk(v);
    };
    box.querySelector('.wf-ok').onclick = ok;
    box.querySelector('.wf-cancel').onclick = () => { box.hidden = true; box.innerHTML = ''; };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); if (e.key === 'Escape') box.querySelector('.wf-cancel').click(); });
  }
  function pickFile(accept) {
    return new Promise(res => {
      const i = document.createElement('input'); i.type = 'file'; i.accept = accept;
      i.onchange = () => res(i.files[0] || null);
      i.click();
    });
  }
  let coverBusy = '', focusNew = '';
  async function setCover(a) {
    const file = await pickFile('image/*');
    if (!file) return;
    const local = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(file); });
    const img = new Image();
    img.onload = () => { a.accent = accentFrom(img) || a.accent; };
    img.src = local;
    const prev = a.cover;
    a.cover = local; coverBusy = a.id; render();
    status('обложка загружается на Диск…', 'wait');
    // driveImage отдаёт { ok, url }: в альбом идёт только адрес
    const r = await driveImage(local, 'обложка ' + a.title).catch(() => null);
    const url = r && typeof r.url === 'string' ? r.url : '';
    coverBusy = '';
    if (!url || /^data:/.test(url)) { toast('Обложка не загрузилась на Диск. Попробуйте ещё раз.'); a.cover = prev || ''; render(); status('', ''); return; }
    a.cover = url; changed(true);
    toast('Обложка сохранена');
  }
  async function uploadAudio(t, file) {
    if (!file) return;
    const box = $('.mu-src-now', view);
    if (box) box.textContent = 'Загружаю «' + file.name + '» на Диск… это может занять минуту';
    const probe = new Audio(); probe.preload = 'metadata'; probe.src = URL.createObjectURL(file);
    probe.onloadedmetadata = () => { if (isFinite(probe.duration)) t.dur = Math.round(probe.duration); };
    const r = await uploadMedia(file);
    if (!r.ok) { toast(r.message || 'Файл не загрузился'); render(); return; }
    t.audio = { type: 'file', id: r.id, name: file.name.replace(/\.[a-z0-9]{2,5}$/i, '') };
    t.sync = null;
    changed(true);
    toast('Файл на Диске — песню можно слушать');
  }

  function onClick(e) {
    const el = e.target.closest('[data-do]');
    if (!el || el.disabled || el.tagName === 'INPUT') return;
    const d = el.dataset.do;
    const a = route.a ? findAlbum(route.a) : route.t ? (findTrack(route.t) || {}).a : null;
    const tr = route.t ? (findTrack(route.t) || {}).t : null;
    const row = el.closest('.mu-row');
    const rowT = row && a ? a.tracks.find(x => x.id === row.dataset.id) : null;
    if (d === 'play' && rowT) { toggle(a, rowT); return; }
    if (d === 'song-play' && tr) { toggle(a, tr); return; }
    if (d === 'vizmode') {
      vizMode = vizMode === 'pen' ? 'hairs' : 'pen'; try { localStorage.setItem('np-viz', vizMode); } catch (er) {}
      el.textContent = vizMode === 'pen' ? 'самописец' : 'волоски'; drawWave(); return;
    }
    if (d === 'follow') {
      follow = !follow; try { localStorage.setItem('np-follow', follow ? '1' : ''); } catch (er) {}
      el.setAttribute('aria-pressed', String(follow));
      if (follow) { userScrolled = 0; const on = lineEl(litLine); if (on) glideTo(on); }
      return;
    }
    if (d === 'prev' || d === 'next') { const i = a.tracks.indexOf(tr), n = a.tracks[i + (d === 'next' ? 1 : -1)]; if (n) { if (playing && playing.t.id === tr.id && playable(n)) play(a, n); go('t', n.id); } return; }
    if (d === 'dock-toggle' && playing) { toggle(playing.a, playing.t); return; }
    if (d === 'dock-next') { step(1); return; }
    if (d === 'stamp') { stamp(); return; }
    if (d === 'rec-stop') { finishRecord(false); return; }
    if (d === 'rec-done') { finishRecord(true); return; }
    if (d === 'rec-pick') { pickRec = pickRec ? null : route.t; renderSong(); return; }
    if (d === 'discuss') { if (window.Comments && Comments.discussSong) Comments.discussSong(); return; }
    if (!isEd()) return;
    if (d === 'album-add') {
      // новый альбом — черновик, пока не опубликован
      const al = { id: uid('a'), title: 'Новый альбом', year: String(new Date().getFullYear()), cover: '', accent: '', desc: '', tracks: [], draft: true };
      albums.push(al); changed(false); go('a', al.id); return;
    }
    if ((d === 'album-pub' || d === 'album-hide') && a) { setAlbumDraft(a, d === 'album-hide'); return; }
    if (d === 'cover' && a) { setCover(a); return; }
    if (d === 'acc-auto' && a && a.cover) {
      // заново из обложки; картинка с Диска может не дать прочесть свои точки — тогда скажем
      const img = new Image(); img.crossOrigin = 'anonymous';
      img.onload = () => { const c = accentFrom(img); if (c) { a.accent = c; applyAccent(a); changed(true); toast('Цвет взят из обложки'); } else toast('Не получилось взять цвет из обложки — выберите вручную'); };
      img.onerror = () => toast('Не получилось взять цвет из обложки — выберите вручную');
      img.src = a.cover + (a.cover.startsWith('data:') ? '' : (a.cover.includes('?') ? '&' : '?') + 'cors=1');
      return;
    }
    if (d === 'cover-del' && a) { a.cover = ''; a.accent = ''; changed(true); return; }
    if (d === 'track-add' && a) { const t = { id: uid('t'), title: 'Новая песня', dur: 0, audio: null, desc: '', lyrics: '', sync: null }; a.tracks.push(t); changed(false); go('t', t.id);
      // название сразу в правке — видно, что песня появилась, и можно печатать
      focusNew = t.id;
      toast('Песня добавлена — впишите название');
      return; }
    if (d === 'album-left' && a) { const i = albums.indexOf(a); if (i > 0) { albums.splice(i, 1); albums.splice(i - 1, 0, a); changed(true); toast('Альбом в дискографии на место раньше'); } return; }
    if (d === 'album-del' && a) {
      confirmBox($('.mu-confirm', view), 'Удалить альбом «' + a.title + '» и все его песни? Файлы со звуком останутся на Диске.', 'Удалить альбом', () => {
        albums = albums.filter(x => x !== a); if (playing && playing.a === a) { audio.pause(); playing = null; } changed(false); go('', '');
      });
      return;
    }
    if ((d === 'up' || d === 'down') && rowT) { const i = a.tracks.indexOf(rowT), j = i + (d === 'up' ? -1 : 1); a.tracks.splice(i, 1); a.tracks.splice(j, 0, rowT); changed(true); return; }
    if (d === 'tmenu') { const t0 = rowT || tr, a0 = rowT ? a : (findTrack(route.t) || {}).a; if (t0 && a0) trackMenu(el, a0, t0); return; }
    if (d === 'track-cat' && a) { addFromCatalog(a); return; }
    if (d === 'track-del' && rowT && rowT.ref) { a.tracks = a.tracks.filter(x => x !== rowT); if (playing && playing.t === rowT) { audio.pause(); playing = null; } changed(true); toast('Убрано из альбома. Оригинал песни на месте'); return; }
    if (d === 'track-del' && rowT) {
      confirmBox($('.mu-confirm', view), 'Удалить песню «' + rowT.title + '»?' + (refsTo(rowT).length ? ' Она добавлена ещё в ' + refsTo(rowT).length + ' ' + plural(refsTo(rowT).length, 'место', 'места', 'мест') + ' этого проекта — там её не станет.' : ''), 'Удалить', () => { a.tracks = a.tracks.filter(x => x !== rowT); if (playing && playing.t === rowT) { audio.pause(); playing = null; } changed(true); });
      return;
    }
    if (d === 'link' && tr) { linkBox($('.mu-src .mu-confirm', view), url => { tr.audio = { type: 'link', url }; tr.sync = null; changed(true); }); return; }
    if (d === 'audio-del' && tr) { confirmBox($('.mu-src .mu-confirm', view), 'Убрать звук у этой песни? Файл останется на Диске.', 'Убрать', () => { tr.audio = null; tr.sync = null; if (playing && playing.t === tr) { audio.pause(); playing = null; } changed(true); }); return; }
    if (d === 'ly-edit' && tr) { lyricsEditor(tr); return; }
    if (d === 'rec' && tr) { startRecord(a, tr); return; }
    if (d === 'sync-del' && tr) { tr.sync = null; changed(true); return; }
  }
  // ── Песня в другом месте: перенос, ещё одно место, из каталога ──
  const refsTo = t => { const out = []; albums.forEach(al => al.tracks.forEach(x => { if (x.ref && x.ref.w === W.id && x.ref.t === t.id) out.push(x); })); return out; };
  const srcOf = t => t.ref ? { w: t.ref.w, t: t.ref.t } : { w: W.id, t: t.id };
  let menuEl = null;
  function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; } }
  function trackMenu(btn, a, t) {
    closeMenu();
    const m = document.createElement('div');
    m.className = 'mu-menu'; m.setAttribute('role', 'menu');
    const items = [
      ['move', 'Переместить в…', 'в другой альбом или проект'],
      ['addto', 'Добавить ещё в…', 'та же песня в ещё одном альбоме'],
    ];
    if (t._ref && !t._ref.missing) items.push(['orig', 'Открыть оригинал', '«' + t._ref.album + '»']);
    m.innerHTML = items.map(x => '<button type="button" role="menuitem" data-m="' + x[0] + '"><span>' + esc(x[1]) + '</span><small>' + esc(x[2]) + '</small></button>').join('');
    root.appendChild(m);
    const r = btn.getBoundingClientRect(), mw = m.offsetWidth, mh = m.offsetHeight;
    m.style.left = Math.max(8, Math.min(r.right - mw, innerWidth - mw - 8)) + 'px';
    m.style.top = (r.bottom + mh + 8 > innerHeight ? r.top - mh - 6 : r.bottom + 6) + 'px';
    menuEl = m;
    m.querySelector('button').focus();
    m.addEventListener('keydown', e => {
      const bs = [...m.querySelectorAll('button')], i = bs.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); bs[(i + (e.key === 'ArrowDown' ? 1 : bs.length - 1)) % bs.length].focus(); }
      if (e.key === 'Escape') { e.preventDefault(); closeMenu(); btn.focus(); }
      if (e.key === 'Tab') closeMenu();
    });
    m.addEventListener('click', e => {
      const b = e.target.closest('[data-m]'); if (!b) return;
      closeMenu();
      if (b.dataset.m === 'move') moveTrack(a, t);
      if (b.dataset.m === 'addto') addTrackTo(a, t);
      if (b.dataset.m === 'orig') { const u = t._ref.w === W.id ? '#/t/' + t._ref.t : '?w=' + encodeURIComponent(t._ref.w) + '#/t/' + encodeURIComponent(t._ref.t); if (t._ref.w !== W.id && window.NPVeil) NPVeil.go(u); else location.href = u; }
    });
  }
  document.addEventListener('pointerdown', e => { if (menuEl && !e.target.closest('.mu-menu') && !e.target.closest('[data-do="tmenu"]')) closeMenu(); }, true);
  async function moveTrack(a, t, dest) {
    if (!window.NPSong) return;
    dest = dest || await NPSong.pick({ mode: 'dest', title: 'Переместить «' + t.title + '»', hint: 'Песня уйдёт отсюда целиком — со звуком, текстом и таймингами. Места, куда она добавлена, и карточки в текстах продолжат её находить.', here: { w: W.id, a: a.id } });
    if (!dest) return;
    if (dest.w === W.id) {
      const to = findAlbum(dest.a); if (!to || to === a) return;
      a.tracks = a.tracks.filter(x => x !== t); to.tracks.push(t);
      changed(true); toast('Песня перенесена в «' + to.title + '»');
      return;
    }
    // в другой проект: сначала сохранить своё, потом перенос на сервере
    toast('Переношу в «' + dest.aname + '»…');
    if (!(await flush())) { toast('Сначала должны сохраниться правки — попробуйте через минуту'); return; }
    let r = null;
    if (t.ref) r = await apiPost({ action: 'music_addref', token: getToken(), to: { w: dest.w, a: dest.a }, ref: t.ref }).catch(() => null);
    else r = await apiPost({ action: 'music_move', token: getToken(), from: { w: W.id, t: t.id }, to: { w: dest.w, a: dest.a } }).catch(() => null);
    if (!r || !r.ok) { toast(r && r.error === 'full' ? 'В том альбоме уже 100 песен' : 'Не получилось перенести — проверьте связь'); return; }
    if (t.ref) { a.tracks = a.tracks.filter(x => x !== t); changed(false); await flush(); }
    if (playing && playing.t === t) { audio.pause(); playing = null; }
    NPSong.forget();
    if (route.t === t.id) go('a', a.id);
    await load();
    toast('Песня перенесена в «' + dest.aname + '» (' + dest.wname + ')');
  }
  async function addTrackTo(a, t, dest) {
    if (!window.NPSong) return;
    dest = dest || await NPSong.pick({ mode: 'dest', title: 'Добавить «' + t.title + '» ещё в…', hint: 'Это будет та же песня: поправите текст или тайминги — изменится везде.', here: { w: W.id, a: a.id } });
    if (!dest) return;
    const src = srcOf(t);
    if (dest.w === W.id) {
      const to = findAlbum(dest.a); if (!to) return;
      const x = Object.assign({}, t, { id: uid('t'), ref: src, _ref: t._ref || { w: W.id, t: t.id, album: a.title, work: W.name, cover: a.cover } });
      delete x.shared;
      to.tracks.push(x);
      if (!t.ref) t.shared = true;
      changed(true); toast('Песня добавлена ещё в «' + to.title + '»');
      return;
    }
    if (!(await flush())) { toast('Сначала должны сохраниться правки — попробуйте через минуту'); return; }
    const r = await apiPost({ action: 'music_addref', token: getToken(), to: { w: dest.w, a: dest.a }, ref: src }).catch(() => null);
    toast(r && r.ok ? 'Песня добавлена ещё в «' + dest.aname + '» (' + dest.wname + ')' : 'Не получилось добавить — проверьте связь');
  }
  async function addFromCatalog(a) {
    if (!window.NPSong) return;
    const v = await NPSong.pick({ mode: 'song', title: 'Песня из каталога в «' + a.title + '»', hint: 'Песня останется в своём альбоме и появится здесь. Правки текста и таймингов будут видны в обоих местах.' });
    if (!v) return;
    let s0 = null;
    try { s0 = await NPSong.song(v.w, v.t); } catch (e) { toast('Песня не загрузилась — попробуйте ещё раз'); return; }
    const x = { id: uid('t'), ref: { w: s0.w, t: s0.t }, title: s0.title, dur: s0.dur, audio: s0.audio, lyrics: s0.lyrics, sync: s0.sync, desc: s0.desc,
      _ref: { w: s0.w, t: s0.t, album: s0.album.title, work: s0.work.name, cover: s0.album.cover } };
    a.tracks.push(x);
    if (s0.w === W.id) { const f = findTrack(s0.t); if (f) f.t.shared = true; } else NPSong.share(s0.w, s0.t);
    changed(true); toast('«' + s0.title + '» добавлена в альбом');
  }
  // полка альбомов сбоку: тянете песню за ручку — можно бросить её в другой альбом или проект
  let shelfCat = null;
  function prefetchShelf() { if (window.NPSong && isEd() && !shelfCat) NPSong.catalog().then(c => { shelfCat = c; }).catch(() => {}); }
  function openShelf() {
    const a = findAlbum(route.a); if (!a) return null;
    const groups = [{ name: W.name, list: albums.filter(x => x !== a).map(x => ({ w: W.id, a: x.id, wname: W.name, aname: x.title, cover: x.cover })) }];
    (shelfCat || []).forEach(w => { if (w.id !== W.id && w.albums.length) groups.push({ name: w.name, list: w.albums.map(x => ({ w: w.id, a: x.id, wname: w.name, aname: x.title, cover: x.cover })) }); });
    if (!groups.some(g => g.list.length)) return null;
    const el = document.createElement('aside');
    el.className = 'mu-shelf'; el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<p class="mu-shelf-h">Бросьте на альбом — песня переедет</p>' + groups.filter(g => g.list.length).map(g => '<div class="mu-shelf-g"><p class="mu-shelf-w">' + esc(g.name) + '</p>' +
      g.list.map(d => '<div class="mu-shelf-a" data-dest="' + esc(JSON.stringify({ w: d.w, a: d.a, wname: d.wname, aname: d.aname })) + '">' +
        (d.cover ? '<img src="' + esc(d.cover) + '" alt="">' : '<span class="mu-shelf-cv"></span>') + '<span>' + esc(d.aname) + '</span></div>').join('') + '</div>').join('');
    root.appendChild(el);
    requestAnimationFrame(() => el.classList.add('is-on'));
    return el;
  }
  function closeShelf(el) { if (!el) return; el.classList.remove('is-on'); setTimeout(() => el.remove(), reduce() ? 0 : 220); }
  function setAlbumDraft(a, draft) {
    a.draft = draft;
    changed(true);
    const msg = draft ? 'Альбом «' + a.title + '» снят с публикации — видно только вам' : 'Альбом «' + a.title + '» опубликован — его слышат все';
    if (window.DraftUI) DraftUI.toast(msg, () => { a.draft = !draft; changed(true); }); else toast(msg);
  }
  // тайминги после правки текста: строки старого и нового текста сопоставляются (одинаковые и похожие —
  // поправили опечатку, слово), отметки переходят к своим строкам; у новых строк отметки нет
  function remapSync(oldText, newText, sync) {
    const A = String(oldText || '').split('\n'), B = String(newText || '').split('\n');
    if (!Array.isArray(sync)) return { sync: null, kept: 0, lost: 0, fresh: 0 };
    const norm = x => x.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const grams = x => { const g = new Map(), t = ' ' + norm(x) + ' '; for (let i = 0; i < t.length - 1; i++) { const k = t.slice(i, i + 2); g.set(k, (g.get(k) || 0) + 1); } return g; };
    const ga = A.map(grams), gb = B.map(grams);
    const sim = (i, j) => {
      const a = norm(A[i]), b = norm(B[j]);
      if (!a || !b) return a === b ? 1 : 0;
      if (a === b) return 1;
      let inter = 0, na = 0, nb = 0;
      ga[i].forEach((v, k) => { na += v; inter += Math.min(v, gb[j].get(k) || 0); }); gb[j].forEach(v => { nb += v; });
      return 2 * inter / (na + nb);
    };
    // выравнивание строк (как сравнение версий): совпавшие и похожие идут в пару, остальные — вставлены или удалены
    const n = A.length, m = B.length, S = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      const k = sim(i, j);
      S[i][j] = Math.max(S[i + 1][j], S[i][j + 1], k >= 0.55 ? S[i + 1][j + 1] + k : -1);
    }
    const out = B.map(() => null);
    let i = 0, j = 0;
    while (i < n && j < m) {
      const k = sim(i, j);
      if (k >= 0.55 && S[i][j] === S[i + 1][j + 1] + k) { out[j] = B[j].trim() ? (sync[i] == null ? null : sync[i]) : null; i++; j++; }
      else if (S[i + 1][j] >= S[i][j + 1]) i++;
      else j++;
    }
    const had = sync.filter((v, x) => v != null && (A[x] || '').trim()).length, kept = out.filter(v => v != null).length;
    const fresh = B.filter((x, y) => x.trim() && out[y] == null).length;
    return { sync: kept ? out : null, kept, lost: had - kept, fresh };
  }
  // применить новый текст к песне: тайминги переносятся, о потерях — коротко
  function setLyrics(t, v, quiet) {
    if (t.sync) {
      const r = remapSync(t.lyrics, v, t.sync);
      t.sync = r.sync;
      if (!quiet && (r.lost || r.fresh)) toast(r.kept ? 'Тайминги сохранены' + (r.fresh ? '; без отметки строк: ' + r.fresh + ' — их можно дорасставить' : '') + (r.lost ? '; отметок удалённых строк: ' + r.lost : '') : 'Текст изменился целиком — тайминги сброшены, расставьте заново');
    }
    t.lyrics = v;
  }
  // открытый редактор текста песни: { tid, text, start, sel, had } — переживает любую перерисовку страницы
  let lyOpen = null;
  const lyKey = () => 'np-ly-draft@' + W.id;
  const lyStore = () => { try { if (lyOpen && lyOpen.text !== lyOpen.start) localStorage.setItem(lyKey(), JSON.stringify({ tid: lyOpen.tid, text: lyOpen.text, start: lyOpen.start })); else localStorage.removeItem(lyKey()); } catch (e) {} };
  // применить набранное (как «Готово»), без перерисовки — для ухода со страницы, выхода из редактора, закрытия вкладки
  function lyCommit(quiet) {
    if (!lyOpen) return false;
    const f = findTrack(lyOpen.tid), v = String(lyOpen.text || '').replace(/\r/g, '').replace(/…/g, '...');
    const was = lyOpen; lyOpen = null;
    try { localStorage.removeItem(lyKey()); } catch (e) {}
    if (!f || v === (f.t.lyrics || '')) return false;
    setLyrics(f.t, v, true); changed(false);
    if (!quiet) toast('Текст песни «' + (f.t.title || '') + '» сохранён');
    return was;
  }
  // черновик с прошлого раза (закрыли вкладку, пропала связь) — вернуть в редактор, как только вы в редакторе
  function lyRestore() {
    if (!isEd() || lyOpen || !musicLoaded) return;
    let d = null; try { d = JSON.parse(localStorage.getItem(lyKey()) || 'null'); } catch (e) {}
    if (!d) return;
    const f = findTrack(d.tid);
    if (!f || d.text === (f.t.lyrics || '')) { try { localStorage.removeItem(lyKey()); } catch (e) {} return; }
    lyOpen = { tid: d.tid, text: d.text, start: f.t.lyrics || '' };
    toast('Нашёлся несохранённый текст песни «' + (f.t.title || '') + '» — он открыт в редакторе текста' + (route.t === d.tid ? '' : ' на её странице'));
    if (route.t === d.tid) renderSong();
  }
  function lyricsEditor(t, keep) {
    const host = $('.mu-ly-text', view);
    if (!host) return;
    if (!keep) lyOpen = { tid: t.id, text: t.lyrics || '', start: t.lyrics || '' };
    host.innerHTML = '<textarea class="mu-ly-input" spellcheck="true" aria-label="текст песни" placeholder="Текст песни. Каждая строка — с новой строки, между куплетами — пустая строка."></textarea>' +
      (t.sync ? '<p class="mu-ly-note">Тайминги сохранятся: правьте опечатки и слова спокойно. У новых строк отметки не будет — их можно дорасставить.</p>' : '') +
      '<div class="wf-btns"><button type="button" class="wf-cancel">Отмена</button><button type="button" class="wf-ok">Готово</button></div>';
    const ta = $('textarea', host);
    ta.value = lyOpen.text;
    ta.addEventListener('input', () => { if (lyOpen) { lyOpen.text = ta.value; lyStore(); } });
    // поле растёт под текст. Высоту меряем на невидимой копии: если схлопывать само поле,
    // страница на миг укорачивается и браузер прокручивает её — строка с курсором уходит к нижнему краю
    const mirror = ta.cloneNode(false);
    mirror.className = 'mu-ly-mirror'; mirror.removeAttribute('aria-label'); mirror.removeAttribute('placeholder'); mirror.tabIndex = -1; mirror.setAttribute('aria-hidden', 'true');
    mirror.style.cssText = 'position:absolute;left:0;top:0;visibility:hidden;pointer-events:none;height:0;min-height:0;resize:none;overflow:hidden';
    host.appendChild(mirror); // внутри того же блока — тот же шрифт
    const fit = () => {
      if (!ta.isConnected) { mirror.remove(); return; }
      mirror.style.width = ta.offsetWidth + 'px'; mirror.value = ta.value;
      const need = Math.max(240, mirror.scrollHeight + 4) + 'px';
      if (ta.style.height !== need) { const sc = root.scrollTop, sy = window.scrollY; ta.style.height = need; if (root.scrollTop !== sc) root.scrollTop = sc; if (window.scrollY !== sy) window.scrollTo(window.scrollX, sy); }
      // строка с курсором — в поле зрения, но без рывка: докручиваем ровно настолько, насколько надо
      const cs = getComputedStyle(ta), lh = parseFloat(cs.lineHeight) || 26;
      mirror.value = ta.value.slice(0, ta.selectionEnd); mirror.style.height = '0px';
      const cy = ta.getBoundingClientRect().top + parseFloat(cs.borderTopWidth) + mirror.scrollHeight - parseFloat(cs.paddingBottom);
      const vr = root.getBoundingClientRect(), dock = $('.mu-dock', root), bottom = Math.min(vr.bottom, innerHeight) - (dock && !dock.hidden ? dock.offsetHeight : 0) - 16;
      if (cy > bottom) root.scrollTop += cy - bottom;
      else if (cy - lh < vr.top + 16) root.scrollTop -= vr.top + 16 - (cy - lh);
    };
    ta.addEventListener('input', fit); fit();
    if (!keep || keep.had) { ta.focus({ preventScroll: true }); if (keep && keep.sel) try { ta.setSelectionRange(keep.sel[0], keep.sel[1]); } catch (e) {} }
    $('.wf-cancel', host).onclick = () => {
      if (lyOpen && lyOpen.text !== lyOpen.start && !confirm('Отменить правку текста песни? Набранное пропадёт.')) return;
      mirror.remove(); lyOpen = null; lyStore(); renderSong();
    };
    $('.wf-ok', host).onclick = () => {
      mirror.remove(); lyOpen = null; lyStore();
      const v = ta.value.replace(/\r/g, '').replace(/…/g, '...');
      if (v !== t.lyrics) {
        // тайминги переходят к своим строкам: опечатки, слова, новые и удалённые строки их не сбрасывают
        setLyrics(t, v); changed(false);
      }
      renderSong();
    };
  }

  // правка на месте: название, год, описание
  function onInput(e) {
    if (e.target.matches && e.target.matches('input[data-acc]') && isEd()) {
      const a = route.a ? findAlbum(route.a) : null;
      if (a) { a.accent = e.target.value.toLowerCase(); applyAccent(a); changed(false); }
      return;
    }
    const el = e.target.closest('[data-field]');
    if (!el || !isEd()) return;
    const f = el.dataset.field;
    const a = route.a ? findAlbum(route.a) : null;
    const tr = route.t ? (findTrack(route.t) || {}).t : null;
    if (f === 'title' && a) a.title = el.textContent.replace(/\s+/g, ' ').trim() || 'Без названия';
    if (f === 'year' && a) a.year = el.value.trim();
    if (f === 'desc' && a) a.desc = cleanRich(el.innerHTML);
    if (f === 'ttitle' && tr) tr.title = el.textContent.replace(/\s+/g, ' ').trim() || 'Без названия';
    if (f === 'tdesc' && tr) tr.desc = cleanRich(el.innerHTML);
    changed(false);
  }

  // перемотка по волне
  function seekFrom(e, c) {
    const f = findTrack(route.t);
    if (!f || !playing || playing.t.id !== f.t.id || !audio.duration) { if (f && playable(f.t)) play(f.a, f.t); return; }
    const r = c.getBoundingClientRect();
    audio.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left - WPAD) / (r.width - 2 * WPAD))) * audio.duration;
    drawWave();
  }

  // ── Запуск ───────────────────────────────────────────────
  function start(work) {
    W = work;
    npTitle(work.name);
    // название песни — шрифтом названия проекта (если он выбран)
    const wf = window.NPTitleFont && NPTitleFont(work.font);
    root = document.createElement('section');
    root.id = 'music';
    root.setAttribute('aria-label', work.name);
    if (wf) root.style.setProperty('--wf', wf);
    root.innerHTML = '<div class="mu-bg" aria-hidden="true"></div><main class="mu-view" tabindex="-1"></main>' +
      '<p class="mu-status" role="status" hidden></p><div class="mu-dock" hidden></div>';
    document.body.appendChild(root);
    bg = $('.mu-bg', root); view = $('.mu-view', root); dock = $('.mu-dock', root); statusEl = $('.mu-status', root);
    // обложка крупно: плавно и быстро вырастает из своего места, вокруг — волна, как на главной
    root.addEventListener('click', e => {
      const sl = e.target.closest('.mu-stage .mu-3d');
      if (!sl || e.target.closest('button, a, input')) return;
      const img = sl.querySelector('img.mu-cover');
      if (!img || !img.complete || !img.naturalWidth) return;
      e.preventDefault(); e.stopPropagation();
      openCover(img);
    }, true);
    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
    root.addEventListener('change', e => {
      if (e.target.matches('input[data-do="file"]')) { const t = (findTrack(route.t) || {}).t; if (t) uploadAudio(t, e.target.files[0]); }
    });
    // вставка в описание — только текст
    root.addEventListener('paste', e => {
      const el = e.target.closest && e.target.closest('[data-field]');
      if (!el || el.tagName === 'INPUT') return;
      e.preventDefault();
      document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text'));
    });
    root.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.matches('.mu-title[contenteditable]')) { e.preventDefault(); e.target.blur(); }
      const ln = e.target.closest && e.target.closest('.mu-ly-line[role="button"]');
      if (ln && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); ln.click(); }
      if (e.target.matches('.mu-wave') && playing && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); audio.currentTime += e.key === 'ArrowRight' ? 5 : -5; }
    });
    // строка текста в такт — перейти к ней
    root.addEventListener('click', e => {
      const pk = e.target.closest('.mu-ly-line.is-pick');
      if (pk && !recording) { const f = findTrack(route.t); if (f) startRecord(f.a, f.t, +pk.dataset.i); return; }
      const ln = e.target.closest('.mu-lyrics.is-synced .mu-ly-line');
      if (!ln || recording) return;
      const f = findTrack(route.t); const v = f && f.t.sync && f.t.sync[+ln.dataset.i];
      if (v == null) return;
      const go2 = () => { audio.currentTime = v; audio.play().catch(() => {}); };
      if (playing && playing.t.id === f.t.id) go2(); else play(f.a, f.t).then(go2);
    });
    // порядок песен перетаскиванием: строка едет за курсором, соседние расступаются
    let sort = null;
    root.addEventListener('pointerdown', e => {
      const g = e.target.closest && e.target.closest('.mu-grip');
      if (!g || !isEd() || e.button > 0) return;
      e.preventDefault();
      const li = g.closest('.mu-row'), ol = li.parentElement, rows = [...ol.children];
      sort = { li, ol, rows, y0: e.clientY, from: rows.indexOf(li), to: rows.indexOf(li), h: li.offsetHeight, mids: rows.map(r => { const b = r.getBoundingClientRect(); return b.top + b.height / 2; }) };
      g.setPointerCapture(e.pointerId);
      li.classList.add('is-drag'); ol.classList.add('is-sorting');
      sort.shelf = openShelf();
    });
    root.addEventListener('pointermove', e => {
      if (!sort) return;
      const dy = e.clientY - sort.y0, S = sort;
      // над полкой альбомов — строка не переставляется, подсвечивается альбом
      const over = S.shelf && document.elementFromPoint(e.clientX, e.clientY);
      const hit = over && over.closest && over.closest('.mu-shelf-a');
      S.shelf && S.shelf.querySelectorAll('.mu-shelf-a').forEach(x => x.classList.toggle('is-over', x === hit));
      S.drop = hit || null;
      S.li.classList.toggle('is-leaving', !!hit);
      if (hit) { S.rows.forEach(r => { if (r !== S.li) r.style.transform = ''; }); S.to = S.from; S.li.style.transform = 'translateY(' + dy + 'px)'; return; }
      S.li.style.transform = 'translateY(' + dy + 'px)';
      const y = S.mids[S.from] + dy;
      let to = S.from;
      while (to < S.rows.length - 1 && y > S.mids[to + 1]) to++;
      while (to > 0 && y < S.mids[to - 1]) to--;
      S.to = to;
      S.rows.forEach((r, i) => {
        if (r === S.li) return;
        const sh = S.from < to && i > S.from && i <= to ? -S.h : S.from > to && i >= to && i < S.from ? S.h : 0;
        r.style.transform = sh ? 'translateY(' + sh + 'px)' : '';
      });
    });
    const endSort = () => {
      if (!sort) return;
      const S = sort; sort = null;
      S.rows.forEach(r => { r.style.transform = ''; });
      S.li.classList.remove('is-drag', 'is-leaving'); S.ol.classList.remove('is-sorting');
      closeShelf(S.shelf);
      const a = findAlbum(route.a);
      if (S.drop && a) { const t = a.tracks[S.from]; const dest = JSON.parse(S.drop.dataset.dest); if (t) moveTrack(a, t, dest); return; }
      if (!a || S.to === S.from) return;
      const t = a.tracks.splice(S.from, 1)[0];
      a.tracks.splice(S.to, 0, t);
      changed(true);
      const g = view.querySelector('.mu-row[data-id="' + t.id + '"] .mu-grip'); if (g) g.focus({ preventScroll: true });
    };
    root.addEventListener('pointerup', endSort);
    root.addEventListener('pointercancel', endSort);
    // с клавиатуры: на ручке ↑ ↓
    root.addEventListener('keydown', e => {
      const g = e.target.closest && e.target.closest('.mu-grip');
      if (!g || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      e.preventDefault();
      const a = findAlbum(route.a), id = g.closest('.mu-row').dataset.id;
      const i = a ? a.tracks.findIndex(x => x.id === id) : -1, j = i + (e.key === 'ArrowUp' ? -1 : 1);
      if (i < 0 || j < 0 || j >= a.tracks.length) return;
      a.tracks.splice(j, 0, a.tracks.splice(i, 1)[0]);
      changed(true);
      const ng = view.querySelector('.mu-row[data-id="' + id + '"] .mu-grip'); if (ng) ng.focus({ preventScroll: true });
    });
    let drag = false;
    root.addEventListener('pointerdown', e => { if (e.target.matches('.mu-wave')) { drag = true; seekFrom(e, e.target); } });
    window.addEventListener('pointermove', e => { if (drag) seekFrom(e, $('.mu-wave', view)); });
    window.addEventListener('pointerup', () => { drag = false; });
    window.addEventListener('resize', () => drawWave());
    // вход в редактор и выход — поля становятся редактируемыми
    let wasEd = isEd();
    new MutationObserver(() => {
      if (isEd() === wasEd) return;
      wasEd = isEd();
      if (!wasEd) {
        lyCommit();
        if (recording) { recording = null; toast('Расстановка таймингов прервана: вы вышли из редактора. Отмеченные строки не сохранены — начните заново, когда вернётесь.'); }
        if (dirty) { clearTimeout(saveT); save(); }
      }
      render();
      if (wasEd) lyRestore();
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    view.innerHTML = '<p class="mu-empty">Загружаю альбомы…</p>';
    readRoute();
    load().then(lyRestore);
  }

  // где человек — для «кто на сайте» и истории
  function where() {
    if (!W) return null;
    const f = route.t ? findTrack(route.t) : null;
    const a = f ? f.a : route.a ? findAlbum(route.a) : null;
    const label = [W.name, a && a.title, f && f.t.title].filter(Boolean).join(' · ') + (playing && !audio.paused ? ' — слушает «' + playing.t.title + '»' : '');
    return { kind: 'music', work: W.id, label, album: a ? a.id : '', track: f ? f.t.id : '' };
  }
  window.Music = { start, where, askData, go: (a, t) => (t ? go('t', t) : go(a ? 'a' : '', a || '')) };
})();
