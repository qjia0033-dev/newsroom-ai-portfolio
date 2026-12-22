/* Homepage director: one fixed stage, four sets, one character.
   hero → (brief) → Newsroom → JobAtlas → Radar Pantai → (method, experience) → about */
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const { clamp, smooth } = window.QJRig;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isTouch = matchMedia('(hover: none)').matches;
  const html = document.documentElement;

  /* ---------- reading lens: AI PM / FDE ---------- */
  const mast = $('.bar');
  // All three panels share the tallest one's height, so the scene keeps its size while they change.
  function levelPanels(){
    const w=$('.work-pin'); w.style.removeProperty('--panel-h');
    w.style.setProperty('--panel-h',Math.max(...$$('.panel').map(p=>p.offsetHeight))+'px');
  }
  const lightBand = $('#experience'), tour = $('#tour'), pin = $('.work-pin');
  function matchMast(){
    const edge=lightBand.getBoundingClientRect();
    const demo=tour.getBoundingClientRect();
    const at=mast.offsetHeight/2;
    // Keep the header transparent on pinned scenes, solid as their text scrolls underneath.
    const leavingProjects=pin.getBoundingClientRect().top<0 && edge.top>at;
    mast.classList.toggle('is-reading',leavingProjects || (demo.top<=mast.offsetHeight && demo.bottom>0));
    mast.classList.toggle('is-paper',edge.top<=at && edge.bottom>at);
  }
  matchMast();
  addEventListener('scroll',matchMast,{passive:true});
  addEventListener('resize',matchMast,{passive:true});
  function setLens(l) {
    html.dataset.lens = l;
    document.title='江倩 Qian Jiang · '+(l==='pm'?'AI 产品经理':'Forward Deployed Engineer')+'作品集';
    document.querySelectorAll('[data-case-link]').forEach(a=>{a.href=a.dataset.caseLink+'#'+l;});
     try { localStorage.setItem('qj-lens', l); } catch (e) { }
    $$('[data-lens-set]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lensSet === l)));
    $$('.panel .btn.lime').forEach(a => a.href = a.getAttribute('href').replace(/#(pm|fde)$/, '#' + l));
    levelPanels();
  }
  let lens = 'pm'; try { lens = localStorage.getItem('qj-lens') || 'pm'; } catch (e) { }
  const requested=new URLSearchParams(location.search).get('role');
  if(['pm','fde'].includes(requested))lens=requested;
  setLens(lens);
  $$('[data-lens-set]').forEach(b => b.addEventListener('click', () => {
    const next = b.dataset.lensSet;
    setLens(next);
    const address = new URL(location.href);
    if (location.protocol !== 'file:') address.searchParams.set('role', next);
    if (address.hash === '#pm' || address.hash === '#fde') address.hash = next;
    if (address.href !== location.href) history.replaceState(history.state, '', address);
  }));

  const key=$('.menu-key'), contents=$('#contents');
  function setMenu(open){
    contents.hidden=!open;
    key.setAttribute('aria-expanded',String(open));
    html.toggleAttribute('data-menu',open);
  }
  key.addEventListener('click',()=>setMenu(contents.hidden));
  document.addEventListener('click',e=>{if (!key.contains(e.target)) setMenu(false)});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!contents.hidden){setMenu(false);key.focus()}});
  const mobile=matchMedia('(max-width:900px)');
  /* Where the scene lives. side: phone in landscape, text left and scene right.
     sheet: portrait phones and narrow desktop windows, scene above and text below.
     Otherwise the full-bleed desktop stage. Same queries as detail.css. */
  const side=matchMedia('(max-width:1100px) and (max-height:500px) and (min-aspect-ratio:3/2)');
  const sheet=matchMedia('(max-width:900px), (max-aspect-ratio:13/10)');
  mobile.addEventListener('change',()=>setMenu(false));
  const bar=$('.bar');
  /* ---------- reveal on scroll ---------- */
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
  $$('.rv').forEach(el => io.observe(el));

  /* ---------- stage ---------- */
  const secs = {}; let sy = scrollY;
  const canvas = $('#stage');
  let stage;
  try { stage = new QJRig.Stage(canvas, { base: 'v2/', maxDpr: isTouch ? 1.5 : 2, mobileCrop: .45 }); }
  catch (e) { fallback(); return; }
  function fallback() {
    canvas.remove(); const f = document.createElement('div'); f.className = 'fallback'; document.body.prepend(f);
    const pick = () => { const y = scrollY; const s = y < secs.work.top - innerHeight * .5 ? 'hero' : y < secs.about.top - innerHeight * .5 ? ['news', 'job', 'radar'][clamp(Math.floor(workX()), 0, 2)] : 'about'; f.style.backgroundImage = `url(v2/img/${s}.webp)`; };
    addEventListener('scroll', pick, { passive: true }); measure(); pick();
  }

  function measure() {
    levelPanels();
    const top = el => el.getBoundingClientRect().top + scrollY;
    secs.hero = { top: 0, h: $('.hero').offsetHeight };
    const w = $('.work'); secs.work = { top: top(w), h: w.offsetHeight };
    const a = $('.about'); secs.about = { top: top(a), h: a.offsetHeight };
  }
  const workX = () => clamp((sy - secs.work.top) / (secs.work.h - innerHeight), 0, 1) * 3;

  /* pointer: gaze, impulses for the QJ tag and hair */
  const ptr = { x: innerWidth * .5, y: innerHeight * .4, t: -9, vx: 0, vy: 0 };
  function onPtr(x, y) { const now = performance.now() / 1000; const dt = Math.max(.008, now - ptr.t); ptr.vx = (x - ptr.x) / dt; ptr.vy = (y - ptr.y) / dt; ptr.x = x; ptr.y = y; ptr.t = now; }
  addEventListener('pointermove', e => onPtr(e.clientX, e.clientY), { passive: true });
  addEventListener('touchmove', e => { const t = e.touches[0]; if (t) onPtr(t.clientX, t.clientY); }, { passive: true });

  /* ---------- live screens ---------- */
  const live = {};
  const loads = [stage.add('hero')];
  Promise.all(loads).then(() => { start(); return Promise.all(['news', 'job', 'radar', 'about'].map(n => stage.add(n))); })
    .then(async () => {
      const [a, b, c] = await Promise.all([QJLive.newsroom('v2/'), QJLive.jobatlas('v2/'), QJLive.radar('v2/')]);
      live.news = a; live.job = b; live.radar = c; $$('[data-open]').forEach(b=>b.disabled=false);
      for (const k in live) { live[k].draw(0); stage.setUI(k, live[k].canvas); }
    }).catch(err => { console.error(err); });

  /* ---------- callouts on the hero ---------- */
  const callouts = $$('.co').map(el => {
    const [x, y] = el.dataset.at.split(',').map(Number), [lx, ly] = el.dataset.l.split(',').map(Number);
    const span = el.querySelector('span'); const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('width', '1'); svg.setAttribute('height', '1'); const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'rgba(255,255,255,.7)'); path.setAttribute('stroke-width', '1'); svg.append(path); el.prepend(svg);
    const ex = lx < 0 ? lx + 6 : lx - 6; path.setAttribute('d', `M0 0L${lx * .45} ${ly}L${ex} ${ly}`);
    span.style.left = (lx < 0 ? lx - 4 : lx + 4) + 'px'; span.style.top = (ly - 12) + 'px'; if (lx < 0) span.style.transform = 'translateX(-100%)';
    const inHead = y < 330; return { el, x, y, inHead };
  });
  setTimeout(() => callouts.forEach((c, i) => setTimeout(() => c.el.classList.add('on'), 140 * i)), 900);

  /* ---------- work: panels, index, hotspot ---------- */
  const heroPin = $('.hero-pin');
  const panels = $$('.panel'), idxLinks = $$('.index a'), hot = $('.hot'), frame = $('.screen-frame'), tapme = $('.tapme'), cursor = $('.cursor');
  const NAMES = ['news', 'job', 'radar'];
  let current = 'hero', hovering = false, pressed = 0;
  function openDemo(name, fromScreen = false) {
    if (QJZoom.busy || !live[name]) return;
    const ch = stage.chars[name], L = live[name], d = QJLive.demo(name, '', fromScreen ? L.step : 0);
    QJZoom.open({
      name, title: d.title, note: d.note, url: d.url, ext: d.ext || d.url, w: L.w, h: L.h, source: L.canvas,
      proto: d.proto,
      quad: () => ch.screenQuad().map(p => stage.toCss(name, p))
    });
  }
  hot.addEventListener('click', () => openDemo(current, true));
  hot.addEventListener('pointerdown', () => { pressed = .5; });
  tapme.addEventListener('click', () => openDemo(current, true)); // the label sits beside the screen and opens the same demo
  hot.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDemo(current, true); } });
  hot.addEventListener('pointerenter', () => { hovering = true; cursor.classList.add('on'); frame.classList.add('on'); });
  hot.addEventListener('pointerleave', () => { hovering = false; cursor.classList.remove('on'); frame.classList.remove('on'); });
  addEventListener('pointermove', e => { cursor.style.transform = `translate(${e.clientX}px,${e.clientY}px)`; }, { passive: true });
  $$('[data-open]').forEach(b => { b.disabled=true; b.addEventListener('click', () => openDemo(b.dataset.open)); });
  function scrollToProject(i,smoothJump=false) {
    measure();
    const y=secs.work.top+(secs.work.h-innerHeight)*((i+.45)/3);
    if(!smoothJump||reduce)sy=y;
    scrollTo({top:y,behavior:smoothJump&&!reduce?'smooth':'instant'});
  }
  function route() {
    const {scene,lens,url}=readRoute()
    if(url){ location.replace(url); return }
    if(lens)setLens(lens)
    const i=NAMES.indexOf(scene)
    if(i>=0)scrollToProject(i)
    else if(scene==='about'){$('#about').scrollIntoView();sy=scrollY}
    else if(scene==='top'){sy=0;scrollTo(0,0)}
  }
  function go(i,smoothJump){
    if(location.hash!=='#'+NAMES[i])history.pushState(null,'','#'+NAMES[i]);
    scrollToProject(i,smoothJump)
  }
  document.addEventListener('click', e=>{
    const link=e.target.closest('a[href^="#"]')
    if(!link||e.defaultPrevented||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return
    const value=link.hash.slice(1)
    if(['pm','fde'].includes(value))setLens(value)
    if(value==='about'||value==='top')sy=value==='top'?0:secs.about.top
    if(value==='tour'){sy=$('#tour').getBoundingClientRect().top+scrollY;}
    const name=value.replace(/^work[:-]/,'')
    const i=['pm','fde','work'].includes(name)?0:NAMES.indexOf(name)
    if(i>=0){e.preventDefault();go(i,!!link.closest('.index'))}
  })
  addEventListener('hashchange',route)
  if (document.readyState==='complete') route(); else window.addEventListener('load',route,{once:true})
  new ResizeObserver(()=>{measure();matchMast()}).observe($('main'))
  // phone: swipe across the stage to change project
  let sx0 = null;
  pin.addEventListener('touchstart', e => { sx0 = [e.touches[0].clientX, e.touches[0].clientY]; }, { passive: true });
  pin.addEventListener('touchend', e => { if (!sx0) return; const t = e.changedTouches[0]; const dx = t.clientX - sx0[0], dy = t.clientY - sx0[1]; sx0 = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4) { const i = clamp(Math.floor(workX()), 0, 2); go(clamp(i + (dx < 0 ? 1 : -1), 0, 2),true); } }, { passive: true });

  // click on her face: she reacts
  canvas.style.pointerEvents = 'none';
  $$('.hero-pin, .about-pin').forEach(p => p.addEventListener('click', e => { if (e.target.closest('a,button')) return; const ch = stage.chars[current]; ch && ch.poke(); }));

  /* ---------- main loop ---------- */
  let last = performance.now(), running = false, uiClock = 0, previewTime = 0; window.__stage = stage;
  const TRANS = { job: 1, radar: 2 };
  function start() { if (running) return; running = true; measure(); requestAnimationFrame(loop); }
  addEventListener('resize', () => { measure(); }, { passive: true });
  if (document.fonts) document.fonts.ready.then(measure);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { last = performance.now(); } });
  function loop(now) {
    requestAnimationFrame(loop);
    if (document.hidden) return;
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    sy += (scrollY - sy) * (1 - Math.exp(-dt * (reduce ? 40 : 9)));
    stage.resize(); stage.time += dt;
    const vh = innerHeight;
    // which set is on stage?
    let a = 'hero', b = null, mix = 0, mode = 0, act = 0, panelOn = -1;
    if (sy > secs.work.top - vh && sy < secs.about.top - vh) {
      const x = workX(), i = clamp(Math.floor(x), 0, 2), l = x - i;
      a = NAMES[i]; act = smooth(clamp((l - .12) / .55, 0, 1));
      if (i > 0 && l < .16 && !reduce) { b = a; a = NAMES[i - 1]; mix = smooth(l / .16); mode = TRANS[b]; }
      panelOn = b && mix < .5 ? i-1 : i;
      idxLinks.forEach((el, k) => { el.style.setProperty('--p', clamp(x - k, 0, 1).toFixed(3)); el.classList.toggle('on', k === panelOn); });
    } else if (sy >= secs.about.top - vh) { a = 'about'; act = clamp((sy - secs.about.top) / vh, 0, 1); }
    else { act = clamp(sy / (vh * .7), 0, 1); }
    // visible at all? (solid sections can cover the whole viewport)
    const covered = $$('.solid,.paper').some(s => { const r = s.getBoundingClientRect(); return r.top <= 0 && r.bottom >= vh; });
    panels.forEach((p,k)=>{if(p.classList.contains('on')!==(k===panelOn)){p.classList.toggle('on',k===panelOn);p.inert=k!==panelOn;}});
    const name = mix > .5 ? b : a;
    if(name!==current)previewTime=0;
    else if(!covered && !reduce && !QJZoom.busy)previewTime+=dt;
    current = name;
    stage.displayBox=null; stage.inset=side.matches?bar.offsetHeight:0;
    if(panelOn>=0 && side.matches){
      const top=bar.offsetHeight, left=panels[panelOn].offsetWidth;
      stage.displayBox={top,height:pin.offsetHeight-top,left,width:pin.offsetWidth-left};
    } else if(panelOn>=0 && sheet.matches){
      const top=bar.offsetHeight;
      stage.displayBox={top,height:pin.offsetHeight-panels[panelOn].offsetHeight-top};
    }
    pressed=Math.max(0,pressed-dt);
    // pointer
    const pActive = now / 1000 - ptr.t < 1.6 && !isTouch || (isTouch && now / 1000 - ptr.t < 2.5);
    const speed = reduce?0:Math.hypot(ptr.vx, ptr.vy); ptr.vx *= .9; ptr.vy *= .9;
    for (const n of [a, b]) {
      if (!n) continue; const ch = stage.chars[n]; if (!ch || !ch.ready) continue;
      const ctl = { action: reduce ? 0 : (n === name ? act : 0), pointerActive: pActive, pointer: stage.toPlate(n, ptr.x, ptr.y), gazeGain: reduce ? .5 : 1, calm: reduce, offer: n === name && !reduce && !QJZoom.busy && (hovering || pressed > 0) ? 1 : 0 };
      if (n === 'hero') { ctl.impulse = clamp(ptr.vx / 600, -3, 3) * (pActive ? 1 : 0); ctl.wind = clamp(speed / 2500, 0, 1.2); }
      if (n === 'radar') ctl.wind = .4 + act * .9;
      const L = live[n];
      if (L && !pActive) { const tg = L.target(previewTime); if (tg) { const pp = ch.uiPoint(tg[0], tg[1]); ctl.target = ch.d.screenStatic ? pp : ch.devicePoint(pp); } }
      if (covered) continue;
      ch.update(dt, ctl);
    }
    if (!covered) {
      // update live screens ~30 fps
      uiClock += dt; if (uiClock > 1 / 30) { uiClock = 0; for (const n of [a, b]) if (n && live[n]) { live[n].draw(previewTime); stage.setUI(n, live[n].canvas); } }
      for (const n of [a, b]) if (n && stage.chars[n]) stage.chars[n].uiGain = hovering && n === name ? 1.08 : 1;
      if (stage.chars[a] && stage.chars[a].ready && (!b || (stage.chars[b] && stage.chars[b].ready))) stage.render(a, b, mix, mode);
    }
    const heroFade=clamp((sy - vh*.36)/(vh*.46),0,1);
    heroPin.style.opacity=String(1-heroFade);
    heroPin.inert=heroFade>=.99;
    // hero callouts follow the warped character
    if (a === 'hero' && !covered) {
      const ch = stage.chars.hero, fade = 1 - clamp(sy / (vh * .38), 0, 1);
      callouts.forEach(c => {
        let px = c.x, py = c.y;
        if (c.inHead) { px += ch.head.x.v + ch.sway.x.v; py += ch.head.y.v + ch.sway.y.v; }
        const [x, y] = stage.toCss('hero', [px, py]);
        c.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; c.el.style.opacity = c.el.classList.contains('on') ? fade : 0;
      });
    }
    // screen hotspot over the device
    const ch = stage.chars[name];
    const showHot = panelOn >= 0 && mix === 0 && ch && ch.d.screen && live[name] && !QJZoom.busy;
    hot.hidden = !showHot; if (!showHot) { frame.classList.remove('on'); cursor.classList.remove('on'); hovering = false; tapme.classList.remove('on'); }
    if (showHot) {
      const hint = QJLive.hint(name,live[name].step);
      if(tapme.textContent!==hint){
        tapme.textContent=hint; cursor.querySelector('span').textContent=hint;
        hot.setAttribute('aria-label',hint);
      }
      const offsetY=pin.getBoundingClientRect().top;
      const q = ch.screenQuad().map(p => {const [x,y]=stage.toCss(name,p); return [x,y-offsetY]});
      hot.style.clipPath = `polygon(${q.map(p => p[0].toFixed(1) + 'px ' + p[1].toFixed(1) + 'px').join(',')})`;
      const m = QJRig.homography([[0, 0], [100, 0], [100, 100], [0, 100]], q);
      frame.style.transform = `matrix3d(${m[0]},${m[3]},0,${m[6]},${m[1]},${m[4]},0,${m[7]},0,0,1,0,${m[2]},${m[5]},0,${m[8]})`;
      if (isTouch) { // the label hangs under the screen's lower edge, on bezel or keyboard, never on the picture
        const [bl, br] = [q[3], q[2]], L = Math.hypot(br[0] - bl[0], br[1] - bl[1]) || 1;
        const nx = -(br[1] - bl[1]) / L, ny = (br[0] - bl[0]) / L, w = tapme.offsetWidth, h = tapme.offsetHeight;
        const off = (Math.abs(nx) * w + Math.abs(ny) * h) / 2 + 3, box = stage.displayBox;
        const x0 = box && box.left || 0, y1 = box ? box.top + box.height : pin.offsetHeight;
        tapme.style.left = clamp((bl[0] + br[0]) / 2 + nx * off, x0 + w / 2 + 8, pin.offsetWidth - w / 2 - 8).toFixed(1) + 'px';
        tapme.style.top = Math.min((bl[1] + br[1]) / 2 + ny * off, y1 - h / 2 - 4).toFixed(1) + 'px';
        tapme.classList.toggle('on', act > .2 && act < .9);
      }
    }
  }
})();
