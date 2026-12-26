# Sheng Ji source, and how multiplayer works

Everything here is built into `../index.html`. Build with `node scripts/build.mjs`, test with `npm test`. Neither needs anything installed besides Node.

Two to four people play on their own phones over the same Wi-Fi (or one phone's hotspot). There is no game server: the host's phone deals, checks moves and runs the bots, and the other phones connect straight to it.

## Playing
1. Everyone presses **Multiplayer**. The host types a name and presses **Host game**, then **Add a player**.
2. **By link (the main way, no camera):** the host presses **Send the link**. The other person opens it, types a name, presses **Join game**, then **Send my reply to the host**. The host taps that reply, or pastes it. Each link works for one person.
3. **By QR code (the backup):** the host presses **Use QR codes instead**, and the other person scans the code with their camera or with **Join game > Scan a QR code instead**. Their phone then shows a code of its own. The host presses **Next: scan their code** and points their phone at it.
4. Everyone picks a seat. Players across from each other are a team.
5. The host presses **Play**. Bots fill the empty seats.

A tapped reply opens in a new tab, which hands it to the hosting tab through `localStorage`. Links need the game to be open from a web address; a downloaded file offers only QR codes. iPhones may cut the connection while the messages app is in front; this is untested.

Both ways need something sent back because browsers can't search the Wi-Fi for each other, so each phone has to tell the other its address. A typed 4-digit code can't carry one. An online matching service could, but the game is meant to work without one.

## How the page has to be opened
- Live camera scanning works only on a secure page: an `https://` address, or `localhost`. The website only hands out the file. No game traffic goes to it.
- iPhones don't run a downloaded HTML file as a full web page, so they need an address.
- Where the camera isn't available, **Take a photo of the code instead** does the same job.

## Keeping the codes easy to scan
- The code must stay small. `pack()` leaves out IPv6 addresses whenever there is a shorter one: a phone can list several, and they took the code from 45 squares across to 61.
- The host's camera opens for a moment before the code appears, because browsers hide a phone's Wi-Fi address from pages without camera access. It is off while the code shows, and on again only to scan the reply.
- `scan()` uses Android's built-in reader (`BarcodeDetector`) where there is one, and jsQR everywhere else, iPhones included.

## When two phones scan but don't connect
- One side's real Wi-Fi address is enough. If both are hidden (`.local` names), it only works where the phones can look those names up.
- **Nothing on the link path may ask for the camera.** Browsers hide the address from pages without camera access, except Chrome on Android phones, where Chromium leaves that feature out (`enable_mdns` in its `net/features.gni`). So a pair with an Android should have a real address. Two iPhones rely on looking up `.local` names; this is untested on real phones. Without the camera, Chrome gives only one address, which with a VPN on may be the wrong one. QR joining opens the host's camera, so it is the thing to try when a link fails.
- The "Not connected" screen says which case it looks like (`reason()` in `link.mjs`) and has a Details line with both addresses. Ask for that line first.
- **Android 17 and later:** Chrome can't reach other phones until the phone's Settings > Apps > Chrome > Permissions > Nearby devices is set to Allow. Nothing asks for it, so connecting just fails. The game shows this tip.
- Chrome is adding a "Local network" permission for pages. If it is refused, the game says so.

## What to know while playing
- **The host has to keep the game open with the screen on.** The page asks the phone to stay awake. If it closes, press **Continue the game you hosted**, and send everyone a new link.
- **A dropped player** is covered by a bot after 20 seconds. The host presses Menu, then Add a player, and they get the same seat and hand back.
- **Some networks block phones from reaching each other**, mostly guest and hotel Wi-Fi. A hotspot gets around it.
- **Dealing is automatic**, with no Draw button, and never pauses when someone draws a level card, because that would show who has one. Everyone gets the same last chance to call.
- **Time limits**, set by the host: Relaxed (default, 60 s a card), Quick (25 s) or No limit. A countdown shows only in the last 15 seconds. When time runs out, the bot plays for you.
- All hands are in the host phone's memory. The game never shows them, but someone who can use developer tools on it could look.

## Files
- `src/page.html`: all the markup. `css/game.css`: shared look. `css/multi.css`: seats, codes and other multiplayer screens.
- `src/engine.js`, `src/ai.js`: rules and bots, used by both modes.
- `src/solo.js`: single player. `src/multi.js`: multiplayer screens. Both draw the table with their own copy of the same code, so a change to how it looks usually has to be made in both.
- `src/table.mjs`: seats, turns, timers, bots, and what each player may be told (`SJ.view()` for their own seat only; bots get `AI.info()`).
- `src/room.mjs`: messages between the table and each player.
- `src/link.mjs`: direct WebRTC connection, with each side's details packed into about 100 characters. No STUN or TURN servers.
- `vendor/`: jsQR 1.4.0 (Apache-2.0, reads codes) and qrcode-generator 2.0.4 (MIT, makes them).
- Saved in the browser: single player under `sj.*`, multiplayer under `sjm.*`.
