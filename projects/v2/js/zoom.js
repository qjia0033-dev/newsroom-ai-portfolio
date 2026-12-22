/* Click the screen → the screen itself flies out of the scene (perspective-correct,
   corner by corner) and becomes the real, running product. */
(function () {
  'use strict';
  const { homography } = window.QJRig;
  const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const root = document.querySelector('.zoom');
  if (!root) return;
  const veil = root.querySelector('.veil'), shot = root.querySelector('.shot'), viewer = root.querySelector('.viewer');
  const body = viewer.querySelector('.v-body');
  let state = null, raf = 0;

  function m3d(w, h, quad) {
    const m = homography([[0, 0], [w, 0], [w, h], [0, h]], quad);
    return `matrix3d(${m[0]},${m[3]},0,${m[6]},${m[1]},${m[4]},0,${m[7]},0,0,1,0,${m[2]},${m[5]},0,${m[8]})`;
  }
  function targetRect() {
    const vw = innerWidth, vh = innerHeight, mob = vw < 900;
    const x = mob ? 0 : Math.round(vw * .035), y = mob ? 0 : Math.round(vh * .05);
    return { x, y, w: vw - 2 * x, h: vh - 2 * y };
  }
  function layoutViewer() { const r = targetRect(); Object.assign(viewer.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' }); return r; }
  function rectQuad(r, w, h, fit) { // where the product image sits inside the viewer body (below the 42px header)
    const barH = viewer.querySelector('header').getBoundingClientRect().height; const top = r.y + barH, bh = r.h - barH; let qw = r.w, qh = bh;
    if (fit) { const s = Math.min(r.w / w, bh / h); qw = w * s; qh = h * s; }
    const x = r.x + (r.w - qw) / 2, y = top + (bh - qh) / 2;
    return [[x, y], [x + qw, y], [x + qw, y + qh], [x, y + qh]];
  }
  function animate(from, to, dur, done) {
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)dur=1;
    cancelAnimationFrame(raf); const t0 = performance.now(); const { w, h } = state;
    const step = now => {
      const k = Math.min(1, (now - t0) / dur), e = ease(k);
      const q = from().map((p, i) => [p[0] + (to()[i][0] - p[0]) * e, p[1] + (to()[i][1] - p[1]) * e]);
      shot.style.transform = m3d(w, h, q);
      veil.style.opacity = String(state.dir > 0 ? e * .94 : (1 - e) * .94);
      if (k < 1) raf = requestAnimationFrame(step); else done && done();
    };
    raf = requestAnimationFrame(step);
  }

  function open(o) {
    // o: {name, title, note, url, ext, proto, w, h, source (canvas), quad: () => [[x,y]x4]}
    if (state) return;
    state = Object.assign({ dir: 1, opener: document.activeElement }, o);
    root.classList.add('open'); root.setAttribute('aria-hidden', 'false'); document.documentElement.style.overflow = 'hidden';
    shot.innerHTML = ''; const c = document.createElement('canvas'); c.width = o.w; c.height = o.h; c.getContext('2d').drawImage(o.source, 0, 0, o.w, o.h); shot.append(c);
    Object.assign(shot.style, { width: o.w + 'px', height: o.h + 'px', display: 'block', opacity: '1' });
    viewer.classList.remove('on'); body.innerHTML = '';
    viewer.querySelector('.v-name').textContent = o.title; viewer.querySelector('.v-note').textContent = o.note || '';
    const ext = viewer.querySelector('.v-ext'); ext.href = o.ext || o.url || '#'; ext.textContent = o.proto ? '打开团队地图 ↗' : '新窗口打开 ↗'; ext.style.display = (o.ext || o.url) ? '' : 'none';
    const r = layoutViewer(); const q0 = o.quad();
    const q1 = rectQuad(r, o.w, o.h, !!o.proto);
    o.onOpen && o.onOpen();
    animate(() => q0, () => q1, 980, () => {
      viewer.classList.add('on');
      if (o.proto) { body.append(o.proto()); shot.style.opacity = '0'; }
      else {
        const f = document.createElement('iframe'); f.src = o.url; f.title = o.title + ' 演示'; f.setAttribute('allow', 'clipboard-write');
        f.addEventListener('load', () => setTimeout(() => { shot.style.transition = 'opacity .45s'; shot.style.opacity = '0'; }, 120), { once: true });
        setTimeout(() => { shot.style.transition = 'opacity .45s'; shot.style.opacity = '0'; }, 2600);
        body.append(f);
      }
      viewer.querySelector('.v-close').focus({ preventScroll: true });
    });
  }
  function close() {
    if (!state || state.closing) return; state.closing = true; state.dir = -1;
    const o = state; shot.style.transition = 'none'; shot.style.opacity = '1'; viewer.classList.remove('on');
    const r = layoutViewer(); const q1 = rectQuad(r, o.w, o.h, !!o.proto);
    animate(() => q1, () => o.quad(), 820, () => {
      root.classList.remove('open'); root.setAttribute('aria-hidden', 'true'); shot.style.display = 'none'; body.innerHTML = '';
      document.documentElement.style.overflow = ''; o.onClose && o.onClose(); state = null; o.opener?.focus({preventScroll:true});
    });
  }
  viewer.querySelector('.v-close').addEventListener('click', close);
  addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  addEventListener('resize', () => { if (state && !state.closing) { const r = layoutViewer(); shot.style.transform = m3d(state.w, state.h, rectQuad(r, state.w, state.h, !!state.proto)); } });

  /* Radar Pantai phone prototype, built from the real app screens */
  function radarProto(base, start) {
    const wrap = document.createElement('div'); wrap.className = 'proto';
    wrap.innerHTML = '<div class="ph"><img><button type="button"></button></div><p aria-live="polite"></p>';
    const img = wrap.querySelector('img'), btn = wrap.querySelector('button'), cap = wrap.querySelector('p');
    const steps = QJLive.beach;
    let i=start;
    function show(){
      const s=steps[i];
      img.src=base+'v2/img/ui/'+s.file+'.webp'; img.alt=s.alt;
      btn.style.left=s.at[0]*100+'%'; btn.style.top=s.at[1]*100+'%';
      const tip=(i+1)+' / '+steps.length+' · '+s.tip;
      btn.setAttribute('aria-label',tip);
      cap.textContent=tip+'　（团队截图 · 地图数据 © OpenStreetMap）';
    }
    btn.addEventListener('click',()=>{i=(i+1)%steps.length;show()});
    show(); return wrap;
  }

  window.QJZoom = { open, close, radarProto, get busy() { return !!state; } };
})();
