# Nimit open runtime

**Walk into a virtual building together, on a phone, a computer or a VR headset. Your brand, your server, your users' data.**

**Live demo:** https://nimit-demo.sengtha.workers.dev: open it in two windows (or send the link to a friend), type the
same room code, and walk in. The first person in a room is its host.

Nimit makes virtual buildings: classrooms, offices, stores, halls and more. This repository holds the open parts that make a
Nimit building usable by anyone, anywhere:

| | |
|---|---|
| [`viewer/`](viewer) | The viewer: plain HTML + three.js, no build step. People see each other, sit at seats, raise a hand, chat; the host shows images and videos on the building's screens. Branded by one `config.json` (name, logo, colours, any language). |
| [`server/`](server) | A reference live server: one Cloudflare Worker you deploy **into your own account**. One Durable Object per room, memory only: nothing is stored or logged. |
| [`docs/FORMAT.md`](docs/FORMAT.md) | The building format: a standard glTF file plus `nimit_*` markers (spawn points, seats, screens, hotspots). |
| [`docs/PROTOCOL.md`](docs/PROTOCOL.md) | `nimit-rt/1`: the small WebSocket protocol between viewer and server. Write your own server in any language. |

## Try it in 3 commands
```bash
cd server
```
```bash
npm install
```
```bash
npx wrangler dev
```
Open http://127.0.0.1:8787 in two browser windows, enter the same room code in both, and pick the sample classroom.
The first person in is the host (they get **Screens**).

## Deploy your own
1. Edit `viewer/config.json`: your name, logo, colours, language strings and buildings.
2. `cd server && npx wrangler deploy` (into your Cloudflare account), then add your domain in the Cloudflare dashboard.
3. Optional: `npx wrangler secret put HOST_KEY` (hosts join with `&key=…`) and `ROOM_KEY` (private rooms).

Details: [viewer/README.md](viewer/README.md), [server/README.md](server/README.md).

## Buildings
`viewer/buildings/standard_classroom.glb` and `standard_classroom_realistic.glb` (the same room with real wood,
oak and plaster textures, CC0 from Poly Haven) are samples, plus `standard_classroom_baked.glb` with baked daylight and soft shadows (a `nimit_lightmap`).
`standard_office_baked.glb` is a sample virtual office (baked too): 24 desk seats, a glass meeting room with a shared
screen, a lounge and a kitchen.
`standard_store_baked.glb` is a sample store: shelves, tables and window podiums with 238 product slots. The seller's
catalogue (`standard_store.products.json`, made-up goods) puts products in them; Buy opens the seller's own page
(here `checkout-demo.html`). The viewer takes no order or payment. Format: [docs/FORMAT.md](docs/FORMAT.md#products-stores).
Custom buildings (classrooms of any size and layout, offices,
halls, your branding, export to other platforms) are made by the Nimit building factory, a paid service. Any glTF
file with the markers in [docs/FORMAT.md](docs/FORMAT.md) works too.

## Video calls
Use the call service you already have: Google Meet, Zoom, Teams, Webex, Jitsi… Put its link in `viewer/config.json`
(`"call"`, for the whole site or one building), in the room link (`?call=https://…`), or let the host set it live.
A **Join** button opens it in a new tab. Nimit hosts no calls.

## Avatars
Pick a built-in 3D avatar (skin tone, hair, headscarf, colours) or bring your own **VRM** avatar as a link.
Avatars walk, sit and raise a hand. Nothing is uploaded: browsers load a VRM straight from its link.

## Privacy by design
The building contains no personal data, no server address and no brand. Live rooms run on **your** server and keep
nothing after everyone leaves. Nimit never sees your users.

## License
[Apache License 2.0](LICENSE).
