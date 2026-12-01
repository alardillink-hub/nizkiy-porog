/**
 * «Низкий порог» — серверная часть сайта (Google Apps Script).
 *
 * Что делает:
 *  - хранит текст всех эпизодов и титул в JSON-файле на Google Диске
 *    и отдаёт его сайту (GET ?action=content);
 *  - принимает правки только от вошедшего редактора;
 *  - пересобирает гуглдок «Низкий порог: в работе» из текста сайта;
 *  - раз в час кладёт резервную копию JSON в папку «Низкий порог — резервные копии»;
 *  - аудио и видео, загруженные с компьютера, кладёт в папку «Низкий порог — медиа»
 *    с доступом по ссылке и отдаёт сайту ссылку на файл.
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
const SESSION_DAYS = 365;           // сколько помнить браузер без входа
const MAX_SESSIONS = 20;
const STORE_NAME = 'Низкий порог — данные сайта.json';
const BACKUP_FOLDER = 'Низкий порог — резервные копии';
const BACKUP_KEEP = 72;
const MEDIA_FOLDER = 'Низкий порог — медиа';
const MEDIA_MAX = 35 * 1024 * 1024;   // Google ограничивает размер запроса к скрипту

const PROPS = PropertiesService.getScriptProperties();

/* ───────────── HTTP ───────────── */

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'content';
  if (action === 'content') return json_(publicContent_());
  if (action === 'title') return json_(readStore_().title || {});
  if (action === 'media') return json_(media_(e.parameter.id));
  return json_({ ok: false, error: 'unknown' });
}

function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'bad_request' }); }
  try {
    switch (b.action) {
      case 'login':  return json_(login_(b.password, b.device));
      case 'check':  return json_({ ok: !!checkToken_(b.token) });
      case 'logout': revokeToken_(b.token); return json_({ ok: true });
      case 'save':           return json_(authed_(b, save_));
      case 'delete_episode': return json_(authed_(b, deleteEpisode_));
      case 'upload':         return json_(authed_(b, upload_));
      case 'doc':            return json_(authed_(b, function () { buildDocIfDirty_(true); return { ok: true }; }));
    }
    return json_({ ok: false, error: 'unknown' });
  } catch (err) {
    return json_({ ok: false, error: 'server', message: String(err) });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function authed_(b, fn) {
  if (!checkToken_(b.token)) return { ok: false, error: 'auth' };
  return fn(b);
}

/* ───────────── Вход ───────────── */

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

  const salt = PROPS.getProperty('PASS_SALT');
  const hash = PROPS.getProperty('PASS_HASH');
  if (!salt || !hash) return { ok: false, error: 'no_password' };
  if (typeof password !== 'string' || hashPassword_(password, salt) !== hash) {
    cache.put('login_fails', String(fails + 1), 900);
    Utilities.sleep(800);
    return { ok: false, error: 'wrong' };
  }

  const token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  const sessions = readSessions_();
  const now = Date.now();
  sessions[sha_(token)] = { c: now, u: now, d: String(device || '').slice(0, 80) };
  const keys = Object.keys(sessions).sort(function (a, b) { return sessions[b].u - sessions[a].u; });
  keys.slice(MAX_SESSIONS).forEach(function (k) { delete sessions[k]; });
  writeSessions_(sessions);
  return { ok: true, token: token };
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

function publicContent_() {
  const s = readStore_();
  return { ok: true, episodes: s.episodes, title: s.title || null, updatedAt: s.updatedAt || 0 };
}

function save_(b) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const store = readStore_();
    const out = { ok: true };
    if (b.scenes) {
      const ep = String(b.episode);
      if (!/^\d{1,3}$/.test(ep)) return { ok: false, error: 'bad_episode' };
      if (!Array.isArray(b.scenes)) return { ok: false, error: 'bad_scenes' };
      const scenes = b.scenes.map(function (s) {
        return { title: String((s && s.title) || ''), html: String((s && s.html) || '') };
      });
      if (JSON.stringify(scenes).length > 8e6) return { ok: false, error: 'too_big' };
      const cur = store.episodes[ep];
      if (cur && !b.force && Number(b.baseRev) !== cur.rev) {
        return { ok: false, conflict: true, rev: cur.rev, updatedAt: cur.updatedAt };
      }
      const rev = (cur ? cur.rev : 0) + 1;
      store.episodes[ep] = { rev: rev, updatedAt: Date.now(), name: String(b.name || (cur && cur.name) || ''), scenes: scenes };
      out.rev = rev;
      out.updatedAt = store.episodes[ep].updatedAt;
    }
    if (b.title && typeof b.title === 'object') store.title = b.title;
    writeStore_(store);
    return out;
  } finally {
    lock.releaseLock();
  }
}

function deleteEpisode_(b) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const store = readStore_();
    delete store.episodes[String(b.episode)];
    writeStore_(store);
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

/* ───────────── Медиафайлы ───────────── */

function upload_(b) {
  const type = String(b.type || '');
  if (!/^(audio|video|image)\//.test(type)) return { ok: false, error: 'bad_type' };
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

function обновитьДок() { buildDocIfDirty_(false); }
function собратьДокСейчас() { PROPS.setProperty('DOC_DIRTY', '1'); buildDocIfDirty_(false); }

function buildDocIfDirty_(fromSite) {
  if (PROPS.getProperty('DOC_DIRTY') !== '1') return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(fromSite ? 1000 : 30000)) return;
  try {
    PROPS.deleteProperty('DOC_DIRTY');
    buildDoc_(readStore_());
  } catch (err) {
    PROPS.setProperty('DOC_DIRTY', '1');
    throw err;
  } finally {
    lock.releaseLock();
  }
}

function buildDoc_(store) {
  const doc = DocumentApp.openById(DOC_ID);
  const body = doc.getBody();
  body.clear();
  const H = DocumentApp.ParagraphHeading;

  body.getParagraphs()[0].setText('Низкий порог').setHeading(H.TITLE);
  const stamp = Utilities.formatDate(new Date(store.updatedAt || Date.now()), 'Asia/Karachi', 'd MMMM yyyy, HH:mm');
  body.appendParagraph('Текст с сайта на ' + stamp + '. Документ собирается автоматически: правки здесь перезапишутся, править нужно на сайте.')
    .setHeading(H.NORMAL).editAsText().setItalic(true).setFontSize(9).setForegroundColor('#888888');

  const eps = Object.keys(store.episodes).map(Number).sort(function (a, b) { return a - b; });
  eps.forEach(function (n) {
    const ep = store.episodes[String(n)];
    body.appendParagraph(ep.name || ('Эпизод ' + n)).setHeading(H.HEADING1);
    (ep.scenes || []).forEach(function (scene) {
      body.appendParagraph(scene.title || '—').setHeading(H.HEADING2);
      const conv = htmlToLines_(scene.html || '');
      conv.lines.forEach(function (line) {
        const p = body.appendParagraph(line.text).setHeading(H.NORMAL);
        const t = p.editAsText();
        t.setBold(false).setItalic(false).setFontSize(11).setForegroundColor('#000000');
        if (line.kind === 'name') { p.setIndentStart(144).setIndentFirstLine(144); t.setBold(true); }
        else if (line.kind === 'dialogue') { p.setIndentStart(72).setIndentFirstLine(72).setIndentEnd(72); }
        else if (line.kind === 'paren') { p.setIndentStart(108).setIndentFirstLine(108); t.setItalic(true); }
        else if (line.kind === 'plaque') { t.setItalic(true); }
        else { p.setIndentStart(0).setIndentFirstLine(0); }
      });
      conv.notes.forEach(function (note, i) {
        const p = body.appendParagraph('[' + (i + 1) + '] ' + note).setHeading(H.NORMAL);
        p.setIndentStart(0).setIndentFirstLine(0);
        p.editAsText().setItalic(true).setBold(false).setFontSize(9).setForegroundColor('#666666');
      });
    });
  });
  doc.saveAndClose();
}

/** HTML сцены → строки сценария + сноски. Без DOM: разметка сайта простая. */
function htmlToLines_(html) {
  const notes = [];
  // заголовок сцены пишется отдельно
  html = html.replace(/<h2\b[^>]*class="[^"]*scene-title[^"]*"[^>]*>[\s\S]*?<\/h2>/gi, '');
  html = html.replace(/<button\b[\s\S]*?<\/button>/gi, '');
  // сноски: номер ставим после слова
  html = html.replace(/<span\b([^>]*\bdata-note="([^"]*)"[^>]*)>([\s\S]*?)<\/span>/gi, function (m, attrs, note, inner) {
    if (!/footnote/.test(attrs)) return m;
    notes.push(decode_(note.replace(/<[^>]+>/g, '')));
    return inner + '[' + notes.length + ']';
  });
  // маркеры типов строк
  html = html.replace(/<div\b[^>]*class="([^"]*)"[^>]*>/gi, function (m, cls) {
    if (/\bname\b/.test(cls)) return '\n\u0001N';
    if (/\bdialogue-line\b/.test(cls)) return '\n\u0001D';
    if (/\bparen/.test(cls)) return '\n\u0001P';
    if (/\bplaque\b/.test(cls)) return '\n\u0001Q';
    return '\n';
  });
  html = html.replace(/<br\s*\/?>|<\/(div|p|h\d|li)>|<(p|li|h\d)\b[^>]*>/gi, '\n');
  html = html.replace(/<img\b[^>]*>/gi, '\n[изображение]\n').replace(/<(video|audio|iframe)\b[\s\S]*?<\/\1>/gi, '\n[медиа]\n');
  const text = decode_(html.replace(/<[^>]+>/g, ''));
  const kinds = { N: 'name', D: 'dialogue', P: 'paren', Q: 'plaque' };
  const lines = [];
  text.split('\n').forEach(function (raw) {
    let kind = 'action';
    let s = raw;
    const m = s.match(/^\u0001([NDPQ])/);
    if (m) { kind = kinds[m[1]]; s = s.slice(2); }
    s = s.replace(/\u0001[NDPQ]/g, '').replace(/[ \t ]+/g, ' ').trim();
    if (!s) return;
    if (kind === 'dialogue' && /^\(.*\)$/.test(s)) kind = 'paren';
    // на сайте реплика после имени часто размечена как обычная строка
    const prev = lines[lines.length - 1];
    if (kind === 'action' && prev && (prev.kind === 'name' || prev.kind === 'paren')) kind = 'dialogue';
    lines.push({ kind: kind, text: s });
  });
  return { lines: lines, notes: notes };
}

function decode_(s) {
  return s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&laquo;/g, '«').replace(/&raquo;/g, '»')
    .replace(/&mdash;/g, '—').replace(/&ndash;/g, '–').replace(/&hellip;/g, '…')
    .replace(/&#x([0-9a-f]+);/gi, function (m, h) { return String.fromCharCode(parseInt(h, 16)); }).replace(/&#(\d+);/g, function (m, d) { return String.fromCharCode(+d); })
    .replace(/&amp;/g, '&');
}
