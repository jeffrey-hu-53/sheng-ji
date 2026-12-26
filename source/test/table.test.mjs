import test from 'node:test';
import assert from 'node:assert/strict';
import { Table, newTable, cleanName } from '../src/table.mjs';
import { SJ as S, AI } from '../src/rules.mjs';

const ask = async q => q.k === 'play' ? AI.play(q.inf, 60) : q.k === 'bury' ? AI.bury(q.inf, 60) : AI.declare(q.g, q.seat, 10);
function make(names, speed = 0.001) {
  const box = {}; let saved;
  const T = new Table(newTable(), { send: (k, m) => { if (m.t === 'state') box[k] = m; else (box[k + ':' + m.t] = m); }, save: s => { saved = JSON.stringify(s); }, ask, speed });
  names.forEach((n, k) => { T.join(n, n); if (k) T.message(n, { t: 'sit', seat: [0, 2, 1, 3][k] }); }); return { T, box, saved: () => JSON.parse(saved) };
}
const until = async (f, ms = 60000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timed out'); await new Promise(r => setTimeout(r, 1)); } };

test('joining: the host is seated, others choose, and Play seats anyone still choosing before bots', () => {
  const { T, box } = make(['a']); T.join('b', 'b'); assert.equal(box.a.me, 0); assert.equal(box.b.me, -1); assert.deepEqual(box.a.waiting, ['b']);
  assert.equal(T.message('b', { t: 'sit', seat: 0 }), 'That seat is taken'); assert.equal(T.message('b', { t: 'start' }), null); assert.equal(T.st.G, null);
  T.message('b', { t: 'sit', seat: 3 }); assert.equal(box.b.me, 3); T.join('c', 'c'); T.join('d', 'd'); assert.match(T.join('e', 'e'), /four players/);
  assert.equal(T.message('a', { t: 'leave' }), null); assert.equal(box.a.me, 0); T.message('d', { t: 'leave' }); T.message('a', { t: 'start' }); assert.equal(box.c.me, 2); assert.ok(box.c.v); assert.equal(box.a.seats[1].bot, true); T.stop();
});
test('seats: only the host swaps people', () => {
  const { T, box } = make(['a', 'b']);
  assert.equal(box.a.me, 0); assert.equal(box.b.me, 2); assert.equal(box.a.seats[1].bot, true);
  assert.equal(T.message('b', { t: 'sit', seat: 0 }), 'That seat is taken');
  T.message('b', { t: 'sit', seat: 1 }); assert.equal(box.b.me, 1);
  T.message('a', { t: 'sit', seat: 1 }); assert.equal(box.a.me, 1); assert.equal(box.b.me, 0);
  assert.match(T.message('b', { t: 'start' }), /host/);
});
test('nothing sent to a player reveals another hand, the undealt cards or a token', async () => {
  const names = ['tok-aaaa', 'tok-bbbb', 'tok-cccc', 'tok-dddd'], { T } = make(names); let checks = 0;
  T.st.opts.open = { kitty: false, buried: false };
  T.send = (k, m) => {
    if (m.t !== 'state' || !m.v) return; const text = JSON.stringify(m), G = T.st.G, me = T.seatOf(k);
    for (const n of names) assert.ok(!text.replace(/"name":"[^"]*"/g, '').includes(n));
    assert.ok(!('deck' in m.v) && !('hands' in m.v));
    if (m.v.phase === 'handEnd') return; checks++;
    assert.equal(m.v.dealt, null); assert.deepEqual(m.v.hand, G.hands[me]);
    if (me !== G.dealer) { assert.equal(m.v.kitty, null); assert.equal(m.v.picked, null); assert.equal(m.v.buried, null); }
  };
  T.message(names[0], { t: 'start' }); names.forEach(n => T.on.has(n));
  await until(() => T.st.G.handNo > 1); T.stop(); assert.ok(checks > 300);
});
test('people playing by hand: a full game to the end, with all points accounted for', async () => {
  const { T, box } = make(['a', 'b'], 0); T.message('a', { t: 'opts', pace: 'none' }); T.message('a', { t: 'start' });
  let hands = 0, last = ''; const t = Date.now();
  while (!T.st.G.over) {
    if (Date.now() - t > 120000) throw new Error('stuck at ' + T.key);
    for (const k of ['a', 'b']) {
      const m = box[k], v = m.v; if (m.key !== T.key) continue;
      if (v.show || v.phase === 'declare') T.message(k, { t: 'ready', key: m.key });
      else if (v.phase === 'handEnd') { if (last !== m.key) { last = m.key; hands++; assert.equal(S.sumPts(T.st.G.played) + S.sumPts(v.kitty), 100); } if (!v.over) T.message(k, { t: 'ready', key: m.key }); }
      else if (v.turn === m.me) { const G = T.st.G; assert.equal(T.message(k, { t: v.phase, cards: v.phase === 'bury' ? S.botBury(G, m.me) : S.botPlay(G, m.me) }), null); }
    }
    await new Promise(r => setTimeout(r, 0));
  }
  T.stop(); assert.ok(hands >= 4);
});
test('wrong moves are refused', async () => {
  const { T, box } = make(['a', 'b', 'c', 'd'], 0); T.message('a', { t: 'opts', pace: 'none' }); T.message('a', { t: 'start' });
  const all = ['a', 'b', 'c', 'd'];
  await until(() => { all.forEach(k => T.message(k, { t: 'ready', key: T.key })); return T.st.G.phase === 'bury' && !T.st.G.show; });
  const d = T.st.G.dealer, who = i => T.st.seats[i].token, h = T.st.G.hands[d];
  assert.equal(T.message(who((d + 1) % 4), { t: 'bury', cards: h.slice(0, 6) }), 'Not now');
  for (const cards of [h.slice(0, 5), null, 'x', [h[0], h[0], h[1], h[2], h[3], h[4]], [99, 98, 97, 96, 95, 94]]) assert.ok(T.message(who(d), { t: 'bury', cards }));
  assert.equal(T.message(who(d), { t: 'bury', cards: h.slice(0, 6) }), null);
  await until(() => { all.forEach(k => T.message(k, { t: 'ready', key: T.key })); return !T.st.G.show; });
  assert.equal(T.message(who((d + 1) % 4), { t: 'play', cards: [T.st.G.hands[(d + 1) % 4][0]] }), 'Not your turn');
  assert.ok(T.message(who(d), { t: 'play', cards: [T.st.G.hands[(d + 1) % 4][0]] })); T.stop();
});
test('time out: a bot moves for you, twice marks you away, and tapping brings you back', async () => {
  const { T, box } = make(['a', 'b', 'c', 'd']); T.message('a', { t: 'start' });
  await until(() => T.st.seats.some(p => p.missed >= 2)); const p = T.st.seats.find(p => p.missed >= 2);
  assert.equal(box[p.token].seats[box[p.token].me].away, true);
  T.message(p.token, { t: 'back' }); assert.equal(box[p.token].seats[box[p.token].me].away, false); T.stop();
});
test('a dropped player keeps their seat; the game pauses when everyone is gone and survives a restart', async () => {
  const { T, box, saved } = make(['a', 'b']); T.message('a', { t: 'start' }); await until(() => T.st.G.phase === 'play');
  T.drop('b'); assert.equal(box.a.seats[2].on, false); T.drop('a'); const n = T.st.G.played.length;
  await new Promise(r => setTimeout(r, 200)); assert.equal(T.st.G.played.length, n);
  const out = {}, R = new Table(saved(), { send: (k, m) => { out[k] = m; }, save() { }, ask, speed: 0.001 });
  R.join('b', 'b'); assert.equal(out.b.me, 2); assert.equal(out.b.v.hand.length, R.st.G.hands[2].length); assert.equal(out.b.host, 0);
  await until(() => R.st.G.handNo > 1); R.stop();
});
test('leaving gives the seat to a bot, and a new person can take it mid-game', async () => {
  const { T, box } = make(['a', 'b']); T.message('a', { t: 'start' }); T.message('b', { t: 'leave' });
  assert.equal(box.a.seats[2].bot, true); T.join('c', 'c'); assert.equal(box.c.me, 2); assert.ok(box.c.v); T.stop();
});
test('names are trimmed and cleaned', () => { assert.equal(cleanName('  Mom\u202e\n '), 'Mom'); assert.equal(cleanName(''), 'Player'); assert.equal(cleanName('x'.repeat(50)).length, 14); });
