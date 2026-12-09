// Перенос картинок на Google Диск в редакторе.
// Картинки, вставленные раньше (встроенные в текст копии и ссылки на чужие сайты), — и в тексте
// сцен, и внутри сносок — по одной кладутся на Диск, адреса подменяются, правка сохраняется.
// Так же подхватываются картинки, попавшие в текст перетаскиванием или вставкой из буфера.

(function () {
  const box = document.getElementById('scene-container');
  if (!box || typeof driveImage !== 'function') return;
  const isEd = () => document.body.classList.contains('editor-mode');
  // картинки, которые чужой сайт не отдаёт (запрет на скачивание): не пробуем при каждом входе,
  // повтор — раз в неделю; на странице они так и показываются по старой ссылке
  const FAIL_KEY = 'np-img-fail', RETRY = 7 * 864e5;
  const fails = () => { try { return JSON.parse(localStorage.getItem(FAIL_KEY) || '{}'); } catch (e) { return {}; } };
  const setFail = (src, on) => {
    if (/^data:/.test(src)) return; // встроенную копию всегда пробуем снова
    const f = fails(); if (on) f[src] = Date.now(); else delete f[src];
    try { localStorage.setItem(FAIL_KEY, JSON.stringify(f)); } catch (e) {}
  };
  const recentFail = src => { const t = fails()[src]; return t && Date.now() - t < RETRY; };
  const pending = src => src && !isDriveImage(src) && /^(data:image\/|https?:\/\/)/i.test(src) && !recentFail(src);
  const done = new Set();
  let running = false;

  function noteImages() {
    const out = [];
    box.querySelectorAll('.footnote[data-note], .technique[data-note]').forEach(sp => {
      const t = document.createElement('template');
      t.innerHTML = sp.dataset.note || '';
      t.content.querySelectorAll('img').forEach(img => { if (pending(img.getAttribute('src'))) out.push({ sp, src: img.getAttribute('src') }); });
    });
    return out;
  }
  function sceneImages() { return [...box.querySelectorAll('.scene-page img')].filter(i => pending(i.getAttribute('src'))); }

  async function migrate() {
    if (running || !isEd()) return;
    const key = SCOPE + ':' + currentEpisode;
    const todo = sceneImages().length + noteImages().length;
    if (!todo) { done.add(key); return; }
    running = true;
    let n = 0, moved = 0, failed = 0;
    const tick = () => setSaveStatus('картинки — на Google Диск: ' + n + ' из ' + todo, 'wait');
    tick();
    for (const img of sceneImages()) {
      if (!isEd()) break;
      const src = img.getAttribute('src');
      const up = await adoptImageEl(img);
      n++; if (up) moved++; else failed++;
      setFail(src, !up); tick();
    }
    const cache = new Map(); // одна и та же картинка в нескольких сносках — один раз
    for (const { sp, src } of noteImages()) {
      if (!isEd()) break;
      let up = cache.get(src);
      if (up === undefined) { up = await driveImage(src, 'картинка из сноски'); cache.set(src, up); setFail(src, !up); if (!up) failed++; }
      n++; tick();
      if (!up || !sp.isConnected) continue;
      const t = document.createElement('template');
      t.innerHTML = sp.dataset.note || '';
      t.content.querySelectorAll('img').forEach(img => { if (img.getAttribute('src') === src) { img.setAttribute('src', up.url); if (up.id) img.dataset.drive = up.id; } });
      sp.dataset.note = t.innerHTML;
      moved++;
    }
    running = false;
    done.add(key);
    const kart = k => k + ' ' + (k % 10 === 1 && k % 100 !== 11 ? 'картинку' : k % 10 >= 2 && k % 10 <= 4 && (k % 100 < 12 || k % 100 > 14) ? 'картинки' : 'картинок');
    if (moved && typeof saveState === 'function') saveState();
    if (moved && !failed) setSaveStatus('картинки перенесены на Google Диск: ' + moved, 'ok');
    else if (failed) setSaveStatus((moved ? 'на Google Диск: ' + moved + '; ' : '') + kart(failed) + ' сайт-источник не отдаёт — остаётся по старой ссылке', 'wait');
  }
  function soon(ms) { clearTimeout(soon.t); soon.t = setTimeout(migrate, ms || 1500); }

  // вошли в редактор — переносим то, что ещё не на Диске
  let was = isEd();
  new MutationObserver(() => { const now = isEd(); if (now && !was) soon(2000); was = now; })
    .observe(document.body, { attributes: true, attributeFilter: ['class'] });
  // перетащили или вставили картинку прямо в текст сцены
  box.addEventListener('input', e => {
    if (!isEd() || !/insertFromPaste|insertFromDrop/.test(e.inputType || '')) return;
    setTimeout(() => { const page = box.querySelector('.scene-page.current'); if (page) adoptImages(page, () => saveState()); }, 300);
  });
  // сменили эпизод в редакторе
  const origLoad = window.loadEpisode;
  if (typeof origLoad === 'function') {
    window.loadEpisode = async function () { const r = await origLoad.apply(this, arguments); if (isEd()) soon(2500); return r; };
  }
  if (isEd()) soon(3000);
})();
