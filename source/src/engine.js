/* ===== Sheng Ji rules =====
   The app plays with DECKS = 1. The rules below also cover pairs and tractors for 2 decks.
   Card id 0..54*DECKS-1. id%54: 0..51 = suit*13+rank-2, 52 small joker, 53 big joker.
   Suits 0 spades, 1 hearts, 2 clubs, 3 diamonds, 4 trump (or "no trump" when declared). */
const SJ = ((DECKS) => {
  const N = 54 * DECKS, KITTY = DECKS === 1 ? 6 : 8, STEP = 20 * DECKS; // attackers need 2 STEPs of points
  // levels gained by result: attackers' points 0, 5-15, 20-35 (dealer's team gains), 40-55, 60-75, 80-95, 100+ (attackers gain)
  const STANDARD = [2, 1, 1, 0, 0, 1, 2];
  const bracket = p => { p /= DECKS; return p <= 0 ? 0 : p < 100 ? 1 + Math.floor(p / 20) : 6; };
  const face = id => id % 54;
  const suitOf = id => face(id) >= 52 ? 4 : (face(id) / 13) | 0;
  const rankOf = id => face(id) >= 52 ? face(id) - 37 : face(id) % 13 + 2; // jokers 15, 16
  const pts = id => ({ 5: 5, 10: 10, 13: 10 })[rankOf(id)] || 0;
  const sumPts = cs => cs.reduce((a, c) => a + pts(c), 0);
  const es = (id, x) => (suitOf(id) === 4 || rankOf(id) === x.level || suitOf(id) === x.trump) ? 4 : suitOf(id);
  const str = (id, x) => {
    const r = rankOf(id);
    if (r === 16) return 15;
    if (r === 15) return 14;
    if (r === x.level) return (x.trump === 4 || suitOf(id) === x.trump) ? 13 : 12;
    return r < x.level ? r - 2 : r - 3;
  };
  const team = s => s % 2;
  const inSuit = (cards, s, x) => cards.filter(c => es(c, x) === s);

  // pairs as [{s: strength, cards:[a,b]}], strongest first
  function pairs(cards, x) {
    const m = {};
    for (const c of cards) (m[face(c)] = m[face(c)] || []).push(c);
    return Object.values(m).filter(a => a.length === 2).map(a => ({ s: str(a[0], x), cards: a })).sort((a, b) => b.s - a.s);
  }
  // every tractor window of exactly len pairs, strongest first
  function windows(ps, len) {
    const by = {}, out = [];
    for (const p of ps) (by[p.s] = by[p.s] || []).push(p);
    for (let top = 15; top >= len - 1; top--) {
      const w = [];
      for (let k = 0; k < len; k++) { if (!by[top - k]) break; w.push(by[top - k][0]); }
      if (w.length === len) {
        out.push(w);
        for (let k = 0; k < len; k++) for (const alt of by[top - k].slice(1)) { const v = w.slice(); v[k] = alt; out.push(v); }
      }
    }
    return out;
  }
  function longest(ps, cap) { for (let l = Math.min(cap, ps.length); l >= 2; l--) if (windows(ps, l).length) return l; return 0; }

  // split one-suit cards into tractors, pairs, singles
  function decompose(cards, x) {
    let ps = pairs(cards, x), out = [];
    for (let l; (l = longest(ps, 99));) {
      const w = windows(ps, l)[0];
      out.push({ k: 'T', len: l, top: w[0].s, cards: w.flatMap(p => p.cards) });
      ps = ps.filter(p => !w.includes(p));
    }
    for (const p of ps) out.push({ k: 'P', len: 1, top: p.s, cards: p.cards });
    const used = new Set(out.flatMap(o => o.cards));
    for (const c of cards.filter(c => !used.has(c)).sort((a, b) => str(b, x) - str(a, x))) out.push({ k: 'S', len: 0, top: str(c, x), cards: [c] });
    return out;
  }
  const shape = comps => ({ T: comps.filter(c => c.k === 'T').map(c => c.len), P: comps.filter(c => c.k === 'P').length, n: comps.reduce((a, c) => a + c.cards.length, 0) });

  // what a set of same-suit cards can offer against a led shape
  function offer(cards, sh, x) {
    let ps = pairs(cards, x), sig = [], need = sh.P;
    for (const L of sh.T) {
      let rem = L;
      while (rem >= 2) {
        const l = longest(ps, rem); if (!l) break;
        const ws = windows(ps, l), w = ws[ws.length - 1];
        ps = ps.filter(p => !w.includes(p)); sig.push(l); rem -= l;
      }
      need += rem; sig.push(-1);
    }
    sig.push(Math.min(need, ps.length));
    return sig;
  }
  const cmp = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) { const d = (a[i] ?? -9) - (b[i] ?? -9); if (d) return d; } return 0; };
  const pairNeed = sh => sh.T.reduce((a, b) => a + b, 0) + sh.P;

  // null when legal, otherwise the reason
  function followError(hand, cards, lead, x) {
    const sh = lead.shape, s = lead.suit, SN = ['spades', 'hearts', 'clubs', 'diamonds', 'trump'];
    if (cards.length !== sh.n) return `Pick ${sh.n} card${sh.n > 1 ? 's' : ''}`;
    const have = inSuit(hand, s, x), put = inSuit(cards, s, x);
    if (put.length < Math.min(have.length, sh.n)) return have.length <= sh.n ? `Play all your ${SN[s]}` : `You must follow ${SN[s]}`;
    if (have.length > sh.n && pairNeed(sh)) {
      const np = Math.min(pairNeed(sh), pairs(have, x).length);
      if (pairs(put, x).length < np) return np > 1 ? `You must play ${np} pairs of ${SN[s]}` : `You must play a pair of ${SN[s]}`;
      if (cmp(offer(put, sh, x), offer(have, sh, x)) < 0) return `You must play your ${SN[s]} tractor`;
    }
    return null;
  }

  // strength of the main part if cards match the led shape, else -1
  function match(cards, sh, x) {
    const rec = (ps, i) => {
      if (i === sh.T.length) return ps.length >= sh.P ? { top: ps.length ? ps[0].s : -1 } : null;
      for (const w of windows(ps, sh.T[i])) { const r = rec(ps.filter(p => !w.includes(p)), i + 1); if (r) return { top: w[0].s }; }
      return null;
    };
    const r = rec(pairs(cards, x), 0);
    if (!r) return -1;
    return sh.T.length || sh.P ? r.top : Math.max(...cards.map(c => str(c, x)));
  }
  // current winner of a trick: {seat, suit, top}
  function winner(trick, x) {
    const l = trick.lead; let best = null;
    for (const p of trick.plays) {
      const s = es(p.cards[0], x);
      if (!p.cards.every(c => es(c, x) === s) || (s !== l.suit && s !== 4)) continue;
      const top = match(p.cards, l.shape, x);
      if (top < 0) continue;
      if (!best || (s === 4 && best.suit !== 4) || (s === best.suit && top > best.top)) best = { seat: p.seat, suit: s, top };
    }
    return best;
  }
  const mainKind = sh => sh.T.length ? 'T' : sh.P ? 'P' : 'S';

  // part of a throw that another hand can beat (weakest one), or null
  function throwFail(comps, suit, hands, x) {
    const bad = comps.filter(c => hands.some(h => {
      const mine = inSuit(h, suit, x);
      if (c.k === 'S') return mine.some(y => str(y, x) > c.top);
      const ps = pairs(mine, x);
      return c.k === 'P' ? ps.some(p => p.s > c.top) : windows(ps, c.len).some(w => w[0].s > c.top);
    }));
    return bad.length ? bad.sort((a, b) => a.top - b.top || a.cards.length - b.cards.length)[0] : null;
  }

  const sortHand = (h, x) => {
    const order = x.trump === 1 ? [4, 0, 3, 2] : x.trump === 0 ? [4, 1, 2, 3] : x.trump === 2 ? [4, 1, 0, 3] : x.trump === 3 ? [4, 0, 1, 2] : [4, 0, 1, 2, 3];
    return h.slice().sort((a, b) => order.indexOf(es(a, x)) - order.indexOf(es(b, x)) || str(b, x) - str(a, x) || suitOf(a) - suitOf(b) || a - b);
  };

  /* ===== Game flow ===== */
  const newGame = () => { const G = { levels: [2, 2], dealer: -1, handNo: 0, over: null }; startHand(G); return G; };
  // A whole number from 0 to n-1, every one equally likely, from the device's secure random source.
  // Values past the last full multiple of n are thrown away, because keeping them would favour low numbers.
  const word = new Uint32Array(1);
  function randomBelow(n) {
    const c = globalThis.crypto; if (!c?.getRandomValues) return Math.floor(Math.random() * n);
    const top = 4294967296 - 4294967296 % n; do c.getRandomValues(word); while (word[0] >= top); return word[0] % n;
  }
  function startHand(G) {
    const d = [...Array(N).keys()];
    for (let i = N - 1; i > 0; i--) { const j = randomBelow(i + 1);[d[i], d[j]] = [d[j], d[i]]; }
    const level = G.dealer < 0 ? 2 : G.levels[team(G.dealer)];
    Object.assign(G, {
      phase: 'deal', first: G.dealer < 0 ? randomBelow(4) : G.dealer, lastTo: -1, deck: d, dealt: 0, hands: [[], [], [], []], kitty: [], decl: null, x: { trump: 4, level },
      ready: [false, false, false, false], points: 0, taken: [], trick: null, last: null, hist: [], picked: null, show: null, waited: false, turn: -1, played: [],
      voids: [0, 1, 2, 3].map(() => [false, false, false, false, false]), result: null, note: null, noteId: G.noteId || 0, handNo: G.handNo + 1
    });
  }
  const note = (G, text) => { G.note = text; G.noteId++; };
  function dealTick(G) { // one card to the next player in turn
    const first = G.first ?? (G.dealer < 0 ? 0 : G.dealer), s = (first + G.dealt) % 4;
    G.lastTo = s; G.hands[s].push(G.deck[G.dealt++]);
    if (G.dealt === N - KITTY) { G.kitty = G.deck.slice(N - KITTY); G.phase = 'declare'; }
  }
  const declVal = d => d ? d.v : 0;
  function declOptions(G, seat) {
    if (G.phase !== 'deal' && G.phase !== 'declare') return [];
    if (DECKS === 1 && G.decl) return []; // the first card shown sets trump for good
    const h = G.hands[seat], out = [], d = G.decl;
    for (let s = 0; s < 4; s++) {
      const cs = h.filter(c => suitOf(c) === s && rankOf(c) === G.x.level);
      if (cs.length) out.push({ suit: s, cards: cs, v: cs.length });
    }
    if (DECKS === 2) for (const r of [15, 16]) { const cs = h.filter(c => rankOf(c) === r); if (cs.length === 2) out.push({ suit: 4, cards: cs, v: r - 12 }); }
    return out.filter(o => o.v > declVal(d) && (!d || d.seat !== seat || o.suit === d.suit));
  }
  function finishDeclare(G) {
    if (!G.decl) {
      const lv = G.kitty.find(c => rankOf(c) === G.x.level);
      const pick = lv ?? G.kitty.filter(c => suitOf(c) < 4).sort((a, b) => rankOf(b) - rankOf(a))[0];
      G.x = { ...G.x, trump: suitOf(pick) };
      if (G.dealer < 0) G.dealer = G.first ?? 0;
      note(G, 'Nobody declared, so the kitty set trump');
    } else if (G.dealer < 0) G.dealer = G.decl.seat;
    G.picked = G.kitty.slice(); if (G.open?.kitty) G.show = 'kitty'; // face up for the table before the dealer takes it
    G.hands[G.dealer].push(...G.kitty); G.phase = 'bury'; G.turn = G.dealer;
  }
  // apply a player's action; returns an error string or null
  function act(G, seat, a) {
    if (a.t === 'declare') {
      const o = declOptions(G, seat).find(o => o.suit === a.suit && o.v === a.v);
      if (!o) return 'That declaration no longer works';
      G.decl = { seat, suit: o.suit, cards: o.cards, v: o.v }; G.x = { ...G.x, trump: o.suit };
      G.ready = [false, false, false, false]; return null;
    }
    if (a.t === 'ready') { if (G.phase === 'declare') G.ready[seat] = true; return null; }
    if (G.show && (a.t === 'bury' || a.t === 'play')) return 'The cards are still being shown';
    if (a.t === 'bury') {
      if (G.phase !== 'bury' || seat !== G.dealer) return 'Not now';
      if (!own(G, seat, a.cards) || a.cards.length !== KITTY) return `Pick ${KITTY} cards to bury`;
      G.kitty = a.cards.slice(); G.hands[seat] = G.hands[seat].filter(c => !a.cards.includes(c));
      G.phase = 'play'; G.trick = { plays: [], lead: null }; G.turn = seat; if (G.open?.buried) G.show = 'buried'; return null;
    }
    if (a.t === 'play') {
      if (G.phase !== 'play' || seat !== G.turn) return 'Not your turn';
      if (!own(G, seat, a.cards) || !a.cards.length) return 'Pick your cards';
      let cards = a.cards.slice(); const h = G.hands[seat], T = G.trick;
      if (!T.plays.length) {
        const s = es(cards[0], G.x);
        if (!cards.every(c => es(c, G.x) === s)) return 'Lead cards of one suit';
        let comps = decompose(cards, G.x);
        if (comps.length > 1) {
          const bad = throwFail(comps, s, G.hands.filter((_, i) => i !== seat), G.x);
          if (bad) { cards = bad.cards; comps = decompose(cards, G.x); note(G, 'Throw was beaten, so the smallest part is played'); }
        }
        T.lead = { suit: s, shape: shape(comps), seat };
      } else {
        const e = followError(h, cards, T.lead, G.x); if (e) return e;
        if (cards.some(c => es(c, G.x) !== T.lead.suit)) G.voids[seat][T.lead.suit] = true;
      }
      T.plays.push({ seat, cards: sortHand(cards, G.x) });
      G.hands[seat] = h.filter(c => !cards.includes(c)); G.played.push(...cards);
      if (T.plays.length === 4) { G.phase = 'trickEnd'; T.win = winner(T, G.x).seat; G.turn = -1; } else G.turn = (seat + 1) % 4;
      return null;
    }
    if (a.t === 'next') { if (G.phase === 'handEnd' && !G.over) startHand(G); return null; }
    return 'Unknown action';
  }
  const own = (G, s, cs) => Array.isArray(cs) && new Set(cs).size === cs.length && cs.every(c => G.hands[s].includes(c));
  function endTrick(G) {
    const T = G.trick, w = T.win, all = T.plays.flatMap(p => p.cards);
    if (team(w) !== team(G.dealer)) { G.points += sumPts(all); G.taken.push(...all.filter(pts)); }
    G.last = T; G.hist.push({ lead: T.lead, plays: T.plays });
    if (G.hands[0].length) { G.trick = { plays: [], lead: null }; G.turn = w; G.phase = 'play'; return; }
    const kp = sumPts(G.kitty), sh = T.lead.shape;
    const mult = 2 * (sh.T.length ? 2 * Math.max(...sh.T) : sh.P ? 2 : 1);
    const bonus = team(w) !== team(G.dealer) ? kp * mult : 0;
    G.points += bonus; finishHand(G, { kittyPts: kp, mult, bonus });
  }
  function finishHand(G, r) {
    const D = team(G.dealer), p = G.points, before = G.levels.slice(), oldDealer = G.dealer;
    const win = p < 2 * STEP ? D : 1 - D, up = (G.rules || STANDARD)[bracket(p)];
    if (G.levels[win] + up > 14) G.over = { team: win }; // going above ace wins the game
    G.levels[win] = Math.min(14, G.levels[win] + up);
    G.dealer = win === D ? (G.dealer + 2) % 4 : (G.dealer + 1) % 4;
    G.result = { ...r, points: p, win, up: G.levels[win] - before[win], before, oldDealer }; G.phase = 'handEnd'; G.turn = -1;
  }
  // the cards each seat was dealt, before the dealer took the kitty. Only for after the hand: view() is what guards it.
  function dealtHands(G) {
    if (G.first == null) return null; // saved by a version that didn't record who drew first
    const out = [[], [], [], []]; G.deck.slice(0, N - KITTY).forEach((c, i) => out[(G.first + i) % 4].push(c)); return out;
  }
  // what one seat is allowed to see
  function view(G, me) {
    const { phase, x, dealer, levels, decl, points, trick, last, turn, note, noteId, ready, result, over, handNo, taken } = G;
    const showK = phase === 'handEnd' || (me === dealer && (phase === 'play' || phase === 'trickEnd'));
    return { phase, x, dealer, levels, decl, points, trick, last, turn, note, noteId, ready, result, over, handNo, taken, me, show: G.show || null, picked: G.open?.kitty ? G.picked : null, buried: G.open?.buried && (phase === 'play' || phase === 'trickEnd') ? G.kitty : null, lastTo: G.lastTo, nextTo: phase === 'deal' ? ((G.first ?? (dealer < 0 ? 0 : dealer)) + G.dealt) % 4 : -1, toDeal: phase === 'deal' ? N - KITTY - G.dealt : 0,
      win: trick && trick.plays.length ? winner(trick, x).seat : -1, hand: G.hands[me], counts: G.hands.map(h => h.length), kitty: showK ? G.kitty : null, dealt: phase === 'handEnd' ? dealtHands(G) : null, opts: declOptions(G, me) };
  }

  /* ===== Bots: use only their own hand and public information ===== */
  function know(G, seat) {
    const x = G.x, seen = new Set([...G.hands[seat], ...G.played, ...((seat === G.dealer || G.open?.buried) && G.phase !== 'bury' ? G.kitty : [])]);
    const un = [[], [], [], [], []];
    for (let c = 0; c < N; c++) if (!seen.has(c)) un[es(c, x)].push(c);
    return { x, un, up: un.map(u => pairs(u, x)), voids: G.voids, seat };
  }
  const RUFF = { S: .75, P: .35, T: .1 };
  function higher(K, s, kind, top) {
    if (kind === 'S') return 1 - Math.pow(2 / 3, K.un[s].filter(c => str(c, K.x) > top).length);
    const n = K.up[s].filter(p => p.s > top).length;
    return 1 - Math.pow(kind === 'P' ? 8 / 9 : .97, n);
  }
  function beatP(K, o, suit, w, kind) { // chance seat o beats current best w
    const v = K.voids[o];
    if (suit === 4) return v[4] ? 0 : .85 * higher(K, 4, kind, w.top);
    const pv = v[suit] ? 1 : Math.pow(2 / 3, K.un[suit].length);
    const ruff = v[4] ? 0 : w.suit === 4 ? .7 * higher(K, 4, kind, w.top) : RUFF[kind];
    return pv * ruff + (1 - pv) * (w.suit === 4 ? 0 : .85 * higher(K, suit, kind, w.top));
  }
  function costFn(hand, x) {
    const ps = new Set(pairs(hand, x).flatMap(p => p.cards)), late = hand.length <= 3 ? .4 : 1;
    return c => {
      const t = es(c, x) === 4, s = str(c, x);
      return late * (t ? 1.2 + s * .45 + (s >= 14 ? 2 : 0) : s === 11 ? 3 : s === 10 ? 1.4 : s * .1) + (ps.has(c) ? (t ? 1.2 : .7) : 0);
    };
  }
  // cheapest legal follow under a per-card price
  function fill(hand, lead, price, x) {
    const sh = lead.shape, by = (a, b) => price(a) - price(b), have = inSuit(hand, lead.suit, x);
    if (have.length <= sh.n) return have.concat(hand.filter(c => !have.includes(c)).sort(by).slice(0, sh.n - have.length));
    let ps = pairs(have, x), out = [], need = sh.P; const pp = p => price(p.cards[0]) + price(p.cards[1]);
    const take = w => { for (const p of w) out.push(...p.cards); ps = ps.filter(p => !w.includes(p)); };
    for (const L of sh.T) {
      let rem = L;
      while (rem >= 2) { const l = longest(ps, rem); if (!l) break; take(windows(ps, l).sort((a, b) => a.reduce((t, p) => t + pp(p), 0) - b.reduce((t, p) => t + pp(p), 0))[0]); rem -= l; }
      need += rem;
    }
    take(ps.sort((a, b) => pp(a) - pp(b)).slice(0, need));
    return out.concat(have.filter(c => !out.includes(c)).sort(by).slice(0, sh.n - out.length));
  }
  function botFollow(G, seat) {
    const x = G.x, hand = G.hands[seat], T = G.trick, L = T.lead, sh = L.shape, K = know(G, seat), cost = costFn(hand, x), kind = mainKind(sh);
    const C = [fill(hand, L, c => cost(c) + pts(c) * 2, x), fill(hand, L, c => cost(c) - pts(c), x)];
    const have = inSuit(hand, L.suit, x), src = have.length >= sh.n ? have : have.length ? null : inSuit(hand, 4, x);
    if (src && src.length >= sh.n) {
      const single = sh.T.length + sh.P + (sh.n - 2 * pairNeed(sh)) === 1;
      if (single) {
        if (kind === 'S') { const s = new Set(); for (const c of src) if (!s.has(face(c))) { s.add(face(c)); C.push([c]); } }
        else for (const w of kind === 'P' ? pairs(src, x).map(p => [p]) : windows(pairs(src, x), sh.T[0])) C.push(w.flatMap(p => p.cards));
      } else if (!have.length) for (const sg of [1, -1]) { // ruff a throw
        let ps = pairs(src, x), out = [], ok = true;
        const take = w => { w.forEach(p => out.push(...p.cards)); ps = ps.filter(p => !w.includes(p)); };
        for (const l of sh.T) { const w = windows(ps, l); if (!w.length) { ok = false; break; } take(sg > 0 ? w[w.length - 1] : w[0]); }
        if (!ok || ps.length < sh.P) continue;
        take(sg > 0 ? (sh.P ? ps.slice(-sh.P) : []) : ps.slice(0, sh.P));
        const rest = src.filter(c => !out.includes(c)).sort((a, b) => sg * (str(a, x) - str(b, x)));
        C.push(out.concat(rest.slice(0, sh.n - out.length)));
      }
    }
    const later = []; for (let s = (seat + 1) % 4; s !== L.seat; s = (s + 1) % 4) later.push(s);
    const table = T.plays.reduce((a, p) => a + sumPts(p.cards), 0); let best = null;
    for (const cards of C) {
      if (cards.length !== sh.n || followError(hand, cards, L, x)) continue;
      const w = winner({ lead: L, plays: [...T.plays, { seat, cards }] }, x);
      let p; if (team(w.seat) === team(seat)) { p = 1; for (const o of later) if (team(o) !== team(seat)) p *= 1 - beatP(K, o, L.suit, w, kind); }
      else { p = 0; for (const o of later) if (team(o) === team(seat)) p = .8 * beatP(K, o, L.suit, w, kind); }
      const P = table + sumPts(cards) + 3 + later.length * 1.5, v = (2 * p - 1) * P - cards.reduce((a, c) => a + cost(c), 0);
      if (!best || v > best.v) best = { v, cards };
    }
    return best.cards;
  }
  function botLead(G, seat) {
    const x = G.x, hand = G.hands[seat], K = know(G, seat), cost = costFn(hand, x), def = team(seat) === team(G.dealer), C = [];
    const nT = inSuit(hand, 4, x).length;
    for (let s = 0; s < 5; s++) {
      const mine = inSuit(hand, s, x); if (!mine.length) continue;
      const comps = decompose(mine, x), ps = pairs(mine, x), seen = new Set();
      for (const c of mine) if (!seen.has(face(c))) { seen.add(face(c)); C.push([s, [c]]); }
      for (const p of ps) C.push([s, p.cards]);
      for (const c of comps) if (c.k === 'T') C.push([s, c.cards]);
      const sure = comps.filter(c => !throwFail([c], s, [K.un[s]], x));
      if (sure.length > 1) C.push([s, sure.flatMap(c => c.cards)]);
    }
    const opp = [(seat + 1) % 4, (seat + 3) % 4], mate = (seat + 2) % 4; let best = null;
    for (const [s, cards] of C) {
      const comps = decompose(cards, x), kind = mainKind(shape(comps)), top = comps[0].top, n = cards.length;
      let p = 1; for (const o of opp) p *= 1 - beatP(K, o, s, { suit: s, top: comps.length > 1 ? 99 : top }, kind);
      if (p < .5 && s !== 4) p += (1 - p) * .25 * (K.voids[mate][s] && !K.voids[mate][4] ? 2 : 1);
      const len = inSuit(hand, s, x).length;
      let v = p * (sumPts(cards) + 3 + 4 * n) - (1 - p) * (sumPts(cards) * 1.5 + 2 + 2 * n) - cards.reduce((a, c) => a + cost(c), 0);
      if (s === 4) v += def && nT > 8 && K.un[4].length > 6 ? 2 : -1.5;
      else if (n === 1) v += len <= 2 ? .8 : 0;
      if (!best || v > best.v) best = { v, cards };
    }
    return best.cards;
  }
  const botPlay = (G, seat) => G.trick.plays.length ? botFollow(G, seat) : botLead(G, seat);
  function botBury(G, seat) {
    const x = G.x, h = G.hands[seat], len = [0, 1, 2, 3, 4].map(s => inSuit(h, s, x).length), ps = new Set(pairs(h, x).flatMap(p => p.cards));
    const keep = c => {
      const s = es(c, x), r = str(c, x);
      if (s === 4) return 100 + r;
      return (r === 11 ? 12 : r === 10 ? 3 : r * .15) + (ps.has(c) ? 4 + r * .2 : 0) + pts(c) * .45 + len[s] * .9;
    };
    return h.slice().sort((a, b) => keep(a) - keep(b)).slice(0, KITTY);
  }
  function botDeclare(G, seat) {
    const o = declOptions(G, seat), h = G.hands[seat], n = h.length, d = G.decl; if (!o.length || n < 4) return null;
    const w = s => h.reduce((a, c) => a + (suitOf(c) === 4 ? 1.5 : rankOf(c) === G.x.level ? 1.2 : suitOf(c) === s ? 1 : 0), 0) / n;
    if (d && team(d.seat) === team(seat) && d.seat !== seat) return null;
    let best = null;
    for (const q of o) {
      if (q.suit === 4) {
        if (d && d.seat !== seat && G.phase === 'declare' && w(d.suit) < .26 && h.filter(c => rankOf(c) >= 13).length >= n * .36) return q;
        continue;
      }
      const need = d && d.seat === seat ? .38 : d ? .4 : G.phase === 'declare' ? .33 : .42;
      if (w(q.suit) >= need && (!best || w(q.suit) > w(best.suit))) best = q;
    }
    return best;
  }
  return { STANDARD, bracket, KITTY, NEED: 2 * STEP, face, suitOf, rankOf, pts, sumPts, es, str, team, inSuit, pairs, decompose, shape, followError, winner, sortHand, newGame, startHand, dealTick, declOptions, finishDeclare, act, endTrick, view, botPlay, botBury, botDeclare, match, windows };
})(typeof process !== 'undefined' && process.env && process.env.DECKS ? +process.env.DECKS : 1);
