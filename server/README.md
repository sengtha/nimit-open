# Nimit reference server (open source, Apache-2.0)

One Cloudflare Worker that you deploy **into your own Cloudflare account**:
- serves the branded viewer (`../viewer`),
- runs live rooms at `/rt/<room>` with the [nimit-rt/1](../docs/PROTOCOL.md) protocol: one Durable Object per room,
  **memory only**: nothing is stored or logged; when everyone leaves, the room is gone,
- optionally serves your building files from your own R2 bucket at `/b/<file>`.

Your users connect to your server. Nimit (the building factory) never sees them.

## Deploy
```bash
cd server
```
```bash
npm install
```
```bash
npx wrangler deploy
```
Then open the `*.workers.dev` link it prints, or add your own domain in the Cloudflare dashboard (Worker → Settings →
Domains & Routes). Edit `../viewer/config.json` first for your brand and buildings.

Optional secrets:
```bash
npx wrangler secret put HOST_KEY
```
People who join with `&key=<HOST_KEY>` are **hosts** (teacher, organiser): they control the screens. Without a
HOST_KEY, the first person in a room is its host (handy for trying out).
```bash
npx wrangler secret put ROOM_KEY
```
If set, everyone needs `&room_key=<ROOM_KEY>` to join.

Settings in `wrangler.toml`: `MAX_PEERS` (default 60 per room), `GUESTS_CAN_SCREEN` (default false).

**Cost:** Workers and Durable Objects bill by requests and active time, and are free or a few cents per class-hour at
classroom scale; check Cloudflare's current pricing for your plan.

## Bring your own server instead
Anything that speaks nimit-rt/1 over WebSocket works (Node, Go, Python, Elixir…), e.g. to plug in your own accounts
and storage. Point the viewer's `config.json` `"server"` at it. Voice and video: connect a media service (Cloudflare
Realtime, LiveKit, Jitsi) and show it on a building's screen.

## Test
```bash
npx wrangler dev
```
```bash
node test/rt_test.mjs ws://127.0.0.1:8787
```
