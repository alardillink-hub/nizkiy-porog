// Завеса между экранами: та же клубящаяся тьма, что лежит под текстом, только поверх всего.
// Страница открывается уже затянутой; под дымом она собирается (шрифты, данные с сервера,
// картинки в кадре), и когда готова — или через ~3 с, что бы ни случилось, — дым расходится
// клубами от середины к краям и уходит, открывая готовый экран. Уход со страницы — обратно:
// тьма наползает с краёв, и только затянув всё, браузер идёт дальше.
// Без WebGL, в светлой теме и при «уменьшить движение» — простое затемнение цветом фона.
(function () {
  const de = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const light = de.dataset.theme === 'light';
  const T = { cover: reduce ? 160 : 1000, reveal: reduce ? 200 : 1600, wait: 3000 };
  const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  // ── Холст с дымом (или простой слой, если дым нельзя) ──
  let el = null, gl = null, P = null, U = {}, v = 1, t0 = performance.now(), opening = false;
  function makeGL() {
    if (reduce || light) return false;
    const c = document.createElement('canvas');
    const g = c.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
    if (!g) return false;
    const VS = 'attribute vec2 p; varying vec2 vUv; void main(){ vUv = p*.5+.5; gl_Position = vec4(p,0.,1.); }';
    const FS = `precision highp float; varying vec2 vUv; uniform float v, time, aspect;
vec3 hash3(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p, p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx)*2.-1.; }
float gnoise(vec3 p){ vec3 i=floor(p), f=fract(p), u=f*f*(3.-2.*f);
  return mix(mix(mix(dot(hash3(i),f),dot(hash3(i+vec3(1,0,0)),f-vec3(1,0,0)),u.x),mix(dot(hash3(i+vec3(0,1,0)),f-vec3(0,1,0)),dot(hash3(i+vec3(1,1,0)),f-vec3(1,1,0)),u.x),u.y),
             mix(mix(dot(hash3(i+vec3(0,0,1)),f-vec3(0,0,1)),dot(hash3(i+vec3(1,0,1)),f-vec3(1,0,1)),u.x),mix(dot(hash3(i+vec3(0,1,1)),f-vec3(0,1,1)),dot(hash3(i+vec3(1,1,1)),f-vec3(1,1,1)),u.x),u.y),u.z); }
float fbm(vec3 p){ float a=.5, s=0.; for(int i=0;i<4;i++){ s+=a*gnoise(p); p=p*2.03+vec3(17.1,9.2,3.7); a*=.5; } return s; }
void main(){
  vec2 q = vUv*vec2(aspect,1.);
  vec2 w = vec2(fbm(vec3(q*1.3, time*.09)), fbm(vec3(q*1.3+7.3, time*.09)));
  float n = fbm(vec3(q*1.7 + w*1.8, time*.07))*.5+.5;
  float d = fbm(vec3(q*4.2 + w*2.2, time*.13))*.5+.5;
  vec2 c = (vUv-.5)*vec2(aspect,1.);
  float r = length(c) / (.5*length(vec2(aspect,1.)));
  // край дыма: клубы по шуму, а в целом — середина чистится первой, края затягиваются первыми
  float edge = clamp((mix(n, d, .3)*.68 + (1.-r)*.32 - .2) / .6, 0., 1.);
  float t = v*1.15 - .08;
  // край мягкий и растворяющийся, как у мглы под текстом; без светлой каймы и светлой дымки
  float a = 1. - smoothstep(t-.2, t+.08, edge);
  a = a*a*(3.-2.*a);
  float smoke = .01*d + .018*smoothstep(.4,.95,d)*a;
  gl_FragColor = vec4(vec3(smoke)*a, a);
}`;
    const sh = (type, src) => { const s = g.createShader(type); g.shaderSource(s, src); g.compileShader(s); if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(s)); return s; };
    try {
      const p = g.createProgram(); g.attachShader(p, sh(g.VERTEX_SHADER, VS)); g.attachShader(p, sh(g.FRAGMENT_SHADER, FS));
      g.bindAttribLocation(p, 0, 'p'); g.linkProgram(p);
      if (!g.getProgramParameter(p, g.LINK_STATUS)) return false;
      g.useProgram(p);
      ['v', 'time', 'aspect'].forEach(k => { U[k] = g.getUniformLocation(p, k); });
      const b = g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER, b);
      g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), g.STATIC_DRAW);
      g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0); g.enableVertexAttribArray(0);
      P = p;
    } catch (e) { return false; }
    gl = g; el = c;
    return true;
  }
  function size() {
    if (!gl) return;
    el.width = Math.max(1, Math.round(innerWidth * 0.5)); el.height = Math.max(1, Math.round(innerHeight * 0.5));
  }
  function paint() {
    if (gl) {
      gl.viewport(0, 0, el.width, el.height);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      if (v > 0.001) {
        gl.uniform1f(U.v, v); gl.uniform1f(U.time, (performance.now() - t0) / 1000 + 3.7); gl.uniform1f(U.aspect, innerWidth / innerHeight);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    } else el.style.opacity = String(v);
    // пока дым закрывает больше половины экрана — щелчки сквозь него не проходят
    // когда экран открывается, он уже готов — мышь работает сразу; держит только уходящий экран
    el.style.pointerEvents = v > 0.5 && !opening ? 'auto' : 'none';
    el.style.visibility = v > 0.001 ? '' : 'hidden';
  }
  if (!makeGL()) { el = document.createElement('div'); el.style.background = light ? 'var(--bg, #e6e4df)' : '#050506'; }
  el.id = 'np-veil'; el.setAttribute('aria-hidden', 'true');
  size(); paint();
  document.body.appendChild(el);
  // первый кадр уже нарисован холстом — запасная чёрная подложка из стилей больше не нужна
  requestAnimationFrame(() => de.classList.remove('np-veil'));
  addEventListener('resize', () => { size(); paint(); });

  // ── Анимация v → цель ──
  let anim = null, idle = 0;
  function to(target, ms) {
    if (anim) anim.stop();
    return new Promise(res => {
      const from = v, start = performance.now();
      let raf = 0, done = false;
      const fin = () => { if (done) return; done = true; cancelAnimationFrame(raf); anim = null; res(); };
      const tick = now => {
        const k = Math.min(1, (now - start) / ms);
        v = from + (target - from) * ease(k);
        paint();
        if (k < 1) raf = requestAnimationFrame(tick); else fin();
      };
      anim = { stop: fin };
      if (Math.abs(target - from) < 0.001) { v = target; paint(); fin(); return; }
      raf = requestAnimationFrame(tick);
    });
  }
  // затянутый экран не стоит мёртвым: дым шевелится, пока ждём
  function breathe() {
    cancelAnimationFrame(idle);
    const loop = () => { if (anim || v < 0.999) return; paint(); idle = requestAnimationFrame(loop); };
    if (gl) idle = requestAnimationFrame(loop);
  }

  // ── Готовность экрана ──
  const holds = [];
  let revealed = false, readyRes;
  const ready = new Promise(r => { readyRes = r; });
  const sleep = ms => new Promise(r => setTimeout(r, Math.max(0, ms)));
  const left = () => T.wait - performance.now();
  async function settle() {
    // держатели могут добавляться, пока ждём других (одно ждёт другое) — ждём, пока список не перестанет расти
    let n = -1;
    while (n !== holds.length && left() > 0) { n = holds.length; await Promise.race([Promise.allSettled(holds.slice()), sleep(left())]); await sleep(0); }
  }
  function visibleImages() {
    const out = [];
    for (const img of document.images) {
      if (img.complete && img.naturalWidth) continue;
      if (!img.src || img.loading === 'lazy') continue;
      const r = img.getBoundingClientRect();
      if (r.width && r.height && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth) out.push(img.decode ? img.decode().catch(() => {}) : null);
    }
    return out.filter(Boolean);
  }
  async function boot() {
    breathe();
    if (document.readyState === 'loading') await new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true }));
    if (document.fonts && document.fonts.ready) holds.push(document.fonts.ready);
    await sleep(0);
    await settle();
    // картинки, которые уже в кадре, — раскодированы, а не проявляются полосами
    const imgs = visibleImages();
    if (imgs.length) await Promise.race([Promise.allSettled(imgs), sleep(Math.max(300, left()))]);
    // два кадра — чтобы всё, что дорисовали в последний миг, успело лечь
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    // страница, собранная заранее (prerender), открывается, только когда на неё перешли
    if (document.prerendering) await new Promise(r => document.addEventListener('prerenderingchange', r, { once: true }));
    reveal();
  }
  function reveal() {
    if (revealed && v < 0.001) return Promise.resolve();
    if (window.NPMgla) try { NPMgla.place(); } catch (e) {} // мгла уже на своём экране, когда дым расходится
    revealed = true; readyRes();
    opening = true;
    return to(0, T.reveal).then(() => { opening = false; });
  }
  function cover() {
    cancelAnimationFrame(idle);
    opening = false;
    if (el.nextSibling) document.body.appendChild(el); // поверх всего, что открыли после

    return to(1, T.cover).then(() => { breathe(); });
  }
  function go(url) {
    if (going) return;
    going = true;
    cover().then(() => { location.href = url; });
    // уход не случился (загрузка отменена) — не держим экран тёмным вечно
    setTimeout(() => { going = false; }, 8000);
  }
  let going = false;

  // ── Переходы по ссылкам на другие страницы сайта ──
  addEventListener('click', e => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || a.target && a.target !== '_self' || a.hasAttribute('download')) return;
    let u;
    try { u = new URL(a.href, location.href); } catch (err) { return; }
    if (u.origin !== location.origin) return;
    if (u.pathname === location.pathname && u.search === location.search) return; // смена #… — внутри страницы
    e.preventDefault();
    go(u.href);
  });
  // вернулись «назад» на сохранённую страницу — она была затянута на уходе; открываем
  addEventListener('pageshow', e => { if (e.persisted) { going = false; reveal(); } });

  window.NPVeil = {
    hold(p) { if (!revealed && p && p.then) holds.push(p); return p; },
    ready, cover, reveal, go,
    peek(x) { if (anim) anim.stop(); cancelAnimationFrame(idle); v = Math.max(0, Math.min(1, +x || 0)); paint(); }, // для проверки кадра
    get smoke() { return !!gl; }
  };
  boot();
})();
