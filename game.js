// ================================================================
//  NUMBER PATH — PewPlay (originale PewPlay, revisionato 14/12/2026)
//  Mantenuti: 56 puzzle in 3 pack (Small 5x5 x21, Medium 6x6 x17,
//  Tricky 6x6 x18, levels.js invariato; soluzione unica verificata
//  con solver esaustivo 56/56), regole one-stroke (da 1, numeri in
//  ordine, ogni casella una volta, ultimo numero chiude), drag con
//  passi interpolati, tap sul tratto per tagliare, Hint che tiene il
//  prefisso giusto e aggiunge 4 caselle, tempo e best per puzzle,
//  vecchie chiavi number-path:pack/cur<p>/solved<p>/played/total/
//  t<p>_<i>/muted con stessi formati.
//  Nuovi: guscio pp-start/pp-panel + ui/ comune, tema chiaro/scuro,
//  HUD DOM (modalita' alto-sinistra, Cells/Next grandi alto-centro,
//  fullscreen rosso alto-destra), pulsanti DOM
//  Undo/Hint/Reset, selettore puzzle con ✓ e best, Continue con
//  autosave esatto, pausa vera congelata e automatica, mosse
//  invalide spiegate, pointer capture e pointercancel, aria-live.
//  Niente piu' kit.js/art.js: disegno e suoni WebAudio qui dentro.
//  15/12/2026: Endless ∞ dal menu (regola modalita' infinita):
//  puzzle generati proceduralmente (cammino hamiltoniano + numeri
//  ridotti finche' il solver conferma soluzione unica), vassoi
//  5x5 -> 6x6 -> 7x7 e meno numeri man mano, punteggio cumulativo,
//  best e autosave separati (endlessBest/endlessSave), campagna e
//  vecchie chiavi intatte.
// ================================================================
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var canvas = $('game'), ctx = canvas.getContext('2d');
  var startEl = $('start'), overlayEl = $('overlay'), pickerEl = $('picker'),
      hudEl = $('hud-mode'), scoreEl = $('scoreboard'), actionsEl = $('actions'),
      keysHint = $('keys-hint'), msgEl = $('msg'), srEl = $('sr-status');
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var PACKS = window.NPATH;
  var MARKS = ['●', '■', '▲'];

  var store = {
    get: function (k, fb) {
      try { var v = localStorage.getItem('number-path:' + k); return v === null ? fb : JSON.parse(v); }
      catch (e) { return fb; }
    },
    set: function (k, v) { try { localStorage.setItem('number-path:' + k, JSON.stringify(v)); } catch (e) { /* pieno */ } },
    del: function (k) { try { localStorage.removeItem('number-path:' + k); } catch (e) { /* ok */ } }
  };
  var muted = !!store.get('muted', false);

  // ── suoni da codice ──
  var AC = null;
  function audio() {
    if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { AC = null; } }
    if (AC && AC.state === 'suspended') AC.resume();
    return AC;
  }
  function tone(freq, dur, type, vol, delay) {
    if (muted) return;
    var ac = audio(); if (!ac) return;
    var t = ac.currentTime + (delay || 0);
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(vol || 0.06, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(ac.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, vol) {
    if (muted) return;
    var ac = audio(); if (!ac) return;
    var len = Math.floor(ac.sampleRate * dur);
    var buf = ac.createBuffer(1, len, ac.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    var src = ac.createBufferSource(); src.buffer = buf;
    var g = ac.createGain(); g.gain.value = vol || 0.04;
    var f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    src.connect(f); f.connect(g); g.connect(ac.destination); src.start();
  }
  var sfx = {
    step: function (len) { tone(300 + len * 6, 0.03, 'sine', 0.035); },
    clue: function (k) { tone(440 * Math.pow(2, k / 12), 0.12, 'triangle', 0.08); },
    cut: function () { noise(0.03, 0.04); },
    click: function () { tone(620, 0.05, 'triangle', 0.05); },
    bad: function () { tone(160, 0.12, 'sawtooth', 0.04); },
    hint: function () { tone(880, 0.1, 'sine', 0.05); },
    win: function () { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.22, 'triangle', 0.08, i * 0.09); }); }
  };

  function rng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function fmt(t) {
    t = Math.floor(t);
    return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
  }
  function isLight() { return document.documentElement.getAttribute('data-theme') === 'light'; }

  // ── stato ──
  var pack = Math.min(2, Math.max(0, store.get('pack', 0) | 0));
  var pickerPack = pack;
  var state = 'menu'; // menu | playing | paused | won | shot
  var G = null, geo = { cs: 60, x: 0, y: 0, bw: 300 };
  var endless = false, runNo = 1, runScore = 0, runSeed = 1;
  var W = 0, H = 0, msgTimer = 0, saveClock = 0;

  function load(p, i) {
    endless = false;
    pack = p;
    var L = PACKS[p].lv[i], n = PACKS[p].n;
    var clueAt = {};
    L.c.forEach(function (c, k) { clueAt[c] = k; });
    G = { idx: i, n: n, N: n * n, clues: L.c, sol: L.p, clueAt: clueAt,
          path: [], drag: false, dragId: null, t: 0, moves: 0, hints: 0,
          won: false, winT: 0, flash: 0, shown: false, newBest: false };
    store.set('pack', p);
    store.set('cur' + p, i);
  }
  function nextUnsolved(p, from) {
    var L = PACKS[p].lv.length, solved = store.get('solved' + p, []);
    var i = Math.min(Math.max(0, from | 0), L - 1);
    if (solved.indexOf(i) >= 0) {
      for (var k = 0; k < L; k++) if (solved.indexOf((i + k) % L) < 0) { i = (i + k) % L; break; }
    }
    return i;
  }
  function autosave() {
    if (!G || state === 'menu' || state === 'shot') return;
    if (endless) {
      // a puzzle vinto il salvataggio punta gia' al prossimo (checkWin)
      if (!G.won) store.set('endlessSave', { seed: runSeed, no: runNo, score: runScore,
        path: G.path.slice(), t: Math.round(G.t * 10) / 10, moves: G.moves, hints: G.hints });
      return;
    }
    if (G.won) { store.del('save'); return; }
    store.set('save', { pack: pack, idx: G.idx, path: G.path.slice(),
                        t: Math.round(G.t * 10) / 10, moves: G.moves, hints: G.hints });
  }
  function readSave() {
    var s = store.get('save', null);
    if (!s || !PACKS[s.pack] || !PACKS[s.pack].lv[s.idx] || !Array.isArray(s.path)) return null;
    return s;
  }


  // ── Endless ∞: generatore con soluzione unica verificata ──
  function nbOf(n) {
    var nb = [];
    for (var c = 0; c < n * n; c++) {
      var r = c / n | 0, col = c % n, a = [];
      if (r > 0) a.push(c - n);
      if (r < n - 1) a.push(c + n);
      if (col > 0) a.push(c - 1);
      if (col < n - 1) a.push(c + 1);
      nb.push(a);
    }
    return nb;
  }
  function hamPath(n, rand) {
    // serpente + mosse backbite: resta sempre un cammino hamiltoniano
    var p = [], N = n * n, nb = nbOf(n), pos = new Array(N);
    for (var r = 0; r < n; r++) {
      if (r % 2 === 0) for (var c = 0; c < n; c++) p.push(r * n + c);
      else for (var c2 = n - 1; c2 >= 0; c2--) p.push(r * n + c2);
    }
    function reindex() { for (var i = 0; i < N; i++) pos[p[i]] = i; }
    reindex();
    for (var it = 0; it < N * 30; it++) {
      var first = rand() < 0.5, end = first ? p[0] : p[N - 1];
      var opts = nb[end].filter(function (x) { return first ? pos[x] > 1 : pos[x] < N - 2; });
      if (!opts.length) continue;
      var i = pos[opts[(rand() * opts.length) | 0]];
      var seg = first ? p.slice(0, i) : p.slice(i + 1);
      seg.reverse();
      p = first ? seg.concat(p.slice(i)) : p.slice(0, i + 1).concat(seg);
      reindex();
    }
    return p;
  }
  function countSolutions(n, clues, cap, budget) {
    var N = n * n, nb = nbOf(n), clueAt = {};
    clues.forEach(function (c, k) { clueAt[c] = k; });
    var used = new Uint8Array(N), path = [], sols = 0, nodes = 0;
    var start = clues[0], last = clues[clues.length - 1];
    function prune(head) {
      var total = 0, s = -1, i, j;
      for (i = 0; i < N; i++) if (!used[i]) { total++; if (s < 0) s = i; }
      if (!total) return true;
      var seen = new Uint8Array(N), stack = [s], cnt = 0;
      seen[s] = 1;
      while (stack.length) {
        var c = stack.pop(); cnt++;
        for (j = 0; j < nb[c].length; j++) {
          var d = nb[c][j];
          if (!used[d] && !seen[d]) { seen[d] = 1; stack.push(d); }
        }
      }
      if (cnt !== total) return false;
      for (i = 0; i < N; i++) {
        if (used[i] || i === last) continue;
        var deg = 0, adjHead = false;
        for (j = 0; j < nb[i].length; j++) {
          var d2 = nb[i][j];
          if (!used[d2]) deg++;
          else if (d2 === head) adjHead = true;
        }
        if (deg === 0 && !adjHead) return false;
        if (deg === 1 && !adjHead) return false;
      }
      return true;
    }
    function dfs(c, nextK) {
      if (sols >= cap || nodes > budget) return;
      nodes++;
      if (path.length === N) { if (c === last) sols++; return; }
      var opts = [], j;
      for (j = 0; j < nb[c].length; j++) {
        var d = nb[c][j];
        if (used[d]) continue;
        if (d in clueAt && clueAt[d] !== nextK) continue;
        if (d === last && path.length < N - 1) continue;
        opts.push(d);
      }
      opts.sort(function (a, b) {
        function deg(x) { var k = 0; for (var q = 0; q < nb[x].length; q++) if (!used[nb[x][q]]) k++; return k; }
        return deg(a) - deg(b);
      });
      for (j = 0; j < opts.length; j++) {
        var d3 = opts[j];
        used[d3] = 1; path.push(d3);
        if (prune(d3)) dfs(d3, nextK + ((d3 in clueAt) ? 1 : 0));
        path.pop(); used[d3] = 0;
        if (sols >= cap || nodes > budget) return;
      }
    }
    used[start] = 1; path.push(start);
    dfs(start, 1);
    return { sols: sols, nodes: nodes, over: nodes > budget };
  }
  function genPuzzle(n, targetClues, seed) {
    var rand = rng(seed), p = hamPath(n, rand), N = n * n;
    var idxSet = { 0: 1 }; idxSet[N - 1] = 1;
    var step = Math.max(2, Math.floor(N / (targetClues * 2)));
    for (var i = step; i < N - 1; i += step) idxSet[i] = 1;
    var idxs = Object.keys(idxSet).map(Number).sort(function (a, b) { return a - b; });
    function cluesOf(ix) { return ix.map(function (i) { return p[i]; }); }
    var guard = 0;
    while (guard++ < 40) {
      var r = countSolutions(n, cluesOf(idxs), 2, 200000);
      if (r.sols === 1 && !r.over) break;
      var bestGap = 0, at = -1;
      for (var q = 0; q < idxs.length - 1; q++) {
        var g = idxs[q + 1] - idxs[q];
        if (g > bestGap) { bestGap = g; at = q; }
      }
      if (bestGap <= 1) break;
      idxs.splice(at + 1, 0, (idxs[at] + idxs[at + 1]) >> 1);
    }
    var order = idxs.slice(1, -1);
    for (var s2 = order.length - 1; s2 > 0; s2--) {
      var j = (rand() * (s2 + 1)) | 0, t = order[s2];
      order[s2] = order[j]; order[j] = t;
    }
    for (var oi = 0; oi < order.length && idxs.length > targetClues; oi++) {
      var cand = idxs.filter(function (x) { return x !== order[oi]; });
      var r2 = countSolutions(n, cluesOf(cand), 2, 200000);
      if (r2.sols === 1 && !r2.over) idxs = cand;
    }
    return { n: n, c: cluesOf(idxs), p: p };
  }
  function endlessSpec(no) {
    if (no <= 2) return { n: 5, clues: 9 };
    if (no <= 5) return { n: 6, clues: 11 - no };       // 8..6 target
    if (no <= 9) return { n: 6, clues: 7 };
    return { n: 7, clues: Math.max(8, 13 - ((no - 10) >> 1)) };
  }
  function loadEndless(no) {
    endless = true;
    runNo = no;
    var spec = endlessSpec(no);
    var L = genPuzzle(spec.n, spec.clues, (runSeed ^ Math.imul(no, 2654435761)) >>> 0);
    var clueAt = {};
    L.c.forEach(function (c, k) { clueAt[c] = k; });
    G = { idx: no - 1, n: L.n, N: L.n * L.n, clues: L.c, sol: L.p, clueAt: clueAt,
          path: [], drag: false, dragId: null, t: 0, moves: 0, hints: 0,
          won: false, winT: 0, flash: 0, shown: false, newBest: false, points: 0 };
  }
  function readEndlessSave() {
    var s = store.get('endlessSave', null);
    if (!s || !s.no || !Array.isArray(s.path)) return null;
    return s;
  }
  function beginEndless(restored) {
    if (restored) {
      runSeed = restored.seed >>> 0;
      runScore = restored.score | 0;
      loadEndless(restored.no | 0);
      G.path = restored.path.filter(function (c) { return c >= 0 && c < G.N; });
      G.t = restored.t || 0; G.moves = restored.moves || 0; G.hints = restored.hints || 0;
    } else {
      runSeed = (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0;
      runScore = 0;
      loadEndless(1);
    }
    state = 'playing';
    startEl.classList.add('hidden');
    pickerEl.classList.add('hidden');
    overlayEl.classList.add('hidden');
    showGameUi(true);
    updateHud(); autosave();
    announce('Endless puzzle ' + runNo + ', ' + G.n + ' by ' + G.n +
      ' tray, score ' + runScore + '. Start on number 1.');
  }

  // ── regole (originali) ──
  function adj(a, b) {
    var n = G.n;
    return Math.abs(a - b) === n ||
      (Math.abs(a - b) === 1 && Math.floor(a / n) === Math.floor(b / n));
  }
  function nextClue() {
    var c = 0;
    for (var i = 0; i < G.path.length; i++) if (G.path[i] in G.clueAt) c++;
    return c;
  }
  function canEnter(c) {
    if (G.path.indexOf(c) >= 0) return false;
    var last = G.path[G.path.length - 1];
    if (last === undefined || !adj(last, c)) return false;
    if (G.clueAt[last] === G.clues.length - 1) return false;
    if (c in G.clueAt && G.clueAt[c] !== nextClue()) return false;
    return true;
  }
  function push(c) {
    G.path.push(c); G.moves++;
    var k = G.clueAt[c];
    if (k !== undefined) { sfx.clue(k); announce('Number ' + (k + 1) + ' reached. ' + G.path.length + ' of ' + G.N + ' cells.'); }
    else sfx.step(G.path.length);
    checkWin();
    updateHud(); autosave();
  }
  function truncate(i) {
    if (i < G.path.length - 1) {
      G.path.length = i + 1; sfx.cut(); updateHud(); autosave();
    }
  }
  function toward(c) {
    for (var guard = 0; guard < 12; guard++) {
      var last = G.path[G.path.length - 1];
      if (last === c) return;
      var prev = G.path[G.path.length - 2];
      if (c === prev) { G.path.pop(); updateHud(); autosave(); return; }
      var idx = G.path.indexOf(c);
      if (idx >= 0) return truncate(idx);
      var n = G.n, lr = Math.floor(last / n), lc = last % n,
          cr = Math.floor(c / n), cc = c % n, step;
      if (lr === cr) step = last + Math.sign(cc - lc);
      else if (lc === cc) step = last + n * Math.sign(cr - lr);
      else step = Math.abs(cc - lc) >= Math.abs(cr - lr)
        ? last + Math.sign(cc - lc) : last + n * Math.sign(cr - lr);
      if (step === prev) { G.path.pop(); continue; }
      if (!canEnter(step)) {
        if (G.path.indexOf(step) >= 0) return truncate(G.path.indexOf(step));
        if (step in G.clueAt && G.clueAt[step] !== nextClue()) explainClue(step);
        return;
      }
      push(step);
      if (G.won) return;
    }
  }
  function explainClue(c) {
    G.flash = 0.6; sfx.bad();
    showMsg('● ' + (G.clueAt[c] + 1) + ' comes later — next is ' + (nextClue() + 1), 'bad');
  }
  function checkWin() {
    if (G.path.length !== G.N) return;
    if (G.path[G.N - 1] !== G.clues[G.clues.length - 1]) return;
    G.won = true; G.winT = 0; G.drag = false; sfx.win();
    if (endless) {
      G.points = Math.max(50, G.N * 10 - G.hints * 30);
      runScore += G.points;
      var eb = store.get('endlessBest', null);
      G.newBest = !eb || runScore > eb.score;
      if (G.newBest) store.set('endlessBest', { score: runScore, puzzles: runNo });
      store.set('endlessSave', { seed: runSeed, no: runNo + 1, score: runScore,
                                 path: [], t: 0, moves: 0, hints: 0 });
      announce('Endless puzzle ' + runNo + ' solved. +' + G.points +
        ' points, score ' + runScore + '.');
      return;
    }
    var solved = store.get('solved' + pack, []);
    if (solved.indexOf(G.idx) < 0) { solved.push(G.idx); store.set('solved' + pack, solved); }
    store.set('total', store.get('total', 0) + 1);
    var bk = 't' + pack + '_' + G.idx, best = store.get(bk, 0);
    G.newBest = !!best && G.t < best;
    if (!best || G.t < best) store.set(bk, G.t);
    store.del('save');
    announce('Puzzle solved in ' + fmt(G.t) + '.');
  }
  function hint() {
    if (!G || G.won || state !== 'playing') return;
    var k = 0;
    while (k < G.path.length && G.path[k] === G.sol[k]) k++;
    var target = G.sol.slice(0, Math.min(G.N, Math.max(k, 1) + 4));
    if (target.length === G.path.length &&
        target.every(function (c, i) { return c === G.path[i]; })) return;
    G.path = target; G.hints++; sfx.hint();
    showMsg('★ Hint: line fixed and extended', '');
    announce('Hint applied. ' + G.path.length + ' of ' + G.N + ' cells.');
    checkWin(); updateHud(); autosave();
  }
  function undo() {
    if (!G || G.won || state !== 'playing' || !G.path.length) return;
    G.path.pop(); sfx.click(); updateHud(); autosave();
  }
  function reset() {
    if (!G || G.won || state !== 'playing') return;
    G.path = []; noise(0.06, 0.05); updateHud(); autosave();
  }

  // ── messaggi / HUD ──
  function announce(s) { srEl.textContent = s; }
  function showMsg(s, kind) {
    msgEl.textContent = s;
    msgEl.className = kind || '';
    msgTimer = 1.8;
  }
  function updateHud() {
    if (!G) return;
    $('hud-puzzle').textContent = endless
      ? '◆ Endless ∞ · Puzzle ' + runNo + ' · ' + runScore + ' pts'
      : MARKS[pack] + ' ' + PACKS[pack].name + ' · Puzzle ' + (G.idx + 1);
    $('hud-time').textContent = '◷ ' + fmt(G.t);
    $('hud-cells').textContent = G.path.length + '/' + G.N;
    var nc = nextClue();
    $('hud-next').textContent = G.won ? '✓'
      : nc < G.clues.length ? '● ' + (nc + 1) : 'Fill!';
  }
  function refreshStart() {
    for (var p = 0; p < 3; p++) {
      $('badge-' + p).textContent =
        'Solved ' + store.get('solved' + p, []).length + '/' + PACKS[p].lv.length + '.';
    }
    var s = readSave();
    var btn = $('btn-continue');
    if (s && s.path.length) {
      btn.textContent = 'Continue ' + PACKS[s.pack].name + ' puzzle ' + (s.idx + 1) +
        ' · ' + s.path.length + '/' + (PACKS[s.pack].n * PACKS[s.pack].n) + ' cells · ' + fmt(s.t || 0);
      btn.classList.remove('hidden');
    } else btn.classList.add('hidden');
    var eb = store.get('endlessBest', null), es = readEndlessSave();
    $('badge-endless').textContent = eb
      ? 'Best run ' + eb.score + ' pts · ' + eb.puzzles + ' puzzles.'
      : 'How far can you get?';
    $('btn-endless').textContent = es
      ? 'Continue Endless ∞ · Puzzle ' + es.no + ' · ' + es.score + ' pts'
      : 'Play Endless ∞';
    $('btn-endless-new').classList.toggle('hidden', !es);
    var total = store.get('total', 0);
    $('record').textContent = (total
      ? 'Solved ' + total + ' puzzle' + (total === 1 ? '' : 's') + ' so far · 56 in all, one solution each'
      : 'Drag back over the line to erase · tap it to cut it there') +
      (eb ? ' · Endless best ' + eb.score + ' pts' : '');
  }
  function showGameUi(on) {
    [hudEl, scoreEl, actionsEl, keysHint, $('btn-pause')].forEach(function (el) {
      el.classList.toggle('hidden', !on);
    });
  }
  function begin(p, i, restored) {
    load(p, i);
    if (restored) {
      G.path = restored.path.filter(function (c) { return c >= 0 && c < G.N; });
      G.t = restored.t || 0; G.moves = restored.moves || 0; G.hints = restored.hints || 0;
    } else {
      store.set('played', store.get('played', 0) + 1);
    }
    state = 'playing';
    startEl.classList.add('hidden');
    pickerEl.classList.add('hidden');
    overlayEl.classList.add('hidden');
    showGameUi(true);
    updateHud(); autosave();
    announce(PACKS[pack].name + ' puzzle ' + (G.idx + 1) + '. Start on number 1.');
  }
  function toMenu() {
    autosave();
    state = 'menu';
    overlayEl.classList.add('hidden');
    pickerEl.classList.add('hidden');
    showGameUi(false);
    refreshStart();
    startEl.classList.remove('hidden');
  }
  function pause() {
    if (state !== 'playing') return;
    state = 'paused'; G.drag = false; autosave();
    $('ov-title').textContent = 'Paused';
    $('ov-name').textContent = endless
      ? '◆ Endless ∞ · Puzzle ' + runNo
      : PACKS[pack].name + ' · Puzzle ' + (G.idx + 1);
    $('ov-text').textContent = G.path.length + '/' + G.N + ' cells · ' + fmt(G.t) +
      ' · ' + G.hints + ' hint' + (G.hints === 1 ? '' : 's') +
      (endless ? ' · score ' + runScore + ' pts' : '') +
      '. The clock is stopped.';
    $('ov-primary').textContent = 'Resume';
    $('ov-secondary').textContent = 'Restart puzzle';
    overlayEl.classList.remove('hidden');
    $('ov-primary').focus();
  }
  function resume() {
    if (state !== 'paused') return;
    state = 'playing';
    overlayEl.classList.add('hidden');
  }
  function finish() {
    G.shown = true; state = 'won';
    if (endless) {
      var eb = store.get('endlessBest', null);
      $('ov-title').textContent = '◆ Endless ∞ · ' + G.n + '×' + G.n + ' tray';
      $('ov-name').textContent = 'Puzzle ' + runNo + ' solved! ✓ +' + G.points;
      $('ov-text').textContent = 'Score ' + runScore + ' pts' +
        (G.newBest ? ' — new best run!' : eb ? ' · best ' + eb.score + ' pts' : '') +
        ' · time ' + fmt(G.t) + ' · ' + G.hints + ' hint' +
        (G.hints === 1 ? '' : 's') + '. Next tray: ' +
        endlessSpec(runNo + 1).n + '×' + endlessSpec(runNo + 1).n + '.';
      $('ov-primary').textContent = 'Next puzzle ∞';
      $('ov-secondary').textContent = 'Main menu';
      overlayEl.classList.remove('hidden');
      $('ov-primary').focus();
      refreshStart();
      return;
    }
    var L = PACKS[pack].lv.length, solved = store.get('solved' + pack, []);
    var next = null;
    for (var k = 1; k <= L; k++) {
      var j = (G.idx + k) % L;
      if (solved.indexOf(j) < 0) { next = j; break; }
    }
    if (next === null && G.idx + 1 < L) next = G.idx + 1;
    $('ov-title').textContent = PACKS[pack].name + ' pack · solved ' + solved.length + '/' + L;
    $('ov-name').textContent = 'Puzzle ' + (G.idx + 1) + ' solved! ✓';
    $('ov-text').textContent = 'Time ' + fmt(G.t) + (G.newBest ? ' — new best!' : '') +
      ' · ' + G.hints + ' hint' + (G.hints === 1 ? '' : 's') +
      ' · ' + G.moves + ' steps drawn.';
    $('ov-primary').textContent = next !== null ? 'Next puzzle' : 'Play again';
    $('ov-primary').dataset.next = next !== null ? String(next) : String(G.idx);
    $('ov-secondary').textContent = 'Replay puzzle';
    overlayEl.classList.remove('hidden');
    $('ov-primary').focus();
    refreshStart();
  }

  // ── selettore puzzle ──
  function renderPicker() {
    var tabs = $('picker-tabs');
    tabs.innerHTML = '';
    PACKS.forEach(function (p, pi) {
      var b = document.createElement('button');
      b.type = 'button'; b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', pi === pickerPack ? 'true' : 'false');
      b.textContent = MARKS[pi] + ' ' + p.name + ' ' +
        store.get('solved' + pi, []).length + '/' + p.lv.length;
      b.addEventListener('click', function () { pickerPack = pi; renderPicker(); });
      tabs.appendChild(b);
    });
    var grid = $('picker-grid');
    grid.innerHTML = '';
    var solved = store.get('solved' + pickerPack, []);
    PACKS[pickerPack].lv.forEach(function (lv, i) {
      var b = document.createElement('button');
      b.type = 'button';
      var done = solved.indexOf(i) >= 0;
      var best = store.get('t' + pickerPack + '_' + i, 0);
      b.className = done ? 'solved' : '';
      b.innerHTML = (done ? '✓ ' : '') + (i + 1) +
        '<small>' + (best ? 'best ' + fmt(best) : lv.c.length + ' numbers') + '</small>';
      b.setAttribute('aria-label', PACKS[pickerPack].name + ' puzzle ' + (i + 1) +
        (done ? ', solved' : '') + (best ? ', best ' + fmt(best) : ''));
      b.addEventListener('click', function () { begin(pickerPack, i, null); });
      grid.appendChild(b);
    });
  }

  // ── disegno ──
  function layout() {
    var n = G.n;
    var top = W <= 640 ? 152 : (H <= 520 ? 84 : 122);
    var bot = H <= 520 ? 72 : 118;
    var cs = Math.floor(Math.min((W - 40) / n, (H - top - bot) / n, 100));
    cs = Math.max(28, cs);
    var bw = cs * n;
    geo = { cs: cs, bw: bw, x: Math.round((W - bw) / 2),
            y: Math.round(top + Math.max(0, (H - top - bot - bw) / 2)) };
  }
  function cxy(c) {
    return [geo.x + (c % G.n + 0.5) * geo.cs,
            geo.y + (Math.floor(c / G.n) + 0.5) * geo.cs];
  }
  function cellAt(p) {
    var cx = Math.floor((p.x - geo.x) / geo.cs);
    var cy = Math.floor((p.y - geo.y) / geo.cs);
    return cx >= 0 && cy >= 0 && cx < G.n && cy < G.n ? cy * G.n + cx : -1;
  }
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function backdrop() {
    var light = isLight();
    ctx.fillStyle = light ? '#e8dcc4' : '#2b1d14';
    ctx.fillRect(0, 0, W, H);
    var g = ctx.createRadialGradient(W / 2, H * 0.45, Math.min(W, H) * 0.2,
                                     W / 2, H / 2, Math.max(W, H) * 0.8);
    g.addColorStop(0, light ? 'rgba(255,250,230,.55)' : 'rgba(255,200,140,.08)');
    g.addColorStop(1, light ? 'rgba(140,100,50,.28)' : 'rgba(0,0,0,.55)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // grana cuoio/carta deterministica
    var r = rng(1234);
    ctx.fillStyle = light ? 'rgba(120,85,40,.10)' : 'rgba(255,210,160,.05)';
    for (var i = 0; i < 260; i++) ctx.fillRect(r() * W, r() * H, 2, 2);
  }
  function board() {
    var light = isLight();
    var x = geo.x, y = geo.y, bw = geo.bw, cs = geo.cs, n = G.n;
    var pad = Math.max(10, cs * 0.18);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 6;
    ctx.fillStyle = light ? '#a06a3c' : '#6a4024';
    rr(x - pad, y - pad, bw + pad * 2, bw + pad * 2, pad * 0.9); ctx.fill();
    ctx.restore();
    // venature legno
    var r = rng(n * 77);
    ctx.strokeStyle = light ? 'rgba(90,50,20,.18)' : 'rgba(40,20,8,.28)';
    ctx.lineWidth = 1.4;
    for (var i = 0; i < 26; i++) {
      var yy = y - pad + r() * (bw + pad * 2);
      ctx.beginPath();
      ctx.moveTo(x - pad + 4, yy);
      ctx.bezierCurveTo(x + bw * 0.3, yy + (r() - 0.5) * 10,
                        x + bw * 0.7, yy + (r() - 0.5) * 10, x + bw + pad - 4, yy);
      ctx.stroke();
    }
    var lg = ctx.createLinearGradient(0, y - pad, 0, y + bw + pad);
    lg.addColorStop(0, 'rgba(255,230,190,.16)');
    lg.addColorStop(1, 'rgba(0,0,0,.22)');
    ctx.fillStyle = lg;
    rr(x - pad, y - pad, bw + pad * 2, bw + pad * 2, pad * 0.9); ctx.fill();
    ctx.fillStyle = light ? 'rgba(90,55,25,.35)' : 'rgba(30,15,5,.55)';
    rr(x - 3, y - 3, bw + 6, bw + 6, 6); ctx.fill();
    var rp = rng(n * 31 + cs);
    for (var c = 0; c < n * n; c++) {
      var tx = x + (c % n) * cs + 2, ty = y + Math.floor(c / n) * cs + 2, s = cs - 4;
      ctx.fillStyle = light ? '#f7eed6' : '#efe2c6';
      rr(tx, ty, s, s, cs * 0.12); ctx.fill();
      ctx.fillStyle = 'rgba(' + (120 + rp() * 40 | 0) + ',' + (90 + rp() * 30 | 0) +
        ',50,' + (0.04 + rp() * 0.08).toFixed(3) + ')';
      ctx.fill();
      var bg = ctx.createLinearGradient(tx, ty, tx + s, ty + s);
      bg.addColorStop(0, 'rgba(255,255,255,.35)');
      bg.addColorStop(0.5, 'rgba(255,255,255,0)');
      bg.addColorStop(1, 'rgba(80,50,20,.22)');
      ctx.strokeStyle = bg; ctx.lineWidth = 2; ctx.stroke();
    }
  }
  function ribbon() {
    var P = G.path;
    if (!P.length) return;
    var cs = geo.cs, w = cs * 0.46, pts = P.map(cxy);
    function col(i, l) {
      var f = P.length > 1 ? i / (G.N - 1) : 0;
      return 'hsl(' + (28 - f * 30) + ',' + (78 - f * 10) + '%,' + l + '%)';
    }
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(40,15,5,.35)'; ctx.lineWidth = w + 4;
    ctx.beginPath();
    pts.forEach(function (pt, i) {
      if (i) ctx.lineTo(pt[0] + 2, pt[1] + 4); else ctx.moveTo(pt[0] + 2, pt[1] + 4);
    });
    if (pts.length === 1) ctx.lineTo(pts[0][0] + 2.01, pts[0][1] + 4);
    ctx.stroke();
    for (var i = 0; i < pts.length; i++) {
      var px = pts[Math.max(0, i - 1)][0], py = pts[Math.max(0, i - 1)][1];
      ctx.strokeStyle = col(i, 46); ctx.lineWidth = w;
      ctx.beginPath(); ctx.moveTo(px, py);
      ctx.lineTo(pts[i][0] + (i ? 0 : 0.01), pts[i][1]); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,236,200,.32)'; ctx.lineWidth = w * 0.3;
    ctx.beginPath();
    pts.forEach(function (pt, i) {
      if (i) ctx.lineTo(pt[0] - w * 0.12, pt[1] - w * 0.14);
      else ctx.moveTo(pt[0] - w * 0.12, pt[1] - w * 0.14);
    });
    if (pts.length === 1) ctx.lineTo(pts[0][0] - w * 0.12 + 0.01, pts[0][1] - w * 0.14);
    ctx.stroke();
    if (G.won && !reduced) {
      var k = Math.floor(Math.min(1, G.winT / 1.1) * (pts.length - 1));
      var gx = pts[k][0], gy = pts[k][1];
      var g = ctx.createRadialGradient(gx, gy, 0, gx, gy, cs * 0.9);
      g.addColorStop(0, 'rgba(255,240,180,.85)');
      g.addColorStop(1, 'rgba(255,240,180,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(gx, gy, cs * 0.9, 0, 7); ctx.fill();
    } else if (!G.won) {
      var head = pts[pts.length - 1];
      ctx.fillStyle = col(pts.length - 1, 70);
      ctx.beginPath(); ctx.arc(head[0], head[1], w * 0.22, 0, 7); ctx.fill();
    }
  }
  function clues() {
    var cs = geo.cs, r = cs * 0.3, nc = nextClue();
    G.clues.forEach(function (c, k) {
      var pt = cxy(c), x = pt[0], y = pt[1];
      var done = k < nc, isNext = k === nc && !G.won;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 2;
      var g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.4, r * 0.1, x, y, r);
      g.addColorStop(0, '#4a3a30'); g.addColorStop(1, '#16100c');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
      ctx.restore();
      if (done) {
        ctx.strokeStyle = '#f2c060';
        ctx.lineWidth = Math.max(2, r * 0.14);
        ctx.beginPath(); ctx.arc(x, y, r - ctx.lineWidth / 2, 0, 7); ctx.stroke();
      }
      if (isNext && (G.flash <= 0 || reduced || Math.sin(G.flash * 20) > 0)) {
        ctx.strokeStyle = G.flash > 0 ? '#ff6a4a' : 'rgba(120,60,20,.75)';
        ctx.lineWidth = 2; ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.arc(x, y, r + 5, 0, 7); ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.fillStyle = done ? '#ffe2a0' : '#f4ead8';
      ctx.font = '900 ' + Math.round(r * 1.05) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(k + 1), x, y + 1);
    });
  }
  function draw() {
    if (!G) load(pack, nextUnsolved(pack, store.get('cur' + pack, 0)));
    layout();
    backdrop(); board(); ribbon(); clues();
  }

  // ── input ──
  function pos(e) {
    var r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  canvas.addEventListener('pointerdown', function (e) {
    if (state !== 'playing' || !G || G.won) return;
    if (G.drag) return;
    audio();
    var c = cellAt(pos(e));
    if (c < 0) return;
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ok */ }
    G.dragId = e.pointerId;
    if (!G.path.length) {
      if (c === G.clues[0]) {
        G.path = [c]; G.drag = true; sfx.clue(0);
        updateHud(); autosave();
      } else {
        G.flash = 0.6; sfx.bad();
        showMsg('Start on ● 1', 'bad');
      }
      return;
    }
    var i = G.path.indexOf(c);
    if (i >= 0) { truncate(i); G.drag = true; return; }
    if (canEnter(c)) { push(c); G.drag = true; return; }
    if (c === G.clues[0]) { G.path = [c]; G.drag = true; updateHud(); autosave(); return; }
    var last = G.path[G.path.length - 1];
    if (Math.floor(c / G.n) === Math.floor(last / G.n) || c % G.n === last % G.n) {
      toward(c); G.drag = true;
    } else if (c in G.clueAt) explainClue(c);
    else { G.flash = 0.6; showMsg('Drag through neighbouring squares', 'bad'); }
  });
  canvas.addEventListener('pointermove', function (e) {
    if (state !== 'playing' || !G || !G.drag || G.won) return;
    if (e.pointerId !== G.dragId) return;
    var c = cellAt(pos(e));
    if (c >= 0 && G.path.length) toward(c);
  });
  function endDrag(e) {
    if (G && e.pointerId === G.dragId) { G.drag = false; G.dragId = null; autosave(); }
  }
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  document.addEventListener('keydown', function (e) {
    var code = e.code;
    if (code === 'Escape' && fsElement()) return; // Esc esce dal fullscreen, niente pausa
    if (code === 'KeyM') { toggleSound(); return; }
    if (state === 'paused') {
      if (code === 'Escape' || code === 'KeyP') { e.preventDefault(); resume(); }
      return;
    }
    if (state !== 'playing' || !G) return;
    if (code === 'Escape' || code === 'KeyP') { e.preventDefault(); pause(); return; }
    if (G.won) return;
    var d = { ArrowUp: -G.n, ArrowDown: G.n, ArrowLeft: -1, ArrowRight: 1,
              KeyW: -G.n, KeyS: G.n, KeyA: -1, KeyD: 1 }[code];
    if (d !== undefined) {
      e.preventDefault(); audio();
      if (!G.path.length) {
        G.path = [G.clues[0]]; sfx.clue(0); updateHud(); autosave(); return;
      }
      var last = G.path[G.path.length - 1], c = last + d;
      if (c < 0 || c >= G.N || !adj(last, c)) {
        showMsg('Edge of the tray', 'bad'); return;
      }
      if (c === G.path[G.path.length - 2]) {
        G.path.pop(); sfx.cut(); updateHud(); autosave();
      } else if (canEnter(c)) push(c);
      else if (c in G.clueAt && G.path.indexOf(c) < 0) explainClue(c);
      else if (G.path.indexOf(c) >= 0) truncate(G.path.indexOf(c));
    } else if (code === 'Backspace' || code === 'KeyZ') { e.preventDefault(); undo(); }
    else if (code === 'KeyH') hint();
    else if (code === 'KeyR') reset();
  });

  function toggleSound() {
    muted = !muted;
    store.set('muted', muted);
    var b = $('btn-sound');
    b.setAttribute('aria-pressed', muted ? 'false' : 'true');
    b.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
    if (!muted) sfx.click();
  }

  // ── pulsanti ──
  [0, 1, 2].forEach(function (p) {
    $('btn-pack-' + p).addEventListener('click', function () {
      audio();
      begin(p, nextUnsolved(p, store.get('cur' + p, 0)), null);
    });
  });
  $('btn-continue').addEventListener('click', function () {
    var s = readSave();
    if (s) { audio(); begin(s.pack, s.idx, s); }
  });
  $('btn-endless').addEventListener('click', function () {
    audio(); beginEndless(readEndlessSave());
  });
  $('btn-endless-new').addEventListener('click', function () {
    audio(); store.del('endlessSave'); beginEndless(null);
  });
  $('btn-puzzles').addEventListener('click', function () {
    pickerPack = pack; renderPicker();
    pickerEl.classList.remove('hidden');
    $('picker-close').focus();
  });
  $('picker-close').addEventListener('click', function () {
    pickerEl.classList.add('hidden');
    $('btn-puzzles').focus();
  });
  $('btn-pause').addEventListener('click', pause);
  $('btn-sound').addEventListener('click', toggleSound);

  // ── fullscreen: pulsante rosso dentro il gioco, anche in menu ──
  // Safari iPhone non ha il fullscreen degli elementi: pulsante nascosto.
  // Se la richiesta viene rifiutata (iframe senza allowfullscreen) si nasconde.
  var btnFs = $('btn-fullscreen');
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function () {
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
  });
  $('btn-undo').addEventListener('click', undo);
  $('btn-hint').addEventListener('click', hint);
  $('btn-reset').addEventListener('click', reset);
  $('ov-primary').addEventListener('click', function () {
    if (state === 'paused') resume();
    else if (state === 'won' && endless) {
      audio();
      loadEndless(runNo + 1);
      state = 'playing';
      overlayEl.classList.add('hidden');
      updateHud(); autosave();
      announce('Endless puzzle ' + runNo + ', ' + G.n + ' by ' + G.n +
        ' tray, score ' + runScore + '. Start on number 1.');
    }
    else if (state === 'won') begin(pack, parseInt($('ov-primary').dataset.next || G.idx, 10), null);
  });
  $('ov-secondary').addEventListener('click', function () {
    if (endless && state === 'won') { toMenu(); return; }
    if (endless) {
      loadEndless(runNo);
      state = 'playing';
      overlayEl.classList.add('hidden');
      updateHud(); autosave();
      return;
    }
    begin(pack, G.idx, null);
  });
  $('ov-menu').addEventListener('click', toMenu);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && state === 'playing' && !G.won) pause();
    else if (document.hidden) autosave();
  });
  window.addEventListener('pagehide', autosave);

  // ── loop / resize ──
  function resize() {
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  var lastT = performance.now();
  function frame(now) {
    var dt = Math.min(0.1, (now - lastT) / 1000);
    lastT = now;
    if (msgTimer > 0) {
      msgTimer -= dt;
      if (msgTimer <= 0) msgEl.classList.add('hidden');
      else msgEl.classList.remove('hidden');
    }
    if (G && state === 'playing') {
      G.flash = Math.max(0, G.flash - dt);
      if (G.won) {
        G.winT += dt;
        if (G.winT > 1.2 && !G.shown) finish();
      } else {
        G.t += dt;
        saveClock += dt;
        if (saveClock > 2) { saveClock = 0; autosave(); }
        if ((now | 0) % 250 < 17) updateHud();
      }
    }
    draw();
    requestAnimationFrame(frame);
  }

  // anteprima dietro la schermata iniziale + hook per scatti/prove
  load(pack, nextUnsolved(pack, store.get('cur' + pack, 0)));
  G.path = G.sol.slice(0, Math.floor(G.N * 0.45));
  refreshStart();
  if (muted) {
    $('btn-sound').setAttribute('aria-pressed', 'false');
    $('btn-sound').setAttribute('aria-label', 'Sound off');
  }
  requestAnimationFrame(frame);

  window.__npath = {
    state: function () {
      return { state: state, pack: pack, idx: G.idx, n: G.n, N: G.N,
               path: G.path.slice(), t: G.t, hints: G.hints, moves: G.moves,
               won: G.won, next: nextClue() + 1, clues: G.clues.slice(),
               endless: endless, runNo: runNo, runScore: runScore };
    },
    sol: function () { return G.sol.slice(); },
    gen: function (n, target, seed) {
      var g = genPuzzle(n, target, seed);
      var v = countSolutions(n, g.c, 2, 500000);
      return { n: n, clues: g.c, sol: g.p, sols: v.sols, over: v.over };
    },
    geo: function () { return { x: geo.x, y: geo.y, cs: geo.cs, bw: geo.bw }; },
    arrange: function (n) {
      var p = n - 1;
      load(p, [2, 4, 9][p]);
      var frac = [0.45, 0.75, 1][p];
      G.path = G.sol.slice(0, Math.floor(G.N * frac));
      G.t = [48, 95, 131][p];
      if (n === 3) { G.won = true; G.winT = 0.6; G.shown = true; }
      state = 'shot';
      startEl.classList.add('hidden');
      pickerEl.classList.add('hidden');
      overlayEl.classList.add('hidden');
      showGameUi(true);
      updateHud();
    }
  };
})();
