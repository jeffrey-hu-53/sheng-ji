# Sheng Ji (升级)

A browser version of Sheng Ji, the Chinese trick-taking card game also known as Tractor, played with one deck. Play on your own with a bot partner against two bots, or with up to three other people on the same Wi-Fi.

**[Play it here](https://jeffrey-hu-53.github.io/sheng-ji/)**. There is nothing to install and no account to make.

| Start screen | At the table |
|---|---|
| <img src="screenshots/start.png" width="260" alt="Start screen with Single player and Multiplayer buttons"> | <img src="screenshots/table.png" width="260" alt="A hand in progress, with the score, the kitty and the player's cards"> |

## Features

- **Bots that think ahead.** They play out many possible deals before each card, using only what a player in their seat could know. They never look at your hand.
- **No time pressure** in single player. The game waits for you, and a Hint button suggests a card.
- **Saves as you go**, so you can close the page and continue later in the same browser.
- **Adjustable scoring.** Choose how many levels each result is worth, and whether the kitty and buried cards are shown.
- **Works on phones and computers**, upright or sideways.
- **One file.** `index.html` holds the whole game, so on a computer you can download it and play single player offline.

## How to play

Four players form two teams, with partners sitting across from each other. Each team starts at level 2, and the first to go above ace wins.

1. **Draw.** Everyone draws 12 cards, one at a time. Show a card of the dealer's level to make its suit trump. The first call stands.
2. **Bury.** The dealer picks up the 6-card kitty and buries any 6 cards.
3. **Play tricks.** Follow the suit that was led if you can. If you can't, play a trump or throw a card away. The winner leads the next trick.
4. **Count points.** Fives are worth 5, and tens and kings are worth 10, for 100 in total. The attackers, who are the team without the deal, need 40 to take it over. If they win the last trick, they also get double the points in the kitty.

Trumps rank, from high to low: big joker, small joker, the level card in the trump suit, the other level cards, then the rest of the trump suit from ace down.

By default, teams go up like this:

| Attackers' points | Result |
|---|---|
| 0 | Dealer's team goes up 2 levels |
| 5 to 35 | Dealer's team goes up 1 level |
| 40 to 75 | Attackers take the deal, no levels |
| 80 to 95 | Attackers take the deal and go up 1 level |
| 100 or more | Attackers take the deal and go up 2 levels |

The full rules are in the game under **How to play**.

## Multiplayer

Two to four people can play, each on their own phone, on the same Wi-Fi or one phone's hotspot. Bots fill the empty seats.

1. One person presses **Multiplayer**, **Host game**, then **Add a player**, and sends the join link.
2. The other person opens the link, presses **Join game**, and sends the reply back to the host.
3. The host taps the reply, everyone picks a seat, and the host presses **Play**.

QR codes are there as a backup. The phones connect directly to each other, with no game server, so the host has to keep the game open with the screen on.

> Multiplayer is still experimental. It has been tested with simulated phones, but not yet confirmed on real ones. Guest and hotel Wi-Fi often stops phones from reaching each other.

[source/README.md](source/README.md) explains how the connection works and what to try when it fails.

## Development

You need [Node.js](https://nodejs.org) and nothing else. There are no packages to install.

```sh
git clone https://github.com/jeffrey-hu-53/sheng-ji.git
cd sheng-ji/source
npm run build   # rebuilds ../index.html
npm test        # builds, then runs the tests
```

`index.html` is generated, so edit the files in `source/` and rebuild.

| Path | What it holds |
|---|---|
| `index.html` | The built game, served by GitHub Pages |
| `source/src/engine.js` | Rules and scoring |
| `source/src/ai.js` | The bots |
| `source/src/solo.js` | Single-player screens |
| `source/src/multi.js`, `table.mjs`, `room.mjs`, `link.mjs` | Multiplayer screens, table and connections |
| `source/css/` | Styles |
| `source/test/` | Tests |
| `source/vendor/` | Bundled libraries |

## Credits

- Rules based on the one-deck game described at [pagat.com](https://pagat.com/kt5/100.html), with a gentler penalty for a failed multi-card lead.
- [jsQR](https://github.com/cozmo/jsQR) (Apache-2.0) reads QR codes, and [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT) makes them.
