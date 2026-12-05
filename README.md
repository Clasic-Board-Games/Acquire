# Skyline Syndicate

A 3D online hotel-merger board game for family play. Build hotel chains on the board, buy stock, and cash in when
chains merge. Up to 6 players, with AI bots at four levels to fill empty seats.

Everything here is original: the name, the seven hotel chains, the art and the rules text. The game uses classic
merger mechanics, which are not protected, but no other game's name, artwork or wording.

## What's in the repo

| Package | What it is |
| --- | --- |
| `packages/rules` | The game rules as one pure TypeScript module: tiles, founding, mergers, bonuses, buying, every end condition, ranked-preset matching, the four bot levels, and what each player is allowed to see. The server runs it for real. The client only uses its types. |
| `packages/server` | The game server (Node.js + [Colyseus](https://colyseus.io) 0.16): lobby with live table list and chat, tables with turn timers, bots, reconnects, spectators, host kick, reports. Sends signed match results to the launcher and hands out LiveKit voice tokens. |
| `packages/client` | The 3D client (Vite + three.js): lobby, create-table screen with presets and end conditions, the 3D table, profile with mic/speaker/camera settings, and rankings. Works on phones (landscape table, slide-in panel, video bubbles, tap-then-confirm tiles) and installs as a web app. |
| `packages/launcher-mock` | A stand-in for the Game Launcher, for local play. It implements the launcher side of the contract, including OpenSkill ratings, so you can use it as a reference. |
| `docs/launcher-sync.md` | **The contract between this game and the Game Launcher**: player tokens, settings, stats, match results, reports. |
| `deploy/` | Dockerfile and Fly.io config for the game server, plus a LiveKit config for self-hosting voice and video. |

## How the pieces fit

```
 Game Launcher ──(signed player token in the URL: #lt=JWT)──► Browser (packages/client)
      ▲   ▲                                                     │   │
      │   └──── settings, stats, leaderboards (player token) ───┘   │ WebSocket: lobby, tables, moves, chat
      │                                                             ▼
      └──── signed match results + reports (HMAC, retried) ─── Game server (packages/server)
                                                                    │ LiveKit tokens (seated players only)
                                                                    ▼
                                                        Self-hosted LiveKit (voice + video)
```

* The **launcher owns all player data and ranks**. The game keeps no player database. It holds only live tables and an outbox of results waiting to be sent.
* The **server owns the game**. Hands and the tile bag never leave it. Every move is checked by `packages/rules`, and timers run on the server clock.
* **Ranked** means the table's scoring rules match a built-in preset (Classic, Quick or Marathon). The turn timer and the holdings view can be changed freely. Anything else is casual.

## Run it locally

You need Node.js 20 or newer.

```bash
npm install
npm run dev
```

This starts the dev launcher on :4000, the game server on :2567 and the client on http://localhost:5173.
Open the client, type a name to sign in through the dev launcher, and play. Open a second browser (or a private
window) with another name to play against yourself. Bots fill any empty seats.

The game server reads local dev defaults from `packages/server/dev.env` (they match the dev launcher). To change them, copy `packages/server/.env.example` to `packages/server/.env`. The defaults are:

```
LAUNCHER_API_URL=http://localhost:4000
LAUNCHER_JWT_SECRET=dev-launcher-secret
LAUNCHER_ISSUER=skyline-dev-launcher
LAUNCHER_RESULT_SECRET=dev-result-secret
```

Voice and video need a LiveKit server. Without one, the game runs fine and shows "Voice is not configured".

### Tests

```bash
npm run build   # rules first, then everything else
npm test        # rules engine (full bot games, merger maths, hidden info) and server integration tests
```

## Deploying

### Same server as the Game Launcher (the plan for games.hardynetworks.net)

One container runs the game server **and** serves the built client:

```bash
docker build -f deploy/Dockerfile --build-arg VITE_BASE=/play/skyline-syndicate/ -t skyline .
```

* The launcher's Caddy sends `/play/skyline-syndicate/*` to this container on port 2567 with the prefix stripped (`handle_path`), WebSockets included.
* In a build the client finds everything on its own origin: the game server at `wss://<site>/play/skyline-syndicate` and the launcher API at `https://<site>/api`. No client env vars are needed. Dev sign-in is off in the image.
* Container env: `LAUNCHER_API_URL`, `LAUNCHER_JWKS_URL`, `LAUNCHER_ISSUER`, `LAUNCHER_AUDIENCE`, `LAUNCHER_RESULT_SECRET`, `CLIENT_ORIGINS`, `DATA_DIR=/data` (mount a volume), and the three `LIVEKIT_*` values. Inside the compose network the launcher URLs can be internal, for example `http://launcher:3000/api`.
* Run **one** game container: tables live in memory.

**Voice and video on the shared games server.** The launcher's own `docker-compose.yml` runs LiveKit (its `voice/compose.yml`, host networking, keys from `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` in the launcher's `.env`). Caddy serves LiveKit at `VOICE_ADDRESS`, which defaults to `voice.hardynetworks.net`, and the game container gets `LIVEKIT_URL=wss://voice.hardynetworks.net` and the same key pair automatically. Nothing extra is needed on the game side. (`deploy/docker-compose.livekit.yml` and `deploy/livekit.yaml` are only for running the game on its own server.)

### Separate hosting (alternative)

1. **Game server.** Use `deploy/Dockerfile` with `deploy/fly.toml` (Fly.io), or any Docker host with a small persistent disk at `/data`.
2. **Client.** Either let the server serve it (as above), or build it with `VITE_SERVER_URL=wss://your-server`, `VITE_LAUNCHER_API=https://your-launcher/api` and `VITE_DEV_LOGIN=0`, then host `packages/client/dist` on any static host.
3. **LiveKit.** Run `deploy/docker-compose.livekit.yml` with `deploy/livekit.yaml` on host networking behind TLS on its own subdomain (LiveKit doesn't work behind a path prefix). Open UDP 50000–60000 and TCP 7881, then set `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` on the game server.
4. **Launcher.** Implement `docs/launcher-sync.md`, share the result secret, and open the game at `https://<game-url>/#lt=<player token>`.

## Game decisions this build follows

* 2 to 6 players. Bots fill empty seats at Easy, Normal, Hard, Expert or mixed levels.
* Host-only table settings: full end-condition menu (hotel size, all hotels safe, net-worth target, rounds, minutes, tile bag empty). The first condition met wins. The host chooses whether players call the end or it ends automatically. Also: bonus variants, cash, hand size, cards per hotel, 5 to 7 hotels, three board sizes, a turn timer (an Easy bot moves when it runs out), and hidden holdings.
* Ranked play only on the approved presets, each with its own ladder, plus a family-wide overall rank kept by the launcher.
* Voice in the lobby (push-to-talk) and at the table (open mic, push-to-talk optional). Cameras start off. Video floats above each seat. Spectators get the board and chat only.
* Moderation: mute, block, report, and host kick (an Easy bot takes the seat).
