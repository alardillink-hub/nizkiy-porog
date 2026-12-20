
const safeLS = {
  getItem(k) { try { return localStorage.getItem(k); } catch(e) { return null; } },
  setItem(k,v) { try { localStorage.setItem(k,v); } catch(e) {} },
  removeItem(k) { try { localStorage.removeItem(k); } catch(e) {} }
};
const SCENES_DATA = null; // loaded from data/scenes.json

const episodes = {
  1: [{ title: "Эпизод 1", blocks: [{ type: "action", text: "Текст первого эпизода будет добавлен позже." }] }],
  2: null, // loaded from scenes.json
  3: [{ title: "Эпизод 3", blocks: [{ type: "action", text: "Текст третьего эпизода будет добавлен позже." }] }]
};

let currentEpisode = 2;
let currentScene = 0;
let scenes = [];
let noteOpen = false;

const titleScreen = document.getElementById('title-screen');
const enterBtn = document.getElementById('enter-btn');
const menu = document.getElementById('menu');
const menuToggle = document.getElementById('menu-toggle');
const scenesToggle = document.getElementById('scenes-toggle');
const scenesPanel = document.getElementById('scenes-panel');
const scenesList = document.getElementById('scenes-list');
const main = document.getElementById('main');
const sceneContainer = document.getElementById('scene-container');
const notePanel = document.getElementById('note-panel');
const noteContent = document.getElementById('note-content');
const prevBtn = document.getElementById('prev-scene');
const nextBtn = document.getElementById('next-scene');

// Pre-fill name if known
try {
  const savedName = safeLS.getItem('nizkiy-reader-name');
  if (savedName) {
    const inp = document.getElementById('reader-name');
    if (inp) inp.value = savedName;
  }
} catch(e) {}

if (enterBtn) enterBtn.addEventListener('click', (e) => {
  if (editorMode) { e.preventDefault(); e.stopPropagation(); selectTitleBlock(enterBtn); return; }
  const nameInput = document.getElementById('reader-name');
  if (nameInput && nameInput.value.trim()) setReaderName(nameInput.value);
  titleScreen.classList.add('hidden');
  setTimeout(() => window.Credits?.sync(), 0);
  startFirstEpisode();
});

// с какого эпизода начинать: первый со сценами (в основной редакции «Низкого порога» это 2-й)
async function startFirstEpisode() {
  currentEpisode = IS_MAIN_SCOPE ? 2 : 1;
  showLoadWait(currentEpisode);
  const fresh = await Promise.race([remoteReady, new Promise(r => setTimeout(() => r(null), 500))]);
  const data = fresh || (await cachedReady) || (await remoteReady);
  const order = [...document.querySelectorAll('#episodes-list .episode-item')].map(n => +n.dataset.ep);
  const has = n => data && data.episodes && data.episodes[n] && (data.episodes[n].scenes || []).length;
  const keys = data && data.episodes ? Object.keys(data.episodes).map(Number).sort((a, b) => a - b) : [];
  const ep = order.find(has) || keys.find(has) || (IS_MAIN_SCOPE ? 2 : 1);
  document.querySelectorAll('.episode-item').forEach(i => (i.classList.toggle('active', +i.dataset.ep === ep), i.toggleAttribute('aria-current', +i.dataset.ep === ep)));
  loadEpisode(ep);
}

// If title already hidden (refresh / hash), still load
if (titleScreen.classList.contains('hidden')) {
  startFirstEpisode();
}

function layoutSidePanels() {
  const menuOpen = menu.classList.contains('open');
  const scenesOpen = scenesPanel.classList.contains('open');
  if (menuOpen && scenesOpen) {
    scenesPanel.style.transform = 'translateX(280px)';
  } else if (scenesOpen) {
    scenesPanel.style.transform = 'translateX(0)';
  } else {
    scenesPanel.style.transform = '';
  }
}
if (menuToggle) menuToggle.addEventListener('click', () => {
  menu.classList.toggle('open');
  layoutSidePanels();
});

if (scenesToggle) scenesToggle.addEventListener('click', () => {
  scenesPanel.classList.toggle('open');
  if (scenesPanel.classList.contains('open')) {
    if (!scenes || !scenes.length) loadEpisode(currentEpisode || 2);
    populateScenesList();
  }
  layoutSidePanels();
});

let editorMode = false;
let undoStack = [];
let redoStack = [];
const MAX_HISTORY = 50;

const editorToggle = document.getElementById('editor-toggle');
const toolbar = document.getElementById('toolbar');

// saveState() живёт в js/store.js



const TITLE_KEY = workKey('nizkiy-title-html');
const TITLE_DIRTY = workKey('np-title-dirty');
function titleParts() {
  return {
    h1: document.querySelector('#title-screen h1'),
    sub: document.querySelector('#title-screen .sub'),
    name: document.getElementById('reader-name'),
    btn: document.getElementById('enter-btn')
  };
}
function readOffset(el) {
  if (!el) return { x: 0, y: 0 };
  if (el.dataset.x != null && el.dataset.y != null) {
    return { x: parseFloat(el.dataset.x) || 0, y: parseFloat(el.dataset.y) || 0 };
  }
  const m = (el.style.transform || '').match(/translate\(([\d.-]+)px,\s*([\d.-]+)px\)/);
  return m ? { x: parseFloat(m[1]) || 0, y: parseFloat(m[2]) || 0 } : { x: 0, y: 0 };
}
function writeOffset(el, x, y) {
  if (!el) return;
  el.dataset.x = String(x);
  el.dataset.y = String(y);
  el.style.position = 'relative';
  el.style.transform = 'translate(' + x + 'px, ' + y + 'px)';
}
function collectTitle() {
  const p = titleParts();
  const pack = el => {
    if (!el) return null;
    const o = readOffset(el);
    const clone = el.cloneNode(true);
    // эффект «рандомизация» подменяет буквы на лету — в сохранение идёт исходный текст
    clone.querySelectorAll('[data-orig]').forEach(n => { n.textContent = n.dataset.orig; });
    clone.querySelectorAll('.local-glitch, canvas, .censor-layer').forEach(c => c.remove());
    clone.querySelectorAll('.fx-editing, .glx-live').forEach(n => n.classList.remove('fx-editing', 'glx-live'));
    clone.removeAttribute('contenteditable');
    return { text: (clone.textContent || el.value || '').trim(), x: o.x, y: o.y, html: clone.innerHTML };
  };
  return {
    h1: pack(p.h1),
    sub: pack(p.sub),
    name: pack(p.name),
    btn: pack(p.btn),
    epOrder: [...document.querySelectorAll('#episodes-list .episode-item')].map(n => +n.dataset.ep).filter(Boolean),
    // яркость элементов игры на титрах: своя, если автор её трогал, иначе — та, что пришла с сервера
    game: window.Credits?.lookTouched?.() ? Credits.getLook() : (window._titleGame || undefined)
  };
}
function applyTitleData(data) {
  if (!data) return;
  if (data.game) { window._titleGame = data.game; window.Credits?.setLook?.(data.game); }
  const p = titleParts();
  if (data.h1 && p.h1) { if (data.h1.html) p.h1.innerHTML = data.h1.html; else if (data.h1.text) p.h1.textContent = data.h1.text; writeOffset(p.h1, data.h1.x || 0, data.h1.y || 0); }
  if (data.sub && p.sub) { if (data.sub.html) p.sub.innerHTML = data.sub.html; else if (data.sub.text) p.sub.textContent = data.sub.text; writeOffset(p.sub, data.sub.x || 0, data.sub.y || 0); }
  if (data.name && p.name) writeOffset(p.name, data.name.x || 0, data.name.y || 0);
  if (data.btn && p.btn) {
    if (data.btn.text) p.btn.textContent = data.btn.text;
    writeOffset(p.btn, data.btn.x || 0, data.btn.y || 0);
  }
}
function saveTitle() {
  try { const d = collectTitle(); if (d && d.h1) localStorage.setItem(TITLE_CACHE, JSON.stringify(d)); } catch (e) {}
  if (window.restoreScrambles) window.restoreScrambles();
  if (window.Gate && Gate.isEditing()) { Gate.markDirty(); return; } // правится заставка, а не титул
  safeLS.setItem(TITLE_KEY, JSON.stringify(collectTitle()));
  store.ls.set(TITLE_DIRTY, '1');
  if (editorMode) scheduleSave();
}
// Оформление титула запоминается в браузере: при следующих входах он сразу встаёт как надо,
// а не в стандартной заготовке, которая потом перескакивает, когда придёт ответ сервера.
const TITLE_CACHE = workKey('np-title-cache');
function loadTitle() {
  let shown = false;
  const show = () => { if (!shown) { shown = true; document.documentElement.classList.add('title-ready'); } };
  try {
    const cached = JSON.parse(localStorage.getItem(TITLE_CACHE) || 'null');
    if (cached && cached.h1) { applyTitleData(cached); show(); }
  } catch (e) {}
  // страховка, если сервер молчит, — отсчёт только после заставки (пока она открыта, титула не видно)
  (function waitGate() {
    const g = document.getElementById('gate');
    if (g && !g.hidden) { setTimeout(waitGate, 300); return; }
    setTimeout(show, 6000);
  })();
  remoteReady
    .then(r => (r && r.title) || null)
    .then(data => {
      if (data && data.h1) {
        applyTitleData(data);
        try { localStorage.setItem(TITLE_CACHE, JSON.stringify(data)); } catch (e) {}
      }
      if (data && data.epOrder) applyEpisodeOrder(data.epOrder);
      show();
      if (window.rehydrateEffects) rehydrateEffects();
    })
    .catch(() => show());
}
function pushTitleToSite() {
  if (store.ls.get(TITLE_DIRTY) === '1') flushSave();
}
function publishTitle() {
  saveTitle();
  flushSave();
}
window.publishTitle = publishTitle;
// Свечение текста: «Бирюза» и «Жёлтый» — один эффект в двух цветах.
// Насыщенность снижена на 30%: каждый цвет смешан с серым той же яркости в пропорции 0.7.
const GLOW_SAT = 0.7;
const GLOW_KINDS = {
  bloom: { core: b => [40 + 80 * b, 180 + 60 * b, 170 + 70 * b], s1: [60, 220, 210], s2: [40, 180, 190], keys: ['bloomRadius', 'bloomInt', 'bloomBright'] },
  amber: { core: b => [185 + 60 * b, 160 + 70 * b, 40 + 50 * b], s1: [235, 196, 60], s2: [200, 150, 30], keys: ['amberRadius', 'amberInt', 'amberBright'] }
};
function glowDesat(c) {
  const g = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  return c.map(v => Math.round(g + (v - g) * GLOW_SAT));
}
function applyGlow(el, kind) {
  const K = GLOW_KINDS[kind], d = el.dataset;
  const r = +(d[K.keys[0]] || 8), glow = (+(d[K.keys[1]] || 60)) / 100, b = (+(d[K.keys[2]] || 70)) / 100;
  const c = glowDesat(K.core(b)), s1 = glowDesat(K.s1), s2 = glowDesat(K.s2);
  el.classList.add('fx-' + kind);
  el.style.color = 'rgb(' + c.join(',') + ')';
  el.style.textShadow = '0 0 ' + r + 'px rgba(' + s1.join(',') + ',' + glow + '), 0 0 ' + (r * 2) + 'px rgba(' + s2.join(',') + ',' + (glow * 0.6).toFixed(3) + ')';
}
window.applyGlow = applyGlow;
function rehydrateEffects() {
  document.querySelectorAll('img[data-bloom]').forEach(img => {
    const r = img.dataset.bloomRadius || 8, glow = (img.dataset.bloomInt || 60) / 100, bright = img.dataset.bloomBright || 70;
    img.style.filter = 'drop-shadow(0 0 ' + r + 'px rgba(60,220,210,' + glow + ')) brightness(' + (1 + bright/200) + ') saturate(1.3)';
  });
  document.querySelectorAll('img[data-censor]').forEach(img => {
    img.style.filter = 'blur(' + (parseInt(img.dataset.censor) / 2) + 'px)';
  });
  document.querySelectorAll('[data-bloom]').forEach(el => { if (el.tagName !== 'IMG') applyGlow(el, 'bloom'); });
  document.querySelectorAll('[data-amber]').forEach(el => { if (el.tagName !== 'IMG') applyGlow(el, 'amber'); });
  document.querySelectorAll('[data-shake]').forEach(el => {
    el.classList.add('fx-shake');
    el.style.display = 'inline-block';
  });
  document.querySelectorAll('[data-glitch], .fx-glitch').forEach(el => {
    if (window.attachLocalGlitch) window.attachLocalGlitch(el, el);
  });
  if (window.ImageFx) ImageFx.mountAll(document.getElementById('scene-container'));
  if (typeof driveAudioFallback === 'function') driveAudioFallback(document.getElementById('scene-container'));
  if (window.initCensors) window.initCensors();
  if (window.startEffects) window.startEffects();
}

function pushHistory() {
  const pages = document.querySelectorAll('.scene-page');
  const snapshot = Array.from(pages).map(p => p.innerHTML);
  undoStack.push(snapshot);
  if (undoStack.length > MAX_HISTORY) undoStack.shift();
  redoStack = [];
  saveState();
  updateUndoUI();
}

function undo() {
  if (undoStack.length < 2) return;
  const current = undoStack.pop();
  redoStack.push(current);
  const prev = undoStack[undoStack.length - 1];
  const pages = document.querySelectorAll('.scene-page');
  keepPlayingSong();
  prev.forEach((html, i) => { if (pages[i]) pages[i].innerHTML = html; });
  rebindSongs();
  saveState();
  updateUndoUI();
}

function applyFormat(cmd) {
  if (!cmd) return;
  const sel = window.getSelection();
  if (!sel.rangeCount || sel.isCollapsed) return;
  if (cmd === 'footnote') {
    const range = sel.getRangeAt(0).cloneRange();
    toolbar.style.display = 'none';
    if (window.Notes) Notes.openCreate(range);
    return;
  }
  // сноска и комментарий: только жирный/курсив/зачёркнутый, без истории сцены
  const anchor = sel.getRangeAt(0).commonAncestorContainer;
  const richHost = (anchor.nodeType === 3 ? anchor.parentElement : anchor)?.closest?.('#fn-editor, #comment-input');
  // текст к обложке альбома: свои строки и сохранение (музыка), без истории сцены
  const noteHost = (anchor.nodeType === 3 ? anchor.parentElement : anchor)?.closest?.('.mu-lb-note');
  if (noteHost) {
    if (window.Format && Format.apply(cmd)) { noteHost.dispatchEvent(new Event('input', { bubbles: true })); refreshToolbarState(); }
    return;
  }
  if (richHost) {
    if (window.Format && Format.apply(cmd)) {
      richHost.dispatchEvent(new Event('input', { bubbles: true }));
      refreshToolbarState();
    }
    return;
  }
  ensureHistoryTop();
  if (!window.Format || !Format.apply(cmd)) return;
  pushHistory();            // снимок после правки: Ctrl+Z вернёт как было
  refreshToolbarState();    // выделение остаётся, кнопки показывают, что включено
}

// Вершина истории должна совпадать с текущим текстом, иначе Ctrl+Z перескочит шаг.
function ensureHistoryTop() {
  const now = Array.from(document.querySelectorAll('.scene-page')).map(p => p.innerHTML);
  const top = undoStack[undoStack.length - 1];
  const calm = (h) => h.replace(/transform: translate\([^)]*\);?/g, '');
  if (!top || top.length !== now.length || top.some((h, i) => calm(h) !== calm(now[i]))) {
    undoStack.push(now);
    if (undoStack.length > MAX_HISTORY) undoStack.shift();
  }
}

function refreshToolbarState() {
  const tb = document.getElementById('toolbar');
  if (!tb || !window.Format) return;
  const st = Format.state();
  tb.querySelectorAll('[data-cmd]').forEach(b => {
    const on = !!st[b.dataset.cmd];
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

const editorClose = document.getElementById('editor-close');
const undoBar = document.getElementById('undo-bar');
const undoBtn = document.getElementById('undo-btn');

function updateUndoUI() {
  const count = Math.max(0, undoStack.length - 1);
  const c = undoBtn.querySelector('.undo-count');
  if (c) c.textContent = count ? String(count) : '';
  undoBtn.disabled = count === 0;
  undoBar.style.display = editorMode ? 'flex' : 'none';
}

function exitEditor() {
  if (typeof closeFxPanel === 'function') closeFxPanel();
  if (window.Notes && !Notes.closeEditor(false)) return;
  if (window.Gate && Gate.isEditing()) Gate.stopEdit();
  const gb = document.getElementById('gate-edit-btn'); if (gb) gb.hidden = true;
  const xb = document.getElementById('export-btn'); if (xb) xb.hidden = true;
  if (window.Notes) Notes.closeSceneImageFx();
  editorMode = false;
  editorToggle.classList.remove('active');
  document.body.classList.remove('editor-mode');
  editorClose.style.display = 'none';
  const pub = document.getElementById('publish-title'); if (pub) pub.style.display = 'none';
  document.querySelectorAll('.scene-page').forEach(p => p.contentEditable = 'false');
  document.querySelectorAll('#title-screen h1, #title-screen .sub').forEach(el => el.contentEditable = 'false');
  document.getElementById('add-episode').style.display = 'none';
  document.getElementById('del-episode').style.display = 'none';
  document.getElementById('add-scene').style.display = 'none';
  document.getElementById('del-scene').style.display = 'none';
  hideToolbar();
  undoBar.style.display = 'none';
  titleSelected = null;
  document.querySelectorAll('#title-screen .t-selected').forEach(n => n.classList.remove('t-selected'));
  if (typeof updateAlignGuides === 'function') updateAlignGuides();
  pushTitleToSite();
  window.Credits?.sync();
  populateScenesList(); // убрать кнопки «+ название»
}

function enterEditor() {
  editorMode = true;
  const gb = document.getElementById('gate-edit-btn'); if (gb) gb.hidden = false;
  const xb = document.getElementById('export-btn'); if (xb) xb.hidden = false;
  editorToggle.classList.add('active');
  document.body.classList.add('editor-mode'); if (window.markEffectSpans) window.markEffectSpans();
  editorClose.style.display = 'block';
  const pub = document.getElementById('publish-title'); if (pub) pub.style.display = 'inline';
  document.querySelectorAll('.scene-page').forEach(p => {
    p.contentEditable = 'true';
    p.spellcheck = false;
  });
  document.querySelectorAll('#title-screen h1, #title-screen .sub').forEach(el => {
    el.contentEditable = 'true';
    el.spellcheck = false;
    if (!el._titleEdit) {
      el._titleEdit = true;
      el.addEventListener('input', () => saveTitle());
      el.addEventListener('paste', e => {
        e.preventDefault();
        const t = (e.clipboardData || window.clipboardData).getData('text');
        document.execCommand('insertText', false, t);
      });
    }
  });
  document.getElementById('add-episode').style.display = 'block';
  document.getElementById('del-episode').style.display = 'block';
  document.getElementById('add-scene').style.display = 'block';
  document.getElementById('del-scene').style.display = 'block';
  if (undoStack.length === 0) undoStack.push(Array.from(document.querySelectorAll('.scene-page')).map(p => p.innerHTML));
  updateUndoUI();
  window.Credits?.sync();
  populateScenesList(); // кнопки «+ название» у сцен
}


let titleSelected = null;

function updateAlignGuides() {
  const host = document.getElementById('align-guides');
  if (!host) return;
  if (!editorMode || !titleSelected) { host.style.display = 'none'; host.innerHTML = ''; return; }
  host.style.display = 'block';
  const cx = window.innerWidth / 2;
  const cy = window.innerHeight / 2;
  let html = '';
  html += '<div style="position:absolute; left:' + cx + 'px; top:0; width:1px; height:100%; background:rgba(212,175,55,0.35);"></div>';
  html += '<div style="position:absolute; left:0; top:' + cy + 'px; width:100%; height:1px; background:rgba(212,175,55,0.35);"></div>';
  document.querySelectorAll('#title-screen h1, #title-screen .sub, #title-screen #reader-name, #title-screen #enter-btn, #gate.editing .g-edit.g-on').forEach(el => {
    if (window.Gate && Gate.isEditing() !== !!el.closest('#gate')) return; // направляющие только своего экрана
    const r = el.getBoundingClientRect();
    const mx = r.left + r.width / 2;
    const my = r.top + r.height / 2;
    if (el === titleSelected) {
      html += '<div style="position:absolute; left:' + mx + 'px; top:0; width:1px; height:100%; background:#3dff7a;"></div>';
      html += '<div style="position:absolute; left:0; top:' + my + 'px; width:100%; height:1px; background:#3dff7a;"></div>';
    } else {
      html += '<div style="position:absolute; left:' + mx + 'px; top:0; width:1px; height:100%; background:rgba(255,255,255,0.12);"></div>';
      html += '<div style="position:absolute; left:0; top:' + my + 'px; width:100%; height:1px; background:rgba(255,255,255,0.12);"></div>';
    }
  });
  if (titleSelected) {
    const sr = titleSelected.getBoundingClientRect();
    const sx = sr.left + sr.width / 2;
    const sy = sr.top + sr.height / 2;
    html += '<div style="position:absolute; left:' + sx + 'px; top:0; width:1px; height:100%; background:#3dff7a; z-index:2;"></div>';
    html += '<div style="position:absolute; left:0; top:' + sy + 'px; width:100%; height:1px; background:#3dff7a; z-index:2;"></div>';
  }
  host.innerHTML = html;
}
function selectTitleBlock(el) {
  document.querySelectorAll('#title-screen .t-selected, #gate .t-selected').forEach(n => n.classList.remove('t-selected'));
  titleSelected = el;
  if (el) {
    el.classList.add('t-selected');
    updateAlignGuides();
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
  }
}
document.addEventListener('click', e => {
  if (!editorMode) return;
  const block = e.target.closest('#title-screen h1, #title-screen .sub, #title-screen #reader-name, #title-screen #enter-btn, #gate.editing .g-edit.g-on');
  if (block && e.target.closest('#title-screen, #gate.editing')) selectTitleBlock(block);
});
document.addEventListener('keydown', e => {
  if (!editorMode || !titleSelected) return;
  const step = e.shiftKey ? 10 : 1;
  let dx = 0, dy = 0;
  if (e.key === 'ArrowLeft') dx = -step;
  else if (e.key === 'ArrowRight') dx = step;
  else if (e.key === 'ArrowUp') dy = -step;
  else if (e.key === 'ArrowDown') dy = step;
  else return;
  e.preventDefault();
  let x = parseFloat(titleSelected.dataset.x) || 0;
  let y = parseFloat(titleSelected.dataset.y) || 0;
  x += dx; y += dy;
  writeOffset(titleSelected, x, y);
  updateAlignGuides();
  saveTitle();
});

try { loadTitle(); } catch (e) { console.error(e); }
try { rehydrateEffects(); } catch (e) {}
editorMode = false;
if (editorToggle) editorToggle.classList.remove('active');
const _ec = document.getElementById('editor-close');
if (_ec) _ec.style.display = 'none';

(function initTheme() {
  const key = 'nizkiy-theme';
  const saved = safeLS.getItem(key);
  if (saved === 'light') document.documentElement.dataset.theme = 'light';
  const btn = document.getElementById('theme-toggle');
  if (!btn) return;
  function sync() {
    const isLight = document.documentElement.dataset.theme === 'light';
    btn.setAttribute('aria-label', isLight ? 'включить тёмную тему' : 'включить светлую тему');
    btn.dataset.tip = isLight ? 'тёмная тема' : 'светлая тема';
  }
  sync();
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const isLight = document.documentElement.dataset.theme === 'light';
    if (isLight) {
      delete document.documentElement.dataset.theme;
      safeLS.setItem(key, 'dark');
    } else {
      document.documentElement.dataset.theme = 'light';
      safeLS.setItem(key, 'light');
    }
    sync();
  });
})();

// Вход: пароль проверяет сервер, браузер запоминает ключ на год (js/store.js).
safeLS.removeItem('nizkiy-editor-ok'); // флаг старой версии сайта

function showLogin(message) {
  const plaque = document.getElementById('pass-plaque');
  const input = document.getElementById('pass-input');
  document.getElementById('pass-msg').textContent = message || 'Пароль редактора';
  input.value = '';
  input.placeholder = '';
  plaque.style.display = 'block';
  input.focus();
}

// Кнопка «редактор» видна только в браузере, где уже входили в редактор.
// Остальным она не нужна; открыть вход можно сочетанием Ctrl+Shift+E.
function syncEditorAccess() { document.documentElement.classList.toggle('has-editor', !!(typeof hasToken === 'function' && hasToken())); }
syncEditorAccess();
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.code === 'KeyE') {
    e.preventDefault();
    if (!editorMode) editorToggle?.click();
  }
});
// на планшете без клавиатуры сочетания нет: адрес сайта с #edit на конце открывает вход в редактор
function editorFromHash() {
  if (!/^#edit$/i.test(location.hash)) return;
  history.replaceState(null, '', location.pathname + location.search);
  setTimeout(() => { if (!editorMode) editorToggle?.click(); }, 400);
}
window.addEventListener('hashchange', editorFromHash);
setTimeout(editorFromHash, 0);
if (editorToggle) editorToggle.addEventListener('click', () => {
  if (editorMode) return;
  if (hasToken()) { enterEditor(); checkTokenInBackground(); return; }
  showLogin();
});

const passOk = document.getElementById('pass-ok');
if (passOk) passOk.addEventListener('click', async () => {
  const input = document.getElementById('pass-input');
  const msg = document.getElementById('pass-msg');
  const pass = input.value;
  if (!pass) return;
  passOk.disabled = true;
  msg.textContent = 'проверяю…';
  let res;
  try { res = await login(pass); } catch (e) { res = { ok: false, error: 'network' }; }
  passOk.disabled = false;
  if (res.ok) {
    // текст был загружен как читателю — без пометок на полях; берём полный, иначе сохранение их сотрёт
    if (store.remote && store.remote.full === false) {
      msg.textContent = 'загружаю текст с пометками…';
      passOk.disabled = true;
      await refetchRemote(20000);
      passOk.disabled = false;
      if (!store.remote || store.remote.full === false) {
        msg.textContent = 'не загрузился полный текст — попробуйте войти ещё раз';
        return;
      }
      msg.textContent = '';
      if (currentEpisode != null && document.querySelector('#scene-container .scene-page')) await loadEpisode(currentEpisode);
    }
    document.getElementById('pass-plaque').style.display = 'none';
    // в браузере могли остаться неотправленные правки: показываем их, а не запасной текст
    if (dirtyEpisodes().length) await loadEpisode(currentEpisode || 2);
    if (!editorMode) enterEditor();
    flushSave();
    return;
  }
  input.value = '';
  msg.textContent = {
    wrong: 'неверный пароль',
    locked: 'слишком много попыток, подожди 15 минут',
    no_password: 'пароль ещё не задан в скрипте',
    network: 'нет связи с сервером'
  }[res.error] || 'не получилось войти';
});

const passCancel = document.getElementById('pass-cancel');
if (passCancel) passCancel.addEventListener('click', () => {
  document.getElementById('pass-plaque').style.display = 'none';
});

const passInput = document.getElementById('pass-input');
if (passInput) passInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') document.getElementById('pass-ok').click();
  if (e.key === 'Escape') document.getElementById('pass-cancel').click();
});

document.getElementById('logout-btn')?.addEventListener('click', () => {
  if (confirm('Выйти из редактора в этом браузере? Пароль потом спросят снова.')) logout();
});

if (editorClose) editorClose.addEventListener('click', exitEditor);
document.getElementById('publish-title')?.addEventListener('click', () => publishTitle());

if (undoBtn) undoBtn.addEventListener('click', () => { if (!undoBtn.disabled) undo(); });

document.querySelectorAll('#toolbar button').forEach(btn => {
  btn.addEventListener('mousedown', e => e.preventDefault());
  if (!btn.dataset.cmd) return; // кнопки эффектов обрабатываются отдельно (ниже), форматирование им не нужно
  btn.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    applyFormat(btn.dataset.cmd);
  });
});

document.getElementById('comment-input')?.addEventListener('input', function() {
  this.style.height = 'auto';
  this.style.height = this.scrollHeight + 'px';
});



// Где на экране стоит текстовый курсор. У свёрнутого выделения в начале строки,
// на пустой строке или после <br> браузер отдаёт нулевой прямоугольник —
// тогда на миг вставляем невидимый маркер и меряем его.
function caretRect(range) {
  const r = range.cloneRange();
  const rects = r.getClientRects();
  for (const x of rects) if (x.height > 0) return x;
  const b = r.getBoundingClientRect();
  if (b.height > 0 || b.top > 0 || b.left > 0) return b;
  const mark = document.createElement('span');
  mark.textContent = '\u200b';
  const sel = window.getSelection();
  window._caretMeasureAt = performance.now(); // это не действие автора: меню не прятать
  try {
    r.insertNode(mark);
    const m = mark.getBoundingClientRect();
    const parent = mark.parentNode;
    const idx = Array.prototype.indexOf.call(parent.childNodes, mark);
    mark.remove();
    if (!sel.rangeCount) { // курсор потерялся — вернуть туда же
      const back = document.createRange();
      back.setStart(parent, Math.min(idx, parent.childNodes.length));
      back.collapse(true);
      sel.addRange(back);
    }
    if (m.height > 0) return m;
  } catch (e) { if (mark.parentNode) mark.remove(); }
  const el = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
  return el ? el.getBoundingClientRect() : b;
}

function placeToolbar(anchorRect) {
  const tb = document.getElementById('toolbar');
  if (!tb) return;
  // сначала показать всё: прошлое выделение (сноска, комментарий, заставка) могло что-то спрятать
  tb.querySelectorAll('button, .tb-sep').forEach(el => { el.style.display = fxImage ? 'none' : ''; });
  const s0 = window.getSelection();
  const inGate = s0 && s0.rangeCount && (s0.getRangeAt(0).commonAncestorContainer.parentElement || s0.getRangeAt(0).commonAncestorContainer).closest?.('#gate');
  if (inGate) tb.querySelectorAll('[data-cmd="dialogue"], [data-cmd="footnote"], [data-cmd="scene-title"], [data-cmd="scene-label"], [data-cmd="plaque"]').forEach(el => { el.style.display = 'none'; });
  // у обложки альбома нет сносок и названий сцен
  const inNote = s0 && s0.rangeCount && (s0.getRangeAt(0).commonAncestorContainer.parentElement || s0.getRangeAt(0).commonAncestorContainer).closest?.('.mu-lb-note');
  if (inNote) tb.querySelectorAll('[data-cmd="footnote"], [data-cmd="scene-label"]').forEach(el => { el.style.display = 'none'; });
  // в сносках и комментариях — только обычный, жирный, курсив, зачёркнутый
  const inRich = s0 && s0.rangeCount && (s0.getRangeAt(0).commonAncestorContainer.parentElement || s0.getRangeAt(0).commonAncestorContainer).closest?.('#fn-editor, #comment-input');
  // в письме-комментарии — ещё и эффекты текста
  const inComment = inRich && (s0.getRangeAt(0).commonAncestorContainer.parentElement || s0.getRangeAt(0).commonAncestorContainer).closest?.('#footnote-editor[data-mode="comment"]');
  if (inRich) tb.querySelectorAll('button, .tb-sep').forEach(el => { el.style.display = /^(plain|bold|italic|strike)$/.test(el.dataset.cmd || '') || (inComment && el.dataset.fx) ? '' : 'none'; });
  tb.style.display = 'flex';
  const w = tb.offsetWidth || 200;
  const h = tb.offsetHeight || 40;
  let left = anchorRect.left;
  let top = anchorRect.top - h - 8;
  // над строкой у самого верха панель залезла бы под верхние кнопки — тогда под строку
  const bar = document.getElementById('editor-group')?.getBoundingClientRect();
  left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
  const minTop = bar && bar.height && bar.left < left + w && bar.right > left ? bar.bottom + 8 : 8;
  if (top < minTop) top = Math.min(anchorRect.bottom + 8, window.innerHeight - h - 8);
  if (top < minTop) top = minTop; // выделение во весь экран — всё равно ниже кнопок
  top = Math.max(8, Math.min(top, window.innerHeight - h - 8));
  tb.style.left = left + 'px';
  tb.style.top = top + 'px';
  refreshToolbarState();
  markToolbarFx();
}
function hideToolbar() {
  const tb = document.getElementById('toolbar');
  if (tb) tb.style.display = 'none';
  const im = document.getElementById('insert-menu');
  if (im) im.style.display = 'none';
}
// Выделение внутри поля комментария: короткая панель нужна и читателям, не только редактору.
function selInComment() {
  const s = window.getSelection();
  if (!s || !s.rangeCount) return false;
  const n = s.getRangeAt(0).commonAncestorContainer;
  return !!(n.nodeType === 3 ? n.parentElement : n)?.closest?.('#comment-input, #footnote-editor[data-mode="comment"] #fn-editor');
}
document.addEventListener('selectionchange', () => {
  if (fxImage) return;
  if (window._caretMeasureAt && performance.now() - window._caretMeasureAt < 150) return;
  if (!editorMode && !selInComment()) { hideToolbar(); return; }
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || sel.isCollapsed) hideToolbar();
});
document.addEventListener('mouseup', () => {
  if (!editorMode && !selInComment()) { if (!fxImage) hideToolbar(); return; }
  setTimeout(() => {
    if (fxImage) return;
    if (!editorMode && !selInComment()) { hideToolbar(); return; }
    const sel = window.getSelection();
    const toolbar = document.getElementById('toolbar');
    const insertMenu = document.getElementById('insert-menu');
    if (!sel.rangeCount) { toolbar.style.display = 'none'; if (insertMenu) insertMenu.style.display = 'none'; return; }
    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    const where = range.commonAncestorContainer;
    const host = (where.nodeType === 3 ? where.parentElement : where);
    if (!host || !host.closest('#scene-container, #title-screen, #gate.editing, #fn-editor, #comment-input, .mu-lb-note[contenteditable="true"]')) {
      toolbar.style.display = 'none'; if (insertMenu) insertMenu.style.display = 'none'; return;
    }
    if (sel.isCollapsed && !host.closest('#scene-container')) {
      toolbar.style.display = 'none'; if (insertMenu) insertMenu.style.display = 'none'; return;
    }
    if (sel.isCollapsed) {
      toolbar.style.display = 'none';
      if (insertMenu) {
        insertMenu.style.display = 'flex';
        const at = caretRect(range);
        const mw = insertMenu.offsetWidth || 160, mh = insertMenu.offsetHeight || 40;
        let top = at.bottom + 8;
        if (top + mh > window.innerHeight - 8) top = at.top - mh - 8; // у нижнего края — над курсором
        insertMenu.style.left = Math.max(8, Math.min(at.left, window.innerWidth - mw - 8)) + 'px';
        insertMenu.style.top = Math.max(8, top) + 'px';
      }
    } else {
      if (insertMenu) insertMenu.style.display = 'none';
      fxImage = null;
      document.querySelectorAll('img.fx-selected').forEach(i => i.classList.remove('fx-selected'));
      placeToolbar(rect);
    }
  }, 10);
});

const LIMITS = { image: 15e6, audio: 20e6, video: 30e6 };
const TYPES = { image: ['jpg','jpeg','png','gif','webp'], audio: ['mp3','ogg','wav','m4a','flac','opus'], video: ['mp4','webm','mov','m4v'] };
let fileMode = false;
let selectedFile = null;

document.getElementById('url-tab')?.addEventListener('click', () => {
  fileMode = false;
  document.getElementById('url-input').style.display = 'block';
  document.getElementById('file-info').style.display = 'none';
  document.getElementById('file-warn').style.display = 'none';
  document.getElementById('url-tab').style.background = '#2a2a1e';
  document.getElementById('file-tab').style.background = '#1a1a1e';
});
document.getElementById('file-tab')?.addEventListener('click', () => {
  fileMode = true;
  document.getElementById('url-input').style.display = 'none';
  const fi = document.getElementById('file-input');
  const t = pendingInsert && pendingInsert.type;
  fi.accept = t === 'image' ? 'image/*' : t === 'song' ? 'audio/*,.mp3,.ogg,.wav,.m4a,.flac' : t === 'yt' ? 'video/*,.mp4,.webm,.mov' : '';
  fi.click();
  document.getElementById('url-tab').style.background = '#1a1a1e';
  document.getElementById('file-tab').style.background = '#2a2a1e';
});
document.getElementById('file-input')?.addEventListener('change', e => {
  selectedFile = e.target.files[0];
  if (!selectedFile) return;
  const ext = selectedFile.name.split('.').pop().toLowerCase();
  const type = Object.keys(TYPES).find(t => TYPES[t].includes(ext));
  const warn = document.getElementById('file-warn');
  const info = document.getElementById('file-info');
  if (!type) {
    warn.textContent = 'Формат не поддерживается. Картинки: jpg, png, gif, webp. Аудио: mp3, ogg, wav. Видео: mp4, webm.';
    warn.style.display = 'block';
    info.style.display = 'none';
    selectedFile = null;
    return;
  }
  if (selectedFile.size > LIMITS[type]) {
    warn.textContent = `Файл слишком большой. Макс: ${LIMITS[type]/1e6} МБ для ${type}.`;
    warn.style.display = 'block';
    info.style.display = 'none';
    selectedFile = null;
    return;
  }
  warn.style.display = 'none';
  info.textContent = selectedFile.name + ' (' + (selectedFile.size/1e3).toFixed(0) + ' КБ)';
  info.style.display = 'block';
});


document.addEventListener('mousedown', e => {
  const menu = document.getElementById('insert-menu');
  if (!menu || menu.style.display === 'none') return;
  if (!e.target.closest('#insert-menu')) menu.style.display = 'none';
});
document.addEventListener('scroll', () => {
  const menu = document.getElementById('insert-menu');
  if (menu) menu.style.display = 'none';
}, true);
document.getElementById('insert-menu')?.addEventListener('click', e => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const sel = window.getSelection();
  if (!sel.rangeCount) return;
  pendingInsert = { type: btn.dataset.insert, range: sel.getRangeAt(0).cloneRange(), text: sel.toString() };
  // песня: сначала каталог песен сайта; файл или ссылка — запасной путь в том же окне
  if (pendingInsert.type === 'song' && window.NPSong) {
    const pi = pendingInsert;
    document.getElementById('insert-menu').style.display = 'none';
    const openPlaque = () => { pendingInsert = pi; document.getElementById('url-input').value = ''; document.getElementById('url-plaque').style.display = 'block'; document.getElementById('url-input').focus(); };
    NPSong.pick({ mode: 'song', title: 'Песня в текст', hint: 'Карточка с обложкой, плеером и текстом песни. Правки песни в её альбоме сразу видны и здесь.', alt: { label: 'или вставить файл или ссылку', fn: openPlaque } }).then(v => {
      if (!v) return;
      NPSong.share(v.w, v.t);
      const node = NPSong.node(v.w, v.t);
      const r = pi.range;
      // карточка — отдельным абзацем: вставляем после строки с курсором
      const line = r && r.startContainer && (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement).closest('.action-line, .dialogue-line, .name, .plaque');
      if (line && line.parentNode) { const wrap = document.createElement('div'); wrap.className = 'action-line'; wrap.appendChild(node); line.after(wrap); }
      else if (r) r.insertNode(node);
      NPSong.hydrate(node.parentNode);
      if (typeof saveState === 'function') saveState();
    });
    pendingInsert = null;
    return;
  }
  document.getElementById('url-input').value = '';
  document.getElementById('url-plaque').style.display = 'block';
  document.getElementById('url-input').focus();
  document.getElementById('insert-menu').style.display = 'none';
});

document.getElementById('url-ok')?.addEventListener('click', async () => {
  if (!pendingInsert) return;
  let url = document.getElementById('url-input').value.trim();
  if (fileMode && selectedFile) {
    const ext = selectedFile.name.split('.').pop().toLowerCase();
    const kind = Object.keys(TYPES).find(t => TYPES[t].includes(ext)) || 'other';
    const info = document.getElementById('file-info');
    const warn = document.getElementById('file-warn');
    const okBtn = document.getElementById('url-ok');
    if (kind === 'image') {
      // картинка встраивается в текст, уменьшенная до разумного размера
      url = await new Promise(resolve => {
        const img = new Image();
        const src = URL.createObjectURL(selectedFile);
        img.onload = () => {
          URL.revokeObjectURL(src);
          const k = Math.min(1600 / img.width, 1600 / img.height, 1);
          const c = document.createElement('canvas');
          c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL(/png|gif|webp/.test(selectedFile.type) ? 'image/png' : 'image/jpeg', 0.85));
        };
        img.onerror = () => resolve('');
        img.src = src;
      });
    } else {
      // аудио и видео — на Google Диск, в текст ссылка
      okBtn.disabled = true;
      info.textContent = 'Загружаю «' + selectedFile.name + '» на Google Диск…';
      const res = await uploadMedia(selectedFile);
      okBtn.disabled = false;
      if (!res.ok) { warn.textContent = res.message; warn.style.display = 'block'; info.style.display = 'none'; return; }
      url = res.kind === 'video' ? res.preview : 'drive:' + res.id;
      if (res.kind === 'video') pendingInsert.type = 'video';
      if (res.kind === 'audio') pendingInsert.type = 'song';
      pendingInsert.drive = res.id;
      pendingInsert.name = selectedFile.name;
    }
  }
  if (!url) { document.getElementById('url-plaque').style.display = 'none'; return; }
  const { type, range, text, target } = pendingInsert;
  const dest = target === 'comment' ? document.getElementById('comment-input') : null;
  function put(node) {
    if (dest) dest.appendChild(node);
    else if (range) range.insertNode(node);
  }
  if (type === 'song') {
    put(buildPlayer(pendingInsert.drive ? '' : url, pendingInsert.drive, pendingInsert.name));
  } else if (type === 'image') {
    const node = makeMediaInsert('image', url);
    put(node);
    // картинка — на Google Диск; адрес подменится, когда ляжет, и правка сохранится
    if (typeof adoptImages === 'function') adoptImages(node.matches && node.matches('img') ? node.parentNode : node, () => saveState());
  } else if (type === 'link') {
    const a = document.createElement('a');
    a.href = url;
    a.textContent = text || url;
    a.target = '_blank';
    a.style.color = '#d4af37';
    if (!dest && range) range.deleteContents();
    put(a);
  } else if (type === 'video') {
    put(makeMediaInsert('video', url));
  } else if (type === 'yt' || url.includes('youtu') || url.includes('vimeo')) {
    put(makeMediaInsert('yt', url));
  }
  if (typeof driveAudioFallback === 'function') driveAudioFallback(document.getElementById('scene-container'));
  if (range || type) saveState();
  document.getElementById('url-plaque').style.display = 'none';
  pendingInsert = null;
  fileMode = false;
  selectedFile = null;
});

document.getElementById('url-cancel')?.addEventListener('click', () => {
  document.getElementById('url-plaque').style.display = 'none';
  pendingInsert = null;
});


// ── Порядок в тексте сцены ───────────────────────────────
// Вставка из других мест приносит строки внутри строк и чужое оформление
// (размер, цвет, фон, интервалы). Сайт раскладывает строки по одной и убирает
// чужое оформление; жирный, курсив и зачёркнутый из вставки становятся своими.
// Эффекты, картинки, видео и проигрыватели не трогаются.
const NORM_LINE = '.action-line, div.dialogue-line, .name, .scene-title, .scene-label';
const NORM_KEEP = 'img, video, iframe, audio, figure, .insert-wrap, .player, .np-song, .fx-stage, .footnote, .technique, .bookmark-ribbon, .rate-wrap, .sd-mark, .bd-sbtn, .bd-gm, .bd-om, ' +
  '[data-scramble], [data-glitch], [data-censor], [data-bloom], [data-amber], [data-shake]';
const NORM_DROP = /^(font-size|font-family|font-weight|font-style|color|background(-[a-z-]+)?|letter-spacing|text-transform|line-height|text-decoration|text-decoration-line|white-space|word-spacing|font-variant.*|text-align|margin.*|padding.*)$/;
function normalizeScene(root) {
  if (!root) return false;
  const ell = fixEllipses(root); // «…» → «...»
  const sel = window.getSelection();
  const keepCaret = sel.rangeCount && root.contains(sel.anchorNode) ? [sel.anchorNode, sel.anchorOffset, sel.focusNode, sel.focusOffset] : null;
  let changed = false;
  // 1. строка внутри строки → строки по одной
  for (let guard = 0; guard < 500; guard++) {
    const outer = [...root.querySelectorAll(NORM_LINE)].find(el => !el.closest(NORM_KEEP) && el.querySelector(NORM_LINE));
    if (!outer) break;
    const parts = [];
    let loose = null;
    [...outer.childNodes].forEach(n => {
      if (n.nodeType === 1 && n.matches(NORM_LINE)) { loose = null; parts.push(n); return; }
      if (n.nodeType === 3 && !n.data.trim() && !loose) return;
      if (!loose) {
        loose = document.createElement(outer.tagName === 'H2' ? 'h2' : 'div');
        loose.className = outer.tagName === 'H2' ? 'scene-title' : (outer.className || 'action-line');
        loose.removeAttribute('data-bm-key');
        parts.push(loose);
      }
      loose.appendChild(n);
    });
    outer.replaceWith(...parts);
    changed = true;
  }
  // 1а. чужие блоки (вставка из документов): заголовки, абзацы, пункты списков → обычные строки.
  // Свой заголовок сцены (h2.scene-title) не трогаем — его ставят кнопкой.
  root.querySelectorAll('h1, h2:not(.scene-title), h3, h4, h5, h6, p, li, blockquote, pre, dt, dd').forEach(el => {
    if (el.closest(NORM_KEEP)) return;
    const d = document.createElement('div');
    d.className = 'action-line';
    while (el.firstChild) d.appendChild(el.firstChild);
    if (!d.firstChild) d.appendChild(document.createElement('br'));
    el.replaceWith(d);
    changed = true;
  });
  root.querySelectorAll('ul, ol, dl').forEach(el => { if (!el.closest(NORM_KEEP)) { el.replaceWith(...el.childNodes); changed = true; } });
  // обёртка гугл-дока <b style="font-weight:normal" id="docs-internal-guid…"> — не жирный, убрать
  root.querySelectorAll('b[id^="docs-internal-guid"], span[id^="docs-internal-guid"]').forEach(el => { el.replaceWith(...el.childNodes); changed = true; });
  // 1б. эффект, обернувший целые строки (старый тройной щелчок), — внутрь строк, одним блоком
  root.querySelectorAll('span[data-scramble], span[data-glitch], span[data-censor], span[data-bloom], span[data-amber], span[data-shake]').forEach(sp => {
    const lines = [...sp.children].filter(c => c.matches(NORM_LINE + ', div.plaque'));
    if (!lines.length) return;
    const g = sp.dataset.fxGroup || 'g' + Math.random().toString(36).slice(2, 9);
    const parts = [];
    [...sp.childNodes].forEach(n => {
      if (n.nodeType === 1 && n.matches(NORM_LINE + ', div.plaque')) {
        if (!n.textContent.trim()) { parts.push(n); return; } // пустая строка-промежуток — без эффекта
        const w = sp.cloneNode(false);
        w.dataset.fxGroup = g;
        w.classList.remove('fx-editing');
        while (n.firstChild) w.appendChild(n.firstChild);
        n.appendChild(w);
        parts.push(n);
      } else if (n.nodeType === 1 && n.matches('canvas')) {
        // слой эффекта пересоздастся
      } else if (n.nodeType !== 3 || n.data.trim()) {
        const w = sp.cloneNode(false); w.dataset.fxGroup = g; w.appendChild(n);
        const d = document.createElement('div'); d.className = 'action-line'; d.appendChild(w); parts.push(d);
      }
    });
    window.dropCensor?.(sp); window.dropLocalGlitch?.(sp);
    sp.replaceWith(...parts);
    changed = true;
  });
  // 2. чужое оформление
  root.querySelectorAll('[style]').forEach(el => {
    if (el.matches(NORM_KEEP) || el.closest(NORM_KEEP)) return;
    const st = el.style;
    const bold = /^(bold|bolder|[6-9]00)$/.test(st.fontWeight);
    const italic = st.fontStyle === 'italic';
    const strike = /line-through/.test(st.textDecoration || st.textDecorationLine || '');
    const drop = [];
    for (let i = 0; i < st.length; i++) if (NORM_DROP.test(st[i])) drop.push(st[i]);
    if (!drop.length) return;
    drop.forEach(k => st.removeProperty(k));
    if (!st.length) el.removeAttribute('style');
    changed = true;
    if (el.tagName !== 'SPAN' || el.attributes.length) return;
    // голый span: свои теги вместо стилей, сам span убрать
    const inTitle = !!el.closest('.scene-title');
    let host = el;
    [[bold && !inTitle, 'b'], [italic, 'i'], [strike, 's']].forEach(([on, tag]) => {
      if (!on || host.closest(tag)) return;
      const w = document.createElement(tag);
      while (host.firstChild) w.appendChild(host.firstChild);
      host.appendChild(w);
    });
    const parent = el.parentNode;
    while (el.firstChild) parent.insertBefore(el.firstChild, el);
    el.remove();
  });
  // 3. заголовок, попавший первым в абзац, — на своё место (иначе другой интервал)
  root.querySelectorAll('.block > .scene-title:first-child').forEach(h => {
    const block = h.parentElement;
    block.before(h);
    if (!block.textContent.trim() && !block.querySelector('img, video, iframe, .player, figure, .insert-wrap')) block.remove();
    changed = true;
  });
  // 3а. сноска, скопированная и вставленная, приносит вид в style (цвет, пунктир, размер) —
  //     тогда она всегда жёлтая и крупнее текста; вид сноски задают только стили сайта
  root.querySelectorAll('.footnote[style], .technique[style]').forEach(el => { el.removeAttribute('style'); changed = true; });
  // 4. строки, оказавшиеся прямо в сцене вне абзаца (вставка в новую сцену), — в абзац:
  //    шрифт, интервал и кнопки форматирования рассчитаны на строки внутри .block
  const inners = root.matches && root.matches('.scene-inner') ? [root] : [...root.querySelectorAll('.scene-inner')];
  inners.forEach(inner => {
    let block = null;
    [...inner.children].forEach(el => {
      if (el.matches('.block')) { block = el; return; }
      if (el.matches('.action-line, div.dialogue-line, .name, .a-note')) {
        if (!block) { block = document.createElement('div'); block.className = 'block'; el.before(block); }
        block.appendChild(el);
        changed = true;
        return;
      }
      block = null; // заголовок, плашка, вставка — следующий абзац начнётся заново
    });
  });
  if (changed && keepCaret && keepCaret[0].isConnected && keepCaret[2].isConnected) {
    try { sel.setBaseAndExtent(keepCaret[0], Math.min(keepCaret[1], keepCaret[0].length ?? keepCaret[0].childNodes.length), keepCaret[2], Math.min(keepCaret[3], keepCaret[2].length ?? keepCaret[2].childNodes.length)); } catch (e) {}
  }
  return changed || ell;
}

// ── Вставка в сцену ──────────────────────────────────────
// Текст из документов, сайтов, гугл-дока приходит со своими заголовками, абзацами и
// оформлением. Вставляем только строки сайта: заголовки и абзацы — обычными строками,
// жирный, курсив и зачёркнутый — сохраняются; реплики и таблички, скопированные
// с самого сайта, — тоже. Заголовок сцены сам не появляется: его ставит кнопка.
function pasteToLines(html, text) {
  const esc = t => t.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  if (!html) return text.replace(/\r/g, '').split('\n').map(t => ({ cls: '', html: esc(t) }));
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const BLOCK = /^(P|DIV|H[1-6]|LI|BLOCKQUOTE|PRE|TR|DT|DD|FIGCAPTION|SECTION|ARTICLE|HEADER|FOOTER|UL|OL|DL|TABLE|TBODY|THEAD)$/;
  const SKIP = /^(SCRIPT|STYLE|META|TITLE|LINK|IMG|VIDEO|AUDIO|IFRAME|CANVAS|SVG|OBJECT|BUTTON|INPUT|SELECT|TEXTAREA|NOSCRIPT)$/;
  const LB = '\u2028', BB = '\u2029', EMPTY = '\u0002', CLS = '\u0001'; // перенос, граница абзаца, пустой абзац
  function inl(n) {
    if (n.nodeType === 3) return esc(n.data.replace(/[\s ]+/g, ' '));
    if (n.nodeType !== 1) return '';
    const tag = n.tagName;
    if (n.classList.contains('np-song')) return '';
    if (SKIP.test(tag) || n.classList.contains('rate-wrap') || n.classList.contains('bookmark-ribbon') || n.classList.contains('sd-mark') || n.classList.contains('bd-sbtn') || n.classList.contains('bd-gm') || n.classList.contains('bd-om')) return '';
    if (tag === 'BR') return LB;
    if (n.classList.contains('footnote') && n.dataset.note !== undefined) { // сноска с сайта — без «запечённого» вида
      const c = n.cloneNode(true);
      c.removeAttribute('style');
      c.removeAttribute('data-bm-key');
      return c.outerHTML;
    }
    const inner = [...n.childNodes].map(inl).join('');
    if (BLOCK.test(tag)) {
      const c = n.classList;
      const cls = c.contains('dialogue-line') ? 'dialogue-line' : c.contains('name') ? 'name' : c.contains('plaque') ? 'plaque' : '';
      const body = inner.replace(new RegExp(LB + '+$'), ''); // <br> в конце абзаца — не новая строка
      if (!body.replace(/[\u2028\u2029\s]/g, '') && !/<(b|i|s)>/.test(body)) return BB + EMPTY + BB;
      return BB + (cls ? CLS + cls + CLS : '') + body + BB;
    }
    const st = n.style || {};
    const bold = /^(B|STRONG)$/.test(tag) ? !/^(normal|[1-5]00)$/.test(st.fontWeight || '') : /^(bold|bolder|[6-9]00)$/.test(st.fontWeight || '');
    const ital = /^(I|EM)$/.test(tag) || st.fontStyle === 'italic';
    const strike = /^(S|STRIKE|DEL)$/.test(tag) || /line-through/.test(st.textDecoration || st.textDecorationLine || '');
    let out = inner;
    if (!out.replace(new RegExp(LB, 'g'), '').trim()) return out;
    if (tag === 'SPAN' && n.classList.contains('dialogue-line')) out = '<span class="dialogue-line">' + out + '</span>';
    if (strike) out = '<s>' + out + '</s>';
    if (ital) out = '<i>' + out + '</i>';
    if (bold) out = '<b>' + out + '</b>';
    return out;
  }
  const flat = inl(doc.body).replace(new RegExp(BB + '+', 'g'), BB);
  let lines = flat.split(new RegExp('[' + LB + BB + ']')).map(l => {
    let cls = '';
    const m = l.match(new RegExp('^' + CLS + '([a-z-]+)' + CLS));
    if (m) { cls = m[1]; l = l.slice(m[0].length); }
    return { cls, html: l === EMPTY ? '' : l.replace(new RegExp(CLS + '[a-z-]+' + CLS, 'g'), '').replace(/^ +| +$/g, '') };
  });
  // пустые строки по краям не нужны; подряд идущие пустые — одна
  while (lines.length && !lines[0].html) lines.shift();
  while (lines.length && !lines[lines.length - 1].html) lines.pop();
  lines = lines.filter((l, i) => l.html || (i > 0 && lines[i - 1].html));
  return lines;
}
document.addEventListener('paste', e => {
  if (!editorMode) return;
  const page = e.target.closest && e.target.closest('.scene-page');
  if (!page || e.target.closest('#fn-editor, #comment-input, .insert-wrap')) return;
  const dt = e.clipboardData;
  if (!dt) return;
  const html = dt.getData('text/html'), text = dt.getData('text/plain');
  if (!html && !text) return; // файл и т. п. — как раньше
  e.preventDefault();
  const lines = pasteToLines(html, text || '');
  if (!lines.length) return;
  const one = lines.length === 1 && !lines[0].cls;
  const out = one ? lines[0].html : lines.map(l => '<div class="' + (l.cls || 'action-line') + '">' + (l.html || '<br>') + '</div>').join('');
  document.execCommand('insertHTML', false, out);
  normalizeScene(page);
  dropEmptyTitles(page);
}, true);
// Стёртый заголовок браузер оставляет пустой строкой-заголовком с чертой.
// Такая строка становится обычной, курсор остаётся в ней.
function dropEmptyTitles(page) {
  page.querySelectorAll('.scene-title').forEach(h => {
    if (h.textContent.replace(/[\s\u200b]+/g, '') || h.querySelector('img, video, iframe, .player')) return;
    const sel = window.getSelection();
    const had = sel.rangeCount && h.contains(sel.getRangeAt(0).startContainer);
    const d = document.createElement('div');
    d.className = 'action-line';
    while (h.firstChild) d.appendChild(h.firstChild);
    if (!d.firstChild) d.appendChild(document.createElement('br'));
    h.replaceWith(d);
    if (had) { const r = document.createRange(); r.setStart(d, 0); r.collapse(true); sel.removeAllRanges(); sel.addRange(r); }
  });
}
document.addEventListener('input', e => {
  if (!editorMode) return;
  if (e.target.closest('.scene-page')) {
    if (e.data && e.data.indexOf('\u2026') >= 0 || /insertReplacementText|insertText|insertFromPaste|insertFromDrop/.test(e.inputType || '')) fixEllipses(e.target.closest('.scene-page'));
    dropEmptyTitles(e.target.closest('.scene-page'));
    if (e.inputType === 'insertFromPaste' || e.inputType === 'insertFromDrop') normalizeScene(e.target.closest('.scene-page'));
    clearTimeout(window._saveTimer);
    const page = e.target.closest('.scene-page');
    window._saveTimer = setTimeout(() => {
      normalizeScene(page);
      pushHistory();
    }, 800);
  }
});

document.getElementById('add-episode')?.addEventListener('click', () => {
  const list = document.getElementById('episodes-list');
  const items = [...list.querySelectorAll('.episode-item')];
  // номер — следующий свободный (после удалений номера идут не подряд)
  const num = items.reduce((m, it) => Math.max(m, +it.dataset.ep || 0), 0) + 1;
  const item = document.createElement('div');
  item.className = 'episode-item';
  item.dataset.ep = num;
  item.innerHTML = '<strong>Эпизод ' + num + '</strong><small>Новый</small>';
  // новый эпизод — черновик: читатели не видят его, пока не нажата «Опубликовать»
  store.epDraft[num] = true;
  store.ls.set('np-epdraft@' + SCOPE, JSON.stringify(store.epDraft));
  markEpisodeItem(item);
  // встаёт сразу после открытого эпизода; дальше его можно перетащить куда угодно
  const cur = list.querySelector('.episode-item[data-ep="' + currentEpisode + '"]') || list.querySelector('.episode-item.active');
  if (cur) cur.after(item); else list.appendChild(item);
  episodes[num] = [];
  epOrderWanted = [...list.querySelectorAll('.episode-item')].map(n => +n.dataset.ep);
  saveTitle();
});

document.getElementById('del-episode')?.addEventListener('click', () => {
  if (!editorMode) return;
  const items = document.querySelectorAll('.episode-item');
  if (items.length <= 1) return;
  const active = document.querySelector('.episode-item.active');
  if (!active) return;
  const ep = parseInt(active.dataset.ep);
  const plaque = document.getElementById('confirm-plaque');
  if (plaque) {
    plaque.style.display = 'block';
    plaque.dataset.action = 'del-ep';
    plaque.dataset.ep = ep;
    document.getElementById('confirm-text').textContent = 'Удалить эпизод ' + ep + '?';
  }
});
document.getElementById('add-scene')?.addEventListener('click', () => {
  if (!editorMode) return;
  saveState();
  const at = scenes.length ? currentScene + 1 : 0;
  // новая сцена — пустая строка; заголовок, если нужен, делается кнопкой «заголовок»
  scenes.splice(at, 0, { title: '', html: '<div class="scene-inner"><div class="block"><div class="action-line"><br></div></div></div>' });
  episodes[currentEpisode] = scenes;
  renderScenes();
  populateScenesList();
  document.querySelectorAll('.scene-page').forEach(p => { p.contentEditable = 'true'; p.spellcheck = false; });
  saveState();
  showScene(at, 'next');
  const line = document.querySelectorAll('.scene-page')[at]?.querySelector('.action-line');
  if (line) { // курсор — сразу в пустую строку
    const r = document.createRange(); r.setStart(line, 0); r.collapse(true);
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
    line.closest('.scene-page').focus({ preventScroll: true });
  }
});
document.getElementById('del-scene')?.addEventListener('click', () => {
  if (!editorMode || !scenes.length) return;
  const plaque = document.getElementById('confirm-plaque');
  if (plaque) {
    plaque.style.display = 'block';
    plaque.dataset.action = 'del-scene';
    document.getElementById('confirm-text').textContent = 'Удалить текущую сцену?';
  }
});
document.getElementById('confirm-yes')?.addEventListener('click', () => {
  const plaque = document.getElementById('confirm-plaque');
  const action = plaque.dataset.action;
  if (action === 'del-ep') {
    const ep = parseInt(plaque.dataset.ep);
    delete episodes[ep];
    deleteEpisodeOnServer(ep);
    document.querySelector(`.episode-item[data-ep="${ep}"]`)?.remove();
    const next = document.querySelector('.episode-item');
    if (next) { next.classList.add('active'); loadEpisode(parseInt(next.dataset.ep)); }
  } else if (action === 'del-scene') {
    saveState(); // снимок текущего текста, чтобы перерисовка не откатила правки
    scenes.splice(currentScene, 1);
    if (!scenes.length) store.allowEmpty = true; // удалили последнюю сцену сами — пустой эпизод можно сохранить
    episodes[currentEpisode] = scenes;
    renderScenes();
    populateScenesList();
    if (editorMode) document.querySelectorAll('.scene-page').forEach(p => { p.contentEditable = 'true'; p.spellcheck = false; });
    saveState();
    showScene(Math.max(0, currentScene - 1), 'prev');
  }
  plaque.style.display = 'none';
});
document.getElementById('confirm-no')?.addEventListener('click', () => {
  document.getElementById('confirm-plaque').style.display = 'none';
});

// Название сцены для списка: первый заголовок, иначе первая строка текста, иначе номер
function sceneName(idx, scene) {
  const page = document.querySelectorAll('#scene-container > .scene-page')[idx];
  const clean = t => (t || '').replace(/\s+/g, ' ').trim();
  if (page) {
    const h = clean(page.querySelector('.scene-title')?.textContent);
    if (h) return h;
    const first = [...page.querySelectorAll('.action-line, .dialogue-line, .name, .plaque')].map(n => clean(n.textContent)).find(Boolean);
    if (first) return first;
  } else if (scene && clean(scene.title)) return clean(scene.title);
  return 'Сцена ' + (idx + 1);
}
// Короткое название сцены (серым над заголовком): «Допрос» над «НАТ. ПОДВОРОТНЯ — НОЧЬ»
function sceneLabel(idx) {
  const page = document.querySelectorAll('#scene-container > .scene-page')[idx];
  return ((page && page.querySelector('.scene-label')?.textContent) || '').replace(/\s+/g, ' ').trim();
}
function setSceneLabel(idx, text) {
  const page = document.querySelectorAll('#scene-container > .scene-page')[idx];
  const inner = page && page.querySelector('.scene-inner');
  if (!inner) return;
  text = String(text || '').replace(/\s+/g, ' ').trim();
  let lab = inner.querySelector('.scene-label');
  if (!text) { lab?.remove(); }
  else {
    if (!lab) {
      lab = document.createElement('div');
      lab.className = 'scene-label';
      const title = inner.querySelector('.scene-title');
      if (title) title.before(lab); else inner.prepend(lab);
    }
    lab.textContent = text;
  }
  saveState();
  populateScenesList();
}
function editSceneLabel(item, idx) {
  if (item.querySelector('.scene-label-input')) return;
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.className = 'scene-label-input';
  inp.maxLength = 80;
  inp.value = sceneLabel(idx);
  inp.placeholder = 'короткое название, например «Допрос»';
  inp.setAttribute('aria-label', 'короткое название сцены');
  const old = item.querySelector('.si-label');
  if (old) old.replaceWith(inp); else item.prepend(inp);
  inp.focus(); inp.select();
  let done = false;
  const finish = save => { if (done) return; done = true; if (save) setSceneLabel(idx, inp.value); else populateScenesList(); };
  inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finish(true); } if (e.key === 'Escape') { e.preventDefault(); finish(false); } });
  inp.addEventListener('blur', () => finish(true));
  ['click', 'mousedown', 'pointerdown'].forEach(ev => inp.addEventListener(ev, e => e.stopPropagation()));
}
// сцена скрыта от читателей: у автора — пометка в тексте, у читателя — флаг от сервера
function sceneIsDraft(scene) {
  return !!(scene && (scene.draft || /^\s*<div class="scene-inner"[^>]*\bdata-draft="1"/.test(scene.html || '')));
}
function populateScenesList() {
  scenesList.innerHTML = '';
  scenes.forEach((scene, idx) => {
    const item = document.createElement('div');
    const hid = sceneIsDraft(scene);
    item.className = 'scene-item' + (idx === currentScene ? ' active' : '') + (hid ? ' is-draft' : '');
    item.dataset.idx = idx;
    const name = sceneName(idx, scene);
    const label = sceneLabel(idx);
    if (label) {
      const l = document.createElement('span');
      l.className = 'si-label';
      l.textContent = label.length > 48 ? label.slice(0, 46) + '…' : label;
      item.appendChild(l);
    }
    const n = document.createElement('span');
    n.className = 'si-name';
    n.textContent = name.length > 48 ? name.slice(0, 46) + '…' : name;
    item.appendChild(n);
    item.title = (label ? label + ' — ' : '') + name;
    if (editorMode) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'si-edit';
      b.textContent = label ? 'изменить название' : '+ название';
      b.setAttribute('aria-label', 'короткое название сцены');
      b.addEventListener('click', e => { e.stopPropagation(); editSceneLabel(item, idx); });
      b.addEventListener('mousedown', e => e.stopPropagation());
      item.appendChild(b);
      const h = document.createElement('button');
      h.type = 'button';
      h.className = 'si-hide';
      h.textContent = hid ? 'показать читателям' : 'скрыть от читателей';
      h.addEventListener('click', e => { e.stopPropagation(); window.DraftUI && DraftUI.setSceneDraft(idx, !hid); });
      h.addEventListener('mousedown', e => e.stopPropagation());
      item.appendChild(h);
    }
    if (hid) {
      const t = document.createElement('span');
      t.className = 'si-tag ' + (editorMode ? 'draft-tag' : 'soon-tag');
      t.textContent = editorMode ? 'скрыта' : 'скоро';
      item.insertBefore(t, item.querySelector('.si-name').nextSibling);
    }
    item.addEventListener('click', () => {
      showScene(idx, idx > currentScene ? 'next' : 'prev');
      scenesPanel.classList.remove('open'); layoutSidePanels();
    });
    scenesList.appendChild(item);
  });
}

// Event delegation — works even if items are added later
document.getElementById('episodes-list')?.addEventListener('click', e => {
  const el = e.target.closest('.episode-item');
  if (!el) return;
  e.preventDefault();
  e.stopPropagation();
  const ep = parseInt(el.dataset.ep);
  if (!ep) return;
  if (el.getAttribute('aria-disabled') === 'true') return; // «скоро»: ещё не опубликован
  document.querySelectorAll('.episode-item').forEach(i => i.classList.remove('active'));
  el.classList.add('active');
  menu.classList.remove('open'); layoutSidePanels();
  loadEpisode(ep).then(() => {
    if (scenesPanel.classList.contains('open')) populateScenesList();
  });
});

// Пока текст едет с сервера — страница-заглушка в духе сценария, чтобы не казалось, что сайт пуст.
// Появляется, только если ожидание дольше 200 мс: из кэша текст встаёт раньше, и мигать нечему.
function showLoadWait(ep) {
  const token = (showLoadWait.token = (showLoadWait.token || 0) + 1);
  clearTimeout(showLoadWait.t1); clearTimeout(showLoadWait.t2);
  showLoadWait.t1 = setTimeout(() => {
    if (token !== showLoadWait.token || currentEpisode !== ep) return;
    sceneContainer.innerHTML =
      '<div class="load-page" role="status" aria-live="polite"><div class="load-wait">' +
      '<h2 class="scene-title lw-title">ИНТ. СЕРВЕР — ЗАГРУЗКА</h2>' +
      '<div class="block action lw-line">Текст едет с сервера<span class="lw-caret" aria-hidden="true"></span></div>' +
      '<div class="block action lw-slow" hidden>Сервер Google иногда разгоняется до десяти секунд. Ещё немного.</div>' +
      '</div></div>';
    showLoadWait.t2 = setTimeout(() => {
      const slow = token === showLoadWait.token && sceneContainer.querySelector('.lw-slow');
      if (slow) slow.hidden = false;
    }, 4500);
  }, 200);
}
function hideLoadWait() { showLoadWait.token = (showLoadWait.token || 0) + 1; clearTimeout(showLoadWait.t1); clearTimeout(showLoadWait.t2); }

// Текст показан из кэша браузера, а сервер прислал другую версию — тихо подменяем,
// оставаясь на той же сцене. Если в редакторе уже есть несохранённые правки, не трогаем.
let renderedFromCache = null;
window.onFreshContent = function (data) {
  const ep = currentEpisode, was = renderedFromCache;
  renderedFromCache = null;
  if (!was || was.ep !== ep) return;
  const r = data.episodes && data.episodes[ep];
  if (!r || r.rev === was.rev) return;
  const d = hasToken() ? readDraft(ep) : null;
  if (d && d.dirty) return;
  if (document.activeElement && document.activeElement.isContentEditable) return;
  const keep = currentScene;
  episodes[ep] = r.scenes.map(s => ({ title: s.title, html: s.html }));
  scenes = episodes[ep];
  if (d) writeDraft(ep, r.scenes, false);
  keepPlayingSong();
  renderScenes();
  rebindSongs();
  populateScenesList();
  rehydrateEffects();
  if (editorMode) document.querySelectorAll('.scene-page').forEach(p => { p.contentEditable = 'true'; p.spellcheck = false; });
  if (keep > 0 && keep < scenes.length) showScene(keep, 'next');
};

async function loadEpisode(ep) {
  currentEpisode = ep;
  // выбранный эпизод в списке: золотом и для экранных чтецов
  document.querySelectorAll('.episode-item').forEach(i => { const on = +i.dataset.ep === ep; i.classList.toggle('active', on); i.toggleAttribute('aria-current', on); });
  currentScene = 0;
  showLoadWait(ep);
  // текст с сервера (или черновик редактора); scenes.json — запасной вариант
  const picked = await pickEpisodeData(ep);
  hideLoadWait();
  if (ep !== currentEpisode) return; // пока ждали сервер, переключили эпизод
  renderedFromCache = store.fromCache ? { ep, rev: store.cacheRev } : null;
  if (picked) {
    episodes[ep] = picked.map(s => (s.draft ? { title: s.title, html: s.html, draft: true } : { title: s.title, html: s.html }));
  } else if (ep === 2 && !episodes[2]) {
    episodes[2] = [];
  }
  scenes = episodes[ep] || [];
  keepPlayingSong(); // играющая песня не должна обрываться вместе со старыми сценами
  renderScenes();
  rebindSongs(); // та же песня в новых сценах — показать её состояние на плашке в тексте
  if (!scenes.length && ep === 2) {
    sceneContainer.innerHTML = '<div class="scene-page current"><div class="scene-inner load-fail">Текст не загрузился: сервер не ответил. Пробую ещё раз… <button type="button" class="load-retry">Загрузить ещё раз</button></div></div>';
    sceneContainer.querySelector('.load-retry').addEventListener('click', () => loadEpisode(ep));
    clearTimeout(loadEpisode.retry);
    loadEpisode.retry = setTimeout(() => { if (currentEpisode === ep && sceneContainer.querySelector('.load-fail')) loadEpisode(ep); }, 8000);
  } else if (store.offlineCopy && ep === 2) {
    setSaveStatus('сервер не ответил — показана копия из этого браузера', 'bad');
  }
  populateScenesList();
  rehydrateEffects();
  if (editorMode) {
    document.querySelectorAll('.scene-page').forEach(p => {
      p.contentEditable = 'true';
      p.spellcheck = false;
    });
  }
  // свежая версия пришла, пока рисовали текст из кэша, — сверяем сразу
  if (renderedFromCache && store.remote) window.onFreshContent(store.remote);
  setTimeout(restoreBookmark, 300);
  setTimeout(() => window.Comments?.onEpisode(ep), 350);
  setTimeout(restoreFromHash, 400);
}

// Эпизоды, которые есть на сервере, но не в стандартном меню (добавлены кнопкой «+ эпизод»).
// в других редакциях и произведениях эпизоды берутся только из их данных — заготовка меню не нужна
if (!IS_MAIN_SCOPE) { const b = document.getElementById('episodes-list'); if (b) b.innerHTML = ''; }
remoteEpisodeList().then(list => {
  const box = document.getElementById('episodes-list');
  if (!box) return;
  list.forEach(n => {
    const r = store.remote && store.remote.episodes[n];
    let item = box.querySelector('.episode-item[data-ep="' + n + '"]');
    if (!item) {
      item = document.createElement('div');
      item.className = 'episode-item';
      item.dataset.ep = n;
      item.innerHTML = '<strong></strong><small>' + (IS_MAIN_SCOPE ? 'Новый' : '') + '</small>';
      box.appendChild(item);
    }
    if (r && r.name) item.querySelector('strong').textContent = r.name;
    if (r) store.epDraft[n] = !!r.draft; // на сервере — его слово решает
    markEpisodeItem(item);
  });
  applyEpisodeOrder();
});

// Черновик эпизода: читателю — «скоро», открыть нельзя; автору — пометка «черновик»
function markEpisodeItem(item) {
  const n = +item.dataset.ep, draft = !!store.epDraft[n], ed = hasToken();
  item.classList.toggle('is-draft', draft);
  if (draft && !ed) item.setAttribute('aria-disabled', 'true'); else item.removeAttribute('aria-disabled');
  // читателю — как у ещё не вышедших эпизодов в меню: «Скоро» в подписи; автору — пометка «черновик»
  const small = item.querySelector('small');
  if (small) {
    if (small.dataset.text == null) small.dataset.text = small.textContent;
    small.textContent = draft && !ed ? 'Скоро' : small.dataset.text;
  }
  let tag = item.querySelector('.ep-tag');
  if (!draft || !ed) { if (tag) tag.remove(); return; }
  if (!tag) { tag = document.createElement('span'); item.querySelector('strong').after(tag); }
  tag.className = 'ep-tag draft-tag';
  tag.textContent = 'черновик';
}
window.markEpisodeItems = () => document.querySelectorAll('#episodes-list .episode-item').forEach(markEpisodeItem);

function renderScenes() {
  sceneContainer.innerHTML = '';
  scenes.forEach((scene, idx) => {
    const page = document.createElement('div');
    page.className = 'scene-page' + (idx === 0 ? ' current' : ' next');
    page.dataset.idx = idx;
    const rate = `<div class="rate-wrap" contenteditable="false">
        <button type="button" class="rate-btn" data-scene="${idx}">оценить сцену</button>
        <button type="button" class="np-ask-btn" aria-haspopup="dialog" aria-expanded="false" data-tip="Обсудить с нейроночкой">Что это было?</button>
      </div>`;
    if (scene.draft && !scene.html) {
      // сцена-черновик: читатель видит только её заголовок и «скоро»
      page.classList.add('is-soon');
      page.innerHTML = '<div class="scene-inner soon-page"><h2 class="scene-title">' + escapeHtml(scene.title || '') + '</h2>' +
        '<p class="soon-line">Сцена ещё пишется. Скоро здесь будет текст.</p></div>';
    } else if (scene.html != null) {
      page.innerHTML = scene.html;
      page.querySelectorAll('.rate-wrap, .bookmark-ribbon, .sd-mark, .bd-sbtn, .bd-gm, .bd-om, .local-glitch, canvas').forEach(el => el.remove());
      // проигрыватель без трека (заглушка «демо» из первой версии) — убрать вместе с пустой рамкой
      page.querySelectorAll('.player').forEach(pl => {
        const a = pl.querySelector('audio');
        if (!a || a.getAttribute('src') || a.dataset.drive || pl.querySelector('source[src]')) return;
        const w = pl.parentElement;
        pl.remove();
        if (w && w !== page && !w.classList.contains('scene-inner') && !w.textContent.trim() && !w.querySelector('img, video, iframe, audio')) w.remove();
      });
      let inner = page.querySelector(':scope > .scene-inner');
      if (!inner) {
        inner = document.createElement('div');
        inner.className = 'scene-inner';
        while (page.firstChild) inner.appendChild(page.firstChild);
        page.appendChild(inner);
      }
      normalizeScene(inner);
      inner.insertAdjacentHTML('beforeend', rate);
    } else {
      page.innerHTML = `<div class="scene-inner"><h2 class="scene-title">${escapeHtml(scene.title)}</h2>` + renderBlocks(scene.blocks || []) + rate + `</div>`;
    }
    sceneContainer.appendChild(page);
  });
  // Add example footnotes to first scene for demo
  if (currentEpisode === 2 && scenes.length > 0 && scenes[0].html == null) {
    addDemoFootnotes();
  }
  updateNav();
  if (editorMode) {
    document.querySelectorAll('.scene-page').forEach(p => {
    p.contentEditable = 'true';
    p.spellcheck = false;
  });
  document.querySelectorAll('#title-screen h1, #title-screen .sub').forEach(el => {
    el.contentEditable = 'true';
    el.spellcheck = false;
    if (!el._titleEdit) {
      el._titleEdit = true;
      el.addEventListener('input', () => saveTitle());
      el.addEventListener('paste', e => {
        e.preventDefault();
        const t = (e.clipboardData || window.clipboardData).getData('text');
        document.execCommand('insertText', false, t);
      });
    }
  });
  }
}

function renderBlocks(blocks) {
  return blocks.map(b => {
    const text = b.text || '';
    const html = text.split('\n').map(line => {
      const trimmed = line.trim();
      if (!trimmed) return '<br>';
      if (/^[А-ЯA-ZЁ][А-ЯA-ZЁа-яa-zё\s\-]+(\s*\(.*\))?$/.test(trimmed) && trimmed.length < 90 && !trimmed.startsWith('КРУПНО') && !trimmed.startsWith('ЗВУК') && !trimmed.startsWith('ТЮК')) {
        return `<div class="name">${escapeHtml(trimmed)}</div>`;
      }
      if (trimmed.startsWith('«') || trimmed.startsWith('"') || trimmed.startsWith('—')) {
        if (trimmed.length > 40 && /[А-ЯA-ZЁ]{3,}/.test(trimmed)) {
          return `<div class="action-line">${escapeHtml(trimmed)}</div>`;
        }
        return `<div class="dialogue-line">${escapeHtml(trimmed)}</div>`;
      }
      return `<div class="action-line">${escapeHtml(trimmed)}</div>`;
    }).join('');
    return `<div class="block">${html}</div>`;
  }).join('');
}

function addDemoFootnotes() {
  const pages = document.querySelectorAll('.scene-page');
  if (!pages.length) return;
  // Add to first scene
  const first = pages[0];
  let html = first.innerHTML;
  html = html
    .replace(/гомеостазом/g, '<span class="footnote" data-note="Гомеостаз — способность системы поддерживать внутреннее постоянство. Здесь — метафора сопротивления тела любым изменениям, даже полезным.">гомеостазом</span>')
    .replace(/Ницше/g, '<span class="footnote" data-note="Фридрих Ницше. Идея «вечного возвращения»: всё, что было, будет снова, в том же порядке, без отличия. Для Глеба — приговор рутине.">Ницше</span>')
    .replace(/«Капитал»/g, '<span class="footnote" data-note="«Капитал» Карла Маркса, издание 1952 года. Глеб использует том как подпорку для дверцы серванта — буквально и символически.">«Капитал»</span>');
  first.innerHTML = html;

  // Insert music player into a later scene (e.g. bar scene)
  if (pages.length > 2) {
    const bar = pages[2];
    const player = createPlayer('', 'Лимонница (демо — подставь свой трек)');
    bar.innerHTML += `<div style="margin-top:3rem; opacity:0.7;">${player}</div>`;
  }
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, m => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[m]));
}

function showScene(idx, direction) {
  if (idx < 0 || idx >= scenes.length) return;
  const pages = document.querySelectorAll('.scene-page');
  // все сцены до текущей — сдвинуты вверх, все после — вниз: под мглой фон страниц прозрачный,
  // и сцена без сдвига просвечивала бы сквозь текущую
  // (меняем только классы положения — остальные, вроде пометок на полях, остаются)
  pages.forEach((p, i) => {
    p.classList.toggle('prev', i < idx); p.classList.toggle('current', i === idx); p.classList.toggle('next', i > idx);
  });
  currentScene = idx;
  pages[idx].scrollTop = 0;
  updateNav();
  if (scenesPanel.classList.contains('open')) populateScenesList();
  window.Credits?.sync(); // сцена «Титры» — свой экран
  titlesSong(pages[idx], pages[idx - 1]);
}

// Титры второго эпизода: если на входе ничего не звучит, включается песня из сцены перед ними.
// Уже играющая музыка (любая) продолжает играть. Только эти титры, не общее правило; в редакторе — нет.
function titlesSong(page, prev) {
  if (editorMode || currentEpisode !== 2 || !prev || !window.Credits?.isCreditsPage(page)) return;
  const busy = [...document.querySelectorAll('audio, video')].some(m => !m.paused && !m.ended);
  if (busy) return;
  const btn = prev.querySelector('.player .controls button');
  if (btn && btn.closest('.player').querySelector('audio')) window.togglePlay(btn);
}

if (prevBtn) prevBtn.addEventListener('click', () => showScene(currentScene - 1, 'prev'));
if (nextBtn) nextBtn.addEventListener('click', () => showScene(currentScene + 1, 'next'));

document.addEventListener('keydown', e => {
  // по физической клавише: в русской раскладке e.key — «я», а не «z»
  if (editorMode && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'KeyZ') {
    // на заставке — обычная отмена в её полях; иначе невидимо откатился бы текст сценария
    // и на странице музыки: там своё сохранение, а история — у сцен
    if (e.target && e.target.closest && e.target.closest('#gate, #music')) return;
    e.preventDefault();
    undo();
    return;
  }
  // Листание сцен — только ↑/↓ и только при чтении: не когда печатают, двигают титул
  // стрелками, вводят пароль или открыта панель. ←/→ сцены не листают.
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const t = e.target;
    const typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest?.('[contenteditable="true"]'));
    const busy = e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || typing || titleSelected ||
      !titleScreen.classList.contains('hidden') || !document.getElementById('gate')?.hidden ||
      (window.Notes && Notes.isEditing()) || document.querySelector('#pass-plaque[style*="block"], #shortcut-plaque[style*="block"]');
    if (!busy) { e.preventDefault(); (e.key === 'ArrowDown' ? nextBtn : prevBtn).click(); }
  }
  if (e.key === 'Escape') {
    toolbar.style.display = 'none';
    closeNote();
    // боковые списки тоже закрываются по Esc
    if (scenesPanel.classList.contains('open') || menu.classList.contains('open')) {
      scenesPanel.classList.remove('open'); menu.classList.remove('open'); layoutSidePanels();
    }
  }
});

// Сноски: js/notes.js
let pendingFootnoteRange = null;

function resizeImage(file, maxW = 280, maxH = 220) {
  return new Promise(resolve => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      const ratio = Math.min(maxW / width, maxH / height, 1);
      width = Math.round(width * ratio);
      height = Math.round(height * ratio);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.src = url;
  });
}


function keepRightPanels() {
  if (document.getElementById('url-plaque')?.style.display === 'block') {
    if (window._fnWasOpen) document.getElementById('footnote-editor').style.display = 'block';
    if (window._commentWasOpen) { const cp = document.getElementById('comment-input-plaque'); if (cp) cp.style.display = 'block'; }
    if (window._rateWasOpen) { const r = document.getElementById('rate-plaque'); if (r) r.style.display = 'block'; }
  }
}
function openUrlPlaque() {
  window._fnWasOpen = document.getElementById('footnote-editor')?.style.display === 'block';
  window._commentWasOpen = document.getElementById('comment-input-plaque')?.style.display === 'block';
  window._rateWasOpen = document.getElementById('rate-plaque')?.style.display === 'block';
  document.getElementById('url-input').value = '';
  document.getElementById('url-plaque').style.display = 'block';
  document.getElementById('url-input').focus();
  keepRightPanels();
}
document.getElementById('url-plaque')?.addEventListener('mousedown', e => e.stopPropagation());
document.getElementById('url-plaque')?.addEventListener('click', e => e.stopPropagation());
function closeNote() {
  if (window.Notes) Notes.closeReader();
}

let currentRating = 0;
let ratingSceneIdx = null;
const RATINGS_KEY = scopedKey('nizkiy-porog-ratings');

function getReaderId() {
  try {
    let name = safeLS.getItem('nizkiy-reader-name');
    if (name) return name;
    let id = safeLS.getItem('nizkiy-reader-id');
    if (!id) {
      id = 'anon_' + Math.random().toString(36).slice(2, 8);
      try { safeLS.setItem('nizkiy-reader-id', id); } catch(e) {}
    }
    return id;
  } catch(e) { return 'anon'; }
}

function setReaderName(name) {
  if (name && name.trim()) {
    try { safeLS.setItem('nizkiy-reader-name', name.trim()); } catch(e) {}
  }
}

const VERSIONS_KEY = scopedKey('nizkiy-porog-versions');
const SHEET_TOKEN = 'np-7k3m9x2q';

const SITE_VERSION = 'v20261130-0626'; // обновляется при синхронизации

function serializeEpisode(ep) {
  // Prefer live DOM for the currently loaded episode
  if (ep === currentEpisode) {
    const pages = [...document.querySelectorAll('.scene-page')];
    return pages.map(page => {
      const clone = page.cloneNode(true);
      clone.querySelectorAll('.rate-wrap, .bookmark-ribbon, .sd-mark, .bd-sbtn, .bd-gm, .bd-om, .local-glitch, canvas').forEach(el => el.remove());
      // карточка песни хранится адресом песни, остальное сайт рисует сам
      clone.querySelectorAll('.np-song').forEach(el => { el.innerHTML = ''; el.removeAttribute('data-ready'); el.removeAttribute('style'); });
      // подсветка обсуждений читателей и служебные классы эффектов — не часть текста
      clone.querySelectorAll('.cm-anchor').forEach(el => el.replaceWith(...el.childNodes));
      clone.querySelectorAll('.glx-live, .fx-editing, .cm-has').forEach(el => el.classList.remove('glx-live', 'fx-editing', 'cm-has'));
      // сноски: сдвиг картинок (дрожание, старые остатки) не сохраняем
      clone.querySelectorAll('.footnote[data-note], .technique[data-note]').forEach(sp => {
        if (!/translate\(/.test(sp.dataset.note)) return;
        sp.dataset.note = sp.dataset.note.replace(/(<img\b[^>]*?)\s*transform:\s*translate\([^)]*\);?/g, '$1').replace(/ style="\s*"/g, '');
      });
      // дрожание: текущий сдвиг и шлейф — не часть текста
      clone.querySelectorAll('[data-shake]').forEach(el => {
        el.style.transform = '';
        if (window.stripTrail) el.style.textShadow = stripTrail(el.style.textShadow);
        if (!el.getAttribute('style')) el.removeAttribute('style');
      });
      clone.querySelectorAll('.np-blank').forEach(el => { el.classList.remove('np-blank'); if (!el.className) el.removeAttribute('class'); });
      // дрожание каждый кадр двигает слова — в текст это не сохраняем
      clone.querySelectorAll('[data-shake]').forEach(el => { el.style.removeProperty('transform'); });
      if (window.ImageFx) ImageFx.cleanHtml(clone);
      const title = clone.querySelector('.scene-title')?.textContent?.trim() || '';
      const html = clone.innerHTML;
      clone.querySelectorAll('.a-note').forEach(el => el.remove()); // пометки на полях — не текст сцены
      return {
        title,
        html,
        text: clone.innerText.trim()
      };
    });
  }
  // Fallback to data model
  const data = episodes[ep] || [];
  return data.map(s => s.html != null ? { title: s.title || '', html: s.html, text: '' } : ({
    title: s.title || '',
    html: '<h2 class="scene-title">' + (s.title || '') + '</h2>' +
          (s.blocks || []).map(b => '<div class="block ' + (b.type || 'action') + '">' + (b.text || '').replace(/\n/g, '<br>') + '</div>').join(''),
    text: (s.title || '') + '\n\n' + (s.blocks || []).map(b => b.text || '').join('\n\n')
  }));
}

// syncToDoc() живёт в js/store.js
const SHEET_WEBAPP_URL = 'https://script.google.com/macros/s/AKfycbzNP3kUaIbNVtEm8YL9PIekMDe2ATeXtuff66geds6tCDm7hn4Tv_VLO-Yo49qlSitl/exec';

function simpleHash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) - h) + str.charCodeAt(i);
    h |= 0;
  }
  return Math.abs(h).toString(36);
}

function getSceneVersions() {
  try {
    return JSON.parse(safeLS.getItem(VERSIONS_KEY) || '{}');
  } catch(e) { return {}; }
}

function getSceneVersion(sceneIdx) {
  const pages = document.querySelectorAll('.scene-page');
  const page = pages[sceneIdx];
  if (!page) return 'v1';
  // content without the rate button
  const clone = page.cloneNode(true);
  const rate = clone.querySelector('.rate-wrap');
  if (rate) rate.remove();
  const content = clone.innerText.trim();
  const hash = simpleHash(content);
  const key = currentEpisode + '_' + sceneIdx;
  const versions = getSceneVersions();
  if (!versions[key] || versions[key].hash !== hash) {
    const next = (versions[key]?.num || 0) + 1;
    versions[key] = { hash, num: next, updated: new Date().toISOString() };
    try { safeLS.setItem(VERSIONS_KEY, JSON.stringify(versions)); } catch(e) {}
  }
  return 'v' + versions[key].num;
}

function saveRating(stars, comment) {
  const version = getSceneVersion(ratingSceneIdx);
  const entry = {
    token: SHEET_TOKEN,
    ts: new Date().toISOString(),
    reader: getReaderId(),
    version,
    episode: currentEpisode,
    scene: ratingSceneIdx,
    sceneTitle: scenes[ratingSceneIdx]?.title || '',
    stars,
    comment: comment || ''
  };
  let ratings = [];
  try {
    ratings = JSON.parse(safeLS.getItem(RATINGS_KEY) || '[]');
  } catch(e) {}
  ratings.push(entry);
  try { safeLS.setItem(RATINGS_KEY, JSON.stringify(ratings)); } catch(e) {}
  console.log('Rating saved:', entry);

  // на сервер сайта — отсюда оценки видит редактор (панель «Оценки»)
  apiPost({ action: 'rate', key: accessKey(), token: hasToken() ? getToken() : undefined,
    item: { ep: currentEpisode, scene: ratingSceneIdx, sceneTitle: entry.sceneTitle, stars, comment: entry.comment, name: entry.reader, version } })
    .then(r => { if (r && r.ok && window.Ratings) Ratings.added(r.item); }).catch(() => {});
  // Send to Google Sheet if webapp URL is set
  if (SHEET_WEBAPP_URL) {
    fetch(SHEET_WEBAPP_URL, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry)
    }).catch(() => {});
  }
}

// ── Окно оценки ──────────────────────────────────────────
const RATE_WORDS = ['поставьте оценку', 'мимо', 'так себе', 'нормально', 'хорошо', 'зашло'];
// Подсказка в поле комментария под число звёзд: каждый раз, когда меняется число, — случайная из своего набора.
const RATE_HINT_DEFAULT = 'Пара слов о сцене — по желанию';
const RATE_HINTS = [null,
  ['Скукота и вторичность...', 'Впечатление такое, будто это писал уставший кондиционер...', 'Я честно пытался, но...', 'Верните мне эти пять минут...', 'Даже кот вышел из комнаты...', 'Где-то тут потерялся смысл, и я за ним не пошёл...'],
  ['Ну такое...', 'Местами смешно, местами я проверял телефон...', 'Задумка есть, но...', 'Впечатление такое, будто сцену дописывали в маршрутке...', 'Две звезды, и одна из них из жалости...'],
  ['Нормально. Ни холодно, ни жарко...', 'Читать можно, если не ждать чуда...', 'Пару раз хмыкнул. Это уже что-то...', 'Неплохо, но мама говорила, бывает лучше...', 'Средне, зато честно...'],
  ['Хорошо! Особенно момент, где...', 'Улыбался как дурак, пока читал...', 'До шедевра одной шутки не хватило...', 'Перечитал бы. Может, даже вслух...', 'Крепко! Только вот это место...'],
  ['Потрясающе!', 'Это гениально, я плакал и смеялся одновременно...', 'Хочу ещё. Немедленно...', 'Впечатление такое, будто сценарий написал я, только лучше...', 'Пять звёзд, и я бы дал шестую, но её нету...', 'Распечатаю и повешу на холодильник...']
];
let rateHintN = -1;
function setRateHint(n) {
  if (n === rateHintN) return;
  rateHintN = n;
  const box = document.getElementById('rate-comment');
  if (!box) return;
  const pool = RATE_HINTS[n];
  let t = RATE_HINT_DEFAULT;
  if (pool) {
    // не повторять подряд ту же фразу
    const prev = box.dataset.placeholder;
    const opts = pool.filter(x => x !== prev);
    t = opts[Math.floor(Math.random() * opts.length)];
  }
  box.dataset.placeholder = t;
}
const ratePlaque = document.getElementById('rate-plaque');
const starsEl = document.getElementById('stars');
let hoverRating = 0, rateOpener = null;
function paintStars(n, preview) {
  if (!starsEl) return;
  starsEl.querySelectorAll('span').forEach(s => {
    const v = +s.dataset.v;
    s.classList.toggle('is-on', !preview && v <= n);
    s.classList.toggle('is-hover', !!preview && v <= n);
    s.setAttribute('aria-checked', String(v === currentRating));
    s.tabIndex = v === (currentRating || 1) ? 0 : -1;
  });
  setRateHint(n || 0);
  const lab = document.getElementById('rate-label');
  if (lab) { lab.textContent = RATE_WORDS[n] || RATE_WORDS[0]; lab.classList.toggle('is-set', !!n); lab.classList.remove('is-bad'); }
}
function openRate(btn) {
  ratingSceneIdx = parseInt(btn.dataset.scene);
  rateOpener = btn;
  currentRating = 0;
  rateHintN = -1;
  paintStars(0);
  document.getElementById('rate-comment').innerHTML = '';
  const t = document.getElementById('rate-scene');
  if (t) t.textContent = scenes[ratingSceneIdx]?.title || '';
  ratePlaque.querySelector('.rate-done')?.remove();
  ratePlaque.querySelectorAll(':scope > :not(.rate-done)').forEach(n => { n.hidden = false; });
  ratePlaque.style.display = 'block';
  setTimeout(() => starsEl?.querySelector('span[tabindex="0"]')?.focus(), 30);
}
function closeRate() {
  if (ratePlaque.style.display !== 'block') return;
  ratePlaque.style.display = 'none';
  if (rateOpener && rateOpener.isConnected && !rateOpener.disabled) rateOpener.focus();
}
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('.rate-btn');
  if (b) { openRate(b); return; }
  // щелчок мимо окна (по затемнению) — закрыть; вставка ссылки/картинки живёт в своём окне
  if (ratePlaque.style.display === 'block' && !ratePlaque.contains(e.target) && !e.target.closest('#url-plaque')) closeRate();
});
if (starsEl) {
  starsEl.addEventListener('mouseover', e => {
    const s = e.target.closest('span');
    if (!s) return;
    hoverRating = +s.dataset.v;
    paintStars(hoverRating, true);
  });
  starsEl.addEventListener('mouseleave', () => { hoverRating = 0; paintStars(currentRating); });
  starsEl.addEventListener('click', e => {
    const s = e.target.closest('span');
    if (!s) return;
    currentRating = +s.dataset.v;
    paintStars(currentRating);
  });
  starsEl.addEventListener('keydown', e => {
    const k = e.key;
    let v = currentRating || 0;
    if (k === 'ArrowRight' || k === 'ArrowUp') v = Math.min(5, v + 1);
    else if (k === 'ArrowLeft' || k === 'ArrowDown') v = Math.max(1, v - 1);
    else if (/^[1-5]$/.test(k)) v = +k;
    else if (k === ' ' || k === 'Enter') v = +(e.target.dataset.v || v || 1);
    else return;
    e.preventDefault();
    currentRating = v;
    paintStars(v);
    starsEl.querySelector(`span[data-v="${v}"]`)?.focus();
  });
}

document.getElementById('rate-comment')?.addEventListener('input', function() {
  this.style.height = 'auto';
  this.style.height = Math.min(200, this.scrollHeight) + 'px';
});
function insertAtCursor(el, node) {
  el.focus();
  const sel = window.getSelection();
  if (sel.rangeCount && el.contains(sel.anchorNode)) {
    const range = sel.getRangeAt(0);
    range.deleteContents();
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  } else {
    el.appendChild(node);
  }
}

function makeMediaInsert(type, url) {
  const wrap = document.createElement('div');
  wrap.className = 'insert-wrap';
  wrap.contentEditable = 'false';
  wrap.style.cssText = 'position:relative; display:block; width:100%; max-width:100%; margin:0.4rem 0;';

  const del = document.createElement('button');
  del.textContent = '×';
  del.title = 'удалить';
  del.style.cssText = 'position:absolute; top:2px; right:2px; z-index:5; background:#1a1a1e; color:#e66; border:1px solid #533; border-radius:3px; width:18px; height:18px; line-height:16px; font-size:12px; cursor:pointer; padding:0;';
  del.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); wrap.remove(); });

  let media;
  if (type === 'img' || type === 'image') {
    media = document.createElement('img');
    media.src = url;
    media.style.cssText = 'max-width:100%; height:auto; display:block; border-radius:3px;';
    media.draggable = false;
    media.onload = () => {
      const d = media.dataset;
      if (!d.glitch) Object.assign(d, { glitch: '1', gAmt: '20', gShift: '70', gWave: '30', gSlice: '15', gSort: '10', gRot: '5' });
      if (window.ImageFx) ImageFx.sync(media);
    };
  } else if (type === 'yt' || type === 'video' || (url && (url.includes('youtu') || url.includes('vimeo')))) {
    const id = (url.match(/(?:v=|youtu\.be\/)([^&]+)/) || [])[1];
    media = document.createElement('iframe');
    media.src = id ? 'https://www.youtube.com/embed/' + id : url;
    media.style.cssText = 'width:100%; max-width:100%; height:160px; border:none; border-radius:3px; display:block;';
    media.allowFullscreen = true;
  } else if (type === 'song' || type === 'audio') {
    media = document.createElement('audio');
    media.src = url;
    media.controls = true;
    media.style.cssText = 'width:100%; max-width:100%; display:block;';
  } else {
    media = document.createElement('a');
    media.href = url;
    media.textContent = url;
    media.target = '_blank';
    media.style.color = '#d4af37';
  }

  // Resize handle (bottom-right) for images and video
  if (media.tagName === 'IMG' || media.tagName === 'IFRAME') {
    const handle = document.createElement('div');
    handle.style.cssText = 'position:absolute; right:0; bottom:0; width:12px; height:12px; background:#d4af37; cursor:nwse-resize; border-radius:2px; z-index:5;';
    handle.addEventListener('mousedown', e => {
      e.preventDefault(); e.stopPropagation();
      const startX = e.clientX;
      const startW = media.offsetWidth;
      function move(ev) {
        const w = Math.max(60, startW + (ev.clientX - startX));
        media.style.width = w + 'px';
        media.style.maxWidth = '100%';
        if (media.tagName === 'IFRAME') media.style.height = Math.round(w * 0.56) + 'px';
      }
      function up() {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
      }
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    });
    wrap.appendChild(handle);
  }

  wrap.appendChild(media);
  wrap.appendChild(del);
  return wrap;
}
let rateInsertType = null;
document.getElementById('rate-img')?.addEventListener('click', () => { rateInsertType = 'img'; document.getElementById('url-plaque').style.display = 'block'; document.getElementById('url-input').focus(); });
document.getElementById('rate-link')?.addEventListener('click', () => { rateInsertType = 'link'; document.getElementById('url-plaque').style.display = 'block'; document.getElementById('url-input').focus(); });
document.getElementById('rate-yt')?.addEventListener('click', () => { rateInsertType = 'yt'; document.getElementById('url-plaque').style.display = 'block'; document.getElementById('url-input').focus(); });
document.getElementById('url-ok')?.addEventListener('click', async () => {
  if (!rateInsertType) return;
  let url = document.getElementById('url-input').value.trim();
  if (fileMode && selectedFile) {
    url = await new Promise(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(selectedFile);
    });
  }
  if (!url) { document.getElementById('url-plaque').style.display = 'none'; rateInsertType = null; return; }
  const box = document.getElementById('rate-comment');
  const node = makeMediaInsert(rateInsertType, url);
  insertAtCursor(box, node);
  if (rateInsertType === 'img' && typeof adoptImages === 'function') adoptImages(box);
  document.getElementById('url-plaque').style.display = 'none';
  rateInsertType = null;
  fileMode = false;
  selectedFile = null;
});
const rateSend = document.getElementById('rate-send');
if (rateSend) rateSend.addEventListener('click', () => {
  if (!currentRating) {
    const lab = document.getElementById('rate-label');
    if (lab) { lab.textContent = 'сначала звёзды'; lab.classList.add('is-bad'); }
    starsEl?.querySelector('span[tabindex="0"]')?.focus();
    return;
  }
  let hasName = false;
  try { hasName = !!safeLS.getItem('nizkiy-reader-name'); } catch(e) {}
  if (!hasName) {
    const name = document.getElementById('reader-name')?.value.trim() || 'аноним';
    if (name && name.trim()) setReaderName(name);
  }
  saveRating(currentRating, document.getElementById('rate-comment').innerHTML.trim());
  const btn = document.querySelector(`.rate-btn[data-scene="${ratingSceneIdx}"]`);
  if (btn) { btn.textContent = 'спасибо за оценку'; btn.disabled = true; }
  // короткое подтверждение прямо в окне, потом оно закрывается само
  ratePlaque.querySelectorAll(':scope > *').forEach(n => { n.hidden = true; });
  const done = document.createElement('div');
  done.className = 'rate-done';
  done.setAttribute('role', 'status');
  done.innerHTML = '<strong>Спасибо!</strong><span>Оценка отправлена</span>';
  ratePlaque.appendChild(done);
  setTimeout(closeRate, 1300);
});
document.getElementById('rate-close')?.addEventListener('click', e => { e.stopPropagation(); closeRate(); });
document.getElementById('rate-cancel')?.addEventListener('click', e => { e.stopPropagation(); closeRate(); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && ratePlaque.style.display === 'block' && document.getElementById('url-plaque')?.style.display !== 'block') closeRate();
});

// Закладки: js/bookmark.js
document.getElementById('gate-edit-btn')?.addEventListener('click', () => { if (editorMode && window.Gate) Gate.startEdit(); });



const COMMENTS_KEY = scopedKey('nizkiy-porog-comments');
let commentsEnabled = false;
function resetCommentField() {
  const ta = document.getElementById('comment-input');
  if (!ta) return;
  ta.value = '';
  if (ta.isContentEditable) ta.innerHTML = '';
  ta.style.height = '120px';
}
function syncCommentsBtn() {
  const btn = document.getElementById('comments-toggle');
  if (!btn) return;
  btn.classList.toggle('is-on', !!commentsEnabled);
  btn.setAttribute('aria-pressed', String(!!commentsEnabled));
  btn.setAttribute('aria-label', commentsEnabled ? 'комментарии читателей: показаны' : 'комментарии читателей: скрыты');
  btn.dataset.tip = commentsEnabled ? 'скрыть комментарии' : 'показать комментарии';
}
function setTopButtonsVisible() {
  const g = document.getElementById('editor-group');
  if (g) g.style.visibility = 'visible';
}


function getComments() {
  try { return JSON.parse(safeLS.getItem(COMMENTS_KEY) || '[]'); } catch(e) { return []; }
}
function saveComments(list) {
  safeLS.setItem(COMMENTS_KEY, JSON.stringify(list));
}

document.getElementById('comments-toggle')?.addEventListener('click', () => {
  commentsEnabled = !commentsEnabled;
  syncCommentsBtn();
  window.Comments?.setVisible(commentsEnabled);
});

let pendingCommentRange = null;
let savedSelection = null;

document.addEventListener('mouseup', () => {
  if (editorMode) return;
  const sel = window.getSelection();
  if (!sel.rangeCount || sel.isCollapsed) {
    document.getElementById('sel-menu').style.display = 'none';
    return;
  }
  const text = sel.toString().trim();
  if (text.length < 2) return;
  // «коммент» — только к тексту сценария, не к полям ввода и панелям
  const at = sel.getRangeAt(0).commonAncestorContainer;
  const atEl = at.nodeType === 3 ? at.parentElement : at;
  // и к тексту песни (страница песни в музыке)
  const inSong = !!atEl?.closest?.('#music .mu-lyrics .mu-ly-text');
  if (!atEl?.closest?.('#scene-container .scene-page') && !inSong) { document.getElementById('sel-menu').style.display = 'none'; return; }
  savedSelection = sel.getRangeAt(0).cloneRange();
  const cutB = document.querySelector('#sel-menu [data-act="cut"]'); if (cutB) cutB.style.display = inSong ? 'none' : '';
  const rect = savedSelection.getBoundingClientRect();
  const menu = document.getElementById('sel-menu');
  menu.style.display = 'flex';
  menu.style.left = Math.max(10, rect.left) + 'px';
  menu.style.top = (rect.bottom + 6) + 'px';
});

document.getElementById('sel-menu')?.addEventListener('click', e => {
  const btn = e.target.closest('button');
  if (!btn || !savedSelection) return;
  const act = btn.dataset.act;
  const text = savedSelection.toString();
  if (act === 'copy') {
    navigator.clipboard.writeText(text).catch(() => {});
  } else if (act === 'cut') {
    navigator.clipboard.writeText(text).catch(() => {});
    savedSelection.deleteContents();
  } else if (act === 'comment') {
    window.Comments?.startThread(savedSelection.cloneRange());
  }
  document.getElementById('sel-menu').style.display = 'none';
});

document.addEventListener('mousedown', e => {
  if (!e.target.closest('#sel-menu') && !e.target.closest('#comment-input-plaque')) {
    document.getElementById('sel-menu').style.display = 'none';
  }
});


function updateNav() {
  // крайняя сцена: стрелка в эту сторону не нужна — прячем, место сохраняется
  if (prevBtn) { prevBtn.disabled = currentScene <= 0; prevBtn.setAttribute('aria-label', 'предыдущая сцена'); }
  if (nextBtn) { nextBtn.disabled = currentScene >= scenes.length - 1; nextBtn.setAttribute('aria-label', 'следующая сцена'); }
}

// Music player example — can be inserted into scenes later
function createPlayer(src, title = "Трек") {
  return `
  <div class="player">
    <div>${title}</div>
    <audio id="audio-${Math.random().toString(36).slice(2)}" src="${src}"></audio>
    <div class="controls">
      <button type="button">▶</button>
      <input type="range" min="0" max="100" value="0" class="timeline">
      <span class="time">0:00 / 0:00</span>
      <input type="range" min="0" max="1" step="0.01" value="1" class="volume">
    </div>
  </div>`;
}
// Жёлтый плеер. driveId — файл на Google Диске, его грузим только при первом нажатии.
function buildPlayer(src, driveId, name) {
  const p = document.createElement('div');
  p.className = 'player';
  p.contentEditable = 'false';
  const audio = window.NPVol ? NPVol.bind(document.createElement('audio')) : document.createElement('audio');
  audio.preload = 'metadata';
  // имя загруженного файла — для подписи на нижней плашке
  if (name) audio.dataset.name = String(name).replace(/\.[a-z0-9]{2,5}$/i, '');
  if (driveId) audio.dataset.drive = driveId; else if (src) audio.src = src;
  p.innerHTML = '<div class="controls">' +
    '<button type="button" aria-label="играть">▶</button>' +
    '<input type="range" min="0" max="100" value="0" class="timeline" aria-label="перемотка">' +
    '<span class="time">0:00</span>' +
    '<input type="range" min="0" max="1" step="0.01" value="1" class="volume" aria-label="громкость">' +
    '</div>';
  p.prepend(audio);
  return p;
}
window.buildPlayer = buildPlayer;
// плееры (и старые, сохранённые с onclick в разметке) управляются отсюда: встроенные обработчики
// на сайте запрещены (CSP) и снимаются safety.js
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('.player .controls button');
  if (b && !b.closest('[contenteditable="true"] .player:not([contenteditable="false"])')) { e.preventDefault(); window.togglePlay(b); }
});
document.addEventListener('input', e => {
  const t = e.target;
  if (!t.closest || !t.closest('.player')) return;
  if (t.classList.contains('timeline')) window.seek(t);
  else if (t.classList.contains('volume')) window.setVolume(t);
});
document.getElementById('url-plaque')?.addEventListener('click', e => e.stopPropagation());
const fmtTime = s => (isFinite(s) ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') : '0:00');
function playerTick(audio) {
  const player = audio.closest('.player');
  if (!player) return;
  const tl = player.querySelector('.timeline');
  const time = player.querySelector('.time');
  if (tl && audio.duration) tl.value = (audio.currentTime / audio.duration) * 100;
  if (time) time.textContent = audio.duration ? fmtTime(audio.currentTime) + ' / ' + fmtTime(audio.duration) : fmtTime(audio.currentTime);
}
window.togglePlay = async function(btn) {
  const audio = btn.closest('.player').querySelector('audio');
  if (!audio) return;
  if (!audio.getAttribute('src') && audio.dataset.drive) {
    if (btn.dataset.loading) return;
    btn.dataset.loading = '1';
    btn.textContent = '…';
    btn.title = 'загружаю';
    try {
      audio.src = await driveAudioUrl(audio.dataset.drive);
      audio.addEventListener('loadedmetadata', () => playerTick(audio), { once: true });
    } catch (e) {
      btn.textContent = '!';
      btn.title = 'файл не загрузился';
      delete btn.dataset.loading;
      return;
    }
    delete btn.dataset.loading;
    btn.title = '';
  }
  if (!audio.getAttribute('src')) { btn.textContent = '!'; return; }
  if (!audio._wired) {
    audio._wired = true;
    audio.addEventListener('ended', () => { btn.textContent = '▶'; });
    audio.addEventListener('pause', () => { btn.textContent = '▶'; });
    audio.addEventListener('play', () => { btn.textContent = '⏸'; });
  }
  if (audio.paused) {
    // одновременно играет одна песня
    document.querySelectorAll('.player audio').forEach(a => { if (a !== audio && !a.paused) a.pause(); });
    audio.play().catch(() => { btn.textContent = '!'; });
  } else {
    audio.pause();
  }
};
window.seek = function(input) {
  const audio = input.closest('.player').querySelector('audio');
  if (audio && audio.duration) audio.currentTime = (input.value / 100) * audio.duration;
};
window.setVolume = function(input) {
  const audio = input.closest('.player').querySelector('audio');
  if (audio) audio.volume = input.value;
};
setInterval(() => {
  document.querySelectorAll('.player audio').forEach(audio => { if (!audio.paused) playerTick(audio); });
}, 500);

// ── Плавающий проигрыватель ──────────────────────────────
// Песня играет, а её плашку прокрутили или ушли в другую сцену — такая же
// плашка выезжает внизу, в свободном месте. Доиграла — срывается и уезжает вниз.
const Dock = (function () {
  let el = null, audio = null, shown = false, falling = false, raf = 0, hidForShip = false;
  const glyph = a => (a && !a.paused ? '⏸' : '▶');
  function build() {
    if (el) return el;
    el = document.createElement('div');
    el.id = 'np-dock';
    el.className = 'player np-dock';
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', 'играет песня');
    el.hidden = true;
    el.innerHTML = '<div class="np-dock-title"></div><div class="controls">' +
      '<button type="button" class="np-dock-play" aria-label="играть или пауза">▶</button>' +
      '<input type="range" min="0" max="100" value="0" class="timeline" aria-label="перемотка">' +
      '<span class="time">0:00</span>' +
      '<input type="range" min="0" max="1" step="0.01" value="1" class="volume" aria-label="громкость"></div>';
    el.querySelector('.np-dock-play').addEventListener('click', () => {
      if (!audio) return;
      if (audio.paused) {
        document.querySelectorAll('.player audio').forEach(a => { if (a !== audio && !a.paused) a.pause(); });
        audio.play().catch(() => {});
      } else audio.pause();
    });
    el.querySelector('.timeline').addEventListener('input', e => {
      if (audio && audio.duration) audio.currentTime = e.target.value / 100 * audio.duration;
    });
    el.querySelector('.volume').addEventListener('input', e => {
      if (!audio) return;
      audio.volume = e.target.value;
      const v = audio.closest('.player')?.querySelector('.volume');
      if (v) v.value = e.target.value;
    });
    el.addEventListener('animationend', () => {
      if (!falling) return;
      falling = false; shown = false;
      el.classList.remove('is-falling', 'is-shown');
      document.body.classList.remove('np-dock-over-text');
      el.hidden = true;
    });
    document.body.appendChild(el);
    return el;
  }
  function title(a) {
    if (a.dataset.npTitle !== undefined) return a.dataset.npTitle;
    if (a.dataset.name) return a.dataset.name;
    const pl = a.closest('.player');
    const own = pl && [...pl.children].find(n => n.tagName === 'DIV' && !n.classList.contains('controls'));
    let t = own && own.textContent.trim();
    if (!t) {
      const fig = pl && pl.closest('figure');
      t = fig && fig.querySelector('figcaption')?.textContent.trim();
    }
    if (!t) {
      const src = a.getAttribute('src') || '';
      if (src && !src.startsWith('blob:') && !src.startsWith('data:')) {
        try { t = decodeURIComponent(src.split(/[?#]/)[0].split('/').pop()).replace(/\.[a-z0-9]{2,4}$/i, ''); } catch (e) {}
      }
    }
    return t || ''; // без имени — плашка без подписи, как в тексте
  }
  function inlineVisible(a) {
    const pl = a.closest('.player');
    if (!pl || !pl.isConnected) return false;
    const page = pl.closest('.scene-page');
    if (page && !page.classList.contains('current')) return false;
    const r = pl.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  }
  // Свободное место внизу: по центру колонки текста, выше всех закреплённых надписей и кнопок
  function place() {
    const col = document.querySelector('.scene-page.current .scene-inner') || document.getElementById('scene-container');
    const cr = col ? col.getBoundingClientRect() : { left: 0, width: innerWidth };
    const w = el.offsetWidth, h = el.offsetHeight;
    // сначала — пустое поле сбоку от колонки текста; нет места — по центру колонки,
    // а снизу у сцены появляется запас, чтобы текст можно было дочитать над плашкой
    const gl = cr.width ? cr.left : 0, gr = cr.width ? innerWidth - (cr.left + cr.width) : 0;
    let cx, over = false;
    if (gl >= w + 32 && gl >= gr) cx = gl / 2;
    else if (gr >= w + 32) cx = innerWidth - gr / 2;
    else { cx = cr.width ? cr.left + cr.width / 2 : innerWidth / 2; over = true; }
    cx = Math.max(w / 2 + 12, Math.min(innerWidth - w / 2 - 12, cx));
    document.body.classList.toggle('np-dock-over-text', over);
    const left = cx - w / 2, right = cx + w / 2;
    const obstacles = [];
    const scan = (nodes, depth) => {
      for (const n of nodes) {
        if (n === el || n.nodeType !== 1 || n.hidden) continue;
        const cs = getComputedStyle(n);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        if (cs.position === 'fixed' || cs.position === 'sticky') {
          const r = n.getBoundingClientRect();
          // высокие панели (списки, сноски) не считаем: над ними плашку не поднять
          if (r.width && r.height && r.height < innerHeight * 0.4 && r.top > innerHeight * 0.4 && +cs.opacity !== 0) obstacles.push(r);
        } else if (depth < 2) scan(n.children, depth + 1);
      }
    };
    scan(document.body.children, 0);
    let bottom = 16;
    for (let k = 0; k < 6; k++) {
      const top = innerHeight - bottom - h, bot = innerHeight - bottom;
      const hit = obstacles.find(r => r.left < right + 8 && r.right > left - 8 && r.top < bot + 8 && r.bottom > top - 8);
      if (!hit) break;
      bottom = innerHeight - hit.top + 10;
    }
    el.style.left = cx + 'px';
    el.style.bottom = bottom + 'px';
  }
  function sync() {
    if (!el || !audio) return;
    const tl = el.querySelector('.timeline'), time = el.querySelector('.time');
    if (audio.duration) tl.value = audio.currentTime / audio.duration * 100;
    time.textContent = audio.duration ? fmtTime(audio.currentTime) + ' / ' + fmtTime(audio.duration) : fmtTime(audio.currentTime);
    el.querySelector('.np-dock-play').textContent = glyph(audio);
    el.querySelector('.np-dock-play').dataset.state = audio.paused ? 'play' : 'pause';
    el.querySelector('.volume').value = audio.volume;
  }
  function show() {
    build();
    const t = title(audio), tEl = el.querySelector('.np-dock-title');
    tEl.textContent = t;
    tEl.title = t;
    tEl.hidden = !t;
    if (!shown || falling) {
      falling = false;
      el.classList.remove('is-falling');
      el.hidden = false;
      place();
      void el.offsetWidth;
      el.classList.add('is-shown');
      shown = true;
    } else place();
    sync();
  }
  function hide() {
    if (!el || !shown || falling) return;
    shown = false;
    el.classList.remove('is-shown');
    document.body.classList.remove('np-dock-over-text');
    setTimeout(() => { if (!shown && !falling) el.hidden = true; }, 380);
  }
  function fall() {
    if (!el || !shown) return;
    sync();
    falling = true;
    el.classList.add('is-falling');
  }
  // Плашка прячется, только если кораблик сейчас под ней (на узком экране) и им управляют.
  // Раньше она пряталась при любом движении мыши над игрой — и исчезала, пока к ней тянулись нажать паузу.
  let lastRect = null;
  function shipUnderDock() {
    const C = window.Credits;
    if (!C?.shipBusy?.() || !C.shipRect) return false;
    if (el && el.matches(':hover')) return false;
    const d = (shown && el) ? el.getBoundingClientRect() : lastRect;
    if (shown && el) lastRect = d;
    const r = C.shipRect();
    if (!d || !r) return false;
    return r.right > d.left - 12 && r.left < d.right + 12 && r.bottom > d.top - 12;
  }
  function update() {
    if (!audio || falling) return;
    if (!audio.isConnected || audio.ended) { hide(); return; }
    const playing = !audio.paused;
    if (shipUnderDock()) { if (shown) { hide(); hidForShip = true; } } // не закрывать кораблик
    else if (inlineVisible(audio)) { hide(); hidForShip = false; }
    else if (playing || shown || hidForShip) { show(); hidForShip = false; } // на паузе плашка остаётся, чтобы можно было продолжить
    if (shown) sync();
  }
  const soon = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; update(); }); };
  const isSong = a => a && a.tagName === 'AUDIO' && a.closest('.player') && !a.closest('#np-dock');
  document.addEventListener('play', e => {
    if (!isSong(e.target)) return;
    audio = e.target;
    update();
  }, true);
  document.addEventListener('pause', e => { if (e.target === audio) soon(); }, true);
  document.addEventListener('timeupdate', e => { if (e.target === audio && shown) sync(); }, true);
  document.addEventListener('ended', e => { if (e.target === audio) fall(); }, true);
  document.addEventListener('scroll', soon, { capture: true, passive: true });
  window.addEventListener('resize', soon);
  setInterval(() => { if (audio && (!audio.paused || document.body.classList.contains('credits-on'))) update(); }, 400); // смена сцены, панели, кораблик на титрах
  return { update, title, current: () => audio };
})();
// Играющая песня переносится в невидимый держатель до того, как старые сцены
// удалят: перенос в том же шаге браузер не считает удалением, звук не прерывается.
function keepPlayingSong() {
  document.querySelectorAll('#scene-container .player audio').forEach(a => {
    if (a.ended || (a.paused && a !== Dock.current())) return;
    let keep = document.getElementById('np-keep');
    if (!keep) {
      keep = document.createElement('div');
      keep.id = 'np-keep';
      keep.className = 'player';
      keep.hidden = true;
      document.body.appendChild(keep);
    }
    a.dataset.npTitle = Dock.title(a);
    keep.appendChild(a);
  });
}
document.addEventListener('ended', e => {
  const a = e.target;
  if (a.parentElement && a.parentElement.id === 'np-keep') setTimeout(() => a.remove(), 1500);
}, true);
// Одна песня — один звук. Плашка в тексте и нижняя плашка — два вида одного проигрывателя.
// Если в новых сценах есть плашка той же песни, играющий звук переезжает в неё
// (вместо её собственного, пустого), и она сразу показывает время, громкость и паузу.
const songKey = a => (a && (a.dataset.drive || a.getAttribute('src'))) || '';
function rebindSongs() {
  const keep = document.getElementById('np-keep');
  if (!keep) return;
  keep.querySelectorAll('audio').forEach(a => {
    const k = songKey(a);
    if (!k) return;
    const twin = [...document.querySelectorAll('#scene-container .player audio, #note-content .player audio')]
      .find(x => x !== a && songKey(x) === k);
    if (!twin) return;
    twin.replaceWith(a); // перенос в том же шаге — звук не прерывается
    syncPlayerUI(a);
  });
  Dock.update();
}
function syncPlayerUI(a) {
  const pl = a.closest('.player');
  if (!pl || pl.id === 'np-keep' || pl.id === 'np-dock') return;
  const btn = pl.querySelector('.controls button');
  if (btn && !btn.dataset.loading) btn.textContent = a.paused ? '▶' : '⏸';
  const vol = pl.querySelector('.volume');
  if (vol) vol.value = a.volume;
  playerTick(a);
}
// Одновременно звучит что-то одно: включили песню или видео (в тексте, сноске,
// комментарии, внизу) — всё остальное со звуком встаёт на паузу. Беззвучные
// зацикленные видео не в счёт: они не останавливают песню и сами не останавливаются.
const isYT = f => /youtube(-nocookie)?\.com\/embed\//.test(f.src || '');
const isVimeo = f => /player\.vimeo\.com\/video\//.test(f.src || '');
function frameSay(f, msg) { try { f.contentWindow && f.contentWindow.postMessage(JSON.stringify(msg), '*'); } catch (e) {} }
function pauseAllExcept(keep) {
  document.querySelectorAll('audio, video').forEach(o => { if (o !== keep && !o.paused && !o.muted) o.pause(); });
  document.querySelectorAll('iframe').forEach(f => {
    if (f === keep) return;
    if (isYT(f)) frameSay(f, { event: 'command', func: 'pauseVideo', args: '' });
    else if (isVimeo(f)) frameSay(f, { method: 'pause' });
  });
}
document.addEventListener('play', e => {
  const m = e.target;
  if (!(m instanceof HTMLMediaElement) || m.muted) return;
  pauseAllExcept(m);
}, true);
// YouTube и Vimeo: просим сообщать о запуске и принимать паузу
function wireFrame(f) {
  if (!(isYT(f) || isVimeo(f)) || f._npWired) return;
  f._npWired = true;
  if (isYT(f) && !/[?&]enablejsapi=1/.test(f.src)) f.src += (f.src.includes('?') ? '&' : '?') + 'enablejsapi=1';
  const hello = () => {
    if (isYT(f)) frameSay(f, { event: 'listening', id: 'np', channel: 'widget' });
    else frameSay(f, { method: 'addEventListener', value: 'play' });
  };
  f.addEventListener('load', hello);
  hello();
}
window.addEventListener('message', e => {
  const f = [...document.querySelectorAll('iframe')].find(x => x.contentWindow === e.source);
  if (!f) return;
  let d = e.data;
  if (typeof d === 'string') { try { d = JSON.parse(d); } catch (err) { return; } }
  if (!d || typeof d !== 'object') return;
  let state = null;
  if (isYT(f)) {
    if (d.event === 'onStateChange') state = d.info;
    else if (d.event === 'infoDelivery' && d.info && d.info.playerState !== undefined) state = d.info.playerState;
    if (state === null) return;
    const was = f._npState; f._npState = state;
    if (state === 1 && was !== 1) pauseAllExcept(f);
  } else if (isVimeo(f) && d.event === 'play') pauseAllExcept(f);
});
document.querySelectorAll('iframe').forEach(wireFrame);
new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => {
  if (n.nodeType !== 1) return;
  if (n.tagName === 'IFRAME') wireFrame(n); else n.querySelectorAll?.('iframe').forEach(wireFrame);
}))).observe(document.body, { childList: true, subtree: true });
['play', 'pause', 'ended', 'timeupdate', 'volumechange', 'loadedmetadata'].forEach(t =>
  document.addEventListener(t, e => { if (e.target.tagName === 'AUDIO') syncPlayerUI(e.target); }, true));

// ── Перестановка сцен и эпизодов (только в редакторе) ────
// Хватаешь пункт и тянешь; короткий щелчок по-прежнему открывает сцену или эпизод.
function makeSortable(list, itemSel, onDrop) {
  if (!list) return;
  list.addEventListener('pointerdown', e => {
    if (!editorMode || e.button > 0) return;
    const item = e.target.closest(itemSel);
    if (!item || !list.contains(item)) return;
    const y0 = e.clientY;
    let drag = false;
    const move = ev => {
      if (!drag) {
        if (Math.abs(ev.clientY - y0) < 6) return;
        drag = true;
        item.classList.add('is-dragging');
        list.classList.add('is-sorting');
        window.getSelection()?.removeAllRanges();
      }
      ev.preventDefault();
      const others = [...list.querySelectorAll(itemSel)].filter(n => n !== item);
      const after = others.find(n => { const r = n.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; });
      if (after) { if (item.nextElementSibling !== after) after.before(item); }
      else if (others.length && others[others.length - 1].nextElementSibling !== item) others[others.length - 1].after(item);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (!drag) return;
      item.classList.remove('is-dragging');
      list.classList.remove('is-sorting');
      // щелчок, которым закончилось перетаскивание, не должен открыть пункт
      const stop = ev => { ev.stopPropagation(); ev.preventDefault(); };
      list.addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => list.removeEventListener('click', stop, true), 50);
      onDrop(item);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });
}
// Сцены: порядок в списке → порядок страниц и сохранение эпизода
makeSortable(scenesList, '.scene-item', () => {
  const order = [...scenesList.querySelectorAll('.scene-item')].map(n => +n.dataset.idx);
  if (order.every((v, i) => v === i)) return;
  const pages = [...sceneContainer.querySelectorAll(':scope > .scene-page')];
  if (pages.length !== order.length) { populateScenesList(); return; }
  const cur = pages[currentScene];
  order.forEach(i => sceneContainer.appendChild(pages[i]));
  scenes = order.map(i => scenes[i]);
  episodes[currentEpisode] = scenes;
  [...sceneContainer.querySelectorAll(':scope > .scene-page')].forEach((p, i) => {
    p.dataset.idx = i;
    p.querySelectorAll('.rate-btn').forEach(b => { b.dataset.scene = i; });
  });
  showScene(Math.max(0, pages.indexOf(cur) >= 0 ? [...sceneContainer.querySelectorAll(':scope > .scene-page')].indexOf(cur) : 0));
  populateScenesList();
  pushHistory(); // снимок + сохранение эпизода
});
// Эпизоды: порядок хранится вместе с титулом (epOrder)
let epOrderWanted = null;
function applyEpisodeOrder(order) {
  if (Array.isArray(order)) epOrderWanted = order.map(Number);
  const box = document.getElementById('episodes-list');
  if (!box || !epOrderWanted) return;
  epOrderWanted.forEach(n => { const it = box.querySelector('.episode-item[data-ep="' + n + '"]'); if (it) box.appendChild(it); });
  // эпизоды, которых нет в сохранённом порядке (новые), остаются в конце
  [...box.querySelectorAll('.episode-item')].filter(it => !epOrderWanted.includes(+it.dataset.ep)).forEach(it => box.appendChild(it));
}
makeSortable(document.getElementById('episodes-list'), '.episode-item', () => {
  epOrderWanted = [...document.querySelectorAll('#episodes-list .episode-item')].map(n => +n.dataset.ep);
  saveTitle();
});

// ── Эффекты текста: стек ─────────────────────────────────
// У куска текста может быть сразу несколько разных эффектов (одинаковых — нет).
// Они лежат в одной обёртке-span; порядок наложения — data-fx-order.
// Кнопка эффекта на панели: если эффекта ещё нет — добавляет его, если есть —
// открывает его настройки. Настройки применяются сразу, без «применить».
let fxImage = null; // картинки правятся карточкой эффектов (js/notes.js)
let fxRange = null;
let fxHost = null;
let fxOpen = new Set();
const FX_DEFS = {
  scramble: { name: 'Рандомизация', flag: null, fields: [['scramble', 'интенсивность', 0, 100, 30, '%'], ['chance', 'шанс', 0, 100, 40, '%']] },
  glitch: { name: 'Глитч', flag: 'glitch', fields: [['gAmt', 'сила', 0, 100, 40, '%'], ['gShift', 'сдвиг каналов', 0, 100, 83, '%'], ['gWave', 'волна и смаз', 0, 100, 32, '%'], ['gSlice', 'нарезка полос', 0, 100, 20, '%'], ['gSort', 'сортировка', 0, 100, 11, '%'], ['gRot', 'коррапт', 0, 100, 0, '%'], ['gRamp', 'время входа и выхода', 100, 3000, 600, ' мс']] },
  censor: { name: 'Цензура', flag: null, fields: [['censor', 'размер пикселя', 2, 20, 6, ' px']] },
  bloom: { name: 'Бирюза', flag: 'bloom', fields: [['bloomRadius', 'радиус свечения', 1, 30, 8, ' px'], ['bloomInt', 'сила свечения', 0, 100, 60, '%'], ['bloomBright', 'яркость', 0, 100, 70, '%']] },
  amber: { name: 'Жёлтый', flag: 'amber', fields: [['amberRadius', 'радиус свечения', 1, 30, 8, ' px'], ['amberInt', 'сила свечения', 0, 100, 60, '%'], ['amberBright', 'яркость', 0, 100, 70, '%']] },
  shake: { name: 'Дрожание', flag: 'shake', fields: [['shakeAmp', 'амплитуда', 1, 12, 2, ' px'], ['shakeSpeed', 'частота', 1, 20, 8, ''], ['shakeTrail', 'шлейф', 0, 4, 3, ' кадр.']] }
};
const FX_IDS = Object.keys(FX_DEFS);
const FX_HOST_SEL = '.fx-scramble, .fx-glitch, .fx-censor, .fx-bloom, .fx-amber, .fx-shake, [data-scramble], [data-glitch], [data-censor], [data-bloom], [data-amber], [data-shake]';
const fxEsc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function fxPresent(el, id) { return !!(el && el.dataset[id] !== undefined && el.dataset[id] !== ''); }
function fxOrder(el) {
  if (!el) return [];
  const saved = (el.dataset.fxOrder || '').split(',').filter(id => FX_DEFS[id] && fxPresent(el, id));
  FX_IDS.forEach(id => { if (fxPresent(el, id) && !saved.includes(id)) saved.push(id); });
  return saved;
}
// Текст с эффектами под выделением. Выделение часто начинается чуть раньше
// (от начала строки, с края соседней) — тогда ищем обёртку внутри выделения,
// иначе вокруг старой появилась бы новая обёртка с чужими настройками.
// Блок с эффектами может состоять из нескольких обёрток — по одной на строку.
// Они связаны общим data-fx-group и настраиваются вместе.
function fxGroup(el) {
  const g = el && el.dataset.fxGroup;
  if (!g) return el ? [el] : [];
  const all = [...document.querySelectorAll('[data-fx-group="' + g + '"]')];
  return all.length ? all : [el];
}
// Выделение → куски внутри строк (тройной щелчок захватывает и перенос строки:
// без этого эффект обернул бы строку целиком, а не текст в ней)
const FX_LINE_SEL = '.action-line, div.dialogue-line, .name, .scene-title, .scene-label, div.plaque';
function fxSegments(range) {
  const root = range.commonAncestorContainer.nodeType === 3 ? range.commonAncestorContainer.parentElement : range.commonAncestorContainer;
  const inLine = root.closest && root.closest(FX_LINE_SEL);
  if (inLine) return [range];
  const lines = [...root.querySelectorAll(FX_LINE_SEL)].filter(l => range.intersectsNode(l) && !l.parentElement.closest(FX_LINE_SEL));
  if (!lines.length) return [range];
  const out = [];
  lines.forEach(l => {
    const r = document.createRange();
    r.selectNodeContents(l);
    if (l.contains(range.startContainer)) r.setStart(range.startContainer, range.startOffset);
    if (l.contains(range.endContainer)) r.setEnd(range.endContainer, range.endOffset);
    if (r.toString().trim()) out.push(r);
  });
  return out;
}
function fxWrap(range) {
  if (!range.toString().trim()) return null; // пустое выделение — эффекту не на чем держаться
  const segs = fxSegments(range).reverse(); // с конца: правки не сдвигают ещё не обёрнутые куски
  const hosts = [];
  segs.forEach(r => {
    const span = document.createElement('span');
    try {
      span.appendChild(r.extractContents()); r.insertNode(span);
      // кусок целиком — одна реплика/табличка/жирный: эффект кладём внутрь, иначе
      // их собственный цвет перекроет цвет эффекта (бирюза не была видна)
      for (let k = 0; k < 4; k++) {
        const kids = [...span.childNodes].filter(n => n.nodeType === 1 || n.data.trim());
        const only = kids.length === 1 && kids[0].nodeType === 1 ? kids[0] : null;
        if (!only || !only.matches('span.dialogue-line, span.plaque, .plaque:not(div), b, i, s, strong, em')) break;
        span.replaceWith(only);
        while (only.firstChild) span.appendChild(only.firstChild);
        only.appendChild(span);
      }
      hosts.unshift(span);
    } catch (e) { console.error(e); }
  });
  if (hosts.length > 1) {
    const g = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    hosts.forEach(h => { h.dataset.fxGroup = g; });
  }
  return hosts[0] || null;
}
function fxHostFromRange(range) {
  const pick = h => (h && h.tagName !== 'IMG' && !h.classList.contains('insert-wrap') ? h : null);
  const elOf = n => (n && n.nodeType === 3 ? n.parentElement : n);
  // выделение внутри текста с эффектом: если выделена лишь часть (слово в абзаце с глитчем) —
  // это не тот же блок, а новый кусок внутри него со своими эффектами
  const whole = h => {
    if (!h) return null;
    const sel = range.toString().replace(/\s+/g, '');
    const own = fxGroup(h).map(x => x.textContent).join('').replace(/\s+/g, '');
    return sel.length >= own.length * 0.8 ? h : null;
  };
  let h = whole(pick(elOf(range.startContainer)?.closest?.(FX_HOST_SEL)));
  if (h) return h;
  h = whole(pick(elOf(range.commonAncestorContainer)?.closest?.(FX_HOST_SEL)));
  if (h) return h;
  const root = elOf(range.commonAncestorContainer);
  if (!root || !root.querySelectorAll) return null;
  const inside = [...root.querySelectorAll(FX_HOST_SEL)]
    .filter(x => pick(x) && range.intersectsNode(x) && !x.parentElement.closest(FX_HOST_SEL));
  if (inside.length !== 1) return null;
  const sel = range.toString().replace(/\s+/g, ''), own = inside[0].textContent.replace(/\s+/g, '');
  return own.length && own.length >= sel.length * 0.8 ? inside[0] : null;
}
// Видимая часть эффекта по данным из dataset
function fxRender(el, id) {
  const d = el.dataset;
  if (id === 'scramble') el.classList.add('fx-scramble');
  if (id === 'glitch') {
    d.glitchInt = d.gAmt; el.classList.add('fx-glitch');
    if (!window.localGlitchCanvas?.(el) && window.attachLocalGlitch) window.attachLocalGlitch(el, el);
  }
  if (id === 'censor') {
    el.classList.add('fx-censor');
    if (window.censorCanvas?.(el)) window.refreshCensor(el); else window.initCensors?.();
  }
  if (id === 'bloom' || id === 'amber') {
    applyGlow(el, id);
    if (fxPresent(el, 'censor')) setTimeout(() => window.refreshCensor?.(el), 0); // мозаика берёт цвет букв
  }
  if (id === 'shake') { el.classList.add('fx-shake'); el.style.display = 'inline-block'; }
}
// Порядок наложения: слои-холсты (глитч, цензура) встают друг над другом по списку
function fxApplyOrder(el) {
  fxOrder(el).forEach((id, i) => {
    const c = id === 'glitch' ? window.localGlitchCanvas?.(el) : id === 'censor' ? window.censorCanvas?.(el) : null;
    if (c) c.style.zIndex = String(3 + i);
  });
}
// Последние настройки каждого эффекта: новый эффект того же типа начинается с них
const FX_LAST_KEY = 'np-fx-last-text';
function fxLast() { try { return JSON.parse(localStorage.getItem(FX_LAST_KEY) || '{}'); } catch (e) { return {}; } }
function fxRemember(id, k, v) {
  const all = fxLast();
  (all[id] = all[id] || {})[k] = v;
  try { localStorage.setItem(FX_LAST_KEY, JSON.stringify(all)); } catch (e) {}
}
function fxAdd(el, id) {
  const def = FX_DEFS[id], last = fxLast()[id] || {};
  def.fields.forEach(([k, , min, max, dflt]) => {
    if (el.dataset[k] !== undefined) return;
    const v = last[k] !== undefined && !isNaN(+last[k]) ? Math.min(max, Math.max(min, +last[k])) : dflt;
    el.dataset[k] = String(v);
  });
  if (def.flag) el.dataset[def.flag] = '1';
  el.dataset.fxOrder = fxOrder(el).filter(x => x !== id).concat(id).join(',');
  fxRender(el, id);
  fxApplyOrder(el);
  if (typeof startEffects === 'function') startEffects();
}
function fxRemove(el, id) {
  const def = FX_DEFS[id];
  def.fields.forEach(([k]) => delete el.dataset[k]);
  if (def.flag) delete el.dataset[def.flag];
  el.classList.remove('fx-' + id);
  if (id === 'glitch') { delete el.dataset.glitchInt; window.dropLocalGlitch?.(el); }
  if (id === 'censor') window.dropCensor?.(el);
  if (id === 'bloom' || id === 'amber') { el.style.color = ''; el.style.textShadow = ''; const other = id === 'bloom' ? 'amber' : 'bloom'; if (fxPresent(el, other)) applyGlow(el, other); }
  if (id === 'shake') el.style.transform = '';
  if (!fxOrder(el).length) { fxUnwrap(el); return null; }
  if (!fxPresent(el, 'shake') && !fxPresent(el, 'censor')) el.style.display = '';
  fxApplyOrder(el);
  return el;
}
function fxUnwrap(el) {
  window.dropCensor?.(el); window.dropLocalGlitch?.(el);
  el.querySelectorAll('canvas.censor-layer, canvas.local-glitch').forEach(c => c.remove());
  const parent = el.parentNode;
  if (!parent) return;
  while (el.firstChild) parent.insertBefore(el.firstChild, el);
  el.remove();
  parent.normalize?.();
}
let fxSaveT = 0;
function fxSaveSoon() {
  // эффект в тексте у обложки альбома — сохраняет музыка, по событию правки
  const inNote = n => { const e = n && (n.nodeType === 3 ? n.parentElement : n); return e && e.closest ? e.closest('.mu-lb-note') : null; };
  const note = inNote(fxHost) || inNote(fxRange && fxRange.commonAncestorContainer);
  if (note) { clearTimeout(fxSaveT); fxSaveT = setTimeout(() => note.dispatchEvent(new Event('input', { bubbles: true })), 200); return; }
  // эффект в окне письма (сноска, комментарий) — это правка того текста, а не титула и не сцены
  const fn = fxHost && fxHost.closest && fxHost.closest('#fn-editor');
  if (fn) { clearTimeout(fxSaveT); fxSaveT = setTimeout(() => fn.dispatchEvent(new Event('input', { bubbles: true })), 200); return; }
  clearTimeout(fxSaveT); fxSaveT = setTimeout(() => { saveTitle(); window.markEffectSpans?.(); }, 400);
}

function openFxPanel(host, focusId) {
  const panel = document.getElementById('fx-panel');
  if (!panel || !host) return;
  if (fxHost !== host && !fxGroup(fxHost).includes(host)) fxOpen = new Set();
  fxHost = host;
  if (focusId) fxOpen = new Set([focusId]);
  renderFxStack(focusId);
  if (panel.hidden) { panel.hidden = false; void panel.offsetWidth; }
  panel.classList.add('open');
  fxGroup(host).forEach(h => h.classList.add('fx-editing'));
}
function closeFxPanel() {
  const panel = document.getElementById('fx-panel');
  document.querySelectorAll('.fx-editing').forEach(n => n.classList.remove('fx-editing'));
  fxHost = null; fxRange = null;
  if (panel && !panel.hidden) {
    panel.classList.remove('open');
    setTimeout(() => { if (!panel.classList.contains('open')) panel.hidden = true; }, 320);
  }
  setTopButtonsVisible(true);
  window.markEffectSpans?.();
}
const FX_GRIP = '<svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="3" r="1.3"/><circle cx="7" cy="3" r="1.3"/><circle cx="3" cy="8" r="1.3"/><circle cx="7" cy="8" r="1.3"/><circle cx="3" cy="13" r="1.3"/><circle cx="7" cy="13" r="1.3"/></svg>';
const FX_CHEV = '<svg class="fxs-chev" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 2l4 3-4 3"/></svg>';
function renderFxStack(scrollTo) {
  const box = document.getElementById('fx-stack');
  if (!box) return;
  const el = fxHost;
  if (!el || !el.isConnected) { closeFxPanel(); return; }
  const text = fxGroup(el).map(h => h.textContent || '').join(' ').replace(/\s+/g, ' ').trim();
  document.getElementById('fxs-target').textContent = '«' + (text.length > 60 ? text.slice(0, 58) + '…' : text) + '»';
  const order = fxOrder(el);
  box.innerHTML = order.map(id => {
    const def = FX_DEFS[id], open = fxOpen.has(id);
    return '<section class="fxs-item' + (open ? ' is-open' : '') + '" data-id="' + id + '">' +
      '<div class="fxs-head">' +
        '<button type="button" class="fxs-grip" aria-label="переместить «' + def.name + '»: стрелки вверх и вниз" title="перетащите, чтобы изменить порядок">' + FX_GRIP + '</button>' +
        '<button type="button" class="fxs-toggle" aria-expanded="' + open + '">' + FX_CHEV + '<span>' + def.name + '</span></button>' +
        '<button type="button" class="np-icon fxs-del" aria-label="убрать эффект «' + def.name + '»" title="убрать">×</button>' +
      '</div>' +
      '<div class="fxs-body fx-fields"' + (open ? '' : ' hidden') + '>' +
        def.fields.map(([k, label, min, max, dflt, unit]) => {
          const v = el.dataset[k] ?? dflt;
          return '<label class="fx-field"><span>' + label + '</span><output>' + fxEsc(v) + unit + '</output>' +
            '<input type="range" min="' + min + '" max="' + max + '" value="' + fxEsc(v) + '" data-k="' + k + '" data-unit="' + unit + '"></label>';
        }).join('') +
      '</div></section>';
  }).join('');
  document.getElementById('fxs-hint').hidden = order.length < 2;
  const missing = FX_IDS.filter(id => !order.includes(id));
  const add = document.getElementById('fx-add'), menu = document.getElementById('fx-add-menu');
  add.disabled = !missing.length;
  add.textContent = missing.length ? '+ добавить эффект' : 'все эффекты уже добавлены';
  add.setAttribute('aria-expanded', 'false');
  menu.hidden = true;
  menu.innerHTML = missing.map(id => '<button type="button" role="menuitem" data-add="' + id + '">' + FX_DEFS[id].name + '</button>').join('');
  if (scrollTo) box.querySelector('[data-id="' + scrollTo + '"]')?.scrollIntoView({ block: 'nearest' });
}
// события панели — один раз, делегированием
(function () {
  const panel = document.getElementById('fx-panel');
  const box = document.getElementById('fx-stack');
  if (!panel || !box) return;
  document.getElementById('fx-close').addEventListener('click', e => { e.preventDefault(); closeFxPanel(); });
  box.addEventListener('click', e => {
    const item = e.target.closest('.fxs-item');
    if (!item || !fxHost) return;
    const id = item.dataset.id;
    if (e.target.closest('.fxs-del')) {
      let host = null;
      fxGroup(fxHost).forEach(h => { const left = fxRemove(h, id); if (left) host = host || left; });
      fxOpen.delete(id);
      fxSaveSoon();
      if (!host) { fxHost = null; closeFxPanel(); } else renderFxStack();
      return;
    }
    if (e.target.closest('.fxs-toggle')) {
      const open = !item.classList.contains('is-open');
      open ? fxOpen.add(id) : fxOpen.delete(id);
      item.classList.toggle('is-open', open);
      item.querySelector('.fxs-toggle').setAttribute('aria-expanded', open);
      item.querySelector('.fxs-body').hidden = !open;
    }
  });
  box.addEventListener('input', e => {
    const inp = e.target.closest('input[type=range]');
    const item = e.target.closest('.fxs-item');
    if (!inp || !item || !fxHost) return;
    const group = fxGroup(fxHost);
    group.forEach(h => { h.dataset[inp.dataset.k] = inp.value; });
    fxRemember(item.dataset.id, inp.dataset.k, inp.value);
    inp.parentElement.querySelector('output').textContent = inp.value + inp.dataset.unit;
    group.forEach(h => { fxRender(h, item.dataset.id); fxApplyOrder(h); });
    fxSaveSoon();
  });
  const add = document.getElementById('fx-add'), menu = document.getElementById('fx-add-menu');
  add.addEventListener('click', () => {
    menu.hidden = !menu.hidden;
    add.setAttribute('aria-expanded', String(!menu.hidden));
    if (!menu.hidden) menu.querySelector('button')?.focus();
  });
  menu.addEventListener('click', e => {
    const b = e.target.closest('[data-add]');
    if (!b || !fxHost) return;
    fxGroup(fxHost).forEach(h => fxAdd(h, b.dataset.add));
    fxOpen.add(b.dataset.add);
    fxSaveSoon();
    renderFxStack(b.dataset.add);
  });
  document.addEventListener('click', e => {
    if (!menu.hidden && !e.target.closest('.fxs-add')) { menu.hidden = true; add.setAttribute('aria-expanded', 'false'); }
  });
  // перестановка: тянуть за точки (мышь, перо, палец) или стрелками с клавиатуры
  function commitOrder() {
    if (!fxHost) return;
    const order = [...box.querySelectorAll('.fxs-item')].map(n => n.dataset.id).join(',');
    fxGroup(fxHost).forEach(h => { h.dataset.fxOrder = order; fxApplyOrder(h); });
    fxSaveSoon();
  }
  box.addEventListener('pointerdown', e => {
    const grip = e.target.closest('.fxs-grip');
    if (!grip || e.button > 0) return;
    e.preventDefault();
    const item = grip.closest('.fxs-item');
    item.classList.add('is-dragging');
    box.classList.add('is-sorting');
    const move = ev => {
      const others = [...box.querySelectorAll('.fxs-item:not(.is-dragging)')];
      const after = others.find(n => { const r = n.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; });
      if (after) { if (item.nextElementSibling !== after) box.insertBefore(item, after); }
      else if (box.lastElementChild !== item) box.appendChild(item);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      item.classList.remove('is-dragging');
      box.classList.remove('is-sorting');
      commitOrder();
    };
    // слушаем окно: карточка переезжает в списке, и захват указателя на ней теряется
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });
  box.addEventListener('keydown', e => {
    const grip = e.target.closest('.fxs-grip');
    if (!grip || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault(); e.stopPropagation();
    const item = grip.closest('.fxs-item');
    if (e.key === 'ArrowUp' && item.previousElementSibling) box.insertBefore(item, item.previousElementSibling);
    else if (e.key === 'ArrowDown' && item.nextElementSibling) box.insertBefore(item.nextElementSibling, item);
    else return;
    grip.focus();
    commitOrder();
  });
})();

// кнопки эффектов на панели форматирования
document.querySelectorAll('#toolbar [data-fx]').forEach(btn => {
  btn.addEventListener('mousedown', e => {
    e.preventDefault();
    const sel = window.getSelection();
    if (sel.rangeCount && !sel.isCollapsed) fxRange = sel.getRangeAt(0).cloneRange();
  });
  btn.addEventListener('click', () => {
    const sel = window.getSelection();
    if (sel.rangeCount && !sel.isCollapsed) fxRange = sel.getRangeAt(0).cloneRange();
    if (!fxRange || fxRange.collapsed) return;
    const id = btn.dataset.fx;
    let host = fxHostFromRange(fxRange);
    if (!host) host = fxWrap(fxRange);
    if (!host) return;
    if (!fxPresent(host, id)) { fxGroup(host).forEach(h => fxAdd(h, id)); fxSaveSoon(); }
    sel.removeAllRanges();
    hideToolbar();
    openFxPanel(host, id);
  });
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !document.getElementById('fx-panel')?.hidden) closeFxPanel();
});
// подсветить на панели форматирования эффекты, которые уже есть у выделенного текста
window.fxApplyOrder = fxApplyOrder;
// Alt+щелчок в редакторе снимает все эффекты блока (со слоями, во всех его строках)
window.fxUnwrapAll = el => { fxGroup(el).forEach(fxUnwrap); fxSaveSoon(); };
function markToolbarFx() {
  const sel = window.getSelection();
  const host = sel && sel.rangeCount ? fxHostFromRange(sel.getRangeAt(0)) : null;
  document.querySelectorAll('#toolbar [data-fx]').forEach(b => {
    const on = fxPresent(host, b.dataset.fx);
    b.classList.toggle('is-on', on);
    b.setAttribute('aria-pressed', String(on));
  });
}



// Пустые строки между абзацами — вдвое ниже обычной: в тексте сцены, в сносках
// (чтение и правка) и в комментариях. Как только в строке появляется текст, пометка снимается.
(function () {
  const HOSTS = ['#scene-container', '#note-content', '#fn-editor', '#comment-input', '#comment-text'];
  const PARENTS = '.block, .scene-inner, .note-body, #comment-input, #comment-text';
  const RICH = 'img, figure, .player, iframe, video, audio, .insert-wrap, .footnote, .technique, hr';
  function mark(root) {
    root.querySelectorAll('div, p').forEach(el => {
      if (!el.parentElement || !el.parentElement.matches(PARENTS) || el.matches('.rate-wrap, .block, .scene-inner')) return;
      const blank = !el.textContent.replace(/[\s\u200b]+/g, '') && !el.querySelector(RICH);
      if (el.classList.contains('np-blank') !== blank) el.classList.toggle('np-blank', blank);
    });
  }
  HOSTS.forEach(sel => {
    const box = document.querySelector(sel);
    if (!box) return;
    let pending;
    new MutationObserver((list) => {
      for (const m of list) {
        const root = sel === '#scene-container' ? ((m.target.nodeType === 3 ? m.target.parentElement : m.target)?.closest?.('.scene-page') || box) : box;
        pending = pending === undefined || pending === root ? root : box;
      }
      requestAnimationFrame(() => { if (pending !== undefined) { const r = pending; pending = undefined; mark(r); } });
    }).observe(box, { childList: true, subtree: true, characterData: true });
    mark(box);
  });
})();

// ── Подсказки редактора ──────────────────────────────────
(function () {
  const box = document.getElementById('help-plaque');
  const btn = document.getElementById('help-btn');
  if (!box || !btn) return;
  const open = () => { window.getSelection().removeAllRanges(); hideToolbar(); box.hidden = false; btn.setAttribute('aria-expanded', 'true'); document.getElementById('help-close')?.focus(); };
  const close = () => { if (box.hidden) return; box.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
  btn.addEventListener('click', () => (box.hidden ? open() : close()));
  document.getElementById('help-close')?.addEventListener('click', () => { close(); btn.focus(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  document.addEventListener('mousedown', e => { if (!box.hidden && !box.contains(e.target) && e.target !== btn) close(); });
})();
