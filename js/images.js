// Перенос картинок на Google Диск в редакторе.
// Картинки, вставленные раньше (встроенные в текст копии и ссылки на чужие сайты), — и в тексте
// сцен, и внутри сносок — по одной кладутся на Диск, адреса подменяются, правка сохраняется.
// Так же подхватываются картинки, попавшие в текст перетаскиванием или вставкой из буфера.

(function () {
  const box = document.getElementById('scene-container');
  if (!box || typeof driveImage !== 'function') return;
  const isEd = () => document.body.classList.contains('editor-mode');
  const pending = src => src && !isDriveImage(src) && /^(data:image\/|https?:\/\/)/i.test(src);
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
    let n = 0, moved = 0;
    const tick = () => setSaveStatus('картинки — на Google Диск: ' + n + ' из ' + todo, 'wait');
    tick();
    for (const img of sceneImages()) {
      if (!isEd()) break;
      const up = await adoptImageEl(img);
      n++; if (up) moved++; tick();
    }
    const cache = new Map(); // одна и та же картинка в нескольких сносках — один раз
    for (const { sp, src } of noteImages()) {
      if (!isEd()) break;
      let up = cache.get(src);
      if (up === undefined) { up = await driveImage(src, 'картинка из сноски'); cache.set(src, up); }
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
    if (moved) {
      if (typeof saveState === 'function') saveState();
      setSaveStatus('картинки перенесены на Google Диск: ' + moved + (moved < todo ? ' (остальные — позже)' : ''), 'ok');
    } else setSaveStatus('картинки не удалось перенести на Google Диск — попробую позже', 'bad');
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
