import test from 'node:test';
import assert from 'node:assert/strict';
import { pack, unpack, addresses, reason } from '../src/link.mjs';

const sdp = addresses => `a=ice-ufrag:x7Yp\r\na=ice-pwd:qWmN3kd82LsPzX0vBnT5rYhC\r\na=fingerprint:sha-256 ${Array(32).fill('AB').join(':')}\r\n` + addresses.map((a, i) => `a=candidate:${i} 1 udp 2113937151 ${a} ${50000 + i} typ host\r\n`).join('');
const kept = addresses => unpack(pack(sdp(addresses), [7, 9]), 'offer').cands.map(c => c.candidate.split(' ')[4]);
const SIX = ['fd12:3456:789a:1:1c2b:8f3e:aa10:77c1', '2601:647:5a80:1f30:c4d:91ab:77e2:3f10', '2607:fb91:14c3:8a2e:9d1b:44f0:2c7a:e18b'];

test('codes: long IPv6 addresses are left out when there is a shorter one, so the code stays easy to scan', () => {
  assert.deepEqual(kept([...SIX, '192.168.1.23']), ['192.168.1.23']); assert.equal(pack(sdp([...SIX, '192.168.1.23']), [7, 9]).length, pack(sdp(['192.168.1.23']), [7, 9]).length);
});
test('codes: IPv6 addresses are still used when there is nothing else', () => { assert.deepEqual(kept(SIX), SIX.slice(0, 2)); });
test('codes: the reason a connection failed comes from the addresses in both codes', () => {
  const X = '01234567-89ab-cdef-0123-456789abcdef.local', of = a => addresses('#a-' + pack(sdp(a), [7, 9]));
  assert.deepEqual(of(['192.168.1.23', X]), ['192.168.1.23', null]);
  assert.equal(reason(of([X]), of([X])), 'hidden'); assert.equal(reason(of(['192.168.1.23']), of(['192.168.86.40'])), 'apart');
  assert.equal(reason(of(['192.168.1.23']), of(['192.168.1.42'])), 'blocked'); assert.equal(reason(of(['192.168.1.23']), of([X])), 'blocked');
});
