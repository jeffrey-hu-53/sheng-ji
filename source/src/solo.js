/* Single player: you and three bots, never timed. */
{
  const $ = id => document.getElementById(id), S = SJ, body = document.body;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get(k) { try { return JSON.parse(localStorage.getItem('sj.' + k)); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem('sj.' + k) : localStorage.setItem('sj.' + k, JSON.stringify(v)); } catch { } } };
  const SUIT = ['♠\uFE0E', '♥\uFE0E', '♣\uFE0E', '♦\uFE0E'], SNAME = ['spades', 'hearts', 'clubs', 'diamonds', 'no trump'];
  const RN = r => ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' }[r] || String(r));
  const card = (id, cls = '', x, tag = 'div', attr = '') => {
    const s = S.suitOf(id), r = S.rankOf(id), t = x && S.es(id, x) === 4 ? ' t' : '';
    const label = s === 4 ? (r === 16 ? 'Big joker' : 'Small joker') : `${RN(r)} of ${SNAME[s]}`;
    return `<${tag} class="c${s === 1 || s === 3 || r === 16 ? ' r' : ''}${s === 4 ? ' j' : ''}${t} ${cls}" data-c="${id}" aria-label="${label}" ${attr}>${s === 4 ? `<i>J<br>O<br>K<br>E<br>R</i><em>${r === 16 ? '★\uFE0E' : '☆\uFE0E'}</em>` : `<i>${RN(r)}<b>${SUIT[s]}</b></i><em>${SUIT[s]}</em>`}</${tag}>`;
  };

  // Both games draw on the same table, so whichever is being played takes over its buttons.
  const taps = {}, claim = () => { for (const id in taps) $(id).onclick = taps[id]; };

  let G = null, V = null, sel = new Set(), tick = null, seenPlay = '', lastNote = 0, wasTurn = false, newCard = false, several = false, canDraw = false, waiting = null, waitAt = 0, seenDeal = '', fast = !!store.get('fast');
  const okRules = a => Array.isArray(a) && a.length === 7 && a.every(n => Number.isInteger(n) && n >= 0 && n <= 5);
  const rulesNow = () => { const a = store.get('rules'); return okRules(a) ? a : S.STANDARD.slice(); };
  const openNow = () => ({ kitty: true, buried: true, ...(store.get('open') || {}) }); // what the whole table, bots included, may see
  const me = 0, NAMES = ['You', 'Lan', 'Wei', 'Jun'];
  const show = s => { body.dataset.s = s; };
  let tt; const toast = m => { $('toast').textContent = m; $('toast').style.display = 'block'; clearTimeout(tt); tt = setTimeout(() => $('toast').style.display = 'none', 2600); };
  const sheet = html => { $('box').className = ''; $('box').innerHTML = html; $('sheet').classList.add('on'); $('sheet').scrollTop = 0; };
  const closeSheet = () => $('sheet').classList.remove('on');

  /* ---------- running the game: you are seat 0, bots are 1 to 3 ---------- */
  // The bots think in a worker so the page stays smooth. They are sent only what their seat can see.
  let brain = null, asks = new Map(), askId = 0, turnId = 0;
  const answer = q => q.k === 'play' ? AI.play(q.inf, 60000, q.ms) : q.k === 'bury' ? AI.bury(q.inf, 60000, q.ms) : AI.declare(q.g, q.seat, 4000, q.ms);
  try {
    const src = $('engine').textContent + '\n' + $('ai').textContent + '\nconst answer = ' + answer + ';onmessage = e => { let r = null, bad = false; try { r = answer(e.data); } catch { bad = true; } postMessage({ id: e.data.id, r, bad }); };';
    brain = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    brain.onmessage = e => { const f = asks.get(e.data.id); asks.delete(e.data.id); f && f(e.data.bad ? undefined : e.data.r); };
    brain.onerror = () => { brain = null; for (const f of asks.values()) f(undefined); asks.clear(); };
  } catch { brain = null; }
  const ask = q => new Promise(ok => { if (brain) { const id = ++askId; asks.set(id, ok); brain.postMessage({ ...q, id }); } else setTimeout(() => { try { ok(answer({ ...q, ms: Math.min(q.ms, 250) })); } catch { ok(undefined); } }, 20); });
  const think = async (i, ms) => (G.phase === 'bury' ? await ask({ k: 'bury', inf: AI.info(G, i), ms }) || S.botBury(G, i) : await ask({ k: 'play', inf: AI.info(G, i), ms }) || S.botPlay(G, i));
  const call = i => { if (!S.declOptions(G, i).length) return null; const hands = [[], [], [], []]; hands[i] = G.hands[i]; return ask({ k: 'declare', seat: i, g: { hands, x: G.x, decl: G.decl, rules: G.rules, dealer: G.dealer, levels: G.levels, phase: G.phase }, ms: 50 }); };

  function push() { V = S.view(G, me); store.set('solo', G.over ? null : G); renderTable(); drive(); }
  function drive() {
    clearTimeout(tick); waiting = null; canDraw = false; const id = ++turnId, g = G; if (!G) return;
    // Single player is never timed: these moments last until you act. (A multiplayer mode would put a limit here.)
    const untilClick = f => { waiting = () => { if (live()) f(); }; waitAt = Date.now(); renderTable(); };
    // you just drew a card you can call with, so nobody else draws or calls until you decide
    const myChance = () => G.lastTo === me && !G.decl && !G.ready[me] && S.suitOf(G.hands[me].at(-1)) < 4 && S.rankOf(G.hands[me].at(-1)) === G.x.level;
    const live = () => id === turnId && G === g;
    const go = (ms, f) => { tick = setTimeout(() => { f(); push(); }, fast ? ms * .45 : ms); };
    // wait at least this long so moves are easy to follow, and longer only if the bot is still thinking
    const after = async (ms, job, f) => { const t = Date.now(), r = await job; if (!live()) return; tick = setTimeout(() => { if (live()) { f(r); push(); } }, Math.max(0, (fast ? ms * .45 : ms) - (Date.now() - t))); };
    const calls = async () => { // last chance once every card is out
      const first = (Math.random() * 4) | 0; for (let k = 0; k < 4; k++) { const i = (first + k) % 4; if (i === me) continue; const o = await call(i); if (!live()) return; if (o && !S.act(G, i, { t: 'declare', ...o })) return true; } };
    if (G.show) return untilClick(() => { G.show = null; push(); });
    if (G.phase === 'deal') { // whoever just got a card may call with it before the next one is dealt
      const s = G.lastTo, t = Date.now();
      if (myChance()) return untilClick(() => { S.dealTick(G); push(); });
      (s >= 0 && s !== me && !G.decl ? Promise.resolve(call(s)) : Promise.resolve(null)).then(o => {
        if (!live()) return; if (o && !S.act(G, s, { t: 'declare', ...o })) { G.pause = true; return push(); }
        if (V.nextTo === me && !G.decl) { canDraw = true; return renderTable(); } // your card: wait for you to draw it
        const wait = G.pause ? 1100 : G.decl ? (fast ? 50 : 85) : fast ? 100 : 190; // once trump is set the rest is dealt quickly
        G.pause = false; // a moment to see a call
        tick = setTimeout(() => { if (live()) { S.dealTick(G); push(); } }, Math.max(0, wait - (Date.now() - t)));
      });
    }
    else if (G.phase === 'declare') { const t = Date.now(); if (!G.ready[me] && S.declOptions(G, me).length) return untilClick(() => send({ t: 'ready' })); // you choose first, then the bots get a last chance
      calls().then(called => { if (!live()) return; if (called) return push(); if (G.ready[me] || !S.declOptions(G, me).length) tick = setTimeout(() => { if (live()) { S.finishDeclare(G); push(); } }, Math.max(0, 700 - (Date.now() - t))); }); } // otherwise wait for you
    else if ((G.phase === 'bury' || G.phase === 'play') && G.turn !== me) after(950, think(G.turn, fast ? 400 : 850), cards => { const i = G.turn, t = G.phase; if (S.act(G, i, { t, cards })) S.act(G, i, { t, cards: t === 'bury' ? S.botBury(G, i) : S.botPlay(G, i) }); });
    else if (G.phase === 'trickEnd') go(1700, () => S.endTrick(G));
  }
  function draw() { if (G?.phase === 'deal' && canDraw) { canDraw = false; S.dealTick(G); push(); } }
  async function send(a) {
    if (!G) return;
    if (a.t === 'draw') return draw();
    if (a.t === 'hint') { if (G.turn !== me || G.show) return; const g = G, id = turnId; $('acts').querySelector('[data-a=hint]').textContent = 'Thinking'; const c = await think(me, 600); if (G === g && id === turnId) { sel = new Set(c); renderTable(); } return; }
    const e = S.act(G, me, a); if (e) toast(e); else push();
  }
  // a click anywhere but the top bar moves on; the click that opened this moment doesn't count
  const onward = () => { if (!waiting || Date.now() - waitAt < 350) return false; const f = waiting; waiting = null; f(); return true; };
  $('table').addEventListener('click', e => { if (!e.target.closest('#bar')) onward(); });
  const press = matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click';
  function begin(game) { claim(); G = game; G.rules = rulesNow(); G.open = openNow(); if (G.show && !G.open[G.show]) G.show = null; G.hist ||= []; // games saved before the bots learned to look back
    lastNote = G.noteId; wasTurn = false; seenPlay = ''; sel.clear(); show('table'); push(); }
  function goHome() { clearTimeout(tick); waiting = null; turnId++; G = V = null; sel.clear(); show('home'); }

  /* ---------- screens ---------- */
  const rel = i => i, nm = i => NAMES[i];
  function why() { // reason the current pick can't be played, or null
    const cs = [...sel]; if (V.phase === 'bury') return cs.length === S.KITTY ? null : `Bury ${S.KITTY} cards (${cs.length} picked)`;
    if (!cs.length) return V.trick.plays.length ? 'Pick your card' : 'You lead. Pick a card';
    if (V.trick.plays.length) return S.followError(V.hand, cs, V.trick.lead, V.x);
    const s = S.es(cs[0], V.x); return cs.every(c => S.es(c, V.x) === s) ? null : 'Lead cards of one suit';
  }
  function renderTable() {
    if (!V) return; const v = V, x = v.x, mine = v.turn === me && !v.show && (v.phase === 'play' || v.phase === 'bury');
    for (const c of sel) if (!v.hand.includes(c)) sel.delete(c);
    if (v.noteId !== lastNote) { if (v.note && v.noteId > lastNote) toast(v.note); lastNote = v.noteId; }
    if (mine && !wasTurn) { try { navigator.vibrate?.(35); } catch { } }
    if (mine && !wasTurn && v.phase === 'play' && v.trick.plays.length) { const f = v.hand.filter(c => S.es(c, x) === v.trick.lead.suit); if (f.length === v.trick.lead.shape.n) sel = new Set(f); }
    if (!mine) { if (wasTurn) sel.clear(); several = false; } wasTurn = mine;
    const dk = v.phase === 'deal' || v.phase === 'declare' ? v.handNo + ':' + v.counts.join() : ''; newCard = v.lastTo >= 0 && !!dk && dk !== seenDeal; seenDeal = dk;
    const known = v.phase !== 'deal' && v.phase !== 'declare' || v.decl;
    $('iT').innerHTML = known ? (x.trump === 4 ? `None, ${RN(x.level)}` : `<span style="${x.trump % 2 ? 'color:#ffb3a6' : ''}">${SUIT[x.trump]}</span> ${RN(x.level)}`) : `? ${RN(x.level)}`;
    const dl = v.result ? v.result.oldDealer : v.dealer, att = dl >= 0 && me % 2 !== dl % 2;
    $('iPl').textContent = v.dealer < 0 ? 'Points' : att ? 'We took' : 'They took'; $('iP').textContent = `${v.points} / ${S.NEED}`; $('pts').className = dl < 0 ? '' : att ? 'ours' : 'theirs';
    $('iUs').textContent = RN(v.levels[me % 2]); $('iThem').textContent = RN(v.levels[1 - me % 2]);
    $('bLast').disabled = !v.last;

    const chip = c => { const t = S.suitOf(c), k = S.rankOf(c); return `<span class="chip${t === 1 || t === 3 || k === 16 ? ' r' : ''}${S.es(c, x) === 4 ? ' t' : ''}">${t === 4 ? (k === 16 ? 'Big ★\uFE0E' : 'Small ☆\uFE0E') : RN(k) + SUIT[t]}</span>`; };
    let h = '<div class="ring"></div>';
    for (let i = 0; i < 4; i++) {
      const p = rel(i), low = (v.phase === 'handEnd' || v.show) && innerWidth < 700 && p % 2; if (v.show && innerHeight <= 480 && p === 2 && !(v.decl && v.decl.seat === 2)) continue;
      h += `<div class="pl ${low ? 'low' : ''} ${v.turn === i ? 'on' : ''} " data-p="${p}"><b>${esc(nm(i))}</b>${v.decl && v.decl.seat === i ? `<span class="called" title="Called trump" aria-label="called trump">${v.decl.cards.map(chip).join('')}</span>` : ''}${dl === i ? '<span class="dl">Dealer</span>' : ''}<small>${p === 0 || low ? '' : (p === 2 ? 'partner' + (v.counts[i] ? ', ' : '') : '') + (p !== 2 || v.counts[i] ? `${v.counts[i]} card${v.counts[i] === 1 ? '' : 's'}` : '')}</small></div>`;
    }
    const plays = v.trick && (v.phase === 'play' || v.phase === 'trickEnd') ? v.trick.plays : [], key = v.handNo + ':' + v.counts.join();
    plays.forEach((p, k) => { h += `<div class="tr ${k === plays.length - 1 && key !== seenPlay ? 'new' : ''} ${v.win === p.seat ? 'win' : ''}" data-p="${rel(p.seat)}">${p.cards.map(c => card(c, '', x)).join('')}</div>`; });
    seenPlay = key; h += mid(v, plays); $('felt').innerHTML = h; $('felt').className = waiting && !v.show ? 'ask-now' : '';

    const list = (t, cs) => cs ? `<div><b>${t}</b><span>${S.sortHand(cs, x).map(chip).join('')}</span></div>` : '', inHand = v.phase !== 'deal' && v.phase !== 'declare' && v.phase !== 'handEnd';
    $('side').innerHTML = inHand ? (v.show === 'kitty' ? '' : list('Kitty', v.picked)) + (v.show === 'buried' ? '' : list('Buried', v.buried)) : '';
    // action row
    let a = '';
    if (v.show) a = `<p class="go">${press} anywhere to continue</p>`;
    else if (v.phase === 'deal' || v.phase === 'declare') {
      a = canDraw ? '<p>Your turn to draw</p><button class="main" data-a="draw">Draw</button>' : waiting ? `<p class="go">${press} anywhere else to skip</p>` : `<p>${v.decl ? 'Trump is set' : v.phase === 'deal' ? 'Dealing' : 'Turning over the kitty…'}</p>`;
    } else if (mine) { const e = why(); const lead = v.phase === 'play' && !v.trick.plays.length; a = `<p>${esc(e || (v.phase === 'bury' ? 'Ready to bury' : sel.size > 1 ? `Tap one again to play all ${sel.size}` : 'Tap it again to play'))}</p>${lead && v.hand.length > 1 ? `<button class="quiet" style="background:#ffffff1f" data-a="several" aria-pressed="${several}">${several ? 'Pick one' : 'Pick several'}</button>` : ''}<button class="quiet" style="background:#ffffff1f" data-a="hint">Hint</button>${v.phase === 'bury' ? `<button class="main" data-a="go" ${e ? 'disabled' : ''}>Bury</button>` : ''}`; }
    else if (v.phase === 'handEnd') a = `<p class="fin">${v.over ? '' : 'Hand finished'}</p>` + (v.dealt ? '<button class="quiet" style="background:#ffffff1f" data-a="reveal">Reveal hands</button>' : '') + (v.over ? '<button class="main" data-a="again">New game</button>' : '<button class="main" data-a="next">Next hand</button>');
    else a = `<p>${v.turn >= 0 ? `${esc(nm(v.turn))} ${v.phase === 'bury' ? 'is burying the kitty' : 'to play'}` : v.phase === 'trickEnd' ? `${esc(nm(v.trick.win))} won the trick` : ''}</p>`;
    $('acts').innerHTML = a; renderHand(mine);
  }
  function mid(v, plays) {
    if (v.phase === 'deal' || v.phase === 'declare') {
      const suits = v.opts.map(o => SNAME[o.suit]).join(' or '), say = v.decl ? `${v.decl.cards.map(c => card(c)).join('')}<p class="big">${esc(nm(v.decl.seat))} called ${SNAME[v.decl.suit]}</p>` : waiting ? `<div class="ask"><p class="big">Call trump?</p><p>${press} a highlighted card to call ${suits}.</p></div>` : `<div class="ask"><p class="big">${v.phase === 'deal' ? 'Dealing' : 'No trump called yet'}</p>${suits ? `<p>You can still call ${suits}. ${press} a highlighted card.</p>` : ''}</div>`;
      return (v.toDeal ? `<div class="c back deck ${canDraw ? 'ready' : ''}" data-draw></div>` : '') + (newCard ? `<div class="c back fly" data-p="${v.lastTo}"></div>` : '') + `<div id="mid" class="say"><div class="row" style="--w:46px;align-items:center">${say}</div></div>`;
    }
    if (v.show) { const k = v.show === 'kitty', cs = k ? v.picked : v.buried, p = S.sumPts(cs), who = v.dealer === me ? 'You' : nm(v.dealer); return `<div id="mid"><p class="big">${k ? `The kitty${v.dealer === me ? ' is yours' : ` goes to ${who}`}` : `${who} buried these`}</p><div class="row six">${S.sortHand(cs, v.x).map(c => card(c, '', v.x)).join('')}</div><p>${p ? `${p} points` : 'No points'}</p></div>`; }
    if (v.phase === 'bury') return `<div id="mid"><p class="big">${v.turn === me ? 'You took the kitty' : `${esc(nm(v.turn))} took the kitty`}</p>${v.turn === me ? `<p>Pick ${S.KITTY} cards to bury. Points you bury can count double for the other side.</p>` : ''}</div>`;
    if (v.phase === 'handEnd') {
      const r = v.result, us = r.win === me % 2;
      return `<div id="mid" style="background:var(--deep);padding:16px;border-radius:18px;z-index:2"><p class="big">${v.over ? (us ? 'You win the game!' : 'They win the game') : us ? 'Your side wins the hand' : 'Their side wins the hand'}</p><p>${me % 2 !== r.oldDealer % 2 ? 'Your side' : 'Their side'} took ${r.points} points and needed ${S.NEED}${r.bonus ? `; ${r.bonus} came from the kitty` : ''}. ${v.over ? '' : r.up ? `${us ? 'You go' : 'They go'} up ${r.up} level${r.up > 1 ? 's' : ''} to ${RN(v.levels[r.win])}.` : r.win !== r.oldDealer % 2 ? '' : 'No change in levels.'}${!v.over && r.win !== r.oldDealer % 2 ? ` ${us ? 'You take' : 'They take'} over the deal.` : ''}</p><p>Kitty${r.kittyPts ? ` (${r.kittyPts} points)` : ''}</p><div class="row" style="--w:38px;gap:5px">${v.kitty.map(c => card(c, '', v.x)).join('')}</div></div>`;
    }
    return '';
  }
  const callable = c => !!V && (V.phase === 'deal' || V.phase === 'declare') && !!V.opts.find(o => o.suit === S.suitOf(c));
  function renderHand(mine) {
    const x = V.x, H = S.sortHand(V.hand, x), el = $('hand'), W = Math.min(innerWidth - 24, 1100), low = innerHeight <= 480;
    const n = H.length, follow = mine && V.phase === 'play' && V.trick.plays.length ? V.trick.lead : null;
    const hasLead = follow && H.filter(c => S.es(c, x) === follow.suit).length, must = follow && hasLead >= follow.shape.n;
    const w = low ? 56 : Math.min(W > 640 ? 106 : 84, Math.max(56, innerHeight * (W > 640 ? .125 : .1))), per = low || W > 640 ? Math.max(n, 1) : (n <= 7 ? 7 : Math.min(9, Math.ceil(n / 2))), rows = [];
    for (let i = 0; i < n; i += per) rows.push(H.slice(i, i + per));
    el.style.setProperty('--w', w + 'px'); body.style.setProperty('--hh', w * 1.42 + 'px');
    el.innerHTML = rows.map(r => { const st = Math.min(w * .82, (W - w) / Math.max(1, r.length > 6 ? per - 1 : 5)); return `<div class="hr">${r.map((c, k) => card(c, (sel.has(c) ? 'sel ' : '') + (callable(c) ? 'call ' : waiting && V.opts.length ? 'dim ' : '') + (newCard && V.lastTo === me && c === V.hand.at(-1) ? 'fresh ' : '') + (must && S.es(c, x) !== follow.suit ? 'dim' : ''), x, 'button', `aria-pressed="${sel.has(c)}" ${k ? `style="margin-left:${st - w}px"` : ''}`)).join('')}</div>`; }).join('') || '<div style="height:20px"></div>';
  }
  addEventListener('resize', () => { if (V && body.dataset.s === 'table') renderTable(); });
  taps.hand = e => {
    const c = e.target.closest('[data-c]'); if (c && callable(+c.dataset.c)) { const o = V.opts.find(o => o.suit === S.suitOf(+c.dataset.c)); return send({ t: 'declare', suit: o.suit, v: o.v }); } // any card of the suit shows your level card
    if (!c || !V || V.turn !== me || V.show) return; const id = +c.dataset.c;
    const play = V.phase === 'play', need = play && V.trick.plays.length ? V.trick.lead.shape.n : 0;
    if (sel.has(id)) {
      if (play && !why()) return send({ t: 'play', cards: [...sel] }); // second tap plays it
      sel.delete(id);
    } else {
      if (play && !need && !several) sel.clear(); // a different card replaces the first
      else if (need && sel.size >= need) sel.delete(sel.values().next().value); // full: swap out the oldest pick
      sel.add(id);
    }
    renderTable();
  };
  taps.felt = e => { if (e.target.closest('[data-draw]')) draw(); };
  taps.acts = e => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.a === 'go') { b.disabled = true; return send({ t: 'bury', cards: [...sel] }); }
    if (d.a === 'several') { several = !several; if (!several) sel.clear(); return renderTable(); }
    if (d.a === 'reveal') return reveal();
    if (d.a === 'again') return begin(S.newGame()); send({ t: d.a });
  };
  function reveal() { // after a hand: what everyone started with
    const v = V; if (!v?.dealt) return;
    sheet(`<h2>Starting hands</h2><p>The ${v.dealt[me].length} cards each player was dealt, before the dealer took the kitty.</p>${v.dealt.map((cs, i) => `<section><h3>${esc(nm(i))}${i === (me + 2) % 4 ? ', your partner' : ''}${i === v.result.oldDealer ? ' <span class="dl">Dealer</span>' : ''}</h3><div class="dealt">${S.sortHand(cs, v.x).map(c => card(c, '', v.x)).join('')}</div></section>`).join('')}<button class="main" id="x">Close</button>`);
    $('box').classList.add('wide'); $('x').onclick = closeSheet;
  }
  taps.bLast = () => { const l = V.last; sheet(`<h2>Last trick</h2>${l.plays.map(p => `<div class="lt"><div class="cards">${p.cards.map(c => card(c, '', V.x)).join('')}</div><b>${esc(nm(p.seat))}${p.seat === l.win ? ' won' : ''}</b></div>`).join('')}<button class="main" id="x">Close</button>`); $('x').onclick = closeSheet; };
  taps.bMenu = () => {
    sheet(`<h2>Menu</h2>${V.kitty && V.phase !== 'handEnd' ? `<h3>Cards you buried</h3><div class="cards">${V.kitty.map(c => card(c, '', V.x)).join('')}</div>` : ''}
      <button class="main" id="x">Back to the game</button><button id="sp">${fast ? 'Speed: fast. Slow it down' : 'Speed: normal. Speed it up'}</button><div class="cols"><button id="ru">How to play</button><button id="st">Settings</button></div><button id="quit">Save and quit</button>`);
    $('x').onclick = closeSheet; $('ru').onclick = rules; $('st').onclick = settings; $('quit').onclick = () => { closeSheet(); goHome(); };
    $('sp').onclick = () => { fast = !fast; store.set('fast', fast); closeSheet(); };
  };
  const ROWS = ['0', '5 to 15', '20 to 35', '40 to 55', '60 to 75', '80 to 95', '100 or more'];
  const PRESETS = [['Standard', S.STANDARD], ['Every 20 points', [3, 2, 1, 0, 1, 2, 3]]];
  function settings() {
    let R = rulesNow();
    const row = i => `<div class="lv"><span>${ROWS[i]} points</span><button data-k="${i}" data-n="-1" aria-label="Fewer levels for ${ROWS[i]} points">−</button><output id="n${i}"></output><button data-k="${i}" data-n="1" aria-label="More levels for ${ROWS[i]} points">+</button></div>`;
    sheet(`<h2>Settings</h2><p>Choose how many levels a team goes up, by how many points the attackers take.</p><div class="cols">${PRESETS.map((p, i) => `<button data-p="${i}">${p[0]}</button>`).join('')}</div>
      <h3>Dealer's team wins and goes up</h3>${[0, 1, 2].map(row).join('')}<h3>Attackers take the deal and go up</h3>${[3, 4, 5, 6].map(row).join('')}
      <h3>Cards everyone can see</h3><div class="lv sw"><span>Show the kitty</span><button data-o="kitty"></button></div><div class="lv sw"><span>Show the buried cards</span><button data-o="buried"></button></div><p>Each is shown until you move on, then stays beside the table. The bots see what you see.</p>
      <p id="sNote"></p><button class="main" id="x">Done</button>`);
    let O = openNow();
    const draw = () => {
      $('box').querySelectorAll('[data-o]').forEach(b => { const on = O[b.dataset.o]; b.textContent = on ? 'On' : 'Off'; b.className = on ? 'main' : ''; b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', on); b.setAttribute('aria-label', b.previousElementSibling.textContent); });
      R.forEach((n, i) => { $('n' + i).textContent = n; $('box').querySelector(`[data-k="${i}"][data-n="-1"]`).disabled = n <= 0; $('box').querySelector(`[data-k="${i}"][data-n="1"]`).disabled = n >= 5; });
      $('box').querySelectorAll('[data-p]').forEach(b => { const on = PRESETS[b.dataset.p][1].join() === R.join(); b.className = on ? 'main' : ''; b.setAttribute('aria-pressed', on); });
      $('sNote').textContent = R.every(n => !n) ? 'With every result at 0, nobody can ever win the game.' : G ? 'Changes count from the hand you are playing now.' : 'The bots play to these settings too.';
    };
    const save = () => { store.set('rules', R); if (G) { G.rules = R.slice(); if (!G.over) store.set('solo', G); } draw(); };
    $('box').querySelectorAll('[data-k]').forEach(b => b.onclick = () => { const i = +b.dataset.k; R[i] = Math.max(0, Math.min(5, R[i] + +b.dataset.n)); save(); });
    $('box').querySelectorAll('[data-p]').forEach(b => b.onclick = () => { R = PRESETS[b.dataset.p][1].slice(); save(); });
    $('box').querySelectorAll('[data-o]').forEach(b => b.onclick = () => { const k = b.dataset.o; O = { ...O, [k]: !O[k] }; store.set('open', O); if (G) { G.open = { ...O }; if (G.show && !O[G.show]) { G.show = null; push(); } else { V = S.view(G, me); store.set('solo', G.over ? null : G); renderTable(); } } draw(); });
    $('x').onclick = closeSheet; draw();
  }
  function rules() {
    const R = G?.rules || rulesNow(), up = n => n ? `up ${n} level${n > 1 ? 's' : ''}` : 'no levels';
    sheet(`<h2>How to play</h2><p>Four players, two teams, one deck with both jokers. Partners sit across from each other. Each team climbs from level 2 to ace.</p>
      <h3>Trump</h3><p>Everyone draws one card at a time. Tap Draw or the deck when it is your turn. Once trump is called, the rest is dealt for you. When you get a card of the dealer's level, every card you hold in its suit lights up. Pick any of them to show it and make that suit trump, or pick anywhere else to skip. There is no time limit. The first card shown counts, nobody can change it, and it stays by the caller's name. If nobody shows one, the kitty decides. On the first hand, whoever sets trump is the dealer.</p>
      <h3>Trump order, high to low</h3><p>Big joker, small joker, level card in the trump suit, the other level cards (equal, first one played wins), then the trump suit from ace down. Trump cards have a gold edge.</p>
      <h3>The kitty</h3><p>The dealer picks up 6 extra cards and buries any 6. Everyone sees both for as long as you like, and they stay listed by the table. You can turn either off in Settings.</p>
      <h3>Tricks</h3><p>Tap a card to pick it, then tap it again to play it. Follow the suit that was led if you can. If you can't, play trump to win or throw anything away. The winner leads next. You can lead several cards of one suit at once if nobody can beat any of them: tap Pick several first. If someone can, only the smallest beaten card is played.</p>
      <h3>Points</h3><p>Each 5 is worth 5. Each 10 and king is worth 10. That makes 100. The dealer's team defends, and the other team attacks and needs 40. If the attackers win the last trick, they also get double the points in the kitty.</p>
      <h3>Levels</h3><p>By points the attackers take. You can change these in Settings.</p><ul>${ROWS.map((t, i) => `<li>${t}: ${i < 3 ? "dealer's team" : 'attackers take the deal,'} ${up(R[i])}</li>`).join('')}</ul><p>The first team to go above level ace wins the game.</p><h3>After a hand</h3><p>Tap Reveal hands to see the cards everyone was dealt.</p><button class="main" id="x">Close</button>`);
    $('x').onclick = closeSheet;
  }

  $('bSolo').onclick = () => {
    const g = store.get('solo'); if (!g) return begin(S.newGame());
    sheet('<h2>Single player</h2><button class="main" id="old">Continue game</button><button id="new">New game</button><button id="x">Back</button>');
    $('x').onclick = closeSheet; $('old').onclick = () => { closeSheet(); begin(g); }; $('new').onclick = () => { closeSheet(); begin(S.newGame()); };
  };
  $('bRules').onclick = rules; $('bSet').onclick = settings;
  addEventListener('keydown', e => {
    if (e.key === 'Escape') return closeSheet();
    if ($('sheet').classList.contains('on') || !V || e.repeat) return;
    if ((e.key === 'Enter' || e.key === ' ') && waiting && !e.target.closest('.c,#bar')) { e.preventDefault(); return onward(); }
    if ((e.key === 'Enter' || e.key === ' ') && canDraw && !e.target.closest('#acts,#bar')) { e.preventDefault(); return draw(); }
    if (e.key === 'Enter' && V.phase === 'deal') return;
    if (e.key === 'Enter' && V.phase === 'play' && V.turn === me && !V.show && !e.target.closest('#acts,#bar')) { if (sel.size && !why()) { e.preventDefault(); send({ t: 'play', cards: [...sel] }); } return; }
    if (e.key === 'Enter' && !(e.target.closest('button') && !e.target.closest('.c'))) { const b = $('acts').querySelector('.main:not(:disabled)'); if (b) { e.preventDefault(); b.click(); } }
    if (e.key.toLowerCase() === 'h') $('acts').querySelector('[data-a=hint]')?.click();
  });
  $('fan').innerHTML = [53, 0, 13, 26, 39].map((c, i) => card(c, '', null, 'div', `style="transform:rotate(${(i - 2) * 15}deg)"`)).join('');
  const hot = self.claude?.hot, boot = d => { if (d?.G) begin(d.G); };
  hot?.snapshot?.(() => ({ G })); hot?.ready ? hot.ready(boot) : boot(hot?.data);
}
