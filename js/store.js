// Хранение текста и вход редактора.
// Источник текста — Google-скрипт (backend/Code.gs): он отдаёт текст всем читателям
// и пересобирает гуглдок. Браузер редактора держит черновик, пока правка не дошла до сервера.

const API_URL = 'https://script.google.com/macros/s/AKfycbylm6W4ftu3PGjYMB8VSMhAFw4Mqxza5VYa0QsOZNca2v3vVEWKpuOTf95eld8LnRt_/exec';
const TOKEN_KEY = 'np-editor-token';
const SAVE_DELAY = 3000;      // мс тишины до отправки правки
const DOC_DELAY = 60000;      // мс тишины до пересборки гуглдока

const store = {
  ls: {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  },
  remote: null,          // ответ ?action=content
  rev: {},               // номер версии каждого эпизода на сервере
  saving: false,
  again: false,
  saveTimer: null,
  docTimer: null,
  retryTimer: null
};

function draftKey(ep) { return 'nizkiy-porog-ep' + ep; }
function getToken() { return store.ls.get(TOKEN_KEY) || ''; }
function setToken(t) { if (t) store.ls.set(TOKEN_KEY, t); else store.ls.del(TOKEN_KEY); }
function hasToken() { return !!getToken(); }

function apiGet(action) {
  return fetch(API_URL + '?action=' + action + '&t=' + Date.now()).then(r => r.json());
}
function apiPost(body) {
  return fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(body)
  }).then(r => r.json());
}

// ── Загрузка ──────────────────────────────────────────────

const remoteReady = apiGet('content')
  .then(data => {
    if (data && data.ok) {
      store.remote = data;
      Object.keys(data.episodes || {}).forEach(ep => { store.rev[ep] = data.episodes[ep].rev; });
    }
    return store.remote;
  })
  .catch(() => null);

// Ждём сервер не дольше timeout мс, чтобы читатель не смотрел на пустой экран.
function waitRemote(timeout) {
  return Promise.race([remoteReady, new Promise(r => setTimeout(() => r(null), timeout))]);
}

function readDraft(ep) {
  const raw = store.ls.get(draftKey(ep));
  if (!raw) return null;
  try {
    const d = JSON.parse(raw);
    if (Array.isArray(d)) {
      // черновик старой версии сайта: массив {title, html} или строк
      return {
        legacy: true, dirty: true, baseRev: 0, ts: 0,
        scenes: d.map(x => typeof x === 'string'
          ? { title: (x.match(/<h2[^>]*>([\s\S]*?)<\/h2>/) || [, ''])[1].replace(/<[^>]+>/g, ''), html: x }
          : { title: x.title || '', html: x.html || '' })
      };
    }
    return d && Array.isArray(d.scenes) ? d : null;
  } catch (e) { return null; }
}

function writeDraft(ep, scenesData, dirty) {
  store.ls.set(draftKey(ep), JSON.stringify({
    v: 2, ts: Date.now(), dirty: !!dirty, baseRev: store.rev[ep] || 0, scenes: scenesData
  }));
}

// Какой текст эпизода показывать: сервер, черновик редактора или запасной scenes.json.
// Возвращает массив сцен {title, html} либо null (тогда остаётся запасной вариант).
async function pickEpisodeData(ep) {
  const remote = await waitRemote(hasToken() ? 8000 : 2500);
  const r = remote && remote.episodes && remote.episodes[ep];
  const draft = hasToken() ? readDraft(ep) : null;

  if (draft && draft.dirty && draft.scenes.length) {
    if (!r) { scheduleSave(); return draft.scenes; }
    if (!draft.legacy && draft.baseRev === r.rev) { scheduleSave(); return draft.scenes; }
    const msg = draft.legacy
      ? 'В этом браузере есть текст, сохранённый старой версией сайта.\n\nОтправить его на сайт? Он заменит то, что сейчас видят читатели. «Отмена» — оставить версию с сайта.'
      : 'В этом браузере есть несохранённые правки, а на сайте за это время появилась другая версия (с другого устройства?).\n\nОК — оставить правки этого браузера и отправить их. Отмена — взять версию с сайта.';
    if (confirm(msg)) { store.forceNext = true; scheduleSave(); return draft.scenes; }
    writeDraft(ep, r.scenes, false);
    return r.scenes;
  }
  return r ? r.scenes : null;
}

function remoteTitle() {
  return waitRemote(2500).then(r => (r && r.title) || null);
}

function remoteEpisodeList() {
  return remoteReady.then(r => r ? Object.keys(r.episodes || {}).map(Number) : []);
}

// ── Сохранение ────────────────────────────────────────────

function setSaveStatus(text, kind) {
  const el = document.getElementById('save-status');
  if (!el) return;
  el.textContent = text;
  el.dataset.kind = kind || '';
}

// Вызывается после каждой правки в редакторе.
function saveState() {
  try {
    if (window.restoreScrambles) window.restoreScrambles();
    const data = serializeEpisode(currentEpisode).map(s => ({ title: s.title, html: s.html }));
    // держим модель в актуальном виде: на неё опираются список сцен и удаление сцены
    scenes.length = 0;
    data.forEach(s => scenes.push(s));
    episodes[currentEpisode] = scenes;
    writeDraft(currentEpisode, data, true);
    scheduleSave();
  } catch (e) { console.error(e); }
}

function scheduleSave() {
  if (!hasToken()) { setSaveStatus('не сохранено: нужен вход', 'bad'); return; }
  setSaveStatus('есть изменения…', 'wait');
  clearTimeout(store.saveTimer);
  store.saveTimer = setTimeout(flushSave, SAVE_DELAY);
}

function dirtyEpisodes() {
  const out = [];
  for (let i = 0; i < localStorage.length; i++) {
    const m = (localStorage.key(i) || '').match(/^nizkiy-porog-ep(\d+)$/);
    if (m) { const d = readDraft(m[1]); if (d && d.dirty) out.push(m[1]); }
  }
  return out;
}

async function flushSave() {
  clearTimeout(store.saveTimer);
  clearTimeout(store.retryTimer);
  if (!hasToken()) return;
  if (store.saving) { store.again = true; return; }
  store.saving = true;
  setSaveStatus('сохраняю…', 'wait');
  try {
    let eps = dirtyEpisodes();
    const titleDirty = store.ls.get('np-title-dirty') === '1';
    if (!eps.length && titleDirty) eps = [null];
    for (const ep of eps) {
      const draft = ep ? readDraft(ep) : null;
      const body = { action: 'save', token: getToken() };
      if (titleDirty && typeof collectTitle === 'function') body.title = collectTitle();
      if (draft) {
        Object.assign(body, {
          episode: ep, scenes: draft.scenes,
          baseRev: draft.legacy ? (store.rev[ep] || 0) : draft.baseRev,
          name: episodeName(ep), force: !!store.forceNext
        });
      }
      const res = await apiPost(body);
      if (res.error === 'auth') { onAuthLost(); return; }
      if (res.conflict) {
        const ok = confirm('Эпизод ' + ep + ' на сайте менялся с другого устройства.\n\nОК — заменить его правками из этого браузера. Отмена — загрузить версию с сайта (правки этого браузера пропадут).');
        if (ok) { store.forceNext = true; store.saving = false; return flushSave(); }
        await reloadFromServer(ep);
        continue;
      }
      if (!res.ok) throw new Error(res.error || 'save failed');
      store.ls.del('np-title-dirty');
      if (draft) {
        store.rev[ep] = res.rev;
        const now = readDraft(ep);
        // если за время запроса текст опять поменялся, черновик остаётся «грязным»
        const changed = now && JSON.stringify(now.scenes) !== JSON.stringify(draft.scenes);
        store.ls.set(draftKey(ep), JSON.stringify({ v: 2, ts: Date.now(), dirty: !!changed, baseRev: res.rev, scenes: (now || draft).scenes }));
        if (changed) store.again = true;
      }
    }
    store.forceNext = false;
    setSaveStatus('сохранено', 'ok');
    scheduleDocSync();
  } catch (e) {
    console.error(e);
    setSaveStatus('нет связи, повторю через 20 с', 'bad');
    store.retryTimer = setTimeout(flushSave, 20000);
  } finally {
    store.saving = false;
    if (store.again) { store.again = false; scheduleSave(); }
  }
}

async function reloadFromServer(ep) {
  const data = await apiGet('content');
  if (!data || !data.ok) return;
  store.remote = data;
  const r = data.episodes[ep];
  if (!r) return;
  store.rev[ep] = r.rev;
  writeDraft(ep, r.scenes, false);
  if (String(currentEpisode) === String(ep)) {
    episodes[ep] = r.scenes.slice();
    scenes = episodes[ep];
    renderScenes();
    populateScenesList();
    if (editorMode) enterEditor();
  }
}

function episodeName(ep) {
  const el = document.querySelector('.episode-item[data-ep="' + ep + '"] strong');
  return el ? el.textContent.trim() : 'Эпизод ' + ep;
}

// Пересборка гуглдока, когда правки на минуту затихли. Сервер и сам
// дособирает документ раз в 10 минут, так что это лишь ускорение.
function scheduleDocSync() {
  clearTimeout(store.docTimer);
  store.docTimer = setTimeout(() => {
    if (hasToken()) apiPost({ action: 'doc', token: getToken() }).catch(() => {});
  }, DOC_DELAY);
}

// Старое имя функции: часть кода всё ещё зовёт её после правок.
function syncToDoc() { scheduleSave(); }

// Страницу закрывают — отправляем то, что не успело уйти.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'hidden' || !hasToken()) return;
  dirtyEpisodes().forEach(ep => {
    const d = readDraft(ep);
    if (!d || d.legacy) return;
    const body = JSON.stringify({ action: 'save', token: getToken(), episode: ep, scenes: d.scenes, baseRev: d.baseRev, name: episodeName(ep) });
    try { navigator.sendBeacon(API_URL, new Blob([body], { type: 'text/plain;charset=utf-8' })); } catch (e) {}
  });
});

function deleteEpisodeOnServer(ep) {
  store.ls.del(draftKey(ep));
  if (hasToken()) apiPost({ action: 'delete_episode', token: getToken(), episode: ep }).catch(() => {});
}

// ── Вход ──────────────────────────────────────────────────

async function login(password) {
  const res = await apiPost({ action: 'login', password, device: navigator.userAgent.slice(0, 80) });
  if (res.ok && res.token) { setToken(res.token); return { ok: true }; }
  return { ok: false, error: res.error || 'wrong' };
}

function checkTokenInBackground() {
  if (!hasToken()) return;
  apiPost({ action: 'check', token: getToken() })
    .then(res => { if (res && res.ok === false) onAuthLost(); })
    .catch(() => {});
}

function logout() {
  const t = getToken();
  setToken('');
  if (t) apiPost({ action: 'logout', token: t }).catch(() => {});
  if (editorMode) exitEditor();
}

function onAuthLost() {
  setToken('');
  setSaveStatus('вход истёк — правки ждут в браузере', 'bad');
  if (typeof showLogin === 'function') showLogin('Вход истёк. Правки целы, войди ещё раз, и они уйдут на сайт.');
}
