# Tombala

Real-time Turkish Tombala for the browser. One person opens a room, everyone else joins from their own phone or computer with a code, a link or a QR code. The interface is in Turkish.

## Run it

```bash
docker run -d --name tombala --restart unless-stopped -p 3000:3000 ghcr.io/theaob/tombala:latest
```

Then open `http://<server>:3000`. There is a `compose.yaml` too.

| Variable | Default | |
| --- | --- | --- |
| `PORT` | `3000` | Port inside the container |
| `MAX_ROOMS` | `500` | Rooms open at the same time |

The app only keeps the accounts. It never handles payments: players settle up among themselves.

Rooms live in memory: a restart ends running games and clears the accounts, and the app must run as a **single instance**.

### Behind a reverse proxy

Any proxy that forwards WebSocket upgrades on `/ws` works, also under a sub-path if it strips the prefix. HTTPS is recommended: browsers only allow the native share sheet, clipboard and keeping the screen awake over HTTPS. With Caddy:

```
tombala.example.com {
    reverse_proxy localhost:3000
}
```

## Rules

- A card has 3 rows with 5 numbers each, from 1 to 90. Without money, everyone plays with one card.
- **Staked rooms:** the host can set a card price and how the pot is split (by default 20% 1. Çinko, 30% 2. Çinko, 50% Tombala). Players then buy up to 6 cards each round; whoever buys none watches.
- The host draws by hand or switches on automatic drawing (every 3 to 15 seconds).
- Players cover drawn numbers themselves, then claim: **1. Çinko** (one full row), **2. Çinko** (two full rows on one card), **Tombala** (the full card).
- The server checks every claim. A false one is announced and blocks that player's claims for 8 seconds.
- After a win, drawing pauses for 8 seconds. Until the next number, anyone else who has it can claim and share the prize.
- Winnings are worked out automatically. Ties split a prize equally, and a Çinko nobody claimed is added to Tombala. A running account shows what everyone paid and won in the room; a cancelled game is refunded there.
- Whoever joins mid-game watches and gets a card in the next round.
- Everyone in the room, watchers included, can send emoji reactions and use the chat. The last 50 messages are kept while the room exists.
- If the host is gone for 20 seconds, another player takes over. Reloading or losing the connection keeps your seat, cards and marks.

## Development

Needs Node 22 or newer.

```bash
npm install
npm run dev        # http://localhost:5173, restart after changing the server
npm test
npm run typecheck
docker build -t tombala .
```

- `shared/protocol.ts`: every message between browser and server
- `server/`: rooms, cards, draws and claims (`room.ts` holds the rules)
- `web/`: the Preact front end

Pushing to `main` tests the code and publishes `ghcr.io/theaob/tombala:latest` for amd64 and arm64. A tag such as `v1.2.0` publishes that version.
