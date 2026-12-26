/* Connects two phones directly, with no server. Each side's connection details fit in one QR code:
   the host shows an offer ("#j-..."), the guest answers with their own code ("#a-..."), and the host scans that.
   Only addresses on the local network are used. */
const VERSION = 1, CFG = { iceServers: [] };
const b64 = b => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const un64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const line = (sdp, re) => sdp.match(re)?.[1];
const LOCAL = /^(192\.168|10|172\.(1[6-9]|2\d|3[01]))\./;

export function pack(sdp, id) { // [version, id, id, ufrag, password, fingerprint, addresses]
  const out = [VERSION, ...id], text = s => { out.push(s.length, ...[...s].map(c => c.charCodeAt(0))); };
  text(line(sdp, /a=ice-ufrag:(\S+)/)); text(line(sdp, /a=ice-pwd:(\S+)/));
  out.push(...line(sdp, /a=fingerprint:sha-256 (\S+)/i).split(':').map(h => parseInt(h, 16)));
  const all = [...sdp.matchAll(/a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ host/gi)].map(m => ({ a: m[1], port: +m[2] })), rank = c => LOCAL.test(c.a) ? 0 : c.a.endsWith('.local') ? 1 : c.a.includes(':') ? 3 : 2;
  all.sort((a, b) => rank(a) - rank(b));
  // Phones also list several long IPv6 addresses. They make the code too fine to scan, and the same Wi-Fi never needs them, so use them only when there is nothing shorter.
  const short = all.filter(c => rank(c) < 3); for (const c of short.length ? short.slice(0, 3) : all.slice(0, 2)) {
    let k, a;
    if (/^\d+(\.\d+){3}$/.test(c.a)) { k = 4; a = c.a.split('.').map(Number); }
    else if (/^[0-9a-f-]{36}\.local$/i.test(c.a)) { k = 16; a = c.a.slice(0, 36).replace(/-/g, '').match(/../g).map(h => parseInt(h, 16)); }
    else { k = 0; a = [c.a.length, ...[...c.a].map(x => x.charCodeAt(0))]; }
    out.push(k, c.port >> 8, c.port & 255, ...a);
  }
  return b64(out);
}
export function unpack(code, type) {
  const b = un64(code); let i = 3; const text = () => { const n = b[i++], s = String.fromCharCode(...b.slice(i, i + n)); i += n; if (s.length !== n || !/^[\w+/.:-]*$/.test(s)) throw new Error('bad code'); return s; };
  if (b[0] !== VERSION) throw new Error('made by another version');
  const ufrag = text(), pwd = text(), fp = [...b.slice(i, i += 32)]; if (fp.length !== 32 || !ufrag || !pwd) throw new Error('bad code');
  const hex = a => [...a].map(x => x.toString(16).padStart(2, '0')), cands = [];
  while (i < b.length) {
    const k = b[i++], port = b[i++] << 8 | b[i++]; let a;
    if (k === 4) { a = b.slice(i, i += 4).join('.'); } else if (k === 16) { const h = hex(b.slice(i, i += 16)).join(''); a = h.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5') + '.local'; } else a = text();
    cands.push(`candidate:${cands.length + 1} 1 udp ${2113937151 - cands.length} ${a} ${port} typ host`);
  }
  const sdp = ['v=0', 'o=- 1 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0', 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0', `a=ice-ufrag:${ufrag}`, `a=ice-pwd:${pwd}`,
    `a=fingerprint:sha-256 ${hex(fp).join(':').toUpperCase()}`, `a=setup:${type === 'offer' ? 'actpass' : 'active'}`, 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144', ''].join('\r\n');
  return { id: [b[1], b[2]], sdp, cands: cands.map(candidate => ({ candidate, sdpMid: '0', sdpMLineIndex: 0 })) };
}
// The addresses in a code, with a hidden one (.local) as null
export const addresses = code => unpack(code.match(/#[ja]-([\w-]+)$/)[1], 'offer').cands.map(c => c.candidate.split(' ')[4]).map(a => a.endsWith('.local') ? null : a);
// The likeliest reason two phones couldn't connect: 'hidden', 'apart' (different networks) or 'blocked'
export function reason(mine, theirs) {
  const net = list => list.filter(a => a && LOCAL.test(a)).map(a => a.split('.').slice(0, 3).join('.')), a = net(mine), b = net(theirs);
  if (![...mine, ...theirs].some(Boolean)) return 'hidden'; return a.length && b.length && !a.some(n => b.includes(n)) ? 'apart' : 'blocked';
}
const gathered = pc => new Promise(r => { const ok = () => pc.iceGatheringState === 'complete' && r(); pc.addEventListener('icegatheringstatechange', ok); setTimeout(r, 2500); ok(); });
// tells you once the connection opens, and closes the channel if it later dies
function watch(pc, dc, open) {
  dc.addEventListener('open', () => open(dc)); let was = false;
  pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'connected') was = true; if (pc.connectionState === 'closed' || (was && pc.connectionState === 'failed')) { dc.dispatchEvent(new Event('close')); pc.close(); } });
  dc.addEventListener('close', () => pc.close());
}

// Host side: { code, accept(answer), stop() }
export async function offer(open) {
  const pc = new RTCPeerConnection(CFG), dc = pc.createDataChannel('sj'), id = [...crypto.getRandomValues(new Uint8Array(2))]; let used = false, done = false, again = 0, theirs = [];
  watch(pc, dc, d => { done = true; clearInterval(again); open(d); }); await pc.setLocalDescription(await pc.createOffer()); await gathered(pc);
  const code = '#j-' + pack(pc.localDescription.sdp, id);
  return {
    code,
    async accept(text) { // true once this offer's answer has been taken
      const m = text.match(/#a-([\w-]+)$/); if (!m || used) return false; const a = unpack(m[1], 'answer'); if (a.id.join() !== id.join()) return false;
      used = true; await pc.setRemoteDescription({ type: 'answer', sdp: a.sdp }); theirs = addresses(m[0]);
      const go = () => { if (!done && pc.signalingState !== 'closed') for (const c of a.cands) pc.addIceCandidate(c).catch(() => { }); }; go(); again = setInterval(go, 3000); return true; // looking up a hidden address can fail the first time
    },
    async trouble() { // why it hasn't connected, and what to show for it
      let heard = 0; try { (await pc.getStats()).forEach(s => { if (s.type === 'candidate-pair') heard += (s.requestsReceived || 0) + (s.responsesReceived || 0); }); } catch { }
      const mine = addresses(code), list = a => a.map(x => x || 'hidden').join(', ') || 'none'; return { why: reason(mine, theirs), details: `this phone ${list(mine)}; their phone ${list(theirs)}; ${heard ? 'some' : 'no'} messages got through` };
    },
    stop() { clearInterval(again); if (!done) pc.close(); }
  };
}
// Guest side: { code, stop() }
export async function answer(text, open) {
  const m = text.match(/#j-([\w-]+)$/), o = unpack(m[1], 'offer'), pc = new RTCPeerConnection(CFG); let done = false, again = 0;
  pc.addEventListener('datachannel', e => watch(pc, e.channel, d => { done = true; clearInterval(again); open(d); }));
  await pc.setRemoteDescription({ type: 'offer', sdp: o.sdp }); await pc.setLocalDescription(await pc.createAnswer()); await gathered(pc);
  // The host can't reply until they have scanned our code, so keep trying in the meantime.
  const go = () => { if (!done && pc.signalingState !== 'closed') for (const c of o.cands) pc.addIceCandidate(c).catch(() => { }); }; go(); again = setInterval(go, 3000);
  return { code: '#a-' + pack(pc.localDescription.sdp, o.id), stop() { clearInterval(again); if (!done) pc.close(); } };
}
