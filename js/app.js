
const safeLS = {
  getItem(k) { try { return localStorage.getItem(k); } catch(e) { return null; } },
  setItem(k,v) { try { localStorage.setItem(k,v); } catch(e) {} }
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

if (enterBtn) enterBtn.addEventListener('click', () => {
  const nameInput = document.getElementById('reader-name');
  if (nameInput && nameInput.value.trim()) setReaderName(nameInput.value);
  titleScreen.classList.add('hidden');
  loadEpisode(2);
});

if (menuToggle) menuToggle.addEventListener('click', () => {
  menu.classList.toggle('open');
  if (scenesPanel.classList.contains('open')) scenesPanel.classList.remove('open');
});

if (scenesToggle) scenesToggle.addEventListener('click', () => {
  scenesPanel.classList.toggle('open');
  if (scenesPanel.classList.contains('open')) populateScenesList();
});

let editorMode = false;
let undoStack = [];
let redoStack = [];
const MAX_HISTORY = 50;
const STORAGE_KEY = 'nizkiy-porog-ep2';

const editorToggle = document.getElementById('editor-toggle');
const toolbar = document.getElementById('toolbar');

function saveState() {
  try {
    const pages = document.querySelectorAll('.scene-page');
    const data = [...pages].map(p => p.innerHTML);
    safeLS.setItem(STORAGE_KEY, JSON.stringify(data));
    syncToDoc();
  } catch(e) {}
}

function saveState() {
  try {
    const pages = document.querySelectorAll('.scene-page');
    const data = Array.from(pages).map(p => ({
      title: p.querySelector('.scene-title')?.textContent || '',
      html: p.innerHTML
    }));
    safeLS.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (e) {
    // sandboxed or storage unavailable — skip
  }
}

function loadSavedState() {
  try {
    const raw = safeLS.getItem(STORAGE_KEY);
    if (!raw) return false;
    const data = JSON.parse(raw);
    const pages = document.querySelectorAll('.scene-page');
    data.forEach((d, i) => {
      if (pages[i]) pages[i].innerHTML = d.html;
    });
    return true;
  } catch (e) { return false; }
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
    if (dialogue) unwrap(dialogue);
    if (title) unwrap(title);
    if (plaque) unwrap(plaque);
    if (footnote) unwrap(footnote);
    if (strong) unwrap(strong);
    if (em) unwrap(em);
    range.deleteContents();
    range.insertNode(document.createTextNode(text));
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
      if (dialogue) unwrap(dialogue);
      if (title) unwrap(title);
      const div = document.createElement('div');
      div.className = 'plaque';
      div.textContent = text || ' ';
      range.deleteContents();
      range.insertNode(div);
    }
  } else if (cmd === 'footnote') {
    if (footnote) {
      unwrap(footnote);
      toolbar.style.display = 'none';
      saveState();
      return;
    }
    // open editor
    pendingFootnoteRange = range.cloneRange();
    document.getElementById('fn-editor').innerHTML = '';
    document.getElementById('footnote-editor').style.display = 'block';
    document.getElementById('fn-editor').focus();
    toolbar.style.display = 'none';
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
  editorMode = false;
  editorToggle.classList.remove('active');
  document.body.classList.remove('editor-mode');
  editorClose.style.display = 'none';
  document.querySelectorAll('.scene-page').forEach(p => p.contentEditable = 'false');
  document.getElementById('add-episode').style.display = 'none';
  document.getElementById('del-episode').style.display = 'none';
  document.getElementById('add-scene').style.display = 'none';
  document.getElementById('del-scene').style.display = 'none';
  toolbar.style.display = 'none';
  undoBar.style.display = 'none';
}

const EDITOR_PASSWORD = 'uzelki'; // смени на свой

function enterEditor() {
  editorMode = true;
  editorToggle.classList.add('active');
  document.body.classList.add('editor-mode');
  editorClose.style.display = 'block';
  document.querySelectorAll('.scene-page').forEach(p => {
    p.contentEditable = 'true';
    p.spellcheck = false;
  });
  document.getElementById('add-episode').style.display = 'block';
  document.getElementById('del-episode').style.display = 'block';
  document.getElementById('add-scene').style.display = 'block';
  document.getElementById('del-scene').style.display = 'block';
  if (undoStack.length === 0) pushHistory();
  updateUndoUI();
}

if (editorToggle) editorToggle.addEventListener('click', () => {
  if (editorMode) return;
  document.getElementById('pass-input').value = '';
  document.getElementById('pass-plaque').style.display = 'block';
  document.getElementById('pass-input').focus();
});

const passOk = document.getElementById('pass-ok');
if (passOk) passOk.addEventListener('click', () => {
  const pass = document.getElementById('pass-input').value;
  if (pass === EDITOR_PASSWORD) {
    document.getElementById('pass-plaque').style.display = 'none';
    enterEditor();
  } else {
    document.getElementById('pass-input').value = '';
    document.getElementById('pass-input').placeholder = 'неверный пароль';
  }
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

if (editorClose) editorClose.addEventListener('click', exitEditor);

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

document.addEventListener('mouseup', () => {
  if (!editorMode) return;
  setTimeout(() => {
    const sel = window.getSelection();
    const toolbar = document.getElementById('toolbar');
    const insertMenu = document.getElementById('insert-menu');
    if (!sel.rangeCount) { toolbar.style.display = 'none'; if (insertMenu) insertMenu.style.display = 'none'; return; }
    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (sel.isCollapsed) {
      toolbar.style.display = 'none';
      if (insertMenu) {
        insertMenu.style.display = 'flex';
        insertMenu.style.left = Math.max(10, rect.left) + 'px';
        insertMenu.style.top = (rect.bottom + 8) + 'px';
      }
    } else {
      if (insertMenu) insertMenu.style.display = 'none';
      toolbar.style.display = 'flex';
      toolbar.style.left = Math.max(10, rect.left) + 'px';
      toolbar.style.top = (rect.top - 48) + 'px';
    }
  }, 10);
});

const LIMITS = { image: 2e6, audio: 10e6, video: 20e6 };
const TYPES = { image: ['jpg','jpeg','png','gif','webp'], audio: ['mp3','ogg','wav'], video: ['mp4','webm'] };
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
  document.getElementById('file-input').click();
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
  let url = document.getElementById('url-input').value.trim();
  if (fileMode && selectedFile) {
    const ext = selectedFile.name.split('.').pop().toLowerCase();
    const type = Object.keys(TYPES).find(t => TYPES[t].includes(ext)) || 'other';
    const safeName = type + '_' + Date.now() + '.' + ext;
    const reader = new FileReader();
    url = await new Promise(resolve => {
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(selectedFile);
    });
    console.log('File ready:', safeName, 'would save to media/' + type + '/' + safeName);
  }
  if (!url) { document.getElementById('url-plaque').style.display = 'none'; return; }
  const { type, range, text } = pendingInsert;
  if (type === 'song') {
    const player = document.createElement('div');
    player.className = 'player';
    player.innerHTML = `<audio src="${url}"></audio>
      <div class="controls">
        <button onclick="togglePlay(this)" contenteditable="false">▶</button>
        <input type="range" min="0" max="100" value="0" class="timeline" oninput="seek(this)">
        <input type="range" min="0" max="1" step="0.01" value="1" class="volume" oninput="setVolume(this)" style="width:50px;">
      </div>`;
    range.insertNode(player);
  } else if (type === 'image') {
    const img = document.createElement('img');
    img.src = url;
    img.style.maxWidth = '100%';
    img.style.borderRadius = '4px';
    img.style.margin = '0.4rem 0';
    range.insertNode(img);
  } else if (type === 'link') {
    const a = document.createElement('a');
    a.href = url;
    a.textContent = text || url;
    a.target = '_blank';
    a.style.color = '#d4af37';
    range.deleteContents();
    range.insertNode(a);
  } else if (type === 'yt' || url.includes('youtu')) {
    const id = url.match(/(?:v=|youtu\.be\/)([^&]+)/)?.[1];
    if (id) {
      const iframe = document.createElement('iframe');
      iframe.src = 'https://www.youtube.com/embed/' + id;
      iframe.style.width = '100%';
      iframe.style.maxWidth = '480px';
      iframe.style.height = '270px';
      iframe.style.border = 'none';
      iframe.style.borderRadius = '4px';
      iframe.style.margin = '0.5rem 0';
      range.insertNode(iframe);
    }
  }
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
    menu.classList.remove('open');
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
    document.querySelector(`.episode-item[data-ep="${ep}"]`)?.remove();
    const next = document.querySelector('.episode-item');
    if (next) { next.classList.add('active'); loadEpisode(parseInt(next.dataset.ep)); }
  } else if (action === 'del-scene') {
    scenes.splice(currentScene, 1);
    episodes[currentEpisode] = scenes;
    renderScenes();
    populateScenesList();
    syncToDoc();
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
      scenesPanel.classList.remove('open');
    });
    scenesList.appendChild(item);
  });
}

document.querySelectorAll('.episode-item').forEach(el => {
  el.addEventListener('click', () => {
    const ep = parseInt(el.dataset.ep);
    document.querySelectorAll('.episode-item').forEach(i => i.classList.remove('active'));
    el.classList.add('active');
    menu.classList.remove('open');
    loadEpisode(ep);
  });
});

async function loadEpisode(ep) {
  currentEpisode = ep;
  currentScene = 0;
  if (ep === 2 && !episodes[2]) {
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
  if (loadSavedState()) {
    // restored
  }
  if (editorMode) {
    document.querySelectorAll('.scene-page').forEach(p => {
    p.contentEditable = 'true';
    p.spellcheck = false;
  });
  }
  setTimeout(restoreBookmark, 300);
  setTimeout(restoreFromHash, 400);
}

function renderScenes() {
  sceneContainer.innerHTML = '';
  scenes.forEach((scene, idx) => {
    const page = document.createElement('div');
    page.className = 'scene-page' + (idx === 0 ? ' current' : ' next');
    page.dataset.idx = idx;
    page.innerHTML = `<div class="scene-inner"><h2 class="scene-title">${escapeHtml(scene.title)}</h2>` + renderBlocks(scene.blocks) +
      `<div class="rate-wrap" style="margin-top:3rem; text-align:center;">
        <button class="rate-btn" data-scene="${idx}" style="background:transparent; border:1px solid #444; color:#aaa; padding:0.6rem 1.4rem; font-family:inherit; cursor:pointer; border-radius:4px; letter-spacing:0.05em;">оценить</button>
      </div></div>`;
    sceneContainer.appendChild(page);
  });
  // Add example footnotes to first scene for demo
  if (currentEpisode === 2 && scenes.length > 0) {
    addDemoFootnotes();
  }
  updateNav();
  if (editorMode) {
    document.querySelectorAll('.scene-page').forEach(p => {
    p.contentEditable = 'true';
    p.spellcheck = false;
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
  return str.replace(/[&<>"']/g, m => ({
    '&': '&',
    '<': '<',
    '>': '>',
    '"': '"',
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

// Footnotes
document.addEventListener('click', e => {
  const fn = e.target.closest('.footnote, .technique');
  if (fn) {
    e.stopPropagation();
    const title = fn.classList.contains('technique') ? 'Приём' : 'Сноска';
    openNote(fn.dataset.note || '', title, fn);
  } else if (noteOpen && !e.target.closest('#note-panel')) {
    closeNote();
  }
});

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

let fnInsertType = null;
document.getElementById('fn-insert-img')?.addEventListener('click', () => { fnInsertType = 'img'; document.getElementById('url-plaque').style.display = 'block'; document.getElementById('url-input').focus(); });
document.getElementById('fn-insert-song')?.addEventListener('click', () => { fnInsertType = 'song'; document.getElementById('url-plaque').style.display = 'block'; document.getElementById('url-input').focus(); });
document.getElementById('fn-insert-yt')?.addEventListener('click', () => { fnInsertType = 'yt'; document.getElementById('url-plaque').style.display = 'block'; document.getElementById('url-input').focus(); });
document.getElementById('fn-insert-link')?.addEventListener('click', () => { fnInsertType = 'link'; document.getElementById('url-plaque').style.display = 'block'; document.getElementById('url-input').focus(); });

const origUrlOk = document.getElementById('url-ok');
if (origUrlOk) origUrlOk.addEventListener('click', () => {
  if (!fnInsertType) return;
  const url = document.getElementById('url-input').value.trim();
  if (!url) { document.getElementById('url-plaque').style.display = 'none'; fnInsertType = null; return; }
  const editor = document.getElementById('fn-editor');
  if (fnInsertType === 'img') {
    const img = document.createElement('img');
    img.src = url;
    img.style.maxWidth = '100%';
    img.style.borderRadius = '3px';
    img.style.margin = '0.4rem 0';
    insertAtCursor(editor, img);
  } else if (fnInsertType === 'song') {
    const audio = document.createElement('audio');
    audio.src = url;
    audio.controls = true;
    audio.style.width = '100%';
    audio.style.margin = '0.4rem 0';
    insertAtCursor(editor, audio);
  } else if (fnInsertType === 'yt') {
    const id = url.match(/(?:v=|youtu\.be\/)([^&]+)/)?.[1];
    if (id) {
      const iframe = document.createElement('iframe');
      iframe.src = 'https://www.youtube.com/embed/' + id;
      iframe.style.width = '100%';
      iframe.style.height = '180px';
      iframe.style.border = 'none';
      iframe.style.borderRadius = '3px';
      iframe.style.margin = '0.4rem 0';
      insertAtCursor(editor, iframe);
    }
  } else if (fnInsertType === 'link') {
    const a = document.createElement('a');
    a.href = url;
    a.textContent = url;
    a.target = '_blank';
    a.style.color = '#d4af37';
    insertAtCursor(editor, a);
  }
  document.getElementById('url-plaque').style.display = 'none';
  fnInsertType = null;
  fileMode = false;
  selectedFile = null;
});
const fnEditor = document.getElementById('fn-editor');
if (fnEditor) fnEditor.addEventListener('paste', async e => {
  const items = e.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      e.preventDefault();
      const file = item.getAsFile();
      if (!file) continue;
      const dataUrl = await resizeImage(file);
      const img = document.createElement('img');
      img.src = dataUrl;
      img.style.maxWidth = '100%';
      img.style.height = 'auto';
      img.style.display = 'block';
      img.style.margin = '0.6rem 0';
      img.style.borderRadius = '3px';
      document.getElementById('fn-editor').appendChild(img);
      return;
    }
  }
});

let currentFnType = 'footnote';
const fnTypeBtns = document.querySelectorAll('.fn-type');
if (fnTypeBtns.length) {
  fnTypeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.fn-type').forEach(b => {
        b.classList.remove('active');
        b.style.background = b.dataset.type === 'technique' ? '#1a1e2a' : '#1a1a1e';
        b.style.borderColor = b.dataset.type === 'technique' ? '#3a4a5a' : '#333';
        b.style.color = b.dataset.type === 'technique' ? '#a0b8c8' : '#888';
      });
      btn.classList.add('active');
      btn.style.background = btn.dataset.type === 'technique' ? '#2a3a4a' : '#2a2a1e';
      btn.style.borderColor = btn.dataset.type === 'technique' ? '#5a7a8a' : '#5a5420';
      btn.style.color = '#ddd';
      currentFnType = btn.dataset.type;
    });
  });
}

const fnSaveBtn = document.getElementById('fn-save');
if (fnSaveBtn) fnSaveBtn.addEventListener('click', () => {
  if (!pendingFootnoteRange) return;
  const html = document.getElementById('fn-editor').innerHTML.trim();
  if (!html) { closeFootnoteEditor(); return; }
  const span = document.createElement('span');
  span.className = currentFnType === 'technique' ? 'technique' : 'footnote';
  span.dataset.type = currentFnType;
  span.dataset.note = html;
  try {
    span.appendChild(pendingFootnoteRange.extractContents());
    pendingFootnoteRange.insertNode(span);
  } catch (e) {
    const frag = pendingFootnoteRange.extractContents();
    span.appendChild(frag);
    pendingFootnoteRange.insertNode(span);
  }
  closeFootnoteEditor();
  saveState();
});

function closeFootnoteEditor() {
  document.getElementById('footnote-editor').style.display = 'none';
  document.getElementById('fn-editor').innerHTML = '';
  pendingFootnoteRange = null;
}

const fnCancel = document.getElementById('fn-cancel');
const fnCancel2 = document.getElementById('fn-cancel2');
if (fnCancel) fnCancel.addEventListener('click', closeFootnoteEditor);
if (fnCancel2) fnCancel2.addEventListener('click', closeFootnoteEditor);

// Also update openNote to render HTML (including images)
let currentNoteSpan = null;

function openNote(html, title, sourceSpan) {
  const content = document.getElementById('note-content');
  content.innerHTML = html || '';
  content.querySelectorAll('img').forEach(img => {
    img.style.maxWidth = '100%';
    img.style.height = 'auto';
    img.style.display = 'block';
    img.style.margin = '0.6rem 0';
    img.style.borderRadius = '3px';
  });
  document.getElementById('note-title').textContent = title || 'Сноска';
  document.getElementById('note-panel').classList.add('open');
  document.getElementById('main').classList.add('note-open');
  noteOpen = true;
  currentNoteSpan = sourceSpan || null;

  if (editorMode) {
    content.contentEditable = 'true';
    content.style.outline = '1px dashed #333';
    content.style.padding = '0.6rem';
    content.style.minHeight = '120px';
    document.getElementById('note-actions').style.display = 'flex';
  } else {
    content.contentEditable = 'false';
    content.style.outline = 'none';
    document.getElementById('note-actions').style.display = 'none';
  }
}
document.getElementById('note-save')?.addEventListener('click', () => {
  if (!currentNoteSpan) return;
  const html = document.getElementById('note-content').innerHTML.trim();
  currentNoteSpan.dataset.note = html;
  saveState();
  document.getElementById('note-actions').style.display = 'none';
  document.getElementById('note-content').contentEditable = 'false';
  document.getElementById('note-content').style.outline = 'none';
});

document.getElementById('note-cancel')?.addEventListener('click', () => {
  if (currentNoteSpan) {
    document.getElementById('note-content').innerHTML = currentNoteSpan.dataset.note || '';
  }
  document.getElementById('note-actions').style.display = 'none';
  document.getElementById('note-content').contentEditable = 'false';
  document.getElementById('note-content').style.outline = 'none';
  closeNote();
});

function closeNote() {
  notePanel.classList.remove('open');
  main.classList.remove('note-open');
  noteOpen = false;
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
const DOC_WEBAPP_URL = 'https://script.google.com/macros/s/AKfycbxL475ZOZKczULbyWttp4vcZ921mLcJnVFTei8jPdmIGopCl06eivtlIa_MU4LVuT6s/exec';

function syncToDoc() {
  if (!DOC_WEBAPP_URL) return;
  const version = new Date().toISOString().slice(0, 16);
  const text = scenes.map(s => '## ' + s.title + '\n\n' + s.blocks.map(b => b.text).join('\n\n')).join('\n\n---\n\n');
  fetch(DOC_WEBAPP_URL, {
    method: 'POST',
    mode: 'no-cors',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: SHEET_TOKEN, version, text })
  }).catch(() => {});
}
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
  if (rateInsertType === 'img') {
    const img = document.createElement('img');
    img.src = url;
    img.style.maxWidth = '100%';
    img.style.borderRadius = '3px';
    img.style.margin = '0.3rem 0';
    insertAtCursor(box, img);
  } else if (rateInsertType === 'link') {
    const a = document.createElement('a');
    a.href = url;
    a.textContent = url;
    a.target = '_blank';
    a.style.color = '#d4af37';
    insertAtCursor(box, a);
  } else if (rateInsertType === 'yt') {
    const id = url.match(/(?:v=|youtu\.be\/)([^&]+)/)?.[1];
    if (id) {
      const iframe = document.createElement('iframe');
      iframe.src = 'https://www.youtube.com/embed/' + id;
      iframe.style.width = '100%';
      iframe.style.height = '120px';
      iframe.style.border = 'none';
      iframe.style.borderRadius = '3px';
      iframe.style.margin = '0.3rem 0';
      insertAtCursor(box, iframe);
    }
  }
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

function showBookmarkRibbon(page, y) {
  document.querySelectorAll('.bookmark-ribbon').forEach(r => r.remove());
  const inner = page.querySelector('.scene-inner') || page;
  const ribbon = document.createElement('div');
  ribbon.className = 'bookmark-ribbon';
  ribbon.title = 'двойной клик — снять';
  const pageRect = page.getBoundingClientRect();
  const btnY = y;
  const relativeY = btnY - pageRect.top + page.scrollTop;
  const h = Math.max(100, relativeY);
  const segments = 24;
  const segH = h / segments;
  ribbon.innerHTML = `<svg viewBox="0 0 24 ${h + 30}" preserveAspectRatio="none" style="width:100%;height:100%">
    <path id="ribbonPath" fill="#c0392b"/>
  </svg>`;
  ribbon.style.height = h + 'px';
  ribbon.addEventListener('dblclick', () => { ribbon.remove(); clearBookmark(); });
  inner.appendChild(ribbon);
  ribbon.style.height = h + 'px';

  // Verlet cloth strip
  const points = [];
  for (let i = 0; i <= segments; i++) {
    points.push({ x: 12, y: i * segH, px: 12, py: i * segH, pin: i === 0 });
  }
  const path = ribbon.querySelector('#ribbonPath');
  let mx = 0, my = 0, mdown = false;
  ribbon.addEventListener('mousemove', e => {
    const rect = ribbon.getBoundingClientRect();
    mx = ((e.clientX - rect.left) / rect.width) * 24;
    my = ((e.clientY - rect.top) / rect.height) * h;
    mdown = true;
  });
  ribbon.addEventListener('mouseleave', () => mdown = false);

  function sim() {
    if (!ribbon.isConnected) return;
    for (let p of points) {
      if (p.pin) continue;
      const vx = (p.x - p.px) * 0.98;
      const vy = (p.y - p.py) * 0.98;
      p.px = p.x; p.py = p.y;
      p.x += vx;
      p.y += vy + 0.15;
      if (mdown) {
        const dx = p.x - mx, dy = p.y - my;
        const d = Math.hypot(dx, dy);
        if (d < 30) { p.x -= dx * 0.15; p.y -= dy * 0.08; }
      }
    }
    for (let iter = 0; iter < 3; iter++) {
      for (let i = 0; i < points.length - 1; i++) {
        const a = points[i], b = points[i+1];
        const dx = b.x - a.x, dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 1;
        const diff = (segH - dist) / dist * 0.5;
        if (!a.pin) { a.x -= dx * diff; a.y -= dy * diff; }
        if (!b.pin) { b.x += dx * diff; b.y += dy * diff; }
      }
    }
    const last = points[points.length-1];
    const notch = 22;
    const d = `M${points[0].x-9},${points[0].y} ` + points.map(p => `L${p.x-9},${p.y}`).join(' ') +
              ` L${last.x-9},${last.y} L${last.x},${last.y-notch} L${last.x+9},${last.y} ` +
              points.slice().reverse().map(p => `L${p.x+9},${p.y}`).join(' ') + ' Z';
    if (path) path.setAttribute('d', d);
    requestAnimationFrame(sim);
  }
  sim();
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
  bookmarkBtn.addEventListener('mouseenter', () => { window._bmDrag = true; showBookmarkArrows(); });
  document.addEventListener('mousemove', e => {
    if (!window._bmDrag) return;
    const rect = bookmarkBtn.getBoundingClientRect();
    if (e.clientX > rect.right + 30) { window._bmDrag = false; hideBookmarkArrows(); return; }
    bookmarkBtn.style.top = Math.max(50, Math.min(window.innerHeight - 40, e.clientY)) + 'px';
    showBookmarkArrows();
  });
  bookmarkBtn.addEventListener('mouseleave', e => {
    if (e.clientX > bookmarkBtn.getBoundingClientRect().right) { window._bmDrag = false; hideBookmarkArrows(); }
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
  a.download = 'bookmark.url';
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
  if (!commentsEnabled) document.getElementById('comment-panel').classList.remove('open');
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
    document.getElementById('comment-input-plaque').style.display = 'block';
    document.getElementById('comment-input').focus();
  }
  document.getElementById('sel-menu').style.display = 'none';
});

document.addEventListener('mousedown', e => {
  if (!e.target.closest('#sel-menu') && !e.target.closest('#comment-input-plaque')) {
    document.getElementById('sel-menu').style.display = 'none';
  }
});

document.getElementById('comment-ok')?.addEventListener('click', () => {
  const comment = document.getElementById('comment-input').value.trim();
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
});

document.getElementById('comment-cancel')?.addEventListener('click', () => {
  document.getElementById('comment-input-plaque').style.display = 'none';
  pendingCommentRange = null;
});

document.addEventListener('click', e => {
  if (!commentsEnabled) return;
  const mark = e.target.closest('.comment-mark');
  if (mark) {
    e.stopPropagation();
    document.getElementById('comment-text').textContent = mark.dataset.comment || '';
    document.getElementById('comment-meta').textContent = (mark.dataset.reader || '') + ' · ' + (mark.dataset.ts || '').slice(0, 16).replace('T', ' ');
    document.getElementById('comment-panel').classList.add('open');
  } else if (!e.target.closest('#comment-panel')) {
    document.getElementById('comment-panel').classList.remove('open');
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
window.togglePlay = function(btn) {
  const audio = btn.closest('.player').querySelector('audio');
  if (!audio) return;
  if (!audio.src || audio.src === location.href) { btn.textContent = '!'; return; }
  if (audio.paused) {
    audio.play().then(() => { btn.textContent = '⏸'; }).catch(() => { btn.textContent = '✕'; });
  } else {
    audio.pause();
    btn.textContent = '▶';
  }
};
window.seek = function(input) {
  const audio = input.closest('.player').querySelector('audio');
  audio.currentTime = (input.value / 100) * audio.duration;
};
window.setVolume = function(input) {
  const audio = input.closest('.player').querySelector('audio');
  audio.volume = input.value;
};
// Auto-update timeline
setInterval(() => {
  document.querySelectorAll('.player audio').forEach(audio => {
    if (!audio.paused && audio.duration) {
      const player = audio.closest('.player');
      const tl = player.querySelector('.timeline');
      const time = player.querySelector('.time');
      tl.value = (audio.currentTime / audio.duration) * 100;
      const fmt = s => Math.floor(s/60) + ':' + String(Math.floor(s%60)).padStart(2,'0');
      time.textContent = fmt(audio.currentTime) + ' / ' + fmt(audio.duration);
    }
  });
}, 500);

let currentFx = null;
let fxRange = null;
document.querySelectorAll('[data-fx]').forEach(btn => {
  btn.addEventListener('click', () => {
    const sel = window.getSelection();
    if (!sel.rangeCount || sel.isCollapsed) return;
    currentFx = btn.dataset.fx;
    fxRange = sel.getRangeAt(0).cloneRange();
    document.getElementById('fx-title').textContent = currentFx === 'scramble' ? 'Рандомизация' : currentFx === 'glitch' ? 'Глитч' : 'Цензура';
    document.getElementById('fx-scramble-opts').style.display = currentFx === 'scramble' ? 'block' : 'none';
    document.getElementById('fx-glitch-opts').style.display = currentFx === 'glitch' ? 'block' : 'none';
    document.getElementById('fx-censor-opts').style.display = currentFx === 'censor' ? 'block' : 'none';
    document.getElementById('fx-panel').style.display = 'block';
  });
});
document.getElementById('fx-apply')?.addEventListener('click', () => {
  if (!fxRange || !currentFx) return;
  const span = document.createElement('span');
  span.className = 'fx-' + currentFx;
  if (currentFx === 'scramble') {
    span.dataset.scramble = document.getElementById('fx-scramble-val').value;
    span.dataset.chance = document.getElementById('fx-chance-val').value;
  } else if (currentFx === 'glitch') {
    span.dataset.glitch = '1';
    span.dataset.glitchInt = document.getElementById('fx-glitch-val').value;
  } else if (currentFx === 'censor') {
    const size = parseInt(document.getElementById('fx-censor-val').value) || 6;
    span.dataset.censor = size;
    span.style.cssText = `display:inline; background:repeating-linear-gradient(90deg,#000 0px,#000 ${size}px,transparent ${size}px,transparent ${size*2}px),repeating-linear-gradient(#000 0px,#000 ${size}px,transparent ${size}px,transparent ${size*2}px); background-size:${size*2}px ${size*2}px; color:transparent; -webkit-background-clip:text; background-clip:text;`;
  }
  try {
    span.appendChild(fxRange.extractContents());
    fxRange.insertNode(span);
  } catch(e) {}
  document.getElementById('fx-panel').style.display = 'none';
  startEffects();
});

const CYR = 'абвгдежзийклмнопрстуфхцчшщъыьэюяё';
function scrambleText(el, intensity, chance) {
  if (window.getSelection().toString()) return;
  if (!el._orig) el._orig = el.textContent;
  const chars = [...el._orig];
  const n = Math.round(chars.length * intensity / 100);
  for (let i = 0; i < n; i++) {
    if (Math.random() * 100 > chance) continue;
    const idx = Math.floor(Math.random() * chars.length);
    if (/[а-яёА-ЯЁ]/.test(chars[idx])) {
      const upper = chars[idx] === chars[idx].toUpperCase();
      let ch = CYR[Math.floor(Math.random() * CYR.length)];
      chars[idx] = upper ? ch.toUpperCase() : ch;
    }
  }
  el.textContent = chars.join('');
  setTimeout(() => { if (!window.getSelection().toString()) el.textContent = el._orig; }, 150);
}

let glitchCanvas = null;
let glitchBuf = null;

function ensureGlitchCanvas() {
  if (glitchCanvas) return glitchCanvas;
  glitchCanvas = document.createElement('canvas');
  glitchCanvas.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:5;mix-blend-mode:screen;opacity:0;transition:opacity 0.3s;';
  glitchCanvas.width = window.innerWidth;
  glitchCanvas.height = window.innerHeight;
  document.body.appendChild(glitchCanvas);
  glitchBuf = document.createElement('canvas');
  glitchBuf.width = glitchCanvas.width;
  glitchBuf.height = glitchCanvas.height;
  return glitchCanvas;
}

function shiftChannels(src, dst, w, h, px) {
  const dx = Math.max(1, Math.round(px));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const xr = Math.min(w - 1, x + dx);
      const xb = Math.max(0, x - dx);
      const ir = (y * w + xr) * 4;
      const ib = (y * w + xb) * 4;
      dst[i] = src[ir];
      dst[i + 1] = src[i + 1];
      dst[i + 2] = src[ib + 2];
      dst[i + 3] = src[i + 3];
    }
  }
}

function waveRows(src, dst, w, h, amp, phase) {
  const a = Math.round(amp);
  for (let y = 0; y < h; y++) {
    const off = Math.round(Math.sin(y * 0.11 + phase) * a);
    for (let x = 0; x < w; x++) {
      const sx = Math.max(0, Math.min(w - 1, x + off));
      const s = (y * w + sx) * 4;
      const d = (y * w + x) * 4;
      dst[d] = src[s]; dst[d+1] = src[s+1]; dst[d+2] = src[s+2]; dst[d+3] = src[s+3];
    }
  }
}

function sliceBands(src, dst, w, h, amount) {
  dst.set(src);
  const band = 4 + Math.floor(Math.random() * 8);
  const max = Math.max(2, Math.round(w * 0.08 * amount));
  for (let y = 0; y < h; y += band) {
    if (Math.random() > 0.3 + amount * 0.4) continue;
    const shift = Math.floor(Math.random() * max) * (Math.random() > 0.5 ? 1 : -1);
    const end = Math.min(h, y + band);
    for (let yy = y; yy < end; yy++) {
      for (let x = 0; x < w; x++) {
        const sx = (x + shift + w) % w;
        const s = (yy * w + sx) * 4;
        const d = (yy * w + x) * 4;
        dst[d] = src[s]; dst[d+1] = src[s+1]; dst[d+2] = src[s+2]; dst[d+3] = src[s+3];
      }
    }
  }
}

function drawGlitch(intensity) {
  const c = ensureGlitchCanvas();
  const ctx = c.getContext('2d');
  const amt = intensity / 100;
  c.style.opacity = amt * 0.5;
  ctx.clearRect(0, 0, c.width, c.height);

  const bands = Math.floor(amt * 12);
  for (let i = 0; i < bands; i++) {
    const y = Math.random() * c.height;
    const h = 2 + Math.random() * 8;
    const shift = (Math.random() - 0.5) * amt * 40;
    ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,0,0,${0.15 * amt})` : `rgba(0,255,255,${0.1 * amt})`;
    ctx.fillRect(shift, y, c.width, h);
  }

  if (amt > 0.3) {
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < amt * 6; i++) {
      const x = Math.random() * c.width;
      ctx.fillStyle = `rgba(${Math.random()>0.5?255:0},0,${Math.random()>0.5?255:0},${0.08 * amt})`;
      ctx.fillRect(x, 0, 2 + Math.random() * 4, c.height);
    }
    ctx.globalCompositeOperation = 'source-over';
  }
}

let effectsEnabled = true;
document.getElementById('fx-toggle')?.addEventListener('click', () => {
  effectsEnabled = !effectsEnabled;
  const btn = document.getElementById('fx-toggle');
  btn.style.color = effectsEnabled ? '#d4af37' : '#555';
  btn.title = effectsEnabled ? 'эффекты включены' : 'эффекты выключены';
  if (!effectsEnabled && glitchCanvas) glitchCanvas.style.opacity = '0';
});

function startEffects() {
  if (window._fxInterval) clearInterval(window._fxInterval);
  window._fxInterval = setInterval(() => {
    if (!effectsEnabled) return;
    document.querySelectorAll('[data-scramble]').forEach(el => {
      const intensity = parseInt(el.dataset.scramble) || 0;
      const chance = parseInt(el.dataset.chance) || 30;
      if (intensity > 0 && el.getBoundingClientRect().top < window.innerHeight && el.getBoundingClientRect().bottom > 0) {
        scrambleText(el, intensity, chance);
      }
    });
    const glitchEl = [...document.querySelectorAll('[data-glitch="1"]')].find(el => {
      const r = el.getBoundingClientRect();
      return r.top < window.innerHeight * 0.7 && r.bottom > window.innerHeight * 0.3;
    });
    if (glitchEl) {
      drawGlitch(parseInt(glitchEl.dataset.glitchInt) || 50);
    } else if (glitchCanvas) {
      glitchCanvas.style.opacity = '0';
    }
  }, 400);
}
startEffects();

loadEpisode(2);
