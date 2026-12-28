# Nimit viewer (open source, Apache-2.0)

Walk into a Nimit building **together**: on a phone, a computer or a VR headset, from one link. Sit at a seat, see
each other, raise a hand, chat; the host puts slides or videos on the building's screens. **Your brand, your server,
your users' data**: Nimit never sees it.

Plain HTML + three.js (from the jsDelivr CDN, pinned), no build step. Host it anywhere static files go (Cloudflare,
Netlify, GitHub Pages, your school's server); the reference server in [`../server`](../server) serves it for you.

## Make it yours: `config.json`
```json
{
 "brand": {"name": "Sunrise Academy", "tagline": "Learn together, anywhere.", "logo": "logo.png",
           "primary": "#2f6fdf", "background": "#0f1420", "font": "Inter", "font_css": "https://…/inter.css",
           "lang": "en", "powered_by": true},
 "strings": {"sit": "Sit down", "chat": "Messages"},
 "buildings": [{"id": "room_101", "title": "Room 101", "subtitle": "24 students", "glb": "buildings/room_101.glb"}],
 "server": "auto"
}
```
- **Any language:** override any text in `strings` (all keys: the `S` object at the top of `viewer.js`). Text is drawn
  by the browser, so every script works: Khmer, Thai, Arabic, Chinese, Hindi…
- **call** (optional, site-wide or per building): a link to your own video call (Google Meet, Zoom, Teams, Webex,
  Jitsi…). A **Join** button opens it in a new tab. Hosts can also set it live (🖥 panel), or put `?call=https://…` in
  the room link. Nimit hosts no calls: the call runs on the service you already use.
- **avatars** (optional): `{"vrm": true, "vrm_max_mb": 20}`. People pick a built-in 3D avatar on the entry screen, or
  paste a link to their own **VRM** avatar (the open avatar standard; free to make, e.g. in VRoid Studio). The file is
  never uploaded to Nimit or your server: every browser in the room downloads it from that link (it must be https
  and allow CORS), so the site hosting it sees who loads it. Set `"vrm": false` to turn VRM links off on your site.
  People should only use avatars whose licence allows it.
- **buildings:** GLB files made by the Nimit factory (or any GLB with the markers in [docs/FORMAT.md](../docs/FORMAT.md)).
  A building is the same file for every customer; brand and server live here, not in it.
- **products** (stores, per building): the seller's catalogue, inline or a link to a JSON file on the seller's own
  server (format in [docs/FORMAT.md](../docs/FORMAT.md#products-stores)). Each product appears in its place on the
  shelves with a price tag; walk up and tap it (or press E) for a card with **Buy**, and optionally **Ask about it**
  and **Try on**, all links to the seller's own pages. The viewer takes no order or payment and keeps nothing. The free
  sample store: `buildings/standard_store.products.json` (made-up goods; Buy opens `checkout-demo.html`). In a mall,
  `"shops"` gives each shop unit its own seller's catalogue, so every tenant runs their own shelves.
- **Big buildings:** meshes that share a material are merged after loading (a supermarket's ~10,000 shelf and goods
  meshes become a few dozen draw calls), so they run on phones.
- **server:** `"auto"` (the reference server on the same site), `"wss://your-server/rt"` (your own server speaking
  [nimit-rt/1](../docs/PROTOCOL.md); the viewer adds `/<room>`), or `""` (solo: no live sharing).
- `powered_by: false` hides the "Building by Nimit" credit.

## Links
`/?b=<building id>&room=<room code>&name=<name>` opens a building directly. Hosts add `&key=<HOST_KEY>`; private rooms
`&room_key=<ROOM_KEY>` (see the server).

## Controls
- **Phone:** joystick walks, drag to look, tap the button that appears (Sit, Stand up, a hotspot, View a product), or tap a product.
- **Computer:** click to look (Esc frees the mouse), W A S D / arrows walk, Shift runs, E = the action.
- **VR headset:** ENTER VR; left stick walks, right stick turns, trigger = the action.

## Test
With the reference server running (`cd ../server && npx wrangler dev`):
```bash
node viewer/test/two_people.mjs http://127.0.0.1:8787 out/viewer_test path/to/slide.png
```
Two browsers join one room: roles, walking, seeing each other, seats (taken seats refused), a slide on the screens,
chat, raised hand, leaving. `node viewer/test/store.mjs http://127.0.0.1:8787` checks the store: product slots, the
catalogue, the product card and Buy. `CDN_MIRROR=<dir>` makes it fetch the CDN files with curl (for test machines whose
browser cannot reach the CDN).
