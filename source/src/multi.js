/* The multiplayer screens. Multiplayer. The host's page runs the table (table.mjs) and the bots; every page, the host's included, only draws what the table sends it. */
{
  const $ = id => document.getElementById(id), S = SJ, body = document.body;
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get(k) { try { return localStorage.getItem('sjm.' + k); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem('sjm.' + k) : localStorage.setItem('sjm.' + k, v); } catch { } } };
  const SUIT = ['♠\uFE0E', '♥\uFE0E', '♣\uFE0E', '♦\uFE0E'], SNAME = ['spades', 'hearts', 'clubs', 'diamonds', 'no trump'];
  const RN = r => ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' }[r] || String(r));
  const card = (id, cls = '', x, tag = 'div', attr = '') => {
    const s = S.suitOf(id), r = S.rankOf(id), t = x && S.es(id, x) === 4 ? ' t' : '';
    const label = s === 4 ? (r === 16 ? 'Big joker' : 'Small joker') : `${RN(r)} of ${SNAME[s]}`;
    return `<${tag} class="c${s === 1 || s === 3 || r === 16 ? ' r' : ''}${s === 4 ? ' j' : ''}${t} ${cls}" data-c="${id}" aria-label="${label}" ${attr}>${s === 4 ? `<i>J<br>O<br>K<br>E<br>R</i><em>${r === 16 ? '★\uFE0E' : '☆\uFE0E'}</em>` : `<i>${RN(r)}<b>${SUIT[s]}</b></i><em>${SUIT[s]}</em>`}</${tag}>`;
  };
  const press = matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click';
  const show = s => { if (body.dataset.s !== s) { body.dataset.s = s; if (!linking) closeSheet(); } };
  let tt; const toast = m => { $('toast').textContent = m; $('toast').style.display = 'block'; clearTimeout(tt); tt = setTimeout(() => $('toast').style.display = 'none', 3000); };
  const sheet = html => { $('box').className = ''; $('box').innerHTML = html; $('sheet').classList.add('on'); $('sheet').scrollTop = 0; };
  const closeSheet = () => { $('sheet').classList.remove('on'); $('box').innerHTML = ''; stopLink(); };

  // Both games draw on the same table, so whichever is being played takes over its buttons.
  const taps = {}, claim = () => { for (const id in taps) $(id).onclick = taps[id]; };

  let M = null, V = null, me = 0, sel = new Set(), several = false, seenPlay = '', seenDeal = '', lastNote = null, wasTurn = false, newCard = false, keyAt = 0, lastKey = '', until = 0, sent = '';
  const rel = i => (i - Math.max(0, me) + 4) % 4, seat = i => M.seats[i], nm = i => i === me ? 'You' : seat(i).name;
  const isHost = () => !!M && me >= 0 && M.host === me;

  /* ---------- hosting: this device deals, runs the bots and passes on moves ---------- */
  let brain = null, asks = new Map(), askId = 0;
  const reply = q => q.k === 'play' ? AI.play(q.inf, 60000, q.ms) : q.k === 'bury' ? AI.bury(q.inf, 60000, q.ms) : AI.declare(q.g, q.seat, 4000, q.ms);
  function startBrain() { // the bots think in a worker so the page stays smooth
    if (brain) return; try {
      const src = $('engine').textContent + '\n' + $('ai').textContent + '\nconst reply = ' + reply + ';onmessage = e => { let r = null, bad = false; try { r = reply(e.data); } catch { bad = true; } postMessage({ id: e.data.id, r, bad }); };';
      brain = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      brain.onmessage = e => { const f = asks.get(e.data.id); asks.delete(e.data.id); f && f(e.data.bad ? null : e.data.r); };
      brain.onerror = () => { brain = null; for (const f of asks.values()) f(null); asks.clear(); };
    } catch { brain = null; }
  }
  const ask = q => new Promise(ok => { if (brain) { const id = ++askId; asks.set(id, ok); brain.postMessage({ ...q, id }); } else setTimeout(() => { try { ok(reply({ ...q, ms: Math.min(q.ms, 250) })); } catch { ok(null); } }, 20); });
  function localPair() { // the host's own seat talks to the table the same way a guest does
    const end = () => { const t = new EventTarget(); t.readyState = 'open'; return t; }, a = end(), b = end();
    const wire = (x, y) => { x.send = data => queueMicrotask(() => { if (y.readyState === 'open') y.dispatchEvent(new MessageEvent('message', { data })); }); x.close = () => { x.readyState = 'closed'; }; }; wire(a, b); wire(b, a); return [a, b];
  }
  let room = null;
  function host(saved) {
    if (!named()) return; startBrain(); room = new ROOM.Room({ ask, save: s => store.set('hosted', JSON.stringify(s)) });
    room.open(saved || undefined); const [mine, theirs] = localPair(); room.connect(theirs); attach(mine);
  }

  /* ---------- connection ---------- */
  let ws = null, lost = false;
  const myToken = () => { let t = store.get('me'); if (!t) { t = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''); store.set('me', t); } return t; };
  const tell = m => { if (ws?.readyState === 'open') try { ws.send(JSON.stringify(m)); } catch { } };
  function attach(w) { // w: the table on this device, or a direct connection to the host's
    claim(); ws = w; lost = false;
    w.addEventListener('message', e => {
      if (w !== ws || e.data === 'pong') return; const m = JSON.parse(e.data);
      if (m.t === 'state') { lost = false; $('net').classList.remove('on'); take(m); }
      else if (m.t === 'error') { sent = ''; toast(m.text); if (V) renderTable(); }
      else if (m.t === 'hint') { if (M && m.key === M.key && m.cards) { sel = new Set(m.cards); renderTable(); } }
      else if (m.t === 'closed') { home(); toast({ full: 'That game already has four players.', elsewhere: 'You joined this game in another window.', ended: 'The host ended the game.' }[m.why] || 'You left the game.'); }
    });
    w.addEventListener('close', () => { if (w !== ws || room) return; lost = true; if (!M) return home(); $('net').classList.add('on'); });
    tell({ t: 'join', token: myToken(), name: store.get('name') || 'Player' });
  }
  setInterval(() => { if (ws?.readyState === 'open') try { ws.send('ping'); } catch { } }, 4000);
  function home() {
    const w = ws; ws = null; if (room) { room.close(); room = null; invites.forEach(o => o.stop()); invites = []; } else if (w) setTimeout(() => { try { w.close(); } catch { } }, 200);
    M = V = null; sel.clear(); closeSheet(); $('net').classList.remove('on'); document.title = 'Sheng Ji'; if (location.hash) history.replaceState(null, '', location.pathname); invite(null); show('multi');
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && M) stayAwake(); });
  let lock = null; async function stayAwake() { try { if (!lock || lock.released) lock = await navigator.wakeLock?.request('screen'); } catch { } }

  /* ---------- joining by scanning codes ---------- */
  let linking = null; // what to stop when the sheet closes
  const stopLink = () => { const l = linking; linking = null; l?.(); };
  const qr = text => { const q = qrcode(0, 'L'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 16, scalable: true }); };
  const read = (src, w, h, most) => { // any code in this picture, or null
    const k = Math.min(1, most / Math.max(w, h)), c = document.createElement('canvas'); c.width = w * k; c.height = h * k; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0, c.width, c.height);
    return jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'dontInvert' })?.data || null;
  };
  // Android's own code reader copes with blur and distance better than jsQR. iPhones don't offer it to web pages.
  let reader; const native = async src => { try { reader ??= new BarcodeDetector({ formats: ['qr_code'] }); return (await reader.detect(src))[0]?.rawValue || null; } catch { return null; } };
  // Opens the camera. Also needed before making a code: browsers hide the phone's Wi-Fi address from pages without camera access.
  async function openCamera() {
    try { const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 960 } } }); s.getVideoTracks()[0].applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => { }); return s; } catch { return null; }
  }
  const closeCamera = s => s?.getTracks().forEach(t => t.stop());
  function scan(stream, box, found) { // calls found(text) for each code seen; returns a function that stops
    let on = true, v = null;
    if (stream) {
      v = document.createElement('video'); v.playsInline = true; v.muted = true; v.srcObject = stream; box.replaceChildren(v); v.play().catch(() => { });
      const look = async () => { if (!on) return; if (v.readyState >= 2 && v.videoWidth) { const t = await native(v) || (on && read(v, v.videoWidth, v.videoHeight, 800)); if (t && on) found(t); } setTimeout(look, 100); }; look();
    } else box.innerHTML = '<p>The camera isn\'t available here. Take a photo of the code instead.</p>';
    return () => { on = false; closeCamera(stream); };
  }
  const photo = '<label class="file">Take a photo of the code instead<input type="file" accept="image/*" capture="environment" id="pic"></label>';
  const onPhoto = found => { $('pic').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { const b = await createImageBitmap(f); let t = await native(b); if (!t) for (const m of [1000, 1800, 600]) if ((t = read(b, b.width, b.height, m))) break; t ? found(t) : toast('No code found in that photo. Try again, closer.'); } catch { toast("Couldn't read that photo"); } }; };
  const page = /^https?:$/.test(location.protocol) ? location.origin + location.pathname : ''; // lets the phone's own camera app open the game

  /* Join links. A link carries what the host's code carries, so it works for one person. Their phone then makes a reply that has to
     reach this page: they send it back, and the host taps it (it opens in a new tab, which passes it here) or pastes it. */
  let invites = []; // links sent and not yet used
  async function takeReply(text) { for (const o of invites) if (await o.accept(text)) return o; return null; }
  async function share(title, url, button) {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) try { await navigator.share({ text: title, url }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
    try { await navigator.clipboard.writeText(`${title} ${url}`); toast('Copied. Paste it in a message.'); } catch { const i = document.createElement('input'); i.className = 'paste'; i.readOnly = true; i.value = url; button.after(i); i.select(); toast('Copy this link and send it'); } return true;
  }
  const addPlayer = () => page ? linkPlayer() : scanPlayer(); // a link needs the page to have an address
  async function linkPlayer() { // never asks for the camera: Android phones show their address without it, and one side's address is enough
    let o, left = false; stopLink(); sheet('<h2>Add a player</h2><p>Making a link…</p><button id="x">Cancel</button>'); $('x').onclick = () => { left = true; closeSheet(); }; try { o = await LINK.offer(ch => { room?.connect(ch); invites = invites.filter(i => i !== o); if ($('reply')) closeSheet(); toast('Player connected'); }); } catch { return problem('This browser can\'t connect phones directly. Try Safari or Chrome.', addPlayer); }
    if (!room || left) return o.stop(); invites.push(o); if (invites.length > 6) invites.shift().stop();
    sheet(`<h2>Add a player</h2><ol><li>Send the link to one person. Each player needs their own.</li><li>They open it, type their name and send you a reply.</li><li>Tap their reply, then come back to this page.</li></ol><button class="main" id="send">Send the link</button><label>Tapping it didn't work? Paste their reply here<input class="paste" id="reply" autocomplete="off"></label><p>Keep this page open. If it reloads, send a new link. Everyone has to be on the same Wi-Fi.</p><button id="byScan">Use QR codes instead</button><button id="x">Close</button>`);
    $('send').dataset.link = page + o.code; $('x').onclick = closeSheet; $('byScan').onclick = scanPlayer; $('send').onclick = e => share('Join my Sheng Ji game:', page + o.code, e.target); $('reply').oninput = e => { if (/#a-[\w-]{60,}/.test(e.target.value)) { gotReply(e.target.value); e.target.value = ''; } };
  }
  async function gotReply(text) {
    let o = null; try { o = await takeReply(text.match(/#a-[\w-]+/)[0]); } catch { return toast("Couldn't read that reply. Ask them to send it again."); }
    if (!o) return toast('That reply is for an older link. Send them a new one.');
    toast('Connecting…'); setTimeout(async () => { const text = await unreachable(o); if (room && invites.includes(o)) { invites = invites.filter(i => i !== o); o.stop(); problem(text, addPlayer); } }, 25000);
  }
  const mailbox = () => { if (!room) return; const t = store.get('reply'); if (t) { store.set('reply', null); gotReply(t); } }; // left here by the tab a reply opened in
  addEventListener('storage', mailbox); setInterval(mailbox, 1000);
  function passReply(text) { // this tab was opened by tapping a reply
    if (room) { history.replaceState(null, '', location.pathname); return gotReply(text); }
    store.set('reply', text); sheet('<h2>Reply received</h2><p id="passed">Go back to the tab where you\'re hosting the game. They\'ll be let in there.</p><button id="x">Close</button>'); $('x').onclick = closeSheet; history.replaceState(null, '', location.pathname);
    const t = setInterval(() => { if (!$('passed')) return clearInterval(t); if (!store.get('reply')) { $('passed').textContent = 'They\'re being let in. You can close this tab and go back to your game.'; clearInterval(t); } }, 500);
  }

  async function scanPlayer() { // host: show our code, then scan theirs. The camera is off while our code is up.
    stopLink(); let over = false, stopCam = null, o = null, t = 0; linking = () => { over = true; stopCam?.(); o?.stop(); clearTimeout(t); };
    sheet('<h2>Add a player</h2><p>Allow the camera if your phone asks. It opens for a moment so the other phone can find this one.</p>'); const cam = await openCamera(); if (over) return closeCamera(cam);
    try { o = await LINK.offer(ch => { room?.connect(ch); if (over) return; stopLink(); closeSheet(); toast('Player connected'); }); } catch { stopLink(); return problem('This browser can\'t connect phones directly. Try Safari or Chrome.', addPlayer); } finally { closeCamera(cam); }
    if (over) return o.stop();
    const mine = () => {
      stopCam?.(); stopCam = null; sheet(`<h2>1. They scan this</h2><p>${page ? 'With their camera, or with Join game.' : 'They open the game and press Join game.'} Then their phone shows a code too.</p><div class="qr" id="mine">${qr(page + o.code)}</div><button class="main" id="next">Next: scan their code</button><button id="x">Cancel</button>`);
      $('mine').dataset.code = page + o.code; $('x').onclick = closeSheet; $('next').onclick = theirs;
    };
    const theirs = async () => {
      sheet(`<h2>2. Scan their code</h2><p>Point this phone at the code on theirs.</p><div class="cam big" id="cam"><p>Allow the camera if your phone asks.</p></div>${photo}<button id="back">Show my code again</button><button id="x">Cancel</button>`);
      $('x').onclick = closeSheet; $('back').onclick = mine; const box = $('cam'); let busy = false;
      const found = async text => {
        if (busy || over) return; if (!/#a-/.test(text)) return; busy = true;
        try { if (!await o.accept(text)) { busy = false; return toast('That code is from an earlier try. They need to scan yours again.'); } } catch { busy = false; return toast("Couldn't read that code. Try again."); }
        stopCam?.(); if (over) return; sheet('<h2>Connecting…</h2><p>Keep both phones open.</p><button id="x">Cancel</button>'); $('x').onclick = closeSheet;
        t = setTimeout(async () => { const text = await unreachable(o); if (!over) { stopLink(); problem(text, addPlayer); } }, 25000);
      };
      onPhoto(found); const c = await openCamera(); if (over || busy || !box.isConnected) return closeCamera(c); stopCam = scan(c, box, found);
    };
    mine();
  }
  // Chrome can refuse a page the local network, and then nothing connects.
  const refused = async () => { try { return (await navigator.permissions.query({ name: 'local-network' })).state === 'denied'; } catch { return false; } };
  const ALLOW = 'This browser may be blocking the game from your Wi-Fi. In its settings for this site, allow Local network.';
  // Android 17 blocks apps from the local network until they get "Nearby devices", and Chrome doesn't ask for it here: connecting just fails.
  const NEARBY = 'open the phone\'s Settings, then Apps, Chrome, Permissions, Nearby devices, and choose Allow';
  const android17 = async () => { try { const d = await navigator.userAgentData.getHighEntropyValues(['platformVersion']); return d.platform === 'Android' && parseInt(d.platformVersion) >= 17; } catch { return false; } };
  async function unreachable(o) { // what to tell the host
    const { why, details } = await o.trouble(), no = await refused();
    return { hidden: 'Neither phone could see the other\'s Wi-Fi address. Press Try again, choose Use QR codes instead, and allow the camera on both phones: some browsers hide the address without it.',
      apart: 'The phones look like they\'re on different networks, even if the Wi-Fi name is the same. Check that neither is on guest Wi-Fi or a VPN, then try again. If that doesn\'t help, use QR codes and allow the camera on both phones.',
      blocked: 'Something is blocking the two phones from reaching each other. On an Android, ' + NEARBY + '. Turn off any VPN on both, check that neither is on guest Wi-Fi, and make sure they kept the game open.' }[why] + (no ? ' ' + ALLOW : '') + `</p><p id="details" style="font-size:15px">Details: ${esc(details)}.`;
  }
  function problem(text, retry) { sheet(`<h2>Not connected</h2><p>${text}</p><button class="main" id="ok">Try again</button><button id="x">Cancel</button>`); $('x').onclick = closeSheet; $('ok').onclick = retry; }
  function joinGame(offer) { // guest: the host's link, or a scan
    if (offer || !page) return scanHost(offer); if (!named()) return; stopLink();
    sheet('<h2>Join a game</h2><p>Ask the host to press Add a player and send you a link. Tap it, or paste it here.</p><label>Link from the host<input class="paste" id="paste" autocomplete="off"></label><button id="byScan">Scan a QR code instead</button><button id="x">Cancel</button>');
    $('x').onclick = closeSheet; $('byScan').onclick = () => scanHost(); $('paste').oninput = e => { const m = e.target.value.match(/#j-[\w-]{60,}/); if (m) scanHost(m[0]); };
  }
  async function scanHost(offer) { // answers the host's code, scanning it first if there was no link
    if (!named()) return; stopLink(); let over = false, stopCam = null, a = null; linking = () => { over = true; stopCam?.(); a?.stop(); };
    const respond = async text => {
      try { a = await LINK.answer(text, ch => { if (over) return ch.close(); linking = null; stopCam?.(); closeSheet(); attach(ch); }); } catch { stopLink(); return problem('That code didn\'t work. Ask the host to press Add a player again.', () => joinGame()); }
      stopCam?.(); if (over) return a.stop(); const no = await refused(), tip = await android17(); if (over) return a.stop(); if (location.hash) history.replaceState(null, '', location.pathname);
      sheet(`<h2>${page ? 'One more step' : 'Show this to the host'}</h2>${page ? '<button class="main" id="send">Send my reply to the host</button><p>Then come back here and keep this page open. The game opens by itself.</p>' : '<p>Hold it in front of the host\'s camera. The game opens by itself.</p>'}${no ? `<p><b>${ALLOW}</b></p>` : ''}${offer ? '<button id="show">Show a QR code instead</button>' : ''}<div class="qr" id="mine"${offer ? ' hidden' : ''}>${qr(a.code)}</div>${tip ? `<p style="font-size:15px">Not connecting? On this phone, ${NEARBY}. Then join again.</p>` : ''}${offer ? '' : '<button id="redo">Scan the host\'s code again</button>'}<button id="x">Cancel</button>`); $('mine').dataset.code = a.code; if ($('send')) $('send').onclick = e => share('Tap this to let me into the game:', page + a.code, e.target); $('x').onclick = () => { closeSheet(); if (!M) invite(null); }; if ($('redo')) $('redo').onclick = () => scanHost(); if ($('show')) $('show').onclick = e => { $('mine').hidden = false; e.target.remove(); };
    };
    if (offer) return respond(offer);
    sheet(`<h2>Scan the host's code</h2><p>The host presses Add a player to show it.</p><div class="cam big" id="cam"><p>Allow the camera if your phone asks.</p></div>${photo}<button id="x">Cancel</button>`); $('x').onclick = closeSheet;
    let busy = false; const found = text => { if (busy || over) return; if (!/#j-/.test(text)) return; busy = true; $('cam').style.outline = '4px solid #e2a51f'; respond(text); }; onPhoto(found);
    const cam = await openCamera(); if (over || busy) return closeCamera(cam); stopCam = scan(cam, $('cam'), found);
  }

  function take(m) {
    const had = !!V, was = M; if (!was) stayAwake(); M = m; me = m.me; V = m.v; until = m.left ? Date.now() + m.left : 0;
    if (room && was) m.seats.forEach((s, i) => { if (!s.bot && !s.on && was.seats[i].on && was.seats[i].name === s.name) toast(`${s.name} lost connection. To bring them back: Menu, Add a player.`); });
    if (m.key !== lastKey) { lastKey = m.key; keyAt = Date.now(); sent = ''; }
    if (!V) { lastNote = null; sel.clear(); show('lobby'); return renderLobby(); }
    if (lastNote === null || !had) { lastNote = V.noteId; }
    show('table'); renderTable();
  }

  /* ---------- home and lobby ---------- */
  let asked = null;
  function invite(c) { // c: a host's code that opened this page
    asked = c; $('bHost').hidden = !!c; $('bResume').hidden = !!c || !store.get('hosted'); $('bJoin').className = c ? 'main' : ''; $('tag').textContent = c ? "You're invited to play" : 'Multiplayer'; }
  function named() { const n = $('name').value.trim(); if (!n) { closeSheet(); $('name').focus(); toast('Type your name first'); return false; } store.set('name', n); $('name').blur(); return true; }
  $('bHost').onclick = () => {
    if (!store.get('hosted') || !named()) return host();
    sheet('<h2>Start a new game?</h2><p>The game you hosted before will be lost.</p><button class="main" id="ok">New game</button><button id="x">Cancel</button>'); $('x').onclick = closeSheet; $('ok').onclick = () => { closeSheet(); host(); };
  };
  $('bResume').onclick = () => { try { host(JSON.parse(store.get('hosted'))); } catch { store.set('hosted', null); invite(null); } };
  $('bJoin').onclick = () => joinGame(asked); $('bBack').onclick = () => { if (location.hash) history.replaceState(null, '', location.pathname); invite(null); show('home'); };
  $('bMulti').onclick = () => { invite(null); show('multi'); };
  $('add').onclick = addPlayer; $('again').onclick = () => joinGame();
  function renderLobby() {
    const host = isHost(), people = M.seats.filter(s => !s.bot).length + M.waiting.length, names2 = names(M.waiting.map(esc));
    $('add').style.display = host && people < 4 ? '' : 'none';
    $('seats').innerHTML = '<div class="ring"></div>' + M.seats.map((s, i) => `<button data-i="${i}" data-p="${rel(i)}" class="t${(i + Math.max(0, me)) % 2} ${s.bot ? 'bot' : ''} ${i === me ? 'me' : ''}"><b>${esc(s.bot ? 'Open seat' : s.name)}</b><small>${i === me ? 'You' : s.bot ? (me < 0 ? `${press} to sit` : 'Bot if empty') : !s.on ? 'Not connected' : me < 0 ? `With ${seat((i + 2) % 4).bot ? 'an open seat' : esc(seat((i + 2) % 4).name)}` : rel(i) === 2 ? 'Your partner' : 'Other team'}</small></button>`).join('');
    $('lNote').innerHTML = me < 0 ? `${press} an open seat to sit down. The player across from you is on your team.` : (host && names2 ? `${names2} ${M.waiting.length > 1 ? 'are' : 'is'} choosing a seat. ` : '') + (host ? `Players across from each other are a team.${people < 4 ? ' Bots fill empty seats when you press Play.' : ''}` : `Waiting for ${M.host >= 0 ? esc(seat(M.host).name) : 'the host'} to press Play.`);
    $('start').style.display = host ? '' : 'none'; $('lSet').style.display = host ? '' : 'none'; $('lSet').parentNode.style.gridTemplateColumns = host ? '' : '1fr';
  }
  $('seats').onclick = e => { const b = e.target.closest('button'); if (!b) return; const i = +b.dataset.i, s = seat(i); if (i === me) return; if (!s.bot && !s.on && isHost()) return tell({ t: 'remove', seat: i }); if (!s.bot && !isHost()) return toast('That seat is taken'); tell({ t: 'sit', seat: i }); };
  $('start').onclick = () => tell({ t: 'start' }); $('lSet').onclick = settings;
  const leave = () => { sheet(`<h2>${room ? 'Stop hosting?' : 'Leave the game?'}</h2><p>${room ? 'The game runs on this device, so it ends for everyone. You can continue it later from the first screen.' : 'A bot will take your seat. To come back, scan the host\'s code again.'}</p><button class="main" id="x">Stay</button><button id="ok">${room ? 'Stop hosting' : 'Leave'}</button>`); $('x').onclick = closeSheet; $('ok').onclick = () => { closeSheet(); if (room || lost) return home(); tell({ t: 'leave' }); }; };
  $('lQuit').onclick = leave;

  /* ---------- the table ---------- */
  const names = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1);
  const waitingFor = () => names(M.seats.map((s, i) => !s.bot && s.on && !s.away && !M.ready[i] && i !== me ? esc(s.name) : '').filter(Boolean));
  const gate = () => V && (V.show || V.phase === 'declare' && !V.decl) && !M.ready[me]; // waiting for a tap from me
  const away = () => M.seats[me].away;
  function why() { // reason the current pick can't be played, or null
    const cs = [...sel]; if (V.phase === 'bury') return cs.length === S.KITTY ? null : `Bury ${S.KITTY} cards (${cs.length} picked)`;
    if (!cs.length) return V.trick.plays.length ? 'Pick your card' : 'You lead. Pick a card';
    if (V.trick.plays.length) return S.followError(V.hand, cs, V.trick.lead, V.x);
    const s = S.es(cs[0], V.x); return cs.every(c => S.es(c, V.x) === s) ? null : 'Lead cards of one suit';
  }
  const chip = c => { const t = S.suitOf(c), k = S.rankOf(c); return `<span class="chip${t === 1 || t === 3 || k === 16 ? ' r' : ''}${S.es(c, V.x) === 4 ? ' t' : ''}">${t === 4 ? (k === 16 ? 'Big ★\uFE0E' : 'Small ☆\uFE0E') : RN(k) + SUIT[t]}</span>`; };
  function renderTable() {
    if (!V) return; const v = V, x = v.x, mine = v.turn === me && !v.show && !away() && (v.phase === 'play' || v.phase === 'bury');
    for (const c of sel) if (!v.hand.includes(c)) sel.delete(c);
    if (v.noteId !== lastNote) { if (v.note && v.noteId > lastNote) toast(v.note); lastNote = v.noteId; }
    if (mine && !wasTurn) { try { navigator.vibrate?.(35); } catch { } }
    if (mine && !wasTurn && v.phase === 'play' && v.trick.plays.length) { const f = v.hand.filter(c => S.es(c, x) === v.trick.lead.suit); if (f.length === v.trick.lead.shape.n) sel = new Set(f); }
    if (!mine) { if (wasTurn) sel.clear(); several = false; } wasTurn = mine; document.title = mine ? 'Your turn! Sheng Ji' : 'Sheng Ji';
    const dealing = v.phase === 'deal' || v.phase === 'declare', dk = dealing ? v.handNo + ':' + v.counts.join() : ''; newCard = v.lastTo >= 0 && !!dk && dk !== seenDeal; seenDeal = dk;
    const known = !dealing || v.decl;
    $('iT').innerHTML = known ? (x.trump === 4 ? `None, ${RN(x.level)}` : `<span style="${x.trump % 2 ? 'color:#ffb3a6' : ''}">${SUIT[x.trump]}</span> ${RN(x.level)}`) : `? ${RN(x.level)}`;
    const dl = v.result ? v.result.oldDealer : v.dealer, att = dl >= 0 && me % 2 !== dl % 2;
    $('iPl').textContent = v.dealer < 0 ? 'Points' : att ? 'We took' : 'They took'; $('iP').textContent = `${v.points} / ${S.NEED}`; $('pts').className = dl < 0 ? '' : att ? 'ours' : 'theirs';
    $('iUs').textContent = RN(v.levels[me % 2]); $('iThem').textContent = RN(v.levels[1 - me % 2]); $('bLast').disabled = !v.last;

    let h = '<div class="ring"></div>';
    for (let i = 0; i < 4; i++) {
      const p = rel(i), s = seat(i), low = (v.phase === 'handEnd' || v.show) && innerWidth < 700 && p % 2; if (v.show && innerHeight <= 480 && p === 2 && !(v.decl && v.decl.seat === i)) continue;
      const n = `${v.counts[i]} card${v.counts[i] === 1 ? '' : 's'}`;
      h += `<div class="pl ${low ? 'low' : ''} ${v.turn === i ? 'on' : ''}" data-p="${p}"><b>${esc(nm(i))}</b>${v.decl && v.decl.seat === i ? `<span class="called" title="Called trump" aria-label="called trump">${v.decl.cards.map(chip).join('')}</span>` : ''}${dl === i ? '<span class="dl">Dealer</span>' : ''}${!s.bot && p && (!s.on || s.away) ? `<span class="gone">${s.on ? 'Away' : 'Offline'}</span>` : ''}<small>${p === 0 || low ? '' : (p === 2 ? 'partner' + (v.counts[i] ? ', ' : '') : '') + (p !== 2 || v.counts[i] ? n : '')}</small></div>`;
    }
    const plays = v.trick && (v.phase === 'play' || v.phase === 'trickEnd') ? v.trick.plays : [], key = v.handNo + ':' + v.counts.join();
    plays.forEach((p, k) => { h += `<div class="tr ${k === plays.length - 1 && key !== seenPlay ? 'new' : ''} ${v.win === p.seat ? 'win' : ''}" data-p="${rel(p.seat)}">${p.cards.map(c => card(c, '', x)).join('')}</div>`; });
    seenPlay = key; $('felt').innerHTML = h + mid(v); $('felt').className = v.phase === 'declare' && !v.decl ? 'ask-now' : '';

    const list = (t, cs) => cs ? `<div><b>${t}</b><span>${S.sortHand(cs, x).map(chip).join('')}</span></div>` : '', inHand = !dealing && v.phase !== 'handEnd';
    $('side').innerHTML = inHand ? (v.show === 'kitty' ? '' : list('Kitty', v.picked)) + (v.show === 'buried' ? '' : list('Buried', v.buried)) : '';
    const Q = 'class="quiet" style="background:#ffffff1f"', wait = waitingFor(), waits = `<p>${wait ? `Waiting for ${wait}` : 'One moment…'}</p>`; let a = '';
    if (away()) a = '<p>A bot is playing for you</p><button class="main" data-a="back">I\'m back</button>';
    else if (v.show) a = M.ready[me] ? waits : `<p class="go">${press} anywhere to continue</p>`;
    else if (dealing) a = v.decl ? '<p>Trump is set</p>' : v.phase === 'deal' ? '<p>Dealing</p>' : M.ready[me] ? waits : `<p>${v.opts.length ? 'Last chance to call trump' : 'Nothing to call'}</p><button class="main" data-a="ready">${v.opts.length ? 'Don\'t call' : 'Continue'}</button>`;
    else if (mine) { const e = why(), lead = v.phase === 'play' && !v.trick.plays.length; a = `<p>${esc(e || (v.phase === 'bury' ? 'Ready to bury' : sel.size > 1 ? `${press} one again to play all ${sel.size}` : `${press} it again to play`))}</p>${lead && v.hand.length > 1 ? `<button ${Q} data-a="several" aria-pressed="${several}">${several ? 'Pick one' : 'Pick several'}</button>` : ''}<button ${Q} data-a="hint">Hint</button>${v.phase === 'bury' ? `<button class="main" data-a="bury" ${e ? 'disabled' : ''}>Bury</button>` : ''}`; }
    else if (v.phase === 'handEnd') a = `<p class="fin">${M.ready[me] ? (wait ? `Waiting for ${wait}` : '') : v.over ? '' : 'Hand finished'}</p>${v.dealt ? `<button ${Q} data-a="reveal">Reveal hands</button>` : ''}<button class="main" data-a="ready" ${M.ready[me] ? 'disabled' : ''}>${M.ready[me] ? 'Waiting…' : v.over ? 'New game' : 'Next hand'}</button>`;
    else a = `<p>${v.turn >= 0 ? `${esc(nm(v.turn))} ${v.phase === 'bury' ? 'is burying the kitty' : 'to play'}` : v.phase === 'trickEnd' ? `${esc(nm(v.trick.win))} won the trick` : ''}</p>`;
    $('acts').innerHTML = a + '<span id="clock"></span>'; clock(); renderHand(mine);
  }
  // The time limit only appears when it is nearly up, and only to the person it applies to.
  function clock() { const el = $('clock'); if (!el || !V) return; const s = Math.ceil((until - Date.now()) / 1000), mineToDo = gate() || V.turn === me || V.phase === 'handEnd' && !M.ready[me]; el.textContent = until && mineToDo && !away() && s <= 15 && s >= 0 ? s + 's' : ''; }
  setInterval(clock, 250);
  function mid(v) {
    if (v.phase === 'deal' || v.phase === 'declare') {
      const suits = v.opts.map(o => SNAME[o.suit]).join(' or '), say = v.decl ? `${v.decl.cards.map(c => card(c)).join('')}<p class="big">${esc(nm(v.decl.seat))} called ${SNAME[v.decl.suit]}</p>` : `<div class="ask"><p class="big">${suits ? 'Call trump?' : v.phase === 'deal' ? 'Dealing' : 'No trump called yet'}</p>${suits ? `<p>${press} a highlighted card to call ${suits}.</p>` : ''}</div>`;
      return (v.toDeal ? '<div class="c back deck"></div>' : '') + (newCard ? `<div class="c back fly" data-p="${rel(v.lastTo)}"></div>` : '') + `<div id="mid" class="say"><div class="row" style="--w:46px;align-items:center">${say}</div></div>`;
    }
    if (v.show) { const k = v.show === 'kitty', cs = k ? v.picked : v.buried, p = S.sumPts(cs), who = esc(nm(v.dealer)); return `<div id="mid"><p class="big">${k ? `The kitty${v.dealer === me ? ' is yours' : ` goes to ${who}`}` : `${who} buried these`}</p><div class="row six">${S.sortHand(cs, v.x).map(c => card(c, '', v.x)).join('')}</div><p>${p ? `${p} points` : 'No points'}</p></div>`; }
    if (v.phase === 'bury') return `<div id="mid"><p class="big">${esc(nm(v.turn))} took the kitty</p>${v.turn === me ? `<p>Pick ${S.KITTY} cards to bury. Points you bury can count double for the other side.</p>` : ''}</div>`;
    if (v.phase === 'handEnd') {
      const r = v.result, us = r.win === me % 2;
      return `<div id="mid" class="end" style="background:var(--deep);padding:16px;border-radius:18px;z-index:2"><p class="big">${v.over ? (us ? 'Your side wins the game!' : 'They win the game') : us ? 'Your side wins the hand' : 'Their side wins the hand'}</p><p>${me % 2 !== r.oldDealer % 2 ? 'Your side' : 'Their side'} took ${r.points} points and needed ${S.NEED}${r.bonus ? `; ${r.bonus} came from the kitty` : ''}. ${v.over ? '' : r.up ? `${us ? 'You go' : 'They go'} up ${r.up} level${r.up > 1 ? 's' : ''} to ${RN(v.levels[r.win])}.` : r.win !== r.oldDealer % 2 ? '' : 'No change in levels.'}${!v.over && r.win !== r.oldDealer % 2 ? ` ${us ? 'You take' : 'They take'} over the deal.` : ''}</p><p>Kitty${r.kittyPts ? ` (${r.kittyPts} points)` : ''}</p><div class="row" style="--w:38px;gap:5px">${v.kitty.map(c => card(c, '', v.x)).join('')}</div></div>`;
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
    el.innerHTML = rows.map(r => { const st = Math.min(w * .82, (W - w) / Math.max(1, r.length > 6 ? per - 1 : 5)); return `<div class="hr">${r.map((c, k) => card(c, (sel.has(c) ? 'sel ' : '') + (callable(c) ? 'call ' : '') + (newCard && V.lastTo === me && c === V.hand.at(-1) ? 'fresh ' : '') + (must && S.es(c, x) !== follow.suit ? 'dim' : ''), x, 'button', `aria-pressed="${sel.has(c)}" ${k ? `style="margin-left:${st - w}px"` : ''}`)).join('')}</div>`; }).join('') || '<div style="height:20px"></div>';
  }
  addEventListener('resize', () => { if (V && M) renderTable(); });
  // send a move once; the table redraws when the server answers
  function move(m) { const k = M.key + m.t; if (sent === k) return; sent = k; tell(m); setTimeout(() => { if (sent === k) sent = ''; }, 2500); }
  const ready = () => { if (Date.now() - keyAt < 350 || M.ready[me]) return; move({ t: 'ready', key: M.key }); };
  taps.hand = e => {
    const c = e.target.closest('[data-c]'); if (!c || !V || away()) return; const id = +c.dataset.c;
    if (callable(id)) { const o = V.opts.find(o => o.suit === S.suitOf(id)); return move({ t: 'declare', suit: o.suit, v: o.v }); } // any card of the suit shows your level card
    if (V.turn !== me || V.show) return;
    const play = V.phase === 'play', need = play && V.trick.plays.length ? V.trick.lead.shape.n : 0;
    if (sel.has(id)) {
      if (play && !why()) return move({ t: 'play', cards: [...sel] }); // second tap plays it
      sel.delete(id);
    } else {
      if (play && !need && !several) sel.clear();
      else if (need && sel.size >= need) sel.delete(sel.values().next().value);
      sel.add(id);
    }
    renderTable();
  };
  $('table').addEventListener('click', e => { if (V?.show && !away() && !e.target.closest('#bar')) ready(); });
  taps.acts = e => {
    const b = e.target.closest('button'); if (!b) return; const a = b.dataset.a;
    if (a === 'bury') { b.disabled = true; return move({ t: 'bury', cards: [...sel] }); }
    if (a === 'several') { several = !several; if (!several) sel.clear(); return renderTable(); }
    if (a === 'reveal') return reveal();
    if (a === 'ready') return ready();
    if (a === 'hint') { b.textContent = 'Thinking'; b.disabled = true; }
    tell({ t: a });
  };
  function reveal() { // after a hand: what everyone started with
    const v = V; if (!v?.dealt) return;
    sheet(`<h2>Starting hands</h2><p>The ${v.dealt[me].length} cards each player was dealt, before the dealer took the kitty.</p>${[0, 1, 2, 3].map(k => (me + k) % 4).map(i => `<section><h3>${esc(nm(i))}${rel(i) === 2 ? ', your partner' : ''}${i === v.result.oldDealer ? ' <span class="dl">Dealer</span>' : ''}</h3><div class="dealt">${S.sortHand(v.dealt[i], v.x).map(c => card(c, '', v.x)).join('')}</div></section>`).join('')}<button class="main" id="x">Close</button>`);
    $('box').classList.add('wide'); $('x').onclick = closeSheet;
  }
  taps.bLast = () => { const l = V.last; sheet(`<h2>Last trick</h2>${l.plays.map(p => `<div class="lt"><div class="cards">${p.cards.map(c => card(c, '', V.x)).join('')}</div><b>${esc(nm(p.seat))}${p.seat === l.win ? ' won' : ''}</b></div>`).join('')}<button class="main" id="x">Close</button>`); $('x').onclick = closeSheet; };
  taps.bMenu = () => {
    const gone = isHost() ? M.seats.map((s, i) => !s.bot && !s.on ? `<button data-rm="${i}">Give ${esc(s.name)}'s seat to a bot</button>` : '').join('') : '';
    sheet(`<h2>Menu</h2>${V.kitty && V.phase !== 'handEnd' ? `<h3>Cards you buried</h3><div class="cards">${V.kitty.map(c => card(c, '', V.x)).join('')}</div>` : ''}
      <button class="main" id="x">Back to the game</button>${isHost() && (gone || M.seats.some(s => s.bot)) ? '<button id="inv">Add a player</button>' : ''}${gone}<div class="cols"><button id="ru">How to play</button>${isHost() ? '<button id="st">Settings</button>' : ''}</div>${isHost() ? '<button id="lob">End this game and change seats</button>' : ''}<button id="lv2">${room ? 'Stop hosting' : 'Leave'}</button>`);
    $('x').onclick = closeSheet; $('ru').onclick = rules; if ($('st')) $('st').onclick = settings; if ($('inv')) $('inv').onclick = addPlayer; $('lv2').onclick = leave;
    if ($('lob')) $('lob').onclick = () => { sheet('<h2>End this game?</h2><p>Everyone goes back to choosing seats, and both teams start again at level 2.</p><button class="main" id="x">Keep playing</button><button id="ok">End game</button>'); $('x').onclick = closeSheet; $('ok').onclick = () => { closeSheet(); tell({ t: 'lobby' }); }; };
    $('box').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { closeSheet(); tell({ t: 'remove', seat: +b.dataset.rm }); });
  };
  const ROWS = ['0', '5 to 15', '20 to 35', '40 to 55', '60 to 75', '80 to 95', '100 or more'];
  const PRESETS = [['Standard', S.STANDARD], ['Every 20 points', [3, 2, 1, 0, 1, 2, 3]]];
  const PACES = [['relaxed', 'Relaxed', 'A minute for each card. A countdown shows only in the last 15 seconds.'], ['quick', 'Quick', '25 seconds for each card, and faster dealing.'], ['none', 'No limit', 'The game waits for everyone who is connected.']];
  function settings() {
    let R = M.opts.rules.slice(), O = { ...M.opts.open }, pace = M.opts.pace;
    const row = i => `<div class="lv"><span>${ROWS[i]} points</span><button data-k="${i}" data-n="-1" aria-label="Fewer levels for ${ROWS[i]} points">−</button><output id="n${i}"></output><button data-k="${i}" data-n="1" aria-label="More levels for ${ROWS[i]} points">+</button></div>`;
    sheet(`<h2>Settings for this table</h2><h3>Time limit</h3><div class="cols">${PACES.map(p => `<button data-pace="${p[0]}">${p[1]}</button>`).join('')}</div><p id="pNote"></p>
      <h3>Cards everyone can see</h3><div class="lv sw"><span>Show the kitty</span><button data-o="kitty"></button></div><div class="lv sw"><span>Show the buried cards</span><button data-o="buried"></button></div>
      <h3>Levels gained</h3><div class="cols">${PRESETS.map((p, i) => `<button data-p="${i}">${p[0]}</button>`).join('')}</div><p>When the dealer's team wins, by points the attackers took:</p>${[0, 1, 2].map(row).join('')}<p>When the attackers take the deal:</p>${[3, 4, 5, 6].map(row).join('')}<p id="sNote"></p><button class="main" id="x">Done</button>`);
    const all = q => $('box').querySelectorAll(q), on = (b, y) => { b.className = y ? 'main' : ''; b.setAttribute('aria-pressed', y); };
    const draw = () => {
      all('[data-pace]').forEach(b => on(b, b.dataset.pace === pace)); $('pNote').textContent = PACES.find(p => p[0] === pace)[2];
      all('[data-o]').forEach(b => { b.textContent = O[b.dataset.o] ? 'On' : 'Off'; on(b, O[b.dataset.o]); b.setAttribute('aria-label', b.previousElementSibling.textContent); });
      R.forEach((n, i) => { $('n' + i).textContent = n; all(`[data-k="${i}"]`).forEach(b => b.disabled = b.dataset.n < 0 ? n <= 0 : n >= 5); });
      all('[data-p]').forEach(b => on(b, PRESETS[b.dataset.p][1].join() === R.join())); $('sNote').textContent = R.every(n => !n) ? 'With every result at 0, nobody can ever win the game.' : '';
    };
    const save = () => { tell({ t: 'opts', rules: R, open: O, pace }); draw(); };
    all('[data-pace]').forEach(b => b.onclick = () => { pace = b.dataset.pace; save(); });
    all('[data-o]').forEach(b => b.onclick = () => { O[b.dataset.o] = !O[b.dataset.o]; save(); });
    all('[data-k]').forEach(b => b.onclick = () => { const i = +b.dataset.k; R[i] = Math.max(0, Math.min(5, R[i] + +b.dataset.n)); save(); });
    all('[data-p]').forEach(b => b.onclick = () => { R = PRESETS[b.dataset.p][1].slice(); save(); });
    $('x').onclick = closeSheet; draw();
  }
  function rules() {
    const R = M.opts.rules, up = n => n ? `up ${n} level${n > 1 ? 's' : ''}` : 'no levels';
    sheet(`<h2>How to play</h2><p>Four players, two teams, one deck with both jokers. Partners sit across from each other. Each team climbs from level 2 to ace.</p>
      <h3>Trump</h3><p>Cards are dealt one at a time. When you hold a card of the dealer's level, every card you have in its suit lights up. ${press} any of them to show it and make that suit trump. The first card shown counts and nobody can change it. If nobody calls by the end of the deal, everyone gets a last chance, and then the kitty decides. On the first hand, whoever sets trump is the dealer.</p>
      <h3>Trump order, high to low</h3><p>Big joker, small joker, level card in the trump suit, the other level cards (equal, first one played wins), then the trump suit from ace down. Trump cards have a gold edge.</p>
      <h3>The kitty</h3><p>The dealer picks up 6 extra cards and buries any 6.</p>
      <h3>Tricks</h3><p>${press} a card to pick it, then again to play it. Follow the suit that was led if you can. If you can't, play trump to win or throw anything away. The winner leads next. You can lead several cards of one suit at once if nobody can beat any of them: use Pick several first. If someone can, only the smallest beaten card is played.</p>
      <h3>Points</h3><p>Each 5 is worth 5. Each 10 and king is worth 10. That makes 100. The dealer's team defends, and the other team attacks and needs 40. If the attackers win the last trick, they also get double the points in the kitty.</p>
      <h3>Levels</h3><ul>${ROWS.map((t, i) => `<li>${t}: ${i < 3 ? "dealer's team" : 'attackers take the deal,'} ${up(R[i])}</li>`).join('')}</ul><p>The first team to go above level ace wins the game.</p>
      <h3>If someone drops out</h3><p>After 20 seconds a bot plays for them. To bring them back, the host opens Menu, then Add a player, and they join again on the same device. The game runs on the host's device, so it stops if the host closes it or locks the screen.</p><button class="main" id="x">Close</button>`);
    $('x').onclick = closeSheet;
  }
  $('sheet').onclick = e => { if (e.target === $('sheet')) closeSheet(); };
  addEventListener('keydown', e => {
    if (e.key === 'Escape') return closeSheet();
    if ($('sheet').classList.contains('on') || !V || e.repeat || (e.key !== 'Enter' && e.key !== ' ') || e.target.closest('#acts,#bar')) return;
    if (V.show) { e.preventDefault(); return ready(); }
    if (e.key === 'Enter' && V.phase === 'play' && V.turn === me && sel.size && !why()) { e.preventDefault(); move({ t: 'play', cards: [...sel] }); }
  });
  $('name').value = store.get('name') || '';
  const fromLink = () => { if (/^#a-[\w-]+$/.test(location.hash)) return passReply(location.hash); if (/^#j-[\w-]+$/.test(location.hash) && body.dataset.s !== 'table' && !M) { invite(location.hash); show('multi'); } }; // opened with the phone's own camera
  invite(null); addEventListener('hashchange', fromLink); fromLink();
}
