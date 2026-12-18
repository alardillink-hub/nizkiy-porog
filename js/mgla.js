// Мгла: страница затянута чёрным клубящимся дымом, курсор разгоняет его, и тьма медленно,
// неровно затягивает след обратно.
// Под капотом — маленькая жидкость (как «стабильные жидкости» Стэма): поле скоростей с вихрями,
// давлением и шумовым ветром; по нему плывёт «просвет». Просвет гаснет неравномерно (по шуму),
// поэтому тьма возвращается языками и клубами, а не ровной тенью. Слой лежит под содержимым
// страницы: текст и кнопки всегда поверх. Тёмная тема; без анимаций (prefers-reduced-motion) — выключено.
(function () {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = document.createElement('canvas');
  canvas.id = 'mgla';
  canvas.setAttribute('aria-hidden', 'true');
  const gl0 = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false });
  const isGL2 = !!gl0;
  const gl = gl0 || canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
  if (!gl) return;

  // ── Форматы текстур: половинная точность, линейная фильтрация ──
  let halfType, fmtRGBA, fmtRG, fmtR, linear;
  if (isGL2) {
    gl.getExtension('EXT_color_buffer_float');
    linear = !!gl.getExtension('OES_texture_float_linear') || true; // half-float в WebGL2 фильтруется всегда
    halfType = gl.HALF_FLOAT;
    fmtRGBA = { internal: gl.RGBA16F, format: gl.RGBA };
    fmtRG = { internal: gl.RG16F, format: gl.RG };
    fmtR = { internal: gl.R16F, format: gl.RED };
  } else {
    const hf = gl.getExtension('OES_texture_half_float');
    if (!hf) return;
    linear = !!gl.getExtension('OES_texture_half_float_linear');
    halfType = hf.HALF_FLOAT_OES;
    fmtRGBA = fmtRG = fmtR = { internal: gl.RGBA, format: gl.RGBA };
  }
  // проверка, что в такую текстуру можно рисовать (на части телефонов — нет)
  function canRender(f) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, f.internal, 4, 4, 0, f.format, halfType, null);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.deleteTexture(t); gl.deleteFramebuffer(fb);
    return ok;
  }
  if (isGL2 && !canRender(fmtRG)) { fmtRG = fmtR = fmtRGBA; }
  if (!canRender(fmtRGBA)) return;

  // ── Шейдеры ──
  const VS = `precision highp float;
attribute vec2 aPos; varying vec2 vUv, vL, vR, vT, vB; uniform vec2 texel;
void main(){ vUv = aPos*.5+.5; vL = vUv-vec2(texel.x,0.); vR = vUv+vec2(texel.x,0.); vT = vUv+vec2(0.,texel.y); vB = vUv-vec2(0.,texel.y); gl_Position = vec4(aPos,0.,1.); }`;
  const NOISE = `
vec3 hash3(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p, p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx)*2.-1.; }
float gnoise(vec3 p){ vec3 i=floor(p), f=fract(p), u=f*f*(3.-2.*f);
  return mix(mix(mix(dot(hash3(i),f),dot(hash3(i+vec3(1,0,0)),f-vec3(1,0,0)),u.x),mix(dot(hash3(i+vec3(0,1,0)),f-vec3(0,1,0)),dot(hash3(i+vec3(1,1,0)),f-vec3(1,1,0)),u.x),u.y),
             mix(mix(dot(hash3(i+vec3(0,0,1)),f-vec3(0,0,1)),dot(hash3(i+vec3(1,0,1)),f-vec3(1,0,1)),u.x),mix(dot(hash3(i+vec3(0,1,1)),f-vec3(0,1,1)),dot(hash3(i+vec3(1,1,1)),f-vec3(1,1,1)),u.x),u.y),u.z); }
float fbm(vec3 p){ float a=.5, s=0.; for(int i=0;i<4;i++){ s+=a*gnoise(p); p=p*2.03+vec3(17.1,9.2,3.7); a*=.5; } return s; }`;
  const FS = {
    copy: `precision mediump float; varying vec2 vUv; uniform sampler2D uTex; uniform float value; void main(){ gl_FragColor = value*texture2D(uTex,vUv); }`,
    splat: `precision highp float; varying vec2 vUv; uniform sampler2D uTarget; uniform float aspect, radius, cap; uniform vec3 color; uniform vec2 point;
      void main(){ vec2 p = vUv-point; p.x *= aspect; vec3 s = exp(-dot(p,p)/radius)*color; vec3 b = texture2D(uTarget,vUv).xyz; gl_FragColor = vec4(cap > 0. ? min(b+s, vec3(cap)) : b+s, 1.); }`,
    advect: `precision highp float; varying vec2 vUv; uniform sampler2D uVelocity, uSource; uniform vec2 texel, dyeTexel; uniform float dt, dissipation;
      ${linear ? '' : 'vec4 bil(sampler2D s, vec2 uv, vec2 ts){ vec2 st=uv/ts-.5; vec2 i=floor(st), f=fract(st); vec4 a=texture2D(s,(i+vec2(.5,.5))*ts), b=texture2D(s,(i+vec2(1.5,.5))*ts), c=texture2D(s,(i+vec2(.5,1.5))*ts), d=texture2D(s,(i+vec2(1.5,1.5))*ts); return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }'}
      void main(){ ${linear ? 'vec2 co = vUv - dt*texture2D(uVelocity,vUv).xy*texel; vec4 r = texture2D(uSource,co);' : 'vec2 co = vUv - dt*bil(uVelocity,vUv,texel).xy*texel; vec4 r = bil(uSource,co,dyeTexel);'}
        gl_FragColor = r/(1.+dissipation*dt); }`,
    // просвет гаснет неровно: где-то тьма возвращается быстрее, где-то медленнее — и это место плывёт
    regrow: `precision highp float; varying vec2 vUv; uniform sampler2D uTex; uniform float dt, time, aspect, rate; ${NOISE}
      void main(){ float c = texture2D(uTex,vUv).x; float n = fbm(vec3(vUv*vec2(aspect,1.)*2.2, time*.035))*.5+.5;
        float k = rate*(.25 + 1.6*n*n); c = max(0., c - dt*k*(.35 + c)); gl_FragColor = vec4(c,0.,0.,1.); }`,
    curl: `precision mediump float; varying vec2 vUv, vL, vR, vT, vB; uniform sampler2D uVelocity;
      void main(){ float L=texture2D(uVelocity,vL).y, R=texture2D(uVelocity,vR).y, T=texture2D(uVelocity,vT).x, B=texture2D(uVelocity,vB).x; gl_FragColor = vec4(.5*(R-L-T+B),0.,0.,1.); }`,
    vorticity: `precision highp float; varying vec2 vUv, vL, vR, vT, vB; uniform sampler2D uVelocity, uCurl; uniform float curl, dt;
      void main(){ float L=texture2D(uCurl,vL).x, R=texture2D(uCurl,vR).x, T=texture2D(uCurl,vT).x, B=texture2D(uCurl,vB).x, C=texture2D(uCurl,vUv).x;
        vec2 f = .5*vec2(abs(T)-abs(B), abs(R)-abs(L)); f /= length(f)+.0001; f *= curl*C; f.y *= -1.;
        vec2 v = texture2D(uVelocity,vUv).xy + f*dt; gl_FragColor = vec4(clamp(v,-1000.,1000.),0.,1.); }`,
    // ветер небытия: медленные вихри шума, чтобы мгла дышала и клубилась сама
    wind: `precision highp float; varying vec2 vUv; uniform sampler2D uVelocity; uniform float dt, time, aspect, amp; ${NOISE}
      float psi(vec2 p){ return fbm(vec3(p, time*.06)); }
      void main(){ vec2 p = vUv*vec2(aspect,1.)*1.6; float e=.02; float dx=(psi(p+vec2(e,0.))-psi(p-vec2(e,0.)))/(2.*e), dy=(psi(p+vec2(0.,e))-psi(p-vec2(0.,e)))/(2.*e);
        vec2 v = texture2D(uVelocity,vUv).xy + vec2(dy,-dx)*amp*dt; gl_FragColor = vec4(v,0.,1.); }`,
    divergence: `precision mediump float; varying vec2 vUv, vL, vR, vT, vB; uniform sampler2D uVelocity;
      void main(){ float L=texture2D(uVelocity,vL).x, R=texture2D(uVelocity,vR).x, T=texture2D(uVelocity,vT).y, B=texture2D(uVelocity,vB).y; vec2 C=texture2D(uVelocity,vUv).xy;
        if(vL.x<0.) L=-C.x; if(vR.x>1.) R=-C.x; if(vT.y>1.) T=-C.y; if(vB.y<0.) B=-C.y; gl_FragColor = vec4(.5*(R-L+T-B),0.,0.,1.); }`,
    pressure: `precision mediump float; varying vec2 vUv, vL, vR, vT, vB; uniform sampler2D uPressure, uDivergence;
      void main(){ float L=texture2D(uPressure,vL).x, R=texture2D(uPressure,vR).x, T=texture2D(uPressure,vT).x, B=texture2D(uPressure,vB).x, d=texture2D(uDivergence,vUv).x; gl_FragColor = vec4((L+R+B+T-d)*.25,0.,0.,1.); }`,
    gradient: `precision mediump float; varying vec2 vUv, vL, vR, vT, vB; uniform sampler2D uPressure, uVelocity;
      void main(){ float L=texture2D(uPressure,vL).x, R=texture2D(uPressure,vR).x, T=texture2D(uPressure,vT).x, B=texture2D(uPressure,vB).x; vec2 v=texture2D(uVelocity,vUv).xy - vec2(R-L,T-B); gl_FragColor = vec4(v,0.,1.); }`,
    // показ: чёрная мгла, рваные клубящиеся края, едва заметная фактура дыма и зерно
    display: `precision highp float; varying vec2 vUv; uniform sampler2D uDye; uniform float time, aspect; uniform vec2 res; ${NOISE}
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
      void main(){
        vec2 q = vUv*vec2(aspect,1.);
        vec2 w = vec2(fbm(vec3(q*2.5, time*.05)), fbm(vec3(q*2.5+5.2, time*.05)));
        float c = texture2D(uDye, vUv + w*.012).x;
        float d = fbm(vec3(q*4.+w*1.5, time*.08))*.5+.5;
        float clear = smoothstep(.22, 1.05, c*(.55+.9*d));
        float a = 1. - clear;
        float smoke = .045*smoothstep(.25,.95,d) * (1.-a*a) + .012*d;
        float g = (h(gl_FragCoord.xy + fract(time)*97.) - .5)*.05;
        vec3 col = vec3(max(0., smoke + g*a));
        gl_FragColor = vec4(col*a, a); }`
  };
  function compile(type, src) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  const vs = compile(gl.VERTEX_SHADER, VS);
  const P = {};
  try {
    Object.keys(FS).forEach(k => {
      const p = gl.createProgram(); gl.attachShader(p, vs); gl.attachShader(p, compile(gl.FRAGMENT_SHADER, FS[k]));
      gl.bindAttribLocation(p, 0, 'aPos'); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) { const nm = gl.getActiveUniform(p, i).name; u[nm] = gl.getUniformLocation(p, nm); }
      P[k] = { p, u };
    });
  } catch (e) { return; }
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.enableVertexAttribArray(0);

  // ── Буферы ──
  function target(w, h, f) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    const flt = linear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, flt); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, flt);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, f.internal, w, h, 0, f.format, halfType, null);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    return { t, fb, w, h, tx: [1 / w, 1 / h] };
  }
  const pair = (w, h, f) => { const o = { a: target(w, h, f), b: target(w, h, f) }; o.swap = () => { const x = o.a; o.a = o.b; o.b = x; }; return o; };
  let vel, dye, pres, div, curlT, simW, simH, dyeW, dyeH;
  function sizes() {
    const ar = innerWidth / innerHeight, base = innerWidth < 700 ? 96 : 128, dbase = innerWidth < 700 ? 256 : 384;
    simW = Math.round(ar >= 1 ? base * ar : base); simH = Math.round(ar >= 1 ? base : base / ar);
    dyeW = Math.round(ar >= 1 ? dbase * ar : dbase); dyeH = Math.round(ar >= 1 ? dbase : dbase / ar);
    vel = pair(simW, simH, fmtRG); pres = pair(simW, simH, fmtR); div = target(simW, simH, fmtR); curlT = target(simW, simH, fmtR);
    const old = dye; dye = pair(dyeW, dyeH, fmtR);
    if (old) { use(P.copy); gl.uniform1i(P.copy.u.uTex, bind(0, old.a)); gl.uniform1f(P.copy.u.value, 1); blit(dye.a); }
    const s = innerWidth < 700 ? 0.5 : 0.5;
    canvas.width = Math.max(1, Math.round(innerWidth * s)); canvas.height = Math.max(1, Math.round(innerHeight * s));
  }
  function use(pr) { gl.useProgram(pr.p); }
  function bind(unit, tg) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tg.t); return unit; }
  function blit(tg) {
    if (tg) { gl.viewport(0, 0, tg.w, tg.h); gl.bindFramebuffer(gl.FRAMEBUFFER, tg.fb); }
    else { gl.viewport(0, 0, canvas.width, canvas.height); gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  const tex = (pr, tg) => { if (pr.u.texel) gl.uniform2f(pr.u.texel, tg.tx[0], tg.tx[1]); };

  // ── Шаг жидкости ──
  const CFG = { curl: 18, pressureIters: 18, velDiss: 0.35, dyeDiss: 0.0, wind: 1.6, regrow: 0.075 };
  let time = 0;
  function step(dt) {
    const ar = innerWidth / innerHeight;
    gl.disable(gl.BLEND);
    // ветер
    use(P.wind); tex(P.wind, vel.a); gl.uniform1i(P.wind.u.uVelocity, bind(0, vel.a)); gl.uniform1f(P.wind.u.dt, dt); gl.uniform1f(P.wind.u.time, time); gl.uniform1f(P.wind.u.aspect, ar); gl.uniform1f(P.wind.u.amp, CFG.wind);
    blit(vel.b); vel.swap();
    // вихри
    use(P.curl); tex(P.curl, vel.a); gl.uniform1i(P.curl.u.uVelocity, bind(0, vel.a)); blit(curlT);
    use(P.vorticity); tex(P.vorticity, vel.a); gl.uniform1i(P.vorticity.u.uVelocity, bind(0, vel.a)); gl.uniform1i(P.vorticity.u.uCurl, bind(1, curlT)); gl.uniform1f(P.vorticity.u.curl, CFG.curl); gl.uniform1f(P.vorticity.u.dt, dt);
    blit(vel.b); vel.swap();
    // давление
    use(P.divergence); tex(P.divergence, vel.a); gl.uniform1i(P.divergence.u.uVelocity, bind(0, vel.a)); blit(div);
    use(P.copy); gl.uniform1i(P.copy.u.uTex, bind(0, pres.a)); gl.uniform1f(P.copy.u.value, 0.8); blit(pres.b); pres.swap();
    use(P.pressure); tex(P.pressure, vel.a); gl.uniform1i(P.pressure.u.uDivergence, bind(0, div));
    for (let i = 0; i < CFG.pressureIters; i++) { gl.uniform1i(P.pressure.u.uPressure, bind(1, pres.a)); blit(pres.b); pres.swap(); }
    use(P.gradient); tex(P.gradient, vel.a); gl.uniform1i(P.gradient.u.uPressure, bind(0, pres.a)); gl.uniform1i(P.gradient.u.uVelocity, bind(1, vel.a)); blit(vel.b); vel.swap();
    // перенос
    use(P.advect); tex(P.advect, vel.a);
    gl.uniform2f(P.advect.u.dyeTexel, vel.a.tx[0], vel.a.tx[1]);
    gl.uniform1i(P.advect.u.uVelocity, bind(0, vel.a)); gl.uniform1i(P.advect.u.uSource, bind(0, vel.a)); gl.uniform1f(P.advect.u.dt, dt); gl.uniform1f(P.advect.u.dissipation, CFG.velDiss);
    blit(vel.b); vel.swap();
    gl.uniform2f(P.advect.u.dyeTexel, dye.a.tx[0], dye.a.tx[1]);
    gl.uniform1i(P.advect.u.uVelocity, bind(0, vel.a)); gl.uniform1i(P.advect.u.uSource, bind(1, dye.a)); gl.uniform1f(P.advect.u.dissipation, CFG.dyeDiss);
    blit(dye.b); dye.swap();
    // тьма возвращается
    use(P.regrow); gl.uniform1i(P.regrow.u.uTex, bind(0, dye.a)); gl.uniform1f(P.regrow.u.dt, dt); gl.uniform1f(P.regrow.u.time, time); gl.uniform1f(P.regrow.u.aspect, ar); gl.uniform1f(P.regrow.u.rate, CFG.regrow);
    blit(dye.b); dye.swap();
  }
  function splat(x, y, dx, dy, amount, r) {
    const ar = innerWidth / innerHeight;
    use(P.splat); gl.uniform1f(P.splat.u.aspect, ar); gl.uniform2f(P.splat.u.point, x, y);
    gl.uniform1f(P.splat.u.radius, r / 100 * (ar > 1 ? ar : 1));
    gl.uniform1i(P.splat.u.uTarget, bind(0, vel.a)); gl.uniform3f(P.splat.u.color, dx, dy, 0); gl.uniform1f(P.splat.u.cap, 0); blit(vel.b); vel.swap();
    gl.uniform1f(P.splat.u.radius, r * 1.15 / 100 * (ar > 1 ? ar : 1));
    gl.uniform1i(P.splat.u.uTarget, bind(0, dye.a)); gl.uniform3f(P.splat.u.color, amount, 0, 0); gl.uniform1f(P.splat.u.cap, 1.4); blit(dye.b); dye.swap();
  }
  function render() {
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    use(P.display); gl.uniform1i(P.display.u.uDye, bind(0, dye.a)); gl.uniform1f(P.display.u.time, time); gl.uniform1f(P.display.u.aspect, innerWidth / innerHeight);
    gl.uniform2f(P.display.u.res, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height); gl.clear(gl.COLOR_BUFFER_BIT);
    blit(null);
  }

  // ── Курсор и касания ──
  let px = null, py = null, pending = [], lastInput = 0;
  function move(x, y) {
    const nx = x / innerWidth, ny = 1 - y / innerHeight;
    if (px != null) {
      const dx = nx - px, dy = ny - py, sp = Math.hypot(dx * innerWidth, dy * innerHeight);
      if (sp > 0.5) {
        // по пути — частые мазки, чтобы след был сплошным; толчок мягкий, просвет — под самим курсором
        const n = Math.min(12, Math.ceil(sp / 14)), amt = Math.min(0.9, 0.18 + sp / 90) / Math.sqrt(n);
        for (let i = 1; i <= n; i++) pending.push([px + dx * i / n, py + dy * i / n, dx * 1100 / n, dy * 1100 / n, amt, innerWidth < 700 ? 0.42 : 0.26]);
      }
    }
    px = nx; py = ny; lastInput = performance.now(); wake();
  }
  addEventListener('pointermove', e => { if (e.pointerType === 'touch' && !e.isPrimary) return; move(e.clientX, e.clientY); }, { passive: true });
  addEventListener('pointerdown', e => { px = null; move(e.clientX, e.clientY); }, { passive: true });
  document.addEventListener('pointerleave', () => { px = null; });

  // ── Где лежит слой: под содержимым верхнего экрана ──
  const SCREENS = ['#works-screen', '#music', '#title-screen'];
  const shown = el => { if (!el || el.hidden) return false; const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0.05; };
  function host() {
    if (document.documentElement.dataset.theme === 'light') return null;
    const b = document.getElementById('board'); if (b && shown(b)) return null; // на доске мгла мешала бы работать
    for (const s of SCREENS) { const el = document.querySelector(s); if (shown(el)) return el; }
    return document.body;
  }
  let on = false;
  function place() {
    const h = host();
    document.documentElement.classList.toggle('mgla-on', !!h);
    if (!h) { if (canvas.parentNode) canvas.remove(); on = false; return; }
    // у музыки свой фон (.mu-bg) — мгла ложится сразу над ним, под страницей альбома
    const bgEl = h.querySelector(':scope > .mu-bg');
    // переставляем только при смене экрана: лишние перестановки сбивали бы выделение и курсор в тексте
    if (bgEl) { if (canvas.parentNode !== h || !(bgEl.compareDocumentPosition(canvas) & Node.DOCUMENT_POSITION_FOLLOWING)) bgEl.after(canvas); canvas.style.zIndex = '0'; }
    else { if (canvas.parentNode !== h) h.appendChild(canvas); canvas.style.zIndex = '-1'; }
    if (!on) { on = true; wake(); }
  }

  // ── Цикл ──
  let raf = 0, last = 0;
  function wake() { if (!raf && on && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  function frame(now) {
    raf = 0;
    if (!on || document.hidden) return; // слой снят (доска, светлая тема) — не считаем впустую
    const dt = Math.min(0.033, (now - last) / 1000); last = now; time += dt;
    while (pending.length) splat(...pending.shift());
    step(dt);
    render();
    // всё снова затянуто — можно не считать, пока курсор не двинется
    if (now - lastInput < 60000) raf = requestAnimationFrame(frame);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  addEventListener('resize', () => { sizes(); render(); });
  sizes();
  place();
  render();
  setInterval(place, 400);
  new MutationObserver(place).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
})();
