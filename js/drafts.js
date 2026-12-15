// Черновики и публикация.
// Неопубликованное (произведение, редакция, эпизод, сцена, альбом) видит только автор;
// читатель — название и «скоро». У автора — неброская иконка-глаз с «Опубликовать» при наведении;
// после каждого действия — подсказка с «Отменить».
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
  function toast(msg, undo, label) {
    clearTimeout(toastT);
    toastEl.innerHTML = '<span class="dr-toast-t">' + esc(msg) + '</span>' + (undo ? '<button type="button" class="dr-undo">' + esc(label || 'Отменить') + '</button>' : '');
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

  // ── Пометки «не видно читателям» ─────────────────────────
  // Иконка-глаз, раскрывается при наведении (на сенсорном экране — по нажатию).
  // Сцена — у её заголовка, на поле слева: пометка стоит рядом с тем, к чему относится.
  // Эпизод, редакция, произведение — в нижней строке редактора, рядом с «сохранено»:
  // там всё, что говорит о состоянии текста целиком.
  const EYE = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 8s2.2-4.1 6-4.1S14 8 14 8s-2.2 4.1-6 4.1S2 8 2 8z"/><circle cx="8" cy="8" r="1.7"/><path d="m2.6 13.4 10.8-10.8"/></svg>';
  function chip(cls, label, text, btn, pubAttr) {
    return '<span class="dchip ' + cls + '" contenteditable="false">' +
      '<button type="button" class="dc-ico" aria-expanded="false" aria-label="' + esc(label) + '">' + EYE + '</button>' +
      '<span class="dc-pop"><span class="dc-t">' + esc(text) + '</span><button type="button" class="dc-pub"' + (pubAttr || '') + '>' + esc(btn) + '</button></span></span>';
  }
  const undoBar = document.getElementById('undo-bar');
  const holder = document.createElement('span');
  holder.id = 'draft-chip';
  holder.hidden = true;
  if (undoBar) undoBar.insertBefore(holder, undoBar.firstChild);
  let shown = '';
  function state() {
    if (!isEd() || IS_HOME || document.documentElement.classList.contains('music-mode') || document.documentElement.classList.contains('works-open')) return null;
    const W = window.Works, w = W && W.current(), r = W && W.currentRed && W.currentRed();
    if (w && w.draft) return { k: 'work', label: 'произведение не опубликовано', text: '«' + w.name + '» видно только вам', btn: 'Опубликовать произведение' };
    if (r && r.draft) return { k: 'red', label: 'редакция не опубликована', text: 'Редакция «' + r.name + '» видна только вам', btn: 'Опубликовать редакцию' };
    if (store.epDraft[currentEpisode]) return { k: 'ep', label: 'эпизод не опубликован', text: episodeName(currentEpisode) + ' виден только вам', btn: 'Опубликовать' };
    return null;
  }
  function update() {
    const s = state();
    // на титуле нижней строки редактора нет — пометка встаёт рядом с «все произведения»
    const ts = document.getElementById('title-screen');
    const host = ts && !ts.classList.contains('hidden') ? ts : undoBar;
    if (host && holder.parentNode !== host) host.insertBefore(holder, host.firstChild);
    const key = s ? s.k + '|' + s.text : '';
    if (key !== shown) {
      shown = key;
      holder.hidden = !s;
      holder.innerHTML = s ? chip('dc-bar', s.label, s.text, s.btn) : '';
      if (s) holder.dataset.k = s.k;
    }
    markScenes();
  }
  // пометки у скрытых сцен: ставим и снимаем по data-draft; в сохранённый текст они не попадают
  function markScenes() {
    const ed = isEd();
    document.querySelectorAll('#scene-container .scene-page > .scene-inner').forEach(inner => {
      const want = ed && inner.getAttribute('data-draft') === '1';
      const has = inner.querySelector(':scope > .sd-mark');
      if (want && !has) inner.insertAdjacentHTML('afterbegin', chip('sd-mark', 'сцена скрыта от читателей', 'Скрыта от читателей', 'Показать'));
      if (!want && has) has.remove();
      inner.querySelectorAll(':scope > .sd-mark ~ .sd-mark').forEach(x => x.remove());
    });
  }
  function closeAll(except) {
    document.querySelectorAll('.dchip.is-open').forEach(c => { if (c !== except) { c.classList.remove('is-open'); c.querySelector('.dc-ico').setAttribute('aria-expanded', 'false'); } });
  }
  document.addEventListener('click', async (e) => {
    const c = e.target.closest('.dchip');
    if (!c) { closeAll(null); return; }
    if (e.target.closest('[data-do]')) return; // кнопку обработает её страница (альбом)
    e.stopPropagation();
    if (e.target.closest('.dc-ico')) {
      const open = !c.classList.contains('is-open');
      closeAll(c);
      c.classList.toggle('is-open', open);
      e.target.closest('.dc-ico').setAttribute('aria-expanded', String(open));
      return;
    }
    const b = e.target.closest('.dc-pub');
    if (!b) return;
    if (c.classList.contains('sd-mark')) {
      const page = c.closest('.scene-page');
      setSceneDraft(+page.dataset.idx, false);
      return;
    }
    const k = holder.dataset.k, W = window.Works;
    b.disabled = true; b.textContent = 'Публикую…';
    if (k === 'work') { const w = W.current(); await W.publish({ target: 'work', work: w.id }, false, w.name); }
    else if (k === 'red') { const r = W.currentRed(); await W.publish({ target: 'red', work: SCOPE_WORK, red: r.id }, false, r.name); }
    else if (k === 'ep') await setEpisodeDraft(currentEpisode, false);
    shown = ''; update();
  }, true);
  // клик по пометке не должен ставить курсор в текст сцены
  document.addEventListener('mousedown', (e) => { if (e.target.closest('.sd-mark')) e.preventDefault(); }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeAll(null); });

  // следим за сменой сцены, эпизода, входом в редактор
  const box = document.getElementById('scene-container');
  let mq = 0;
  if (box) new MutationObserver(() => { cancelAnimationFrame(mq); mq = requestAnimationFrame(update); }).observe(box, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-draft'] });
  let wasEd = isEd();
  new MutationObserver(() => {
    update();
    if (isEd() === wasEd) return;
    wasEd = isEd();
    window.markEpisodeItems && markEpisodeItems();
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(update).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  const tsEl = document.getElementById('title-screen');
  if (tsEl) new MutationObserver(update).observe(tsEl, { attributes: true, attributeFilter: ['class'] });
  window.Works && Works.ready && Works.ready.then(() => { shown = ''; update(); });

  window.DraftUI = { toast, setSceneDraft, setEpisodeDraft, update, chip };
})();
