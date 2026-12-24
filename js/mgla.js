// Мгла: страница затянута чёрным клубящимся дымом, курсор разгоняет его, и тьма медленно,
// неровно затягивает след обратно.
// Под капотом — маленькая жидкость (как «стабильные жидкости» Стэма): поле скоростей с вихрями,
// давлением и шумовым ветром; по нему плывёт «просвет». Просвет гаснет неравномерно (по шуму),
// поэтому тьма возвращается языками и клубами, а не ровной тенью. Слой лежит под содержимым
// страницы: текст и кнопки всегда поверх. Тёмная тема; без анимаций (prefers-reduced-motion) — выключено.
(function () {
  const TOP_ON = false; // верхний слой тьмы поверх текста — выключен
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
  // плотность двух слоёв мглы в точке: общая для показа и для маски
  // Дальний слой размыт неравномерно: где-то почти резкий, где-то совсем мутный (радиус — по шуму).
  // Дёшево: пять выборок вместо настоящего размытия, края — мягкая ступенька той же ширины.
  // медленный шум слоёв не считается заново в каждой точке каждого кадра: его раз в два кадра
  // рисует программа noiz в маленькую текстуру (четверть экрана), а здесь он только читается
  const LAYERS = `uniform vec2 dyeTx; uniform float dens; uniform sampler2D uNz;
      void layers(vec2 q, out float aF, out float aB, out float d, out float d2){
        vec4 nz = texture2D(uNz, vUv);
        vec2 w = nz.xy*2.-1.;
        vec2 uv = vUv + w*.012;
        float cx = texture2D(uDye, uv).x;
        d = nz.z; d2 = nz.w;
        float bl = smoothstep(.3, .75, gnoise(vec3(q*1.2+7.7, time*.02))*.7+.5);
        vec2 o = dyeTx*mix(2., 11., bl);
        vec2 ub = vUv + w*.03;
        float cy = (texture2D(uDye, ub).y*2. + texture2D(uDye, ub+o).y + texture2D(uDye, ub-o).y + texture2D(uDye, ub+vec2(o.x,-o.y)).y + texture2D(uDye, ub+vec2(-o.x,o.y)).y)/6.;
        // широкий мягкий переход: просвет не вырезан, а рассеян — тьма редеет к середине постепенно
        // dens — густота характера: гуще — просвет даётся труднее, реже — и сама тьма прозрачнее
        float cap = clamp(.35 + .65*dens, .3, 1.);
        aF = (1. - smoothstep(-.08, 1.55*dens, cx*(.86+.28*d))) * cap;
        aB = (1. - smoothstep(.02 - .1*bl, (1.35 + .25*bl)*dens, cy*(.72+.56*d2))) * .78 * cap;
      }`;
  const FS = {
    // медленные поля шума для слоёв (mode 0), верхней мглы (1) и возврата тьмы (2) — в маленькие текстуры
    // swC, swR — центр и радиус закрутки (в координатах q), swA — углы двух слоёв, swW — вес первого; swR = 0 — закрутки нет
    noiz: `precision highp float; varying vec2 vUv; uniform float time, aspect, mode, swR, swW; uniform vec2 swC, swA; ${NOISE}
      vec4 lay(vec2 q){
        vec2 w = vec2(fbm(vec3(q*2.5, time*.05)), fbm(vec3(q*2.5+5.2, time*.05)));
        float d = fbm(vec3(q*4.+w*1.5, time*.08)), d2 = fbm(vec3(q*2.6-w*1.1+3.3, time*.045));
        return vec4(w, d, d2);
      }
      // поворот вокруг диска: у диска на полный угол, дальше слабее (1/r²) — дальние клубы отстают, и тьма закручивается спиралью
      vec2 rot(vec2 q, float a){ vec2 d = q - swC; float f = swR*swR/(dot(d,d) + swR*swR), an = a*f, c = cos(an), s = sin(an); return swC + mat2(c, s, -s, c)*d; }
      void main(){
        vec2 q = vUv*vec2(aspect,1.);
        if (mode < .5) {
          vec4 v;
          if (swR > 0.) {
            // два слоя с разным набранным углом, по очереди сбрасываются, пока их не видно: вращение без бесконечного накручивания
            float w2 = 1. - swW;
            v = (lay(rot(q, swA.x))*swW + lay(rot(q, swA.y))*w2) / sqrt(swW*swW + w2*w2);
          } else v = lay(q);
          gl_FragColor = v*.5+.5;
        } else if (mode < 1.5) {
          vec2 w = vec2(fbm(vec3(q*2., time*.04)), fbm(vec3(q*2.+3.1, time*.04)));
          float d = fbm(vec3(q*3.4+w*1.6, time*.07)), b = fbm(vec3(q*1.3 + w, time*.05));
          gl_FragColor = vec4(w, d, b)*.5+.5;
        } else {
          gl_FragColor = vec4(fbm(vec3(q*2.2, time*.035)), fbm(vec3(q*1.4+9.7, time*.05+4.)), fbm(vec3(q*1.8-4.4, time*.04)), 0.)*.5+.5;
        }
      }`,
    copy: `precision mediump float; varying vec2 vUv; uniform sampler2D uTex; uniform float value; void main(){ gl_FragColor = value*texture2D(uTex,vUv); }`,
    splat: `precision highp float; varying vec2 vUv; uniform sampler2D uTarget; uniform float aspect, radius, cap; uniform vec3 color; uniform vec2 point;
      void main(){ vec2 p = vUv-point; p.x *= aspect; vec3 s = exp(-dot(p,p)/radius)*color; vec3 b = texture2D(uTarget,vUv).xyz; gl_FragColor = vec4(cap > 0. ? min(b+s, vec3(cap)) : b+s, 1.); }`,
    advect: `precision highp float; varying vec2 vUv; uniform sampler2D uVelocity, uSource; uniform vec2 texel, dyeTexel; uniform float dt, dissipation, lag;
      ${linear ? '' : 'vec4 bil(sampler2D s, vec2 uv, vec2 ts){ vec2 st=uv/ts-.5; vec2 i=floor(st), f=fract(st); vec4 a=texture2D(s,(i+vec2(.5,.5))*ts), b=texture2D(s,(i+vec2(1.5,.5))*ts), c=texture2D(s,(i+vec2(.5,1.5))*ts), d=texture2D(s,(i+vec2(1.5,1.5))*ts); return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }'}
      void main(){ ${linear ? 'vec2 v = texture2D(uVelocity,vUv).xy; vec4 r = texture2D(uSource,vUv - dt*v*texel); r.y = texture2D(uSource,vUv - dt*lag*v*texel).y;' : 'vec2 v = bil(uVelocity,vUv,texel).xy; vec4 r = bil(uSource,vUv - dt*v*texel,dyeTexel); r.y = bil(uSource,vUv - dt*lag*v*texel,dyeTexel).y;'}
        gl_FragColor = r/(1.+dissipation*dt); }`,
    // просвет гаснет неровно: где-то тьма возвращается быстрее, где-то медленнее — и это место плывёт
    regrow: `precision highp float; varying vec2 vUv; uniform sampler2D uTex, uNr; uniform float dt, time, aspect, rate; uniform vec2 dtx;
      void main(){
        // растекание: просвет расплывается в соседей, как чернила в воде — края сразу мягкие
        vec4 c0 = texture2D(uTex,vUv);
        vec4 nb = (texture2D(uTex,vUv+vec2(dtx.x,0.)) + texture2D(uTex,vUv-vec2(dtx.x,0.)) + texture2D(uTex,vUv+vec2(0.,dtx.y)) + texture2D(uTex,vUv-vec2(0.,dtx.y)))*.25;
        vec4 cd = c0 + (nb - c0)*min(1., dt*2.2);
        vec2 c = cd.xy; vec2 q = vUv*vec2(aspect,1.);
        vec4 nr = texture2D(uNr, vUv);
        float n = nr.x, m = nr.y;
        float k = rate*(.25 + 1.6*n*n), k2 = rate*1.35*(.3 + 1.5*m*m);
        c.x = max(0., c.x - dt*k*(.35 + c.x)); c.y = max(0., c.y - dt*k2*(.35 + c.y));
        float z = cd.z, o = nr.z;
        z = max(0., z - dt*rate*.15*(.3 + 1.5*o*o)*(.35 + z));
        gl_FragColor = vec4(c,z,1.); }`,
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
    // диск тянет жидкость за собой: касательная скорость вокруг центра (по часовой — как крутится пластинка)
    swirl: `precision highp float; varying vec2 vUv; uniform sampler2D uVelocity; uniform vec2 c, px; uniform float R, omega, k;
      void main(){ vec2 v = texture2D(uVelocity,vUv).xy; vec2 d = (vUv - c)/px; float r = length(d);
        vec2 t = r > .5 ? vec2(d.y, -d.x)/r : vec2(0.); float vt = omega*R*R/(r*r + R*R)*r;
        v += t*(vt - dot(v, t))*k; gl_FragColor = vec4(v, 0., 1.); }`,
    divergence: `precision mediump float; varying vec2 vUv, vL, vR, vT, vB; uniform sampler2D uVelocity;
      void main(){ float L=texture2D(uVelocity,vL).x, R=texture2D(uVelocity,vR).x, T=texture2D(uVelocity,vT).y, B=texture2D(uVelocity,vB).y; vec2 C=texture2D(uVelocity,vUv).xy;
        if(vL.x<0.) L=-C.x; if(vR.x>1.) R=-C.x; if(vT.y>1.) T=-C.y; if(vB.y<0.) B=-C.y; gl_FragColor = vec4(.5*(R-L+T-B),0.,0.,1.); }`,
    pressure: `precision mediump float; varying vec2 vUv, vL, vR, vT, vB; uniform sampler2D uPressure, uDivergence;
      void main(){ float L=texture2D(uPressure,vL).x, R=texture2D(uPressure,vR).x, T=texture2D(uPressure,vT).x, B=texture2D(uPressure,vB).x, d=texture2D(uDivergence,vUv).x; gl_FragColor = vec4((L+R+B+T-d)*.25,0.,0.,1.); }`,
    gradient: `precision mediump float; varying vec2 vUv, vL, vR, vT, vB; uniform sampler2D uPressure, uVelocity;
      void main(){ float L=texture2D(uPressure,vL).x, R=texture2D(uPressure,vR).x, T=texture2D(uPressure,vT).x, B=texture2D(uPressure,vB).x; vec2 v=texture2D(uVelocity,vUv).xy - vec2(R-L,T-B); gl_FragColor = vec4(v,0.,1.); }`,
    // показ: чёрная мгла, рваные клубящиеся края, едва заметная фактура дыма и зерно
    // показ: два слоя мглы (дальний — тусклее, раздвигается на меньший радиус и в своём ритме, ближний —
    // чёрный, с рваными клубящимися краями) и за ними — холодное мерцание неба слева сверху
    display: `precision highp float; varying vec2 vUv; uniform sampler2D uDye; uniform float time, aspect, opaque, lt; uniform vec2 res; uniform vec3 bgc; ${NOISE}
      ${LAYERS}
      void main(){
        vec2 q = vUv*vec2(aspect,1.);
        float aF, aB, d, d2; layers(q, aF, aB, d, d2);
        float front = .045*smoothstep(.25,.95,d) * (1.-aF*aF) + .012*d;
        // раздвинутая мгла сгребается к краям: у границы она плотнее и темнее, а не светлее —
        // видно, что тьму растолкали, а не налили поверх серого
        float rim = smoothstep(.0, .5, aF) * (1. - smoothstep(.5, 1., aF));
        front *= 1. - .35*rim;
        float back = .016 + .03*smoothstep(.25,.95,d2); // тёмный, но реже ближнего: сквозь него чуть видно фон
        // светлая тема: та же мгла — молочная бумажная дымка, прозрачнее, с еле заметной фактурой
        vec3 fF = mix(vec3(front), vec3(.972,.966,.952) - .045*d, lt);
        vec3 fB = mix(vec3(back), vec3(.935,.93,.918) - .035*d2, lt);
        aF *= mix(1., .58, lt); aB *= mix(1., .5, lt);
        // ближний поверх дальнего (премультиплицированно)
        vec3 C = fF*aF + fB*aB*(1.-aF);
        float A = aF + aB*(1.-aF);
        // небо: свет из левого верхнего угла, медленно мерцает; к правому нижнему — гуще тень
        vec2 sp = (vUv - vec2(.16,.9))*vec2(aspect*.8,1.);
        float sky = exp(-dot(sp,sp)*1.6);
        float shim = .78 + .22*(gnoise(vec3(q*.9, time*.11))*.6+.5) + .06*sin(time*.37);
        C += mix(vec3(.56,.65,.78)*(.025 + .2*sky), vec3(.035,.045,.07)*sky, lt)*shim*(1.-A);
        float vig = smoothstep(.2, 1.25, length((vUv - vec2(.16,.9))*vec2(aspect*.7,1.)));
        float shade = mix(.45, .09, lt)*vig*(1.-A);
        C += mix(vec3(0.), vec3(.32,.28,.24), lt)*shade;
        A += shade;
        // сам рисует и серый фон под собой: экран под мглой тёмный, и до первого кадра не мелькает серым
        gl_FragColor = opaque > .5 ? vec4(C + bgc*(1.-min(A,1.)), 1.) : vec4(C, A); }`,
    // где сейчас просвет (1) и где тьма (0) — маленькой картинкой для пыли
    // верхняя мгла — поверх текста: выползает с краёв (sides: лево, право, верх, низ), курсор её разгоняет (канал z)
    top: `precision highp float; varying vec2 vUv; uniform sampler2D uDye, uNt; uniform float time, aspect, creep, lt; uniform vec4 sides, col, gap;
      void main(){
        vec4 nt = texture2D(uNt, vUv);
        vec2 w = nt.xy*2.-1.;
        float d = nt.z;
        float far = 9.;
        float dist = min(min(mix(far, vUv.x, sides.x), mix(far, 1.-vUv.x, sides.y)), min(mix(far, (1.-vUv.y)*.8, sides.z), mix(far, vUv.y*.8, sides.w)));
        float b = nt.w;
        float depth = creep*(.55 + .9*b);
        float cover = 1. - smoothstep(depth - .16, depth + .03, dist + (d-.5)*.1);
        float c = texture2D(uDye, vUv + w*.012).z;
        float a = cover*(1. - smoothstep(.12, 1.2, c*(.78+.45*d)));
        // столбец текста бережём: на него можно зайти лишь чуть — справа и у верхнего и нижнего краёв экрана
        // (col — его края в долях экрана: лево, низ, право, верх; gap — сколько можно зайти: справа, сверху, снизу)
        if (col.z > col.x) {
          vec2 e = vec2(.012, .02);
          float inX = smoothstep(col.x - e.x, col.x + e.x, vUv.x) * (1. - smoothstep(col.z - gap.x - e.x, col.z - gap.x + e.x, vUv.x));
          float inY = smoothstep(gap.z - e.y, gap.z + e.y, vUv.y) * (1. - smoothstep(1. - gap.y - e.y, 1. - gap.y + e.y, vUv.y));
          a *= 1. - inX*inY;
        }
        float smoke = .04*smoothstep(.25,.95,d)*(1.-a*a) + .01*d;
        // в светлой теме над текстом — лёгкая молочная дымка, читать не мешает
        vec3 col = mix(vec3(smoke), vec3(.975,.97,.958) - .04*d, lt);
        a *= mix(1., .32, lt);
        gl_FragColor = vec4(col*a, a); }`,
    // где сейчас чисто (R: 1 — ни одного слоя мглы) и куда течёт (G,B: скорость) — маленькой картинкой
    // для пыли и пепла
    mask: `precision highp float; varying vec2 vUv; uniform sampler2D uDye, uVelocity; uniform float time, aspect, vmax; ${NOISE}
      ${LAYERS}
      void main(){
        vec2 q = vUv*vec2(aspect,1.);
        float aF, aB, d, d2; layers(q, aF, aB, d, d2);
        vec2 v = clamp(texture2D(uVelocity, vUv).xy / vmax, -1., 1.)*.5 + .5;
        gl_FragColor = vec4(1. - (aF + aB*(1.-aF)), v, 1.); }`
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
  let QS = 0.5, QD = 1; // доля разрешения холста и красок мглы: на слабых машинах уменьшается
  function sizes() {
    const ar = innerWidth / innerHeight, base = innerWidth < 700 ? 96 : 128, dbase = Math.round((innerWidth < 700 ? 256 : 384) * QD);
    simW = Math.round(ar >= 1 ? base * ar : base); simH = Math.round(ar >= 1 ? base : base / ar);
    dyeW = Math.round(ar >= 1 ? dbase * ar : dbase); dyeH = Math.round(ar >= 1 ? dbase : dbase / ar);
    vel = pair(simW, simH, fmtRG); pres = pair(simW, simH, fmtR); div = target(simW, simH, fmtR); curlT = target(simW, simH, fmtR);
    const old = dye; dye = pair(dyeW, dyeH, fmtRGBA);
    if (old) { use(P.copy); gl.uniform1i(P.copy.u.uTex, bind(0, old.a)); gl.uniform1f(P.copy.u.value, 1); blit(dye.a); }
    maskTarget();
    const s = QS;
    canvas.width = Math.max(1, Math.round(innerWidth * s)); canvas.height = Math.max(1, Math.round(innerHeight * s));
    noiseTargets(); noise(true);
  }
  // текстуры шума: 8 бит и всегда сглаженные (их растягивают на весь экран)
  function target8(w, h) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, fb, w, h };
  }
  let nzL = null, nzT = null, nzR = null, nzAge = 99;
  function noiseTargets() {
    [nzL, nzT, nzR].forEach(x => { if (x) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.fb); } });
    const w = Math.max(8, Math.round(canvas.width / 2)), h = Math.max(8, Math.round(canvas.height / 2));
    nzL = target8(w, h); nzT = target8(w, h); nzR = target8(Math.max(8, Math.round(w / 3)), Math.max(8, Math.round(h / 3)));
    nzAge = 99;
  }
  function noise(topToo) {
    gl.disable(gl.BLEND);
    use(P.noiz); gl.uniform1f(P.noiz.u.time, time); gl.uniform1f(P.noiz.u.aspect, innerWidth / innerHeight);
    const sw = SW.k > 0 || SW.a[0] || SW.a[1];
    gl.uniform1f(P.noiz.u.swR, sw ? SW.rq : 0); gl.uniform2f(P.noiz.u.swC, SW.cx * innerWidth / innerHeight, SW.cy);
    gl.uniform2f(P.noiz.u.swA, SW.a[0], SW.a[1]); gl.uniform1f(P.noiz.u.swW, SW.w);
    gl.uniform1f(P.noiz.u.mode, 0); blit(nzL);
    gl.uniform1f(P.noiz.u.swR, 0);
    if (topToo) { gl.uniform1f(P.noiz.u.mode, 1); blit(nzT); }
    gl.uniform1f(P.noiz.u.mode, 2); blit(nzR);
  }
  // маска для пыли: 8-битная (её можно читать на любом устройстве)
  let maskT = null, maskW = 0, maskH = 0, maskPx = null, maskAge = 99;
  function maskTarget() {
    if (maskT) { gl.deleteTexture(maskT.t); gl.deleteFramebuffer(maskT.fb); }
    const ar = innerWidth / innerHeight;
    maskW = ar >= 1 ? 64 : Math.max(16, Math.round(64 * ar)); maskH = ar >= 1 ? Math.max(16, Math.round(64 / ar)) : 64;
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, maskW, maskH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    maskT = { t, fb, w: maskW, h: maskH }; maskPx = new Uint8Array(maskW * maskH * 4);
  }
  function readMask() {
    gl.disable(gl.BLEND);
    use(P.mask); gl.uniform1i(P.mask.u.uDye, bind(0, dye.a)); gl.uniform2f(P.mask.u.dyeTx, dye.a.tx[0], dye.a.tx[1]); gl.uniform1i(P.mask.u.uVelocity, bind(1, vel.a)); gl.uniform1f(P.mask.u.vmax, VMAX); gl.uniform1i(P.mask.u.uNz, bind(2, nzL)); gl.uniform1f(P.mask.u.dens, densNow());
    gl.uniform1f(P.mask.u.time, time); gl.uniform1f(P.mask.u.aspect, innerWidth / innerHeight);
    blit(maskT);
    gl.readPixels(0, 0, maskW, maskH, gl.RGBA, gl.UNSIGNED_BYTE, maskPx);
  }
  // просвет в точке экрана: 0 — тьма, 1 — чисто; ch 1/2 — скорость потока (−1…1 от VMAX)
  const VMAX = 420;
  function maskAt(x, y, ch) {
    if (!maskPx) return ch ? 0.5 : 1;
    const fx = Math.max(0, Math.min(maskW - 1.001, x / innerWidth * maskW - 0.5)), fy = Math.max(0, Math.min(maskH - 1.001, (1 - y / innerHeight) * maskH - 0.5));
    const ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy, i = (iy * maskW + ix) * 4 + ch, j = i + maskW * 4;
    const a = maskPx[i] + (maskPx[i + 4] - maskPx[i]) * tx, b = maskPx[j] + (maskPx[j + 4] - maskPx[j]) * tx;
    return (a + (b - a) * ty) / 255;
  }
  const clearAt = (x, y) => maskAt(x, y, 0);
  // скорость потока в точке, пикселей за кадр (60 к/с); y — вниз, как на экране
  function flowAt(x, y) {
    // 8 бит не дают точного нуля — мелочь у середины считаем покоем
    const dz = k => { const d = maskAt(x, y, k) * 2 - 1; return Math.abs(d) < 0.012 ? 0 : d; };
    const u = dz(1) * VMAX, v = dz(2) * VMAX;
    return [u * innerWidth / simW / 60, -v * innerHeight / simH / 60];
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
  // ── Характер мглы (разметка сценария): текущие значения плавно догоняют цель ──
  // dens — густота, ret — скорость возврата, resist — упрямство к курсору, unrest — беспокойство,
  // top — верхний слой, dust — пыль, ash — хлопья. Всё по 1 — обычная мгла.
  // breath — дыхание (сама наползает и отступает), visc — вязкость (смыкается следом за курсором),
  // ebb — отлив (сама редеет, пока характер держится); tr — за сколько секунд мгла перетекает в характер
  const MDEF = { dens: 1, ret: 1, resist: 1, unrest: 1, top: 1, dust: 1, ash: 1, breath: 0, visc: 0, ebb: 0 };
  const M = Object.assign({}, MDEF), MT = Object.assign({}, M);
  let moodTau = 1.6, moodAt = performance.now();
  function moodStep(dt) {
    const k = 1 - Math.exp(-dt / moodTau);
    for (const key in M) M[key] += (MT[key] - M[key]) * k;
  }
  // густота с учётом дыхания и отлива
  function densNow() {
    const ebb = 1 - Math.min(0.6, M.ebb * (performance.now() - moodAt) / 1000 / 150);
    return M.dens * ebb * (1 + 0.32 * M.breath * Math.sin(time * 0.55));
  }
  function mood(p) {
    for (const key in M) MT[key] = p && p[key] != null ? +p[key] : MDEF[key];
    moodTau = p && p.tr != null ? Math.max(0.05, +p.tr / 2.5) : 1.6; moodAt = performance.now();
    lastInput = Math.max(lastInput, performance.now() - 200000); wake();
  }
  // ── Пластинка крутится — тьма закручивается следом ──
  // el — диск на экране альбома, пока играет песня; null — музыка стоит. Сила нарастает и спадает плавно.
  // Шум слоёв поворачивается вокруг диска двумя слоями (накопленный угол сбрасывается в слое, пока его не видно),
  // а жидкость получает касательную скорость — просветы тоже уплывают по кругу.
  const SW = { el: null, k: 0, cx: 0.5, cy: 0.5, rq: 0, rpx: 0, a: [0, 0], t: [0, 0.5], w: 0, om: 1.1, on: 0.3, per: 5 };
  function swStep(dt) {
    const el = SW.el, r = el && el.isConnected && !frozen ? el.getBoundingClientRect() : null;
    const tgt = r && r.width > 4 && r.bottom > 0 && r.top < innerHeight ? 1 : 0;
    if (tgt) { SW.cx = (r.left + r.width / 2) / innerWidth; SW.cy = 1 - (r.top + r.height / 2) / innerHeight; SW.rpx = r.width / 2; SW.rq = r.width / 2 / innerHeight * 1.7; }
    SW.k += (tgt - SW.k) * (1 - Math.exp(-dt / (tgt ? 1.1 : 1.0)));
    if (!tgt && SW.k < 0.02) SW.k = 0;
    if (!SW.k && !SW.a[0] && !SW.a[1]) return false;
    for (let i = 0; i < 2; i++) {
      const t = (SW.t[i] + dt / SW.per) % 1;
      if (t < SW.t[i]) SW.a[i] = 0; // слой сброшен в миг, когда его вес — ноль
      SW.t[i] = t; SW.a[i] += SW.on * SW.k * dt;
    }
    SW.w = 1 - Math.abs(2 * SW.t[0] - 1);
    return true;
  }
  function swirl(el) { SW.el = el || null; if (el) { lastInput = performance.now(); wake(); } }
  const CFG = { curl: 18, pressureIters: 18, velDiss: 0.35, dyeDiss: 0.0, wind: 1.6, regrow: 0.0125 };
  let time = 0;
  function step(dt) {
    const ar = innerWidth / innerHeight;
    gl.disable(gl.BLEND);
    // ветер
    use(P.wind); tex(P.wind, vel.a); gl.uniform1i(P.wind.u.uVelocity, bind(0, vel.a)); gl.uniform1f(P.wind.u.dt, dt); gl.uniform1f(P.wind.u.time, time); gl.uniform1f(P.wind.u.aspect, ar); gl.uniform1f(P.wind.u.amp, CFG.wind * M.unrest);
    blit(vel.b); vel.swap();
    // пластинка крутится — жидкость вокруг неё тянется следом
    if (SW.k > 0.001) {
      use(P.swirl); gl.uniform1i(P.swirl.u.uVelocity, bind(0, vel.a)); gl.uniform2f(P.swirl.u.c, SW.cx, SW.cy); gl.uniform2f(P.swirl.u.px, vel.a.tx[0], vel.a.tx[1]);
      gl.uniform1f(P.swirl.u.R, SW.rpx * simH / innerHeight); gl.uniform1f(P.swirl.u.omega, SW.om * SW.k); gl.uniform1f(P.swirl.u.k, Math.min(1, dt * 1.2));
      blit(vel.b); vel.swap();
    }
    // вихри
    use(P.curl); tex(P.curl, vel.a); gl.uniform1i(P.curl.u.uVelocity, bind(0, vel.a)); blit(curlT);
    use(P.vorticity); tex(P.vorticity, vel.a); gl.uniform1i(P.vorticity.u.uVelocity, bind(0, vel.a)); gl.uniform1i(P.vorticity.u.uCurl, bind(1, curlT)); gl.uniform1f(P.vorticity.u.curl, CFG.curl * Math.sqrt(M.unrest)); gl.uniform1f(P.vorticity.u.dt, dt);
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
    gl.uniform1i(P.advect.u.uVelocity, bind(0, vel.a)); gl.uniform1i(P.advect.u.uSource, bind(0, vel.a)); gl.uniform1f(P.advect.u.dt, dt); gl.uniform1f(P.advect.u.dissipation, CFG.velDiss * (1 + 4 * M.visc)); gl.uniform1f(P.advect.u.lag, 1);
    blit(vel.b); vel.swap();
    gl.uniform2f(P.advect.u.dyeTexel, dye.a.tx[0], dye.a.tx[1]);
    gl.uniform1i(P.advect.u.uVelocity, bind(0, vel.a)); gl.uniform1i(P.advect.u.uSource, bind(1, dye.a)); gl.uniform1f(P.advect.u.dissipation, CFG.dyeDiss); gl.uniform1f(P.advect.u.lag, 0.55);
    blit(dye.b); dye.swap();
    // тьма возвращается
    use(P.regrow); gl.uniform1i(P.regrow.u.uTex, bind(0, dye.a)); gl.uniform1f(P.regrow.u.dt, dt); gl.uniform1f(P.regrow.u.time, time); gl.uniform1f(P.regrow.u.aspect, ar); gl.uniform1f(P.regrow.u.rate, CFG.regrow * M.ret * (1 + 5 * M.visc)); gl.uniform1i(P.regrow.u.uNr, bind(1, nzR)); gl.uniform2f(P.regrow.u.dtx, dye.a.tx[0] * 1.2, dye.a.tx[1] * 1.2);
    blit(dye.b); dye.swap();
  }
  function splat(x, y, dx, dy, amount, r) {
    const ar = innerWidth / innerHeight;
    use(P.splat); gl.uniform1f(P.splat.u.aspect, ar); gl.uniform2f(P.splat.u.point, x, y);
    gl.uniform1f(P.splat.u.radius, r / 100 * (ar > 1 ? ar : 1));
    gl.uniform1i(P.splat.u.uTarget, bind(0, vel.a)); gl.uniform3f(P.splat.u.color, dx, dy, 0); gl.uniform1f(P.splat.u.cap, 0); blit(vel.b); vel.swap();
    gl.uniform1f(P.splat.u.radius, r * 1.7 / 100 * (ar > 1 ? ar : 1));
    gl.uniform1i(P.splat.u.uTarget, bind(0, dye.a)); gl.uniform3f(P.splat.u.color, amount * 0.75 / M.resist, 0, amount * 0.75 / M.resist); gl.uniform1f(P.splat.u.cap, 1.4); blit(dye.b); dye.swap();
  }
  // Дальний слой — глубже в пространстве: курсор задевает его позже, неровно и урывками. Чем быстрее
  // движение, тем реже и слабее зацепы (рука «проскакивает» сквозь толщу); медленно — цепляет почти сплошь.
  // Мазки сбиты в сторону от пути и разного размера, поэтому след дальнего слоя не повторяет ближний.
  function splatBack(x, y, amount, r) {
    const ar = innerWidth / innerHeight;
    use(P.splat); gl.uniform1f(P.splat.u.aspect, ar); gl.uniform2f(P.splat.u.point, x, y);
    gl.uniform1f(P.splat.u.radius, r / 100 * (ar > 1 ? ar : 1));
    gl.uniform1i(P.splat.u.uTarget, bind(0, dye.a)); gl.uniform3f(P.splat.u.color, 0, amount / M.resist, 0); gl.uniform1f(P.splat.u.cap, 1.4); blit(dye.b); dye.swap();
  }
  let back = [];
  function queueBack(x0, y0, x1, y1, sp, amt, r) {
    const n = Math.max(1, Math.round(Math.min(12, sp / 14)));
    const keep = Math.max(0.12, Math.min(1, 1.15 - sp / 70)); // доля зацепов: медленно — почти все, быстро — редкие
    const now = performance.now();
    const len = Math.hypot((x1 - x0) * innerWidth, (y1 - y0) * innerHeight) || 1;
    const nx = -(y1 - y0) * innerHeight / len, ny = (x1 - x0) * innerWidth / len; // поперёк пути
    for (let i = 1; i <= n; i++) {
      if (Math.random() > keep) continue;
      const t = i / n, off = (Math.random() - 0.5) * 0.06;
      back.push({
        at: now + 90 + Math.random() * 260 + sp * 1.5, // глубже — позже
        x: x0 + (x1 - x0) * t + nx * off / innerWidth * innerHeight, y: y0 + (y1 - y0) * t + ny * off,
        a: amt * keep * (0.45 + Math.random() * 0.75), r: r * (0.25 + Math.random() * 0.45)
      });
    }
  }
  function flushBack(now) {
    if (!back.length) return;
    const due = back.filter(b => b.at <= now);
    if (!due.length) return;
    back = back.filter(b => b.at > now);
    due.forEach(b => splatBack(b.x, b.y, b.a, b.r));
  }
  // ── Верхняя мгла ──
  // Сперва её нет. Через несколько секунд на сайте она начинает выползать с одной-двух сторон экрана
  // (каждый раз своих) — медленно, языками; дальше дышит у края. Курсор разгоняет её так же, как нижнюю.
  // Рисуется в той же жидкости и копируется на свой холст поверх текста (под кнопками и панелями).
  const top = document.createElement('canvas');
  top.id = 'mgla-top'; top.setAttribute('aria-hidden', 'true');
  if (typeof TOP_ON === 'undefined' || !TOP_ON) top.style.display = 'none';
  const tctx = top.getContext('2d');
  const SIDE_SETS = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 0, 1], [0, 0, 1, 0], [1, 0, 0, 1], [0, 1, 0, 1], [1, 0, 1, 0], [1, 1, 0, 0], [0, 1, 1, 0]];
  const sides = SIDE_SETS[Math.floor(Math.random() * SIDE_SETS.length)];
  // глубина — в долях ширины (с боков) или высоты (сверху, снизу): заходит до текста
  const DEPTH = 0.4 + Math.random() * 0.12; let T0 = performance.now(); const WAIT = 6000 + Math.random() * 4000;
  let topOn = false, COL = null, colAge = 0;
  // где на экране столбец текста — его верхняя тьма почти не трогает
  const COL_SEL = { body: '#scene-container .scene-page.current .scene-inner', music: '#music .mu-view > article', 'works-screen': '#works-screen .ws-list', 'title-screen': '#title-screen .title-block' };
  function column() {
    const key = !curHost ? '' : curHost === document.body ? 'body' : curHost.id;
    const el = COL_SEL[key] && document.querySelector(COL_SEL[key]);
    if (!el) return [0, 0, 0, 0];
    const r = el.getBoundingClientRect();
    if (!r.width) return [0, 0, 0, 0];
    return [Math.max(0, r.left - 12) / innerWidth, 0, Math.min(innerWidth, r.right + 12) / innerWidth, 1];
  }
  // верхний слой тьмы (поверх текста и интерфейса) выключен по просьбе автора: глубина всегда 0,
  // слой не рисуется и не копируется; включить — вернуть TOP_ON = true
  if (!TOP_ON) top.style.display = 'none';
  function creepNow(now) {
    if (!TOP_ON) return 0;
    const t = (now - pausedTotal - (frozen ? now - frozenAt : 0) - T0 - WAIT) / 1000;
    if (t <= 0) return 0;
    // очень медленно: заметно — через несколько минут, почти вся глубина — минут через пятнадцать
    return DEPTH * (1 - Math.exp(-t / 450)) * (1 + 0.05 * Math.sin(t * 0.015));
  }
  function render() {
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height);
    const cr = creepNow(performance.now());
    if (++nzAge >= 2) {
      nzAge = 0; noise(cr > 0.002);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height);
    }
    if (cr > 0.002 && top.parentNode) {
      // сначала верхний слой — в общий холст, оттуда копией на свой; потом нижние поверх него же
      if (top.width !== canvas.width || top.height !== canvas.height) { top.width = canvas.width; top.height = canvas.height; }
      gl.clear(gl.COLOR_BUFFER_BIT);
      use(P.top); gl.uniform1i(P.top.u.uDye, bind(0, dye.a)); gl.uniform1f(P.top.u.time, time); gl.uniform1f(P.top.u.aspect, innerWidth / innerHeight);
      gl.uniform1f(P.top.u.creep, Math.min(0.7, cr * M.top)); gl.uniform1i(P.top.u.uNt, bind(2, nzT)); gl.uniform1f(P.top.u.lt, LT);
      if (++colAge >= 10 || !COL) { colAge = 0; COL = column(); }
      gl.uniform4f(P.top.u.col, COL[0], COL[1], COL[2], COL[3]);
      gl.uniform4f(P.top.u.gap, 48 / innerWidth, 0.07, 0.07, 0); gl.uniform4f(P.top.u.sides, sides[0], sides[1], sides[2], sides[3]);
      blit(null);
      tctx.clearRect(0, 0, top.width, top.height);
      tctx.drawImage(canvas, 0, 0);
      topOn = true;
    } else if (topOn) { tctx.clearRect(0, 0, top.width, top.height); topOn = false; }
    use(P.display); gl.uniform1i(P.display.u.uDye, bind(0, dye.a)); gl.uniform1f(P.display.u.time, time); gl.uniform1f(P.display.u.aspect, innerWidth / innerHeight);
    gl.uniform2f(P.display.u.res, canvas.width, canvas.height); gl.uniform2f(P.display.u.dyeTx, dye.a.tx[0], dye.a.tx[1]);
    // у музыки под мглой своя картинка альбома (.mu-bg) — там мгла прозрачная
    gl.uniform1f(P.display.u.opaque, curHost && curHost.id === 'music' ? 0 : 1); gl.uniform1f(P.display.u.lt, LT); gl.uniform1f(P.display.u.dens, densNow()); gl.uniform1i(P.display.u.uNz, bind(2, nzL)); gl.uniform3f(P.display.u.bgc, BG[0], BG[1], BG[2]);
    gl.clear(gl.COLOR_BUFFER_BIT);
    blit(null);
  }

  // ── Курсор и касания ──
  // Курсор не мажет сам: за ним плавно идёт «кисть» и кладёт мазки каждый кадр по своему пути.
  // Так след не зависит от того, как часто и пачками приходят события мыши, — без рывков.
  let px = null, py = null, tx = null, ty = null, pending = [], lastInput = 0;
  function lift() { px = py = tx = ty = null; }
  function move(x, y) {
    if (frozen) return;
    tx = x / innerWidth; ty = 1 - y / innerHeight;
    if (px == null) { px = tx; py = ty; }
    lastInput = performance.now(); wake();
  }
  function brush(dt) {
    if (px == null || tx == null) return;
    const k = 1 - Math.exp(-dt / 0.05);
    const nx = px + (tx - px) * k, ny = py + (ty - py) * k;
    const dx = nx - px, dy = ny - py, sp = Math.hypot(dx * innerWidth, dy * innerHeight);
    if (sp > 0.25) {
      // по пути — частые мазки, чтобы след был сплошным; толчок мягкий, просвет — под самим курсором
      const f = Math.min(2, dt * 60), n = Math.min(12, Math.ceil(sp / 10)), amt = Math.min(0.9, 0.18 * f + sp / 90) / Math.sqrt(n);
      const rr = innerWidth < 700 ? 0.42 : 0.26;
      for (let i = 1; i <= n; i++) pending.push([px + dx * i / n, py + dy * i / n, dx * 1100 / n, dy * 1100 / n, amt, rr]);
      queueBack(px, py, nx, ny, sp, Math.min(0.9, 0.18 * f + sp / 90) * 0.85, rr);
      lastInput = performance.now();
    }
    px = nx; py = ny;
  }
  addEventListener('pointermove', e => { if (e.pointerType === 'touch' && !e.isPrimary) return; move(e.clientX, e.clientY); }, { passive: true });
  addEventListener('pointerdown', e => { lift(); move(e.clientX, e.clientY); }, { passive: true });
  document.addEventListener('pointerleave', () => { lift(); });

  // ── Пыль ──
  // Мелкие резкие пылинки видны только в просветах — там, где курсор разогнал тьму; крупные размытые
  // пятна не в фокусе плавают везде, едва заметно. На экране выбора проекта пылинки ярче в луче
  // проектора. Ближние уходят за курсором сильнее (глубина). Свой холст поверх мглы, под текстом.
  const world = document.createElement('div');
  world.id = 'mgla-world'; world.setAttribute('aria-hidden', 'true');
  const dust = document.createElement('canvas');
  dust.id = 'mgla-dust'; dust.setAttribute('aria-hidden', 'true');
  const dctx = dust.getContext('2d');
  const sprite = (r, soft) => {
    const c = document.createElement('canvas'), s2 = Math.ceil(r * 2 + 2);
    c.width = c.height = s2;
    const g = c.getContext('2d'), gr = g.createRadialGradient(s2 / 2, s2 / 2, 0, s2 / 2, s2 / 2, r);
    if (soft) { gr.addColorStop(0, 'rgba(255,236,200,0.45)'); gr.addColorStop(0.7, 'rgba(255,230,190,0.32)'); gr.addColorStop(0.88, 'rgba(255,232,196,0.42)'); gr.addColorStop(1, 'rgba(255,230,190,0)'); }
    else { gr.addColorStop(0, 'rgba(255,248,232,1)'); gr.addColorStop(0.45, 'rgba(255,240,215,0.75)'); gr.addColorStop(1, 'rgba(255,235,200,0)'); }
    g.fillStyle = gr; g.fillRect(0, 0, s2, s2);
    return c;
  };
  const SPR = { dot: sprite(3, false), bok: sprite(48, true) };
  // в светлой теме пыль — тёмные крупинки на бумаге
  const spriteInk = (r, soft) => {
    const c = document.createElement('canvas'), s2 = Math.ceil(r * 2 + 2);
    c.width = c.height = s2;
    const g = c.getContext('2d'), gr = g.createRadialGradient(s2 / 2, s2 / 2, 0, s2 / 2, s2 / 2, r);
    if (soft) { gr.addColorStop(0, 'rgba(70,60,50,0.35)'); gr.addColorStop(0.8, 'rgba(70,60,50,0.22)'); gr.addColorStop(1, 'rgba(70,60,50,0)'); }
    else { gr.addColorStop(0, 'rgba(40,34,28,0.9)'); gr.addColorStop(0.5, 'rgba(40,34,28,0.5)'); gr.addColorStop(1, 'rgba(40,34,28,0)'); }
    g.fillStyle = gr; g.fillRect(0, 0, s2, s2);
    return c;
  };
  const INK = { dot: spriteInk(3, false), bok: spriteInk(48, true) };
  let parts = [], ash = [], dW = 0, dH = 0, ddpr = 1;
  const PM = { x: 0, y: 0, tx: 0, ty: 0 };
  function dustSize() {
    ddpr = Math.min(devicePixelRatio || 1, 1.5);
    dW = innerWidth; dH = innerHeight;
    dust.width = Math.round(dW * ddpr); dust.height = Math.round(dH * ddpr);
    const n = Math.round(Math.min(110, dW * dH / 15000));
    const rnd = (a, b) => a + Math.random() * (b - a);
    parts = [];
    for (let i = 0; i < n; i++) parts.push({ x: Math.random() * dW, y: Math.random() * dH, z: rnd(0.25, 1), r: rnd(0.6, 1.6), vx: rnd(-0.14, 0.14), vy: rnd(-0.12, 0.05), tw: Math.random() * 6.28, bok: false });
    // обрывки мглы: чёрные клочья — от крошек до крупных лохмотьев (размер с тяжёлым хвостом);
    // плывут по тому же потоку, курсор их расталкивает; крупные тяжелее и ленивее
    ash = [];
    for (let i = 0; i < Math.round(Math.min(70, dW * dH / 20000)); i++) {
      const u = Math.random(), r = 1 + 17 * u * u * u;
      const k = 7 + Math.round(Math.random() * 5), shape = [];
      for (let j = 0; j < k; j++) shape.push(0.55 + Math.random() * 0.6 - (r > 6 && Math.random() < 0.3 ? 0.35 : 0)); // рваный край
      ash.push({ x: Math.random() * dW, y: Math.random() * dH, vx: 0, vy: 0, r, shape, stretch: 0.5 + Math.random() * 0.6, rot: Math.random() * 6.28, spin: rnd(-0.025, 0.025), ph: Math.random() * 6.28, sink: rnd(0.03, 0.14) / Math.sqrt(r) });
    }
    for (let i = 0; i < Math.round(n / 7); i++) parts.push({ x: Math.random() * dW, y: Math.random() * dH, z: rnd(1.3, 2.6), r: rnd(8, 34), vx: rnd(-0.08, 0.08), vy: rnd(-0.06, 0.03), tw: Math.random() * 6.28, bok: true });
  }
  function drawDust(ts, dt) {
    PM.x += (PM.tx - PM.x) * Math.min(1, 0.06 * dt); PM.y += (PM.ty - PM.y) * Math.min(1, 0.06 * dt);
    dctx.setTransform(ddpr, 0, 0, ddpr, 0, 0);
    dctx.clearRect(0, 0, dW, dH);
    dctx.globalCompositeOperation = LT ? 'source-over' : 'lighter';
    const S = LT ? INK : SPR, dk = (LT ? 0.45 : 1) * M.dust;
    const beamOn = curHost && curHost.id === 'works-screen', mid = dH / 2, beam = dH * 0.36;
    for (const p of parts) {
      const sp = p.bok ? 0.6 : 1;
      p.x += (p.vx + Math.sin(ts / 2400 + p.tw) * 0.05) * dt * sp;
      p.y += (p.vy + Math.cos(ts / 3100 + p.tw) * 0.04) * dt * sp;
      if (p.x < -50) p.x += dW + 100; else if (p.x > dW + 50) p.x -= dW + 100;
      if (p.y < -50) p.y += dH + 100; else if (p.y > dH + 50) p.y -= dH + 100;
      const x = p.x - PM.x * 28 * p.z, y = p.y - PM.y * 20 * p.z;
      const inBeam = beamOn ? Math.exp(-((y - mid) * (y - mid)) / (2 * beam * beam)) : 0.45;
      if (p.bok) {
        // крупная — везде, втрое прозрачнее, чем была на экране выбора
        dctx.globalAlpha = (0.05 + 0.11 * inBeam) * (0.75 + 0.25 * Math.sin(ts / 1700 + p.tw)) / 3 * dk;
        dctx.drawImage(S.bok, x - p.r, y - p.r, p.r * 2, p.r * 2);
      } else {
        if (x < -4 || y < -4 || x > dW + 4 || y > dH + 4) continue;
        const a = (0.1 + 0.8 * inBeam) * (0.55 + 0.45 * Math.sin(ts / 520 + p.tw * 3)) * p.z * clearAt(x, y);
        if (a < 0.03) continue;
        dctx.globalAlpha = a * dk; const sz = p.r * 2.4;
        dctx.drawImage(S.dot, x - sz / 2, y - sz / 2, sz, sz);
      }
    }
    dctx.globalCompositeOperation = 'source-over';
    drawAsh(ts, dt);
    dctx.globalAlpha = 1;
  }
  function blob(p, sc) {
    const k = p.shape.length;
    dctx.beginPath();
    for (let j = 0; j <= k; j++) {
      const ang = j / k * 6.2832, rr = p.r * sc * p.shape[j % k];
      const x = Math.cos(ang) * rr, y = Math.sin(ang) * rr * p.stretch;
      if (j === 0) dctx.moveTo(x, y); else { const a0 = (j - 0.5) / k * 6.2832, rm = p.r * sc * (p.shape[j - 1] + p.shape[j % k]) * 0.5; dctx.quadraticCurveTo(Math.cos(a0) * rm * 1.05, Math.sin(a0) * rm * 1.05 * p.stretch, x, y); }
    }
    dctx.fill();
  }
  function drawAsh(ts, dt) {
    dctx.fillStyle = LT ? '#3a332c' : '#040405';
    const ak = (LT ? 0.42 : 1) * M.ash;
    for (const p of ash) {
      const [u, v] = flowAt(p.x, p.y);
      // инерция в воде: скорость клочка догоняет поток — толчок, потом вязкое затухание; крупный ленивее
      const k = Math.min(1, 0.05 / Math.sqrt(p.r) * 1.6 * dt);
      p.vx += (u + Math.sin(ts / 1300 + p.ph) * 0.12 - p.vx) * k;
      p.vy += (v + p.sink + Math.cos(ts / 1700 + p.ph) * 0.06 - p.vy) * k;
      p.x += p.vx * dt; p.y += p.vy * dt;
      // кувыркается — тем быстрее, чем быстрее несёт
      p.rot += (p.spin + (Math.abs(p.vx) + Math.abs(p.vy)) * 0.015 * Math.sign(p.spin || 1) / Math.sqrt(p.r)) * dt;
      const m = p.r * 1.4 + 10;
      if (p.x < -m) p.x += dW + 2 * m; else if (p.x > dW + m) p.x -= dW + 2 * m;
      if (p.y > dH + m) { p.y = -m; p.x = Math.random() * dW; p.vx = p.vy = 0; } else if (p.y < -m - 20) p.y += dH + 2 * m;
      const vis = clearAt(p.x, p.y);
      if (vis < 0.06) continue;
      const turn = 0.35 + 0.65 * Math.abs(Math.sin(p.rot));
      dctx.save();
      dctx.translate(p.x, p.y); dctx.rotate(p.rot * 0.6); dctx.scale(1, turn);
      // мягкий край у крупных — второй, чуть больший и прозрачный контур
      if (p.r > 4) { dctx.globalAlpha = 0.3 * vis * ak; blob(p, 1.25); }
      dctx.globalAlpha = Math.min(1, 0.85 * Math.pow(vis, 1.3)) * ak;
      blob(p, 1);
      dctx.restore();
    }
  }
  addEventListener('pointermove', e => { if (e.pointerType === 'touch') return; PM.tx = e.clientX / innerWidth * 2 - 1; PM.ty = e.clientY / innerHeight * 2 - 1; }, { passive: true });
  document.addEventListener('pointerleave', () => { PM.tx = 0; PM.ty = 0; });

  // ── Где лежит слой: под содержимым верхнего экрана ──
  const SCREENS = ['#works-screen', '#music', '#title-screen'];
  const shown = el => { if (!el || el.hidden) return false; const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0.01; };
  function host() {
    const b = document.getElementById('board'); if (b && shown(b)) return null; // на доске мгла мешала бы работать
    for (const s of SCREENS) { const el = document.querySelector(s); if (shown(el)) return el; }
    return document.body;
  }
  let on = false, curHost = null;
  // цвет фона сайта (серый), который мгла рисует под собой
  let BG = [0.08, 0.08, 0.09];
  let LT = 0; // светлая тема
  function readBg() {
    LT = document.documentElement.dataset.theme === 'light' ? 1 : 0;
    const d = document.createElement('div'); d.style.cssText = 'position:absolute;width:0;height:0;background:var(--bg)'; document.body.appendChild(d);
    const m = getComputedStyle(d).backgroundColor.match(/[\d.]+/g); d.remove();
    if (m && m.length >= 3) BG = [m[0] / 255, m[1] / 255, m[2] / 255];
  }
  function place() {
    const h = host();
    // остановленная мгла переехала на другой экран — перерисовать её там тем же кадром
    if (frozen && h && h !== curHost) requestAnimationFrame(still);
    curHost = h;
    document.documentElement.classList.toggle('mgla-on', !!h);
    if (!h) { if (canvas.parentNode) canvas.remove(); if (dust.parentNode) dust.remove(); if (top.parentNode) top.remove(); if (world.parentNode) world.remove(); on = false; return; }
    // у музыки свой фон (.mu-bg) — мгла ложится сразу над ним, под страницей альбома
    const bgEl = h.querySelector(':scope > .mu-bg');
    // переставляем только при смене экрана: лишние перестановки сбивали бы выделение и курсор в тексте
    if (bgEl) { if (canvas.parentNode !== h || !(bgEl.compareDocumentPosition(canvas) & Node.DOCUMENT_POSITION_FOLLOWING)) bgEl.after(canvas); canvas.style.zIndex = '0'; }
    else { if (canvas.parentNode !== h) h.appendChild(canvas); canvas.style.zIndex = '-1'; }
    if (dust.parentNode !== h || canvas.nextSibling !== dust) canvas.after(dust);
    dust.style.zIndex = canvas.style.zIndex;
    if (world.parentNode !== h || dust.nextSibling !== world) dust.after(world);
    world.style.zIndex = canvas.style.zIndex;
    // верхняя — последним ребёнком того же экрана: поверх его текста; на страницах сценария — под кнопками,
    // закладкой и панелями (у них z от 30)
    if (top.parentNode !== h || h.lastElementChild !== top) h.appendChild(top);
    top.style.zIndex = h === document.body ? '29' : '50';
    if (!on) { on = true; if (frozen) requestAnimationFrame(still); else wake(); }
  }

  // ── «Остановить мглу» ──
  // Кнопка в верхнем блоке замораживает мглу как есть: жидкость, пыль, обрывки и верхняя тьма стоят,
  // курсор их не трогает, видеокарта отдыхает. Отжата — всё живёт дальше с того же места.
  const FROZE_KEY = 'np-mgla-frozen';
  let frozen = false, frozenAt = 0, pausedTotal = 0, frozenTs = 0;
  try { frozen = localStorage.getItem(FROZE_KEY) === '1'; } catch (e) {}
  if (frozen) frozenAt = performance.now();
  const fbtn = document.getElementById('mgla-btn');
  function syncBtn() {
    if (!fbtn) return;
    fbtn.setAttribute('aria-pressed', String(frozen));
    fbtn.setAttribute('aria-label', frozen ? 'оживить мглу' : 'остановить мглу');
    fbtn.dataset.tip = frozen ? 'оживить мглу' : 'остановить мглу';
  }
  function setFrozen(f) {
    if (f === frozen) return;
    const now = performance.now();
    if (f) frozenAt = now; else { pausedTotal += now - frozenAt; lift(); }
    frozen = f;
    try { localStorage.setItem(FROZE_KEY, f ? '1' : '0'); } catch (e) {}
    syncBtn();
    if (!f) wake();
  }
  if (fbtn) fbtn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); setFrozen(!frozen); });
  syncBtn();
  document.documentElement.classList.add('mgla-ok');
  // остановленная мгла: один кадр на месте (после смены экрана, размера, темы) — без движения
  function still() {
    if (!on) return;
    render();
    drawDust(frozenTs || performance.now(), 0);
  }

  // ── Цикл ──
  let warpK = 1, warpStart = 0, warpEnd = 0;
  // k — во сколько раз быстрее в пике, ms — длительность всего горба
  // разгон 0,3 с, держится, пока идут новые вызовы, спад 0,5 с; новый вызов во время ускорения его продлевает, а не начинает заново
  function warp(k, ms) { const now = performance.now(); warpK = Math.max(1, Math.min(4, k)); if (now >= warpEnd) warpStart = now; warpEnd = now + ms; lastInput = now; wake(); }
  let raf = 0, last = 0, placeAge = 0, skip = false, perfN = 0, perfSum = 0;
  function wake() { if (!raf && on && !document.hidden && !frozen) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  function frame(now) {
    raf = 0;
    if (!on || document.hidden) return; // слой снят (доска) — не считаем впустую
    if (frozen) { frozenTs = now; return; }
    // никто не трогает — тьма движется медленно, и 30 кадров в секунду глазу не отличить от 60
    const idle = now - lastInput > 4000 && !pending.length && !back.length;
    if (idle) { skip = !skip; if (skip) { raf = requestAnimationFrame(frame); return; } } else skip = false;
    // слабая машина: если под мышью кадры заметно дольше 30 мс — считаем мглу в меньшем разрешении
    if (!idle && last) {
      perfSum += now - last; perfN++;
      if (perfN >= 90) {
        if (perfSum / perfN > 28 && QS > 0.36) { QS = 0.36; QD = 0.72; sizes(); }
        perfN = 0; perfSum = 0;
      }
    }
    // реальное время кадра (до 0,1 с): на медленной машине жидкость идёт с той же скоростью, только меньшим числом кадров
    const dt0 = Math.min(0.1, (now - last) / 1000); last = now;
    // ускорение времени (камера едет к строке песни): плавный горб — разгон и возврат к обычному ходу
    let wk = 1;
    if (now < warpEnd) { const up = Math.min(1, (now - warpStart) / 300), dn = Math.min(1, (warpEnd - now) / 500), s = Math.min(up, dn); wk = 1 + (warpK - 1) * s * s * (3 - 2 * s); }
    const dt = dt0 * wk;
    time += dt * (0.55 + 0.45 * M.unrest);
    moodStep(dt0);
    const swOn = swStep(dt0);
    // жидкость считаем, пока есть движение; давно никто не трогал — тьма просто дышит
    const busy = now - lastInput < 240000 || pending.length || back.length || swOn; // медленный возврат тьмы должен успеть дойти до конца
    brush(dt);
    while (pending.length) splat(...pending.shift());
    flushBack(now);
    if (busy) { const n = Math.min(6, Math.ceil(dt / 0.034)); for (let i = 0; i < n; i++) step(dt / n); } // большой шаг жидкость не держит — дробим
    // экран сменился — мгла переезжает в тот же кадр, а не через полсекунды
    if (++placeAge >= 2) { placeAge = 0; place(); if (!on) return; }
    render();
    // маску для пыли — через кадр: глаз не заметит, а видеокарте легче
    if (++maskAge >= 5) { maskAge = 0; readMask(); } // чтение с видеокарты останавливает её конвейер — реже
    drawDust(now, dt * 60, wk);
    frozenTs = now;
    raf = requestAnimationFrame(frame);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  addEventListener('resize', () => { sizes(); dustSize(); render(); if (frozen) still(); });
  dustSize();
  sizes();
  readBg();
  place();
  render();
  setInterval(place, 400);
  new MutationObserver(() => { readBg(); place(); if (frozen) still(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  // предмет в мгле раздвигает её на ходу: x, y — точка экрана, vx, vy — пикселей за кадр, r — радиус в пикселях
  function stir(x, y, vx, vy, amt, rpx) {
    if (frozen || !on) return;
    const nx = x / innerWidth, ny = 1 - y / innerHeight;
    const k = (rpx || 30) / innerHeight, r = Math.max(0.01, k * k * 100); // радиус мазка в тех же единицах, что у курсора
    pending.push([nx, ny, vx / innerWidth * 60 * 18, -vy / innerHeight * 60 * 18, amt, r]);
    lastInput = performance.now(); wake();
  }
  window.NPMgla = { clock: () => time, warp, swirl, swirlNow: () => ({ k: SW.k, a: SW.a.slice() }), place, mood, moodNow: () => Object.assign({}, M), skip: ms => { T0 -= ms; }, flow: (x, y) => flowAt(x, y), stir, world: () => (world.parentNode ? world : null), frozen: () => frozen, clear: (x, y) => clearAt(x, y) }; // skip — перемотать верхнюю тьму (для проверки)
})();
