// Плёночное зерно поверх страницы: плитка шума перерисовывается ~11 раз в секунду
(function () {
  var host = document.getElementById('film-grain');
  if (!host) return;
  var tile = document.createElement('canvas');
  tile.width = 128;
  tile.height = 128;
  var ctx = tile.getContext('2d');
  function noise() {
    var img = ctx.createImageData(128, 128);
    var d = img.data;
    for (var i = 0; i < d.length; i += 4) {
      var v = (Math.random() * 255) | 0;
      d[i] = d[i + 1] = d[i + 2] = v;
      d[i + 3] = 40;
    }
    ctx.putImageData(img, 0, 0);
    host.style.backgroundImage = 'url(' + tile.toDataURL() + ')';
  }
  noise();
  setInterval(noise, 90);
})();
