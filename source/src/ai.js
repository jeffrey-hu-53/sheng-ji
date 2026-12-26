/* ===== Strong bot (one deck) =====
   Before each move it deals out the cards it can't see in many ways that fit everything shown so far
   (who is out of which suit, who called trump, what a dealer tends to bury), plays each deal to the end,
   and picks the move that does best on average. It is given only what a player at that seat can see. */
const AI = ((S) => {
  // tuned by self-play, see P below
  const P = { depth: 6, c: 1.2, boss: .9, ruff0: .55, third: .6, tlead: .25, eps: .06, kT: .03, kP: .3, kA: .1, smooth: .3, infer: 0 };
  const hi = m => 31 - Math.clz32(m), lo = m => 31 - Math.clz32(m & -m), cnt = m => { let n = 0; while (m) { m &= m - 1; n++; } return n; };
  const rnd = Math.random;

  // what one seat may know
  function info(G, me) {
    return { me, rules: G.rules, x: G.x, dealer: G.dealer, levels: G.levels, points: G.points, phase: G.phase, hand: G.hands[me].slice(), counts: G.hands.map(h => h.length), played: G.played.slice(), voids: G.voids.map(v => v.slice()),
      hist: G.hist || [], trick: G.trick ? { lead: G.trick.lead, plays: G.trick.plays } : null, kitty: (me === G.dealer || G.open?.buried) && G.phase !== 'bury' ? G.kitty.slice() : null, picked: G.open?.kitty && G.picked ? G.picked.slice() : null, decl: G.decl ? { seat: G.decl.seat, cards: G.decl.cards } : null };
  }

  /* cards as bits: group 0..3 side suits, 4 trump; a higher bit is a stronger card, except bits 12..eq which tie */
  let grp = new Int8Array(54), bit = new Int8Array(54), at = [], P10 = new Int32Array(5), P5 = new Int32Array(5), eq = 14, key = '';
  function setup(x) {
    const k = x.trump + ':' + x.level; if (k === key) return; key = k;
    at = [0, 1, 2, 3, 4].map(() => []); P10.fill(0); P5.fill(0); let off = 12;
    for (let c = 0; c < 54; c++) {
      const g = S.es(c, x), s = S.str(c, x); let b = s;
      if (g === 4) { if (s === 15) b = 17; else if (s === 14) b = 16; else if (x.trump === 4 || s === 12) b = off++; else if (s === 13) b = 15; }
      grp[c] = g; bit[c] = b; at[g][b] = c; const p = S.pts(c); if (p === 10) P10[g] |= 1 << b; if (p === 5) P5[g] |= 1 << b;
    }
    eq = off - 1;
  }
  const beats = (g, b, bg, bb) => g === bg ? b > bb && !(g === 4 && bb >= 12 && b <= eq) : g === 4;
  const ptsOf = (g, m) => 10 * cnt(m & P10[g]) + 5 * cnt(m & P5[g]);

  /* ----- fast play-out ----- */
  const H = new Int32Array(20);
  let D = 0, A = 0, kitPts = 0, leader = 0, n = 0, lg = 0, bs = 0, bg = 0, bb = 0, tp = 0, left = 0; // dealer team, attackers' points, trick state
  const union = g => H[g] | H[5 + g] | H[10 + g] | H[15 + g];
  const mv = (g, b) => g * 32 + b;
  function put(p, m) { // play one card
    const g = m >> 5, b = m & 31; H[p * 5 + g] &= ~(1 << b); left--;
    const q = 1 << b; tp += P10[g] & q ? 10 : P5[g] & q ? 5 : 0;
    if (n === 0) { leader = p; lg = g; bs = p; bg = g; bb = b; } else if (beats(g, b, bg, bb) && (g === lg || g === 4)) { bs = p; bg = g; bb = b; }
    if (++n === 4) { if ((bs & 1) !== D) { A += tp; if (!left) A += 2 * kitPts; } n = 0; tp = 0; leader = bs; return bs; }
    return (p + 1) & 3;
  }
  const junk = (m, g) => { const z = m & ~(P10[g] | P5[g]); if (z) return lo(z); const f = m & P5[g]; return f ? lo(f) : lo(m); };
  const gift = (m, g) => { const t = m & P10[g]; if (t) return lo(t); const f = m & P5[g]; return f ? lo(f) : lo(m); };
  function discard(o, give) { // no cards of the led suit, not trying to win
    let best = -1, bv = 1e9;
    for (let g = 0; g < 5; g++) {
      const m = H[o + g]; if (!m) continue; const b = give ? gift(m, g) : junk(m, g), q = 1 << b, p = P10[g] & q ? 10 : P5[g] & q ? 5 : 0;
      const v = (give ? -p * 3 : p * 3) + (g === 4 ? 14 + b * 1.5 : b * .5 + (b === 11 ? 6 : 0) + cnt(m) * .6) + rnd() * 1.5;
      if (v < bv) { bv = v; best = mv(g, b); }
    }
    return best;
  }
  function policy(p) {
    const o = p * 5;
    if (n === 0) {
      let best = -1, bv = -1e9; const def = (p & 1) === D, o1 = ((p + 1) & 3) * 5, o2 = ((p + 3) & 3) * 5, pa = ((p + 2) & 3) * 5;
      for (let g = 0; g < 4; g++) {
        const m = H[o + g]; if (!m) continue; const u = union(g), t = hi(m), k = cnt(m);
        if (t === hi(u) && rnd() < P.boss) { const v = 20 + (P10[g] & (1 << t) ? 4 : 0) - k + rnd() * 3 - (cnt(u ^ m) < 3 ? 12 : 0); if (v > bv) { bv = v; best = mv(g, t); } }
        const b = junk(m, g), q = 1 << b, pp = P10[g] & q ? 10 : P5[g] & q ? 5 : 0, v = 6 - pp - k * .5 - b * .15 + (!H[pa + g] && H[pa + 4] ? 5 : 0) - (!H[o1 + g] || !H[o2 + g] ? 3 : 0) + rnd() * 4;
        if (v > bv) { bv = v; best = mv(g, b); }
      }
      const t = H[o + 4];
      if (t) {
        const u = union(4), h = hi(t), k = cnt(t);
        if (best < 0 || (rnd() < P.tlead * (def ? 1.6 : .6) && k > 3)) return mv(4, h >= hi(u) && rnd() < .6 ? h : junk(t, 4));
      }
      return best;
    }
    const m = H[o + lg], mate = (bs & 1) === (p & 1), last = n === 3;
    if (m) {
      if ((m & (m - 1)) === 0) return mv(lg, hi(m));
      if (bg !== lg) return mv(lg, mate ? gift(m, lg) : junk(m, lg)); // already trumped
      const u = union(lg), safe = last || bb >= hi(u);
      let w = m & ~((2 << bb) - 1); if (lg === 4 && bb >= 12) w &= ~((2 << eq) - 1);
      if (mate) {
        if (safe) return mv(lg, gift(m, lg));
        if (w && hi(m) >= hi(u) && rnd() < P.third) return mv(lg, hi(m));
        return mv(lg, junk(m, lg));
      }
      if (!w) return mv(lg, junk(m, lg));
      if (last) { const q = w & P10[lg] || w & P5[lg]; return mv(lg, q ? lo(q) : tp || rnd() < .6 ? lo(w) : junk(m, lg)); }
      if (hi(w) >= hi(u) && (lg !== 4 || tp > 0 || rnd() < .4)) return mv(lg, hi(w));
      if (n === 2) { const z = w & ~(P10[lg] | P5[lg]); if (z) return mv(lg, hi(z)); }
      return mv(lg, junk(m, lg));
    }
    const t = H[o + 4];
    if (mate) { const u = union(bg); if (last || (bb >= hi(u) && !(lg !== 4 && bg !== 4 && !H[((p + 1) & 3) * 5 + lg])) || bg === 4) return discard(o, true); }
    if (t && lg !== 4 && (!mate || rnd() < .3)) {
      let w = t; if (bg === 4) { w = t & ~((2 << bb) - 1); if (bb >= 12) w &= ~((2 << eq) - 1); }
      if (w && (tp > 0 || rnd() < P.ruff0)) { const q = last ? w & P10[4] || w & P5[4] : 0; return mv(4, q ? lo(q) : junk(w, 4)); }
    }
    return discard(o, false);
  }
  function anyMove(p) { // a random legal card, keeps play-outs from being predictable
    const o = p * 5; let m = n ? H[o + lg] : 0, g = lg;
    if (!m) { let k = 0; for (let i = 0; i < 5; i++) if (H[o + i]) { const c = cnt(H[o + i]); k += c; if (rnd() * k < c) g = i; } m = H[o + g]; }
    let k = (rnd() * cnt(m)) | 0; while (k--) m &= m - 1; return mv(g, lo(m));
  }
  const finish = p => { while (left > 0) p = put(p, rnd() < P.eps ? anyMove(p) : policy(p)); };

  // value of a finished hand for the dealer's side, 0..1
  let table = null, tkey = '';
  function values(levels, dealer, rules) {
    const R = rules || S.STANDARD, k = levels.join() + dealer % 2 + P.smooth + R; if (k === tkey) return; tkey = k; table = new Float64Array(80);
    const d = levels[dealer % 2], a = levels[1 - dealer % 2];
    for (let i = 0; i < 80; i++) { // keeping or taking the deal counts as about one level, winning the game as seven
      const p = i * 5, up = R[S.bracket(p)], v = p < 40 ? (d + up > 14 ? 7 : 1 + up) : a + up > 14 ? -7 : -1 - up;
      table[i] = Math.max(0, Math.min(1, .5 + (v - P.smooth * (p - 40) / 20) / 16));
    }
  }

  /* ----- guessing the hidden cards ----- */
  const pick = new Uint8Array(54), pk = new Uint8Array(54);
  let I = null, base = new Int32Array(20), hidden = [], cap = [0, 0, 0, 0], fixed = null, softP = null, w0 = null;
  function load(inf) {
    I = inf; setup(inf.x); values(inf.levels, inf.dealer < 0 ? 0 : inf.dealer, inf.rules); const gone = new Set([...inf.hand, ...inf.played, ...(inf.kitty || [])]);
    base.fill(0); for (const c of inf.hand) base[inf.me * 5 + grp[c]] |= 1 << bit[c];
    hidden = []; for (let c = 0; c < 54; c++) if (!gone.has(c)) hidden.push(c);
    fixed = new Int8Array(54).fill(-1); if (inf.decl && inf.decl.seat !== inf.me) for (const c of inf.decl.cards) if (!gone.has(c)) fixed[c] = inf.decl.seat;
    pick.fill(0); if (inf.picked && inf.dealer !== inf.me) for (const c of inf.picked) if (!gone.has(c)) { if (inf.kitty) fixed[c] = inf.dealer; else pick[c] = 1; } // face-up kitty cards are with the dealer or buried
    // soft reads: a player who passed up a free chance to add points probably has none in that suit
    softP = [0, 1, 2, 3].map(() => new Float64Array(5).fill(1));
    if (P.infer) for (const t of inf.hist) reads(t); if (P.infer && inf.trick?.plays.length > 1) reads(inf.trick);
    w0 = hidden.map(c => { const g = grp[c]; let w = g === 4 ? P.kT : bit[c] === 11 ? P.kA : 1; if (S.pts(c)) w *= P.kP; if (g < 4 && inf.dealer >= 0 && inf.voids[inf.dealer][g]) w *= 3; return 1 / w; });
    prep();
  }
  function reads(t) {
    if (!t.lead || t.lead.shape.n !== 1) return; const g = t.lead.suit; let s = -1, G0 = 0, b = 0;
    t.plays.forEach((p, i) => {
      const c = p.cards[0], cg = grp[c], cb = bit[c];
      if (i === 3 && cg === g && (s & 1) === (p.seat & 1) && !S.pts(c)) softP[p.seat][g] *= .15;
      if (i === 0 || (beats(cg, cb, G0, b) && (cg === g || cg === 4))) { s = p.seat; G0 = cg; b = cb; }
    });
  }
  // hidden cards sorted so the ones fewest players could hold are dealt first
  const cg = new Int8Array(54), cq = new Int32Array(54), cp = new Int8Array(54), cw = new Float64Array(54), cf = new Int8Array(54), cls = new Int8Array(54), keyv = new Float64Array(54), used = new Uint8Array(54), ordr = new Int8Array(54), who = new Int8Array(54), W4 = new Float64Array(4), okS = new Uint8Array(20), sp = new Float64Array(20);
  let NH = 0, bound = [0, 0, 0, 0, 0];
  function prep() {
    const me = I.me, can = g => { let k = 0; for (let s = 0; s < 4; s++) if (s !== me && !I.voids[s][g]) k++; return k; };
    const a = hidden.map((c, i) => ({ c, w: w0[i], k: can(grp[c]) })).sort((x, y) => x.k - y.k); NH = a.length;
    a.forEach((o, i) => { cg[i] = grp[o.c]; cq[i] = 1 << bit[o.c]; cp[i] = S.pts(o.c); cw[i] = o.w; cf[i] = fixed[o.c]; pk[i] = pick[o.c]; cls[i] = o.k; });
    for (let s = 0; s < 4; s++) for (let g = 0; g < 5; g++) { okS[s * 5 + g] = s !== me && !I.voids[s][g] ? 1 : 0; sp[s * 5 + g] = softP[s][g]; }
  }
  const kpIn = () => S.sumPts(I.kitty);
  function deal() { // fill H with one possible layout; returns points in the kitty
    H.set(base); const me = I.me; let kp = 0, m = 0; used.fill(0, 0, NH);
    const c0 = [0, 1, 2, 3].map(s => s === me ? 0 : I.counts[s]);
    for (let i = 0; i < NH; i++) if (cf[i] >= 0 && c0[cf[i]] > 0) { H[cf[i] * 5 + cg[i]] |= cq[i]; c0[cf[i]]--; used[i] = 1; }
    if (I.kitty) kp = I.kp ?? (I.kp = kpIn());
    else { // the six buried cards first
      let np = 0; for (let i = 0; i < NH; i++) { keyv[i] = used[i] ? -1e18 : Math.log(rnd()) * cw[i]; if (pk[i] && !used[i]) { if (!okS[I.dealer * 5 + cg[i]]) keyv[i] = 1e9; else np++; } }
      for (let need = np - c0[I.dealer]; need > 0; need--) { let b = -1; for (let i = 0; i < NH; i++) if (pk[i] && !used[i] && keyv[i] < 1e8 && (b < 0 || keyv[i] > keyv[b])) b = i; if (b < 0) break; keyv[b] = 1e9; } // no room left in the dealer's hand, so it was buried
      for (let k = 0; k < S.KITTY; k++) { let b = 0; for (let i = 1; i < NH; i++) if (keyv[i] > keyv[b]) b = i; keyv[b] = -1e18; used[b] = 1; kp += cp[b]; }
    }
    for (let i = 0; i < NH; i++) if (pk[i] && !used[i] && c0[I.dealer] > 0) { H[I.dealer * 5 + cg[i]] |= cq[i]; c0[I.dealer]--; used[i] = 1; }
    for (let i = 0; i < NH; i++) if (!used[i]) ordr[m++] = i;
    for (let tries = 0; tries < 12; tries++) {
      for (let i = m - 1; i > 0; i--) { const j = (rnd() * (i + 1)) | 0, a = ordr[i], b = ordr[j]; if (cls[a] === cls[b]) { ordr[i] = b; ordr[j] = a; } }
      for (let s = 0; s < 4; s++) cap[s] = c0[s]; let ok = true; const loose = tries > 9;
      for (let k = 0; k < m; k++) {
        const c = ordr[k], g = cg[c], q = cp[c]; let tot = 0, s = 0;
        for (s = 0; s < 4; s++) tot += W4[s] = cap[s] > 0 && (okS[s * 5 + g] || loose) ? cap[s] * (q ? sp[s * 5 + g] : 1) : 0;
        if (!(tot > 0)) { ok = false; break; } let r = rnd() * tot; for (s = 0; s < 3; s++) { r -= W4[s]; if (r < 0) break; } while (!W4[s]) s = (s + 3) & 3;
        cap[s]--; who[k] = s;
      }
      if (ok) { for (let k = 0; k < m; k++) H[who[k] * 5 + cg[ordr[k]]] |= cq[ordr[k]]; break; }
    }
    return kp;
  }
  function start() { kitPts = deal(); D = I.dealer & 1; A = I.points; n = 0; tp = 0; left = I.counts.reduce((a, b) => a + b, 0); }
  function resume() { // put the current single-card trick back on the table
    for (const q of I.trick.plays) { const c = q.cards[0], g = grp[c], b = bit[c]; left++; H[q.seat * 5 + g] |= 1 << b; put(q.seat, mv(g, b)); }
  }
  const score = () => { const v = table[Math.min(79, A / 5)]; return (I.me & 1) === D ? v : 1 - v; };

  /* ----- moves ----- */
  // cards that nothing hidden separates and that carry the same points are the same move
  function moves(m, g, oth, out) { let prev = -1; for (let z = m; z; z &= z - 1) { const b = lo(z), q = 1 << b, p = P10[g] & q ? 2 : P5[g] & q ? 1 : 0; if (prev >= 0 && (prev & 3) === p && !(oth & ((q - 1) & ~((2 << (prev >> 2)) - 1)))) { prev = b << 2 | p; continue; } prev = b << 2 | p; out.push(mv(g, b)); } }
  function legal(p) {
    const o = p * 5, out = [];
    if (n && H[o + lg]) moves(H[o + lg], lg, union(lg) & ~H[o + lg], out); else for (let g = 0; g < 5; g++) if (H[o + g]) moves(H[o + g], g, union(g) & ~H[o + g], out);
    return out;
  }
  const time = () => (typeof performance !== 'undefined' ? performance : Date).now();

  function treeSearch(iters, ms) { // information-set tree search over single cards
    const root = { n: 0, k: new Map() }, t0 = time(); let i = 0;
    for (; i < iters; i++) {
      if (ms && (i & 63) === 0 && time() - t0 > ms) break;
      start(); resume(); let p = I.me, node = root, d = 0; const path = [];
      while (left > 0 && d < P.depth) {
        const L = legal(p); let pick = null, bv = -1, fresh = 0, fm = -1;
        for (const m of L) { const c = node.k.get(m); if (!c) { if (rnd() * ++fresh < 1) fm = m; } else c.a++; }
        if (fresh) { if (fresh > 1 && rnd() < .5) { const q = policy(p); if (!node.k.has(q) && L.includes(q)) fm = q; } pick = { m: fm, p, n: 0, w: 0, a: 1, k: new Map() }; node.k.set(fm, pick); }
        else for (const m of L) { const c = node.k.get(m), v = ((p & 1) === (I.me & 1) ? c.w / c.n : 1 - c.w / c.n) + P.c * .35 * Math.sqrt(Math.log(c.a) / c.n); if (v > bv) { bv = v; pick = c; } }
        path.push(pick); p = put(p, pick.m); node = pick; d++; if (fresh) break;
      }
      finish(p); const v = score(); for (const c of path) { c.n++; c.w += v; }
    }
    let best = null; for (const c of root.k.values()) if (!best || c.n > best.n) best = c;
    AI.last = { iters: i, ms: time() - t0, moves: [...root.k.values()].map(c => ({ card: at[c.m >> 5][c.m & 31], n: c.n, v: c.w / c.n })).sort((a, b) => b.n - a.n) };
    return best;
  }
  // race whole-card-set options against each other on the same deals, dropping the worst
  function race(opts, run, iters, ms) {
    let live = opts.map(o => ({ o, w: 0, n: 0 })); const t0 = time(), rounds = Math.max(1, Math.ceil(Math.log2(live.length)));
    for (let r = 0; r < rounds && live.length > 1; r++) {
      const per = Math.max(8, Math.floor(iters / rounds / live.length));
      for (let i = 0; i < per; i++) { if (ms && time() - t0 > ms * (r + 1) / rounds) break; run(live); }
      live.sort((a, b) => b.w / b.n - a.w / a.n); if (r < rounds - 1) live = live.slice(0, Math.max(2, live.length >> 1));
    }
    return live.sort((a, b) => b.w / b.n - a.w / a.n)[0];
  }
  const snap = new Int32Array(20);
  function multi(plays, p) { // finish a trick of several cards each, then play on. plays: [{seat, cards}]
    const k = plays[0].cards.length, g = grp[plays[0].cards[0]]; let win = plays[0].seat, wg = g, top = Math.max(...plays[0].cards.map(c => bit[c])), pts = 0; tp = 0; n = 1; lg = g; // n stays above 0 so discards are read as follows
    const lay = (seat, cs) => {
      let G0 = grp[cs[0]], same = true, t = 0; for (const c of cs) { const x = grp[c], b = bit[c]; H[seat * 5 + x] &= ~(1 << b); pts += S.pts(c); if (x !== G0) same = false; if (b > t) t = b; }
      if (seat !== plays[0].seat && same && G0 === 4 && g !== 4 && (wg !== 4 || beats(4, t, 4, top))) { win = seat; wg = 4; top = t; }
    };
    for (const q of plays) lay(q.seat, q.cards);
    for (let c = plays.length; c < 4; c++, p = (p + 1) & 3) {
      const o = p * 5, cs = [], mate = (win & 1) === (p & 1); let m = H[o + g];
      if (!m && g !== 4 && !mate && cnt(H[o + 4]) >= k) { let t = H[o + 4]; if (wg !== 4 || hi(t) > top) { const pick = []; if (wg === 4) { pick.push(hi(t)); t &= ~(1 << hi(t)); } while (pick.length < k) { const b = junk(t, 4); pick.push(b); t &= ~(1 << b); } lay(p, pick.map(b => at[4][b])); continue; } }
      while (cs.length < k) { let x; if (m) { const b = mate ? gift(m, g) : junk(m, g); m &= ~(1 << b); x = mv(g, b); } else x = discard(o, mate); cs.push(at[x >> 5][x & 31]); H[o + (x >> 5)] &= ~(1 << (x & 31)); }
      lay(p, cs);
    }
    left = 0; for (let i = 0; i < 20; i++) left += cnt(H[i]);
    if ((win & 1) !== D) { A += pts; if (!left) A += 2 * kitPts; } n = 0; tp = 0; finish(win);
  }
  const mask = cs => { const m = new Int32Array(5); for (const c of cs) m[grp[c]] |= 1 << bit[c]; return m; };

  function play(inf, iters = 4000, ms = 0) {
    load(inf); const T = inf.trick, me = inf.me, hand = inf.hand;
    if (hand.length === 1) return hand.slice();
    if (T.plays.length && T.lead.shape.n > 1) { // answering a throw
      const k = T.lead.shape.n, g = T.lead.suit, mine = hand.filter(c => grp[c] === g), oth = hand.filter(c => grp[c] !== g), sets = new Map(), add = a => { if (a.length === k) sets.set(a.slice().sort((x, y) => x - y).join(), a); };
      if (mine.length === k) return mine;
      const by = f => a => a.slice().sort((x, y) => f(x) - f(y)), cost = c => (grp[c] === 4 ? 20 : 0) + bit[c];
      for (const f of [c => cost(c) + S.pts(c) * 3, c => cost(c) - S.pts(c) * 5, c => cost(c), c => cost(c) + S.pts(c) + (grp[c] < 4 ? hand.filter(d => grp[d] === grp[c]).length * 3 : 0)]) add(mine.length > k ? by(f)(mine).slice(0, k) : mine.concat(by(f)(oth).slice(0, k - mine.length)));
      if (!mine.length && g !== 4) { const t = by(c => bit[c])(hand.filter(c => grp[c] === 4)); if (t.length >= k) { add(t.slice(0, k)); add(t.slice(-k)); add(t.slice(0, k - 1).concat(t.slice(-1))); add(by(c => bit[c] - S.pts(c) * 3)(t).slice(0, k)); } }
      const opts = [...sets.values()]; if (opts.length < 2) return opts[0];
      return race(opts, live => { start(); snap.set(H); const kp = kitPts; for (const l of live) { H.set(snap); kitPts = kp; A = I.points; for (const q of T.plays) for (const c of q.cards) H[q.seat * 5 + grp[c]] |= 1 << bit[c]; multi([...T.plays, { seat: me, cards: l.o }], (me + 1) & 3); l.w += score(); l.n++; } }, iters, ms).o;
    }
    if (T.plays.length) { const f = hand.filter(c => grp[c] === T.lead.suit); if (f.length === 1) return f; }
    const throws = [];
    if (!T.plays.length) for (let g = 0; g < 5; g++) { // several certain winners together
      const top = Math.max(-1, ...hidden.filter(c => grp[c] === g).map(c => bit[c])), sure = hand.filter(c => grp[c] === g && (bit[c] > top || (g === 4 && bit[c] >= 12 && top <= eq && top >= 12)));
      if (sure.length > 1) throws.push(sure);
    }
    const best = treeSearch(throws.length ? iters * .7 : iters, throws.length ? ms * .7 : ms), one = [at[best.m >> 5][best.m & 31]];
    if (!throws.length) return one;
    return race([one, ...throws], live => { start(); snap.set(H); const kp = kitPts; for (const l of live) { H.set(snap); kitPts = kp; A = I.points; if (l.o.length === 1) { n = 0; tp = 0; left = I.counts.reduce((a, b) => a + b, 0); finish(put(me, mv(grp[l.o[0]], bit[l.o[0]]))); } else multi([{ seat: me, cards: l.o }], (me + 1) & 3); l.w += score(); l.n++; } }, Math.max(200, iters * .3), ms * .3).o;
  }

  /* ----- burying the kitty ----- */
  function buryKeep(hand, w) { // rule of thumb: lower is buried first
    const len = [0, 0, 0, 0, 0]; for (const c of hand) len[grp[c]]++;
    return c => { const g = grp[c], b = bit[c], p = S.pts(c); return (g === 4 ? 60 + b * 2 : (b === 11 ? 14 : b === 10 ? 4 : b * .25) + len[g] * w[1] + w[2 + g]) + p * w[0]; };
  }
  function buryOptions(hand, k) {
    const sets = new Map(), add = f => { const a = hand.slice().sort((x, y) => f(x) - f(y)).slice(0, S.KITTY); sets.set(a.slice().sort((x, y) => x - y).join(), a); };
    add(buryKeep(hand, [.45, .9, 0, 0, 0, 0, 0]));
    for (let i = 0; i < k * 6 && sets.size < k; i++) add(buryKeep(hand, [rnd() * 1.2 - .1, rnd() * 2, ...[0, 1, 2, 3].map(() => (rnd() < .35 ? -12 : 0) + rnd() * 6), 0].slice(0, 7)));
    return [...sets.values()];
  }
  function bury(inf, iters = 6000, ms = 0) {
    load({ ...inf, kitty: [], counts: inf.counts.map((c, i) => i === inf.me ? 12 : c), points: 0 }); const o = inf.me * 5;
    return race(buryOptions(inf.hand, 40), live => {
      start(); snap.set(H);
      for (const l of live) { H.set(snap); l.mk = l.mk || mask(l.o); l.kp = l.kp ?? S.sumPts(l.o); for (let g = 0; g < 5; g++) H[o + g] &= ~l.mk[g]; kitPts = l.kp; A = 0; n = 0; tp = 0; left = 48; finish(inf.me); l.w += score(); l.n++; }
    }, iters, ms).o;
  }

  /* ----- calling trump: imagine the rest of the deal with and without the call ----- */
  function declare(G, me, iters = 200, ms = 0) {
    const opts = S.declOptions(G, me), h = G.hands[me]; if (!opts.length) return null;
    const late = G.phase === 'declare', d = G.decl, pool = [], seen = new Set(h), t0 = time(); for (let c = 0; c < 54; c++) if (!seen.has(c)) pool.push(c);
    const lv = G.x.level, tot = opts.map(() => 0); let N = 0;
    for (; N < iters; N++) {
      if (ms && time() - t0 > ms) break;
      for (let i = pool.length - 1; i > 0; i--) { const j = (rnd() * (i + 1)) | 0, t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
      if (d) d.cards.forEach(c => { const i = pool.indexOf(c); if (i >= 0) { pool.splice(i, 1); pool.unshift(c); } });
      const hs = [[], [], [], []]; hs[me] = h.slice(); let q = 0;
      if (d && d.seat !== me) { hs[d.seat].push(...pool.slice(0, d.cards.length)); q = d.cards.length; }
      for (let s = 0; s < 4; s++) while (hs[s].length < 12) hs[s].push(pool[q++]); const kit = pool.slice(q);
      const val = (trump, seat) => {
        const dealer = G.dealer < 0 ? seat : G.dealer, x = { trump, level: lv }; setup(x); tkey = ''; values(G.levels, dealer, G.rules);
        const all = hs[dealer].concat(kit), f = buryKeep(all, [.45, .9, 0, 0, 0, 0, 0]), b = all.sort((a, c) => f(a) - f(c)).slice(0, S.KITTY), bs0 = new Set(b);
        H.fill(0); for (let s = 0; s < 4; s++) for (const c of s === dealer ? all : hs[s]) if (!bs0.has(c)) H[s * 5 + grp[c]] |= 1 << bit[c];
        kitPts = S.sumPts(b); D = dealer & 1; A = 0; n = 0; tp = 0; left = 48; finish(dealer); const v = table[Math.min(79, A / 5)]; return (me & 1) === D ? v : 1 - v;
      };
      // without my call: the standing call holds, or whoever has the best level card calls
      let base0; if (d) base0 = val(d.suit, d.seat);
      else { let bs1 = null, bl = -1; for (let s = 0; s < 4; s++) { if (s === me && late) continue; for (const c of hs[s]) if (S.suitOf(c) < 4 && S.rankOf(c) === lv) { const k = hs[s].filter(z => S.suitOf(z) === S.suitOf(c)).length + rnd(); if (k > bl && (k > 3.2 || late)) { bl = k; bs1 = [S.suitOf(c), s]; } } } const kc = kit.find(c => S.rankOf(c) === lv); base0 = bs1 && !late ? val(...bs1) : val(S.suitOf(kc ?? kit.filter(c => S.suitOf(c) < 4).sort((a, b) => S.rankOf(b) - S.rankOf(a))[0]), (rnd() * 4) | 0); }
      opts.forEach((o, i) => { tot[i] += val(o.suit, me) - base0; });
    }
    let bi = 0; tot.forEach((v, i) => { if (v > tot[bi]) bi = i; });
    return tot[bi] / N > (late || d ? 0 : .012) ? opts[bi] : null;
  }
  return { P, info, play, bury, declare, last: null };
})(SJ);
