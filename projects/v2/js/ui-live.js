/* Live product screens: the real UI screenshots, with what she is doing drawn on top.
   Each screen returns a gaze target (UI uv) so her eyes follow the thing being checked. */
(function () {
  'use strict';
  const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const seg = (t, a, b) => Math.max(0, Math.min(1, (t - a) / (b - a)));
  const RED = '#d4141c', LIME = '#c8ff3d';
  const load = (base, rel) => window.QJRig.loadImg(window.QJRig.asset(base, rel));

  function pencilRing(ctx, cx, cy, rx, ry, p, w = 4, rot = -.12) { // hand-drawn ellipse, p = 0..1 progress
    if (p <= 0) return; ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot); ctx.beginPath();
    const n = 48, end = p * 1.12;
    for (let i = 0; i <= n * end; i++) { const a = -2.2 + (i / n) * Math.PI * 2; const j = 1 + .05 * Math.sin(i * .9) + (i / n) * .06; const x = Math.cos(a) * rx * j, y = Math.sin(a) * ry * j; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.strokeStyle = RED; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.globalAlpha = .92; ctx.stroke(); ctx.restore();
  }
  function pencilLine(ctx, pts, p, w = 4) {
    if (p <= 0) return; ctx.save(); ctx.beginPath(); ctx.strokeStyle = RED; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.globalAlpha = .92;
    let total = 0; const L = []; for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); L.push(d); total += d; }
    let left = total * p; ctx.moveTo(...pts[0]);
    for (let i = 1; i < pts.length && left > 0; i++) { const k = Math.min(1, left / L[i - 1]); ctx.lineTo(pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * k, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * k); left -= L[i - 1]; }
    ctx.stroke(); ctx.restore();
  }

  /* ---- Newsroom AI: she proofreads the headline against the source ---- */
  async function newsroom(base) {
    const img = await load(base, 'img/ui/newsroom.webp');
    const c = document.createElement('canvas'); c.width = 1440; c.height = 900; const ctx = c.getContext('2d');
    const P = { head12: [545, 278], strike: [[305, 282], [508, 274]], chip: [1005, 272], src12: [1294, 476], title: [405, 230] };
    const T = 10.5;
    return {
      canvas: c, w: 1440, h: 900, period: T,
      draw(t) {
        const k = t % T; ctx.drawImage(img, 0, 0);
        const fade = 1 - seg(k, 9.4, 10.3);
        ctx.save(); ctx.globalAlpha = fade;
        pencilRing(ctx, ...P.head12, 42, 30, ease(seg(k, .6, 1.4)));
        if (k > 1.6 && k < 3) { ctx.save(); ctx.strokeStyle = RED; ctx.lineWidth = 3; ctx.globalAlpha = .5 + .5 * Math.sin(k * 14); ctx.strokeRect(978, 253, 54, 38); ctx.restore(); }
        pencilRing(ctx, ...P.src12, 26, 20, ease(seg(k, 3.0, 3.7)), 3.5);
        pencilLine(ctx, [[590, 300], [760, 380], [1100, 470], [1262, 478]], ease(seg(k, 3.6, 4.6)), 2.6);
        pencilLine(ctx, P.strike, ease(seg(k, 5.0, 5.7)), 5);
        const wp = ease(seg(k, 5.8, 7.0));
        if (wp > 0) {
          ctx.save(); ctx.translate(300, 236); ctx.rotate(-.035); ctx.fillStyle = RED; ctx.font = '700 34px "PingFang SC","Noto Sans CJK SC",sans-serif';
          const s = '第三季度已开'; const n = Math.ceil(s.length * wp); ctx.fillText(s.slice(0, n), 0, 0);
          pencilLine(ctx, [[-6, 10], [6, -2], [18, 10]], 1, 3); ctx.restore();
        }
        if (k > 7.2) { ctx.save(); ctx.globalAlpha = seg(k, 7.2, 7.6) * fade; ctx.fillStyle = '#111'; ctx.fillRect(1192, 118, 130, 46); ctx.fillStyle = '#fff'; ctx.font = '600 21px "PingFang SC","Noto Sans CJK SC",sans-serif'; ctx.fillText('退回修改', 1215, 149); ctx.restore(); }
        ctx.restore();
      },
      target(t) { // UI uv she looks at
        const k = t % T, px = k < 1.6 ? P.head12 : k < 3 ? P.chip : k < 4.8 ? P.src12 : k < 7.2 ? P.title : k < 8.4 ? [1257, 141] : null;
        return px ? [px[0] / 1440, px[1] / 900] : null;
      },
      tapAt(t) { const k = t % T; return (k > .6 && k < 1.4) || (k > 3 && k < 3.7) || (k > 5 && k < 7); }
    };
  }

  /* ---- JobAtlas: follow one interview question back to the resume line ---- */
  async function jobatlas(base) {
    const img = await load(base, 'img/ui/jobatlas.webp');
    const c = document.createElement('canvas'); c.width = 1440; c.height = 980; const ctx = c.getContext('2d');
    const N = { core: [675, 520], prio: [979, 350], need: [830, 432], talk: [976, 537], cite: [840, 620], ref: [1031, 697], hit: [363, 617], kb: [333, 431], tickets: [188, 522], gray: [467, 817], rollout: [595, 700], online: [494, 470] };
    const chains = [['prio', 'need', 'talk'], ['hit', 'online', 'kb', 'tickets'], ['ref', 'cite', 'talk']];
    const T = 3.6 * chains.length;
    return {
      canvas: c, w: 1440, h: 980, period: T,
      draw(t) {
        ctx.drawImage(img, 0, 0);
        const k = t % T, i = Math.floor(k / 3.6), l = k - i * 3.6, ch = chains[i];
        ctx.save(); ctx.globalAlpha = 1 - seg(l, 3.1, 3.55);
        ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillRect(282, 300, 1138, 600);
        for (let j = 1; j < ch.length; j++) {
          const a = N[ch[j - 1]], b = N[ch[j]], p = ease(seg(l, .25 + j * .45, .75 + j * .45));
          if (p <= 0) continue; ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p);
          ctx.strokeStyle = '#111'; ctx.lineWidth = 5; ctx.stroke(); ctx.strokeStyle = LIME; ctx.lineWidth = 2.5; ctx.stroke();
        }
        ch.forEach((n, j) => {
          const p = seg(l, .1 + j * .45, .45 + j * .45); if (p <= 0) return; const [x, y] = N[n];
          ctx.beginPath(); ctx.arc(x, y, 16 + 10 * ease(p), 0, Math.PI * 2); ctx.strokeStyle = '#111'; ctx.lineWidth = 3; ctx.stroke();
          ctx.beginPath(); ctx.arc(x, y, 16 + 10 * ease(p), 0, Math.PI * 2 * ease(p)); ctx.strokeStyle = LIME; ctx.lineWidth = 3; ctx.stroke();
        });
        ctx.restore();
      },
      target(t) { const k = t % T, i = Math.floor(k / 3.6), l = k - i * 3.6, ch = chains[i]; const j = Math.min(ch.length - 1, Math.floor(Math.max(0, l - .1) / .45)); const p = N[ch[j]]; return [p[0] / 1440, p[1] / 980]; }
    };
  }

  /* ---- Radar Pantai: map → marine-life layer → Pantai Morib → clownfish ---- */
  async function radar(base) {
    const imgs = await Promise.all(['img/ui/radar-map.webp', 'img/ui/radar-morib.webp', 'img/ui/radar-fish.webp'].map(s => load(base, s)));
    const w = 603, h = 1311; const c = document.createElement('canvas'); c.width = w; c.height = h; const ctx = c.getContext('2d');
    const steps = [{ img: 0, dur: 2.6, tap: [.73, .165] }, { img: 0, dur: 1.6, tap: [.575, .71] }, { img: 1, dur: 2.2, tap: [.33, .545] }, { img: 2, dur: 3.2, tap: null }];
    const T = steps.reduce((s, x) => s + x.dur, 0);
    return {
      canvas: c, w, h, period: T,
      draw(t) {
        let k = t % T, i = 0; while (k > steps[i].dur) { k -= steps[i].dur; i++; }
        const s = steps[i], prev = steps[(i + steps.length - 1) % steps.length];
        const push = ease(seg(k, 0, .38)), cur = imgs[s.img], old = imgs[prev.img];
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
        if (cur !== old && push < 1) { ctx.drawImage(old, -w * .3 * push, 0, w, h); ctx.fillStyle = `rgba(0,0,0,${.25 * push})`; ctx.fillRect(0, 0, w, h); ctx.drawImage(cur, w * (1 - push), 0, w, h); }
        else ctx.drawImage(cur, 0, 0, w, h);
        if (s.tap) { const p = seg(k, s.dur - .9, s.dur - .2); if (p > 0) { const [x, y] = [s.tap[0] * w, s.tap[1] * h];
          ctx.beginPath(); ctx.arc(x, y, 18 + 40 * p, 0, Math.PI * 2); ctx.strokeStyle = `rgba(20,20,20,${.7 * (1 - p)})`; ctx.lineWidth = 4; ctx.stroke();
          ctx.beginPath(); ctx.arc(x, y, 18, 0, Math.PI * 2); ctx.fillStyle = `rgba(200,255,61,${.85 * (1 - p * .6)})`; ctx.fill(); } }
      },
      target() { return null; }
    };
  }

  window.QJLive = { newsroom, jobatlas, radar };
})();
