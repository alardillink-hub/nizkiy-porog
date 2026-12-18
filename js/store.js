// Хранение текста и вход редактора.
// Источник текста — Google-скрипт (backend/Code.gs): он отдаёт текст всем читателям
// и пересобирает гуглдок. Браузер редактора держит черновик, пока правка не дошла до сервера.

const API_URL = 'https://script.google.com/macros/s/AKfycbxwQ-W0itpOOeBmPsrflp4a5NITV19HF-KqYHNrLxot_dWN73yld1zqDF1ceWaDoVeG/exec';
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
  // эпизоды-черновики (не опубликованы); новые, ещё не сохранённые, помним в браузере
  epDraft: {},
  rev: {},               // номер версии каждого эпизода на сервере
  saving: false,
  again: false,
  saveTimer: null,
  docTimer: null,
  retryTimer: null
};

// ── Произведение и редакция ───────────────────────────────
// Область текста — «произведение/редакция». Берётся из адреса (?w=…&r=…), иначе — последняя открытая.
// «np/main» — «Низкий порог», основная редакция: исторические ключи хранения у неё без метки.
const SCOPE_DEFAULT = 'np/main';
const SCOPE = (function () {
  const ok = s => /^[a-z0-9]{1,16}\/[a-z0-9]{1,16}$/.test(s || '');
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const q = new URLSearchParams(location.search);
  const w = q.get('w');
  let r = q.get('r');
  if (w && !r) {
    // выбрали произведение — открываем редакцию, в которой были в прошлый раз, иначе первую
    r = get('np-red@' + w);
    if (!r) { try { const c = JSON.parse(get('np-catalog') || 'null'); const wk = c && c.find(x => x.id === w); r = wk && wk.reds[0] && wk.reds[0].id; } catch (e) {} }
    if (!r) r = w === 'np' ? 'main' : 'r1';
  }
  if (w && ok(w + '/' + r)) return w + '/' + r;
  const saved = get('np-scope');
  return ok(saved) ? saved : SCOPE_DEFAULT;
})();
const SCOPE_WORK = SCOPE.split('/')[0], SCOPE_RED = SCOPE.split('/')[1];
try { store.epDraft = JSON.parse(localStorage.getItem('np-epdraft@' + SCOPE) || '{}') || {}; } catch (e) {}
// главная — экран произведений (адрес без ?w): ни заставки, ни текста, пока не выбрали произведение
const IS_HOME = !new URLSearchParams(location.search).has('w') && !/^#bm=/.test(location.hash);
const IS_MAIN_SCOPE = SCOPE === SCOPE_DEFAULT;
function scopedKey(k) { return IS_MAIN_SCOPE ? k : k + '@' + SCOPE; }      // своё у каждой редакции
function workKey(k) { return SCOPE_WORK === 'np' ? k : k + '@' + SCOPE_WORK; } // своё у каждого произведения
try { localStorage.setItem('np-scope', SCOPE); localStorage.setItem('np-red@' + SCOPE_WORK, SCOPE_RED); } catch (e) {}

function draftKey(ep) { return scopedKey('nizkiy-porog-ep' + ep); }
function getToken() { return store.ls.get(TOKEN_KEY) || ''; }
function setToken(t) { if (t) store.ls.set(TOKEN_KEY, t); else store.ls.del(TOKEN_KEY); if (typeof syncEditorAccess === 'function') syncEditorAccess(); }
function hasToken() { return !!getToken(); }

// Ключ читателя: выдаётся сервером за пароль произведения, без него текст не отдаётся.
// У каждого произведения с паролем свой ключ; у «Низкого порога» — исторический np-reader-key.
const READER_KEY = 'np-reader-key';
const readerKeyName = w => (!w || w === 'np' ? READER_KEY : 'np-key@' + w);
function getReaderKey(w) { return store.ls.get(readerKeyName(w || SCOPE_WORK)) || ''; }
function setReaderKey(k, w) { const n = readerKeyName(w || SCOPE_WORK); if (k) store.ls.set(n, k); else store.ls.del(n); }
function accessKey(w) { return getReaderKey(w) || getToken(); }
function hasAccess() { return !!accessKey(); }
// Ключ больше не подходит (сменили пароль) — забываем и показываем заставку заново.
function onKeyRejected() {
  if (store.keyRejected) return;
  store.keyRejected = true;
  setReaderKey('');
  try { if ('caches' in window) caches.delete(CONTENT_CACHE); } catch (e) {}
  try { location.reload(); } catch (e) {}
}

async function enterSite(password, work) {
  work = work || SCOPE_WORK;
  let sid = ''; try { sid = sessionStorage.getItem('np-sid') || ''; } catch (e) {}
  const res = await apiPost({ action: 'enter', password, work, device: navigator.userAgent.slice(0, 120), sid,
    name: store.ls.get('nizkiy-reader-name') || '', screen: innerWidth + '×' + innerHeight });
  if (res && res.ok && res.key) {
    setReaderKey(res.key, work);
    if (res.editor) setToken(res.editor);
  }
  return res || { ok: false };
}

function apiGet(action) {
  if (/^(content|title|comments|scopedoc)\b/.test(action)) action += '&key=' + encodeURIComponent(accessKey());
  if (/^(content|title|comments|scopedoc|ratings)\b/.test(action) && !IS_MAIN_SCOPE) action += '&scope=' + encodeURIComponent(SCOPE);
  // редактору текст приходит с пометками на полях; читателю сервер их вырезает
  // и черновики (неопубликованное) — тоже только ему
  if (/^(content|catalog|title|comments|scopedoc)\b/.test(action) && hasToken()) action += '&token=' + encodeURIComponent(getToken());
  return fetch(API_URL + '?action=' + action + '&t=' + Date.now()).then(r => r.json());
}
const SCOPED_ACTIONS = ['save', 'delete_episode', 'comment', 'export', 'rate'];
function apiPost(body) {
  if (!IS_MAIN_SCOPE && body && SCOPED_ACTIONS.includes(body.action) && !body.scope) body.scope = SCOPE;
  return fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(body)
  }).then(r => r.json());
}

// ── Загрузка ──────────────────────────────────────────────

// Текст грузится только после заставки: startRemote() зовёт gate.js.
// Последний полученный текст лежит в кэше браузера: после перезагрузки он показывается сразу,
// а свежая версия приходит следом. Сервер, узнав версию из кэша, отвечает «без изменений» коротко.
const CONTENT_CACHE = 'np-content-v1';
let startRemote;
const gateOpen = new Promise(res => { startRemote = res; });
function readCachedContent() {
  if (!('caches' in window)) return Promise.resolve(null);
  return caches.open(CONTENT_CACHE).then(c => c.match(scopedKey('content'))).then(r => r ? r.json() : null)
    .then(d => (d && d.ok && d.episodes ? d : null)).catch(() => null);
}
function writeCachedContent(d) {
  if (!('caches' in window) || !d || !d.ok) return;
  caches.open(CONTENT_CACHE)
    .then(c => c.put(scopedKey('content'), new Response(JSON.stringify(d), { headers: { 'Content-Type': 'application/json' } })))
    .catch(() => {});
}
// после сохранения правок кэш тоже обновляем, иначе при перезагрузке мелькнёт старая версия
function patchCachedEpisode(ep, scenes, rev) {
  readCachedContent().then(d => {
    if (!d) return;
    d.episodes[ep] = Object.assign({}, d.episodes[ep] || {}, { scenes, rev });
    d.ver = 0; // версия с сервера неизвестна — в следующий раз пусть пришлёт целиком
    writeCachedContent(d);
  });
}
const cachedReady = gateOpen.then(readCachedContent);
// Экран текста открывается из-под завесы (js/veil.js) готовым: с текстом из кэша сразу, без кэша —
// когда придёт с сервера; и с оформленным титулом, а не заготовкой, которая потом перескакивает.
function holdContent() {
  if (!window.NPVeil) return;
  NPVeil.hold(cachedReady.then(c => c || remoteReady).catch(() => null));
  const de = document.documentElement;
  NPVeil.hold(new Promise(res => {
    if (de.classList.contains('title-ready')) return res();
    const mo = new MutationObserver(() => { if (de.classList.contains('title-ready')) { mo.disconnect(); res(); } });
    mo.observe(de, { attributes: true, attributeFilter: ['class'] });
  }));
}
const remoteReady = cachedReady
  .then(c => {
    // копия из кэша годится, только если она того же вида: с пометками для редактора, без — для читателя
    const fit = c && c.ver && (c.full !== false) === hasToken();
    return apiGet('content' + (fit ? '&since=' + c.ver : '')).then(data => (data && data.same && fit ? c : data));
  })
  .then(data => {
    if (data && data.error === 'key') { onKeyRejected(); return null; }
    if (data && data.error === 'draft') { location.replace(location.pathname); return null; } // ещё не опубликовано
    if (data && data.error === 'no_scope') { // редакцию удалили — к списку произведений
      try { localStorage.setItem('np-scope', SCOPE_DEFAULT); localStorage.removeItem('np-red@' + SCOPE_WORK); } catch (e) {}
      location.replace(location.pathname);
      return null;
    }
    if (data && data.ok) {
      store.remote = data;
      Object.keys(data.episodes || {}).forEach(ep => { store.rev[ep] = data.episodes[ep].rev; });
      writeCachedContent(data);
      if (typeof window.onFreshContent === 'function') setTimeout(() => window.onFreshContent(data), 0);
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
  // «что уже ушло на сервер» сохраняем: по нему после перезагрузки видно, дошла ли отправка
  const prev = dirty ? readDraft(ep) : null;
  store.ls.set(draftKey(ep), JSON.stringify({
    v: 2, ts: Date.now(), dirty: !!dirty, baseRev: store.rev[ep] || 0, scenes: scenesData, sent: prev && prev.sent || undefined
  }));
}
// отпечаток текста эпизода: совпадает — значит, это тот же текст
// сервер при сохранении вычищает из разметки опасное (cleanHtml_ в Code.gs) — сравниваем уже вычищенное
const HASH_BAD_TAGS = 'script|style|object|embed|applet|base|meta|link|form|frame|frameset|noscript|template|svg|math|xml|portal';
function cleanForHash(html) {
  let s = String(html || '');
  s = s.replace(new RegExp('<(' + HASH_BAD_TAGS + ')\\b[\\s\\S]*?<\\/\\1\\s*>', 'gi'), '');
  s = s.replace(new RegExp('<\\/?(' + HASH_BAD_TAGS + ')\\b[^>]*>', 'gi'), '');
  s = s.replace(/(\s|&quot;|\/)on[a-z]+\s*=\s*("[^"]*"|'[^']*'|&quot;[\s\S]*?&quot;|[^\s>]+)/gi, '$1');
  s = s.replace(/\ssrcdoc\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  s = s.replace(/\sformaction\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  s = s.replace(/(href|src|action|poster|data|xlink:href)\s*=\s*(["']|&quot;)?\s*(javascript|vbscript|data:text\/html|data:image\/svg)[^"'>\s]*/gi, '$1=$2#');
  return s;
}
function scenesHash(scenes) {
  const str = JSON.stringify((scenes || []).map(x => cleanForHash(x && x.html)));
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h * 33) ^ str.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36) + ':' + str.length;
}
// этот текст уже уходил отсюда на сервер?
function wasSent(d, h) { return !!(d && d.sent && (d.sent.h === h || (Array.isArray(d.sent.hs) && d.sent.hs.includes(h)))); }
// пометить в черновике, что вот этот текст отправлен на сервер
function markSent(ep, scenes, baseRev) {
  const d = readDraft(ep);
  if (!d) return;
  const h = scenesHash(scenes);
  // помним несколько последних отправок: при перезагрузке страница успевает отправить ещё раз
  const prev = d.sent && Array.isArray(d.sent.hs) ? d.sent.hs : (d.sent && d.sent.h ? [d.sent.h] : []);
  d.sent = { base: baseRev, h, hs: [h].concat(prev.filter(x => x !== h)).slice(0, 6), t: Date.now() };
  store.ls.set(draftKey(ep), JSON.stringify(d));
}

// Какой текст эпизода показывать: сервер, черновик редактора или запасной scenes.json.
// Возвращает массив сцен {title, html} либо null (тогда остаётся запасной вариант).
// Первый запрос текста сорвался (сеть, сервер Google на миг не ответил) — спрашиваем ещё раз,
// а не показываем «Текст не загрузился» до перезагрузки страницы.
async function refetchRemote(timeout) {
  try {
    const data = await Promise.race([apiGet('content'), new Promise(r => setTimeout(() => r(null), timeout))]);
    if (data && data.error === 'key') { onKeyRejected(); return null; }
    if (data && data.ok) {
      store.remote = data;
      Object.keys(data.episodes || {}).forEach(ep => { store.rev[ep] = data.episodes[ep].rev; });
      writeCachedContent(data);
    }
  } catch (e) {}
  return store.remote;
}

async function pickEpisodeData(ep) {
  // свежий ответ сервера ждём полсекунды; не успел — показываем текст из кэша браузера
  let remote = await waitRemote(500);
  // ответ мог обновиться после первой загрузки (повторный запрос, сохранения) — берём самый свежий
  if (store.remote && remote) remote = store.remote;
  store.fromCache = false;
  if (!remote) {
    const c = await cachedReady;
    // редактору нельзя показывать копию без пометок: первое же сохранение их бы стёрло
    if (c && c.episodes && c.episodes[ep] && !store.remote && !(hasToken() && c.full === false)) {
      remote = c;
      store.fromCache = true;
      store.cacheRev = c.episodes[ep].rev;
      if (store.rev[ep] == null) store.rev[ep] = c.episodes[ep].rev;
    } else remote = await waitRemote(20000);
  }
  if (!remote || !remote.episodes) remote = await refetchRemote(20000);
  const r = remote && remote.episodes && remote.episodes[ep];
  const draft = hasToken() ? readDraft(ep) : null;

  if (draft && draft.dirty && draft.scenes.length) {
    if (!r) { scheduleSave(); return draft.scenes; }
    if (!draft.legacy && draft.baseRev === r.rev) { scheduleSave(); return draft.scenes; }
    // Версия на сайте новее, чем та, от которой шли правки этого браузера. Чаще всего это наши же
    // правки: страницу закрыли или перезагрузили, отправка дошла, а ответ — уже нет. Проверяем по тексту.
    const siteH = scenesHash(r.scenes);
    if (!draft.legacy && siteH === scenesHash(draft.scenes)) { // на сайте ровно то, что здесь, — всё сохранено
      store.rev[ep] = r.rev;
      writeDraft(ep, r.scenes, false);
      return r.scenes;
    }
    if (!draft.legacy && wasSent(draft, siteH)) { // дошла наша отправка, а здесь правили ещё — досылаем
      store.rev[ep] = r.rev;
      writeDraft(ep, draft.scenes, true);
      scheduleSave();
      return draft.scenes;
    }
    // Настоящее расхождение: на сайте текст, которого этот браузер не отправлял
    const pick = await askConflict(ep, draft, r);
    if (pick === 'mine') { store.forceNext = true; scheduleSave(); return draft.scenes; }
    keepAside(ep, draft);
    writeDraft(ep, r.scenes, false);
    return r.scenes;
  }
  if (r) return r.scenes;
  // сервер так и не ответил — показываем последнюю копию из этого браузера, сохранять её не пытаемся
  if (!remote && draft && draft.scenes.length) { store.offlineCopy = true; return draft.scenes; }
  return null;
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
  el.title = text; // на телефоне строка обрезается — полный текст во всплывающей подсказке
  el.dataset.kind = kind || '';
}

// Вызывается после каждой правки в редакторе.
function saveState() {
  try {
    if (window.restoreScrambles) window.restoreScrambles();
    // Текст эпизода ещё не загружен (титул, заставка, «Текст не загрузился») — снимать нечего.
    // Иначе пустой снимок уходит на сервер и затирает сценарий.
    const box = document.getElementById('scene-container');
    if (!box || box.querySelector('.load-fail, .load-wait') || !box.querySelector('.scene-page')) return;
    const data = serializeEpisode(currentEpisode).map(s => ({ title: s.title, html: s.html }));
    if (!data.length && !store.allowEmpty) return;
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
  setSaveStatus('есть несохранённые правки…', 'wait');
  clearTimeout(store.saveTimer);
  store.saveTimer = setTimeout(flushSave, SAVE_DELAY);
}

function dirtyEpisodes() {
  const out = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i) || '';
    const m = k.match(/^nizkiy-porog-ep(\d+)(?:@(.+))?$/);
    if (m && (m[2] || SCOPE_DEFAULT) !== SCOPE) continue; // черновики других редакций сохраняются там, не здесь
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
    const titleDirty = store.ls.get(workKey('np-title-dirty')) === '1';
    const gateDirty = store.ls.get('np-gate-dirty') === '1';
    if (!eps.length && (titleDirty || gateDirty)) eps = [null];
    for (const ep of eps) {
      let draft = ep ? readDraft(ep) : null;
      const body = { action: 'save', token: getToken() };
      if (titleDirty && typeof collectTitle === 'function') body.title = collectTitle();
      if (gateDirty && window.Gate) body.gate = Gate.collect();
      // Последний рубеж: эпизод, в котором на сервере были сцены, пустым не отправляем,
      // если пользователь сам не удалил последнюю сцену.
      if (draft && (!Array.isArray(draft.scenes) || !draft.scenes.length) && !store.allowEmpty && (store.rev[ep] || 0) > 0) {
        console.warn('пустой эпизод ' + ep + ' не отправлен');
        store.ls.set(draftKey(ep), JSON.stringify(Object.assign({}, draft, { dirty: false })));
        draft = null;
        if (!body.title && !body.gate) continue;
      } else if (draft) {
        Object.assign(body, {
          episode: ep, scenes: draft.scenes,
          baseRev: draft.legacy ? (store.rev[ep] || 0) : draft.baseRev,
          name: episodeName(ep), force: !!store.forceNext, draft: !!store.epDraft[ep]
        });
      }
      if (body.scenes) markSent(ep, body.scenes, body.baseRev);
      const res = await apiPost(body);
      if (res.error === 'auth') { onAuthLost(); return; }
      if (res.conflict) {
        const fresh = await apiGet('content').catch(() => null);
        const r = fresh && fresh.episodes && fresh.episodes[ep];
        // на сайте уже наш текст (дошла прошлая отправка) — просто принимаем его версию
        if (r && (scenesHash(r.scenes) === scenesHash(draft.scenes) || wasSent(draft, scenesHash(r.scenes)))) {
          store.rev[ep] = r.rev;
          const now = readDraft(ep);
          writeDraft(ep, (now || draft).scenes, scenesHash(r.scenes) !== scenesHash((now || draft).scenes));
          if (scenesHash(r.scenes) !== scenesHash((now || draft).scenes)) store.again = true;
          continue;
        }
        const pick = await askConflict(ep, draft, r);
        if (pick === 'mine') { store.forceNext = true; store.saving = false; return flushSave(); }
        keepAside(ep, draft);
        await reloadFromServer(ep);
        continue;
      }
      if (!res.ok) throw new Error(res.error || 'save failed');
      store.ls.del(workKey('np-title-dirty'));
      if (gateDirty) store.ls.del('np-gate-dirty');
      if (draft) {
        store.rev[ep] = res.rev;
        const now = readDraft(ep);
        // если за время запроса текст опять поменялся, черновик остаётся «грязным»
        const changed = now && JSON.stringify(now.scenes) !== JSON.stringify(draft.scenes);
        store.ls.set(draftKey(ep), JSON.stringify({ v: 2, ts: Date.now(), dirty: !!changed, baseRev: res.rev, scenes: (now || draft).scenes }));
        patchCachedEpisode(ep, draft.scenes, res.rev);
        if (store.remote && store.remote.episodes) store.remote.episodes[ep] = Object.assign({}, store.remote.episodes[ep] || {}, { scenes: draft.scenes, rev: res.rev });
        if (changed) store.again = true;
      }
    }
    store.forceNext = false;
    store.allowEmpty = false;
    setSaveStatus('сохранено · гугл-док обновится через минуту', 'ok');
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
    if (!hasToken()) return;
    const asked = Date.now();
    // после пересборки — сказать, обновился ли гугл-док (видно в строке редактора)
    apiPost({ action: 'doc', token: getToken() })
      .then(() => apiGet('status'))
      .then(st => {
        const el = document.getElementById('save-status');
        if (!st || !el || el.dataset.kind !== 'ok') return; // уже новые правки — не перебиваем
        if (st.docError) setSaveStatus('сохранено · гугл-док не обновился', 'bad');
        else if (st.docBuiltAt >= asked - 120000 && !st.docDirty) {
          const t = new Date(st.docBuiltAt);
          setSaveStatus('сохранено · гугл-док обновлён в ' + t.getHours() + ':' + String(t.getMinutes()).padStart(2, '0'), 'ok');
        }
      })
      .catch(() => {});
  }, DOC_DELAY);
}

// Старое имя функции: часть кода всё ещё зовёт её после правок.
function syncToDoc() { scheduleSave(); }

// Страницу закрывают — отправляем то, что не успело уйти.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'hidden' || !hasToken()) return;
  dirtyEpisodes().forEach(ep => {
    const d = readDraft(ep);
    if (!d || d.legacy || !Array.isArray(d.scenes) || (!d.scenes.length && !store.allowEmpty)) return;
    const body = JSON.stringify({ action: 'save', token: getToken(), episode: ep, scenes: d.scenes, baseRev: d.baseRev, name: episodeName(ep), scope: IS_MAIN_SCOPE ? undefined : SCOPE, draft: !!store.epDraft[ep] });
    markSent(ep, d.scenes, d.baseRev); // ответа не будет — запомним, что именно отправили
    try { navigator.sendBeacon(API_URL, new Blob([body], { type: 'text/plain;charset=utf-8' })); } catch (e) {}
  });
});

function deleteEpisodeOnServer(ep) {
  store.ls.del(draftKey(ep));
  if (hasToken()) apiPost({ action: 'delete_episode', token: getToken(), episode: ep }).catch(() => {});
}

// ── Медиафайлы ────────────────────────────────────────────
// Аудио и видео с компьютера уходят на Google Диск (папка «Низкий порог — медиа»),
// в текст вставляется ссылка. Так текст не раздувается до десятков мегабайт.

const MEDIA_LIMITS = { audio: 20e6, video: 30e6 };
const MEDIA_EXT = {
  audio: { mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', opus: 'audio/ogg' },
  video: { mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', m4v: 'video/mp4', ogv: 'video/ogg' }
};

function mediaKindOf(file) {
  if (/^audio\//.test(file.type)) return 'audio';
  if (/^video\//.test(file.type)) return 'video';
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (MEDIA_EXT.audio[ext]) return 'audio';
  if (MEDIA_EXT.video[ext]) return 'video';
  return null;
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

// Возвращает { ok, url, preview, id, kind } или { ok:false, error, message }.
async function uploadMedia(file) {
  const kind = mediaKindOf(file);
  if (!kind) return { ok: false, error: 'bad_type', message: 'Это не аудио и не видео.' };
  if (file.size > MEDIA_LIMITS[kind]) {
    return { ok: false, error: 'too_big', message: 'Файл больше ' + MEDIA_LIMITS[kind] / 1e6 + ' МБ. Такой лучше залить на YouTube или Диск и вставить ссылкой.' };
  }
  if (!hasToken()) return { ok: false, error: 'auth', message: 'Нужно войти в редактор.' };
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const type = file.type || MEDIA_EXT[kind][ext] || (kind + '/octet-stream');
  let res;
  try {
    const data = await fileToBase64(file);
    res = await apiPost({ action: 'upload', token: getToken(), name: file.name, type, data });
  } catch (e) {
    return { ok: false, error: 'network', message: 'Нет связи с сервером, файл не загрузился.' };
  }
  if (res.error === 'auth') { onAuthLost(); return { ok: false, error: 'auth', message: 'Вход истёк, войди ещё раз.' }; }
  if (res.error === 'unknown') return { ok: false, error: 'old_script', message: 'В скрипте старая версия кода без загрузки файлов. Нужно вставить новый Code.gs и выпустить новую версию развёртывания.' };
  if (!res.ok) return { ok: false, error: res.error, message: 'Сервер не принял файл. Попробуй ещё раз; если повторится — пересохрани файл в MP3 или MP4. Код для разбора: ' + (res.error || 'нет') + '.' };
  return Object.assign({ kind }, res);
}

// Аудио с Диска: Диск запрещает проигрывать свои файлы на чужих сайтах,
// поэтому файл берём через скрипт и кладём в кэш браузера.
const driveUrls = new Map();   // id → Promise<blob-url>; общий для предзагрузки и нажатия
function driveAudioUrl(id) {
  if (!driveUrls.has(id)) {
    const p = loadDriveAudio(id);
    driveUrls.set(id, p);
    p.catch(() => driveUrls.delete(id)); // при ошибке можно попробовать снова
  }
  return driveUrls.get(id);
}
async function loadDriveAudio(id) {
  const key = new Request(location.origin + '/__np-media/' + encodeURIComponent(id));
  let blob = null;
  try { const c = await caches.open('np-media'); const hit = await c.match(key); if (hit) blob = await hit.blob(); } catch (e) {}
  if (!blob) {
    const r = await apiGet('media&id=' + encodeURIComponent(id));
    if (!r || !r.ok) throw new Error((r && r.error) || 'media');
    blob = await fetch('data:' + (r.type || 'audio/mpeg') + ';base64,' + r.data).then(x => x.blob());
    try { const c = await caches.open('np-media'); await c.put(key, new Response(blob, { headers: { 'Content-Type': blob.type } })); } catch (e) {}
  }
  return URL.createObjectURL(blob);
}

// Предзагрузка: песня начинает грузиться, когда плеер появился на экране.
const drivePrefetch = ('IntersectionObserver' in window) ? new IntersectionObserver((entries) => {
  entries.forEach(e => {
    if (!e.isIntersecting) return;
    drivePrefetch.unobserve(e.target);
    const a = e.target.querySelector('audio[data-drive]');
    if (a) driveAudioUrl(a.dataset.drive).catch(() => {});
  });
}, { rootMargin: '200px' }) : null;

// Приводит аудио с Диска к одному жёлтому плееру. Чинит и то, что успела
// сохранить прошлая версия: плеер Диска вместо <audio>, голый <audio controls>.
function prepareDriveAudio(root) {
  (root || document).querySelectorAll('iframe').forEach(f => {
    const m = (f.getAttribute('src') || '').match(/drive\.google\.com\/file\/d\/([\w-]+)\/preview/);
    const id = f.dataset.drive || (m && m[1]);
    const isAudio = f.classList.contains('drive-audio') || f.closest('.player') || f.closest('figure[data-kind="audio"]');
    if (!id || !isAudio) return;
    const a = document.createElement('audio');
    a.dataset.drive = id;
    f.replaceWith(a);
  });
  (root || document).querySelectorAll('audio[data-drive]').forEach(a => {
    if (a.getAttribute('src')) { a.removeAttribute('src'); try { a.load(); } catch (e) {} }
    a.removeAttribute('controls');
    if (!a.closest('.player') && typeof buildPlayer === 'function') {
      const p = buildPlayer('', a.dataset.drive, a.dataset.name);
      a.replaceWith(p);
    }
  });
  if (drivePrefetch) (root || document).querySelectorAll('.player').forEach(p => { if (p.querySelector('audio[data-drive]')) drivePrefetch.observe(p); });
  // карточки песен из каталога
  if (window.NPSong) NPSong.hydrate(root);
}
const driveAudioFallback = prepareDriveAudio; // старое имя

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


// ── Восстановление из резервной копии ─────────────────────
// Файл данных сайта (или его копия) → эпизоды с текстом отправляются на сервер поверх текущих.
// Титул и заставку не трогаем.
(function () {
  const btn = document.getElementById('restore-btn'), input = document.getElementById('restore-file'), msg = document.getElementById('restore-msg');
  if (!btn || !input) return;
  const say = (t, bad) => { if (msg) { msg.textContent = t; msg.classList.toggle('is-bad', !!bad); } };
  btn.addEventListener('click', () => { if (!hasToken()) { say('Сначала войдите в редактор.', true); return; } input.value = ''; input.click(); });
  input.addEventListener('change', async () => {
    const f = input.files && input.files[0];
    if (!f) return;
    let data;
    try { data = JSON.parse(await f.text()); } catch (e) { say('Это не файл данных сайта.', true); return; }
    const eps = Object.keys((data && data.episodes) || {}).filter(ep => Array.isArray(data.episodes[ep].scenes) && data.episodes[ep].scenes.length);
    if (!eps.length) { say('В файле нет эпизодов с текстом.', true); return; }
    const when = data.updatedAt ? new Date(data.updatedAt).toLocaleString('ru-RU') : 'неизвестно когда';
    const list = eps.map(ep => 'эпизод ' + ep + ': ' + data.episodes[ep].scenes.length + ' сцен').join(', ');
    if (!confirm('Восстановить текст из копии (сохранена ' + when + ')?\n\n' + list + '\n\nТекущий текст этих эпизодов на сайте заменится текстом из копии. Нынешний не пропадёт: он остаётся в версиях файла «данные сайта» на Google Диске и в папке резервных копий.')) return;
    say('Восстанавливаю…');
    try {
      for (const ep of eps) {
        const src = data.episodes[ep];
        const res = await apiPost({ action: 'save', token: getToken(), episode: ep, scenes: src.scenes.map(s => ({ title: s.title || '', html: s.html || '' })), name: src.name || episodeName(ep), force: true });
        if (res.error === 'auth') { onAuthLost(); return; }
        if (!res.ok) throw new Error(res.error || 'save');
        store.rev[ep] = res.rev;
        store.ls.del(draftKey(ep));
      }
      say('Готово: ' + list + '. Перезагружаю страницу…');
      setTimeout(() => location.reload(), 1200);
    } catch (e) { console.error(e); say('Не получилось: ' + e.message + '. Проверьте связь и повторите.', true); }
  });
})();

// ── Картинки — на Google Диск ─────────────────────────────
// Любая картинка (файл, буфер, ссылка) кладётся в папку «Низкий порог — картинки», а в текст
// идёт её адрес на Диске. Картинка сразу встаёт локальной копией, адрес подменяется, когда она
// легла на Диск. Не легла — остаётся встроенной копией, как раньше.
const DRIVE_IMG = /^https:\/\/lh3\.googleusercontent\.com\/d\//;
function isDriveImage(src) { return DRIVE_IMG.test(src || ''); }
function imageAuth() { const t = getToken(), k = getReaderKey(); return Object.assign({ work: SCOPE_WORK }, t ? { token: t } : {}, k ? { key: k } : {}); }
// чужая картинка, которую скрипт скачать не смог (сайт не пускает), — копируем через браузер
function urlToDataUrl(src, max) {
  return new Promise(res => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => {
      try {
        const k = Math.min((max || 1600) / im.naturalWidth, (max || 1600) / im.naturalHeight, 1);
        const c = document.createElement('canvas');
        c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        res(c.toDataURL('image/jpeg', 0.88));
      } catch (e) { res(null); }
    };
    im.onerror = () => res(null);
    im.src = src;
  });
}
function blobToDataUrl(b) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });
}
// адрес с Диска подставляем, только когда картинка по нему действительно открывается
function canLoadImage(url, ms) {
  return new Promise(res => {
    const im = new Image(); let done = false;
    const end = v => { if (!done) { done = true; res(v); } };
    im.onload = () => end(im.naturalWidth > 0);
    im.onerror = () => end(false);
    setTimeout(() => end(false), ms || 20000);
    im.src = url;
  });
}
async function driveImage(input, name) {
  if (typeof input === 'string' && isDriveImage(input)) return { ok: true, url: input };
  const send = async (dataUrl) => {
    const m = /^data:(image\/[\w.+-]+);base64,(.+)$/.exec(dataUrl || '');
    if (!m) return null;
    return apiPost(Object.assign({ action: 'image', data: m[2], type: m[1], name: name || 'картинка' }, imageAuth()));
  };
  let r = null;
  try {
    if (input instanceof Blob) r = await send(await blobToDataUrl(input));
    else if (/^data:image\//.test(input)) r = await send(input);
    else if (/^https?:\/\//i.test(input)) {
      r = await apiPost(Object.assign({ action: 'image', url: input, name: name || 'картинка' }, imageAuth()));
      if (!r || !r.ok) r = await send(await urlToDataUrl(input));
    }
  } catch (e) { r = null; }
  if (!(r && r.ok && r.url)) return null;
  return (await canLoadImage(r.url)) ? r : null;
}
// одна картинка на странице: пока грузится — полупрозрачная, потом адрес с Диска
async function adoptImageEl(img, onChange) {
  const src = img.getAttribute('src') || '';
  if (!src || isDriveImage(src) || img.dataset.adopting || !/^(data:image\/|https?:\/\/)/i.test(src)) return null;
  img.dataset.adopting = '1';
  img.classList.add('img-uploading');
  const up = await driveImage(src, img.alt || 'картинка');
  img.classList.remove('img-uploading');
  delete img.dataset.adopting;
  if (up && up.url && img.getAttribute('src') === src) {
    img.src = up.url;
    if (up.id) img.dataset.drive = up.id;
    if (onChange) onChange(img);
  }
  return up;
}
function adoptImages(root, onChange) {
  if (!root) return Promise.resolve([]);
  const imgs = [...root.querySelectorAll('img')].filter(i => !i.closest('.np-dock, #works-screen, #gate, #title-screen'));
  return Promise.all(imgs.map(i => adoptImageEl(i, onChange)));
}

// ── Многоточие — три точки ────────────────────────────────
// Автозамена (Mac, Google Документы, телефоны) склеивает «...» в один знак «…», у которого точки
// стоят плотно. На сайте он всегда становится тремя обычными точками; курсор остаётся на месте.
function fixEllipses(root) {
  if (!root) return false;
  let changed = false;
  const sel = window.getSelection();
  const a = sel && sel.rangeCount ? [sel.anchorNode, sel.anchorOffset, sel.focusNode, sel.focusOffset] : null;
  const shift = (node, off) => off + 2 * (node.data.slice(0, off).split('…').length - 1);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const hits = [];
  for (let n; (n = walker.nextNode());) if (n.data.indexOf('…') >= 0 && !(n.parentElement && n.parentElement.closest('canvas, script, style'))) hits.push(n);
  hits.forEach(n => {
    const na = a && a[0] === n ? shift(n, a[1]) : null, nf = a && a[2] === n ? shift(n, a[3]) : null;
    n.data = n.data.replace(/…/g, '...');
    changed = true;
    if (na !== null || nf !== null) {
      try { sel.setBaseAndExtent(a[0], na !== null ? na : a[1], a[2], nf !== null ? nf : a[3]); } catch (e) {}
    }
  });
  // текст сносок лежит в атрибуте
  if (root.querySelectorAll) root.querySelectorAll('[data-note]').forEach(sp => {
    if (sp.dataset.note.indexOf('…') >= 0) { sp.dataset.note = sp.dataset.note.replace(/…/g, '...'); changed = true; }
  });
  return changed;
}

// ── Прозвища для читателей без имени ─────────────────────
// Браузер без имени получает постоянное прозвище из мира сериала: «Тихий модем», «Оранжевая куртка».
// Считается из его случайного номера (anon_…), поэтому одинаково везде и не меняется между визитами.
const GUEST_ADJ = [['бумажный', 'бумажная'], ['тихий', 'тихая'], ['оранжевый', 'оранжевая'], ['чугунный', 'чугунная'],
  ['лимонный', 'лимонная'], ['хрустальный', 'хрустальная'], ['пыльный', 'пыльная'], ['ночной', 'ночная'],
  ['сонный', 'сонная'], ['жестяной', 'жестяная'], ['полосатый', 'полосатая'], ['клетчатый', 'клетчатая'],
  ['вязаный', 'вязаная'], ['лаковый', 'лаковая'], ['дальний', 'дальняя'], ['запасной', 'запасная']];
const GUEST_NOUN = [['модем', 0], ['голубь', 0], ['кабель', 0], ['сервант', 0], ['монитор', 0], ['курсор', 0],
  ['чайник', 0], ['свитер', 0], ['волк', 0], ['наушник', 0], ['фикус', 0], ['трамвай', 0],
  ['батарея', 1], ['лимонница', 1], ['бабочка', 1], ['пылинка', 1], ['подушка', 1], ['куртка', 1],
  ['антенна', 1], ['дискета', 1], ['кнопка', 1], ['прядь', 1], ['табуретка', 1], ['лампочка', 1]];
function guestName(id) {
  let h = 0;
  for (const c of String(id || '')) h = (h * 131 + c.charCodeAt(0)) >>> 0;
  const n = GUEST_NOUN[h % GUEST_NOUN.length];
  const a = GUEST_ADJ[Math.floor(h / GUEST_NOUN.length) % GUEST_ADJ.length][n[1]];
  return a[0].toUpperCase() + a.slice(1) + ' ' + n[0];
}
const isGuestId = n => !n || /^anon(_|$)/.test(n) || n === 'аноним';
// как подписать читателя: имя, если он его вписал, иначе прозвище; guest — чтобы показать прозвище иначе, чем имя
function readerLabel(raw) {
  return isGuestId(raw) ? { name: raw && raw !== 'аноним' ? guestName(raw) : 'Гость', guest: true } : { name: String(raw), guest: false };
}

// ── Расхождение версий: понятный выбор вместо системного окна ──
// Правки этого браузера, от которых отказались, не пропадают: они откладываются (последние пять).
function keepAside(ep, draft) {
  try {
    const k = scopedKey('np-aside');
    const list = JSON.parse(store.ls.get(k) || '[]');
    list.unshift({ ep: String(ep), t: draft.ts || Date.now(), scenes: draft.scenes });
    store.ls.set(k, JSON.stringify(list.slice(0, 5)));
  } catch (e) {}
  renderAside();
  setTimeout(() => { if (window.DraftUI) DraftUI.toast('Правки этого браузера отложены — их можно вернуть', () => restoreAside(0), 'Вернуть'); }, 600);
}
function asideList() { try { return JSON.parse(store.ls.get(scopedKey('np-aside')) || '[]'); } catch (e) { return []; } }
// вернуть отложенное: правки снова становятся текстом эпизода и уходят на сайт
function restoreAside(i) {
  const list = asideList(), it = list[i];
  if (!it) return;
  list.splice(i, 1);
  store.ls.set(scopedKey('np-aside'), JSON.stringify(list));
  writeDraft(it.ep, it.scenes, true);
  store.forceNext = true;
  scheduleSave();
  renderAside();
  if (String(currentEpisode) === String(it.ep) && typeof loadEpisode === 'function') loadEpisode(+it.ep);
}
function renderAside() {
  const box = document.getElementById('aside-box'), ul = document.getElementById('aside-list');
  if (!box || !ul) return;
  const list = asideList();
  box.hidden = !list.length;
  ul.innerHTML = '';
  list.forEach((it, i) => {
    const li = document.createElement('li');
    const t = document.createElement('span');
    t.textContent = (typeof episodeName === 'function' ? episodeName(it.ep) : 'Эпизод ' + it.ep) + ' · ' + new Date(it.t).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'np-btn np-btn--small'; b.textContent = 'вернуть';
    b.addEventListener('click', () => restoreAside(i));
    li.append(t, b);
    ul.appendChild(li);
  });
}
document.addEventListener('DOMContentLoaded', renderAside);
setTimeout(renderAside, 0);
function askConflict(ep, draft, r) {
  return new Promise(resolve => {
    const fmt = t => {
      if (!t) return '';
      const d = new Date(t), now = new Date();
      const hm = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
      return d.toDateString() === now.toDateString() ? 'сегодня в ' + hm : d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }) + ' в ' + hm;
    };
    const name = typeof episodeName === 'function' ? episodeName(ep) : 'Эпизод ' + ep;
    const box = document.createElement('div');
    box.className = 'sync-plaque';
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'sync-h');
    box.setAttribute('aria-describedby', 'sync-d');
    const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    box.innerHTML =
      '<div class="sync-card">' +
        '<h3 id="sync-h">' + esc(name) + ': на сайте другая версия</h3>' +
        '<div id="sync-d">' +
          '<p>В этом браузере есть правки' + (draft.ts ? ' (' + esc(fmt(draft.ts)) + ')' : '') + ', которых нет на сайте. А текст на сайте тем временем изменился' + (r && r.updatedAt ? ' (' + esc(fmt(r.updatedAt)) + ')' : '') + ' — в другой вкладке или на другом устройстве.</p>' +
          '<p>Сохранить можно только одну из версий.</p>' +
        '</div>' +
        '<div class="sync-opts">' +
          '<button type="button" class="sync-btn" data-v="mine"><b>Отправить правки этого браузера</b><span>Они заменят текст на сайте.</span></button>' +
          '<button type="button" class="sync-btn" data-v="site"><b>Оставить версию с сайта</b><span>Правки этого браузера отложатся в резервную копию — их можно будет вернуть.</span></button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(box);
    const first = box.querySelector('[data-v=site]');
    setTimeout(() => first.focus(), 0);
    box.addEventListener('click', e => {
      const b = e.target.closest('[data-v]');
      if (!b) return;
      box.remove();
      resolve(b.dataset.v);
    });
    box.addEventListener('keydown', e => {
      if (e.key !== 'Tab') return;
      const bs = [...box.querySelectorAll('button')], i = bs.indexOf(document.activeElement);
      e.preventDefault();
      bs[(i + (e.shiftKey ? bs.length - 1 : 1)) % bs.length].focus();
    });
  });
}
