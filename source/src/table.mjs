/* One table: who sits where, whose turn it is, and what happens when time runs out.
   It runs on the host's device and knows nothing about connections. The page passes in send(token, message),
   save(state) and ask(question), which has the bots think and resolves with an answer. */
import { SJ as S, AI } from './rules.mjs';

const BOTS = ['Mei', 'Lan', 'Wei', 'Jun'];
const SEC = 1000, GRACE = 20 * SEC; // how long a lost connection is waited for before a bot steps in
// Time limits in ms. 0 means no limit. `deal` is the gap between cards until trump is called.
export const PACES = {
  relaxed: { play: 60 * SEC, bury: 150 * SEC, call: 15 * SEC, show: 30 * SEC, next: 90 * SEC, deal: 800, trick: 2200 },
  quick: { play: 25 * SEC, bury: 60 * SEC, call: 8 * SEC, show: 12 * SEC, next: 40 * SEC, deal: 450, trick: 1500 },
  none: { play: 0, bury: 0, call: 0, show: 0, next: 0, deal: 800, trick: 2200 }
};
export const cleanName = s => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f]/g, '').trim().slice(0, 14) || 'Player';
const okLevels = a => Array.isArray(a) && a.length === 7 && a.every(n => Number.isInteger(n) && n >= 0 && n <= 5);

export const newTable = () => ({
  host: null, games: 0, G: null,
  waiting: [], // people who joined but haven't picked a seat
  seats: [null, null, null, null], // { token, name, missed } or null for a bot
  opts: { pace: 'relaxed', rules: S.STANDARD.slice(), open: { kitty: true, buried: true } }
});

export class Table {
  constructor(state, { send, save, ask, speed = 1 }) {
    Object.assign(this, { st: state, send, save, ask, speed });
    this.on = new Set(); this.lostAt = new Map(); // tokens connected now, and when others dropped
    this.timer = null; this.job = null; this.key = ''; this.since = 0; this.ready = [false, false, false, false]; this.until = 0; this.hints = null;
  }
  /* ---------- people ---------- */
  seatOf(token) { return this.st.seats.findIndex(p => p?.token === token); }
  here(i) { const p = this.st.seats[i]; return !!p && this.on.has(p.token); }
  host() { return this.seatOf(this.st.host); } // the table runs on the host's device, so this never changes
  person(token) { return this.st.seats.find(p => p?.token === token) || this.st.waiting.find(p => p.token === token); }
  full() { return this.st.seats.filter(Boolean).length + this.st.waiting.length >= 4; }
  open() { return [0, 2, 1, 3].find(s => !this.st.seats[s]); } // across from the host first
  join(token, name) { // returns an error string or null
    const old = this.person(token), p = old || { token };
    this.st.host ||= token;
    if (!old && this.full()) return 'This table already has four players';
    Object.assign(p, { name: cleanName(name), missed: 0 });
    // the host starts in a seat and a latecomer takes one from a bot; everyone else picks their own
    if (!old) { if (this.st.G || this.st.host === token) this.st.seats[this.open()] = p; else this.st.waiting.push(p); }
    this.on.add(token); this.lostAt.delete(token); this.push(); return null;
  }
  back(token) { if (this.person(token) && !this.on.has(token)) { this.on.add(token); this.lostAt.delete(token); const p = this.person(token); p.missed = 0; this.push(); } }
  drop(token) { if (this.on.delete(token)) { this.lostAt.set(token, Date.now()); this.push(); } }

  waiter(token, m) { // someone who hasn't picked a seat yet
    const st = this.st, k = st.waiting.findIndex(p => p.token === token); if (k < 0) return 'You are not at this table';
    if (m.t === 'leave') { st.waiting.splice(k, 1); this.on.delete(token); this.push(); }
    if (m.t === 'sit' && [0, 1, 2, 3].includes(m.seat)) { if (st.seats[m.seat]) return 'That seat is taken'; st.seats[m.seat] = st.waiting.splice(k, 1)[0]; this.push(); }
    return null;
  }
  message(token, m) { // returns an error string or null
    const st = this.st, me = this.seatOf(token), G = st.G; if (me < 0) return this.waiter(token, m);
    const p = st.seats[me], host = this.host() === me, away = p.missed >= 2; p.missed = 0;
    switch (m.t) {
      case 'back': if (away) this.push(); return null;
      case 'sit': {
        const to = m.seat; if (G || !Number.isInteger(to) || to < 0 || to > 3 || to === me) return null;
        if (st.seats[to] && !host) return 'That seat is taken'; // the host may swap with anyone
        [st.seats[me], st.seats[to]] = [st.seats[to], st.seats[me]]; this.push(); return null;
      }
      case 'remove': { // free the seat of someone who has gone
        const q = st.seats[m.seat]; if (!host || !q || this.here(m.seat)) return 'You can only remove someone who has left';
        st.seats[m.seat] = null; this.lostAt.delete(q.token); this.push(); return null;
      }
      case 'leave': if (host) return null; st.seats[me] = null; this.on.delete(token); this.push(); return null;
      case 'start': if (!host) return 'Only the host can start the game'; if (!G) this.start(); return null;
      case 'lobby': if (!host) return 'Only the host can end the game'; st.G = null; this.push(); return null;
      case 'opts': {
        if (!host) return 'Only the host can change the settings'; const o = st.opts;
        if (Object.hasOwn(PACES, m.pace)) o.pace = m.pace;
        if (okLevels(m.rules)) o.rules = m.rules.slice();
        if (m.open && typeof m.open === 'object') o.open = { kitty: !!m.open.kitty, buried: !!m.open.buried };
        if (G) { this.apply(G); if (G.show && !G.open[G.show]) G.show = null; } this.push(); return null;
      }
      case 'ready': if (m.key === this.key && !this.ready[me]) { this.ready[me] = true; if (this.ready.filter(Boolean).length === 1) this.firstReady = Date.now(); this.push(); } return null;
      case 'hint': if (!G || G.show || G.turn !== me || !['bury', 'play'].includes(G.phase)) return null;
        if (this.hints?.key !== this.key) this.hints = { key: this.key, cards: this.choose(me, 600) };
        { const h = this.hints; h.cards.then(cards => { if (h.key === this.key) this.send(token, { t: 'hint', key: h.key, cards }); }); } return null;
      case 'declare': case 'bury': case 'play': {
        if (!G) return null; const e = S.act(G, me, { t: m.t, suit: m.suit, v: m.v, cards: m.cards });
        if (!e && m.t === 'declare') this.called = Date.now(); this.push(); return e;
      }
    }
    return null;
  }

  /* ---------- the game ---------- */
  apply(G) { G.rules = this.st.opts.rules.slice(); G.open = { ...this.st.opts.open }; }
  start() {
    for (const p of this.st.waiting.splice(0)) if (this.on.has(p.token)) this.st.seats[this.open()] = p; // still choosing: take an open seat
    this.st.games++; this.st.G = S.newGame(); this.apply(this.st.G); this.push();
  }
  async choose(i, ms = 850) { // what the bot would do in seat i, told only what that seat can see
    const G = this.st.G, bury = G.phase === 'bury'; let c = null;
    try { c = await this.ask({ k: bury ? 'bury' : 'play', inf: AI.info(G, i), ms }); } catch { }
    if (c?.length) return c; return this.st.G === G && G.turn === i ? (bury ? S.botBury(G, i) : S.botPlay(G, i)) : null;
  }
  move(i, cards) {
    const G = this.st.G, t = G.phase;
    if (!cards || S.act(G, i, { t, cards })) S.act(G, i, { t, cards: t === 'bury' ? S.botBury(G, i) : S.botPlay(G, i) });
  }
  async wantsToCall(i) {
    const G = this.st.G; if (this.st.seats[i] || G.decl || !S.declOptions(G, i).length) return null;
    const hands = [[], [], [], []]; hands[i] = G.hands[i];
    try { return await this.ask({ k: 'declare', seat: i, g: { hands, x: G.x, decl: G.decl, rules: G.rules, dealer: G.dealer, levels: G.levels, phase: G.phase }, ms: 50 }) || null; } catch { return null; }
  }
  call(i, o) { if (o && !this.st.seats[i] && !S.act(this.st.G, i, { t: 'declare', ...o })) { this.called = Date.now(); return true; } return false; }
  // Something that takes at least `ms`, and longer if a bot is still thinking. Redrawing the table doesn't restart it.
  // `still` is asked at the end: if things have moved on, nothing happens.
  work(id, ms, think, still, done) {
    if (this.job?.id === id) return; const job = this.job = { id };
    Promise.all([think(), new Promise(r => setTimeout(r, ms * this.speed))]).then(([r]) => {
      if (this.job !== job || this.stopped) return; this.job = null;
      if (this.on.size && still()) done(r); this.push();
    });
  }
  // Work out what happens next if nobody does anything, and when.
  drive() {
    clearTimeout(this.timer); this.timer = null; this.until = 0; if (this.stopped) return;
    const { G, seats, opts } = this.st, P = PACES[opts.pace], now = Date.now();
    if (!G || !this.on.size) { this.job = null; return; } // nobody is here: the game waits for them
    const key = [this.st.games, G.handNo, G.phase, G.show || '', G.played.length].join('.');
    if (key !== this.key) { this.key = key; this.since = now; this.firstReady = 0; this.ready = [false, false, false, false]; this.job = null; }
    const at = (ms, f) => { this.timer = setTimeout(() => { f(); this.push(); }, Math.max(0, ms) * this.speed); };
    // move on once everyone here has tapped, or the limit runs out
    const gate = (limit, from, f) => {
      if (!seats.some((p, i) => this.here(i) && p.missed < 2 && !this.ready[i])) return at(0, f);
      if (limit && from) { this.until = from + limit; at(this.until - now, f); }
    };
    const nothing = async () => null, same = () => this.st.G === G && this.key === key;
    if (G.show) return gate(P.show, this.since, () => { G.show = null; });
    if (G.phase === 'deal') {
      const n = G.dealt, set = !!G.decl, s = G.lastTo, fresh = this.called && now - this.called < 1200;
      return this.work(`${key}.${n}.${set}`, fresh ? 1200 : set ? 85 : P.deal, () => s >= 0 && !set ? this.wantsToCall(s) : nothing(), () => same() && G.dealt === n && !!G.decl === set, o => { if (!this.call(s, o)) S.dealTick(G); });
    }
    if (G.phase === 'declare') { // everyone gets the same last chance, so a pause gives nothing away
      if (G.decl) return this.work(key + '.set', this.called && now - this.called < 1200 ? 1200 : 500, nothing, same, () => S.finishDeclare(G));
      if (this.asked === key) return this.work(key + '.bots', 0, async () => {
        const a = (Math.random() * 4) | 0; for (let k = 0; k < 4; k++) { const i = (a + k) % 4, o = await this.wantsToCall(i); if (o) return [i, o]; } return null;
      }, () => same() && !G.decl, r => { if (!r || !this.call(...r)) S.finishDeclare(G); });
      return gate(P.call, this.since, () => { this.asked = key; });
    }
    if (G.phase === 'bury' || G.phase === 'play') {
      const i = G.turn, p = seats[i], bot = () => !seats[i] || seats[i].missed >= 2;
      const play = (id, ok) => this.work(`${key}.${id}`, 800, () => this.choose(i), () => same() && G.turn === i && ok(), cards => this.move(i, cards));
      if (bot()) return play('bot', bot);
      if (this.job?.id === key + '.late') return; // their time ran out and the bot is choosing a card
      const miss = () => { p.missed = this.here(i) ? p.missed + 1 : 2; if (p.missed < 2) play('late', () => true); };
      if (!this.here(i)) return at(Math.max(this.since, this.lostAt.get(p.token) || this.since) + GRACE - now, miss);
      const limit = P[G.phase]; if (limit) { this.until = this.since + limit; at(this.until - now, miss); } return;
    }
    if (G.phase === 'trickEnd') return this.work(key, P.trick, nothing, same, () => S.endTrick(G));
    if (G.phase === 'handEnd') return gate(P.next, this.firstReady, () => { if (G.over) { this.st.games++; this.st.G = S.newGame(); this.apply(this.st.G); } else S.startHand(G); });
  }
  stop() { this.stopped = true; clearTimeout(this.timer); }
  push() { this.drive(); this.save(this.st); this.st.seats.forEach((p, i) => { if (this.here(i)) this.send(p.token, this.stateFor(i)); }); this.st.waiting.forEach(p => { if (this.on.has(p.token)) this.send(p.token, this.stateFor(-1)); }); }
  stateFor(me) { // everything one player may know; other hands and tokens never leave the host's device
    const { G, seats, opts } = this.st;
    return {
      t: 'state', me, host: this.host(), opts, key: this.key, ready: this.ready, left: this.until ? Math.max(0, this.until - Date.now()) : 0,
      seats: seats.map((p, i) => p ? { name: p.name, on: this.here(i), away: p.missed >= 2 } : { name: BOTS[i], bot: true }), waiting: this.st.waiting.filter(p => this.on.has(p.token)).map(p => p.name), v: G && me >= 0 ? S.view(G, me) : null
    };
  }
}
