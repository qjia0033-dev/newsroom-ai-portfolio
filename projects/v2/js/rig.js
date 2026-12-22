/* 江倩 · 2.5D character rig
   One WebGL renderer for every plate. Each plate is a 3D-rendered key visual plus two painted
   weight maps (see v2/rig/rig.json). Motion is computed per pixel as an inverse warp:
   body sway → device/arm → head (neck pivot) → hair & cloth → breath → brows/eyelids/iris → props.
   The device is a solid foreground: a traced outline (rigdata "outline") occludes the scene behind
   it, the hand and forearm follow on capsules ("hold"), and everything behind only gives way along
   the outline's normal, so hair and coat are covered or uncovered instead of being dragged along.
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
uniform vec2 uTilt;            // perspective terms: which side of the device comes nearer
uniform vec4 uPoly[13]; uniform vec4 uBox; // device outline, two vertices per vec4; its bounds
uniform vec4 uHoldA[4],uHoldB[4];          // hand/arm capsules: ends; radius, falloff, weight at each end
uniform float uLift;           // how far the device has left the body (contact shadow)
uniform vec2 uNeck; uniform vec3 uHead; // angle, tx, ty
uniform vec3 uFace; uniform float uMount; // 0 no screen, 1 standing monitor, 2 held in the hand
uniform vec4 uHair; // amp, windX, windY, speed
uniform vec2 uLag;  // hair tips trailing behind the head (px)
uniform vec2 uBreath; // amount, anchorY
uniform vec2 uE0c,uE1c; uniform vec4 uE0,uE1; // a, bt, bb, ang
uniform vec2 uBlink; uniform vec2 uGaze0,uGaze1; uniform float uEyes,uBrow;
uniform vec4 uL0,uL1; uniform vec3 uU0,uU1,uD0,uD1; uniform vec3 uB0,uB1; // lid lines; lash band, skin band, outer corner
uniform vec4 uP1,uP2; // pivot.xy, mode(1 pend 2 paper), value
uniform float uSea;
uniform mat3 uH; uniform float uHasUI,uScrLum,uUIGain; uniform vec2 uUIPx;
uniform float uFade, uGrain, uVig;
mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
vec4 M1(vec2 q){return texture2D(uM1,q/vec2(${W}.,${H}.));}
vec4 M2(vec2 q){return texture2D(uM2,q/vec2(${W}.,${H}.));}
// Vector from q to the nearest point of the device outline; z is the signed distance (inside < 0).
vec3 outline(vec2 q){
  vec2 hit=vec2(1e4); float best=1e8, side=1.;
  for(int i=0;i<12;i++){
    for(int k=0;k<2;k++){
      vec2 a=k==0?uPoly[i].xy:uPoly[i].zw, b=k==0?uPoly[i].zw:uPoly[i+1].xy;
      vec2 e=b-a, w=q-a;
      vec2 r=e*clamp(dot(w,e)/max(dot(e,e),1e-4),0.,1.)-w;
      float d=dot(r,r);
      if(d<best){best=d;hit=r;}
      bvec3 c=bvec3(q.y>=a.y,q.y<b.y,e.x*w.y>e.y*w.x);
      if(all(c)||all(not(c))) side=-side;
    }
  }
  return vec3(hit,side*sqrt(best));
}
bool nearDevice(vec2 q,float pad){return q.x>uBox.x-pad&&q.y>uBox.y-pad&&q.x<uBox.z+pad&&q.y<uBox.w+pad;}
// Fingers, thumb, cuff and forearm. The hand is fully rigid with the device; the forearm
// fades to the shoulder, where nothing moves.
float hold(vec2 q){
  float w=0.;
  for(int i=0;i<4;i++){
    vec4 A=uHoldA[i],B=uHoldB[i]; if(B.y<.5) continue;
    vec2 e=A.zw-A.xy; float t=clamp(dot(q-A.xy,e)/dot(e,e),0.,1.);
    w=max(w,mix(B.z,B.w,t)*(1.-smoothstep(B.x,B.x+B.y,length(q-A.xy-e*t))));
  }
  return w;
}
vec3 plate(vec2 q){return texture2D(uImg,q/vec2(${W}.,${H}.)).rgb;}
// Brows ride on the skin above each eye.
vec2 brow(vec2 q,vec2 c,vec4 e){
  vec2 ax=vec2(cos(radians(e.w)),sin(radians(e.w))), dn=vec2(-ax.y,ax.x), d=q-c;
  float x=dot(d,ax)/(e.x*1.55), y=(dot(d,dn)+e.y*2.15)/(e.y*1.25);
  float w=max(0.,1.-x*x-y*y);
  return dn*uBrow*w*w*(3.-2.*w);
}
// Lid lines are traced per eye (rigdata "lid"), t runs from one corner to the other. The iris slides
// behind the lids instead of being squeezed by them. The painted lashes travel with the upper lid
// as one band; only the plain skin between lash line and crease unfolds, and the lower lid comes
// up a little to meet it. The corners never move.
float lidLine(float t,vec4 E,vec3 L){return mix(E.y,E.w,t)+t*(1.-t)*(L.x+t*(L.y+t*L.z));}
vec3 eyeColor(vec3 col,vec2 q,vec2 c,vec4 e,vec4 E,vec3 U,vec3 D,vec3 band,float k,vec2 gaze){
  vec2 ax=vec2(cos(radians(e.w)),sin(radians(e.w))), dn=vec2(-ax.y,ax.x), d=q-c;
  float x=dot(d,ax), y=dot(d,dn), t=(x-E.x)/(E.z-E.x);
  if(t<=0.||t>=1.) return col;
  float up0=lidLine(t,E,U), low0=lidLine(t,E,D), gap=low0-up0;
  float lash=band.x*(band.z==0.?1.:mix(.62,1.05,smoothstep(.2,.9,band.z>0.?t:1.-t))); // longest at the outer corner
  float fold=up0-lash-band.y, foot=low0+gap*.45+2.;
  if(y<fold||y>foot) return col;
  float seam=low0-.2*gap;
  float up=mix(up0,seam,k), low=mix(low0,seam,k*k);
  float ends=1.-smoothstep(.5,1.,abs(2.*t-1.));
  float sx=x-gaze.x*ends, sy=y-gaze.y*ends, st=clamp((sx-E.x)/(E.z-E.x),0.,1.);
  float a=lidLine(st,E,U)+1., b=lidLine(st,E,D)-1.;
  sy=clamp(sy,min(a,b),max(a,b));
  vec3 ball=plate(c+ax*sx+dn*sy);
  ball*=1.-.36*k*(1.-smoothstep(0.,.5*gap,y-up)); // shade of the lowered lid
  float ys=y-(up-up0), edge=up-lash;
  if(y<edge) ys=mix(fold,up0-lash,clamp((y-fold)/max(edge-fold,1.),0.,1.));
  vec3 lid=plate(q+dn*(ys-y));
  float rise=(low0-low+1.7*smoothstep(0.,.5,k))*(1.-smoothstep(low,foot,y));
  vec3 under=plate(q+dn*rise);
  float soft=max(.7,.7/uView.z);
  return mix(lid,mix(ball,under,smoothstep(-soft,soft,y-low)),smoothstep(-soft,soft,y-up));
}
float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
void main(){
  vec2 px=vec2(vUv.x*uRes.x,(1.-vUv.y)*uRes.y);
  vec2 q=(px-uView.xy)/uView.z;              // output → plate px
  vec2 p0=q;
  if(p0.x<-1.||p0.y<-1.||p0.x>${W + 1}.||p0.y>${H + 1}.){gl_FragColor=vec4(0.,0.,0.,1.);return;}
  // ---- device: exact inverse of Character.devicePoint(), so picture, hand and hot area agree
  vec2 rigid=p0; vec3 rim=vec3(0.,0.,1e4); float grip=0., glass=0.;
  if(uMount>.5){
    if(uMount>1.5){
      vec2 v=rot(uDev.x)*(p0-uSway-uDevP-uDev.zw)/uDev.y;
      rigid=uDevP+v/max(.2,1.-dot(uTilt,v));
      grip=hold(rigid);
    }
    glass=M2(rigid).a;
    if(grip>.995) glass=1.;                   // fingers and thumb are part of the foreground too
    if(glass<.995&&nearDevice(rigid,132.)) rim=outline(rigid);
  }
  float aa=max(.6,.6/uView.z);
  float solid=glass<.995?1.-smoothstep(-aa,aa,rim.z):1.;
  vec3 col=vec3(0.);
  if(solid<1.){ // everything behind the device
  vec4 m=M1(q);
  vec2 lean=uSway*max(max(m.r,m.b),m.a);
  q-=lean;
  m=M1(q);
  // Arms without a screen, and the pencil hand, which rocks on the tip of the pencil.
  if(uMount<1.5 && m.a>.002){
    float w=m.a; if(uMount>.5) w*=1.-smoothstep(150.,430.,length(q-uDevP));
    vec2 r=uDevP+rot(uDev.x)*((q-uDevP-uDev.zw)/uDev.y);
    q=mix(q,r,w);
  }
  m=M1(q);
  // head around neck
  if(m.r>.002){ vec2 r=uNeck+rot(uHead.x)*(q-uNeck-uHead.yz); q=mix(q,r,m.r); }
  m=M1(q);
  // Hair: the mass leans with the wind, tips trail behind the head, and single strands
  // flutter on their own phase. Everything grows from the skull outwards; the coat only
  // gets the slow part. The face is never touched.
  float away=length(q-uFace.xy)/uFace.z;
  float hair=m.g*smoothstep(1.,1.5,away);
  if(hair>.002){
    float t=uT*uHair.w;
    float strand=(1.-smoothstep(uFace.y-uFace.z*.1,uFace.y+uFace.z*.55,q.y))*smoothstep(1.05,2.1,away);
    vec2 breeze=vec2(sin(t*1.7+q.y*.006),.50*cos(t*1.25+q.x*.007));
    q-=hair*(uHair.x*breeze*mix(.55,1.,strand)+uHair.yz*sin(t*.9+q.y*.005)*mix(.5,1.,strand)+uLag*strand);
    vec2 o=normalize(q-uFace.xy+.001);
    float ph=dot(q,vec2(-o.y,o.x))*.034+away*2.6;
    q-=hair*strand*uHair.x*.62*vec2(-o.y,o.x)*(sin(ph-t*3.1)+.55*sin(ph*1.9-t*4.7+1.3));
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
  float shade=0.;
  if(uMount>.5){
    if(uMount>1.5){
      // Behind the device. Where it advances or slides along its own edge it simply covers
      // the scene; only where it retreats does the scene follow, along the outline's normal.
      vec2 give=rigid-p0+lean;
      if(rim.z>0. && rim.z<130.){
        vec2 nrm=rim.xy/max(rim.z,.001);
        q+=nrm*min(0.,dot(give,nrm))*(1.-smoothstep(0.,130.,rim.z))*(1.-grip);
        shade=uLift*(1.-smoothstep(0.,30.,rim.z))*(1.-grip);
      }
      q=mix(q,rigid,grip);
    }
    // never pick up the device's own old pixels from behind it
    if(solid<1. && nearDevice(q,2.)){ vec3 back=outline(q); if(back.z<1.6){
      vec2 u=back.xy/max(abs(back.z),.001); q+=back.z<0.?u*(1.6-back.z):-u*(1.6-back.z); } }
  }
  if(uEyes>.5) q+=brow(q,uE0c,uE0);
  if(uEyes>1.5) q+=brow(q,uE1c,uE1);
  col=plate(q);
  if(uEyes>.5) col=eyeColor(col,q,uE0c,uE0,uL0,uU0,uD0,uB0,uBlink.x,uGaze0);
  if(uEyes>1.5) col=eyeColor(col,q,uE1c,uE1,uL1,uU1,uD1,uB1,uBlink.y,uGaze1);
  col*=1.-shade;
  sea*=1.-grip;
  if(sea>0.){ float l=dot(col,vec3(.3,.59,.11)); col+=sea*uSea*.18*smoothstep(.45,.9,l)*(.5+.5*sin(q.x*.21+uT*3.1+q.y*.4)); }
  }
  if(solid>0.){ col=mix(col,plate(rigid),solid); q=rigid; }
  // product UI on the screen
  if(uHasUI>.5 && solid>0.){ float ms=M2(q).a*solid; if(ms>.002){
      vec3 h=uH*vec3(q,1.); vec2 uv=h.xy/h.z;
      // 3×3 box over one output pixel: small type stays steady while the hand moves
      vec3 ui=vec3(0.);
      for(int i=-1;i<2;i++) for(int j=-1;j<2;j++) ui+=texture2D(uUI,clamp(uv+vec2(i,j)*uUIPx,0.,1.)).rgb;
      ui/=9.;
      float l=dot(col,vec3(.3,.59,.11));
      float light=mix(1.,clamp(l/uScrLum,.6,1.25),.6);
      vec3 glare=vec3(max(0.,l-uScrLum*1.05))*1.4;
      vec3 lit=ui*light*uUIGain+glare;
      col=mix(col,lit,ms); } }
  // grade: soft vignette + grain
  vec2 c=vUv-.5; col*=1.-uVig*dot(c,c)*1.6;
  col+=(hash(px+fract(uT)*91.7)-.5)*uGrain;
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
      this.eye = { x: new Spring(0, 40, .95), y: new Spring(0, 40, .95) };
      // kx, ky: perspective tilt. The hand has weight, so it settles with one soft overshoot.
      this.dev = { a: new Spring(0, 6.4, .7), s: new Spring(1, 6.4, .72), x: new Spring(0, 6.4, .74), y: new Spring(0, 6.4, .74), kx: new Spring(0, 5.4, .66), ky: new Spring(0, 5.4, .66) };
      this.lag = { x: new Spring(0, 6.2, .3), y: new Spring(0, 7, .34) };
      this.brow = new Spring(0, 11, .8); this.offer = new Spring(0, 7, .8);
      this.fix = [0, 0]; this.fixAt = 0; this.micro = [0, 0]; this.microAt = 1;
      this.mode = 'task'; this.modeUntil = 2.4; this.given = false;
      this.sway = { x: new Spring(0, 2, 1), y: new Spring(0, 2, 1) };
      this.p1 = { a: 0, v: 0 }; this.p2 = { a: 0, v: 0 };
      this.wind = new Spring(0, 2.2, 1);
      this.action = new Spring(0, 4, 1);
      this.blink = 0; this.blinkR = 0; this.depth = 1; this.nextBlink = 1.2 + Math.random() * 2; this.blinkT = -1; this.double = false;
      this.look = null; this.lookUntil = 0; this.idleT = 0;
      this.t = Math.random() * 10;
      this.ui = null; this.H = null; this.Hinv = null;
      if (data.screen) { this.H = homography(data.screen, [[0, 0], [1, 0], [1, 1], [0, 1]]); this.Hinv = homography([[0, 0], [1, 0], [1, 1], [0, 1]], data.screen); }
      this.shape();
    }
    shape() { // lid lines, device outline and hand capsules, packed for the shader
      const d = this.d, V = 24;
      this.lids = d.eyes.map((e, i) => {
        const l = e.lid || [-e.a, 0, e.a, 0, -.8 * e.bt, -.95 * e.bt, -.8 * e.bt, .8 * e.bb, .95 * e.bb, .8 * e.bb, 8, 9];
        // corners stay put, three samples in between → t(1-t)·(a + bt + ct²)
        const fit = v => { const [p, q, r] = [.25, .5, .75].map((t, i) => (v[i] - mix(l[1], l[3], t)) / (t * (1 - t))); return [3 * p - 3 * q + r, -10 * p + 16 * q - 6 * r, 8 * p - 16 * q + 8 * r]; };
        return { ends: l.slice(0, 4), up: fit(l.slice(4, 7)), low: fit(l.slice(7, 10)), band: [l[10], l[11], l.length > 12 ? l[12] : i ? -1 : 1] };
      });
      this.poly = new Float32Array(52); this.box = [0, 0, 0, 0]; this.holdA = new Float32Array(16); this.holdB = new Float32Array(16);
      if (!d.screen) return;
      const o = d.outline || [[-.05, -.06], [1.05, -.06], [1.05, 1.06], [-.05, 1.06]].map(p => applyH(this.Hinv, p[0], p[1]));
      for (let i = 0; i < 26; i++) { const p = o[i < Math.min(o.length, V) ? i : 0]; this.poly[i * 2] = p[0]; this.poly[i * 2 + 1] = p[1]; }
      const xs = o.map(p => p[0]), ys = o.map(p => p[1]); this.box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      (d.hold || []).slice(0, 4).forEach((h, i) => { this.holdA.set(h.slice(0, 4), i * 4); this.holdB.set(h.slice(4, 8), i * 4); });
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
      const D = this.d.device; if (!D) return p; const v = this.dev, a = v.a.v, s = v.s.v;
      const dx = p[0] - D.pivot[0], dy = p[1] - D.pivot[1], c = Math.cos(a), sn = Math.sin(a), k = s / (1 + v.kx.v * dx + v.ky.v * dy);
      return [D.pivot[0] + (c * dx - sn * dy) * k + v.x.v + this.sway.x.v, D.pivot[1] + (sn * dx + c * dy) * k + v.y.v + this.sway.y.v];
    }
    screenQuad() { return this.d.screen ? this.d.screen.map(p => this.d.screenStatic ? p : this.devicePoint(p)) : null; }
    poke() { this.blinkT = 0; this.double = true; this.depth = 1; this.brow.vel += 46; this.lag.y.vel += 40; this.p1.v += 2.2; this.p2.v -= 3.0; this.head.y.vel -= 60; this.wind.vel += 6; }
    /* move the fixation point: eyes jump, they do not glide. Large jumps may hide behind a blink. */
    lookAt(x, y) {
      const jump = Math.hypot(x - this.fix[0], y - this.fix[1]); if (jump < .02) return;
      this.fix = [x, y]; this.fixAt = this.t;
      if (jump > .55 && this.blinkT < 0 && Math.random() < .2) { this.blinkT = 0; this.depth = .8 + Math.random() * .2; this.nextBlink = Math.max(this.nextBlink, 2.4 + Math.random() * 1.5); }
    }
    update(dt, ctl) {
      this.t += dt; const t = this.t, d = this.d, calm = ctl.calm ? .3 : 1;
      const e0 = d.eyes[0].c, gain = ctl.gazeGain == null ? 1 : ctl.gazeGain;
      const dir = p => { const x = p[0] - e0[0], y = p[1] - e0[1], L = Math.hypot(x, y) || 1, k = Math.min(1, L / 520); return [x / L * k, y / L * k]; };
      // --- scroll-driven action first: gaze and hair react to the hand
      this.action.t = ctl.action || 0; const A = this.action.step(dt), Av = this.action.vel;
      // --- where to look: pointer, the thing on the screen (with glances at the visitor), or idle wander
      if (ctl.target) {
        const g = dir(ctl.target), moved = !this.task || Math.hypot(g[0] - this.task[0], g[1] - this.task[1]) > .06;
        this.task = g;
        // holding it out to you: she checks your face once the hand arrives
        if (A > .6 && !this.given) { this.given = true; this.mode = 'you'; this.modeUntil = t + 1.5; }
        if (A < .3) this.given = false;
        if (t > this.modeUntil) {
          this.mode = this.mode === 'task' ? 'you' : 'task';
          this.modeUntil = t + (this.mode === 'task' ? 2.1 + Math.random() * 1.5 : .8 + Math.random() * .7);
        } else if (moved && this.mode === 'task') this.modeUntil = Math.max(this.modeUntil, t + .9);
        const to = this.mode === 'task' ? g : [0, 0];
        this.lookAt(to[0], to[1]); this.look = null;
      } else if (ctl.pointer && ctl.pointerActive) {
        const g = dir(ctl.pointer), far = Math.hypot(g[0] - this.fix[0], g[1] - this.fix[1]);
        if (far > .1 && t - this.fixAt > .12 || t - this.fixAt > .4) this.lookAt(g[0], g[1]);
        this.idleT = 0; this.look = null; this.mode = 'you';
      } else {
        this.mode = 'you'; this.idleT += dt;
        if (!this.look || t > this.lookUntil) {
          const r = Math.random();
          this.look = r < .5 ? [e0[0], e0[1]] : [e0[0] + (Math.random() - .5) * 900, e0[1] + (Math.random() - .35) * 500];
          this.lookUntil = t + 1.4 + Math.random() * 2.6;
          const g = dir(this.look); this.lookAt(g[0], g[1]);
        }
      }
      // tiny fixational jumps keep a held gaze alive
      if (t > this.microAt) { this.micro = [(Math.random() - .5) * .16, (Math.random() - .5) * .1]; this.microAt = t + .5 + Math.random() * 1.1; }
      const fx = this.fix[0], fy = this.fix[1], hx = this.head.x.v / 8;
      // the eyes arrive first; as the head catches up they roll back a little
      this.eye.x.t = (fx * 1.12 - hx * .3 + this.micro[0] * calm) * gain; this.eye.y.t = (fy + this.micro[1] * calm) * gain;
      const ah = this.actHead || [0, 0];
      this.head.a.t = fx * .02 * gain - (ctl.headA || 0) + (this.actTilt || 0); this.head.x.t = fx * 8 * gain + (ctl.headX || 0) + ah[0]; this.head.y.t = fy * 6 * gain + (ctl.headY || 0) + ah[1];
      for (const k in this.eye) this.eye[k].step(dt);
      for (const k in this.head) this.head[k].step(dt);
      this.brow.t = (this.mode === 'you' ? 1.5 : 0) - Math.max(0, fy) * 1.1 + Math.max(0, -fy) * 1.6; this.brow.step(dt);
      // --- blinks: quick down, slower up, sometimes shallow, sometimes double
      this.nextBlink -= dt;
      if (this.nextBlink <= 0 && this.blinkT < 0 && !(this.gap > 0)) { this.blinkT = 0; this.double = Math.random() < .12; this.depth = Math.random() < .15 ? .72 : 1; this.nextBlink = 2.6 + Math.random() * 4.2; }
      if (this.gap > 0) { this.gap -= dt; if (this.gap <= 0) { this.blinkT = 0; this.depth = 1; } }
      const T = .072, Hd = .034, O = .19, tot = T + Hd + O;
      const lid = b => b <= 0 ? 0 : b < T ? smooth(b / T) : b < T + Hd ? 1 : b < tot ? Math.pow(1 - (b - T - Hd) / O, 2.2) : 0;
      let b0 = 0, b1 = 0;
      if (this.blinkT >= 0) {
        this.blinkT += dt; b0 = lid(this.blinkT) * this.depth; b1 = lid(this.blinkT - .011) * this.depth;
        if (this.blinkT >= tot + .011) { this.blinkT = -1; b0 = b1 = 0; if (this.double) { this.double = false; this.gap = .07; } }
      }
      // upper lids follow the gaze down, and open fully when she looks up
      const rest = clamp(this.eye.y.v * .24, 0, .24);
      this.blink = rest + (1 - rest) * b0; this.blinkR = rest + (1 - rest) * b1;
      // --- breath & weight shift
      this.breath = .5 - .5 * Math.cos(t * 2 * Math.PI * .23);
      this.sway.x.t = (Math.sin(t * .41) * 2.2 + Math.sin(t * .17) * 1.4) * calm; this.sway.y.t = Math.sin(t * .29 + 1) * 1.2 * calm;
      this.sway.x.step(dt); this.sway.y.step(dt);
      // --- per-plate action (scroll-driven 0..1)
      this.offer.t = ctl.offer || 0; this.offer.step(dt);
      const dv = this.dev; dv.kx.t = dv.ky.t = 0;
      const act = PLATE_ACTIONS[this.name]; if (act) act(this, A, t, ctl, clamp(Av, -2.5, 2.5), calm); else { dv.a.t = Math.sin(t * .6) * .004; }
      if (d.screen && !d.screenStatic) this.lean(this.offer.v);
      for (const k in dv) dv[k].step(dt);
      this.wind.t = ctl.wind || 0; this.wind.step(dt);
      // --- hair tips are towed by the skull and swing past it
      const tow = [this.head.x.v + this.head.a.v * 190, this.head.y.v];
      this.lag.x.t = tow[0]; this.lag.y.t = tow[1]; this.lag.x.vel += (ctl.impulse || 0) * dt * 60;
      this.lag.x.step(dt); this.lag.y.step(dt);
      this.tail = [clamp((this.lag.x.v - tow[0]) * 1.5, -11, 11), clamp((this.lag.y.v - tow[1]) * 1.5, -8, 8)];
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
    /* pointer over the screen: she offers it a touch closer. It grows around the screen's own
       centre, so the hot area never slips out from under the pointer. */
    lean(o) {
      if (Math.abs(o) < .001) return; const s = this.d.screen, P = this.d.device.pivot, g = .016 * o;
      const cx = (s[0][0] + s[1][0] + s[2][0] + s[3][0]) / 4 - P[0], cy = (s[0][1] + s[1][1] + s[2][1] + s[3][1]) / 4 - P[1];
      this.dev.s.t += g; this.dev.x.t -= cx * g; this.dev.y.t -= cy * g;
    }
  }

  /* per-plate actions: what she does as the visitor scrolls through her scene */
  const PLATE_ACTIONS = {
    hero(c, A, t) { c.dev.a.t = -Math.sin(t * .7) * .008 + A * .02; c.dev.y.t = -A * 6; },
    news(c, A, t, ctl, Av, calm) { // the pencil stays on the corner; hand and pencil rock on its tip while she checks the numbers
      const on = smooth(clamp((A - .15) / .35, 0, 1)), beat = Math.sin(t * 5.2) * (.5 + .5 * Math.sin(t * .83)) * on;
      c.dev.a.t = (.02 * beat + Math.sin(t * .8) * .006) * calm + A * .012; c.dev.x.t = c.dev.y.t = 0; c.dev.s.t = 1;
      c.actHead = [-A * 4, A * 5];
    },
    job(c, A, t, ctl, Av, calm) { // she hands the laptop out toward the lens: the near corner comes first, the wrist follows
      const d = c.dev, f = Math.sin(t * 1.1) * calm, g = Math.sin(t * .67 + .8) * calm;
      d.s.t = 1 + A * .058 + f * .004; d.a.t = -A * .024 + g * .0035 + Av * .006;
      d.x.t = -A * 30; d.y.t = A * 9 + f * 1.6;
      d.kx.t = (-A * 2.6 - Av * 1.1 + g * .5) * 1e-5; d.ky.t = (-A * 4.4 - Av * 1.6 + f * .8) * 1e-5;
      c.actHead = [A * 3, A * 2]; c.actTilt = A * .012;
    },
    radar(c, A, t, ctl, Av, calm) { // the phone leaves the shoulder on an arc, top edge leading, and the sea wind picks up
      const d = c.dev, f = Math.sin(t * .8) * calm, g = Math.sin(t * .53 + 1.1) * calm, arc = Math.sin(Math.PI * clamp(A, 0, 1));
      d.s.t = 1 + A * .048 + f * .0035; d.a.t = A * .03 + g * .005 - Av * .011;
      d.x.t = -A * 14 + g * 1.6 - arc * 3; d.y.t = -A * 6 + f * 1.8 + arc * 5;
      d.kx.t = (A * 2.2 + g * .7) * 1e-5; d.ky.t = (A * 4.6 + Av * 2 + f * .9) * 1e-5;
      c.actHead = [-A * 3, A * 3]; c.actTilt = -A * .012;
    },
    look_news(c, A, t) { const w = Math.sin(t * 7) * .5 + .5; c.dev.x.t = Math.sin(t * 3.1) * 3; c.dev.y.t = w * 2; },
    look_job(c, A, t) { c.dev.y.t = -Math.max(0, Math.sin(t * .9)) * 6; c.dev.a.t = -Math.sin(t * .9) * .01; },
    look_radar(c, A, t) { c.dev.y.t = Math.sin(t * .7) * 2; c.dev.a.t = -Math.sin(t * .5) * .008; },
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
      if (this.displayBox && ch.d.mcrop) { // the scene gets its own box: {top, height} and optionally {left, width}
        const { top, height, left = 0, width = f.w } = this.displayBox;
        const [start, end] = ch.d.mcrop;
        const scale = Math.max(width / W, height / H);
        const ox = left + clamp(width / 2 - (start + end) / 2 * scale, width - W * scale, 0);
        const room = height - H * scale, up = ch.d.mrise == null ? .44 : ch.d.mrise;
        return { ox, oy: top + room * up, s: scale };
      }
      if(name==='hero' && f.w/f.h>1.82){
        const s=f.w/W;
        if(this.inset)return {ox:0,oy:this.inset,s}; // header above the head, not across the face
        return {ox:0,oy:Math.max(f.h-H*s,-Math.min(50*s,(H*s-f.h)*.25)),s};
      }
      const mob = f.w / f.h < .9; const foc = (mob ? ch.d.mfocus : ch.d.focus) || [.5, .5];
      if (mob && ch.d.mcrop && this.mobileCrop) { const [x0, x1] = ch.d.mcrop, s = f.w / (x1 - x0), band = f.h * this.mobileCrop; return { ox: -x0 * s, oy: Math.min(56, band - H * s), s }; }
      const zoom = (ch.zoom || 1);
      const s = Math.max(f.w / W, f.h / H) * zoom;
      let ox = f.w * (mob ? .5 : foc[0]) - foc[0] * W * s, oy = f.h * foc[1] - foc[1] * H * s;
      // narrower windows (below 1.58:1) crop the plate, so slide it until face and device clear text and edge
      const n = ch.d.narrow; if (n && !mob) ox = mix(ox, n.left != null ? -n.left * s : f.w - n.right * s, clamp((1.58 - f.w / f.h) / .2, 0, 1));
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
      gl.uniform3f(U.uFace, d.face.c[0], d.face.c[1], d.face.r); gl.uniform1f(U.uMount, d.screen ? (d.screenStatic ? 1 : 2) : 0);
      gl.uniform2f(U.uTilt, ch.dev.kx.v, ch.dev.ky.v); gl.uniform4fv(U.uPoly, ch.poly); gl.uniform4f(U.uBox, ...ch.box);
      gl.uniform4fv(U.uHoldA, ch.holdA); gl.uniform4fv(U.uHoldB, ch.holdB); gl.uniform1f(U.uLift, .3 * clamp(ch.action.v, 0, 1));
      gl.uniform2f(U.uLag, ...(ch.tail || [0, 0]));
      const wind = ch.wind.v;
      gl.uniform4f(U.uHair, (st.hair || 1.5) * (1 + wind * .5), (st.windX || 0) * (1 + wind), (st.windY || 0) * (1 + wind), st.hairSpeed || 1);
      gl.uniform2f(U.uBreath, ch.breath || 0, d.breathAnchor || H);
      const E = d.eyes; gl.uniform1f(U.uEyes, E.length);
      const g = e => { const r = e.ang * Math.PI / 180, x = ch.eye.x.v, y = ch.eye.y.v; return [(x * Math.cos(r) + y * Math.sin(r)) * Math.min(6.5, e.a * .15), (y * Math.cos(r) - x * Math.sin(r)) * Math.min(4, e.a * .08)]; };
      gl.uniform2f(U.uE0c, E[0].c[0], E[0].c[1]); gl.uniform4f(U.uE0, E[0].a, E[0].bt, E[0].bb, E[0].ang); gl.uniform2f(U.uGaze0, ...g(E[0]));
      if (E[1]) { gl.uniform2f(U.uE1c, E[1].c[0], E[1].c[1]); gl.uniform4f(U.uE1, E[1].a, E[1].bt, E[1].bb, E[1].ang); gl.uniform2f(U.uGaze1, ...g(E[1])); }
      ch.lids.forEach((l, i) => { gl.uniform4f(U['uL' + i], ...l.ends); gl.uniform3f(U['uU' + i], ...l.up); gl.uniform3f(U['uD' + i], ...l.low); gl.uniform3f(U['uB' + i], ...l.band); });
      gl.uniform2f(U.uBlink, ch.blink, ch.blinkR); gl.uniform1f(U.uBrow, ch.name === 'about' ? 0 : ch.brow.v - Math.max(ch.blink, ch.blinkR) * 1.2);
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
        const S = d.screen, px = 1 / (3 * v.s * k * ch.dev.s.v), len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
        gl.uniform2f(U.uUIPx, px / len(S[0], S[1]), px / len(S[0], S[3]));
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
