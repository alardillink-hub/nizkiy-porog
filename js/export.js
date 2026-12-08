// Выгрузка эпизода или сцены в отдельный Google Документ — только в редакторе.
// Текст берётся прямо со страницы (самая свежая версия, даже несохранённая), сервер чистит его
// от сносок, медиа и пометок и кладёт в свой документ: у эпизода и у каждой сцены — отдельный,
// повторная выгрузка заменяет текст, ссылка остаётся прежней.

(function () {
  const btn = document.getElementById('export-btn');
  if (!btn) return;
  const LAST = scopedKey('np-export-last');
  const lastAll = () => { try { return JSON.parse(localStorage.getItem(LAST) || '{}'); } catch (e) { return {}; } };
  const remember = (key, r) => { const m = lastAll(); m[key] = { url: r.url, name: r.name, at: Date.now() }; try { localStorage.setItem(LAST, JSON.stringify(m)); } catch (e) {} };

  const pop = document.createElement('div');
  pop.className = 'xp-pop';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', 'Выгрузка в Google Документ');
  pop.hidden = true;
  pop.innerHTML =
    '<div class="xp-head">В Google Документ</div>' +
    '<div class="xp-opts" role="radiogroup" aria-label="Что выгрузить">' +
      '<label class="xp-opt"><input type="radio" name="xp-what" value="ep" checked><span class="xp-o"><span class="xp-o-t">Весь эпизод</span><span class="xp-o-d" data-d="ep"></span><a class="xp-o-last" data-l="ep" target="_blank" rel="noopener" hidden>открыть прошлую выгрузку</a></span></label>' +
      '<label class="xp-opt"><input type="radio" name="xp-what" value="scene"><span class="xp-o"><span class="xp-o-t">Только эта сцена</span><span class="xp-o-d" data-d="scene"></span><a class="xp-o-last" data-l="scene" target="_blank" rel="noopener" hidden>открыть прошлую выгрузку</a></span></label>' +
    '</div>' +
    '<div class="xp-mode" role="radiogroup" aria-label="Вид документа">' +
      '<label><input type="radio" name="xp-mode" value="clean" checked><span>Чистый текст</span></label>' +
      '<label><input type="radio" name="xp-mode" value="full"><span>Полная</span></label>' +
    '</div>' +
    '<p class="xp-note" data-n="clean">Заголовки, действие, реплики. Без сносок, медиа, пометок и обсуждений.</p>' +
    '<p class="xp-note" data-n="full" hidden>Всё: сноски с картинками, песни и видео ссылками, пометки на полях, обсуждения читателей. Эффекты отмечены цветной подсветкой.</p>' +
    '<button type="button" class="xp-go">Выгрузить</button>' +
    '<div class="xp-res" hidden aria-live="polite">' +
      '<div class="xp-res-st"></div>' +
      '<div class="xp-res-name"></div>' +
      '<div class="xp-res-act"><a class="xp-open" target="_blank" rel="noopener">Открыть</a><button type="button" class="xp-copy">Скопировать ссылку</button></div>' +
    '</div>' +
    '<div class="xp-err" hidden role="alert"></div>' +
    '<p class="xp-auto">Повторная выгрузка обновит тот же документ. <a class="xp-live" target="_blank" rel="noopener" hidden>Документ «в работе»</a><span class="xp-live-t" hidden> этой редакции обновляется сам после правок.</span></p>';
  document.body.appendChild(pop);
  const go = pop.querySelector('.xp-go'), res = pop.querySelector('.xp-res'), err = pop.querySelector('.xp-err');
  const openA = pop.querySelector('.xp-open'), copyB = pop.querySelector('.xp-copy');

  function epName() {
    const it = document.querySelector('.episode-item[data-ep="' + currentEpisode + '"] strong');
    const t = it && it.textContent.replace(/\s+/g, ' ').trim();
    return t || ('Эпизод ' + currentEpisode);
  }
  function scenePick() {
    const pages = [...document.querySelectorAll('#scene-container .scene-page')];
    const i = Math.max(0, Math.min(pages.length - 1, currentScene));
    const titleOf = p => (p.querySelector('.scene-title')?.textContent || '').replace(/\s+/g, ' ').trim();
    const title = titleOf(pages[i] || document.body);
    // одинаковые заголовки различаем по порядку
    const n = pages.slice(0, i).filter(p => titleOf(p) === title).length;
    return { i, title, key: title + '#' + n, count: pages.length };
  }
  const mode = () => (pop.querySelector('input[name="xp-mode"]:checked') || {}).value || 'clean';
  const keyFor = (what, sp) => (what === 'ep' ? 'ep:' + currentEpisode : 'scene:' + currentEpisode + ':' + sp.key) + (mode() === 'full' ? '|full' : '');

  function fill() {
    const sp = scenePick();
    pop.querySelector('[data-d="ep"]').textContent = epName() + ' · ' + sp.count + ' ' + plural(sp.count, 'сцена', 'сцены', 'сцен');
    pop.querySelector('[data-d="scene"]').textContent = sp.title || 'Сцена без названия';
    const last = lastAll();
    ['ep', 'scene'].forEach(w => {
      const a = pop.querySelector('[data-l="' + w + '"]'), l = last[keyFor(w, sp)];
      a.hidden = !l;
      if (l) a.href = l.url;
    });
  }
  function plural(n, a, b, c) { const m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c; }
  function place() {
    const r = btn.getBoundingClientRect(), w = pop.offsetWidth;
    pop.style.top = Math.round(r.bottom + 8) + 'px';
    pop.style.left = Math.round(Math.max(12, Math.min(window.innerWidth - w - 12, r.right - w))) + 'px';
  }
  let liveAsked = false;
  function open() {
    fill();
    if (!liveAsked) {
      liveAsked = true;
      apiGet('scopedoc').then(r => {
        if (r && r.ok && r.url) { const a = pop.querySelector('.xp-live'); a.href = r.url; a.hidden = false; pop.querySelector('.xp-live-t').hidden = false; }
      }).catch(() => {});
    }
    res.hidden = true; err.hidden = true;
    go.disabled = false; go.textContent = 'Выгрузить';
    pop.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    btn.classList.add('is-on');
    place();
    pop.querySelector('input:checked').focus();
  }
  function close() {
    pop.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    btn.classList.remove('is-on');
  }
  btn.addEventListener('click', (e) => { e.stopPropagation(); pop.hidden ? open() : close(); });
  document.addEventListener('mousedown', (e) => { if (!pop.hidden && !pop.contains(e.target) && !btn.contains(e.target)) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) { close(); btn.focus(); } });
  window.addEventListener('resize', () => { if (!pop.hidden) place(); });
  pop.addEventListener('change', () => {
    res.hidden = true; err.hidden = true; go.disabled = false; go.textContent = 'Выгрузить';
    pop.querySelectorAll('.xp-note').forEach(n => { n.hidden = n.dataset.n !== mode(); });
    fill();
  });

  go.addEventListener('click', async () => {
    const what = pop.querySelector('input[name="xp-what"]:checked').value;
    const sp = scenePick();
    if (typeof restoreScrambles === 'function') restoreScrambles(); // «рандомизация» не должна попасть в документ
    const all = serializeEpisode(currentEpisode).map(s => ({ title: s.title, html: s.html }));
    const scenes = what === 'ep' ? all : [all[sp.i]].filter(Boolean);
    if (!scenes.length) { showErr('На странице нет текста для выгрузки.'); return; }
    go.disabled = true; go.textContent = 'Выгружаю…';
    res.hidden = true; err.hidden = true;
    let r;
    try {
      r = await apiPost({ action: 'export', token: getToken(), ep: currentEpisode, whole: what === 'ep', full: mode() === 'full', sceneIndex: sp.i, epName: epName(), sceneKey: sp.key, scenes });
    } catch (e) { r = { ok: false, error: 'нет связи с сервером' }; }
    go.textContent = 'Выгрузить';
    go.disabled = false;
    if (!r || !r.ok) {
      showErr(r && r.error === 'auth' ? 'Сессия редактора истекла — войдите снова.' : 'Не выгрузилось: ' + ((r && r.error) || 'сервер не ответил') + '. Попробуйте ещё раз.');
      return;
    }
    remember(keyFor(what, sp), r);
    fill();
    pop.querySelector('.xp-res-st').textContent = r.updated ? 'Документ обновлён' : 'Документ создан';
    pop.querySelector('.xp-res-name').textContent = r.name;
    openA.href = r.url;
    copyB.textContent = 'Скопировать ссылку';
    res.hidden = false;
    openA.focus();
  });
  function showErr(t) { err.textContent = t; err.hidden = false; }
  copyB.addEventListener('click', async () => {
    const url = openA.href;
    try { await navigator.clipboard.writeText(url); }
    catch (e) {
      const ta = document.createElement('textarea'); ta.value = url; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch (e2) {}
      ta.remove();
    }
    copyB.textContent = 'Скопировано';
    clearTimeout(copyB._t);
    copyB._t = setTimeout(() => { copyB.textContent = 'Скопировать ссылку'; }, 1800);
  });
  // вне редактора кнопки и панели нет
  new MutationObserver(() => { if (!document.body.classList.contains('editor-mode')) close(); }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
})();
