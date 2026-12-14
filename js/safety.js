// Защита страницы. Грузится первой.
//  · Сайт нельзя встроить в чужую страницу (подложить прозрачным слоем и выманить клики).
//  · Обработчики в разметке (onclick="…" и т. п.) снимаются, едва элемент попал на страницу:
//    в тексте сцен и сносок могут оказаться только они, а на сайте действует запрет встроенных
//    скриптов (Content-Security-Policy в index.html). Плееры работают через общие обработчики в app.js.
(function () {
  try { if (window.top !== window.self) { window.top.location = window.self.location.href; } } catch (e) {
    document.documentElement.style.display = 'none';
  }
  const strip = el => {
    if (el.nodeType !== 1) return;
    const all = [el, ...el.querySelectorAll('*')];
    all.forEach(n => {
      for (const a of [...n.attributes]) {
        const k = a.name.toLowerCase();
        if (k.startsWith('on') || k === 'srcdoc' || ((k === 'href' || k === 'src' || k === 'action' || k === 'formaction') && /^\s*(javascript|vbscript|data:text\/html)/i.test(a.value))) n.removeAttribute(a.name);
      }
    });
  };
  new MutationObserver(ms => ms.forEach(m => {
    if (m.type === 'childList') m.addedNodes.forEach(strip);
    else if (m.attributeName && /^on|^srcdoc$/i.test(m.attributeName)) m.target.removeAttribute(m.attributeName);
  })).observe(document.documentElement, { childList: true, subtree: true, attributes: true,
    attributeFilter: ['onclick', 'oninput', 'onchange', 'onerror', 'onload', 'onmouseover', 'onmouseenter', 'onfocus', 'onblur',
      'onkeydown', 'onkeyup', 'onpointerdown', 'onanimationstart', 'onanimationend', 'ontransitionend', 'onbegin', 'srcdoc'] });
  window.stripUnsafe = strip;
})();
