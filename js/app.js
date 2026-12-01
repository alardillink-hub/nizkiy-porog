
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
  loadEpisode(2);
});

// If title already hidden (refresh / hash), still load
if (titleScreen.classList.contains('hidden')) {
  loadEpisode(2);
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



const TITLE_KEY = 'nizkiy-title-html';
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
    clone.querySelectorAll('.local-glitch, canvas, .censor-layer').forEach(c => c.remove());
    clone.removeAttribute('contenteditable');
    return { text: (el.textContent || el.value || '').trim(), x: o.x, y: o.y, html: clone.innerHTML };
  };
  return {
    h1: pack(p.h1),
    sub: pack(p.sub),
    name: pack(p.name),
    btn: pack(p.btn)
  };
}
function applyTitleData(data) {
  if (!data) return;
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
  if (window.restoreScrambles) window.restoreScrambles();
  safeLS.setItem(TITLE_KEY, JSON.stringify(collectTitle()));
  store.ls.set('np-title-dirty', '1');
  if (editorMode) scheduleSave();
}
function loadTitle() {
  const show = () => document.documentElement.classList.add('title-ready');
  remoteTitle()
    .then(t => t || fetch('title.json?t=' + Date.now()).then(r => r.ok ? r.json() : null))
    .then(data => {
      if (data && data.h1) applyTitleData(data);
      show();
      if (window.rehydrateEffects) rehydrateEffects();
    })
    .catch(() => show());
}
function pushTitleToSite() {
  if (store.ls.get('np-title-dirty') === '1') flushSave();
}
function publishTitle() {
  saveTitle();
  flushSave();
}
window.publishTitle = publishTitle;
function rehydrateEffects() {
  document.querySelectorAll('img[data-bloom]').forEach(img => {
    const r = img.dataset.bloomRadius || 8, glow = (img.dataset.bloomInt || 60) / 100, bright = img.dataset.bloomBright || 70;
    img.style.filter = 'drop-shadow(0 0 ' + r + 'px rgba(60,220,210,' + glow + ')) brightness(' + (1 + bright/200) + ') saturate(1.3)';
  });
  document.querySelectorAll('img[data-censor]').forEach(img => {
    img.style.filter = 'blur(' + (parseInt(img.dataset.censor) / 2) + 'px)';
  });
  document.querySelectorAll('[data-bloom]').forEach(el => {
    if (el.tagName === 'IMG') return;
    const radius = el.dataset.bloomRadius || 8;
    const intensity = el.dataset.bloomInt || 60;
    const bright = el.dataset.bloomBright || 70;
    const b = bright / 100, glow = intensity / 100, r = radius;
    el.classList.add('fx-bloom');
    el.style.color = 'rgb(' + Math.round(40+80*b) + ',' + Math.round(180+60*b) + ',' + Math.round(170+70*b) + ')';
    el.style.textShadow = '0 0 ' + r + 'px rgba(60,220,210,' + glow + '), 0 0 ' + (r*2) + 'px rgba(40,180,190,' + (glow*0.6) + ')';
  });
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
  prev.forEach((html, i) => { if (pages[i]) pages[i].innerHTML = html; });
  saveState();
  updateUndoUI();
}

function applyFormat(cmd) {
  const sel = window.getSelection();
  if (!sel.rangeCount || sel.isCollapsed) return;
  const range = sel.getRangeAt(0).cloneRange();
  pushHistory();

  const getCommonAncestor = () => {
    let node = range.commonAncestorContainer;
    return node.nodeType === 3 ? node.parentElement : node;
  };

  const findAncestor = (selector) => {
    let el = getCommonAncestor();
    while (el && el !== document.body) {
      if (el.matches && el.matches(selector)) return el;
      el = el.parentElement;
    }
    return null;
  };

  const unwrap = (el) => {
    const parent = el.parentNode;
    while (el.firstChild) parent.insertBefore(el.firstChild, el);
    parent.removeChild(el);
  };

  const wrap = (tag, className) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    try {
      el.appendChild(range.extractContents());
      range.insertNode(el);
    } catch (e) {
      const frag = range.extractContents();
      el.appendChild(frag);
      range.insertNode(el);
    }
    sel.removeAllRanges();
    const newRange = document.createRange();
    newRange.selectNodeContents(el);
    sel.addRange(newRange);
  };

  // Conflicts: dialogue and scene-title are mutually exclusive
  // plaque is exclusive with both
  const dialogue = findAncestor('.dialogue-line');
  const title = findAncestor('.scene-title, h2.scene-title');
  const plaque = findAncestor('.plaque');
  const footnote = findAncestor('.footnote');
  const strong = findAncestor('strong');
  const em = findAncestor('em');

  if (cmd === 'plain') {
    const text = range.toString();
    const wrappers = [dialogue, title, plaque, footnote, strong, em].filter(Boolean);
    const covered = wrappers.filter(el => el.textContent === text);
    if (covered.length) {
      covered.forEach(el => { if (el.isConnected) unwrap(el); });
    } else {
      range.deleteContents();
      const node = document.createTextNode(text);
      range.insertNode(node);
      const wrap = node.parentElement && node.parentElement.closest('.dialogue-line, .scene-title, .plaque, .footnote, strong, em');
      if (wrap && wrap.contains(node)) wrap.parentNode.insertBefore(node, wrap.nextSibling);
    }
  } else if (cmd === 'bold') {
    if (strong) unwrap(strong);
    else wrap('strong');
  } else if (cmd === 'italic') {
    if (em) unwrap(em);
    else wrap('em');
  } else if (cmd === 'dialogue') {
    if (dialogue) {
      unwrap(dialogue);
    } else {
      if (title) unwrap(title);
      if (plaque) unwrap(plaque);
      wrap('span', 'dialogue-line');
    }
  } else if (cmd === 'scene-title') {
    if (title) {
      unwrap(title);
    } else {
      if (dialogue) unwrap(dialogue);
      if (plaque) unwrap(plaque);
      wrap('h2', 'scene-title');
    }
  } else if (cmd === 'plaque') {
    if (plaque) {
      unwrap(plaque);
    } else {
      const text = range.toString();
      range.deleteContents();
      const div = document.createElement('div');
      div.className = 'plaque';
      div.textContent = text || ' ';
      range.insertNode(div);
    }
  } else if (cmd === 'footnote') {
    toolbar.style.display = 'none';
    if (window.Notes) Notes.openCreate(range);
    return;
  }

  toolbar.style.display = 'none';
  saveState();
}

const editorClose = document.getElementById('editor-close');
const undoBar = document.getElementById('undo-bar');
const undoBtn = document.getElementById('undo-btn');

function updateUndoUI() {
  const count = Math.max(0, undoStack.length - 1);
  undoBtn.textContent = `Ctrl+Z (${count})`;
  undoBtn.disabled = count === 0;
  undoBar.style.display = editorMode ? 'block' : 'none';
}

function exitEditor() {
  if (window.Notes && !Notes.closeEditor(false)) return;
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
}

function enterEditor() {
  editorMode = true;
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
  document.querySelectorAll('#title-screen h1, #title-screen .sub, #title-screen #reader-name, #title-screen #enter-btn').forEach(el => {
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
  document.querySelectorAll('#title-screen .t-selected').forEach(n => n.classList.remove('t-selected'));
  titleSelected = el;
  if (el) {
    el.classList.add('t-selected');
    updateAlignGuides();
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
  }
}
document.addEventListener('click', e => {
  if (!editorMode) return;
  const block = e.target.closest('#title-screen h1, #title-screen .sub, #title-screen #reader-name, #title-screen #enter-btn');
  if (block && e.target.closest('#title-screen')) selectTitleBlock(block);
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
  btn.style.textTransform = 'none';
  function sync() {
    const isLight = document.documentElement.dataset.theme === 'light';
    btn.textContent = isLight ? 'тёмная' : 'светлая';
    btn.title = isLight ? 'включить тёмную' : 'включить светлую';
    btn.style.color = isLight ? '#3a3834' : '#ccc';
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
  const textOnly = !!fxImage;
  tb.querySelectorAll('[data-for="text"], [data-cmd], .tb-sep').forEach(el => { el.style.display = textOnly ? 'none' : ''; });
  tb.style.display = 'flex';
  const w = tb.offsetWidth || 200;
  const h = tb.offsetHeight || 40;
  let left = anchorRect.left;
  let top = anchorRect.top - h - 8;
  if (top < 8) top = anchorRect.bottom + 8;
  left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
  top = Math.max(8, Math.min(top, window.innerHeight - h - 8));
  tb.style.left = left + 'px';
  tb.style.top = top + 'px';
}
function hideToolbar() {
  const tb = document.getElementById('toolbar');
  if (tb) tb.style.display = 'none';
  const im = document.getElementById('insert-menu');
  if (im) im.style.display = 'none';
}
document.addEventListener('selectionchange', () => {
  if (fxImage) return;
  if (window._caretMeasureAt && performance.now() - window._caretMeasureAt < 150) return;
  if (!editorMode) { hideToolbar(); return; }
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || sel.isCollapsed) hideToolbar();
});
document.addEventListener('mouseup', () => {
  if (!editorMode) { if (!fxImage) hideToolbar(); return; }
  setTimeout(() => {
    if (fxImage) return;
    if (!editorMode) { hideToolbar(); return; }
    const sel = window.getSelection();
    const toolbar = document.getElementById('toolbar');
    const insertMenu = document.getElementById('insert-menu');
    if (!sel.rangeCount) { toolbar.style.display = 'none'; if (insertMenu) insertMenu.style.display = 'none'; return; }
    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    const where = range.commonAncestorContainer;
    const host = (where.nodeType === 3 ? where.parentElement : where);
    if (!host || !host.closest('#scene-container, #title-screen')) {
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
          const k = Math.min(960 / img.width, 960 / img.height, 1);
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
    put(buildPlayer(pendingInsert.drive ? '' : url, pendingInsert.drive));
  } else if (type === 'image') {
    put(makeMediaInsert('image', url));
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

document.addEventListener('input', e => {
  if (!editorMode) return;
  if (e.target.closest('.scene-page')) {
    clearTimeout(window._saveTimer);
    window._saveTimer = setTimeout(() => {
      pushHistory();
    }, 800);
  }
});

document.getElementById('add-episode')?.addEventListener('click', () => {
  const num = document.querySelectorAll('.episode-item').length + 1;
  const title = 'Эпизод ' + num;
  const list = document.getElementById('episodes-list');
  const item = document.createElement('div');
  item.className = 'episode-item';
  item.dataset.ep = num;
  item.innerHTML = `<strong>${title}</strong><small>Новый</small>`;
  item.addEventListener('click', () => {
    document.querySelectorAll('.episode-item').forEach(i => i.classList.remove('active'));
    item.classList.add('active');
    menu.classList.remove('open'); layoutSidePanels();
    loadEpisode(num);
  });
  list.appendChild(item);
  episodes[num] = [];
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
  scenes.splice(at, 0, { title: 'НОВАЯ СЦЕНА', html: '<div class="scene-inner"><h2 class="scene-title">НОВАЯ СЦЕНА</h2><div class="block"><div class="action-line">Текст сцены.</div></div></div>' });
  episodes[currentEpisode] = scenes;
  renderScenes();
  populateScenesList();
  document.querySelectorAll('.scene-page').forEach(p => { p.contentEditable = 'true'; p.spellcheck = false; });
  saveState();
  showScene(at, 'next');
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

function populateScenesList() {
  scenesList.innerHTML = '';
  scenes.forEach((scene, idx) => {
    const item = document.createElement('div');
    item.className = 'scene-item' + (idx === currentScene ? ' active' : '');
    item.textContent = scene.title.length > 48 ? scene.title.slice(0, 46) + '…' : scene.title;
    item.title = scene.title;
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
  document.querySelectorAll('.episode-item').forEach(i => i.classList.remove('active'));
  el.classList.add('active');
  menu.classList.remove('open'); layoutSidePanels();
  loadEpisode(ep).then(() => {
    if (scenesPanel.classList.contains('open')) populateScenesList();
  });
});

async function loadEpisode(ep) {
  currentEpisode = ep;
  currentScene = 0;
  // текст с сервера (или черновик редактора); scenes.json — запасной вариант
  const picked = await pickEpisodeData(ep);
  if (ep !== currentEpisode) return; // пока ждали сервер, переключили эпизод
  if (picked) {
    episodes[ep] = picked.map(s => ({ title: s.title, html: s.html }));
  } else if (ep === 2 && !episodes[2]) {
    try {
      const res = await fetch('data/scenes.json');
      episodes[2] = await res.json();
    } catch(e) {
      episodes[2] = [];
    }
  }
  scenes = episodes[ep] || [];
  renderScenes();
  populateScenesList();
  rehydrateEffects();
  if (editorMode) {
    document.querySelectorAll('.scene-page').forEach(p => {
      p.contentEditable = 'true';
      p.spellcheck = false;
    });
  }
  setTimeout(restoreBookmark, 300);
  setTimeout(restoreFromHash, 400);
}

// Эпизоды, которые есть на сервере, но не в стандартном меню (добавлены кнопкой «+ эпизод»).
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
      item.innerHTML = '<strong></strong><small>Новый</small>';
      box.appendChild(item);
    }
    if (r && r.name) item.querySelector('strong').textContent = r.name;
  });
});

function renderScenes() {
  sceneContainer.innerHTML = '';
  scenes.forEach((scene, idx) => {
    const page = document.createElement('div');
    page.className = 'scene-page' + (idx === 0 ? ' current' : ' next');
    page.dataset.idx = idx;
    const rate = `<div class="rate-wrap" style="margin-top:3rem; text-align:center;">
        <button class="rate-btn" data-scene="${idx}" style="background:transparent; border:1px solid #444; color:#aaa; padding:0.6rem 1.4rem; font-family:inherit; cursor:pointer; border-radius:4px; letter-spacing:0.05em;">оценить</button>
      </div>`;
    if (scene.html != null) {
      page.innerHTML = scene.html;
      page.querySelectorAll('.rate-wrap, .bookmark-ribbon, .local-glitch, canvas').forEach(el => el.remove());
      let inner = page.querySelector(':scope > .scene-inner');
      if (!inner) {
        inner = document.createElement('div');
        inner.className = 'scene-inner';
        while (page.firstChild) inner.appendChild(page.firstChild);
        page.appendChild(inner);
      }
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
  pages.forEach(p => p.className = 'scene-page');
  pages[idx].classList.add('current');
  if (idx > 0) pages[idx - 1].classList.add('prev');
  if (idx < pages.length - 1) pages[idx + 1].classList.add('next');
  currentScene = idx;
  pages[idx].scrollTop = 0;
  updateNav();
  if (scenesPanel.classList.contains('open')) populateScenesList();
}

if (prevBtn) prevBtn.addEventListener('click', () => showScene(currentScene - 1, 'prev'));
if (nextBtn) nextBtn.addEventListener('click', () => showScene(currentScene + 1, 'next'));

document.addEventListener('keydown', e => {
  if (editorMode && (e.ctrlKey || e.metaKey) && e.key === 'z') {
    e.preventDefault();
    undo();
    return;
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowRight') nextBtn.click();
  if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') prevBtn.click();
  if (e.key === 'Escape') {
    toolbar.style.display = 'none';
    closeNote();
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
    if (window._commentWasOpen) document.getElementById('comment-input-plaque').style.display = 'block';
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
const RATINGS_KEY = 'nizkiy-porog-ratings';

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

const VERSIONS_KEY = 'nizkiy-porog-versions';
const SHEET_TOKEN = 'np-7k3m9x2q';

const SITE_VERSION = 'v20261130-0626'; // обновляется при синхронизации

function serializeEpisode(ep) {
  // Prefer live DOM for the currently loaded episode
  if (ep === currentEpisode) {
    const pages = [...document.querySelectorAll('.scene-page')];
    return pages.map(page => {
      const clone = page.cloneNode(true);
      clone.querySelectorAll('.rate-wrap, .bookmark-ribbon, .local-glitch, canvas').forEach(el => el.remove());
      const title = clone.querySelector('.scene-title')?.textContent?.trim() || '';
      return {
        title,
        html: clone.innerHTML,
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

document.addEventListener('click', e => {
  if (e.target.classList.contains('rate-btn')) {
    ratingSceneIdx = parseInt(e.target.dataset.scene);
    currentRating = 0;
    document.getElementById('stars').querySelectorAll('span').forEach(s => s.style.color = '#444');
    document.getElementById('rate-comment').innerHTML = '';
    document.getElementById('rate-plaque').style.display = 'block';
  }
});

const starsEl = document.getElementById('stars');
let hoverRating = 0;
function paintStars(n, solid) {
  if (!starsEl) return;
  starsEl.querySelectorAll('span').forEach(s => {
    const v = parseInt(s.dataset.v);
    if (v <= n) {
      s.style.color = solid ? '#d4af37' : 'rgba(212,175,55,0.45)';
    } else {
      s.style.color = '#444';
    }
  });
}
if (starsEl) {
  starsEl.addEventListener('mouseover', e => {
    const s = e.target.closest('span');
    if (!s) return;
    hoverRating = parseInt(s.dataset.v);
    paintStars(hoverRating, false);
  });
  starsEl.addEventListener('mouseleave', () => {
    hoverRating = 0;
    paintStars(currentRating, true);
  });
  starsEl.addEventListener('click', e => {
    const s = e.target.closest('span');
    if (!s) return;
    currentRating = parseInt(s.dataset.v);
    paintStars(currentRating, true);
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
  document.getElementById('url-plaque').style.display = 'none';
  rateInsertType = null;
  fileMode = false;
  selectedFile = null;
});
const rateSend = document.getElementById('rate-send');
if (rateSend) rateSend.addEventListener('click', () => {
  if (!currentRating) {
    const warn = document.getElementById('rate-warn') || document.createElement('div');
    warn.id = 'rate-warn';
    warn.textContent = 'а оценить?';
    warn.style.cssText = 'color:#d4af37; font-size:0.85rem; margin-top:0.4rem;';
    if (!document.getElementById('rate-warn')) document.getElementById('rate-plaque').appendChild(warn);
    return;
  }
  document.getElementById('rate-warn')?.remove();
  let hasName = false;
  try { hasName = !!safeLS.getItem('nizkiy-reader-name'); } catch(e) {}
  if (!hasName) {
    const name = document.getElementById('reader-name')?.value.trim() || 'аноним';
    if (name && name.trim()) setReaderName(name);
  }
  saveRating(currentRating, document.getElementById('rate-comment').innerHTML.trim());
  document.getElementById('rate-plaque').style.display = 'none';
  // visual feedback
  const btn = document.querySelector(`.rate-btn[data-scene="${ratingSceneIdx}"]`);
  if (btn) { btn.textContent = 'спасибо'; btn.disabled = true; btn.style.opacity = '0.5'; }
});

document.getElementById('rate-close')?.addEventListener('click', e => {
  e.stopPropagation();
  document.getElementById('rate-plaque').style.display = 'none';
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && document.getElementById('rate-plaque').style.display === 'block') {
    document.getElementById('rate-plaque').style.display = 'none';
  }
});

const BOOKMARK_KEY = 'nizkiy-porog-bookmarks';

function getBookmarks() {
  try { return JSON.parse(safeLS.getItem(BOOKMARK_KEY) || '{}'); } catch(e) { return {}; }
}

function saveBookmark(sceneIdx, scrollRatio) {
  const reader = getReaderId();
  const marks = getBookmarks();
  marks[reader] = { episode: currentEpisode, scene: sceneIdx, scroll: scrollRatio, ts: Date.now() };
  safeLS.setItem(BOOKMARK_KEY, JSON.stringify(marks));
}

function clearBookmark() {
  const reader = getReaderId();
  const marks = getBookmarks();
  delete marks[reader];
  safeLS.setItem(BOOKMARK_KEY, JSON.stringify(marks));
}


function attachClothPhysics(ribbon, h) {
  const segments = Math.max(16, Math.min(48, Math.round(h / 28)));
  const segH = h / segments;
  const points = [];
  for (let i = 0; i <= segments; i++) {
    points.push({ x: 12, y: i * segH, px: 12, py: i * segH, pin: i === 0 });
  }
  const path = ribbon.querySelector('path');
  if (!path) return;
  let mx = 12, my = 0, hover = false;
  ribbon.addEventListener('mousemove', e => {
    const rect = ribbon.getBoundingClientRect();
    mx = ((e.clientX - rect.left) / rect.width) * 24;
    my = ((e.clientY - rect.top) / rect.height) * h;
    hover = true;
  });
  ribbon.addEventListener('mouseleave', () => hover = false);

  function sim() {
    if (!ribbon.isConnected) return;
    for (const p of points) {
      if (p.pin) continue;
      const vx = (p.x - p.px) * 0.98;
      const vy = (p.y - p.py) * 0.98;
      p.px = p.x; p.py = p.y;
      p.x += vx;
      p.y += vy + 0.12;
      if (hover) {
        const dx = p.x - mx, dy = p.y - my;
        const d = Math.hypot(dx, dy);
        if (d < 60) { p.x -= dx * 0.35; p.y -= dy * 0.2; }
      }
    }
    for (let iter = 0; iter < 3; iter++) {
      for (let i = 0; i < points.length - 1; i++) {
        const a = points[i], b = points[i + 1];
        const dx = b.x - a.x, dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 1;
        const diff = (segH - dist) / dist * 0.5;
        if (!a.pin) { a.x -= dx * diff; a.y -= dy * diff; }
        if (!b.pin) { b.x += dx * diff; b.y += dy * diff; }
      }
    }
    const last = points[points.length - 1];
    const notch = 18;
    const d = 'M' + points.map(p => (p.x - 8).toFixed(1) + ',' + p.y.toFixed(1)).join(' L')
            + ' L' + (last.x - 10).toFixed(1) + ',' + (last.y + notch).toFixed(1)
            + ' L' + last.x.toFixed(1) + ',' + (last.y + 4).toFixed(1)
            + ' L' + (last.x + 10).toFixed(1) + ',' + (last.y + notch).toFixed(1)
            + ' L' + points.slice().reverse().map(p => (p.x + 8).toFixed(1) + ',' + p.y.toFixed(1)).join(' L')
            + ' Z';
    path.setAttribute('d', d);
    requestAnimationFrame(sim);
  }
  sim();
}
function showBookmarkRibbon(page, y) {
  document.querySelectorAll('.bookmark-ribbon').forEach(r => r.remove());
  const pages = [...document.querySelectorAll('.scene-page')];
  const bmIdx = pages.indexOf(page);
  if (bmIdx < 0) return;

  const pageRect = page.getBoundingClientRect();
  const relativeY = Math.max(40, y - pageRect.top + page.scrollTop);

  pages.forEach((p, idx) => {
    if (idx > bmIdx) return;
    const inner = p.querySelector('.scene-inner') || p;
    const ribbon = document.createElement('div');
    ribbon.className = 'bookmark-ribbon';
    ribbon.title = 'двойной клик — снять';
    ribbon.dataset.bm = '1';

    // On scenes before the bookmark: full height from top.
    // On the bookmark scene: from top down to the mark.
    const h = (idx < bmIdx)
      ? Math.max(p.scrollHeight, p.clientHeight, window.innerHeight)
      : relativeY;

    // Constant point density: longer ribbon = more points, segments stay short
    const STEP = 12; // px between samples
    const N = Math.max(24, Math.min(400, Math.round(h / STEP)));
    const ptsL = [], ptsR = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const y = t * h;
      // gentle soft wave, amplitude fades near ends
      const wave = Math.sin(t * Math.PI * 1.6) * 1.8 * Math.sin(t * Math.PI);
      const halfW = 7.5 - t * 1.2; // slight taper
      ptsL.push([12 - halfW + wave, y]);
      ptsR.push([12 + halfW + wave, y]);
    }
    // Swallowtail (forked) end
    const endY = h;
    const notch = 16;
    const leftTip = [ptsL[ptsL.length-1][0] - 1, endY + notch];
    const rightTip = [ptsR[ptsR.length-1][0] + 1, endY + notch];
    const center = [12, endY + 2];
    const d = 'M' + ptsL.map(p => p[0].toFixed(1)+','+p[1].toFixed(1)).join(' L')
            + ' L' + leftTip[0].toFixed(1)+','+leftTip[1].toFixed(1)
            + ' L' + center[0]+','+center[1]
            + ' L' + rightTip[0].toFixed(1)+','+rightTip[1].toFixed(1)
            + ' L' + ptsR.reverse().map(p => p[0].toFixed(1)+','+p[1].toFixed(1)).join(' L')
            + ' Z';
    ribbon.innerHTML = `<svg viewBox="0 0 24 ${h + notch + 4}" preserveAspectRatio="none" style="width:100%;height:100%;display:block">
      <path d="${d}" fill="#c0392b"/>
    </svg>`;
    ribbon.style.height = (h + notch) + 'px';
    ribbon.style.top = '0';
    ribbon.style.left = '-56px'; ribbon.style.pointerEvents = 'auto'; ribbon.style.zIndex = '25';
    ribbon.addEventListener('dblclick', () => {
      document.querySelectorAll('.bookmark-ribbon').forEach(r => r.remove());
      clearBookmark();
    });
    inner.appendChild(ribbon);
    // Pull up so ribbon starts at the page top edge, not below padding
    const innerRect = inner.getBoundingClientRect();
    const pageRect2 = p.getBoundingClientRect();
    const offset = innerRect.top - pageRect2.top + p.scrollTop;
    if (offset > 0) ribbon.style.top = (-offset) + 'px';
    // Physics only on the ribbon that has the end (bookmark scene)
    if (idx === bmIdx) attachClothPhysics(ribbon, h);
  });
}

function getLineAtButton() {
  const btn = document.getElementById('bookmark-btn');
  if (!btn) return null;
  const y = btn.getBoundingClientRect().top + btn.getBoundingClientRect().height / 2;
  const page = document.querySelector('.scene-page.current');
  if (!page) return null;
  const lines = [...page.querySelectorAll('.action-line, .dialogue-line, .name, .scene-title')];
  if (!lines.length) return null;
  let best = null, bestDist = Infinity;
  for (const line of lines) {
    const r = line.getBoundingClientRect();
    const mid = (r.top + r.bottom) / 2;
    const dist = Math.abs(mid - y);
    if (dist < bestDist) { bestDist = dist; best = line; }
  }
  return best;
}



document.getElementById('bookmark-btn')?.addEventListener('click', () => {
  const page = document.querySelector('.scene-page.current');
  if (!page) return;
  document.querySelectorAll('.bookmark-ribbon').forEach(r => r.remove());
  const btn = document.getElementById('bookmark-btn');
  const y = btn.getBoundingClientRect().top + btn.getBoundingClientRect().height / 2;
  showBookmarkRibbon(page, y);
  const ratio = page.scrollTop / (page.scrollHeight - page.clientHeight || 1);
  saveBookmark(currentScene, ratio);
  const plaque = document.getElementById('shortcut-plaque');
  if (plaque) {
    plaque.style.display = 'block';
    plaque.dataset.ratio = ratio;
    plaque.dataset.scene = currentScene;
    plaque.dataset.ep = currentEpisode;
  }
});

document.getElementById('bookmark-btn')?.addEventListener('mouseenter', () => {
  const line = getLineAtButton();
  if (line) line.classList.add('bookmark-highlight');
});
document.getElementById('bookmark-btn')?.addEventListener('mouseleave', () => {
  document.querySelectorAll('.bookmark-highlight').forEach(el => el.classList.remove('bookmark-highlight'));
});

let bookmarkDragging = false;
let bookmarkArrows = [];

function showBookmarkArrows() {
  hideBookmarkArrows();
  const btn = document.getElementById('bookmark-btn');
  if (!btn) return;
  const rect = btn.getBoundingClientRect();
  const gap = 28;
  const up = document.createElement('div');
  up.className = 'bookmark-arrow up';
  up.style.left = (rect.left + rect.width / 2 - 5) + 'px';
  up.style.top = (rect.top - gap) + 'px';
  const down = document.createElement('div');
  down.className = 'bookmark-arrow down';
  down.style.left = (rect.left + rect.width / 2 - 5) + 'px';
  down.style.top = (rect.bottom + gap - 7) + 'px';
  document.body.appendChild(up);
  document.body.appendChild(down);
  bookmarkArrows = [up, down];
}
function hideBookmarkArrows() {
  bookmarkArrows.forEach(a => a.remove());
  bookmarkArrows = [];
}

const bookmarkBtn = document.getElementById('bookmark-btn');
if (bookmarkBtn) {
  let raf = 0, pendingY = 0;
  function updateHighlight() {
    document.querySelectorAll('.bookmark-highlight').forEach(el => el.classList.remove('bookmark-highlight'));
    const line = getLineAtButton();
    if (line) line.classList.add('bookmark-highlight');
  }
  function repositionArrows() {
    if (bookmarkArrows.length < 2) return;
    const rect = bookmarkBtn.getBoundingClientRect();
    const gap = 28;
    bookmarkArrows[0].style.top = (rect.top - gap) + 'px';
    bookmarkArrows[1].style.top = (rect.bottom + gap - 7) + 'px';
  }
  bookmarkBtn.addEventListener('mouseenter', () => {
    window._bmDrag = true;
    showBookmarkArrows();
    updateHighlight();
  });
  document.addEventListener('mousemove', e => {
    if (!window._bmDrag) return;
    const rect = bookmarkBtn.getBoundingClientRect();
    if (e.clientX > rect.right + 40) {
      window._bmDrag = false;
      hideBookmarkArrows();
      document.querySelectorAll('.bookmark-highlight').forEach(el => el.classList.remove('bookmark-highlight'));
      return;
    }
    pendingY = Math.max(50, Math.min(window.innerHeight - 40, e.clientY));
    if (!raf) {
      raf = requestAnimationFrame(() => {
        bookmarkBtn.style.top = pendingY + 'px';
        repositionArrows();
        updateHighlight();
        raf = 0;
      });
    }
  });
  bookmarkBtn.addEventListener('mouseleave', e => {
    if (e.clientX > bookmarkBtn.getBoundingClientRect().right) {
      window._bmDrag = false;
      hideBookmarkArrows();
      document.querySelectorAll('.bookmark-highlight').forEach(el => el.classList.remove('bookmark-highlight'));
    }
  });
}

document.getElementById('shortcut-yes')?.addEventListener('click', () => {
  const plaque = document.getElementById('shortcut-plaque');
  const ratio = plaque.dataset.ratio || '0.5';
  const scene = plaque.dataset.scene || '0';
  const ep = plaque.dataset.ep || '2';
  const url = location.origin + location.pathname + '#bm=' + ep + '_' + scene + '_' + parseFloat(ratio).toFixed(4);
  const content = '[InternetShortcut]\r\nURL=' + url + '\r\n';
  const dataUrl = 'data:text/plain;charset=utf-8,' + encodeURIComponent(content);
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = 'Низкий порог — дочитать!.url';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  plaque.style.display = 'none';
  if (navigator.clipboard) navigator.clipboard.writeText(url).catch(() => {});
});
document.getElementById('shortcut-no')?.addEventListener('click', () => {
  document.getElementById('shortcut-plaque').style.display = 'none';
});

function restoreBookmark() {
  const reader = getReaderId();
  const marks = getBookmarks();
  const bm = marks[reader];
  if (!bm || bm.episode !== currentEpisode) return;
  const pages = document.querySelectorAll('.scene-page');
  const page = pages[bm.scene];
  if (!page) return;
  showScene(bm.scene, 'next');
  setTimeout(() => {
    page.scrollTop = page.scrollHeight * bm.scroll;
    showBookmarkRibbon(page, window.innerHeight * 0.66);
  }, 100);
}

function restoreFromHash() {
  const m = location.hash.match(/^#bm=(\d+)_(\d+)_([\d.]+)/);
  if (!m) return;
  const ep = parseInt(m[1]), sc = parseInt(m[2]), ratio = parseFloat(m[3]);
  if (ep !== currentEpisode) return;
  const pages = document.querySelectorAll('.scene-page');
  const page = pages[sc];
  if (!page) return;
  showScene(sc, 'next');
  setTimeout(() => {
    page.scrollTop = page.scrollHeight * ratio;
    showBookmarkRibbon(page, window.innerHeight * 0.66);
  }, 150);
}



const COMMENTS_KEY = 'nizkiy-porog-comments';
let commentsEnabled = false;
function resetCommentField() {
  const ta = document.getElementById('comment-input');
  if (!ta) return;
  ta.value = '';
  ta.style.height = '120px';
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
  const btn = document.getElementById('comments-toggle');
  btn.textContent = commentsEnabled ? 'с комментариями' : 'без комментариев';
  btn.style.color = commentsEnabled ? '#d4af37' : '#888';
  document.querySelectorAll('.comment-mark').forEach(el => {
    el.style.borderBottom = commentsEnabled ? '' : 'none';
  });
  if (!commentsEnabled) document.getElementById('comment-panel').classList.remove('open'); setTopButtonsVisible(true);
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
  savedSelection = sel.getRangeAt(0).cloneRange();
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
    pendingCommentRange = savedSelection;
    document.getElementById('comment-input').value = '';
    const readerName = document.getElementById('reader-name')?.value.trim() || safeLS.getItem('nizkiy-reader-name') || '';
    const nameWrap = document.getElementById('comment-name-wrap');
    if (!readerName) {
      nameWrap.style.display = 'block';
      document.getElementById('comment-name-input').value = '';
    } else {
      nameWrap.style.display = 'none';
    }
    resetCommentField();
    document.getElementById('comment-input-plaque').style.display = 'block';
    setTopButtonsVisible(false);
    document.getElementById('comment-input').focus();
  }
  document.getElementById('sel-menu').style.display = 'none';
});

document.addEventListener('mousedown', e => {
  if (!e.target.closest('#sel-menu') && !e.target.closest('#comment-input-plaque')) {
    document.getElementById('sel-menu').style.display = 'none';
  }
});


// Insert into comment at cursor
document.querySelectorAll('#comment-insert-bar button').forEach(btn => {
  btn.addEventListener('click', () => {
    pendingInsert = { type: btn.dataset.insert, range: null, text: '', target: 'comment' };
    openUrlPlaque();
  });
});
document.getElementById('comment-ok')?.addEventListener('click', () => {
  const commentEl = document.getElementById('comment-input');
  const comment = (commentEl.innerText || commentEl.value || '').trim();
  if (!comment || !pendingCommentRange) {
    document.getElementById('comment-input-plaque').style.display = 'none';
    return;
  }
  let readerName = document.getElementById('reader-name')?.value.trim() || safeLS.getItem('nizkiy-reader-name') || '';
  if (!readerName) {
    readerName = document.getElementById('comment-name-input').value.trim();
    if (readerName) {
      safeLS.setItem('nizkiy-reader-name', readerName);
      document.getElementById('reader-name').value = readerName;
    } else {
      readerName = 'аноним';
    }
  }
  if (!commentsEnabled) {
    commentsEnabled = true;
    const btn = document.getElementById('comments-toggle');
    btn.textContent = 'с комментариями';
    btn.style.color = '#d4af37';
  }
  const span = document.createElement('span');
  span.className = 'comment-mark';
  span.dataset.comment = comment;
  span.dataset.reader = readerName;
  span.dataset.ts = new Date().toISOString();
  try {
    span.appendChild(pendingCommentRange.extractContents());
    pendingCommentRange.insertNode(span);
  } catch(e) {}
  const comments = getComments();
  comments.push({ text: comment, reader: readerName, ts: span.dataset.ts, fragment: span.textContent.slice(0, 80) });
  saveComments(comments);
  if (SHEET_WEBAPP_URL) {
    fetch(SHEET_WEBAPP_URL, {
      method: 'POST', mode: 'no-cors',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: SHEET_TOKEN, type: 'comment', reader: readerName, text: comment, fragment: span.textContent.slice(0, 80), ts: span.dataset.ts, status: 'pending' })
    }).catch(() => {});
  }
  document.getElementById('comment-input-plaque').style.display = 'none';
  pendingCommentRange = null;
  resetCommentField();
  setTopButtonsVisible(true);
});

document.getElementById('comment-cancel')?.addEventListener('click', () => {
  document.getElementById('comment-input-plaque').style.display = 'none';
  pendingCommentRange = null;
  resetCommentField();
  setTopButtonsVisible(true);
});

document.addEventListener('click', e => {
  if (!commentsEnabled) return;
  const mark = e.target.closest('.comment-mark');
  if (mark) {
    e.stopPropagation();
    document.getElementById('comment-text').textContent = mark.dataset.comment || '';
    document.getElementById('comment-meta').textContent = (mark.dataset.reader || '') + ' · ' + (mark.dataset.ts || '').slice(0, 16).replace('T', ' ');
    document.getElementById('comment-panel').classList.add('open'); setTopButtonsVisible(false);
  } else if (!e.target.closest('#comment-panel') && !e.target.closest('#url-plaque') && !e.target.closest('#comment-input-plaque') && !e.target.closest('#footnote-editor')) {
    document.getElementById('comment-panel').classList.remove('open'); setTopButtonsVisible(true);
  }
});

function updateNav() {
  if (prevBtn) prevBtn.style.opacity = currentScene > 0 ? 1 : 0.3;
  if (nextBtn) nextBtn.style.opacity = currentScene < scenes.length - 1 ? 1 : 0.3;
}

// Music player example — can be inserted into scenes later
function createPlayer(src, title = "Трек") {
  return `
  <div class="player">
    <div>${title}</div>
    <audio id="audio-${Math.random().toString(36).slice(2)}" src="${src}"></audio>
    <div class="controls">
      <button onclick="togglePlay(this)">▶</button>
      <input type="range" min="0" max="100" value="0" class="timeline" oninput="seek(this)">
      <span class="time">0:00 / 0:00</span>
      <input type="range" min="0" max="1" step="0.01" value="1" class="volume" oninput="setVolume(this)">
    </div>
  </div>`;
}
// Жёлтый плеер. driveId — файл на Google Диске, его грузим только при первом нажатии.
function buildPlayer(src, driveId) {
  const p = document.createElement('div');
  p.className = 'player';
  p.contentEditable = 'false';
  const audio = document.createElement('audio');
  audio.preload = 'metadata';
  if (driveId) audio.dataset.drive = driveId; else if (src) audio.src = src;
  p.innerHTML = '<div class="controls">' +
    '<button type="button" onclick="togglePlay(this)" aria-label="играть">▶</button>' +
    '<input type="range" min="0" max="100" value="0" class="timeline" oninput="seek(this)" aria-label="перемотка">' +
    '<span class="time">0:00</span>' +
    '<input type="range" min="0" max="1" step="0.01" value="1" class="volume" oninput="setVolume(this)" aria-label="громкость">' +
    '</div>';
  p.prepend(audio);
  return p;
}
window.buildPlayer = buildPlayer;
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

let currentFx = null;
let fxRange = null;
function showFxOpt(id, on) {
  const el = document.getElementById(id);
  if (el) el.style.display = on ? 'block' : 'none';
}
function closeFxPanel() {
  const panel = document.getElementById('fx-panel');
  if (panel) panel.style.display = 'none';
  setTopButtonsVisible(true);
  if (window.markEffectSpans) window.markEffectSpans();
}


let fxImage = null; // картинки теперь правятся через карточку эффектов (js/notes.js)

function openImageFxPlaque(type) {
  currentFx = type;
  const panel = document.getElementById('fx-panel');
  if (!panel) return;
  panel.classList.add('fx-for-image');
  panel.style.display = 'block';
  panel.style.position = 'fixed';
  panel.style.left = '16px';
  panel.style.right = 'auto';
  panel.style.top = '72px';
  panel.style.width = '260px';
  panel.style.height = 'auto';
  panel.style.maxHeight = '75vh';
  panel.style.overflow = 'auto';
  panel.style.zIndex = '220';
  panel.style.borderRadius = '8px';
  panel.style.padding = '1rem';
  const title = document.getElementById('fx-title');
  if (title) title.textContent = {glitch:'Глитч',censor:'Цензура',bloom:'Бирюза',shake:'Дрожание'}[type] || 'Эффект';
  showFxOpt('fx-scramble-opts', false);
  showFxOpt('fx-glitch-opts', type === 'glitch');
  showFxOpt('fx-censor-opts', type === 'censor');
  showFxOpt('fx-bloom-opts', type === 'bloom');
  showFxOpt('fx-shake-opts', type === 'shake');
  const stack = document.getElementById('fx-stack');
  if (stack) stack.style.display = 'none';
}
function closeImageFxPlaque() {
  const panel = document.getElementById('fx-panel');
  if (!panel) return;
  panel.classList.remove('fx-for-image');
  panel.style.display = 'none';
  panel.style.left = '';
  panel.style.right = '0';
  panel.style.top = '0';
  panel.style.width = '280px';
  panel.style.height = '100%';
  panel.style.maxHeight = '';
  panel.style.borderRadius = '';
  panel.style.padding = '5rem 1.2rem 2rem';
  const stack = document.getElementById('fx-stack');
  if (stack) stack.style.display = '';
}

document.querySelectorAll('[data-fx]').forEach(btn => {
  btn.addEventListener('mousedown', e => {
    e.preventDefault();
    const sel = window.getSelection();
    if (sel.rangeCount && !sel.isCollapsed) fxRange = sel.getRangeAt(0).cloneRange();
  });
  btn.addEventListener('click', () => {
    const sel = window.getSelection();
    if ((!fxRange) && (!sel.rangeCount || sel.isCollapsed)) return;
    if (sel.rangeCount && !sel.isCollapsed) fxRange = sel.getRangeAt(0).cloneRange();
    if (!fxRange) return;
    currentFx = btn.dataset.fx;
    try { stackEl = fxHostFromRange(fxRange); renderFxStack(stackEl); } catch (err) { console.error(err); }
    const title = document.getElementById('fx-title');
    if (title) title.textContent = {scramble:'Рандомизация',glitch:'Глитч',censor:'Цензура',bloom:'Бирюза',shake:'Дрожание'}[currentFx] || 'Эффект';
    showFxOpt('fx-scramble-opts', currentFx === 'scramble');
    showFxOpt('fx-glitch-opts', currentFx === 'glitch');
    showFxOpt('fx-censor-opts', currentFx === 'censor');
    showFxOpt('fx-bloom-opts', currentFx === 'bloom');
    showFxOpt('fx-shake-opts', currentFx === 'shake');
    const panel = document.getElementById('fx-panel');
    if (panel) panel.style.display = 'block';
    setTopButtonsVisible(false);
  });
});
document.getElementById('fx-close')?.addEventListener('click', (e) => {
  e.preventDefault();
  e.stopPropagation();
  closeImageFxPlaque();
  closeFxPanel();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeFxPanel();
});

function applyBloom(el) {
  const radius = document.getElementById('fx-bloom-radius').value;
  const intensity = document.getElementById('fx-bloom-int').value;
  const bright = document.getElementById('fx-bloom-bright').value;
  el.dataset.bloom = '1';
  el.dataset.bloomRadius = radius;
  el.dataset.bloomInt = intensity;
  el.dataset.bloomBright = bright;
  el.classList.add('fx-bloom');
  const b = bright / 100;
  const glow = intensity / 100;
  const r = radius;
  el.style.color = 'rgb(' + Math.round(40+80*b) + ',' + Math.round(180+60*b) + ',' + Math.round(170+70*b) + ')';
  el.style.textShadow = '0 0 ' + r + 'px rgba(60,220,210,' + glow + '), 0 0 ' + (r*2) + 'px rgba(40,180,190,' + (glow*0.6) + ')';
}
function applyShake(el) {
  const amp = document.getElementById('fx-shake-amp').value;
  const speed = document.getElementById('fx-shake-speed').value;
  el.dataset.shake = '1';
  el.dataset.shakeAmp = amp;
  el.dataset.shakeSpeed = speed;
  el.classList.add('fx-shake');
  el.style.display = 'inline-block';
}
function fxHostFromRange(range) {
  let node = range.startContainer;
  if (node.nodeType === 3) node = node.parentElement;
  return node?.closest?.('.fx-scramble, .fx-glitch, .fx-censor, [data-scramble], [data-glitch], [data-censor]') || null;
}
let stackEl = null;
const FX_ALL = [
  { id: 'scramble', name: 'рандомизация' },
  { id: 'glitch', name: 'глитч' },
  { id: 'censor', name: 'цензура' },
  { id: 'bloom', name: 'бирюза' },
  { id: 'shake', name: 'дрожание' }
];
function fxPresent(el, id) {
  return el && ((id === 'scramble' && el.dataset.scramble) || (id === 'glitch' && el.dataset.glitch) ||
    (id === 'censor' && el.dataset.censor) || (id === 'bloom' && el.dataset.bloom) || (id === 'shake' && el.dataset.shake));
}
function removeFx(el, id) {
  if (!el) return;
  if (id === 'scramble') { delete el.dataset.scramble; delete el.dataset.chance; el.classList.remove('fx-scramble'); }
  if (id === 'glitch') { delete el.dataset.glitch; el.classList.remove('fx-glitch'); el.querySelector('.local-glitch')?.remove(); }
  if (id === 'censor') { delete el.dataset.censor; el.classList.remove('fx-censor'); el.querySelector('.censor-layer')?.remove(); }
  if (id === 'bloom') { delete el.dataset.bloom; el.classList.remove('fx-bloom'); el.style.color = ''; el.style.textShadow = ''; }
  if (id === 'shake') { delete el.dataset.shake; el.classList.remove('fx-shake'); el.style.transform = ''; }
  renderFxStack(el);
  saveTitle();
}
const FX_OPTS = { scramble: 'fx-scramble-opts', glitch: 'fx-glitch-opts', censor: 'fx-censor-opts', bloom: 'fx-bloom-opts', shake: 'fx-shake-opts' };
let openAcc = null;
function parkOpts() {
  const park = document.getElementById('fx-panel');
  Object.values(FX_OPTS).forEach(id => {
    const n = document.getElementById(id);
    if (n && park && n.parentElement !== park) park.appendChild(n);
    if (n) n.style.display = 'none';
  });
}
function renderFxStack(el) {
  stackEl = el || stackEl;
  const box = document.getElementById('fx-stack');
  if (!box) return;
  parkOpts();
  const present = FX_ALL.filter(f => fxPresent(stackEl, f.id));
  const missing = FX_ALL.filter(f => !fxPresent(stackEl, f.id));
  box.innerHTML = present.map(f =>
    '<div class="fx-acc" data-fxid="' + f.id + '" style="border-bottom:1px solid #2a2a2e;">' +
      '<div class="fx-acc-head" style="display:flex; align-items:center; gap:0.4rem; padding:0.55rem 0; cursor:pointer; color:#ddd; font-size:0.85rem;">' +
        '<span class="fx-acc-arrow" style="width:0.8rem; color:#888;">▸</span>' +
        '<span style="flex:1;">' + f.name + '</span>' +
        '<button data-del="' + f.id + '" style="background:transparent; border:none; color:#e66; cursor:pointer;">×</button>' +
      '</div>' +
      '<div class="fx-acc-body" style="display:none; padding:0 0 0.6rem 1.2rem;"></div>' +
    '</div>'
  ).join('') +
  (missing.length ? '<button id="fx-add" style="margin-top:0.6rem; background:transparent; border:1px solid #444; color:#aaa; padding:0.3rem 0.6rem; cursor:pointer; border-radius:3px; font-size:0.8rem;">+ эффект</button>' +
    '<div id="fx-add-menu" style="display:none; margin-top:0.3rem;">' + missing.map(f =>
      '<button data-add="' + f.id + '" style="display:block; width:100%; text-align:left; background:transparent; border:none; color:#ccc; padding:0.35rem 0; cursor:pointer; font-size:0.8rem;">' + f.name + '</button>'
    ).join('') + '</div>' : '');
  box.querySelectorAll('.fx-acc-head').forEach(head => {
    head.addEventListener('click', e => {
      if (e.target.closest('[data-del]')) return;
      const acc = head.parentElement;
      const id = acc.dataset.fxid;
      const body = acc.querySelector('.fx-acc-body');
      const arrow = acc.querySelector('.fx-acc-arrow');
      const wasOpen = body.style.display === 'block';
      box.querySelectorAll('.fx-acc-body').forEach(b => b.style.display = 'none');
      box.querySelectorAll('.fx-acc-arrow').forEach(a => a.textContent = '▸');
      parkOpts();
      if (!wasOpen) {
        const opts = document.getElementById(FX_OPTS[id]);
        if (opts) { opts.style.display = 'block'; body.appendChild(opts); }
        body.style.display = 'block';
        arrow.textContent = '▾';
        openAcc = id;
        currentFx = id;
      } else openAcc = null;
    });
  });
  box.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    removeFx(stackEl, b.dataset.del);
  }));
  box.querySelector('#fx-add')?.addEventListener('click', () => {
    const m = document.getElementById('fx-add-menu');
    if (m) m.style.display = m.style.display === 'none' ? 'block' : 'none';
  });
  box.querySelectorAll('[data-add]').forEach(b => b.addEventListener('click', () => openFxEditor(b.dataset.add)));
}
function openFxEditor(id) {
  currentFx = id;
  const title = document.getElementById('fx-title');
  if (title) title.textContent = {scramble:'Рандомизация',glitch:'Глитч',censor:'Цензура',bloom:'Бирюза',shake:'Дрожание'}[id] || 'Эффект';
  showFxOpt('fx-scramble-opts', id === 'scramble');
  showFxOpt('fx-glitch-opts', id === 'glitch');
  showFxOpt('fx-censor-opts', id === 'censor');
  showFxOpt('fx-bloom-opts', id === 'bloom');
  showFxOpt('fx-shake-opts', id === 'shake');
  document.getElementById('fx-panel').style.display = 'block';
  setTopButtonsVisible(false);
}
document.getElementById('img-fx-apply')?.addEventListener('click', (e) => {
  e.preventDefault(); e.stopPropagation();
  return;
  /* mini removed */
});
document.getElementById('img-fx-cancel')?.addEventListener('click', (e) => {
  e.preventDefault(); e.stopPropagation();
  /* mini removed */
});
function imgSet(img, key, val) { if (img) img.dataset[key] = val; }
document.getElementById('fx-apply')?.addEventListener('click', () => {
  if (!fxRange || !currentFx) return;
  const existing = fxHostFromRange(fxRange);
  if (existing) {
    const has = (currentFx === 'scramble' && existing.dataset.scramble) ||
                (currentFx === 'glitch' && existing.dataset.glitch) ||
                (currentFx === 'censor' && existing.dataset.censor) ||
                (currentFx === 'bloom' && existing.dataset.bloom) ||
                (currentFx === 'shake' && existing.dataset.shake);
    if (has) {
      // edit existing, don't nest
      if (currentFx === 'scramble') {
        existing.dataset.scramble = document.getElementById('fx-scramble-val').value;
        existing.dataset.chance = document.getElementById('fx-chance-val').value;
      } else if (currentFx === 'glitch') {
        existing.dataset.gAmt = document.getElementById('fx-g-amt').value;
        existing.dataset.gShift = document.getElementById('fx-g-shift').value;
        existing.dataset.gWave = document.getElementById('fx-g-wave').value;
        existing.dataset.gSlice = document.getElementById('fx-g-slice').value;
        existing.dataset.gSort = document.getElementById('fx-g-sort').value;
        existing.dataset.gRot = document.getElementById('fx-g-rot').value;
        existing.dataset.gRamp = document.getElementById('fx-g-ramp').value;
      } else if (currentFx === 'censor') {
        existing.dataset.censor = document.getElementById('fx-censor-val').value;
      } else if (currentFx === 'bloom') {
        applyBloom(existing);
      } else if (currentFx === 'shake') {
        applyShake(existing);
      }
      renderFxStack(existing);
      document.getElementById('fx-panel').style.display = 'none'; setTopButtonsVisible(true);
      saveTitle();
      return;
    }
    // different effect: add onto same element
    if (currentFx === 'scramble') {
      existing.dataset.scramble = document.getElementById('fx-scramble-val').value;
      existing.dataset.chance = document.getElementById('fx-chance-val').value;
      existing.classList.add('fx-scramble');
    } else if (currentFx === 'glitch') {
      existing.dataset.glitch = '1';
      existing.dataset.gAmt = document.getElementById('fx-g-amt').value;
      existing.classList.add('fx-glitch');
    } else if (currentFx === 'censor') {
      existing.dataset.censor = document.getElementById('fx-censor-val').value;
      existing.classList.add('fx-censor');
    } else if (currentFx === 'bloom') {
      applyBloom(existing);
    } else if (currentFx === 'shake') {
      applyShake(existing);
    }
    renderFxStack(existing);
    document.getElementById('fx-panel').style.display = 'none'; setTopButtonsVisible(true);
    startEffects();
    saveTitle();
    return;
  }
  const span = document.createElement('span');
  span.className = 'fx-' + currentFx;
  if (currentFx === 'scramble') {
    span.dataset.scramble = document.getElementById('fx-scramble-val').value;
    span.dataset.chance = document.getElementById('fx-chance-val').value;
  } else if (currentFx === 'glitch') {
    span.dataset.glitch = '1';
    span.dataset.gAmt = document.getElementById('fx-g-amt').value;
    span.dataset.gShift = document.getElementById('fx-g-shift').value;
    span.dataset.gWave = document.getElementById('fx-g-wave').value;
    span.dataset.gSlice = document.getElementById('fx-g-slice').value;
    span.dataset.gSort = document.getElementById('fx-g-sort').value;
    span.dataset.gRot = document.getElementById('fx-g-rot').value;
    span.dataset.gRamp = document.getElementById('fx-g-ramp').value;
    span.dataset.glitchInt = span.dataset.gAmt;
    setTimeout(() => { if (window.attachLocalGlitch) window.attachLocalGlitch(span, span); }, 0);
  } else if (currentFx === 'bloom') {
    applyBloom(span);
  } else if (currentFx === 'shake') {
    applyShake(span);
  } else if (currentFx === 'censor') {
    const size = parseInt(document.getElementById('fx-censor-val').value) || 6;
    span.dataset.censor = size;
    span.classList.add('fx-censor');
    setTimeout(() => { if (window.initCensors) window.initCensors(); }, 0);
  }
  try {
    span.appendChild(fxRange.extractContents());
    fxRange.insertNode(span);
  } catch(e) {}
  renderFxStack(span); if (window.initCensors) window.initCensors();
  document.getElementById('fx-panel').style.display = 'none'; setTopButtonsVisible(true);
  startEffects();
  saveTitle();
});

