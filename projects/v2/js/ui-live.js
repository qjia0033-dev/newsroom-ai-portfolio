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
    ctx.strokeStyle = RED; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.globalAlpha *= .92; ctx.stroke(); ctx.restore();
  }
  function pencilLine(ctx, pts, p, w = 4) {
    if (p <= 0) return; ctx.save(); ctx.beginPath(); ctx.strokeStyle = RED; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.globalAlpha *= .92;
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
        const k = t % T; ctx.drawImage(img, 0, 0, c.width, c.height);
        const fade = 1 - seg(k, 9.4, 10.3);
        ctx.save(); ctx.globalAlpha = fade;
        pencilRing(ctx, ...P.head12, 42, 30, ease(seg(k, .6, 1.4)));
        if (k > 1.6 && k < 3) { ctx.save(); ctx.strokeStyle = RED; ctx.lineWidth = 3; ctx.globalAlpha = .7; ctx.strokeRect(978, 253, 54, 38); ctx.restore(); }
        pencilRing(ctx, ...P.src12, 26, 20, ease(seg(k, 3.0, 3.7)), 3.5);
        pencilLine(ctx, [[590, 300], [760, 380], [1100, 470], [1262, 478]], ease(seg(k, 3.6, 4.6)), 2.6);
        pencilLine(ctx, P.strike, ease(seg(k, 5.0, 5.7)), 5);
        const wp = ease(seg(k, 5.8, 7.0));
        if (wp > 0) {
          ctx.save(); ctx.translate(300, 236); ctx.rotate(-.035); ctx.fillStyle = RED; ctx.font = '700 34px "PingFang SC","Noto Sans CJK SC",sans-serif';
          const s = '第三季度新开'; const n = Math.ceil(s.length * wp); ctx.fillText(s.slice(0, n), 0, 0);
          pencilLine(ctx, [[-6, 10], [6, -2], [18, 10]], 1, 3); ctx.restore();
        }
        if (k > 7.2) {
          ctx.strokeStyle = RED; ctx.lineWidth = 4; ctx.globalAlpha = seg(k, 7.2, 7.6) * fade;
          ctx.strokeRect(1162, 89, 100, 37);
        }
        ctx.restore();
      },
      target(t) { // UI uv she looks at
        const k = t % T, px = k < 1.6 ? P.head12 : k < 3 ? P.chip : k < 4.8 ? P.src12 : k < 7.2 ? P.title : k < 8.4 ? [1212, 107] : null;
        return px ? [px[0] / 1440, px[1] / 900] : null;
      },
      tapAt(t) { const k = t % T; return (k > .6 && k < 1.4) || (k > 3 && k < 3.7) || (k > 5 && k < 7); }
    };
  }

  /* ---- JobAtlas: follow one interview question back to the resume line ---- */
  async function jobatlas(base) {
    const img = await load(base, 'img/ui/jobatlas.webp');
    const c = document.createElement('canvas'); c.width = 1440; c.height = 980; const ctx = c.getContext('2d');
    // These are full-image coordinates. Follow the evidence for the first practice question.
    const points = [[1203,756], [1257,536], [1111,433], [1259,348]];
    const T = 7;
    return {
      canvas: c, w: c.width, h: c.height, period: T,
      draw(t) {
        const k = t % T;
        ctx.drawImage(img, 0, 0, c.width, c.height);
        ctx.save();
        ctx.globalAlpha = 1 - seg(k, 5.9, T);
        ctx.lineCap = 'round';
        const trace = () => {
          ctx.strokeStyle = '#171915'; ctx.lineWidth = 7; ctx.stroke();
          ctx.strokeStyle = LIME; ctx.lineWidth = 3.5; ctx.stroke();
        };
        points.forEach(([x,y],i) => {
          const p = ease(seg(k, i + .15, i + .56));
          if (!p) return;
          ctx.beginPath(); ctx.arc(x,y,23,-Math.PI/2,2*Math.PI*p-Math.PI/2); trace();
          const f = ease(seg(k, i + .56, i + 1.15));
          if (!f || !points[i+1]) return;
          const dx = points[i+1][0]-x, dy = points[i+1][1]-y, inset = 23/Math.hypot(dx,dy);
          const end = inset + f * (1-2*inset);
          ctx.beginPath(); ctx.moveTo(x+dx*inset,y+dy*inset); ctx.lineTo(x+dx*end,y+dy*end); trace();
        });
        if(k>4) {
          const p=ease(seg(k,4,4.8));
          ctx.beginPath(); ctx.moveTo(1217,400);ctx.lineTo(1217+82*p,400);trace();
          if(k>4.9){ctx.strokeStyle=LIME;ctx.lineWidth=4;ctx.strokeRect(1277,97,117,38)}
        }
        ctx.restore();
      },
      target(t) {
        const k=t%T, pt=k>4.9?[1335,116]:points[Math.min(Math.floor(k),3)];
        return [pt[0]/c.width, pt[1]/c.height];
      }
    };
  }

  // The device, walkthrough and case study use the same three map states.
  const beach = [
    { file: 'radar-map', at:[348/603,933/1311], tag:'打开地图', tip:'点黄色的莫里布海滩（Pantai Morib）。', alt:'已显示海洋生物的海滩地图' },
    { file: 'radar-morib', at:[201/603,716/1311], tag:'看莫里布', tip:'中间是垃圾等级。点左下角的小丑鱼。', alt:'莫里布海滩的垃圾等级和周围物种' },
    { file: 'radar-fish', at:[63/603,99/1311], tag:'看小丑鱼', tip:'小丑鱼资料页。截图无法输入，点左上角返回地图。', alt:'小丑鱼介绍，物种资料不代表当地目击记录' }
  ];
  async function radar(base) {
    const imgs = await Promise.all(beach.map(s=>load(base,'img/ui/'+s.file+'.webp')));
    const w=603, h=1311, c=document.createElement('canvas');
    c.width=w; c.height=h;
    const ctx=c.getContext('2d'), seconds=3.8;
    let i=0;
    return {
      canvas:c, w,h,period:seconds*beach.length,
      get step(){return i},
      draw(t){
        i=Math.floor(t/seconds)%beach.length;
        ctx.drawImage(imgs[i],0,0,w,h);
        const p=seg(t%seconds,seconds-1.35,seconds-.16);
        if(p>0 && p<1){
          const [x,y]=beach[i].at;
          ctx.save();ctx.translate(x*w,y*h);
          ctx.globalAlpha=Math.sin(Math.PI*p);
          ctx.beginPath();ctx.arc(0,0,20+26*p,0,Math.PI*2);
          ctx.strokeStyle='#232619';ctx.lineWidth=9;ctx.stroke();
          ctx.strokeStyle=LIME;ctx.lineWidth=5;ctx.stroke();ctx.restore();
        }
      },
      target(t){return beach[Math.floor(t/seconds)%beach.length].at;}
    };
  }
  function demo(name, base, step = 0) {
    switch(name) {
      case 'news':return { title:'Newsroom AI · 核对开店时间', note:'点 12 对照来稿，修改不会发布', url:base+'newsroom/demo/index.html#figures' };
      case 'job':return { title:'JobAtlas · 客服访谈', note:'点「开始练习」试答第一题，刷新清空', url:base+'jobs/demo/JobAtlas.html#preparation' };
      case 'radar':return { title:'Radar Pantai · 地图截图', note:'跟随圆圈查看莫里布海滩和小丑鱼', ext:'https://team04-marine-observation-frontend.onrender.com/map', proto:()=>QJZoom.radarProto(base,step) };
    }
  }
  function hint(name, step){
    if(name==='news')return '核对 12 家';
    if(name==='job')return '练客服访谈题';
    return beach[step].tag;
  }
  window.QJLive = { newsroom, jobatlas, radar, beach, demo, hint };
})();
