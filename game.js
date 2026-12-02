// ================================================================
//  NUMBER PATH — PewPlay
//  @bg #2b1d14
//  @accent #e8833a
//  @files art.js levels.js
//  Un solo tratto: parti dall'1, passa dai numeri in ordine e riempi
//  ogni casella della griglia. Vassoio di legno, tessere di carta
//  pressata e un nastro di smalto che segue il dito.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store } = PP;
  const A = PP.art;
  const GAME_ID = 'number-path';
  const PACKS = window.NPATH;
  const PACK_DESCS = ['5×5 grids, plenty of numbers', '6×6 grids', '6×6 with fewer numbers to guide you'];

  let pack = 0, frozen = false, G = null, geo = {};

  function load(i) {
    const L = PACKS[pack].lv[i], n = PACKS[pack].n;
    const clueAt = {}; L.c.forEach((c, k) => (clueAt[c] = k));
    G = { idx: i, n, N: n * n, clues: L.c, sol: L.p, clueAt, path: [], drag: false, t: 0, moves: 0, hints: 0, won: false, winT: 0, flash: 0, btns: [] };
    store.set(`cur${pack}`, i);
  }
  function start() {
    const solved = store.get(`solved${pack}`, []), L = PACKS[pack].lv.length;
    let i = store.get(`cur${pack}`, 0); if (solved.includes(i)) { for (let k = 0; k < L; k++) if (!solved.includes((i + k) % L)) { i = (i + k) % L; break; } }
    load(clamp(i, 0, L - 1)); store.set('played', store.get('played', 0) + 1);
  }

  // ── REGOLE ──────────────────────────────────────
  const adj = (a, b) => { const n = G.n; return (Math.abs(a - b) === n) || (Math.abs(a - b) === 1 && Math.floor(a / n) === Math.floor(b / n)); };
  const nextClue = () => G.path.filter(c => c in G.clueAt).length;
  function canEnter(c) {
    if (G.path.includes(c)) return false;
    const last = G.path[G.path.length - 1];
    if (last === undefined || !adj(last, c)) return false;
    if (G.clueAt[last] === G.clues.length - 1) return false; // l'ultimo numero chiude il percorso
    if (c in G.clueAt && G.clueAt[c] !== nextClue()) return false;
    return true;
  }
  function push(c) { G.path.push(c); G.moves++; const k = G.clueAt[c]; if (k !== undefined) { sfx.tone(440 * Math.pow(2, k / 12), 0.12, 'triangle', 0.09); } else sfx.tone(300 + G.path.length * 6, 0.03, 'sine', 0.04); checkWin(); }
  function truncate(i) { if (i < G.path.length - 1) { G.path.length = i + 1; sfx.noise(0.03, 0.04, 900); } }
  function toward(c) {
    // passi successivi in linea retta per i trascinamenti veloci
    for (let guard = 0; guard < 12; guard++) {
      const last = G.path[G.path.length - 1]; if (last === c) return;
      const prev = G.path[G.path.length - 2];
      if (c === prev) { G.path.pop(); return; }
      const idx = G.path.indexOf(c); if (idx >= 0) return truncate(idx);
      const n = G.n, lr = Math.floor(last / n), lc = last % n, cr = Math.floor(c / n), cc = c % n;
      let step;
      if (lr === cr) step = last + Math.sign(cc - lc); else if (lc === cc) step = last + n * Math.sign(cr - lr);
      else step = Math.abs(cc - lc) >= Math.abs(cr - lr) ? last + Math.sign(cc - lc) : last + n * Math.sign(cr - lr);
      if (step === prev) { G.path.pop(); continue; }
      if (!canEnter(step)) { if (G.path.includes(step)) return truncate(G.path.indexOf(step)); return; }
      push(step); if (G.won) return;
    }
  }
  function checkWin() {
    if (G.path.length !== G.N) return;
    if (G.path[G.N - 1] !== G.clues[G.clues.length - 1]) return;
    G.won = true; G.winT = 0; G.drag = false; sfx.win();
    const solved = store.get(`solved${pack}`, []); if (!solved.includes(G.idx)) { solved.push(G.idx); store.set(`solved${pack}`, solved); }
    store.set('total', store.get('total', 0) + 1);
    const bk = `t${pack}_${G.idx}`, best = store.get(bk, 0); if (!best || G.t < best) store.set(bk, G.t);
  }
  function finish() {
    G.shown = true;
    const t = Math.floor(G.t), L = PACKS[pack].lv.length, solved = store.get(`solved${pack}`, []);
    let next = null; for (let k = 1; k <= L; k++) { const j = (G.idx + k) % L; if (!solved.includes(j)) { next = j; break; } } if (next === null && G.idx + 1 < L) next = G.idx + 1;
    PP.result({ title: `Puzzle ${G.idx + 1} solved!`, score: `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`, label: `${PACKS[pack].name} pack`, record: false,
      stats: [{ label: 'Hints', value: G.hints }, { label: 'Solved', value: `${solved.length}/${L}` }],
      buttons: next !== null ? [{ label: 'Next puzzle', onClick: () => { PP.hideMenu(); PP.state = 'playing'; load(next); } }] : [] });
  }
  function hint() {
    if (G.won) return;
    let k = 0; while (k < G.path.length && G.path[k] === G.sol[k]) k++;
    G.path = G.sol.slice(0, Math.min(G.N, Math.max(k, 1) + 4)); G.hints++; sfx.tone(880, 0.1, 'sine', 0.06); checkWin();
  }
  function undo() { if (G.path.length) { G.path.pop(); sfx.click(); } }
  function reset() { G.path = []; sfx.noise(0.06, 0.05, 700); }
  function update(dt) {
    if (!G || frozen) return;
    G.flash = Math.max(0, G.flash - dt);
    if (G.won) { G.winT += dt; if (G.winT > 1.5 && !G.shown) { PP.game.overDelay = 0; finish(); } }
    else if (PP.state === 'playing') G.t += dt;
  }

  // ── DISEGNO ─────────────────────────────────────
  function layout(W, H) {
    const n = G.n, land = W > H * 1.25, top = land ? 74 : 92, bot = land ? 22 : 96;
    const cs = Math.floor(Math.min((W - 36) / n, (H - top - bot) / n, 92));
    const bw = cs * n; geo = { cs, land, x: Math.round((W - bw) / 2 - (land ? 70 : 0)), y: Math.round(top + (H - top - bot - bw) / 2), bw };
  }
  const cxy = c => [geo.x + (c % G.n + 0.5) * geo.cs, geo.y + (Math.floor(c / G.n) + 0.5) * geo.cs];
  function cellAt(p) { const cx = Math.floor((p.x - geo.x) / geo.cs), cy = Math.floor((p.y - geo.y) / geo.cs); return cx >= 0 && cy >= 0 && cx < G.n && cy < G.n ? cy * G.n + cx : -1; }
  function backdrop(ctx, W, H) {
    A.drawSprite(ctx, 'npbg', 0, 0, W, H, (c, w, h) => {
      c.fillStyle = A.pat(c, 'leather', { color: '#3a2618', scale: 1.1 }); c.fillRect(0, 0, w, h);
      const g = c.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.2, w / 2, h / 2, Math.max(w, h) * 0.8); g.addColorStop(0, 'rgba(255,200,140,.08)'); g.addColorStop(1, 'rgba(0,0,0,.55)'); c.fillStyle = g; c.fillRect(0, 0, w, h);
    });
  }
  function board(ctx) {
    const { x, y, bw, cs } = geo, n = G.n, pad = Math.max(10, cs * 0.18);
    A.drawSprite(ctx, `npboard${n}_${cs}`, x - pad, y - pad, bw + pad * 2, bw + pad * 2, (c, w, h) => {
      c.save(); c.shadowColor = 'rgba(0,0,0,.55)'; c.shadowBlur = 0; c.fillStyle = '#6a4024'; c.beginPath(); c.roundRect(0, 0, w, h, pad * 0.9); c.fill(); c.restore();
      c.fillStyle = A.pat(c, 'wood', { color: '#8a5530', scale: 0.7, rings: true }); c.beginPath(); c.roundRect(0, 0, w, h, pad * 0.9); c.fill();
      const lg = c.createLinearGradient(0, 0, 0, h); lg.addColorStop(0, 'rgba(255,230,190,.18)'); lg.addColorStop(1, 'rgba(0,0,0,.25)'); c.fillStyle = lg; c.fill();
      c.fillStyle = 'rgba(30,15,5,.55)'; c.beginPath(); c.roundRect(pad - 3, pad - 3, w - pad * 2 + 6, h - pad * 2 + 6, 6); c.fill();
      const r = A.rng(n * 31 + cs), paper = A.pat(c, 'paper', { color: '#efe2c6', scale: 0.9 });
      for (let i = 0; i < n * n; i++) {
        const tx = pad + (i % n) * cs + 2, ty = pad + Math.floor(i / n) * cs + 2, s = cs - 4;
        c.fillStyle = paper; c.beginPath(); c.roundRect(tx, ty, s, s, cs * 0.12); c.fill();
        c.fillStyle = `rgba(${120 + r() * 40},${90 + r() * 30},50,${0.04 + r() * 0.08})`; c.fill();
        const bg = c.createLinearGradient(tx, ty, tx + s, ty + s); bg.addColorStop(0, 'rgba(255,255,255,.35)'); bg.addColorStop(0.5, 'rgba(255,255,255,0)'); bg.addColorStop(1, 'rgba(80,50,20,.22)');
        c.strokeStyle = bg; c.lineWidth = 2; c.stroke();
      }
    });
  }
  function ribbon(ctx) {
    const P = G.path; if (!P.length) return;
    const cs = geo.cs, w = cs * 0.46, pts = P.map(cxy);
    const col = (i, l) => { const f = P.length > 1 ? i / (G.N - 1) : 0; return `hsl(${28 - f * 30},${78 - f * 10}%,${l}%)`; };
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(40,15,5,.35)'; ctx.lineWidth = w + 4; ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x + 2, y + 4) : ctx.moveTo(x + 2, y + 4))); if (pts.length === 1) ctx.lineTo(pts[0][0] + 2.01, pts[0][1] + 4); ctx.stroke();
    for (let i = 0; i < pts.length; i++) {
      const [x, y] = pts[i], [px, py] = pts[Math.max(0, i - 1)];
      ctx.strokeStyle = col(i, 46); ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(x + (i ? 0 : 0.01), y); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,236,200,.32)'; ctx.lineWidth = w * 0.3; ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x - w * 0.12, y - w * 0.14) : ctx.moveTo(x - w * 0.12, y - w * 0.14))); if (pts.length === 1) ctx.lineTo(pts[0][0] - w * 0.12 + 0.01, pts[0][1] - w * 0.14); ctx.stroke();
    if (G.won) {
      const k = Math.floor(clamp(G.winT / 1.1, 0, 1) * (pts.length - 1)), [x, y] = pts[k];
      A.glow(ctx, x, y, cs * 0.9, 'rgba(255,240,180,.85)');
    } else {
      const [x, y] = pts[pts.length - 1]; ctx.fillStyle = col(pts.length - 1, 70); ctx.beginPath(); ctx.arc(x, y, w * 0.22, 0, 7); ctx.fill();
    }
  }
  function clues(ctx) {
    const cs = geo.cs, r = cs * 0.3, nc = nextClue();
    G.clues.forEach((c, k) => {
      const [x, y] = cxy(c), done = k < nc, isNext = k === nc && !G.won;
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
      const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r); g.addColorStop(0, '#4a3a30'); g.addColorStop(1, '#16100c'); ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.restore();
      if (done) { ctx.strokeStyle = '#f2c060'; ctx.lineWidth = Math.max(2, r * 0.14); ctx.beginPath(); ctx.arc(x, y, r - ctx.lineWidth / 2, 0, 7); ctx.stroke(); }
      if (isNext && (G.flash > 0 ? Math.sin(G.flash * 20) > 0 : true)) { ctx.strokeStyle = G.flash > 0 ? '#ff6a4a' : 'rgba(255,240,200,.55)'; ctx.lineWidth = 2; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.arc(x, y, r + 5, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
      PP.text(String(k + 1), x, y + 1, Math.round(r * 1.05), done ? '#ffe2a0' : '#f4ead8', 'center', 900);
    });
  }
  function draw(ctx, W, H) {
    if (!G) { pack = store.get('pack', 0); load(store.get(`cur${pack}`, 0)); }
    layout(W, H); backdrop(ctx, W, H); board(ctx); ribbon(ctx); clues(ctx);
    const t = Math.floor(G.t);
    PP.text(`${PACKS[pack].name} · Puzzle ${G.idx + 1}`, W / 2, 30, 17, '#f4e6cc', 'center', 900);
    PP.text(`${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}  ·  ${G.path.length}/${G.N} cells`, W / 2, 56, 13, 'rgba(244,230,204,.7)', 'center', 750);
    const bw = Math.min(110, (W - 48) / 3), by = Math.min(H - 70, geo.y + geo.bw + 26), bx = W / 2 - bw * 1.5 - 8;
    G.btns = [['Undo', 'undo'], ['Hint', 'hint'], ['Reset', 'reset']].map(([l, a], i) => ({ ...A.button(ctx, geo.land ? geo.x + geo.bw + 36 : bx + i * (bw + 8), geo.land ? geo.y + geo.bw / 2 - 85 + i * 62 : by, geo.land ? 120 : bw, 46, l, { primary: a === 'hint', color: a === 'hint' ? '#e8833a' : undefined, disabled: G.won }), a }));
    PP.drawFx();
  }

  // ── INPUT ───────────────────────────────────────
  function pointerDown(p) {
    if (!G || frozen || G.won) return;
    for (const b of G.btns) if (A.hit(p, b)) { if (b.a === 'undo') undo(); else if (b.a === 'hint') hint(); else reset(); return; }
    const c = cellAt(p); if (c < 0) return;
    if (!G.path.length) { if (c === G.clues[0]) { G.path = [c]; G.drag = true; sfx.tone(440, 0.1, 'triangle', 0.08); } else G.flash = 0.6; return; }
    const i = G.path.indexOf(c);
    if (i >= 0) { truncate(i); G.drag = true; return; }
    if (canEnter(c)) { push(c); G.drag = true; return; }
    const last = G.path[G.path.length - 1];
    if (c === G.clues[0]) { G.path = [c]; G.drag = true; return; }
    if (Math.floor(c / G.n) === Math.floor(last / G.n) || c % G.n === last % G.n) { toward(c); G.drag = true; }
  }
  function pointerMove(p) { if (!G || !G.drag || G.won || frozen) return; const c = cellAt(p); if (c >= 0 && G.path.length) toward(c); }
  function pointerUp() { if (G) G.drag = false; }
  function keyDown(code) {
    if (!G || G.won) return;
    const d = { ArrowUp: -G.n, ArrowDown: G.n, ArrowLeft: -1, ArrowRight: 1, KeyW: -G.n, KeyS: G.n, KeyA: -1, KeyD: 1 }[code];
    if (d !== undefined) {
      if (!G.path.length) { G.path = [G.clues[0]]; return; }
      const last = G.path[G.path.length - 1], c = last + d;
      if (c < 0 || c >= G.N || !adj(last, c)) return;
      if (c === G.path[G.path.length - 2]) G.path.pop(); else if (canEnter(c)) push(c);
    } else if (code === 'Backspace' || code === 'KeyZ') undo(); else if (code === 'KeyH') hint(); else if (code === 'KeyR') reset();
  }

  function demo(n) {
    pack = n - 1; load([2, 4, 9][n - 1]); frozen = true;
    G.path = G.sol.slice(0, [Math.floor(G.N * 0.45), Math.floor(G.N * 0.75), G.N][n - 1]); G.t = [48, 95, 131][n - 1];
    if (n === 3) { G.won = true; G.winT = 0.6; }
  }
  function icon(c, S) {
    c.fillStyle = '#3a2618'; c.fillRect(0, 0, S, S);
    const n = 4, cs = S * 0.8 / n, o = S * 0.1;
    c.fillStyle = '#8a5530'; c.beginPath(); c.roundRect(o - 6, o - 6, S * 0.8 + 12, S * 0.8 + 12, 10); c.fill();
    for (let i = 0; i < 16; i++) { c.fillStyle = '#efe2c6'; c.beginPath(); c.roundRect(o + (i % 4) * cs + 2, o + Math.floor(i / 4) * cs + 2, cs - 4, cs - 4, 5); c.fill(); }
    const path = [0, 1, 2, 3, 7, 6, 5, 4, 8, 12, 13, 9, 10, 14, 15, 11], P = path.map(i => [o + (i % 4 + 0.5) * cs, o + (Math.floor(i / 4) + 0.5) * cs]);
    c.lineCap = c.lineJoin = 'round'; c.lineWidth = cs * 0.46; c.strokeStyle = '#d8602a'; c.beginPath(); P.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke();
    [[0, '1'], [15, '2']].forEach(([i, t]) => { const [x, y] = P[path.indexOf(i)]; c.fillStyle = '#16100c'; c.beginPath(); c.arc(x, y, cs * 0.3, 0, 7); c.fill(); c.fillStyle = '#f4ead8'; c.font = `900 ${cs * 0.32}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, x, y + 1); });
  }

  PP.run({
    id: GAME_ID,
    title: 'Number Path',
    intro: 'Draw one line that starts at 1, passes through every number in order and fills every square of the grid.\nNo crossing, no skipping.',
    stats: () => [{ label: 'Solved', value: store.get('total', 0), hi: true }, { label: `${PACKS[pack].name}`, value: `${store.get(`solved${pack}`, []).length}/${PACKS[pack].lv.length}` }],
    choices: () => [{ label: 'Pack', style: 'cards', value: pack, onChange: i => { pack = i; store.set('pack', i); PP.showMain(); }, options: PACKS.map((p, i) => ({ label: p.name, desc: PACK_DESCS[i], badge: `${store.get(`solved${i}`, []).length}/${p.lv.length}` })) }],
    playLabel: 'Play',
    pauseText: () => `${PACKS[pack].name} · Puzzle ${G.idx + 1}`,
    init() { pack = store.get('pack', 0); },
    start() { frozen = false; start(); },
    update, draw, pointerDown, pointerMove, pointerUp, keyDown, demo, icon,
  });
})();
