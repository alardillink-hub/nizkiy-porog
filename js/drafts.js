// Черновики и публикация.
// Неопубликованное (произведение, редакция, эпизод, сцена, альбом) видит только автор;
// читатель — название и «скоро». У автора над текстом — полоса «черновик · видно только вам»
// с кнопкой «Опубликовать»; после каждого действия — подсказка с «Отменить».
(function () {
  const isEd = () => document.body.classList.contains('editor-mode');
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ── Подсказка с «Отменить» ───────────────────────────────
  const toastEl = document.createElement('div');
  toastEl.className = 'dr-toast';
  toastEl.setAttribute('role', 'status');
  toastEl.setAttribute('aria-live', 'polite');
  toastEl.hidden = true;
  document.body.appendChild(toastEl);
  let toastT = 0;
  function toast(msg, undo) {
    clearTimeout(toastT);
    toastEl.innerHTML = '<span class="dr-toast-t">' + esc(msg) + '</span>' + (undo ? '<button type="button" class="dr-undo">Отменить</button>' : '');
    toastEl.hidden = false;
    requestAnimationFrame(() => toastEl.classList.add('is-on'));
    const b = toastEl.querySelector('.dr-undo');
    if (b) b.addEventListener('click', () => { hideToast(); undo(); });
    toastT = setTimeout(hideToast, undo ? 7000 : 4000);
  }
  function hideToast() { toastEl.classList.remove('is-on'); setTimeout(() => { if (!toastEl.classList.contains('is-on')) toastEl.hidden = true; }, 300); }

  // ── Сцена: скрыть от читателей / показать ────────────────
  function innerOf(idx) { return document.querySelector('.scene-page[data-idx="' + idx + '"] > .scene-inner'); }
  function setSceneDraft(idx, draft, quiet) {
    const inner = innerOf(idx);
    if (!inner || typeof saveState !== 'function') return;
    if (draft) inner.setAttribute('data-draft', '1'); else inner.removeAttribute('data-draft');
    saveState();
    if (typeof populateScenesList === 'function') populateScenesList();
    update();
    if (!quiet) toast(draft ? 'Сцена скрыта — читатели увидят только её заголовок и «скоро»' : 'Сцена открыта читателям',
      () => setSceneDraft(idx, !draft, true));
  }

  // ── Эпизод ───────────────────────────────────────────────
  async function setEpisodeDraft(ep, draft, quiet) {
    store.epDraft[ep] = draft;
    store.ls.set('np-epdraft@' + SCOPE, JSON.stringify(store.epDraft));
    window.markEpisodeItems && markEpisodeItems();
    update();
    // эпизод уже на сервере — переключаем там; ещё не сохранён — флаг уйдёт с первым сохранением
    if ((store.rev[ep] || 0) > 0) {
      if (store.saving || store.saveTimer) { try { await flushSave(); } catch (e) {} }
      const r = await apiPost({ action: 'publish', token: getToken(), target: 'episode', episode: ep, scope: SCOPE, draft }).catch(() => null);
      if (!r || !r.ok) {
        store.epDraft[ep] = !draft;
        window.markEpisodeItems && markEpisodeItems();
        update();
        toast(r && r.error === 'auth' ? 'Сессия редактора истекла — войдите снова' : 'Не получилось — сервер не ответил', null);
        return;
      }
    }
    if (!quiet) toast(draft ? 'Эпизод снят с публикации — видно только вам' : 'Эпизод опубликован — его видят все', () => setEpisodeDraft(ep, !draft, true));
  }

  // ── Полоса над текстом ───────────────────────────────────
  const bar = document.createElement('div');
  bar.id = 'draft-bar';
  bar.hidden = true;
  document.body.appendChild(bar);
  let shown = '';
  function state() {
    if (!isEd() || IS_HOME || document.documentElement.classList.contains('music-mode') || document.documentElement.classList.contains('works-open')) return null;
    const ts = document.getElementById('title-screen');
    const W = window.Works, w = W && W.current(), r = W && W.currentRed && W.currentRed();
    if (w && w.draft) return { k: 'work', text: 'Произведение «' + w.name + '» — черновик. Видно только вам.', btn: 'Опубликовать произведение' };
    if (r && r.draft) return { k: 'red', text: 'Редакция «' + r.name + '» — черновик. Видно только вам.', btn: 'Опубликовать редакцию' };
    if (ts && !ts.classList.contains('hidden')) return null;
    if (store.epDraft[currentEpisode]) return { k: 'ep', text: episodeName(currentEpisode) + ' — черновик. Видно только вам.', btn: 'Опубликовать эпизод' };
    const inner = innerOf(currentScene);
    if (inner && inner.getAttribute('data-draft') === '1') return { k: 'scene', text: 'Сцена скрыта: читатели видят только её заголовок и «скоро».', btn: 'Показать читателям' };
    return null;
  }
  function update() {
    const s = state();
    const key = s ? s.k + '|' + s.text : '';
    if (key === shown) return;
    shown = key;
    if (!s) { bar.hidden = true; document.body.classList.remove('has-draft-bar'); return; }
    bar.dataset.k = s.k;
    bar.innerHTML = '<span class="db-mark" aria-hidden="true"></span><span class="db-t">' + esc(s.text) + '</span>' +
      '<button type="button" class="db-pub">' + esc(s.btn) + '</button>';
    bar.hidden = false;
    document.body.classList.add('has-draft-bar');
  }
  bar.addEventListener('click', async (e) => {
    const b = e.target.closest('.db-pub');
    if (!b) return;
    const k = bar.dataset.k, W = window.Works;
    b.disabled = true; b.textContent = 'Публикую…';
    if (k === 'work') { const w = W.current(); await W.publish({ target: 'work', work: w.id }, false, w.name); }
    else if (k === 'red') { const r = W.currentRed(); await W.publish({ target: 'red', work: SCOPE_WORK, red: r.id }, false, r.name); }
    else if (k === 'ep') await setEpisodeDraft(currentEpisode, false);
    else if (k === 'scene') setSceneDraft(currentScene, false);
    shown = ''; update();
  });

  // следим за сменой сцены, эпизода, входом в редактор
  const box = document.getElementById('scene-container');
  if (box) new MutationObserver(update).observe(box, { attributes: true, attributeFilter: ['class'], subtree: true, childList: true });
  let wasEd = isEd();
  new MutationObserver(() => {
    update();
    if (isEd() === wasEd) return;
    wasEd = isEd();
    window.markEpisodeItems && markEpisodeItems();
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(update).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  const ts = document.getElementById('title-screen');
  if (ts) new MutationObserver(update).observe(ts, { attributes: true, attributeFilter: ['class'] });
  window.Works && Works.ready && Works.ready.then(() => { shown = ''; update(); });

  window.DraftUI = { toast, setSceneDraft, setEpisodeDraft, update };
})();
