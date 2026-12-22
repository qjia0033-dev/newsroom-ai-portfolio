/* 江倩 · 2.5D character rig
   One WebGL renderer for every plate. Each plate is a 3D-rendered key visual plus two painted
   weight maps (see v2/rig/rig.json). Motion is computed per pixel as an inverse warp:
   body sway → device/arm → head (neck pivot) → hair & cloth → breath → eyelids/iris → props.
   The product UI is mapped onto the device screen by homography inside the same pass, so it
   follows the hand, keeps the screen's own shading and is occluded exactly like the glass. */
(function () {
  'use strict';
  const W = 1672, H = 941;

  /* ---------- math ---------- */
  function homography(src, dst) { // 4 pts → 3x3 (row-major) mapping src → dst
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [u, v] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    const n = 8;
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
      for (let r = c + 1; r < n; r++) { const f = A[r][c] / A[c][c]; for (let k = c; k < n; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; }
    }
    const h = new Array(8);
    for (let r = n - 1; r >= 0; r--) { let s = b[r]; for (let k = r + 1; k < n; k++) s -= A[r][k] * h[k]; h[r] = s / A[r][r]; }
    return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
  }
  function applyH(m, x, y) { const w = m[6] * x + m[7] * y + m[8]; return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w]; }
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = t => t * t * (3 - 2 * t);

  /* critically damped / under-damped spring */
  class Spring {
    constructor(v = 0, w = 8, z = 1) { this.v = v; this.t = v; this.vel = 0; this.w = w; this.z = z; }
    step(dt) { const n = Math.max(1, Math.ceil(dt * this.w / .12)), h = dt / n; for (let i = 0; i < n; i++) { const f = this.w * this.w * (this.t - this.v) - 2 * this.z * this.w * this.vel; this.vel += f * h; this.v += this.vel * h; } if (!isFinite(this.v)) { this.v = this.t; this.vel = 0; } return this.v; }
  }

  /* ---------- shaders ---------- */
  const VS = `attribute vec2 p;varying vec2 vUv;void main(){vUv=p*.5+.5;gl_Position=vec4(p,0.,1.);}`;
  const FS = `precision highp float;
varying vec2 vUv;
uniform sampler2D uImg,uM1,uM2,uUI;
uniform vec2 uRes; uniform vec3 uView; // ox, oy (css px, top-left), scale
uniform float uT;
uniform vec2 uSway;            // global weight-shift (px)
uniform vec2 uDevP; uniform vec4 uDev; // pivot; angle, scale, tx, ty
uniform vec2 uNeck; uniform vec3 uHead; // angle, tx, ty
uniform vec3 uFace; uniform float uMount; // 0 free, 1 monitor, 2 laptop, 3 phone
uniform vec4 uHair; // amp, windX, windY, speed
uniform vec2 uBreath; // amount, anchorY
uniform vec2 uE0c,uE1c; uniform vec4 uE0,uE1; // a, bt, bb, ang
uniform vec2 uBlink; uniform vec2 uGaze0,uGaze1; uniform float uEyes;
uniform vec4 uP1,uP2; // pivot.xy, mode(1 pend 2 paper), value
uniform float uSea;
uniform mat3 uH; uniform float uHasUI,uScrLum,uUIGain;
uniform float uFade, uGrain, uVig;
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
vec4 M1(vec2 q){return texture2D(uM1,q/vec2(${W}.,${H}.));}
vec4 M2(vec2 q){return texture2D(uM2,q/vec2(${W}.,${H}.));}
// Bounds in screen-local coordinates. The phone, the hand holding it,
// and the laptop hinge/base keep one transform. Feather outside their outlines.
float support(vec2 uv,vec4 bounds,vec2 falloff){
  vec2 gap=max(bounds.xy-uv,uv-bounds.zw);
  return 1.-smoothstep(0.,1.,length(max(gap,0.)/falloff));
}
float rigidity(vec2 q){
  vec3 p=uH*vec3(q,1.);
  vec2 uv=p.xy/p.z;
  if(uMount>2.5){
    float phone=support(uv,vec4(-.09,-.04,1.10,1.05),vec2(.53,.25));
    float fingers=support(uv,vec4(-.46,.20,1.33,.87),vec2(.45,.21));
    return max(phone,fingers);
  }
  if(uMount>1.5){
    float lid=support(uv,vec4(-.055,-.088,1.046,1.06),vec2(.16,.24));
    float base=support(uv,vec4(-.51,1.02,1.13,1.73),vec2(.20,.31));
    return max(lid,base);
  }
  return support(uv,vec4(-.051,-.064,1.055,1.10),vec2(.038,.074));
}
// Eye coordinates follow the line between the canthi. The iris moves
// inside the opening; lids meet over it without stretching the eye texture.
vec3 eyeColor(vec3 col,vec2 q,vec2 c,vec4 e,float k,vec2 gaze){
  vec2 ax=vec2(cos(radians(e.w)),sin(radians(e.w)));
  vec2 up=vec2(-ax.y,ax.x);
  vec2 d=q-c;
  float x=dot(d,ax)/e.x, y=dot(d,up);
  if(abs(x)>1.28 || y < -1.6*e.y || y>1.65*e.z) return col;
  float aperture=sqrt(max(0.,1.-x*x));
  float radius=length(vec2(x,y/(y<0.?e.y:e.z)));
  float weight=1.-smoothstep(.47,1.,radius);
  vec2 size=vec2(${W}.,${H}.);
  vec3 iris=texture2D(uImg,(q-gaze*weight)/size).rgb;
  if(k<.001)return iris;
  float arch=max(0.,1.-x*x);
  float seam=.57*e.z*arch;
  float top=mix(-1.07*e.y*aperture,seam,k);
  float bottom=mix(1.06*e.z*aperture,seam,k);
  float lid=1.-smoothstep(1.006,1.265,radius);
  float join=smoothstep(.0,.36,k);
  float close=1.-smoothstep(.0,1.8,min(y-top,bottom-y));
  vec2 sampleP=c+.33*x*e.x*ax;
  vec3 high=texture2D(uImg,(sampleP-1.31*e.y*up)/size).rgb;
  vec3 low=texture2D(uImg,(sampleP+1.36*e.z*up)/size).rgb;
  vec3 skin=mix(high,low,smoothstep(-e.y,1.1*e.z,y));
  float thick=max(1.4,e.x*.075)*(1.-smoothstep(.64,1.055,abs(x)));
  float line=1.-smoothstep(.25*thick,thick+.65,abs(y-top));
  vec3 result=mix(iris,skin,lid*close*join);
  return mix(result,vec3(.099,.045,.035),line*join*(1.-smoothstep(.90,1.05,abs(x))));
}
float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
void main(){
  vec2 px=vec2(vUv.x*uRes.x,(1.-vUv.y)*uRes.y);
  vec2 q=(px-uView.xy)/uView.z;              // output → plate px
  vec2 p0=q;
  vec4 m=M1(q);
  float ch=max(max(m.r,m.b),m.a);
  q-=uSway*ch;
  m=M1(q);
  // For a moving screen, recover the source point before evaluating any
  // weights. GLSL mat2 lays out columns, so rot(a) is the inverse of R(a).
  vec2 rigid=p0;
  float lockWeight=0.;
  if(uMount>.5){
    if(uMount>1.5) rigid=uDevP+rot(uDev.x)*((p0-uSway-uDevP-uDev.zw)/uDev.y);
    lockWeight=rigidity(rigid);
  }
  // The pen and other independent props keep their own pivot.
  if(uMount<1.5 && m.a>.002){
    vec2 r=uDevP+rot(-uDev.x)*((q-uDevP-uDev.zw)/uDev.y);
    q=mix(q,r,m.a);
  }
  m=M1(q);
  // head around neck
  if(m.r>.002){ vec2 r=uNeck+rot(-uHead.x)*(q-uNeck-uHead.yz); q=mix(q,r,m.r); }
  m=M1(q);
  // Move the tips with a coherent breeze. Face and skull follow the neck
  // as one unit and never receive a second scale from chest breathing.
  float hair=m.g*smoothstep(1.,1.44,length(q-uFace.xy)/uFace.z);
  if(hair>.002){
    float t=uT*uHair.w;
    vec2 breeze=vec2(sin(t*1.7+q.y*.006),.50*cos(t*1.25+q.x*.007));
    q-=hair*(uHair.x*breeze+uHair.yz*sin(t*.9+q.y*.005));
  }
  float chest=m.b*(1.-m.r);
  if(chest>.002){
    float s=1.+uBreath.x*.009;
    q.y=mix(q.y,uBreath.y+(q.y-uBreath.y)/s,chest);
    q.x=mix(q.x,q.x-(q.x-uFace.x)*uBreath.x*.003,chest);
  }
  vec4 n=M2(q);
  // props
  if(n.r>.002){ if(uP1.z<1.5){ q=mix(q,uP1.xy+rot(-uP1.w)*(q-uP1.xy),n.r);} else { float dd=length(q-uP1.xy);
      q+=n.r*uP1.w*vec2(sin(uT*2.3+q.y*.03)*.6,sin(uT*1.9+q.x*.012+dd*.01))*clamp(dd/220.,0.,1.); } }
  if(n.b>.002){ if(uP2.z<1.5){ q=mix(q,uP2.xy+rot(-uP2.w)*(q-uP2.xy),n.b);} else { float dd=length(q-uP2.xy);
      q+=n.b*uP2.w*vec2(sin(uT*2.9+q.y*.028)*.5,sin(uT*2.2+q.x*.016+dd*.012))*clamp(dd/220.,0.,1.); } }
  float sea=0.;
  if(n.g>.002){ sea=n.g; q.x+=n.g*uSea*(1.6*sin(q.y*.11-uT*1.7)+.8*sin(q.x*.045+uT*.8)); q.y+=n.g*uSea*1.1*cos(q.x*.037+uT*1.3); }
  q=mix(q,rigid,lockWeight);
  vec3 col=texture2D(uImg,q/vec2(${W}.,${H}.)).rgb;
  if(uEyes>.5) col=eyeColor(col,q,uE0c,uE0,uBlink.x,uGaze0);
  if(uEyes>1.5) col=eyeColor(col,q,uE1c,uE1,uBlink.y,uGaze1);
  sea*=1.-lockWeight;
  if(sea>0.){ float l=dot(col,vec3(.3,.59,.11)); col+=sea*uSea*.18*smoothstep(.45,.9,l)*(.5+.5*sin(q.x*.21+uT*3.1+q.y*.4)); }
  // product UI on the screen
  if(uHasUI>.5){ float ms=M2(q).a; if(ms>.002){
      vec3 h=uH*vec3(q,1.); vec2 uv=h.xy/h.z;
      vec3 ui=texture2D(uUI,clamp(uv,0.,1.)).rgb;
      float l=dot(col,vec3(.3,.59,.11));
      float light=mix(1.,clamp(l/uScrLum,.6,1.25),.6);
      vec3 glare=vec3(max(0.,l-uScrLum*1.05))*1.4;
      vec3 lit=ui*light*uUIGain+glare;
      col=mix(col,lit,ms); } }
  // grade: soft vignette + grain
  vec2 c=vUv-.5; col*=1.-uVig*dot(c,c)*1.6;
  col+=(hash(px+fract(uT)*91.7)-.5)*uGrain;
  if(p0.x<-1.||p0.y<-1.||p0.x>${W + 1}.||p0.y>${H + 1}.) col=vec3(0.);
  gl_FragColor=vec4(col*uFade,1.);
}`;

  const FS_MIX = `precision highp float;varying vec2 vUv;uniform sampler2D uA,uB;uniform float uMix,uMode,uT;uniform vec2 uRes;
float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
void main(){vec2 uv=vUv;float t=uMix;vec3 a=texture2D(uA,uv).rgb,b;vec3 col;
 float asp=uRes.x/uRes.y;
 if(uMode<.5){ // proof: diagonal red pencil stroke wipes the frame
  float e=(uv.x*.86+(1.-uv.y)*.5)/1.36; float edge=mix(-.12,1.12,t)+.012*(noise(uv*vec2(40.,6.))-.5);
  b=texture2D(uB,uv).rgb; col=e<edge?b:a;
  float line=(1.-smoothstep(0.,.006,abs(e-edge)))*step(.001,t)*step(t,.999); col=mix(col,vec3(.82,.09,.1),line);
 } else if(uMode<1.5){ // sheet: a paper sheet slides across with a soft shadow, page drags image
  float x=mix(1.15,-.25,t); float d=uv.x-x;
  vec2 ua=uv+vec2(t*.08,0.); a=texture2D(uA,ua).rgb; b=texture2D(uB,uv).rgb;
  col=d<0.?a:b; float sheet=smoothstep(0.,.012,d)*(1.-smoothstep(.07,.09,d));
  col=mix(col,vec3(.93,.92,.88),sheet*(step(.001,t)*step(t,.999))); col*=1.-.45*(1.-smoothstep(.0,.09,abs(d-.1)))*step(.09,d)*step(t,.999);
 } else if(uMode<2.5){ // tide: water rises with a wavy foam line
  float lvl=mix(-.15,1.2,t); float y=1.-uv.y; float w=.03*sin(uv.x*14.+uT*2.)+.02*sin(uv.x*31.-uT*3.);
  b=texture2D(uB,uv).rgb;
  col=y<lvl+w?b:a; float foam=(1.-smoothstep(0.,.012,abs(y-lvl-w)))*step(.001,t)*step(t,.999); col=mix(col,vec3(.9,.95,.95),foam*.8);
 } else { // iris from black
  b=texture2D(uB,uv).rgb; vec2 c=(uv-.5)*vec2(asp,1.); float r=length(c); col=r<t*1.2*max(asp,1.)?b:a*0.;
 }
 gl_FragColor=vec4(col,1.);}`;

  function sh(gl, type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
  function prog(gl, fs) {
    const p = gl.createProgram(); gl.attachShader(p, sh(gl, gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl, gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name.replace('[0]', '')] = gl.getUniformLocation(p, a.name); }
    return { p, u };
  }
  function tex(gl, src, linear = true) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, linear ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, linear ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (src) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    return t;
  }
  const SMALL = matchMedia('(hover: none)').matches && Math.min(screen.width, screen.height) < 900;
  const asset = (base, rel) => (location.protocol === 'file:' && window.QJASSETS && window.QJASSETS[rel]) || base + rel;
  const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.decoding = 'async'; i.onload = () => res(i); i.onerror = () => rej(new Error('load ' + src)); i.src = src; });

  /* ---------- per-plate character state ---------- */
  class Character {
    constructor(name, data, base) {
      this.name = name; this.d = data; this.base = base;
      this.head = { a: new Spring(0, 5.2, .9), x: new Spring(0, 5.2, .9), y: new Spring(0, 5.2, .9) };
      this.eye = { x: new Spring(0, 24, 1), y: new Spring(0, 24, 1) };
      this.dev = { a: new Spring(0, 7, .62), s: new Spring(1, 7, .58), x: new Spring(0, 7, .62), y: new Spring(0, 7, .62) };
      this.sway = { x: new Spring(0, 2, 1), y: new Spring(0, 2, 1) };
      this.p1 = { a: 0, v: 0 }; this.p2 = { a: 0, v: 0 };
      this.wind = new Spring(0, 2.2, 1);
      this.action = new Spring(0, 4, 1);
      this.blink = 0; this.nextBlink = 1.2 + Math.random() * 2; this.blinkT = -1; this.double = false;
      this.look = null; this.lookUntil = 0; this.idleT = 0;
      this.t = Math.random() * 10;
      this.ui = null; this.H = null; this.Hinv = null;
      if (data.screen) { this.H = homography(data.screen, [[0, 0], [1, 0], [1, 1], [0, 1]]); this.Hinv = homography([[0, 0], [1, 0], [1, 1], [0, 1]], data.screen); }
    }
    async load(gl) {
      const v = this.base;
      const plate = SMALL && location.protocol !== 'file:' ? 'img/' + this.name + '-s.webp' : 'img/' + this.name + '.webp';
      const [img, m1, m2] = await Promise.all([loadImg(asset(v, plate)), loadImg(asset(v, 'rig/' + this.name + '-m1.png')), loadImg(asset(v, 'rig/' + this.name + '-m2.png'))]);
      this.tImg = tex(gl, img); this.tM1 = tex(gl, m1); this.tM2 = tex(gl, m2); this.tUI = tex(gl, null);
      this.ready = true;
    }
    uiPoint(u, v) { return this.Hinv ? applyH(this.Hinv, u, v) : null; } // UI uv → plate px (before device motion)
    devicePoint(p) { // plate px → plate px after current device transform
      const D = this.d.device; if (!D) return p; const a = this.dev.a.v, s = this.dev.s.v;
      const dx = (p[0] - D.pivot[0]) * s, dy = (p[1] - D.pivot[1]) * s, c = Math.cos(a), sn = Math.sin(a);
      return [D.pivot[0] + c * dx - sn * dy + this.dev.x.v + this.sway.x.v, D.pivot[1] + sn * dx + c * dy + this.dev.y.v + this.sway.y.v];
    }
    screenQuad() { return this.d.screen ? this.d.screen.map(p => this.d.screenStatic ? p : this.devicePoint(p)) : null; }
    poke() { this.blinkT = 0; this.double = true; this.p1.v += 2.2; this.p2.v -= 3.0; this.head.y.vel -= 60; this.wind.vel += 6; }
    update(dt, ctl) {
      this.t += dt; const t = this.t, d = this.d;
      // --- where to look: pointer, a scripted target (UI), or idle wander
      let gx = 0, gy = 0, src = 'camera';
      if (ctl.target) { gx = ctl.target[0]; gy = ctl.target[1]; src = 'point'; }
      else if (ctl.pointer && ctl.pointerActive) { gx = ctl.pointer[0]; gy = ctl.pointer[1]; src = 'point'; this.idleT = 0; }
      else {
        this.idleT += dt;
        if (!this.look || t > this.lookUntil) {
          const r = Math.random();
          this.look = r < .45 ? null : [d.eyes[0].c[0] + (Math.random() - .5) * 900, d.eyes[0].c[1] + (Math.random() - .35) * 500];
          this.lookUntil = t + 1.4 + Math.random() * 2.6;
          if (this.look && Math.random() < .5) { this.blinkT = 0; }
        }
        if (this.look) { gx = this.look[0]; gy = this.look[1]; src = 'point'; }
      }
      const e0 = d.eyes[0].c;
      let dx = 0, dy = 0;
      if (src === 'point') { dx = gx - e0[0]; dy = gy - e0[1]; const L = Math.hypot(dx, dy) || 1; const k = Math.min(1, L / 520); dx = dx / L * k; dy = dy / L * k; }
      const gain = ctl.gazeGain == null ? 1 : ctl.gazeGain;
      this.eye.x.t = dx * gain; this.eye.y.t = dy * gain;
      const ah = this.actHead || [0, 0]; this.head.a.t = dx * .035 * gain + (ctl.headA || 0); this.head.x.t = dx * 9 * gain + (ctl.headX || 0) + ah[0]; this.head.y.t = dy * 6 * gain + (ctl.headY || 0) + ah[1];
      // big gaze jumps trigger a blink, like real eyes
      if (Math.abs(this.eye.x.t - this.eye.x.v) > .7 && this.blinkT < 0 && Math.random() < .5) this.blinkT = 0;
      for (const k in this.eye) this.eye[k].step(dt);
      for (const k in this.head) this.head[k].step(dt);
      // --- blink scheduler (with the occasional double blink)
      this.nextBlink -= dt;
      if (this.nextBlink <= 0 && this.blinkT < 0 && !(this.gap > 0)) { this.blinkT = 0; this.double = Math.random() < .18; this.nextBlink = 2.2 + Math.random() * 4.2; }
      if (this.gap > 0) { this.gap -= dt; if (this.gap <= 0) this.blinkT = 0; }
      if (this.blinkT >= 0) {
        this.blinkT += dt; const T = .075, Hd = .035, O = .13, tot = T + Hd + O, b = this.blinkT;
        this.blink = b < T ? smooth(b / T) : b < T + Hd ? 1 : b < tot ? 1 - smooth((b - T - Hd) / O) : 0;
        if (b >= tot) { this.blinkT = -1; this.blink = 0; if (this.double) { this.double = false; this.gap = .09; } }
      } else this.blink = 0;
      // --- breath & weight shift
      this.breath = .5 - .5 * Math.cos(t * 2 * Math.PI * .23);
      this.sway.x.t = Math.sin(t * .41) * 2.2 + Math.sin(t * .17) * 1.4; this.sway.y.t = Math.sin(t * .29 + 1) * 1.2;
      this.sway.x.step(dt); this.sway.y.step(dt);
      // --- per-plate action (scroll-driven 0..1)
      this.action.t = ctl.action || 0; const A = this.action.step(dt);
      const act = PLATE_ACTIONS[this.name]; if (act) act(this, A, t, ctl); else { this.dev.a.t = Math.sin(t * .6) * .004; }
      for (const k in this.dev) this.dev[k].step(dt);
      this.wind.t = ctl.wind || 0; this.wind.step(dt);
      // --- pendulums (hero carabiner + QJ tag)
      if (d.p1 && d.p1.mode === 'pend') {
        const imp = (ctl.impulse || 0);
        const n = Math.ceil(dt / .008), h = dt / n;
        for (let i = 0; i < n; i++) {
          this.p1.v += (-9 * this.p1.a - 1.6 * this.p1.v + imp * .6) * h; this.p1.a += this.p1.v * h;
          this.p2.v += (-16 * this.p2.a - 2.2 * this.p2.v - 3 * this.p1.v + imp * 1.2) * h; this.p2.a += this.p2.v * h;
        }
        this.p1.a = clamp(this.p1.a, -.32, .32); this.p2.a = clamp(this.p2.a, -.5, .5);
      }
    }
  }

  /* per-plate actions: what she does as the visitor scrolls through her scene */
  const PLATE_ACTIONS = {
    hero(c, A, t) { c.dev.a.t = Math.sin(t * .7) * .008 - A * .02; c.dev.y.t = -A * 6; },
    news(c, A, t, ctl) { // pencil hovers, then taps the screen corner while she checks the numbers
      const tap = A > .2 ? Math.max(0, Math.sin(t * 6.2)) ** 6 * smooth(clamp((A - .2) / .3, 0, 1)) : 0;
      c.dev.a.t = -.012 * tap + Math.sin(t * .8) * .004; c.dev.x.t = 5 * tap + A * 4; c.dev.y.t = 7 * tap + A * 3; c.dev.s.t = 1;
      c.actHead = [-A * 4, A * 5];
    },
    job(c, A, t) { // she hands the laptop out toward the lens: big near-far perspective
      const pulse = Math.sin(t * 1.1) * .006;
      c.dev.s.t = 1 + A * .075 + pulse; c.dev.a.t = -A * .03 + Math.sin(t * .9) * .004; c.dev.x.t = -A * 30; c.dev.y.t = A * 10;
    },
    radar(c, A, t) { // phone comes closer, the sea wind picks up
      c.dev.s.t = 1 + A * .065 + Math.sin(t * .8) * .006; c.dev.a.t = A * .035 + Math.sin(t * .7) * .006; c.dev.x.t = -A * 18 + Math.sin(t * .9) * 2; c.dev.y.t = -A * 8;
    },
    look_news(c, A, t) { const w = Math.sin(t * 7) * .5 + .5; c.dev.x.t = Math.sin(t * 3.1) * 3; c.dev.y.t = w * 2; },
    look_job(c, A, t) { c.dev.y.t = -Math.max(0, Math.sin(t * .9)) * 6; c.dev.a.t = Math.sin(t * .9) * .01; },
    look_radar(c, A, t) { c.dev.y.t = Math.sin(t * .7) * 2; c.dev.a.t = Math.sin(t * .5) * .008; },
    about(c) { }
  };
  const PLATE_STYLE = {
    hero: { hair: 1.6, hairSpeed: .9, grain: .035, vig: .55 },
    news: { hair: 1.8, hairSpeed: 1, grain: .035, vig: .5 },
    job: { hair: 1.8, hairSpeed: 1.1, grain: .03, vig: .45, p1: 7, p2: 1.2 },
    radar: { hair: 1.7, hairSpeed: 1.1, grain: .035, vig: .5, sea: 1, windX: 1.25, windY: -.54 },
    about: { hair: 1.4, hairSpeed: .8, grain: .035, vig: .45 },
    look_news: { hair: 1.2, hairSpeed: .9, grain: .03, vig: .45 },
    look_job: { hair: 1.2, hairSpeed: .9, grain: .03, vig: .45 },
    look_radar: { hair: 2.2, hairSpeed: 1.2, grain: .03, vig: .45, windX: 1.5 }
  };
  PLATE_STYLE.news.p1 = 2.2; PLATE_STYLE.news.p2 = 1.4;

  /* ---------- renderer: one canvas, many characters, transitions ---------- */
  class Stage {
    constructor(canvas, opts = {}) {
      this.c = canvas; this.base = opts.base || 'v2/';
      const gl = canvas.getContext('webgl', { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: !!opts.preserve, powerPreference: 'high-performance' });
      if (!gl) throw new Error('webgl');
      this.gl = gl; this.P = prog(gl, FS); this.X = prog(gl, FS_MIX);
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      this.chars = {}; this.fbo = [null, null]; this.dpr = Math.min(opts.maxDpr || 2, window.devicePixelRatio || 1);
      this.view = {}; this.time = 0; this.mobileCrop = opts.mobileCrop || 0;
    }
    async add(name) {
      const data = window.RIGDATA[name]; const ch = new Character(name, data, this.base); this.chars[name] = ch; await ch.load(this.gl); return ch;
    }
    setUI(name, canvasOrImg) { const ch = this.chars[name]; if (!ch || !ch.ready) return; const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, ch.tUI); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvasOrImg); ch.hasUI = true; }
    resize() {
      const r = this.c.getBoundingClientRect(); const w = Math.max(2, Math.round(r.width * this.dpr)), h = Math.max(2, Math.round(r.height * this.dpr));
      if (this.c.width !== w || this.c.height !== h) { this.c.width = w; this.c.height = h; this.fbo = [null, null]; }
      this.cssW = r.width; this.cssH = r.height;
    }
    cover(name, frame) { // returns {ox, oy, s} in css px for a plate inside frame {w,h}
      const ch = this.chars[name]; const f = frame || { w: this.cssW, h: this.cssH };
      if (this.displayBox && ch.d.mcrop) {
        const {top,height}=this.displayBox;
        const [start,end]=ch.d.mcrop;
        const scale=Math.max(f.w/W, height/H);
        const center=(start+end)/2;
        const ox=clamp(f.w/2-center*scale, f.w-W*scale,0);
        return {ox,oy:top+(height-H*scale)*.44,s:scale};
      }
      if(name==='hero' && f.w/f.h>1.82){
        const s=f.w/W;
        return {ox:0,oy:Math.max(f.h-H*s,-Math.min(50*s,(H*s-f.h)*.25)),s};
      }
      const mob = f.w / f.h < .9; const foc = (mob ? ch.d.mfocus : ch.d.focus) || [.5, .5];
      if (mob && ch.d.mcrop && this.mobileCrop) { const [x0, x1] = ch.d.mcrop, s = f.w / (x1 - x0), band = f.h * this.mobileCrop; return { ox: -x0 * s, oy: Math.min(56, band - H * s), s }; }
      const zoom = (ch.zoom || 1);
      const s = Math.max(f.w / W, f.h / H) * zoom;
      let ox = f.w * (mob ? .5 : foc[0]) - foc[0] * W * s, oy = f.h * foc[1] - foc[1] * H * s;
      ox = clamp(ox, f.w - W * s, 0); oy = clamp(oy, f.h - H * s, 0);
      return { ox, oy, s };
    }
    toPlate(name, x, y) { const v = this.cover(name); return [(x - v.ox) / v.s, (y - v.oy) / v.s]; }
    toCss(name, p) { const v = this.cover(name); return [p[0] * v.s + v.ox, p[1] * v.s + v.oy]; }
    fb(i) {
      const gl = this.gl; let f = this.fbo[i]; if (f && f.w === this.c.width && f.h === this.c.height) return f;
      const t = tex(gl, null); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.c.width, this.c.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); f = this.fbo[i] = { fb, t, w: this.c.width, h: this.c.height }; return f;
    }
    drawChar(name, fade = 1) {
      const gl = this.gl, ch = this.chars[name], d = ch.d, U = this.P.u, st = PLATE_STYLE[name] || {};
      const v = this.cover(name), k = this.dpr;
      gl.useProgram(this.P.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, ch.tImg); gl.uniform1i(U.uImg, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, ch.tM1); gl.uniform1i(U.uM1, 1);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, ch.tM2); gl.uniform1i(U.uM2, 2);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, ch.tUI); gl.uniform1i(U.uUI, 3);
      gl.uniform2f(U.uRes, this.c.width, this.c.height); gl.uniform3f(U.uView, v.ox * k, v.oy * k, v.s * k);
      gl.uniform1f(U.uT, ch.t);
      gl.uniform2f(U.uSway, ch.sway.x.v, ch.sway.y.v);
      const D = d.device || { pivot: [0, 0] }; gl.uniform2f(U.uDevP, D.pivot[0], D.pivot[1]); gl.uniform4f(U.uDev, ch.dev.a.v, ch.dev.s.v, ch.dev.x.v, ch.dev.y.v);
      gl.uniform2f(U.uNeck, d.neck[0], d.neck[1]); gl.uniform3f(U.uHead, ch.head.a.v, ch.head.x.v, ch.head.y.v + (ch.breath || 0) * -1.6);
      gl.uniform3f(U.uFace, d.face.c[0], d.face.c[1], d.face.r); gl.uniform1f(U.uMount, d.screen ? (d.screenStatic ? 1 : name === "radar" ? 3 : 2) : 0);
      const wind = ch.wind.v;
      gl.uniform4f(U.uHair, (st.hair || 1.5) * (1 + wind * .5), (st.windX || 0) * (1 + wind), (st.windY || 0) * (1 + wind), st.hairSpeed || 1);
      gl.uniform2f(U.uBreath, ch.breath || 0, d.breathAnchor || H);
      const E = d.eyes; gl.uniform1f(U.uEyes, E.length);
      const g = e => { const amp = Math.min(4, e.a * .078); return [ch.eye.x.v * amp, ch.eye.y.v * amp * .72]; };
      gl.uniform2f(U.uE0c, E[0].c[0], E[0].c[1]); gl.uniform4f(U.uE0, E[0].a, E[0].bt, E[0].bb, E[0].ang); gl.uniform2f(U.uGaze0, ...g(E[0]));
      if (E[1]) { gl.uniform2f(U.uE1c, E[1].c[0], E[1].c[1]); gl.uniform4f(U.uE1, E[1].a, E[1].bt, E[1].bb, E[1].ang); gl.uniform2f(U.uGaze1, ...g(E[1])); }
      gl.uniform2f(U.uBlink, ch.blink, ch.blink);
      const pp = (P, s, val) => P ? [P.pivot[0], P.pivot[1], P.mode === 'pend' ? 1 : 2, val] : [0, 0, 0, 0];
      gl.uniform4f(U.uP1, ...pp(d.p1, 1, d.p1 && d.p1.mode === 'pend' ? ch.p1.a : (st.p1 || 2) * (1 + wind * .6)));
      gl.uniform4f(U.uP2, ...pp(d.p2, 1, d.p2 && d.p2.mode === 'pend' ? ch.p2.a : (st.p2 || 1.5) * (1 + wind * .6)));
      gl.uniform1f(U.uSea, (st.sea || 0) * (1 + wind * .4));
      if (ch.H) {
        // The fragment is already in source coordinates, including inverse
        // device motion. Use the original glass quad for UI sampling.
        const Hm = ch.H;
        gl.uniformMatrix3fv(U.uH, false, new Float32Array([Hm[0], Hm[3], Hm[6], Hm[1], Hm[4], Hm[7], Hm[2], Hm[5], Hm[8]]));
      }
      if (ch.hasUI && ch.H) {
        gl.uniform1f(U.uHasUI, 1); gl.uniform1f(U.uScrLum, d.screenLum || .75); gl.uniform1f(U.uUIGain, ch.uiGain || 1);
      } else gl.uniform1f(U.uHasUI, 0);
      gl.uniform1f(U.uFade, fade); gl.uniform1f(U.uGrain, st.grain || .03); gl.uniform1f(U.uVig, st.vig || .5);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    /* render: a (current plate), optional b + mix + mode for transitions */
    render(a, b, t, mode, fade = 1) {
      const gl = this.gl; gl.viewport(0, 0, this.c.width, this.c.height);
      if (!b || t <= 0.0001) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.drawChar(a, fade); return; }
      if (t >= .9999) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.drawChar(b, fade); return; }
      const A = this.fb(0), B = this.fb(1);
      gl.bindFramebuffer(gl.FRAMEBUFFER, A.fb); this.drawChar(a);
      gl.bindFramebuffer(gl.FRAMEBUFFER, B.fb); this.drawChar(b);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      const U = this.X.u; gl.useProgram(this.X.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, A.t); gl.uniform1i(U.uA, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, B.t); gl.uniform1i(U.uB, 1);
      gl.uniform1f(U.uMix, t); gl.uniform1f(U.uMode, mode); gl.uniform1f(U.uT, this.time); gl.uniform2f(U.uRes, this.c.width, this.c.height);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  window.QJRig = { Stage, Spring, homography, applyH, clamp, mix, smooth, W, H, asset, loadImg };
})();
