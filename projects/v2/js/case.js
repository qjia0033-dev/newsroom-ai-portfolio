/* Case pages: rigged hero + rigged portrait break, PM / FDE lens, labs. */
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const html = document.documentElement, body = document.body;
  const CASE = body.dataset.case, LOOK = body.dataset.look;
  const isTouch = matchMedia('(hover: none)').matches, reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  /* ---- lens ---- */
  const mast = $('.bar');
  const lightBand = $('.c-hero');
  function matchMast(){
    const edge=lightBand.getBoundingClientRect();
    const at=mast.offsetHeight/2;
    mast.classList.toggle('is-paper',edge.bottom<=at);
  }
  matchMast();
  addEventListener('scroll',matchMast,{passive:true});
  addEventListener('resize',matchMast,{passive:true});
  function setLens(l, scroll) {
    html.dataset.lens = l; try { localStorage.setItem('qj-lens', l); } catch (e) { }
    $$('[data-lens-set]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lensSet === l)));
    if (scroll) history.replaceState(null, '', '#' + l);
  }
  let lens = 'pm'; try { lens = localStorage.getItem('qj-lens') || 'pm'; } catch (e) { }
  const h = location.hash.slice(1); const m = h.match(/^(pm|fde)(?:-(\w+))?$/);
  if (m) lens = m[1];
  setLens(lens);
  $$('[data-lens-set]').forEach(b => b.addEventListener('click', () => setLens(b.dataset.lensSet, true)));
  if (m && m[2]) { const t = document.getElementById(m[2]); if (t) setTimeout(() => t.scrollIntoView({ behavior: 'auto', block: 'start' }), 80); }
  else if (h === 'lab') setTimeout(() => { const t = $('.lab'); t && t.scrollIntoView({ block: 'center' }); }, 80);

  /* ---- reveal + toc ---- */
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
  $$('.rv').forEach(el => io.observe(el));
  const toc = $$('.c-toc a');
  const qio = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) toc.forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + e.target.id)); }), { rootMargin: '-40% 0px -55% 0px' });
  $$('.q').forEach(q => qio.observe(q));

  /* ---- characters ---- */
  const ptr = { x: innerWidth / 2, y: innerHeight / 3, t: -9 };
  addEventListener('pointermove', e => { ptr.x = e.clientX; ptr.y = e.clientY; ptr.t = performance.now() / 1000; }, { passive: true });
  const rigs = [];
  // The art uses the same 1672 × 941 source and safe crop as the project slider.
  const [startX, endX] = window.RIGDATA[CASE].mcrop;
  $('.c-hero').style.setProperty('--frame-height', (94100 / (endX - startX)) + 'vw');
  async function mount(sel, name, opts = {}) {
    const wrap = $(sel); if (!wrap) return; const cv = wrap.querySelector('canvas');
    let st; try { st = new QJRig.Stage(cv, { base: '../v2/', maxDpr: isTouch ? 1.5 : 2, mobileCrop: opts.mobileCrop || 0 }); }
    catch (e) { wrap.style.background = `#000 url(../v2/img/${name}.webp) center/cover`; cv.remove(); return; }
    const ch = await st.add(name); const r = { wrap, st, ch, name, visible: true, live: null, opts };
    if (opts.live) { r.live = await QJLive[opts.live]('../v2/'); r.live.draw(0); st.setUI(name, r.live.canvas); }
    new IntersectionObserver(es => es.forEach(e => r.visible = e.isIntersecting)).observe(wrap);
    rigs.push(r); return r;
  }
  const LIVE = { news: 'newsroom', job: 'jobatlas', radar: 'radar' };
  const trigger = $('.c-back [data-open]');
  const label = trigger.textContent;
  let openPreview;
  trigger.addEventListener('click', () => {
    if (openPreview) return openPreview();
    trigger.setAttribute('aria-busy', 'true');
    trigger.textContent = '正在打开…';
  });
  trigger.disabled = false;
  mount('.c-hero', CASE, { live: LIVE[CASE], hero: true, mobileCrop: .58 }).then(r => {
    if (!r || !r.ch.d.screen) throw new Error('演示画面未就绪');
    const hot = $('.c-hero .hot');
    const open = event => { const d = QJLive.demo(CASE, '../', event ? r.live.step : 0); QJZoom.open({ name: CASE, title: d.title, note: d.note, url: d.url, ext: d.ext || d.url, w: r.live.w, h: r.live.h, source: r.live.canvas, proto: d.proto, quad: () => { const b = r.st.c.getBoundingClientRect(); return r.ch.screenQuad().map(p => { const c = r.st.toCss(CASE, p); return [c[0] + b.left, c[1] + b.top]; }); } }); };
    hot.addEventListener('click', open); hot.addEventListener('keydown', e => { if (e.key==='Enter'||e.key===' '){e.preventDefault();open(e)} });
    r.hot = hot;
    // The first frame supplies the screen geometry for the zoom transition.
    r.onFirstFrame = () => {
      openPreview = open;
      if (trigger.getAttribute('aria-busy') !== 'true') return;
      trigger.removeAttribute('aria-busy');
      trigger.textContent = label;
      open();
    };
  }).catch(error => {
    trigger.removeAttribute('aria-busy');
    trigger.textContent = '演示加载失败';
    trigger.disabled = true;
    console.error(error);
  });
  if (LOOK) mount('.c-break', LOOK);

  let last = performance.now(), clock = 0;
  function loop(now) {
    requestAnimationFrame(loop); if (document.hidden) return;
    const dt = Math.min(.05, (now - last) / 1000); last = now; clock += dt;
    for (const r of rigs) {
      if (!r.visible) continue; const { st, ch, name } = r; st.resize(); st.time += dt;
      const b = r.st.c.getBoundingClientRect();
      st.displayBox = r.opts.hero && getComputedStyle(r.wrap).display === 'grid'
        ? { top: 0, height: b.height } : null;
      const act = r.opts.hero ? clamp(scrollY / (innerHeight * .6), 0, 1) * .8 + .2 : 0;
      const pActive = now / 1000 - ptr.t < 1.6;
      const ctl = { action: reduce ? 0 : act, pointerActive: pActive, pointer: st.toPlate(name, ptr.x - b.left, ptr.y - b.top), gazeGain: reduce ? .5 : 1 };
      if (name === 'radar') ctl.wind = .8;
      if (r.live && !pActive) { const tg = r.live.target(reduce ? 0 : st.time); if (tg) { const pp = ch.uiPoint(tg[0], tg[1]); ctl.target = ch.d.screenStatic ? pp : ch.devicePoint(pp); } }
      ch.update(dt, ctl);
      if (r.live && (r.lt = (r.lt || 0) + dt) > 1 / 30) { r.lt = 0; r.live.draw(reduce ? 0 : st.time); st.setUI(name, r.live.canvas); }
      st.render(name);
      if (r.onFirstFrame) {
        r.onFirstFrame();
        r.onFirstFrame = null;
      }
      if (r.hot) {
        const show = !QJZoom.busy; r.hot.hidden = !show;
        if (show) { const q = ch.screenQuad().map(p => st.toCss(name, p)); r.hot.style.clipPath = `polygon(${q.map(p => p[0].toFixed(1) + 'px ' + p[1].toFixed(1) + 'px').join(',')})`; }
      }
    }
  }
  requestAnimationFrame(loop);
  $$('.c-hero, .c-break').forEach(w => w.addEventListener('click', e => { if (e.target.closest('a,button,.hot')) return; const r = rigs.find(x => x.wrap === w); r && r.ch.poke(); }));

  /* =================== labs =================== */
  // JobAtlas: old vs new recommender, and why the search box stayed
  const jl = $('#lab-match');
  if (jl) {
    const D = JSON.parse($('#lab-data').textContent); const F = Object.fromEntries(D.facts.map(f => [f.id, f]));
    const reqs = jl.querySelector('.reqs'), three = jl.querySelector('.three'), q = jl.querySelector('input'), hits = jl.querySelector('.hits');
    const card = (tag, id, cls) => { const f = F[id]; return `<div class="card ${cls}"><span class="tag">${tag}</span>${f ? `<b>${f.title}</b><p style="font-size:14px">${f.text}</p>` : '<b>没有推荐</b><p style="font-size:14px">规则没有找到足够相似的经历。</p>'}</div>`; };
    function pick(i) {
      const c = D.cases[i]; [...reqs.children].forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
      const ok = id => (id === c.factId) || (id == null && c.factId == null);
      three.innerHTML = card('旧版：拆词匹配', c.previous, ok(c.previous) ? 'good' : 'bad') + card('新版：连续两字才算相同', c.first, ok(c.first) ? 'good' : 'bad') + card(c.factId ? '简历里真正相关的' : '简历里没有这项经历', c.factId, 'good');
    }
    D.cases.forEach((c, i) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = c.text; b.onclick = () => pick(i); reqs.append(b); });
    pick(D.start || 3);
    const find = () => { const s = q.value.trim(); hits.innerHTML = s ? D.facts.filter(f => (f.title + f.text).includes(s)).map(f => `<div><b>${f.title}</b>　${f.text.split(s).join(`<mark>${s}</mark>`)}</div>`).join('') || '<div>简历里没有这段文字。</div>' : ''; };
    q.addEventListener('input', find);
  }
  // Radar: layers on one map
  const rl = $('#lab-layers');
  if (rl) {
    const imgs = rl.querySelectorAll('.ph img'), btns = rl.querySelectorAll('[data-step]'), cap = rl.querySelector('.cap');
    const CAP = ['点黄色的莫里布海滩。','黄色表示垃圾量中等。点左下角的小丑鱼。','这是小丑鱼的资料。点左上角回地图。'];
    const go = i => { imgs.forEach((im, k) => im.style.opacity = k === i ? 1 : 0); btns.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i))); cap.textContent = CAP[i]; };
    const marker=rl.querySelector('.map-step');
    function select(i){
      go(i);
      const {at,tip}=QJLive.beach[i];
      marker.style.left=at[0]*100+'%';marker.style.top=at[1]*100+'%';
      marker.setAttribute('aria-label',tip);marker.onclick=()=>select((i+1)%btns.length);
      imgs.forEach((img,k)=>img.setAttribute('aria-hidden',String(k!==i)));
    }
    btns.forEach((b, i) => b.addEventListener('click', () => select(i))); select(['morib','q3'].includes(m?.[2] || h) ? 1 : 0);
  }
})();
