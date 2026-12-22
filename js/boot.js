// тема — до первой отрисовки: иначе светлая тема на миг показывается тёмной и наоборот
try { if (localStorage.getItem('nizkiy-theme') === 'light') document.documentElement.dataset.theme = 'light'; } catch (e) {}
// Первым делом, ещё в <head>: тема и то, какой экран будет на странице, — чтобы не мелькнуло лишнее.
// Страница показывается, только когда скрипты её собрали: где браузер умеет ждать разбора до метки
// (#np-ready, blocking="render"), — сам; иначе прячем всё, кроме зерна, и проявляем после сборки.
(function () {
  var de = document.documentElement, q = new URLSearchParams(location.search), ls = null;
  // экран открывается затянутым (js/veil.js рисует дым поверх; до него — просто тёмная подложка)
  de.classList.add('np-veil');
  setTimeout(function () { de.classList.remove('np-veil'); }, 6000);
  try { ls = window.localStorage; } catch (e) {}
  var get = function (k) { try { return ls ? ls.getItem(k) : null; } catch (e) { return null; } };
  if (get('nizkiy-theme') === 'light') de.dataset.theme = 'light';
  var w = q.get('w');
  if (!w && !/^#bm=/.test(location.hash)) de.classList.add('works-open');
  else if (w) {
    try { var cat = JSON.parse(get('np-catalog') || 'null') || []; for (var i = 0; i < cat.length; i++) if (cat[i].id === w && cat[i].type === 'music') de.classList.add('music-mode'); } catch (e) {}
  }
  var waits = 'blocking' in HTMLLinkElement.prototype;
  if (waits) return;
  de.classList.add('booting');
  var done = false;
  function reveal() {
    if (done) return; done = true;
    de.classList.remove('booting'); de.classList.add('booted');
    setTimeout(function () { de.classList.remove('booted'); }, 700);
  }
  document.addEventListener('DOMContentLoaded', function () {
    var f = document.fonts && document.fonts.ready;
    var go = function () { requestAnimationFrame(function () { requestAnimationFrame(reveal); }); };
    if (f) { Promise.race([f, new Promise(function (r) { setTimeout(r, 700); })]).then(go); } else go();
  });
  setTimeout(reveal, 2500); // что бы ни случилось — страница проявится
})();

// имя сайта и заголовки вкладок: от частного к общему — «Песня — Проект — Подклет»
window.SITE_NAME = 'Подклет';
window.npTitle = function () { document.title = [].slice.call(arguments).filter(Boolean).concat(window.SITE_NAME).join(' — '); };

// ── Громкость песен: одна на весь сайт, помнится между визитами ──
// NPVol.bind(audio) — подключить звук; NPVol.html() — регулятор (динамик + тонкий ползунок по наведению)
window.NPVol = (function () {
  let v = 1, m = false;
  try { const s = JSON.parse(localStorage.getItem('np-vol') || 'null'); if (s) { v = Math.min(1, Math.max(0, +s.v)); m = !!s.m; if (!isFinite(v)) v = 1; } } catch (e) {}
  const els = new Set();
  const eff = () => (m ? 0 : v * v); // квадрат — слух воспринимает громкость нелинейно
  function apply() {
    els.forEach(a => { try { a.volume = eff(); } catch (e) {} });
    document.querySelectorAll('.np-vol').forEach(paint);
    try { localStorage.setItem('np-vol', JSON.stringify({ v, m })); } catch (e) {}
  }
  function paint(w) {
    const r = w.querySelector('input'), b = w.querySelector('button');
    const lvl = m || v === 0 ? 0 : v < 0.5 ? 1 : 2;
    w.dataset.lvl = lvl;
    if (r && document.activeElement !== r) r.value = m ? 0 : v;
    if (r) { r.style.setProperty('--p', ((m ? 0 : v) * 100).toFixed(0) + '%'); r.setAttribute('aria-valuetext', Math.round((m ? 0 : v) * 100) + '%'); }
    if (b) { b.setAttribute('aria-pressed', String(m)); b.setAttribute('aria-label', m ? 'включить звук' : 'выключить звук'); }
  }
  function set(nv) { v = Math.min(1, Math.max(0, nv)); m = v === 0 ? m : false; if (v === 0) m = false; apply(); }
  function html() {
    return '<span class="np-vol" data-lvl="2"><button type="button" class="np-vol-btn" aria-pressed="false" aria-label="выключить звук" title="звук (щелчок — без звука, колесо — громкость)">' +
      '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M2.5 6h2.2L8 3.2v9.6L4.7 10H2.5z" fill="currentColor" stroke="none"/>' +
      '<path class="nv-w1" d="M10.3 6.2a2.6 2.6 0 0 1 0 3.6"/><path class="nv-w2" d="M12 4.4a5 5 0 0 1 0 7.2"/><path class="nv-x" d="M10.5 6.2l3.2 3.6M13.7 6.2l-3.2 3.6"/></svg></button>' +
      '<input type="range" class="np-vol-r" min="0" max="1" step="0.01" value="' + (m ? 0 : v) + '" aria-label="громкость"></span>';
  }
  document.addEventListener('input', e => { if (e.target.matches && e.target.matches('.np-vol-r')) { v = +e.target.value; m = false; apply(); } });
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('.np-vol-btn'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    if (!m && v === 0) v = 0.6; else m = !m;
    apply();
  }, true);
  document.addEventListener('wheel', e => {
    const w = e.target.closest && e.target.closest('.np-vol'); if (!w) return;
    e.preventDefault();
    m = false; v = Math.min(1, Math.max(0, v - Math.sign(e.deltaY) * 0.05)); apply();
  }, { passive: false });
  // регуляторы появляются при перерисовке — раскрашиваем их сразу
  new MutationObserver(() => document.querySelectorAll('.np-vol:not([data-ok])').forEach(w => { w.dataset.ok = '1'; paint(w); }))
    .observe(document.documentElement, { childList: true, subtree: true });
  return { bind: a => { els.add(a); try { a.volume = eff(); } catch (e) {} return a; }, html, set, get: () => (m ? 0 : v) };
})();

// Значки в шапке без подписей: на мыши подпись всплывает при наведении, на пальце — после нажатия,
// на полторы секунды (значок при этом срабатывает как обычно — подпись говорит, что он сделал)
document.addEventListener('pointerup', e => {
  if (e.pointerType !== 'touch') return;
  const b = e.target.closest && e.target.closest('#editor-group [data-tip]');
  if (!b) return;
  document.querySelectorAll('#editor-group .tip-show').forEach(x => x.classList.remove('tip-show'));
  b.classList.add('tip-show');
  clearTimeout(b._tipT); b._tipT = setTimeout(() => b.classList.remove('tip-show'), 1600);
}, true);
