/**
 * «Низкий порог» — серверная часть сайта (Google Apps Script).
 *
 * Что делает:
 *  - хранит текст всех эпизодов и титул в JSON-файле на Google Диске
 *    и отдаёт его сайту (GET ?action=content);
 *  - принимает правки только от вошедшего редактора;
 *  - пересобирает гуглдок «Низкий порог: в работе» из текста сайта;
 *  - раз в час кладёт резервную копию JSON в папку «Низкий порог — резервные копии»;
 *  - хранит обсуждения читателей (комментарии и ответы) в отдельном JSON-файле
 *    «Низкий порог — комментарии.json»; писать может любой вошедший читатель,
 *    удалять — только редактор; раз в час кладёт копию в «… — резервные копии комментариев»;
 *  - аудио и видео, загруженные с компьютера, кладёт в папку «Низкий порог — медиа»
 *    с доступом по ссылке и отдаёт сайту ссылку на файл;
 *  - хранит каталог произведений: текстовых (эпизоды, редакции) и музыкальных (альбомы, песни);
 *    у каждого — открыт всем или свой пароль («Низкий порог» — пароль читателей с заставки);
 *  - ведёт историю входов: посещения и неверные пароли («Низкий порог — история входов.json», 90 дней).
 *
 * Безопасность: HTML от редактора и читателей чистится от кода (cleanHtml_), имена — от тегов (plain_);
 * перебор паролей ограничен, частые запросы от читателей тоже (rate_); ошибки наружу не отдаются.
 *
 * Первая настройка:
 *  1. Впиши пароль в NEW_PASSWORD ниже, выбери функцию «установитьПароль» и нажми «Выполнить».
 *     Потом сотри пароль из NEW_PASSWORD и сохрани.
 *  2. Выбери функцию «настроить» и нажми «Выполнить» (создаст файл данных и таймер для гуглдока).
 *  3. Развертывание → Управление развертываниями → карандаш → Версия: «Новая версия» → Развернуть.
 *     Адрес веб-приложения должен остаться прежним.
 *
 * Прочее:
 *  - «выйтиВезде» — разлогинить все браузеры (например, если потерял ноутбук).
 *  - «собратьДокСейчас» — пересобрать гуглдок вручную.
 */

const DOC_ID = '1ybc1Bitzs7KwUvvRiN7O030IVbhMKbaZMtgnQaerlAE';
const NEW_PASSWORD = '';            // только на время запуска «установитьПароль»
// Пароль для читателей (вход на сайт). Если в настройках скрипта его ещё нет, берётся отсюда
// при первом обращении. Потом его можно сменить на сайте: редактор → «заставка» → «пароль для входа».
const READER_PASSWORD_INIT = '';
const SESSION_DAYS = 365;           // сколько помнить браузер без входа
const MAX_SESSIONS = 20;
const STORE_NAME = 'Низкий порог — данные сайта.json';
const BACKUP_FOLDER = 'Низкий порог — резервные копии';
const BACKUP_KEEP = 72;
const MEDIA_FOLDER = 'Низкий порог — медиа';
const MEDIA_MAX = 35 * 1024 * 1024;   // Google ограничивает размер запроса к скрипту
const COMMENTS_NAME = 'Низкий порог — комментарии.json';
const RATINGS_NAME = 'Низкий порог — оценки сцен.json';
// старые оценки уходили только в таблицу «Низкий порог: отзывы» — забираем их оттуда один раз
const RATINGS_SHEET_ID = '1Y_f6Kvr8OWtYmrUuG3elL1qE64Tz43kU7ukc4EgiGA4';
const COMMENTS_BACKUP_FOLDER = 'Низкий порог — резервные копии комментариев';
const COMMENT_MAX = 1500000;          // один комментарий с картинками, символов HTML

const PROPS = PropertiesService.getScriptProperties();

/* ───────────── HTTP ───────────── */

function doGet(e) {
  const prm = (e && e.parameter) || {};
  const action = prm.action || 'content';
  // открыто всем: заставка, список произведений, состояние сборки документа
  if (action === 'gate') return json_({ ok: true, gate: readStore_().gate || null });
  const isEditor = !!(prm.token && checkToken_(prm.token));
  if (action === 'catalog') return json_({ ok: true, works: publicCatalog_(isEditor) });
  // текст, титул, обсуждения, альбомы — только с ключом этого произведения (или входом редактора);
  // открытые всем произведения пускают без ключа; черновики (не опубликованные) — только редактору
  if (action === 'content' || action === 'title' || action === 'comments' || action === 'scopedoc') {
    if (!isEditor && draftScope_(scopeOf_(prm.scope))) return json_({ ok: false, error: 'draft' });
    if (!accessOk_(workOf_(scopeOf_(prm.scope)), prm.key, prm.token)) return json_({ ok: false, error: 'key' });
  }
  if (action === 'music') {
    const w = cleanId_(prm.w);
    if (!isEditor && draftScope_(w + '/x')) return json_({ ok: false, error: 'draft' });
    if (!accessOk_(w, prm.key, prm.token)) return json_({ ok: false, error: 'key' });
    return json_(readMusic_(w, isEditor));
  }
  if (action === 'history') {
    if (!(prm.token && checkToken_(prm.token))) return json_({ ok: false, error: 'auth' });
    return json_(readHistory_(Number(prm.days) || 30));
  }
  // документ «в работе» собирается вместе с черновиками — ссылка только редактору
  if (action === 'scopedoc') return json_(isEditor ? { ok: true, url: scopeDocUrl_(scopeOf_(prm.scope)) } : { ok: false, error: 'auth' });
  if (action === 'content') {
    const scope = scopeOf_(prm.scope);
    if (!scopeExists_(scope)) return json_({ ok: false, error: 'no_scope' });
    // в браузере уже лежит эта версия — не читаем и не пересылаем весь файл
    // (сверяем с датой изменения файлов — так ловится и откат версии прямо на Диске)
    if (prm.since && String(prm.since) === String(scopeVer_(scope))) return json_({ ok: true, same: true });
    // пометки автора на полях видит только редактор
    const full = !!(prm.token && checkToken_(prm.token)) || (!!prm.key && prm.key !== readerKey_() && !!checkToken_(prm.key));
    return json_(publicContent_(full, scope));
  }
  if (action === 'title') return json_(workTitle_(workOf_(scopeOf_(prm.scope))) || {});
  if (action === 'media') return json_(media_(prm.id));
  if (action === 'comments') return json_(listComments_(prm.ep, scopeOf_(prm.scope)));
  // оценки сцен видит только редактор
  if (action === 'ratings') {
    if (!(prm.token && checkToken_(prm.token))) return json_({ ok: false, error: 'auth' });
    return json_(listRatings_(scopeOf_(prm.scope)));
  }
  // доска сценария: редактору и нейросети с ключом
  if (action === 'board') return boardGet_(prm);
  if (action === 'board_versions') return json_(boardVersionList_(prm));
  if (action === 'board_put') {
    let els = [];
    try { els = JSON.parse(prm.els || '[]'); } catch (err) { return json_({ ok: false, error: 'bad_json' }); }
    return json_(boardSync_({ ai: prm.ai, token: prm.token, scope: prm.scope, els: els, since: -1 }));
  }
  if (action === 'status') return json_({
    ok: true,
    docBuiltAt: Number(PROPS.getProperty('DOC_BUILT_AT') || 0),
    docDirty: PROPS.getProperty('DOC_DIRTY') === '1',
    docError: PROPS.getProperty('DOC_ERROR') || '',
    trigger: ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'обновитьДок'; })
  });
  return json_({ ok: false, error: 'unknown' });
}

function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'bad_request' }); }
  try {
    switch (b.action) {
      case 'login':  return json_(login_(b.password, b.device));
      case 'enter':  return json_(enter_(b.password, b.device, b));
      case 'set_reader_password': return json_(authed_(b, setReaderPassword_));
      case 'check':  return json_({ ok: !!checkToken_(b.token) });
      case 'logout': revokeToken_(b.token); return json_({ ok: true });
      case 'save':           return json_(authed_(b, save_));
      case 'delete_episode': return json_(authed_(b, deleteEpisode_));
      case 'upload':         return json_(authed_(b, upload_));
      case 'image':          return json_(imagePut_(b));
      case 'doc':            return json_(authed_(b, function () { buildDocIfDirty_(true); return { ok: true }; }));
      case 'export':         return json_(authed_(b, export_));
      case 'catalog':        return json_(authed_(b, catalogOp_));
      case 'music_save':     return json_(authed_(b, saveMusic_));
      case 'publish':        return json_(authed_(b, publish_));
      case 'board_sync':     return json_(boardSync_(b));
      case 'board_flush':    return json_(boardFlushNow_(b));
      case 'board_restore':  return json_(boardRestore_(b));
      case 'board_ai':       return json_(authed_(b, boardAiOp_));
      case 'lint_doc':       return json_(authed_(b, lintDoc_));
      case 'comment':        return json_(addComment_(b));
      case 'rate':           return json_(addRating_(b));
      case 'here':           return json_(presenceBeat_(b));
      case 'comment_delete': return json_(authed_(b, deleteComment_));
    }
    return json_({ ok: false, error: 'unknown' });
  } catch (err) {
    // подробности ошибки — только в журнал скрипта, наружу не отдаём
    console.error(err);
    return json_({ ok: false, error: 'server' });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function authed_(b, fn) {
  if (!checkToken_(b.token)) return { ok: false, error: 'auth' };
  return fn(b);
}

/* ───────────── Вход читателей ───────────── */

// Ввод пароля прощает раскладку, регистр, ё, пробелы и дефисы: «Лимонница 74» = «kbvjyybwf-74».
function normalizePass_(s) {
  const en = 'qwertyuiop[]asdfghjkl;\'zxcvbnm,.`', ru = 'йцукенгшщзхъфывапролджэячсмитьбюё';
  s = String(s || '').toLowerCase();
  let out = '';
  for (let i = 0; i < s.length; i++) { const k = en.indexOf(s[i]); out += k >= 0 ? ru[k] : s[i]; }
  return out.replace(/ё/g, 'е').replace(/[^0-9a-zа-я]/g, '');
}

function readerSecret_() {
  let sec = PROPS.getProperty('READER_SECRET');
  if (!sec) { sec = Utilities.getUuid() + Utilities.getUuid(); PROPS.setProperty('READER_SECRET', sec); }
  return sec;
}
function readerKey_() {
  const ver = PROPS.getProperty('READER_VER') || '1';
  return Utilities.computeHmacSha256Signature('reader:' + ver, readerSecret_())
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
function readerOk_(key, work) {
  if (work && work !== MAIN_WORK) return accessOk_(work, key, '');
  if (typeof key !== 'string' || key.length < 20) return false;
  if (key === readerKey_()) return true;
  return !!checkToken_(key); // вход редактора тоже открывает текст
}
function readerHash_() {
  let h = PROPS.getProperty('READER_HASH');
  if (!h && READER_PASSWORD_INIT) {
    const salt = Utilities.getUuid();
    PROPS.setProperty('READER_SALT', salt);
    h = hashPassword_(normalizePass_(READER_PASSWORD_INIT), salt);
    PROPS.setProperty('READER_HASH', h);
  }
  return h;
}

function enter_(password, device, b) {
  b = b || {};
  const work = cleanId_(b.work) || MAIN_WORK;
  const cache = CacheService.getScriptCache();
  const failKey = 'enter_fails:' + work;
  const fails = Number(cache.get(failKey) || 0);
  if (fails >= 60) return { ok: false, error: 'busy' }; // кто-то перебирает пароли
  if (typeof password !== 'string' || password.length > 200) return { ok: false, error: 'wrong' };
  if (work === MAIN_WORK) {
    const h = readerHash_();
    const salt = PROPS.getProperty('READER_SALT');
    if (h && salt && hashPassword_(normalizePass_(password), salt) === h) return { ok: true, key: readerKey_() };
  } else {
    const w = findWork_(readCatalog_(), work);
    if (!w) return { ok: false, error: 'no_work' };
    if (w.access !== 'password') return { ok: true, key: '' };
    const sec = workSecret_(work);
    if (sec.hash && hashPassword_(normalizePass_(password), sec.salt) === sec.hash) return { ok: true, key: workKey_(work) };
  }
  // пароль редактора тоже пускает, и сразу в редактор. Перебирать его здесь нельзя: после 8 неудачных
  // попыток за 15 минут пароль редактора тут не проверяется (обычный вход редактора при этом работает)
  const edFails = Number(cache.get('enter_ed_fails') || 0);
  if (edFails < 8 && editorPasswordOk_(password)) return { ok: true, key: workKey_(work), editor: newSession_(device) };
  cache.put('enter_ed_fails', String(edFails + 1), 900);
  cache.put(failKey, String(fails + 1), 600);
  logFail_({ work: work, device: device, sid: b.sid, name: b.name, screen: b.screen });
  Utilities.sleep(600);
  return { ok: false, error: 'wrong' };
}

/* ───────────── Доступ к произведениям ───────────── */
// У каждого произведения: открыто всем или по паролю. «Низкий порог» — по паролю читателей
// (меняется на сайте в настройках заставки). Ключ произведения — подпись секретом скрипта:
// его выдаёт верный пароль, при смене пароля старые ключи перестают подходить.
function cleanId_(s) { s = String(s || ''); return /^[a-z0-9]{1,16}$/.test(s) ? s : ''; }
function workSecret_(work) {
  try { return JSON.parse(PROPS.getProperty('WPASS_' + work) || '{}'); } catch (e) { return {}; }
}
function workKey_(work) {
  if (!work || work === MAIN_WORK) return readerKey_();
  const ver = workSecret_(work).ver || 1;
  return Utilities.computeHmacSha256Signature('reader:' + work + ':' + ver, readerSecret_())
    .map(function (x) { return ('0' + (x & 255).toString(16)).slice(-2); }).join('');
}
function workAccess_(work) {
  if (!work || work === MAIN_WORK) return 'password';
  const w = findWork_(readCatalog_(), work);
  return w ? (w.access === 'password' ? 'password' : 'open') : 'none';
}
function accessOk_(work, key, token) {
  work = work || MAIN_WORK;
  if (token && checkToken_(token)) return true;
  const a = workAccess_(work);
  if (a === 'none') return false;
  if (a === 'open') return true;
  if (typeof key !== 'string' || key.length < 20) return false;
  if (key === workKey_(work)) return true;
  return !!checkToken_(key); // старые клиенты присылают вход редактора в key
}
function setWorkPassword_(work, password) {
  const pass = normalizePass_(password);
  if (pass.length < 4) return 'Пароль слишком короткий — нужно хотя бы 4 буквы или цифры';
  const old = workSecret_(work);
  const salt = Utilities.getUuid();
  PROPS.setProperty('WPASS_' + work, JSON.stringify({ salt: salt, hash: hashPassword_(pass, salt), ver: (old.ver || 1) + 1 }));
  return '';
}

function setReaderPassword_(b) {
  const pass = normalizePass_(b.password);
  if (pass.length < 6) return { ok: false, error: 'short' };
  const salt = Utilities.getUuid();
  PROPS.setProperty('READER_SALT', salt);
  PROPS.setProperty('READER_HASH', hashPassword_(pass, salt));
  // старые ключи читателей перестают работать — всем придётся ввести новый пароль
  PROPS.setProperty('READER_VER', String(Number(PROPS.getProperty('READER_VER') || '1') + 1));
  return { ok: true };
}

/* ───────────── Вход редактора ───────────── */

function установитьПароль() {
  if (!NEW_PASSWORD || NEW_PASSWORD.length < 8) throw new Error('Впиши в NEW_PASSWORD пароль не короче 8 символов');
  const salt = Utilities.getUuid();
  PROPS.setProperty('PASS_SALT', salt);
  PROPS.setProperty('PASS_HASH', hashPassword_(NEW_PASSWORD, salt));
  PROPS.deleteProperty('SESSIONS'); // старые входы больше не действуют
  Logger.log('Пароль установлен. Сотри его из NEW_PASSWORD и сохрани проект.');
}

function выйтиВезде() {
  PROPS.deleteProperty('SESSIONS');
  Logger.log('Все браузеры разлогинены.');
}

function login_(password, device) {
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('login_fails') || 0);
  if (fails >= 8) return { ok: false, error: 'locked' };

  if (!PROPS.getProperty('PASS_HASH')) return { ok: false, error: 'no_password' };
  if (!editorPasswordOk_(password)) {
    cache.put('login_fails', String(fails + 1), 900);
    Utilities.sleep(800);
    return { ok: false, error: 'wrong' };
  }
  return { ok: true, token: newSession_(device) };
}

function editorPasswordOk_(password) {
  const salt = PROPS.getProperty('PASS_SALT');
  const hash = PROPS.getProperty('PASS_HASH');
  return !!(salt && hash && typeof password === 'string' && hashPassword_(password, salt) === hash);
}

function newSession_(device) {
  const token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  const sessions = readSessions_();
  const now = Date.now();
  sessions[sha_(token)] = { c: now, u: now, d: String(device || '').slice(0, 80) };
  const keys = Object.keys(sessions).sort(function (a, b) { return sessions[b].u - sessions[a].u; });
  keys.slice(MAX_SESSIONS).forEach(function (k) { delete sessions[k]; });
  writeSessions_(sessions);
  return token;
}

function checkToken_(token) {
  if (typeof token !== 'string' || token.length < 20) return false;
  const sessions = readSessions_();
  const key = sha_(token);
  const s = sessions[key];
  if (!s) return false;
  const now = Date.now();
  if (now - s.u > SESSION_DAYS * 864e5) { delete sessions[key]; writeSessions_(sessions); return false; }
  if (now - s.u > 864e5) { s.u = now; writeSessions_(sessions); } // продлеваем раз в сутки
  return true;
}

function revokeToken_(token) {
  if (typeof token !== 'string') return;
  const sessions = readSessions_();
  delete sessions[sha_(token)];
  writeSessions_(sessions);
}

function readSessions_() {
  try { return JSON.parse(PROPS.getProperty('SESSIONS') || '{}'); } catch (e) { return {}; }
}
function writeSessions_(s) { PROPS.setProperty('SESSIONS', JSON.stringify(s)); }

function hashPassword_(password, salt) {
  let h = salt + ':' + password;
  for (let i = 0; i < 2000; i++) h = sha_(h + salt);
  return h;
}

function sha_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

/* ───────────── Хранилище ───────────── */

function настроить() {
  storeFile_();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'обновитьДок') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('обновитьДок').timeBased().everyMinutes(10).create();
  DocumentApp.openById(DOC_ID); // чтобы Google спросил разрешение на документ сразу
  Logger.log('Готово. Файл данных: ' + storeFile_().getUrl());
}

function storeFile_() {
  const id = PROPS.getProperty('STORE_ID');
  if (id) {
    try { const f = DriveApp.getFileById(id); if (!f.isTrashed()) return f; } catch (e) {}
  }
  const f = DriveApp.createFile(STORE_NAME, JSON.stringify({ episodes: {}, title: null }), 'application/json');
  PROPS.setProperty('STORE_ID', f.getId());
  return f;
}

function readStore_() {
  try {
    const s = JSON.parse(storeFile_().getBlob().getDataAsString('UTF-8'));
    if (!s.episodes) s.episodes = {};
    return s;
  } catch (e) {
    return { episodes: {}, title: null };
  }
}

function writeStore_(store) {
  store.updatedAt = Date.now();
  const f = storeFile_();
  backupIfDue_(f);
  f.setContent(JSON.stringify(store));
  PROPS.setProperty('DOC_DIRTY', '1');
}

function publicContent_(full, scope) {
  scope = scope || DEFAULT_SCOPE;
  const ver = scopeVer_(scope);
  const s = readScope_(scope);
  let episodes = s.episodes;
  if (!full) {
    // читатель: без пометок автора; от черновиков — только название с пометкой «скоро»
    episodes = {};
    Object.keys(s.episodes).forEach(function (k) {
      const e = s.episodes[k];
      if (e.draft) { episodes[k] = { rev: e.rev, updatedAt: e.updatedAt, name: e.name, draft: true, scenes: [] }; return; }
      episodes[k] = Object.assign({}, e, {
        scenes: (e.scenes || []).map(function (sc) {
          if (sceneDraft_(sc.html)) return { title: sc.title, html: '', draft: true };
          return Object.assign({}, sc, { html: stripAuthorNotes_(sc.html) });
        })
      });
    });
  }
  return { ok: true, scope: scope, episodes: episodes, title: (isMain_(scope) ? s.title : workTitle_(workOf_(scope))) || null, updatedAt: s.updatedAt || 0, ver: ver, full: !!full };
}

// Скрытая сцена: на её первом элементе пометка data-draft="1" (ставит редактор на сайте)
function sceneDraft_(html) { return /^\s*<div class="scene-inner"[^>]*\bdata-draft="1"/.test(String(html || '')); }
// Черновик — произведение или редакция, ещё не опубликованные
function draftScope_(scope) {
  const parts = String(scope).split('/');
  if (parts[0] === MAIN_WORK && (parts[1] === 'main' || !parts[1])) return false;
  const w = findWork_(readCatalog_(), parts[0]);
  if (!w) return false;
  if (w.draft) return true;
  const r = parts[1] ? findRed_(w, parts[1]) : null;
  return !!(r && r.draft);
}
// Опубликовать или вернуть в черновики: эпизод, редакцию, произведение
function publish_(b) {
  const draft = !!b.draft;
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (b.target === 'episode') {
      const scope = scopeOf_(b.scope);
      const st = readScope_(scope), ep = String(b.episode);
      if (!st.episodes[ep]) return { ok: false, error: 'no_episode' };
      st.episodes[ep].draft = draft;
      writeScope_(scope, st);
      return { ok: true, draft: draft };
    }
    const c = readCatalog_();
    const w = findWork_(c, b.work);
    if (!w) return { ok: false, error: 'no_work' };
    if (b.target === 'work') {
      if (w.id === MAIN_WORK) return { ok: false, error: 'main' };
      w.draft = draft;
    } else if (b.target === 'red') {
      const r = findRed_(w, b.red);
      if (!r) return { ok: false, error: 'no_red' };
      if (w.id === MAIN_WORK && r.id === 'main') return { ok: false, error: 'main' };
      r.draft = draft;
    } else return { ok: false, error: 'bad_target' };
    writeCatalog_(c);
    return { ok: true, draft: draft };
  } finally { lock.releaseLock(); }
}

// Пометка автора: <div class="a-note" …><span class="a-note-t">…</span></div> — без вложенных div.
function stripAuthorNotes_(html) {
  return String(html || '').replace(/<div class="a-note"[^>]*>[\s\S]*?<\/div>/g, '');
}

function save_(b) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const scope = scopeOf_(b.scope);
    if (!scopeExists_(scope)) return { ok: false, error: 'no_scope' };
    const store = readScope_(scope);
    const out = { ok: true };
    if (b.scenes) {
      const ep = String(b.episode);
      if (!/^\d{1,3}$/.test(ep)) return { ok: false, error: 'bad_episode' };
      if (!Array.isArray(b.scenes)) return { ok: false, error: 'bad_scenes' };
      const scenes = b.scenes.map(function (s) {
        return { title: plain_((s && s.title) || '', 300), html: cleanHtml_(String((s && s.html) || '')) };
      });
      if (JSON.stringify(scenes).length > 8e6) return { ok: false, error: 'too_big' };
      const cur = store.episodes[ep];
      // эпизод со сценами пустым не перезаписываем — только если редактор сам удалил последнюю сцену
      if (!scenes.length && cur && cur.scenes && cur.scenes.length && !b.allowEmpty) return { ok: false, error: 'empty' };
      if (cur && !b.force && Number(b.baseRev) !== cur.rev) {
        return { ok: false, conflict: true, rev: cur.rev, updatedAt: cur.updatedAt };
      }
      const rev = (cur ? cur.rev : 0) + 1;
      // черновик ли эпизод — меняется только кнопкой «опубликовать»; новый, созданный на сайте, — черновик
      store.episodes[ep] = { rev: rev, updatedAt: Date.now(), name: plain_(b.name || (cur && cur.name) || '', 120), scenes: scenes, draft: cur ? !!cur.draft : !!b.draft };
      out.rev = rev;
      out.updatedAt = store.episodes[ep].updatedAt;
    }
    // титул — у произведения; заставка — общая для сайта, лежит в основном файле
    const main = isMain_(scope) ? store : null;
    if (b.title && typeof b.title === 'object') {
      if (workOf_(scope) === MAIN_WORK) { if (main) main.title = b.title; else { const m = readStore_(); m.title = b.title; writeStore_(m); } }
      else setWorkTitle_(workOf_(scope), b.title);
    }
    if (b.gate && typeof b.gate === 'object') { if (main) main.gate = b.gate; else { const m = readStore_(); m.gate = b.gate; writeStore_(m); } }
    if (b.scenes || main) writeScope_(scope, store);
    return out;
  } finally {
    lock.releaseLock();
  }
}

function deleteEpisode_(b) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const scope = scopeOf_(b.scope);
    if (!scopeExists_(scope)) return { ok: false, error: 'no_scope' };
    const store = readScope_(scope);
    delete store.episodes[String(b.episode)];
    writeScope_(scope, store);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function backupIfDue_(file) {
  const last = Number(PROPS.getProperty('LAST_BACKUP') || 0);
  if (Date.now() - last < 3600e3) return;
  const it = DriveApp.getFoldersByName(BACKUP_FOLDER);
  const folder = it.hasNext() ? it.next() : DriveApp.createFolder(BACKUP_FOLDER);
  const stamp = Utilities.formatDate(new Date(), 'Asia/Karachi', 'yyyy-MM-dd HH-mm');
  file.makeCopy('данные сайта ' + stamp + '.json', folder);
  PROPS.setProperty('LAST_BACKUP', String(Date.now()));
  const files = [];
  const fi = folder.getFiles();
  while (fi.hasNext()) files.push(fi.next());
  files.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
  files.slice(BACKUP_KEEP).forEach(function (f) { f.setTrashed(true); });
}

/* ───────────── Комментарии читателей ───────────── */

function commentsFile_() {
  const id = PROPS.getProperty('COMMENTS_ID');
  if (id) {
    try { const f = DriveApp.getFileById(id); if (!f.isTrashed()) return f; } catch (e) {}
  }
  const f = DriveApp.createFile(COMMENTS_NAME, JSON.stringify({ items: [] }), 'application/json');
  PROPS.setProperty('COMMENTS_ID', f.getId());
  return f;
}
function readComments_() {
  try {
    const c = JSON.parse(commentsFile_().getBlob().getDataAsString('UTF-8'));
    if (!Array.isArray(c.items)) c.items = [];
    return c;
  } catch (e) { return { items: [] }; }
}
function writeComments_(c) {
  const f = commentsFile_();
  const last = Number(PROPS.getProperty('LAST_COMMENTS_BACKUP') || 0);
  if (Date.now() - last > 3600e3 && c.items.length) {
    const it = DriveApp.getFoldersByName(COMMENTS_BACKUP_FOLDER);
    const folder = it.hasNext() ? it.next() : DriveApp.createFolder(COMMENTS_BACKUP_FOLDER);
    f.makeCopy('комментарии ' + Utilities.formatDate(new Date(), 'Asia/Karachi', 'yyyy-MM-dd HH-mm') + '.json', folder);
    PROPS.setProperty('LAST_COMMENTS_BACKUP', String(Date.now()));
    const files = [];
    const fi = folder.getFiles();
    while (fi.hasNext()) files.push(fi.next());
    files.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
    files.slice(48).forEach(function (x) { x.setTrashed(true); });
  }
  f.setContent(JSON.stringify(c));
}
function listComments_(ep, scope) {
  scope = scope || DEFAULT_SCOPE;
  const items = readComments_().items.filter(function (x) { return (x.scope || DEFAULT_SCOPE) === scope; });
  return { ok: true, items: ep ? items.filter(function (x) { return String(x.ep) === String(ep); }) : items };
}
function addComment_(b) {
  const editor = !!checkToken_(b.token);
  if (!editor && !readerOk_(b.key, workOf_(scopeOf_(b.scope)))) return { ok: false, error: 'key' };
  if (!editor && !rate_('comment', 40, 600)) return { ok: false, error: 'busy' };
  const it = b.item || {};
  const html = cleanHtml_(String(it.html || ''));
  if (!html.replace(/<[^>]*>/g, '').trim() && !/<img|<iframe|<audio|<video|class="player/i.test(html)) return { ok: false, error: 'empty' };
  if (html.length > COMMENT_MAX) return { ok: false, error: 'too_big' };
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const c = readComments_();
    const id = Utilities.getUuid().slice(0, 12);
    let thread = String(it.thread || '');
    const root = thread ? c.items.filter(function (x) { return x.id === thread; })[0] : null;
    if (thread && !root && thread.indexOf('legacy:') !== 0) return { ok: false, error: 'no_thread' };
    const item = {
      id: id,
      scope: root ? (root.scope || DEFAULT_SCOPE) : scopeOf_(b.scope),
      thread: thread || id,
      ep: String(root ? root.ep : it.ep || ''),
      scene: Number(root ? root.scene : it.scene) || 0,
      sceneTitle: String(root ? root.sceneTitle : it.sceneTitle || '').slice(0, 200),
      quote: String(root ? root.quote : it.quote || '').slice(0, 600),
      line: Number(root ? root.line : it.line),
      off: Number(root ? root.off : it.off) || 0,
      replyTo: String(it.replyTo || '').slice(0, 12),
      name: plain_(it.name || 'аноним', 60),
      editor: editor,
      html: html,
      ts: Date.now()
    };
    if (isNaN(item.line)) item.line = -1;
    c.items.push(item);
    writeComments_(c);
    return { ok: true, item: item };
  } finally {
    lock.releaseLock();
  }
}
// ── Кто сейчас на сайте ──────────────────────────────────
// Каждая открытая вкладка раз в полминуты сообщает, где она; данные живут в кэше 2 минуты и никуда не пишутся.
// Редактор получает список; за кем он «следит», тот шлёт отметки чаще.
const PR_TTL = 120;
function prIndex_(cache) { try { return JSON.parse(cache.get('pr:index') || '[]'); } catch (e) { return []; } }
function presenceBeat_(b) {
  const editor = !!checkToken_(b.token);
  // отмечаться может любой посетитель (и на экране произведений, и на заставке); данные только в кэше
  const sid = String(b.sid || '').replace(/[^\w-]/g, '').slice(0, 24);
  if (sid.length < 8) return { ok: false, error: 'sid' };
  if (!editor && !rate_('beat:' + sid, 30, 60)) return { ok: true, watched: false };
  const cache = CacheService.getScriptCache();
  const st = b.state || {};
  const clip = (v, n) => plain_(v == null ? '' : v, n);
  const rec = {
    kind: clip(st.kind, 10), label: clip(st.label, 160), work: cleanId_(st.work),
    sid: sid, editor: editor, ts: Date.now(),
    name: clip(st.name, 60), scope: clip(st.scope, 60), ep: Number(st.ep) || 0, epName: clip(st.epName, 80),
    scene: Number(st.scene) || 0, sceneTitle: clip(st.sceneTitle, 160), scenes: Number(st.scenes) || 0,
    line: Number(st.line) || 0, lineOff: Number(st.lineOff) || 0, progress: Number(st.progress) || 0,
    note: st.note ? { word: clip(st.note.word, 80), k: Number(st.note.k) || 0 } : null,
    panel: clip(st.panel, 20), idle: !!st.idle, device: clip(st.device, 10), screen: clip(st.screen, 20),
    gate: !!st.gate, hidden: !!st.hidden
  };
  if (b.bye) { cache.remove('pr:' + sid); historyBeat_(cache, sid, rec, st, true); return { ok: true }; }
  cache.put('pr:' + sid, JSON.stringify(rec), PR_TTL);
  historyBeat_(cache, sid, rec, st, false);
  const idx = prIndex_(cache);
  if (idx.indexOf(sid) < 0) {
    const lock = LockService.getScriptLock();
    if (lock.tryLock(5000)) {
      try { const i2 = prIndex_(cache); if (i2.indexOf(sid) < 0) { i2.push(sid); cache.put('pr:index', JSON.stringify(i2.slice(-200)), 21600); } }
      finally { lock.releaseLock(); }
    }
  }
  const out = { ok: true, watched: !!cache.get('pw:' + sid) };
  if (editor && b.watch) cache.put('pw:' + String(b.watch).replace(/[^\w-]/g, ''), '1', 20);
  if (b.list || b.counts) {
    const keys = prIndex_(cache).map(function (s) { return 'pr:' + s; });
    const got = keys.length ? cache.getAll(keys) : {};
    const now = Date.now(), all = [], alive = [];
    prIndex_(cache).forEach(function (s) {
      const v = got['pr:' + s];
      if (!v) return;
      alive.push(s);
      if (s === sid) return;
      try { const r = JSON.parse(v); r.age = Math.round((now - r.ts) / 1000); all.push(r); } catch (e) {}
    });
    if (alive.length < keys.length) cache.put('pr:index', JSON.stringify(alive), 21600);
    // читатель видит только тех, кто в том же произведении, не скрылся и читает (не на заставке);
    // автор в списке читателей не показывается; подробности (устройство, сноски, прогресс) — только автору
    const shown = function (r) { return !r.hidden && !r.editor && (r.kind === 'text' || r.kind === 'music' || !r.kind); };
    if (b.list) {
      out.people = editor ? all : all.filter(function (r) { return shown(r) && rec.work && r.work === rec.work; }).map(function (r) {
        return { sid: Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, r.sid)).slice(0, 10),
          name: r.name, kind: r.kind, work: r.work, label: r.label, scope: r.scope, ep: r.ep, epName: r.epName, scene: r.scene,
          sceneTitle: r.sceneTitle, scenes: r.scenes, idle: r.idle || r.age > 70, age: r.age };
      });
    }
    if (b.counts) {
      const c = {};
      all.forEach(function (r) { if ((editor || shown(r)) && r.work && !(r.idle || r.age > 70)) c[r.work] = (c[r.work] || 0) + 1; });
      out.counts = c;
    }
  }
  return out;
}

// ── История входов ───────────────────────────────────────
// Каждая вкладка — посещение: кто, когда пришёл и ушёл, с чего, что открывал.
// Пока посещение идёт, оно копится в кэше; раз в 10 минут (и когда редактор открывает историю)
// записывается в файл «Низкий порог — история входов.json». Хранится 90 дней.
const HISTORY_NAME = 'Низкий порог — история входов.json';
const HISTORY_DAYS = 90;
function hsIndex_(cache) { try { return JSON.parse(cache.get('hs:index') || '[]'); } catch (e) { return []; } }
function historyBeat_(cache, sid, rec, st, bye) {
  let h = null;
  try { h = JSON.parse(cache.get('hs:' + sid) || 'null'); } catch (e) {}
  const now = Date.now();
  const isNew = !h;
  if (!h) h = { sid: sid, first: now, views: [], device: rec.device, screen: rec.screen };
  h.last = now;
  h.name = plain_(st.name, 60) || h.name || '';
  h.editor = h.editor || rec.editor;
  if (rec.device) h.device = rec.device;
  if (rec.screen) h.screen = rec.screen;
  if (bye) h.bye = true;
  const label = rec.label || (rec.kind === 'text' || !rec.kind ? [rec.epName, rec.sceneTitle].filter(String).join(' · ') : '');
  const lastV = h.views[h.views.length - 1];
  if (label && (!lastV || lastV.l !== label || lastV.w !== rec.work)) {
    h.views.push({ t: now, w: rec.work || '', k: rec.kind || 'text', l: label });
    if (h.views.length > 150) h.views = h.views.slice(-150);
  }
  cache.put('hs:' + sid, JSON.stringify(h), 21600);
  if (isNew) {
    if (!rate_('hs-new', 200, 3600)) return; // поток выдуманных посещений не раздувает историю
    const lock = LockService.getScriptLock();
    if (lock.tryLock(5000)) {
      try { const idx = hsIndex_(cache); if (idx.indexOf(sid) < 0) { idx.push(sid); cache.put('hs:index', JSON.stringify(idx.slice(-500)), 21600); } }
      finally { lock.releaseLock(); }
    }
  }
}
function logFail_(f) {
  const cache = CacheService.getScriptCache();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    let list = [];
    try { list = JSON.parse(cache.get('hf:list') || '[]'); } catch (e) {}
    list.push({ t: Date.now(), work: f.work || '', device: plain_(f.device, 120), sid: plain_(f.sid, 24), name: plain_(f.name, 60), screen: plain_(f.screen, 20) });
    cache.put('hf:list', JSON.stringify(list.slice(-300)), 21600);
  } finally { lock.releaseLock(); }
}
function historyFile_() {
  const id = PROPS.getProperty('HISTORY_ID');
  if (id) { try { const f = DriveApp.getFileById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  const f = storeFolder_().createFile(HISTORY_NAME, JSON.stringify({ sessions: [], fails: [] }), 'application/json');
  PROPS.setProperty('HISTORY_ID', f.getId());
  return f;
}
function readHistoryFile_() {
  try {
    const h = JSON.parse(historyFile_().getBlob().getDataAsString('UTF-8'));
    if (!Array.isArray(h.sessions)) h.sessions = [];
    if (!Array.isArray(h.fails)) h.fails = [];
    return h;
  } catch (e) { return { sessions: [], fails: [] }; }
}
function flushHistory_() {
  const cache = CacheService.getScriptCache();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return null;
  try {
    const idx = hsIndex_(cache);
    let fails = [];
    try { fails = JSON.parse(cache.get('hf:list') || '[]'); } catch (e) {}
    const h = readHistoryFile_();
    if (!idx.length && !fails.length) return h;
    const got = idx.length ? cache.getAll(idx.map(function (s) { return 'hs:' + s; })) : {};
    const bySid = {};
    h.sessions.forEach(function (x, i) { bySid[x.sid] = i; });
    const now = Date.now(), keep = [];
    idx.forEach(function (sid) {
      const v = got['hs:' + sid];
      if (!v) return;
      let r; try { r = JSON.parse(v); } catch (e) { return; }
      if (bySid[sid] != null) h.sessions[bySid[sid]] = r; else { bySid[sid] = h.sessions.length; h.sessions.push(r); }
      if (!r.bye && now - r.last < 20 * 60e3) keep.push(sid); // ещё идёт — продолжаем копить
      else cache.remove('hs:' + sid);
    });
    h.fails = h.fails.concat(fails);
    const cut = now - HISTORY_DAYS * 864e5;
    h.sessions = h.sessions.filter(function (x) { return x.last > cut; }).slice(-4000);
    h.fails = h.fails.filter(function (x) { return x.t > cut; }).slice(-1000);
    historyFile_().setContent(JSON.stringify(h));
    cache.put('hs:index', JSON.stringify(keep), 21600);
    cache.remove('hf:list');
    return h;
  } finally { lock.releaseLock(); }
}
function readHistory_(days) {
  const h = flushHistory_() || readHistoryFile_();
  const cut = Date.now() - Math.min(HISTORY_DAYS, Math.max(1, days)) * 864e5;
  return { ok: true, sessions: h.sessions.filter(function (x) { return x.last > cut; }), fails: h.fails.filter(function (x) { return x.t > cut; }) };
}

// ── Защита ───────────────────────────────────────────────
// не больше limit событий за sec секунд (общий счётчик на корзину)
function rate_(bucket, limit, sec) {
  const cache = CacheService.getScriptCache();
  const k = 'rl:' + bucket;
  const n = Number(cache.get(k) || 0);
  if (n >= limit) return false;
  cache.put(k, String(n + 1), sec);
  return true;
}
// простой текст: без тегов и управляющих символов
function plain_(v, max) {
  return String(v == null ? '' : v).replace(/<[^>]*>/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max || 200);
}
// HTML от редактора и читателей: убираем то, что может исполнять код. Разметку, эффекты, картинки,
// плееры и встроенные видео не трогаем. На сайте сверх того действует запрет чужих скриптов (CSP).
const BAD_TAGS = 'script|style|object|embed|applet|base|meta|link|form|frame|frameset|noscript|template|svg|math|xml|portal';
function cleanHtml_(html) {
  let s = String(html || '');
  s = s.replace(new RegExp('<(' + BAD_TAGS + ')\\b[\\s\\S]*?<\\/\\1\\s*>', 'gi'), '');
  s = s.replace(new RegExp('<\\/?(' + BAD_TAGS + ')\\b[^>]*>', 'gi'), '');
  // обработчики событий (onclick=…, onerror=…) — и в тегах, и в экранированном HTML внутри атрибутов сносок
  s = s.replace(/(\s|&quot;|\/)on[a-z]+\s*=\s*("[^"]*"|'[^']*'|&quot;[\s\S]*?&quot;|[^\s>]+)/gi, '$1');
  s = s.replace(/\ssrcdoc\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  s = s.replace(/\sformaction\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  // адреса-скрипты
  s = s.replace(/(href|src|action|poster|data|xlink:href)\s*=\s*(["']|&quot;)?\s*(javascript|vbscript|data:text\/html|data:image\/svg)[^"'>\s]*/gi, '$1=$2#');
  return s;
}

// ── Музыка ───────────────────────────────────────────────
// Альбомы музыкального произведения — в своём файле: обложка, описание, песни (файл на Диске
// или ссылка на площадку), текст и, по желанию, тайминги строк.
function musicFileOf_(work) {
  const w = findWork_(readCatalog_(), work);
  return w && w.type === 'music' && w.file ? DriveApp.getFileById(w.file) : null;
}
function readMusic_(work, editor) {
  const f = musicFileOf_(work);
  if (!f) return { ok: false, error: 'no_work' };
  try {
    const d = JSON.parse(f.getBlob().getDataAsString('UTF-8'));
    let albums = d.albums || [];
    // черновик альбома читателю — только название и «скоро», без обложки и песен
    if (!editor) albums = albums.map(function (a) { return a.draft ? { id: a.id, title: a.title, year: a.year, draft: true, cover: '', accent: '', desc: '', tracks: [] } : a; });
    return { ok: true, albums: albums, rev: d.rev || 0, updatedAt: d.updatedAt || 0 };
  } catch (e) { return { ok: true, albums: [], rev: 0 }; }
}
function httpsUrl_(u, max) { u = String(u || '').trim(); return /^https:\/\/[^\s"'<>]+$/i.test(u) ? u.slice(0, max || 2000) : ''; }
function cleanTrack_(t) {
  t = t || {};
  const a = t.audio || {};
  const audio = a.type === 'file' && /^[\w-]{10,80}$/.test(String(a.id || '')) ? { type: 'file', id: String(a.id), name: plain_(a.name, 120) }
    : a.type === 'link' && httpsUrl_(a.url) ? { type: 'link', url: httpsUrl_(a.url) } : null;
  const lyrics = String(t.lyrics || '').replace(/\r/g, '').slice(0, 30000);
  // пустые строки и неотмеченные — null (Number(null) дал бы 0, и такие строки «загорались» бы с первой секунды)
  const sync = Array.isArray(t.sync) ? t.sync.slice(0, 2000).map(function (x) { if (x == null || x === '') return null; const n = Number(x); return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null; }) : null;
  return { id: cleanId_(t.id) || ('t' + Math.random().toString(36).slice(2, 8)), title: plain_(t.title, 160) || 'Без названия', dur: Number(t.dur) > 0 ? Math.round(Number(t.dur)) : 0,
    audio: audio, desc: cleanHtml_(String(t.desc || '').slice(0, 60000)), lyrics: lyrics, sync: sync && sync.some(function (x) { return x != null; }) ? sync : null };
}
function cleanAlbum_(a) {
  a = a || {};
  return { id: cleanId_(a.id) || ('a' + Math.random().toString(36).slice(2, 8)), title: plain_(a.title, 160) || 'Без названия',
    year: plain_(a.year, 12), cover: httpsUrl_(a.cover), accent: /^#[0-9a-f]{6}$/i.test(String(a.accent || '')) ? String(a.accent) : '',
    draft: !!a.draft, desc: cleanHtml_(String(a.desc || '').slice(0, 60000)), tracks: (Array.isArray(a.tracks) ? a.tracks : []).slice(0, 100).map(cleanTrack_) };
}
function saveMusic_(b) {
  const work = cleanId_(b.work);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const f = musicFileOf_(work);
    if (!f) return { ok: false, error: 'no_work' };
    const cur = readMusic_(work, true);
    if (b.baseRev != null && Number(b.baseRev) !== Number(cur.rev || 0) && !b.force) return { ok: false, conflict: true, rev: cur.rev };
    const albums = (Array.isArray(b.albums) ? b.albums : []).slice(0, 60).map(cleanAlbum_);
    const data = { albums: albums, rev: (cur.rev || 0) + 1, updatedAt: Date.now() };
    const txt = JSON.stringify(data);
    if (txt.length > 4e6) return { ok: false, error: 'too_big' };
    f.setContent(txt);
    // обложка для экрана произведений — первая из альбомов
    const c = readCatalog_(), w = findWork_(c, work);
    const cover = (albums.filter(function (a) { return a.cover && !a.draft; })[0] || {}).cover || '';
    if (w && w.cover !== cover) { w.cover = cover; writeCatalog_(c); }
    return { ok: true, rev: data.rev, updatedAt: data.updatedAt, albums: albums };
  } finally { lock.releaseLock(); }
}

// ── Оценки сцен ──────────────────────────────────────────
function ratingsFile_() {
  const id = PROPS.getProperty('RATINGS_ID');
  if (id) {
    try { const f = DriveApp.getFileById(id); if (!f.isTrashed()) return f; } catch (e) {}
  }
  const f = DriveApp.createFile(RATINGS_NAME, JSON.stringify({ items: [] }), 'application/json');
  PROPS.setProperty('RATINGS_ID', f.getId());
  return f;
}
function readRatings_() {
  try {
    const r = JSON.parse(ratingsFile_().getBlob().getDataAsString('UTF-8'));
    if (!Array.isArray(r.items)) r.items = [];
    return r;
  } catch (e) { return { items: [] }; }
}
function writeRatings_(r) { ratingsFile_().setContent(JSON.stringify(r)); }
function cleanRating_(it, scope, editor) {
  const stars = Math.round(Number(it.stars));
  if (!(stars >= 1 && stars <= 5)) return null;
  const html = String(it.comment || '');
  return {
    id: Utilities.getUuid().slice(0, 12),
    scope: scope,
    ep: String(it.ep || it.episode || ''),
    scene: Number(it.scene),
    sceneTitle: plain_(it.sceneTitle, 200),
    stars: stars,
    html: html.length > COMMENT_MAX ? '' : cleanHtml_(html),
    name: plain_(it.name || it.reader || 'аноним', 60),
    version: String(it.version || '').slice(0, 12),
    editor: !!editor,
    ts: Number(it.ts) || Date.now()
  };
}
function addRating_(b) {
  const editor = !!checkToken_(b.token);
  if (!editor && !readerOk_(b.key, workOf_(scopeOf_(b.scope)))) return { ok: false, error: 'key' };
  if (!editor && !rate_('rate', 60, 600)) return { ok: false, error: 'busy' };
  const item = cleanRating_(b.item || {}, scopeOf_(b.scope), editor);
  if (!item) return { ok: false, error: 'stars' };
  item.ts = Date.now();
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const r = readRatings_();
    r.items.push(item);
    writeRatings_(r);
    return { ok: true, item: item };
  } finally { lock.releaseLock(); }
}
// разовый перенос оценок из таблицы (столбцы: время, читатель, версия, эпизод, сцена, название, звёзды, комментарий, тип)
function importSheetRatings_(r) {
  if (r.imported) return false;
  r.imported = true;
  try {
    const url = 'https://docs.google.com/spreadsheets/d/' + RATINGS_SHEET_ID + '/export?format=csv';
    const res = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return true;
    const rows = Utilities.parseCsv(res.getContentText('UTF-8'));
    rows.slice(1).forEach(function (row) {
      if (row[8] && row[8] !== 'rating') return;
      const it = cleanRating_({ ts: Date.parse(row[0]) || 0, name: row[1], version: row[2], ep: row[3],
        scene: row[4] === '' ? NaN : Number(row[4]), sceneTitle: row[5], stars: row[6], comment: row[7] }, DEFAULT_SCOPE, false);
      if (!it) return;
      it.fromSheet = true;
      const dup = r.items.some(function (x) { return x.ts === it.ts && x.name === it.name && x.stars === it.stars; });
      if (!dup) r.items.push(it);
    });
  } catch (e) {}
  return true;
}
function listRatings_(scope) {
  let r = readRatings_();
  if (!r.imported) {
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try { r = readRatings_(); if (importSheetRatings_(r)) writeRatings_(r); } finally { lock.releaseLock(); }
  }
  return { ok: true, items: r.items.filter(function (x) { return (x.scope || DEFAULT_SCOPE) === scope; }) };
}

function deleteComment_(b) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const c = readComments_();
    const id = String(b.id || '');
    const before = c.items.length;
    // удаление первого комментария убирает всю ветку
    c.items = c.items.filter(function (x) { return x.id !== id && x.thread !== id; });
    if (c.items.length !== before) writeComments_(c);
    return { ok: true, removed: before - c.items.length };
  } finally {
    lock.releaseLock();
  }
}

/* ───────────── Медиафайлы ───────────── */

function upload_(b) {
  const type = String(b.type || '');
  if (!/^(audio|video)\/[\w.+-]+$|^image\/(png|jpe?g|gif|webp)$/i.test(type)) return { ok: false, error: 'bad_type' };
  if (typeof b.data !== 'string' || !b.data) return { ok: false, error: 'bad_request' };
  const bytes = Utilities.base64Decode(b.data);
  if (bytes.length > MEDIA_MAX) return { ok: false, error: 'too_big' };
  const name = String(b.name || 'файл').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 120);
  const it = DriveApp.getFoldersByName(MEDIA_FOLDER);
  const folder = it.hasNext() ? it.next() : DriveApp.createFolder(MEDIA_FOLDER);
  const file = folder.createFile(Utilities.newBlob(bytes, type, name));
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  const id = file.getId();
  return {
    ok: true,
    id: id,
    url: '',
    preview: 'https://drive.google.com/file/d/' + id + '/preview'
  };
}

// Диск не даёт проигрывать свои файлы на чужих сайтах (отвечает 403),
// поэтому аудио сайт берёт через скрипт. Отдаём только файлы из папки медиа.
function media_(id) {
  try {
    const file = DriveApp.getFileById(String(id || ''));
    let ours = false;
    const parents = file.getParents();
    while (parents.hasNext()) if (parents.next().getName() === MEDIA_FOLDER) ours = true;
    if (!ours || file.isTrashed()) return { ok: false, error: 'not_found' };
    const blob = file.getBlob();
    return { ok: true, type: blob.getContentType(), name: file.getName(), data: Utilities.base64Encode(blob.getBytes()) };
  } catch (err) {
    return { ok: false, error: 'not_found' };
  }
}

/* ───────────── Гуглдок ───────────── */

function обновитьДок() {
  try { flushHistory_(); } catch (e) { console.error(e); }
  try { boardFlushAll_(); } catch (e) { console.error(e); }
  buildDocIfDirty_(false);
}
function собратьДокСейчас() { PROPS.setProperty('DOC_DIRTY', '1'); buildDocIfDirty_(false); }

function markDocDirty_(scope) {
  if (isMain_(scope)) { PROPS.setProperty('DOC_DIRTY', '1'); return; }
  const q = JSON.parse(PROPS.getProperty('DOC_QUEUE') || '[]');
  if (q.indexOf(scope) < 0) { q.push(scope); PROPS.setProperty('DOC_QUEUE', JSON.stringify(q)); }
}
function buildDocIfDirty_(fromSite) {
  const queue = JSON.parse(PROPS.getProperty('DOC_QUEUE') || '[]');
  if (PROPS.getProperty('DOC_DIRTY') !== '1' && !queue.length) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(fromSite ? 1000 : 30000)) return;
  try {
    if (PROPS.getProperty('DOC_DIRTY') === '1') {
      PROPS.deleteProperty('DOC_DIRTY');
      try { buildDoc_(readStore_()); PROPS.setProperty('DOC_BUILT_AT', String(Date.now())); PROPS.deleteProperty('DOC_ERROR'); }
      catch (err) { PROPS.setProperty('DOC_DIRTY', '1'); PROPS.setProperty('DOC_ERROR', new Date().toISOString() + ' ' + String(err && err.message || err).slice(0, 500)); }
    }
    // документы «в работе» остальных редакций — по очереди, пока хватает времени
    const t0 = Date.now();
    let q = JSON.parse(PROPS.getProperty('DOC_QUEUE') || '[]');
    while (q.length && Date.now() - t0 < 200e3) {
      const scope = q.shift();
      PROPS.setProperty('DOC_QUEUE', JSON.stringify(q));
      try { if (scopeExists_(scope)) buildScopeDoc_(scope); }
      catch (err) { PROPS.setProperty('DOC_ERROR', new Date().toISOString() + ' ' + scope + ': ' + String(err && err.message || err).slice(0, 400)); markDocDirty_(scope); break; }
      q = JSON.parse(PROPS.getProperty('DOC_QUEUE') || '[]');
    }
  } finally {
    lock.releaseLock();
  }
}
// у каждой редакции свой документ «в работе» в папке «Низкий порог — документы»
function buildScopeDoc_(scope) {
  const label = scopeLabel_(scope);
  const html = richDocHtml_({ work: label.work, red: label.red, auto: true }, readScope_(scope).episodes, listComments_('', scope).items, null);
  const name = label.work + ' — ' + label.red + ' (в работе)';
  const map = JSON.parse(PROPS.getProperty('SCOPE_DOCS') || '{}');
  let file = null;
  if (map[scope]) { try { file = DriveApp.getFileById(map[scope]); if (file.isTrashed()) file = null; } catch (e) { file = null; } }
  if (file) {
    driveUpload_('https://www.googleapis.com/upload/drive/v3/files/' + file.getId() + '?uploadType=media&supportsAllDrives=true', 'patch', 'text/html; charset=utf-8', Utilities.newBlob(html, 'text/html', 'doc.html').getBytes());
    if (file.getName() !== name) file.setName(name);
  } else {
    map[scope] = createDoc_(name, html, docsFolder_());
    PROPS.setProperty('SCOPE_DOCS', JSON.stringify(map));
  }
}
function scopeDocUrl_(scope) {
  if (isMain_(scope)) return 'https://docs.google.com/document/d/' + DOC_ID + '/edit';
  const id = JSON.parse(PROPS.getProperty('SCOPE_DOCS') || '{}')[scope];
  return id ? 'https://docs.google.com/document/d/' + id + '/edit' : '';
}
function trashScopeDoc_(scope) {
  const map = JSON.parse(PROPS.getProperty('SCOPE_DOCS') || '{}');
  if (map[scope]) { try { DriveApp.getFileById(map[scope]).setTrashed(true); } catch (e) {} delete map[scope]; PROPS.setProperty('SCOPE_DOCS', JSON.stringify(map)); }
}
function docsFolder_() {
  const id = PROPS.getProperty('DOCS_FOLDER');
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  const f = storeFolder_().createFolder('Низкий порог — документы');
  PROPS.setProperty('DOCS_FOLDER', f.getId());
  return f;
}
function createDoc_(name, html, folder) {
  const boundary = 'np' + Date.now();
  const meta = { name: name, mimeType: 'application/vnd.google-apps.document', parents: [folder.getId()] };
  const body = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) +
    '\r\n--' + boundary + '\r\nContent-Type: text/html; charset=UTF-8\r\n\r\n' + html + '\r\n--' + boundary + '--';
  const res = driveUpload_('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true', 'post', 'multipart/related; boundary=' + boundary, Utilities.newBlob(body).getBytes());
  return JSON.parse(res.getContentText()).id;
}

// Документ собирается одним запросом: HTML → Google Doc через Drive API.
// Построчная сборка через DocumentApp на всём сценарии не укладывалась в лимит времени.
function buildDoc_(store) {
  const html = richDocHtml_({ work: 'Низкий порог', red: 'Основная редакция', auto: true }, store.episodes, listComments_('', DEFAULT_SCOPE).items, null);
  const res = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files/' + DOC_ID + '?uploadType=media&supportsAllDrives=true', {
    method: 'patch',
    contentType: 'text/html; charset=utf-8',
    payload: Utilities.newBlob(html, 'text/html', 'doc.html').getBytes(),
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  });
  if (res.getResponseCode() >= 300) throw new Error('Drive ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 300));
}

function esc_(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function docHtml_(store) {
  const when = new Date(store.updatedAt || Date.now());
  const months = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const stamp = Number(Utilities.formatDate(when, 'Asia/Karachi', 'd')) + ' ' +
    months[Number(Utilities.formatDate(when, 'Asia/Karachi', 'M')) - 1] + ' ' +
    Utilities.formatDate(when, 'Asia/Karachi', 'yyyy, HH:mm');
  const out = [];
  out.push('<html><head><meta charset="utf-8"></head><body style="font-family:\'Courier New\';font-size:11pt;">');
  out.push('<p class="title" style="font-size:24pt;font-weight:bold;">Низкий порог</p>');
  out.push('<p style="font-size:9pt;font-style:italic;color:#888888;">Текст с сайта на ' + esc_(stamp) +
    '. Документ собирается автоматически: правки здесь перезапишутся, править нужно на сайте.</p>');
  const eps = Object.keys(store.episodes).map(Number).sort(function (a, b) { return a - b; });
  eps.forEach(function (n) {
    const ep = store.episodes[String(n)];
    out.push('<h1>' + esc_(ep.name || ('Эпизод ' + n)) + '</h1>');
    (ep.scenes || []).forEach(function (scene) {
      if (scene.title) out.push('<h2>' + esc_(scene.title) + '</h2>');
      const conv = htmlToLines_(stripAuthorNotes_(scene.html || ''));
      conv.lines.forEach(function (line) {
        const t = esc_(line.text);
        if (line.kind === 'name') out.push('<p style="font-weight:bold;margin:8pt 0 0;">' + t + '</p>');
        else if (line.kind === 'paren') out.push('<p style="font-style:italic;margin:0;">' + t + '</p>');
        else if (line.kind === 'dialogue') out.push('<p style="margin:0 0 6pt;">' + t + '</p>');
        else if (line.kind === 'plaque') out.push('<p style="margin:0 0 6pt;background-color:#f4f1e8;border:1px solid #e6e0cf;padding:5pt 8pt;">' + t + '</p>');
        else if (line.kind === 'media') out.push('<p style="color:#888888;margin-bottom:6pt;">' + t + '</p>');
        else out.push('<p style="margin-bottom:6pt;">' + t + '</p>');
      });
      conv.notes.forEach(function (note, i) {
        out.push('<p style="font-size:9pt;font-style:italic;color:#666666;margin:0;">[' + (i + 1) + '] ' + esc_(note) + '</p>');
      });
    });
  });
  out.push('</body></html>');
  return out.join('\n');
}

/** HTML сцены → строки сценария + сноски. Без DOM: разметка сайта простая. */
function htmlToLines_(html, clean) {
  const notes = [];
  html = html.replace(/<span\b([^>]*class="[^"]*\bdialogue-line\b[^"]*"[^>]*)>/gi, '\u0005<span$1>'); // имя персонажа
  // короткое название сцены — служебное, в текст не идёт
  html = html.replace(/<div\b[^>]*class="[^"]*\bscene-label\b[^"]*"[^>]*>[\s\S]*?<\/div>/gi, '');
  // заголовок сцены пишется отдельно
  // (только первый — он и есть название; остальные заголовки внутри сцены остаются строками)
  html = html.replace(/<h2\b[^>]*class="[^"]*scene-title[^"]*"[^>]*>[\s\S]*?<\/h2>/i, '');
  html = html.replace(/<button\b[\s\S]*?<\/button>/gi, '');
  // сноски: номер ставим после слова
  // теги с кавычками внутри атрибутов (в data-note лежит HTML сноски)
  html = html.replace(/<span\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/span>/gi, function (m, attrs, inner) {
    const nm = attrs.match(/\bdata-note="([^"]*)"/);
    if (!nm || !/footnote|technique/.test(attrs)) return m;
    if (clean) return inner; // чистая выгрузка: слово остаётся, сноска — нет
    const noteHtml = decode_(nm[1]);
    const noteText = decode_(noteHtml
      .replace(/<img\b[^>]*>/gi, ' [картинка] ')
      .replace(/<div\b[^>]*class="[^"]*player[^"]*"[\s\S]*?<\/div>\s*<\/div>/gi, ' [песня] ')
      .replace(/<(iframe|video)\b[\s\S]*?<\/\1>/gi, ' [видео] ')
      .replace(/<br\s*\/?>|<\/(div|p|figure)>/gi, ' ')
      .replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    notes.push(noteText);
    return inner + '[' + notes.length + ']';
  });
  html = html.replace(/<div\b[^>]*class="[^"]*\bplayer\b[^"]*"[\s\S]*?<\/div>\s*<\/div>/gi, '\n\u0001M[песня]\n');
  // маркеры типов строк
  html = html.replace(/<div\b[^>]*class="([^"]*)"[^>]*>/gi, function (m, cls) {
    if (/\bname\b/.test(cls)) return '\n\u0001N';
    if (/\bdialogue-line\b/.test(cls)) return '\n\u0001D';
    if (/\bparen/.test(cls)) return '\n\u0001P';
    if (/\bplaque\b/.test(cls)) return '\n\u0001Q';
    return '\n';
  });
  html = html.replace(/<br\s*\/?>|<\/(div|p|h\d|li)>|<(p|li|h\d)\b[^>]*>/gi, '\n');
  html = html.replace(/<img\b[^>]*>/gi, '\n\u0001M[картинка]\n').replace(/<(video|iframe)\b[\s\S]*?<\/\1>/gi, '\n\u0001M[видео]\n').replace(/<audio\b[\s\S]*?<\/audio>/gi, '\n\u0001M[песня]\n');
  const text = decode_(html.replace(/<[^>]+>/g, ''));
  const kinds = { N: 'name', D: 'dialogue', P: 'paren', Q: 'plaque', M: 'media' };
  const lines = [];
  text.split('\n').forEach(function (raw) {
    let kind = 'action';
    let s = raw;
    const m = s.match(/^\u0001([NDPQM])/);
    if (m) { kind = kinds[m[1]]; s = s.slice(2); }
    s = s.replace(/\u0001[NDPQM]/g, '').replace(/[ \t ]+/g, ' ').trim();
    if (s.charAt(0) === '\u0005' && kind === 'action') kind = 'name';
    s = s.replace(/\u0005/g, '').trim();
    if (!s) return;
    if (kind === 'dialogue' && /^\(.*\)$/.test(s)) kind = 'paren';
    // на сайте реплика после имени часто размечена как обычная строка
    const prev = lines[lines.length - 1];
    if (kind === 'action' && prev && (prev.kind === 'name' || prev.kind === 'paren')) kind = 'dialogue';
    if (kind === 'media' && (clean || (prev && prev.kind === 'media' && prev.text === s))) return; // один плеер — одна строка; в чистой выгрузке медиа нет
    lines.push({ kind: kind, text: s });
  });
  return { lines: lines, notes: notes };
}

function decode_(s) {
  return s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&laquo;/g, '«').replace(/&raquo;/g, '»')
    .replace(/&mdash;/g, '—').replace(/&ndash;/g, '–').replace(/&hellip;/g, '…')
    .replace(/&#x([0-9a-f]+);/gi, function (m, h) { return String.fromCharCode(parseInt(h, 16)); }).replace(/&#(\d+);/g, function (m, d) { return String.fromCharCode(+d); })
    .replace(/&amp;/g, '&').replace(/\u2026/g, '...');
}


// ── Выгрузка эпизода или сцены в отдельный Google Документ ─────────────
// Чистый текст: заголовки, действие, имена, ремарки, реплики. Без сносок, медиа, пометок и комментариев.
// У каждого эпизода и каждой сцены свой документ: повторная выгрузка заменяет в нём текст, ссылка та же.
function export_(b) {
  const ep = String(b.ep || '');
  const scenes = Array.isArray(b.scenes) ? b.scenes : [];
  if (!ep || !scenes.length) return { ok: false, error: 'нечего выгружать' };
  const whole = !!b.whole;
  const epName = String(b.epName || ('Эпизод ' + ep)).slice(0, 120);
  const sceneTitle = String(scenes[0].title || 'Сцена без названия').slice(0, 160);
  const workName = scopeLabel_(scopeOf_(b.scope)).work;
  const name = workName + ' — ' + epName + (whole ? '' : ' — ' + sceneTitle) + (b.full ? ' (полная)' : '');
  const sc = scopeOf_(b.scope), pre = sc === DEFAULT_SCOPE ? '' : sc + '|';
  const key = pre + (whole ? 'ep:' + ep : 'scene:' + ep + ':' + String(b.sceneKey || sceneTitle).slice(0, 200)) + (b.full ? '|full' : '');
  const full = !!b.full;
  let html;
  if (full) {
    const label = scopeLabel_(sc);
    const eps = {}; eps[ep] = { name: epName, scenes: scenes };
    let items = listComments_(ep, sc).items;
    if (!whole) items = items.filter(function (x) { return Number(x.scene) === Number(b.sceneIndex); });
    html = richDocHtml_({ work: label.work, red: label.red, epName: epName, single: !whole, sceneIndex: whole ? null : Number(b.sceneIndex) }, eps, items, null);
  } else html = exportHtml_(epName, scenes, whole);

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const map = JSON.parse(PROPS.getProperty('EXPORTS') || '{}');
    let file = null;
    if (map[key]) {
      try { file = DriveApp.getFileById(map[key]); if (file.isTrashed()) file = null; } catch (e) { file = null; }
    }
    const existed = !!file;
    let id;
    if (file) {
      id = file.getId();
      driveUpload_('https://www.googleapis.com/upload/drive/v3/files/' + id + '?uploadType=media&supportsAllDrives=true', 'patch', 'text/html; charset=utf-8', Utilities.newBlob(html, 'text/html', 'doc.html').getBytes());
      if (file.getName() !== name) file.setName(name);
    } else {
      const boundary = 'np' + Date.now();
      const meta = { name: name, mimeType: 'application/vnd.google-apps.document', parents: [exportFolder_().getId()] };
      const body = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) +
        '\r\n--' + boundary + '\r\nContent-Type: text/html; charset=UTF-8\r\n\r\n' + html + '\r\n--' + boundary + '--';
      const res = driveUpload_('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true', 'post',
        'multipart/related; boundary=' + boundary, Utilities.newBlob(body).getBytes());
      id = JSON.parse(res.getContentText()).id;
      map[key] = id;
      PROPS.setProperty('EXPORTS', JSON.stringify(map));
    }
    return { ok: true, url: 'https://docs.google.com/document/d/' + id + '/edit', name: name, updated: existed };
  } finally {
    lock.releaseLock();
  }
}

function driveUpload_(url, method, type, bytes) {
  const res = UrlFetchApp.fetch(url, {
    method: method, contentType: type, payload: bytes,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true
  });
  if (res.getResponseCode() >= 300) throw new Error('Drive ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 300));
  return res;
}

// папка «Низкий порог — выгрузки» рядом с данными сайта
function exportFolder_() {
  const id = PROPS.getProperty('EXPORT_FOLDER');
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  const parents = storeFile_().getParents();
  const parent = parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
  const f = parent.createFolder('Низкий порог — выгрузки');
  PROPS.setProperty('EXPORT_FOLDER', f.getId());
  return f;
}

function exportHtml_(epName, scenes, whole) {
  const out = [];
  const P = 'font-family:\'Courier New\';font-size:12pt;line-height:1.15;';
  out.push('<html><head><meta charset="utf-8"></head><body style="' + P + '">');
  if (whole) {
    out.push('<p style="' + P + 'font-size:10pt;color:#777777;margin:0 0 4pt;">Низкий порог</p>');
    out.push('<h1 style="font-family:\'Courier New\';font-size:20pt;font-weight:bold;margin:0 0 18pt;">' + esc_(epName) + '</h1>');
  } else {
    out.push('<p style="' + P + 'font-size:10pt;color:#777777;margin:0 0 4pt;">Низкий порог · ' + esc_(epName) + '</p>');
  }
  scenes.forEach(function (scene) {
    const title = String(scene.title || '').trim();
    if (title) out.push('<h2 style="font-family:\'Courier New\';font-size:' + (whole ? '13pt' : '16pt') + ';font-weight:bold;margin:' + (whole ? '24pt' : '0') + ' 0 12pt;">' + esc_(title) + '</h2>');
    const conv = htmlToLines_(stripAuthorNotes_(String(scene.html || '')), true);
    conv.lines.forEach(function (line) {
      const t = esc_(line.text);
      // как на сайте: имя — слева, жирным, слова — сразу под ним; табличка — плашкой
      if (line.kind === 'name') out.push('<p style="' + P + 'margin:12pt 0 0;font-weight:bold;">' + t + '</p>');
      else if (line.kind === 'paren') out.push('<p style="' + P + 'margin:0;font-style:italic;">' + t + '</p>');
      else if (line.kind === 'dialogue') out.push('<p style="' + P + 'margin:0;">' + t + '</p>');
      else if (line.kind === 'plaque') out.push('<p style="' + P + 'margin:6pt 0 0;background-color:#f4f1e8;border:1px solid #e6e0cf;padding:5pt 8pt;">' + t + '</p>');
      else out.push('<p style="' + P + 'margin:12pt 0 0;">' + t + '</p>');
    });
  });
  out.push('</body></html>');
  return out.join('\n');
}


/* ───────────── Произведения и редакции ─────────────
 * Каталог «Низкий порог — каталог.json»: произведения, у каждого — редакции.
 * Область текста (scope) — «произведение/редакция». «np/main» — исторический основной файл данных:
 * его текст, титул и заставка остаются на месте. Остальные редакции — каждая в своём файле
 * в папке «Низкий порог — редакции». Удалённые файлы уходят в корзину Диска (30 дней можно вернуть).
 */
const MAIN_WORK = 'np';
const DEFAULT_SCOPE = 'np/main';
const CATALOG_NAME = 'Низкий порог — каталог.json';
const REDS_FOLDER = 'Низкий порог — редакции';

function w2scope_(w, r) { return String(w) + '/' + String(r); }
function scopeOf_(s) {
  s = String(s || '');
  return /^[a-z0-9]{1,16}\/[a-z0-9]{1,16}$/.test(s) ? s : DEFAULT_SCOPE;
}
function workOf_(scope) { return scope.split('/')[0]; }
function redOf_(scope) { return scope.split('/')[1]; }
function isMain_(scope) { return scope === DEFAULT_SCOPE; }

function catalogFile_() {
  const id = PROPS.getProperty('CATALOG_ID');
  if (id) { try { const f = DriveApp.getFileById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  return null;
}
function defaultCatalog_() {
  return { works: [{ id: MAIN_WORK, name: 'Низкий порог', kind: 'мультфильм', reds: [{ id: 'main', name: 'Основная редакция' }] }] };
}
function readCatalog_() {
  const f = catalogFile_();
  if (!f) return defaultCatalog_();
  try {
    const c = JSON.parse(f.getBlob().getDataAsString('UTF-8'));
    if (!Array.isArray(c.works)) return defaultCatalog_();
    return c;
  } catch (e) { return defaultCatalog_(); }
}
function writeCatalog_(c) {
  c.updatedAt = Date.now();
  let f = catalogFile_();
  if (!f) {
    f = storeFolder_().createFile(CATALOG_NAME, JSON.stringify(c), 'application/json');
    PROPS.setProperty('CATALOG_ID', f.getId());
  } else f.setContent(JSON.stringify(c));
}
function storeFolder_() {
  const p = storeFile_().getParents();
  return p.hasNext() ? p.next() : DriveApp.getRootFolder();
}
function redsFolder_() {
  const id = PROPS.getProperty('REDS_FOLDER');
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  const f = storeFolder_().createFolder(REDS_FOLDER);
  PROPS.setProperty('REDS_FOLDER', f.getId());
  return f;
}
function findWork_(c, id) { return c.works.filter(function (w) { return w.id === id; })[0] || null; }
function findRed_(w, id) { return w && (w.reds || []).filter(function (r) { return r.id === id; })[0] || null; }
function scopeExists_(scope) {
  if (isMain_(scope)) return true;
  const w = findWork_(readCatalog_(), workOf_(scope));
  const r = findRed_(w, redOf_(scope));
  return !!(r && r.file);
}
function scopeFileOf_(scope) {
  if (isMain_(scope)) return storeFile_();
  const r = findRed_(findWork_(readCatalog_(), workOf_(scope)), redOf_(scope));
  return DriveApp.getFileById(r.file);
}
function readScope_(scope) {
  if (isMain_(scope)) return readStore_();
  try {
    const d = JSON.parse(scopeFileOf_(scope).getBlob().getDataAsString('UTF-8'));
    if (!d.episodes) d.episodes = {};
    return d;
  } catch (e) { return { episodes: {} }; }
}
function writeScope_(scope, data) {
  if (isMain_(scope)) return writeStore_(data);
  data.updatedAt = Date.now();
  const f = scopeFileOf_(scope);
  backupScopeIfDue_(scope, f);
  f.setContent(JSON.stringify({ episodes: data.episodes, updatedAt: data.updatedAt }));
  markDocDirty_(scope);
}
// раз в час — копия файла редакции в «резервные копии / редакции / <произведение> — <редакция>», последние 72
function backupScopeIfDue_(scope, file) {
  const key = 'LAST_BACKUP@' + scope;
  if (Date.now() - Number(PROPS.getProperty(key) || 0) < 3600e3) return;
  try {
    const it = DriveApp.getFoldersByName(BACKUP_FOLDER);
    const root = it.hasNext() ? it.next() : DriveApp.createFolder(BACKUP_FOLDER);
    const sub = (function (parent, name) { const i = parent.getFoldersByName(name); return i.hasNext() ? i.next() : parent.createFolder(name); });
    const reds = sub(root, 'редакции');
    const label = scopeLabel_(scope);
    const folder = sub(reds, label.work + ' — ' + label.red + ' (' + scope.replace('/', '-') + ')');
    file.makeCopy(label.red + ' ' + Utilities.formatDate(new Date(), 'Asia/Karachi', 'yyyy-MM-dd HH-mm') + '.json', folder);
    PROPS.setProperty(key, String(Date.now()));
    const files = [];
    const fi = folder.getFiles();
    while (fi.hasNext()) files.push(fi.next());
    files.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
    files.slice(BACKUP_KEEP).forEach(function (f) { f.setTrashed(true); });
  } catch (e) {}
}
function scopeLabel_(scope) {
  const w = findWork_(readCatalog_(), workOf_(scope)), r = findRed_(w, redOf_(scope));
  return { work: w ? w.name : workOf_(scope), red: r ? r.name : redOf_(scope) };
}
// версия области: меняется и от текста, и от титула/каталога
function scopeVer_(scope) {
  let v = scopeFileOf_(scope).getLastUpdated().getTime();
  const cf = catalogFile_();
  if (cf) v = Math.max(v, cf.getLastUpdated().getTime());
  if (workOf_(scope) === MAIN_WORK && !isMain_(scope)) v = Math.max(v, storeFile_().getLastUpdated().getTime());
  return v;
}
function workTitle_(work) {
  if (work === MAIN_WORK) return readStore_().title || null;
  const w = findWork_(readCatalog_(), work);
  return (w && w.title) || null;
}
function setWorkTitle_(work, title) {
  const c = readCatalog_();
  const w = findWork_(c, work);
  if (!w) return;
  w.title = title;
  writeCatalog_(c);
}
// читателям — без служебного: id файлов и титулы им не нужны
function publicCatalog_(editor) {
  return readCatalog_().works.map(function (w) {
    const access = w.id === MAIN_WORK ? 'password' : (w.access === 'password' ? 'password' : 'open');
    const type = w.type === 'music' ? 'music' : 'text';
    // черновик читателю — только название и пометка «скоро»
    if (w.draft && !editor) return { id: w.id, name: w.name, kind: w.kind || '', type: type, access: access, draft: true, cover: '', reds: [] };
    return { id: w.id, name: w.name, kind: w.kind || '', note: w.note || '', type: type, access: access, draft: !!w.draft,
      cover: access === 'open' ? (w.cover || '') : '', reds: (w.reds || []).map(function (r) { return { id: r.id, name: r.name, draft: !!r.draft }; }) };
  });
}
function cleanName_(s, max) { return String(s || '').replace(/\s+/g, ' ').trim().slice(0, max || 80); }
function newId_(prefix, taken) {
  let id;
  do { id = prefix + Math.random().toString(36).slice(2, 8); } while (taken.indexOf(id) >= 0);
  return id;
}
function emptyEpisodes_() {
  return { '1': { rev: 1, updatedAt: Date.now(), name: 'Эпизод 1', scenes: [{ title: 'НОВАЯ СЦЕНА', html: '<div class="scene-inner"><h2 class="scene-title">НОВАЯ СЦЕНА</h2><div class="block"><div class="action-line"><br></div></div></div>' }] } };
}
function newRedFile_(work, name, episodes) {
  const data = { episodes: episodes, updatedAt: Date.now() };
  return redsFolder_().createFile(work + ' — ' + name + '.json', JSON.stringify(data), 'application/json').getId();
}
// подтверждение удаления: имя набрано полностью (регистр и лишние пробелы не важны)
function sameName_(a, b) { return cleanName_(a).toLowerCase() === cleanName_(b).toLowerCase(); }

function catalogOp_(b) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const c = readCatalog_();
    const op = String(b.op || '');
    const out = { ok: true };
    if (op === 'work_add') {
      const name = cleanName_(b.name);
      if (!name) return { ok: false, error: 'Нужно название' };
      const id = newId_('w', c.works.map(function (w) { return w.id; }));
      const access = b.access === 'password' ? 'password' : 'open';
      if (access === 'password') { const er = setWorkPassword_(id, b.password); if (er) return { ok: false, error: er }; }
      if (b.type === 'music') {
        const file = redsFolder_().createFile(name + ' — альбомы.json', JSON.stringify({ albums: [], rev: 0 }), 'application/json').getId();
        c.works.push({ id: id, name: name, kind: cleanName_(b.kind, 40) || 'музыка', note: cleanName_(b.note, 160), type: 'music', access: access, file: file, reds: [], draft: b.draft !== false, createdAt: Date.now() });
        out.work = id;
      } else {
        c.works.push({ id: id, name: name, kind: cleanName_(b.kind, 40), note: cleanName_(b.note, 160), type: 'text', access: access, draft: b.draft !== false, reds: [{ id: 'r1', name: 'Основная редакция', file: newRedFile_(id, 'Основная редакция', emptyEpisodes_()), createdAt: Date.now() }] });
        markDocDirty_(id + '/r1');
        out.work = id; out.red = 'r1';
      }
    } else if (op === 'work_edit') {
      const w = findWork_(c, b.id);
      if (!w) return { ok: false, error: 'Нет такого произведения' };
      if (b.name != null) { const n = cleanName_(b.name); if (!n) return { ok: false, error: 'Нужно название' }; w.name = n; }
      if (b.kind != null) w.kind = cleanName_(b.kind, 40);
      if (b.note != null) w.note = cleanName_(b.note, 160);
      if (b.access != null && w.id !== MAIN_WORK) {
        const access = b.access === 'password' ? 'password' : 'open';
        if (access === 'password' && (b.password || w.access !== 'password')) {
          if (!b.password && !workSecret_(w.id).hash) return { ok: false, error: 'Задайте пароль' };
          if (b.password) { const er = setWorkPassword_(w.id, b.password); if (er) return { ok: false, error: er }; }
        }
        w.access = access;
      }
    } else if (op === 'work_delete') {
      const w = findWork_(c, b.id);
      if (!w) return { ok: false, error: 'Нет такого произведения' };
      if (w.id === MAIN_WORK) return { ok: false, error: '«' + w.name + '» — основное произведение сайта, его удалить нельзя' };
      if (!sameName_(b.confirm, w.name)) return { ok: false, error: 'Название набрано не так' };
      (w.reds || []).forEach(function (r) { if (r.file) { try { DriveApp.getFileById(r.file).setTrashed(true); } catch (e) {} } trashScopeDoc_(w.id + '/' + r.id); });
      if (w.file) { try { DriveApp.getFileById(w.file).setTrashed(true); } catch (e) {} }
      PROPS.deleteProperty('WPASS_' + w.id);
      c.works = c.works.filter(function (x) { return x !== w; });
    } else if (op === 'work_move') {
      const i = c.works.findIndex(function (w) { return w.id === b.id; }), j = i + (Number(b.dir) < 0 ? -1 : 1);
      if (i >= 0 && j >= 0 && j < c.works.length) { const t = c.works[i]; c.works[i] = c.works[j]; c.works[j] = t; }
    } else if (op === 'red_add') {
      const w = findWork_(c, b.work);
      if (!w) return { ok: false, error: 'Нет такого произведения' };
      const name = cleanName_(b.name);
      if (!name) return { ok: false, error: 'Нужно название' };
      const id = newId_('r', (w.reds || []).map(function (r) { return r.id; }));
      let episodes = emptyEpisodes_();
      const from = b.from ? findRed_(w, String(b.from)) : null;
      if (b.from && !from) return { ok: false, error: 'Нет исходной редакции' };
      if (from) {
        const src = readScope_(w.id + '/' + from.id).episodes || {};
        episodes = JSON.parse(JSON.stringify(src));
        Object.keys(episodes).forEach(function (k) { episodes[k].rev = 1; episodes[k].updatedAt = Date.now(); });
      }
      w.reds.push({ id: id, name: name, file: newRedFile_(w.id, name, episodes), from: from ? from.id : '', draft: b.draft !== false, createdAt: Date.now() });
      if (from) copyComments_(w.id + '/' + from.id, w.id + '/' + id);
      markDocDirty_(w.id + '/' + id);
      out.work = w.id; out.red = id;
    } else if (op === 'red_edit') {
      const r = findRed_(findWork_(c, b.work), b.id);
      if (!r) return { ok: false, error: 'Нет такой редакции' };
      const n = cleanName_(b.name);
      if (!n) return { ok: false, error: 'Нужно название' };
      r.name = n;
      markDocDirty_(w2scope_(b.work, r.id));
    } else if (op === 'red_delete') {
      const w = findWork_(c, b.work), r = findRed_(w, b.id);
      if (!r) return { ok: false, error: 'Нет такой редакции' };
      if (w.id + '/' + r.id === DEFAULT_SCOPE) return { ok: false, error: 'Основную редакцию «Низкого порога» удалить нельзя — в ней исходный текст сайта' };
      if (w.reds.length < 2) return { ok: false, error: 'Это единственная редакция — удалите произведение целиком' };
      if (!sameName_(b.confirm, r.name)) return { ok: false, error: 'Название набрано не так' };
      if (r.file) { try { DriveApp.getFileById(r.file).setTrashed(true); } catch (e) {} }
      trashScopeDoc_(w.id + '/' + r.id);
      w.reds = w.reds.filter(function (x) { return x !== r; });
    } else if (op === 'red_move') {
      const w = findWork_(c, b.work);
      const i = w ? w.reds.findIndex(function (r) { return r.id === b.id; }) : -1, j = i + (Number(b.dir) < 0 ? -1 : 1);
      if (i >= 0 && j >= 0 && j < w.reds.length) { const t = w.reds[i]; w.reds[i] = w.reds[j]; w.reds[j] = t; }
    } else return { ok: false, error: 'unknown_op' };
    writeCatalog_(c);
    out.works = publicCatalog_();
    return out;
  } finally {
    lock.releaseLock();
  }
}
// обсуждения переезжают в копию редакции вместе с текстом
function copyComments_(fromScope, toScope) {
  const cm = readComments_();
  const src = cm.items.filter(function (x) { return (x.scope || DEFAULT_SCOPE) === fromScope; });
  if (!src.length) return;
  const map = {};
  src.forEach(function (x) { map[x.id] = Utilities.getUuid().slice(0, 12); });
  src.forEach(function (x) {
    const y = JSON.parse(JSON.stringify(x));
    y.id = map[x.id];
    y.thread = map[x.thread] || x.thread;
    y.replyTo = map[x.replyTo] || x.replyTo;
    y.scope = toScope;
    cm.items.push(y);
  });
  writeComments_(cm);
}

/* ───────────── Полный документ: разметка, эффекты, сноски, картинки, обсуждения ─────────────
 * Эффекты сайта (глитч, свечение, тряска…) Google Документ не умеет — такие места подсвечены,
 * рядом мелкая подпись, какой эффект. Сноски — нумерованные примечания в конце сцены, с картинками.
 * Песни и видео — подписью со ссылкой. Пометки на полях — отдельной строкой. Обсуждения — в конце.
 */
const FX_NAMES = { glitch: 'глитч', shake: 'тряска', bloom: 'свечение', amber: 'жёлтое свечение', censor: 'цензура', scramble: 'рандомизация', blur: 'размытие', wave: 'волна' };
// у каждого эффекта своя подсветка; легенда — в начале документа
const FX_COLORS = { 'свечение': '#d6f1ed', 'жёлтое свечение': '#fbefc6', 'тряска': '#eedcf5', 'глитч': '#f9d9d4', 'цензура': '#dddddd', 'рандомизация': '#dbe6fa', 'размытие': '#e6e6e6', 'волна': '#e2f0d9' };

function htmlToRich_(html) {
  const notes = [];
  let label = '';
  html = String(html || '');
  html = html.replace(/<span\b([^>]*class="[^"]*\bdialogue-line\b[^"]*"[^>]*)>/gi, '\u0005<span$1>'); // имя персонажа
  html = html.replace(/<div\b[^>]*class="[^"]*\bscene-label\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i, function (m, t) { label = decode_(t.replace(/<[^>]+>/g, '')).trim(); return ''; });
  html = html.replace(/<h2\b[^>]*class="[^"]*scene-title[^"]*"[^>]*>[\s\S]*?<\/h2>/i, '');
  html = html.replace(/<button\b[\s\S]*?<\/button>/gi, '');
  // пометки автора на полях
  html = html.replace(/<div class="a-note"[^>]*>[\s\S]*?<span class="a-note-t">([\s\S]*?)<\/span>[\s\S]*?<\/div>/g, function (m, t) {
    return '\n\u0001A' + decode_(t.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim() + '\n';
  });
  // span'ы — изнутри наружу: сноски → номер, эффекты → подсветка, прочее — просто текст
  const SPAN = /<span\b((?:[^>"']|"[^"]*"|'[^']*')*)>((?:(?!<span\b)[\s\S])*?)<\/span>/i;
  let guard = 0;
  while (SPAN.test(html) && guard++ < 20000) {
    html = html.replace(SPAN, function (m, attrs, inner) {
      const nm = attrs.match(/\bdata-note="([^"]*)"/);
      if (nm && /footnote|technique/.test(attrs)) {
        notes.push(noteRich_(decode_(nm[1])));
        return inner + '\u0002n' + notes.length + '\u0003';
      }
      const kinds = [];
      const cls = (attrs.match(/\bclass="([^"]*)"/) || [])[1] || '';
      cls.replace(/\bfx-([a-z]+)/g, function (x, k) { if (FX_NAMES[k] && kinds.indexOf(FX_NAMES[k]) < 0) kinds.push(FX_NAMES[k]); });
      Object.keys(FX_NAMES).forEach(function (k) { if (new RegExp('\\bdata-' + k + '\\b').test(attrs) && kinds.indexOf(FX_NAMES[k]) < 0) kinds.push(FX_NAMES[k]); });
      if (/\bdata-orig=/.test(attrs) && kinds.indexOf('рандомизация') < 0) kinds.push('рандомизация');
      if (!kinds.length || !inner.replace(/<[^>]+>/g, '').trim()) return inner;
      return '\u0002e' + kinds.join(', ') + '\u0003' + inner + '\u0002x\u0003';
    });
  }
  // медиа
  html = html.replace(/<div\b[^>]*class="[^"]*\bplayer\b[^"]*"[\s\S]*?<\/div>\s*<\/div>/gi, function (m) {
    const id = (m.match(/data-drive="([^"]+)"/) || [])[1];
    const src = (m.match(/<(?:audio|source)\b[^>]*\bsrc="([^"]+)"/) || [])[1];
    const t = decode_((m.match(/class="[^"]*\b(?:player-title|p-title|title)\b[^"]*"[^>]*>([^<]*)</) || [])[1] || '').trim();
    return '\n\u0001M♪ ' + (t || 'Песня') + '\u0004' + (id ? 'https://drive.google.com/file/d/' + id + '/view' : (src && /^https?:/.test(src) ? src : '')) + '\n';
  });
  html = html.replace(/<audio\b([^>]*)>[\s\S]*?<\/audio>/gi, function (m, a) {
    const id = (a.match(/data-drive="([^"]+)"/) || [])[1];
    return '\n\u0001M♪ Песня\u0004' + (id ? 'https://drive.google.com/file/d/' + id + '/view' : '') + '\n';
  });
  html = html.replace(/<(iframe|video)\b([^>]*)>[\s\S]*?<\/\1>/gi, function (m, tag, a) {
    const src = (a.match(/\bsrc="([^"]+)"/) || [])[1] || '';
    return '\n\u0001M▶ Видео\u0004' + (/^https?:/.test(src) ? decode_(src) : '') + '\n';
  });
  html = html.replace(/<img\b([^>]*)>/gi, function (m, a) {
    const src = (a.match(/\bsrc="([^"]+)"/) || [])[1] || '';
    return src ? '\n\u0001I' + decode_(src) + '\n' : '';
  });
  html = html.replace(/<div\b[^>]*class="([^"]*)"[^>]*>/gi, function (m, cls) {
    if (/\bname\b/.test(cls)) return '\n\u0001N';
    if (/\bdialogue-line\b/.test(cls)) return '\n\u0001D';
    if (/\bparen/.test(cls)) return '\n\u0001P';
    if (/\bplaque\b/.test(cls)) return '\n\u0001Q';
    return '\n';
  });
  html = html.replace(/<br\s*\/?>|<\/(div|p|h\d|li)>|<(p|li|h\d)\b[^>]*>/gi, '\n');
  const text = decode_(html.replace(/<[^>]+>/g, ''));
  const kinds = { N: 'name', D: 'dialogue', P: 'paren', Q: 'plaque', M: 'media', I: 'image', A: 'anote' };
  const lines = [];
  text.split('\n').forEach(function (raw) {
    let kind = 'action', s = raw;
    const m = s.match(/^\u0001([NDPQMIA])/);
    if (m) { kind = kinds[m[1]]; s = s.slice(2); }
    s = s.replace(/\u0001[NDPQMIA]/g, '');
    if (kind !== 'image' && kind !== 'media') s = s.replace(/[ \t ]+/g, ' ').trim();
    if (kind === 'action' && s.replace(/^(\u0002e[^\u0003]*\u0003)+/, '').charAt(0) === '\u0005') kind = 'name';
    s = s.replace(/\u0005/g, '');
    if (!s.replace(/\u0002[^\u0003]*\u0003/g, '').trim() && kind !== 'image') return;
    if (kind === 'dialogue' && /^\(.*\)$/.test(s)) kind = 'paren';
    const prev = lines[lines.length - 1];
    if (kind === 'action' && prev && (prev.kind === 'name' || prev.kind === 'paren')) kind = 'dialogue';
    if (kind === 'media' && prev && prev.kind === 'media' && prev.text === s) return;
    lines.push({ kind: kind, text: s });
  });
  return { lines: lines, notes: notes, label: label };
}
// сноска: текст и картинки
function noteRich_(h) {
  const imgs = [];
  h.replace(/<img\b[^>]*\bsrc="([^"]+)"/gi, function (m, src) { imgs.push(decode_(src)); return m; });
  const text = decode_(h.replace(/<img\b[^>]*>/gi, ' ')
    .replace(/<div\b[^>]*class="[^"]*player[^"]*"[\s\S]*?<\/div>\s*<\/div>/gi, ' [песня] ')
    .replace(/<(iframe|video)\b[\s\S]*?<\/\1>/gi, ' [видео] ')
    .replace(/<br\s*\/?>|<\/(div|p|figure)>/gi, ' ')
    .replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
  return { text: text, imgs: imgs };
}
function imgTag_(src, w) {
  if (!/^(https?:|data:image\/)/.test(src)) return '';
  return '<img src="' + String(src).replace(/"/g, '&quot;') + '" style="max-width:' + w + 'px;width:' + w + 'px;height:auto;">';
}
// текст строки с маркерами → HTML: подсветка эффектов, номера сносок
function richInline_(s) {
  const stack = [];
  // соседние места с одним и тем же эффектом (на сайте он часто стоит на каждом слове) — одним куском
  const JOIN = /\u0002e([^\u0003]*)\u0003((?:(?!\u0002[ex])[\s\S])*)\u0002x\u0003([\s.,;:!?…—–«»"()-]{0,6})\u0002e\1\u0003/;
  let g = 0;
  while (JOIN.test(s) && g++ < 2000) s = s.replace(JOIN, '\u0002e$1\u0003$2$3');
  return esc_(s)
    .replace(/\u0002n(\d+)\u0003/g, '<sup style="color:#8a6d1a;">[$1]</sup>')
    .replace(/\u0002e([^\u0003]*)\u0003|\u0002x\u0003/g, function (m, k) {
      if (k !== undefined) { stack.push(k); return '<span style="background-color:' + (FX_COLORS[k.split(', ')[0]] || '#eeeeee') + ';">'; }
      stack.pop();
      return '</span>';
    });
}
// Шрифт — одно имя, без запасных: Google Документы, увидев «'Courier New',monospace», ставят «Courier»,
// в котором нет кириллицы, — русские буквы подменяются другим шрифтом, а пробелы и знаки остаются
// моноширинными («себя .», рваные интервалы).
function richDocHtml_(meta, episodes, comments, _) {
  const P = 'font-family:\'Courier New\';font-size:12pt;line-height:1.15;';
  const G = 'font-family:Arial;font-size:9pt;color:#777777;';
  const out = [];
  out.push('<html><head><meta charset="utf-8"></head><body style="' + P + '">');
  const months = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const fmt = function (ts) {
    const d = new Date(ts);
    return Number(Utilities.formatDate(d, 'Asia/Karachi', 'd')) + ' ' + months[Number(Utilities.formatDate(d, 'Asia/Karachi', 'M')) - 1] + ' ' + Utilities.formatDate(d, 'Asia/Karachi', 'yyyy, HH:mm');
  };
  out.push('<p style="' + P + 'font-size:22pt;font-weight:bold;margin:0;">' + esc_(meta.work) + '</p>');
  out.push('<p style="' + G + 'font-size:10pt;margin:4pt 0 0;">' + esc_(meta.red) + (meta.epName ? ' · ' + esc_(meta.epName) : '') + ' · на ' + esc_(fmt(Date.now())) + '</p>');
  out.push('<p style="' + G + 'margin:6pt 0 4pt;">' + (meta.auto ? 'Документ собирается автоматически после правок на сайте: всё, что исправлено здесь, перезапишется. Править нужно на сайте. ' : '') +
    '[1], [2]… — сноски, их текст в конце сцены. ✎ — пометки автора на полях. Подсветкой отмечены эффекты на сайте:</p>');
  out.push('<p style="' + G + 'margin:0 0 18pt;">' + ['свечение', 'жёлтое свечение', 'тряска', 'глитч', 'рандомизация', 'цензура'].map(function (k) {
    return '<span style="background-color:' + FX_COLORS[k] + ';color:#333333;">&nbsp;' + k + '&nbsp;</span>';
  }).join(' ') + '</p>');
  const eps = Object.keys(episodes || {}).map(Number).sort(function (a, b) { return a - b; });
  eps.forEach(function (n) {
    const ep = episodes[String(n)];
    if (!meta.single) out.push('<h1 style="' + P + 'font-size:18pt;font-weight:bold;margin:26pt 0 10pt;">' + esc_(ep.name || ('Эпизод ' + n)) + '</h1>');
    (ep.scenes || []).forEach(function (scene, si) {
      if (meta.single && meta.sceneIndex != null && si !== 0) return;
      const conv = htmlToRich_(scene.html);
      if (conv.label) out.push('<p style="' + G + 'margin:22pt 0 2pt;">' + esc_(conv.label) + '</p>');
      if (scene.title) out.push('<h2 style="' + P + 'font-size:13pt;font-weight:bold;margin:' + (conv.label ? '0' : '22pt') + ' 0 10pt;">' + esc_(scene.title) + '</h2>');
      conv.lines.forEach(function (line) {
        const t = richInline_(line.text);
        if (line.kind === 'name') out.push('<p style="' + P + 'margin:12pt 0 0;font-weight:bold;">' + t + '</p>');
        else if (line.kind === 'paren') out.push('<p style="' + P + 'margin:0;font-style:italic;">' + t + '</p>');
        else if (line.kind === 'dialogue') out.push('<p style="' + P + 'margin:0;">' + t + '</p>');
        else if (line.kind === 'plaque') out.push('<p style="' + P + 'margin:6pt 0 0;background-color:#f4f1e8;border:1px solid #e6e0cf;padding:5pt 8pt;">' + t + '</p>');
        else if (line.kind === 'anote') out.push('<p style="' + G + 'color:#9a5b12;margin:14pt 0 0;border-top:1px solid #e6c9a0;padding-top:3pt;">✎ ' + esc_(line.text) + '</p>');
        else if (line.kind === 'image') out.push('<p style="margin:10pt 0 0;">' + imgTag_(line.text, 360) + '</p>');
        else if (line.kind === 'media') {
          const parts = line.text.split('\u0004');
          out.push('<p style="' + G + 'font-size:10pt;margin:10pt 0 0;">' + esc_(parts[0]) + (parts[1] ? ' — <a href="' + esc_(parts[1]) + '">' + esc_(parts[1]) + '</a>' : '') + '</p>');
        }
        else out.push('<p style="' + P + 'margin:12pt 0 0;">' + t + '</p>');
      });
      if (conv.notes.length) {
        out.push('<p style="' + G + 'margin:14pt 0 2pt;border-top:1px solid #dddddd;padding-top:4pt;">Сноски</p>');
        conv.notes.forEach(function (note, i) {
          out.push('<p style="' + G + 'font-size:10pt;color:#444444;margin:2pt 0 0;">[' + (i + 1) + '] ' + esc_(note.text) + '</p>');
          note.imgs.forEach(function (src) { out.push('<p style="margin:4pt 0 0;">' + imgTag_(src, 220) + '</p>'); });
        });
      }
    });
  });
  // обсуждения читателей — по сценам, ветками
  const items = (comments || []).slice().sort(function (a, b) { return a.ts - b.ts; });
  if (items.length) {
    out.push('<h1 style="' + P + 'font-size:18pt;font-weight:bold;margin:30pt 0 6pt;">Обсуждения читателей</h1>');
    const roots = items.filter(function (x) { return x.thread === x.id || String(x.thread).indexOf('legacy:') === 0 && !items.some(function (y) { return y.id === x.thread; }); });
    const seen = {};
    roots.sort(function (a, b) { return (Number(a.ep) - Number(b.ep)) || (a.scene - b.scene) || (a.ts - b.ts); }).forEach(function (r) {
      if (seen[r.thread]) return;
      seen[r.thread] = 1;
      const thread = items.filter(function (x) { return x.thread === r.thread; });
      out.push('<p style="' + G + 'font-size:10pt;margin:16pt 0 2pt;">' + esc_((episodes[String(r.ep)] && episodes[String(r.ep)].name) || ('Эпизод ' + r.ep)) + ' · ' + esc_(r.sceneTitle || ('сцена ' + (Number(r.scene) + 1))) + '</p>');
      if (r.quote) out.push('<p style="' + P + 'font-style:italic;color:#555555;margin:0 0 4pt;border-left:2px solid #dddddd;padding-left:6pt;">«' + esc_(r.quote) + '»</p>');
      thread.forEach(function (c, i) {
        const body = noteRich_(String(c.html || ''));
        out.push('<p style="font-family:Arial;font-size:10pt;margin:' + (i ? '6pt 0 0 0.4in' : '4pt 0 0') + ';"><b>' + esc_(c.name || 'аноним') + (c.editor ? ' (автор)' : '') + '</b> <span style="color:#888888;">· ' + esc_(fmt(c.ts)) + '</span></p>');
        if (body.text) out.push('<p style="font-family:Arial;font-size:10pt;margin:1pt 0 0 ' + (i ? '0.4in' : '0') + ';">' + esc_(body.text) + '</p>');
        body.imgs.forEach(function (src) { out.push('<p style="margin:3pt 0 0 ' + (i ? '0.4in' : '0') + ';">' + imgTag_(src, 200) + '</p>'); });
      });
    });
  }
  out.push('</body></html>');
  return out.join('\n');
}


/* ───────────── Картинки на Google Диске ─────────────
 * Любая картинка — файлом, из буфера или по ссылке — перед вставкой ложится в папку
 * «Низкий порог — картинки» (доступ по ссылке), а в текст идёт её адрес на Диске.
 * По ссылке скачивает сам скрипт. Одинаковые картинки не дублируются.
 * Класть могут редактор и вошедшие читатели (картинки в обсуждениях).
 */
const IMAGES_FOLDER = 'Низкий порог — картинки';
const IMAGE_MAX = 15 * 1024 * 1024;
function imageUrl_(id) { return 'https://lh3.googleusercontent.com/d/' + id + '=w1600'; }
function imagesFolder_() {
  const id = PROPS.getProperty('IMAGES_FOLDER');
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  const f = storeFolder_().createFolder(IMAGES_FOLDER);
  PROPS.setProperty('IMAGES_FOLDER', f.getId());
  return f;
}
function imagePut_(b) {
  const editor = !!checkToken_(b.token);
  if (!editor && !readerOk_(b.key, cleanId_(b.work) || MAIN_WORK)) return { ok: false, error: 'key' };
  if (!editor && !rate_('image', 40, 600)) return { ok: false, error: 'busy' };
  let blob;
  if (b.url) {
    const url = String(b.url);
    if (!/^https?:\/\//i.test(url) || url.length > 2000) return { ok: false, error: 'bad_url' };
    let r;
    try {
      r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; NizkiyPorog/1.0)', 'Accept': 'image/*,*/*;q=0.8' } });
    } catch (e) { return { ok: false, error: 'fetch' }; }
    if (r.getResponseCode() >= 300) return { ok: false, error: 'fetch_' + r.getResponseCode() };
    blob = r.getBlob();
  } else if (typeof b.data === 'string' && b.data) {
    blob = Utilities.newBlob(Utilities.base64Decode(b.data), String(b.type || 'image/jpeg'));
  } else return { ok: false, error: 'bad_request' };
  const bytes = blob.getBytes();
  const type = String(blob.getContentType() || '');
  if (!/^image\/(png|jpe?g|gif|webp|avif|bmp)$/i.test(type)) return { ok: false, error: 'not_image' }; // svg — нет: в нём бывает код
  if (bytes.length > IMAGE_MAX) return { ok: false, error: 'too_big' };
  const hash = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, bytes)).replace(/=+$/, '');
  const known = PROPS.getProperty('IMG_' + hash);
  if (known) {
    try { if (!DriveApp.getFileById(known).isTrashed()) return { ok: true, id: known, url: imageUrl_(known), reused: true }; } catch (e) {}
  }
  const ext = (type.split('/')[1] || 'jpg').replace('jpeg', 'jpg').replace(/\W.*$/, '');
  const name = String(b.name || 'картинка').replace(/[\\/:*?"<>|]+/g, '_').replace(/\.\w{2,5}$/, '').slice(0, 80) + ' ' + Utilities.formatDate(new Date(), 'Asia/Karachi', 'yyyy-MM-dd HH-mm') + '.' + ext;
  const file = imagesFolder_().createFile(Utilities.newBlob(bytes, type, name));
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  PROPS.setProperty('IMG_' + hash, file.getId());
  return { ok: true, id: file.getId(), url: imageUrl_(file.getId()) };
}

/* ───────────── Доска сценария ─────────────
   Видна только редактору (вход по паролю редактора) и нейросети с отдельным ключом.
   Доска одной редакции произведения — набор элементов { id, t, u, … }: рамки-эпизоды, карточки сцен,
   плашки, ружья, связи. Правки сливаются поэлементно: побеждает более поздняя (u — время правки).
   Рабочая копия — в кэше скрипта (быстро для «вживую»), на Диск пишется не чаще раза в 30 секунд
   и по расписанию; раз в 15 минут — снимок в «версии доски». */
const BOARD_CHUNK = 40000;
const BOARD_TYPES = { frame: 1, card: 1, plate: 1, gun: 1, link: 1, char: 1, cfg: 1 };

function boardKey_(scope) { return String(scope).replace(/[^A-Za-z0-9]/g, '_'); }
function boardAuth_(b) {
  if (b.token && checkToken_(b.token)) return { who: 'editor' };
  if (b.ai && boardAiOk_(b.ai)) return { who: 'ai' };
  return null;
}
function boardAiOk_(k) {
  const h = PROPS.getProperty('BOARD_AI_HASH');
  return !!h && String(k).length >= 20 && sha_('board-ai:' + k) === h;
}
function boardCacheGet_(scope) {
  const c = CacheService.getScriptCache(), k = 'bd:' + boardKey_(scope);
  const n = Number(c.get(k + ':n') || 0);
  if (!n) return null;
  const keys = [];
  for (let i = 0; i < n; i++) keys.push(k + ':' + i);
  const m = c.getAll(keys);
  let s = '';
  for (let i = 0; i < n; i++) { if (m[keys[i]] == null) return null; s += m[keys[i]]; }
  try { return JSON.parse(s); } catch (e) { return null; }
}
function boardCachePut_(scope, d) {
  const c = CacheService.getScriptCache(), k = 'bd:' + boardKey_(scope);
  const s = JSON.stringify(d), n = Math.max(1, Math.ceil(s.length / BOARD_CHUNK));
  const o = {};
  for (let i = 0; i < n; i++) o[k + ':' + i] = s.slice(i * BOARD_CHUNK, (i + 1) * BOARD_CHUNK);
  o[k + ':n'] = String(n);
  c.putAll(o, 21600);
}
function boardName_(scope) {
  const p = String(scope).split('/');
  const w = findWork_(readCatalog_(), p[0]);
  const r = w && p[1] ? findRed_(w, p[1]) : null;
  return (w ? w.name : p[0]) + (r && (w.reds || []).length > 1 ? ' (' + r.name + ')' : '');
}
function boardFile_(scope, create) {
  const id = PROPS.getProperty('BOARD_FILE_' + boardKey_(scope));
  if (id) { try { const f = DriveApp.getFileById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  if (!create) return null;
  const f = storeFolder_().createFile(boardName_(scope) + ' — доска.json', JSON.stringify({ rev: 0, els: {} }), 'application/json');
  PROPS.setProperty('BOARD_FILE_' + boardKey_(scope), f.getId());
  return f;
}
function boardLoad_(scope) {
  let d = boardCacheGet_(scope);
  if (d) return d;
  const f = boardFile_(scope, false);
  d = { rev: 0, els: {} };
  if (f) { try { d = JSON.parse(f.getBlob().getDataAsString('UTF-8')); } catch (e) {} }
  d.els = d.els || {};
  d.rev = Number(d.rev) || 0;
  d.flushedAt = Date.now();
  boardCachePut_(scope, d);
  return d;
}
function boardFlush_(scope, d) {
  boardFile_(scope, true).setContent(JSON.stringify({ rev: d.rev, els: d.els, savedAt: Date.now() }));
  d.flushedAt = Date.now();
  d.dirty = false;
}
// что ещё не записано на Диск — дописывается по расписанию (обновитьДок)
function boardFlushAll_() {
  const list = JSON.parse(PROPS.getProperty('BOARD_DIRTY') || '[]');
  if (!list.length) return;
  list.forEach(function (scope) {
    try { const d = boardCacheGet_(scope); if (d && d.dirty) { boardFlush_(scope, d); boardCachePut_(scope, d); } } catch (e) { console.error(e); }
  });
  PROPS.deleteProperty('BOARD_DIRTY');
}
function boardMarkDirty_(scope) {
  const list = JSON.parse(PROPS.getProperty('BOARD_DIRTY') || '[]');
  if (list.indexOf(scope) < 0) { list.push(scope); PROPS.setProperty('BOARD_DIRTY', JSON.stringify(list)); }
}
// элемент доски: только известные типы и простые значения, без разметки; размер ограничен
function boardClean_(e) {
  if (!e || typeof e !== 'object') return null;
  const id = String(e.id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  if (!id) return null;
  const u = Number(e.u) || Date.now();
  if (e.del) return { id: id, del: 1, u: u };
  if (!BOARD_TYPES[e.t]) return null;
  const clean = function (v, depth) {
    if (v == null) return v;
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    if (typeof v === 'boolean') return v;
    if (typeof v === 'string') return v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, 8000);
    if (depth > 3) return null;
    if (Array.isArray(v)) return v.slice(0, 400).map(function (x) { return clean(x, depth + 1); });
    const o = {};
    Object.keys(v).slice(0, 40).forEach(function (k) { if (/^[A-Za-z0-9_]{1,24}$/.test(k)) o[k] = clean(v[k], depth + 1); });
    return o;
  };
  const x = clean(e, 0);
  x.id = id; x.u = u;
  delete x.r;
  if (JSON.stringify(x).length > 30000) return null;
  return x;
}

function boardSync_(b) {
  const auth = boardAuth_(b);
  if (!auth) return { ok: false, error: 'auth' };
  const scope = scopeOf_(b.scope);
  if (!scopeExists_(scope)) return { ok: false, error: 'no_scope' };
  const key = boardKey_(scope), c = CacheService.getScriptCache(), rk = 'bdrev:' + key;
  // курсоры и выделение других — для работы вдвоём
  const now = Date.now(), sid = plain_(b.sid, 40);
  let cur = {};
  try { cur = JSON.parse(c.get('bdcur:' + key) || '{}'); } catch (e) {}
  if (sid) {
    if (b.bye) delete cur[sid];
    else {
      const k = b.cursor || {};
      cur[sid] = { x: Number(k.x) || 0, y: Number(k.y) || 0, on: !!k.on, sel: plain_(k.sel, 40), name: plain_(b.name, 40) || (auth.who === 'ai' ? 'нейросеть' : 'редактор'), ai: auth.who === 'ai', t: now };
    }
  }
  Object.keys(cur).forEach(function (k) { if (now - cur[k].t > 20000) delete cur[k]; });
  c.put('bdcur:' + key, JSON.stringify(cur), 600);
  const people = Object.keys(cur).filter(function (k) { return k !== sid; }).map(function (k) { return Object.assign({ sid: k }, cur[k]); });

  const incoming = Array.isArray(b.els) ? b.els : [];
  const since = Number(b.since) || 0;
  const known = c.get(rk);
  // ничего не прислали и у нас та же версия — отвечаем сразу, не трогая доску
  if (!incoming.length && known != null && since > 0 && since === Number(known)) return { ok: true, rev: since, els: [], people: people };
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const d = boardLoad_(scope);
    if (incoming.length) {
      d.rev++;
      incoming.slice(0, 3000).forEach(function (e) {
        const x = boardClean_(e);
        if (!x) return;
        const old = d.els[x.id];
        if (old && (old.u || 0) > x.u) return; // на доске уже более поздняя правка
        x.r = d.rev;
        d.els[x.id] = x;
      });
      // следы удалённого храним месяц — чтобы удаление дошло до всех открытых досок
      Object.keys(d.els).forEach(function (k) { const e = d.els[k]; if (e.del && now - e.u > 30 * 864e5) delete d.els[k]; });
      d.dirty = true;
      if (now - (d.flushedAt || 0) > 30000) boardFlush_(scope, d);
      else boardMarkDirty_(scope);
      boardCachePut_(scope, d);
      boardSnapMaybe_(scope, d, false);
    }
    c.put(rk, String(d.rev), 21600);
    const full = since <= 0 || since > d.rev;
    const els = Object.keys(d.els).map(function (k) { return d.els[k]; }).filter(function (e) { return full || (e.r || 0) > since; });
    return { ok: true, rev: d.rev, els: els, full: full, people: people, who: auth.who };
  } finally { lock.releaseLock(); }
}
function boardFlushNow_(b) {
  if (!boardAuth_(b)) return { ok: false, error: 'auth' };
  const scope = scopeOf_(b.scope), d = boardCacheGet_(scope);
  if (d && d.dirty) { boardFlush_(scope, d); boardCachePut_(scope, d); }
  return { ok: true };
}

// ── Версии: сжатые снимки в отдельном файле, не больше 60 ──
function boardVersionsFile_(scope, create) {
  const id = PROPS.getProperty('BOARD_VER_' + boardKey_(scope));
  if (id) { try { const f = DriveApp.getFileById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  if (!create) return null;
  const f = storeFolder_().createFile(boardName_(scope) + ' — доска, версии.json', '[]', 'application/json');
  PROPS.setProperty('BOARD_VER_' + boardKey_(scope), f.getId());
  return f;
}
function boardVersions_(scope) {
  const f = boardVersionsFile_(scope, false);
  if (!f) return [];
  try { return JSON.parse(f.getBlob().getDataAsString('UTF-8')) || []; } catch (e) { return []; }
}
function boardSnapMaybe_(scope, d, force) {
  const pk = 'BOARD_SNAP_' + boardKey_(scope), last = Number(PROPS.getProperty(pk) || 0);
  if (!force && Date.now() - last < 15 * 60000) return;
  const live = {};
  Object.keys(d.els).forEach(function (k) { if (!d.els[k].del) live[k] = d.els[k]; });
  const z = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(JSON.stringify(live), 'application/json')).getBytes());
  const list = boardVersions_(scope);
  const count = { cards: 0, plates: 0 };
  Object.keys(live).forEach(function (k) { if (live[k].t === 'card') count.cards++; if (live[k].t === 'plate') count.plates++; });
  list.push({ t: Date.now(), rev: d.rev, cards: count.cards, plates: count.plates, z: z });
  while (list.length > 60) list.shift();
  boardVersionsFile_(scope, true).setContent(JSON.stringify(list));
  PROPS.setProperty(pk, String(Date.now()));
}
function boardVersionList_(b) {
  if (!boardAuth_(b)) return { ok: false, error: 'auth' };
  return { ok: true, items: boardVersions_(scopeOf_(b.scope)).map(function (v) { return { t: v.t, rev: v.rev, cards: v.cards, plates: v.plates }; }).reverse() };
}
function boardRestore_(b) {
  if (!boardAuth_(b)) return { ok: false, error: 'auth' };
  const scope = scopeOf_(b.scope);
  const v = boardVersions_(scope).filter(function (x) { return x.t === Number(b.t); })[0];
  if (!v) return { ok: false, error: 'no_version' };
  const snap = JSON.parse(Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(v.z), 'application/x-gzip')).getDataAsString('UTF-8'));
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const d = boardLoad_(scope);
    boardSnapMaybe_(scope, d, true); // то, что было до отката, тоже остаётся в версиях
    const now = Date.now();
    d.rev++;
    Object.keys(d.els).forEach(function (k) { if (!snap[k] && !d.els[k].del) d.els[k] = { id: k, del: 1, u: now, r: d.rev }; });
    Object.keys(snap).forEach(function (k) { d.els[k] = Object.assign({}, snap[k], { u: now, r: d.rev }); });
    d.dirty = true;
    boardFlush_(scope, d);
    boardCachePut_(scope, d);
    CacheService.getScriptCache().put('bdrev:' + boardKey_(scope), String(d.rev), 21600);
    return { ok: true, rev: d.rev };
  } finally { lock.releaseLock(); }
}

// ── Ключ нейросети: читает и правит только доски ──
function boardAiOp_(b) {
  if (b.op === 'new') {
    const k = 'np-ai-' + (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 40);
    PROPS.setProperty('BOARD_AI_HASH', sha_('board-ai:' + k));
    PROPS.setProperty('BOARD_AI_AT', String(Date.now()));
    return { ok: true, key: k, at: Date.now() };
  }
  if (b.op === 'revoke') { PROPS.deleteProperty('BOARD_AI_HASH'); PROPS.deleteProperty('BOARD_AI_AT'); return { ok: true }; }
  return { ok: true, on: !!PROPS.getProperty('BOARD_AI_HASH'), at: Number(PROPS.getProperty('BOARD_AI_AT') || 0) };
}

// ── Доска текстом: для нейросети (и для человека) ──
function boardText_(scope, d) {
  const els = [];
  Object.keys(d.els).forEach(function (k) { if (!d.els[k].del) els.push(d.els[k]); });
  const by = {}; els.forEach(function (e) { by[e.id] = e; });
  const of = function (t) { return els.filter(function (e) { return e.t === t; }); };
  const STATUS = { idea: 'идея', writing: 'пишется', done: 'готово' };
  const KIND = { desc: 'описание', line: 'реплика', beat: 'шаг сцены', gcd: 'цель — конфликт — исход', q: 'вопрос' };
  const SENSE = { therefore: 'поэтому', but: 'но', meanwhile: 'тем временем', flashback: 'флешбэк' };
  const TYPE = { rhyme: 'рифма', contrast: 'контраст', motif: 'повтор мотива', ref: 'отсылка', other: 'связь' };
  const STAGE = { load: 'заряд', remind: 'напоминание', fire: 'выстрел', set: 'заводка', call: 'повтор', turn: 'переворот', hint: 'намёк', show: 'зритель узнаёт', hero: 'герой узнаёт' };
  const TRK = { gun: 'ружьё', run: 'повтор', fact: 'факт' };
  const name = function (e) { if (!e) return '?'; if (e.t === 'card') return 'сцена «' + (e.title || 'без названия') + '»'; if (e.t === 'plate') return 'плашка ' + e.id; return e.t + ' ' + e.id; };
  const out = [];
  out.push('# Доска сценария: ' + boardName_(scope));
  out.push('Версия ' + d.rev + '. Идентификаторы элементов — в квадратных скобках.');
  const plateLine = function (p, pad) {
    let s = pad + '- [' + p.id + '] ' + (KIND[p.k] || p.k || 'плашка');
    if (p.label) s += ' «' + p.label + '»';
    if (p.k === 'line' && p.who) s += ' ' + p.who;
    if (p.k === 'gcd') s += ': цель — ' + (p.goal || '…') + '; конфликт — ' + (p.conflict || '…') + '; исход — ' + (p.outcome || '…');
    else if (p.k === 'q' && p.ask != null) s += ': «' + String(p.ask || '').replace(/\n/g, ' / ') + '» — ответ: ' + (String(p.text || '').replace(/\n/g, ' / ') || '…');
    else s += ': ' + String(p.text || '').replace(/\n/g, ' / ');
    if (p.done) s += ' (написано в тексте)';
    (p.marks || []).forEach(function (m) { const g = by[m.g]; s += '\n' + pad + '  ' + (TRK[(g && g.kind) || 'gun'] || 'ружьё') + ' «' + (g ? g.name : m.g) + '» [' + m.g + ']: ' + (STAGE[m.s] || m.s); });
    return s;
  };
  const platesOf = function (card) {
    const ps = els.filter(function (e) { return e.t === 'plate' && e.card === card.id; });
    const order = card.order || [];
    return ps.sort(function (a, b) { const i = order.indexOf(a.id), j = order.indexOf(b.id); return (i < 0 ? 1e6 : i) - (j < 0 ? 1e6 : j); });
  };
  const cardBlock = function (cd) {
    const meta = [STATUS[cd.status] || 'идея'];
    if (cd.place) meta.push(cd.place);
    if (cd.who && cd.who.length) meta.push('кто: ' + cd.who.join(', '));
    if (cd.from || cd.to || cd.sign) meta.push('сдвиг: ' + (cd.from || '…') + ' → ' + (cd.to || '…') + (cd.sign ? ' (' + cd.sign + ')' : ''));
    if (cd.top0 || cd.top1) meta.push('верх: ' + (cd.top0 || '?') + ' → ' + (cd.top1 || '?'));
    if (cd.line) meta.push('линия ' + cd.line);
    if (cd.act) meta.push('акт ' + cd.act);
    out.push('### Сцена «' + (cd.title || 'без названия') + '» [' + cd.id + '] · ' + meta.join(' · '));
    if (cd.scene && cd.scene.sid) out.push('Связана со сценой текста: эпизод ' + cd.scene.ep + ', sid ' + cd.scene.sid);
    platesOf(cd).forEach(function (p) { out.push(plateLine(p, '')); });
  };
  const frames = of('frame').sort(function (a, b) { return (Number(a.ep) || 999) - (Number(b.ep) || 999) || (a.x || 0) - (b.x || 0); });
  const cards = of('card');
  frames.forEach(function (f) {
    out.push('');
    out.push('## Рамка «' + (f.title || 'без названия') + '» [' + f.id + ']' + (f.ep ? ' — эпизод ' + f.ep : ''));
    cards.filter(function (c) { return c.frame === f.id; }).sort(function (a, b) { return (a.x || 0) - (b.x || 0); }).forEach(cardBlock);
  });
  const loose = cards.filter(function (c) { return !c.frame || !by[c.frame]; });
  if (loose.length) { out.push(''); out.push('## Карточки вне рамок'); loose.forEach(cardBlock); }
  const free = of('plate').filter(function (p) { return !p.card || !by[p.card]; });
  if (free.length) { out.push(''); out.push('## Плашки на поле'); free.forEach(function (p) { out.push(plateLine(p, '')); }); }
  const guns = of('gun');
  [['gun', 'Ружья'], ['run', 'Повторы и коллбэки'], ['fact', 'Что знает зритель']].forEach(function (kd) {
    const gs = guns.filter(function (g) { return (g.kind || 'gun') === kd[0]; });
    if (!gs.length) return;
    out.push(''); out.push('## ' + kd[1]);
    gs.forEach(function (g) {
      const st = [];
      of('plate').forEach(function (p) { (p.marks || []).forEach(function (m) { if (m.g === g.id) { const cd = by[p.card]; st.push((STAGE[m.s] || m.s) + ' — ' + (cd ? name(cd) : 'плашка ' + p.id)); } }); });
      out.push('- «' + (g.name || 'без названия') + '» [' + g.id + ']' + (g.note ? ' (' + g.note + ')' : '') + ': ' + (st.join('; ') || 'нигде не отмечено'));
    });
  });
  const chars = of('char');
  if (chars.length) {
    const CH = { want: 'хочет', need: 'нужно на самом деле', lie: 'верит ошибочно', tics: 'как говорит', note: 'прочее' }, CST = { up: 'обычно сверху', down: 'обычно снизу', var: 'статус по-разному' };
    out.push(''); out.push('## Персонажи');
    chars.forEach(function (c) {
      const parts = Object.keys(CH).filter(function (k) { return c[k]; }).map(function (k) { return CH[k] + ': ' + String(c[k]).replace(/\n/g, ' / '); });
      if (c.st) parts.push(CST[c.st] || c.st);
      out.push('- ' + (c.name || '?') + ' [' + c.id + ']' + (parts.length ? ' — ' + parts.join('; ') : ''));
    });
  }
  const links = of('link');
  if (links.length) {
    out.push(''); out.push('## Связи');
    links.forEach(function (l) {
      const kind = l.k === 'scene' ? (SENSE[l.sense] || 'дальше') : (TYPE[l.type] || 'связь');
      out.push('- [' + l.id + '] ' + name(by[l.a]) + (l.k === 'scene' ? ' → ' : ' ~ ') + name(by[l.b]) + ' (' + kind + ')' + (l.label ? ': ' + l.label : ''));
    });
  }
  out.push('');
  out.push('## Как править доску');
  out.push('Прочитать в JSON: тот же адрес с format=json. Записать: POST на этот же адрес, тело {"action":"board_sync","ai":КЛЮЧ,"scope":"' + scope + '","els":[…]} или GET ?action=board_put&ai=КЛЮЧ&scope=' + scope + '&els=<JSON-массив, закодированный в URL>.');
  out.push('Каждый элемент — объект с полями id (латиница, цифры, _ -), t (тип) и u (время правки в миллисекундах; более позднее побеждает). Удалить: {"id":…, "del":1, "u":…}. Изменить — прислать элемент целиком с новым u.');
  out.push('Типы: frame {title, ep, x, y, w, h, view: free|acts|lines|chars, acts: [{t: название ряда, h: пояснение}] — свои ряды для вида «акты», если не заданы — Акт 1 / 2а / 2б / 3}; card {title, frame, x, y, w, place, who:[…], from, to, sign: +|-, top0, top1 (кто сверху в начале и в конце — имя из who), status: idea|writing|done, line: A|B|C, act: номер ряда акта с 1, order:[id плашек], scene:{ep, sid} — только для уже существующей сцены текста}; plate {card, k: desc|line|beat|gcd|q, text, who, label, goal, conflict, outcome, ask (вопрос у плашки q, text — ответ), done (написано в тексте), marks:[{g: id ружья, повтора или факта, s: этап}], x, y — для плашки вне карточки}; gun {name, note, kind: gun|run|fact} — ружьё, повтор или факт; этапы: gun — load|remind|fire, run (повтор, коллбэк) — set|call|turn, fact (что знает зритель) — hint|show|hero; char {name, want, need, lie, tics, note, st: up|down|var} — персонаж, name совпадает с именем в who; link {a, b, k: scene|thread, sense: therefore|but|meanwhile|flashback, type: rhyme|contrast|motif|ref|other, label}. Элемент id cfg-lint (t: cfg) — настройки проверки текста, не трогать.');
  return out.join('\n');
}
function boardGet_(prm) {
  if (!boardAuth_(prm)) return json_({ ok: false, error: 'auth' });
  const scope = scopeOf_(prm.scope);
  if (!scopeExists_(scope)) return json_({ ok: false, error: 'no_scope' });
  const d = boardLoad_(scope);
  if (prm.format === 'json') {
    const els = []; Object.keys(d.els).forEach(function (k) { if (!d.els[k].del) els.push(d.els[k]); });
    return json_({ ok: true, rev: d.rev, scope: scope, els: els });
  }
  return ContentService.createTextOutput(boardText_(scope, d)).setMimeType(ContentService.MimeType.TEXT);
}


/* ───────────── Шпаргалка для проходов по тексту ─────────────
   Текст Google Документа по ссылке — чтобы проход «Нейрошлак» искал слова из шпаргалки автора.
   Только для редактора; документ должен быть доступен владельцу скрипта. */
function lintDoc_(b) {
  const m = String(b.url || '').match(/\/document\/d\/([A-Za-z0-9_-]{20,})/);
  if (!m) return { ok: false, error: 'нужна ссылка на Google Документ' };
  try {
    const d = DocumentApp.openById(m[1]);
    return { ok: true, title: d.getName(), text: d.getBody().getText().slice(0, 60000) };
  } catch (e) {
    return { ok: false, error: 'нет доступа к документу' };
  }
}
