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
