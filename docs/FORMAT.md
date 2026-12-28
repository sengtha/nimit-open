# Nimit building format (open, Apache-2.0)

A Nimit building is delivered as:
- **`<building>.glb`**: standard glTF 2.0 binary. Any 3D tool or engine can open it. Metres, Y up (glTF convention).
- **`<building>.json`**: the spec it was built from (re-build, customise, clone with the Nimit factory).

The GLB carries **markers** as node `extras` (three.js puts them in `object.userData`). They turn a 3D model into a
working venue: where people appear, where they sit, which surfaces are screens, what is clickable.

## Scene
`scene.extras.nimit_spec`: the spec (JSON string). Its `viewer` key: `{"spawn": [x, y, z], "look": [x, y, z], "eye": 1.6}`
in **Blender coordinates** (Z up); convert with `(x, y, z) → (x, z, -y)`.

## Node markers
| extra | on | meaning |
|---|---|---|
| `nimit_type`, `nimit_id`, `nimit_params` | every component root | what it is and how it was built |
| `nimit_spawn` | spawn point nodes | where people appear: role `student`, `teacher`, `member` (office), `couple` (wedding), `seller` (a mall shop's counter; its `nimit_seat` is the shop id), `staff` (a checkout lane), `visitor`, `observer`, `remote`, `guest`, `host`… The node's front is its local +Z in glTF (Blender -Y) |
| `nimit_seat`, `nimit_seated`, `nimit_eye` | spawn point nodes | seat label (`P1-3` = pod 1 seat 3; offices: `D2-5` desk pod 2 desk 5, `M-1` meeting room, `F-1` focus booth, `L-1` lounge, `K-1` kitchen; halls: `T3-7` table 3 seat 7, `Couple-1`), seated or standing, eye height (m) |
| `nimit_hotspot`, `nimit_label`, `nimit_target`, `nimit_radius` | hotspot nodes | action (`info`, `open_board`, `play_video`, `join_pod`, `open_url`, `teleport`), label, target node id or URL, trigger radius (m) |
| `nimit_screen`, `nimit_screen_size` | screen **mesh** nodes | screen id and [width, height] m. UVs are 0..1 and upright: an image or video fills it exactly |
| `nimit_overlay` | decoration nodes | screen id they decorate (a built-in slide's title, bars). Hide them while that screen shows live content |
| `nimit_device` | device roots | `camera`, `microphone`, `remote_wall`, `charging`, `vr`, `booth`, `fitting_room`, `checkout` (with `nimit_lane`, the lane number) |
| `nimit_product`, `nimit_product_size` | product slot nodes (empties) | a place for one product: slot id and [width, height] m. The node's origin is on the shelf or table top; its front is local +Z in glTF. Store slot ids: shelves `A1`…`A16` (shelf letter, then from the top left), tables `T1-1`, the bench under the brand wall `BW-1`, window podiums `W-1`, the counter `C-1`. Supermarket: aisle shelves `3E2-7` (aisle 3, east face, section 2, place 7), aisle ends `3S-1`, fridges `F4-9`, produce `P2-5`, deli `D-1` |
| `nimit_shop`, `nimit_shop_name` | shop unit roots (malls) | one tenant: shop id (`W1`… west side, `E1`… east side) and its name. Its slots are `<shop id>/<slot>`, e.g. `W1/A5`, `W1/T1-2`, `W1/W-1`. A unit with no tenant has an empty name |
| `nimit_product_goods` | stand-in goods meshes | the slot id they stand in for: hide them when the seller puts a product there |
| `nimit_shelf`, `nimit_slots` | product shelf roots | shelf letter and its number of slots |
| `nimit_pod`, `nimit_seats` | group-table roots | pod label and seat count |
| `nimit_table`, `nimit_seats` | banquet-table roots | table label and seat count |
| `nimit_lightmap`, `nimit_lightmap_scale`, `nimit_lightmap_uv`, `nimit_lightmap_exposure` | one empty node (optional) | baked lighting: image file next to the GLB (relative URL), brightness scale (texel × scale = light), UV set (1 = `TEXCOORD_1`), suggested exposure. Meshes with that UV set use it in place of live lights; others (glass, screens, lights) do not |

Rules: marker names never change meaning within `nimit-format/1`; new markers may be added. A building never contains
personal data, a server address or a brand.

## Deployment config (viewer side, per customer)
The open viewer reads `config.json` next to it; this is where a customer's brand and server go, not in the building:
```json
{
 "brand": {"name": "Sunrise Academy", "logo": "logo.png", "primary": "#2f6fdf", "background": "#0f1420", "lang": "en"},
 "strings": {"sit": "Sit down", "chat": "Messages"},
 "buildings": [{"id": "room_101", "title": "Room 101", "glb": "https://files.example.org/room_101.glb"}],
 "server": "auto"
}
```
`server`: `"auto"` = the same site at `/rt/<room>` (reference server), a base URL such as `wss://live.example.org/rt`
(the viewer adds `/<room>`), or `""` = solo (no live sharing). Brand keys: `name`, `tagline`, `logo`, `primary`,
`background`, `font`, `font_css`, `lang`, `powered_by` (`false` hides the "Building by Nimit" credit).
See [`viewer/README.md`](../viewer/README.md).

### Products (stores)
A building's entry can carry `products`: the seller's catalogue, inline or the URL of a JSON file on the seller's own
server. The building only has places; the seller decides what is on them and where Buy goes.
```json
{"id": "my_store", "title": "My shop", "glb": "store.glb", "products": "https://shop.example/nimit-products.json"}
```
```json
{
 "seller": "Lotus Crafts", "currency": "USD",
 "buy": "https://shop.example/item/{sku}",
 "ask": "", "try_on": "",
 "items": {
  "W-1": {"sku": "silk-01", "name": "Silk scarf", "price": 32, "image": "img/silk.jpg",
          "about": "Hand-woven silk, natural dyes.", "origin": "Takeo, Cambodia", "proof": "https://…"},
  "A5":  {"sku": "pepper-100", "name": "Black pepper", "price": 6.5, "image": "img/pepper.jpg", "buy": "https://…"}
 }
}
```
Keys of `items` are slot ids (`nimit_product`). A mall has many sellers: `shops` gives each tenant (`nimit_shop`) its
own catalogue, inline or the URL of that seller's file, whose item keys leave out the `<shop id>/` part:
```json
{"shops": {"W1": "https://moda.example/nimit.json", "W2": {"seller": "Brew", "buy": "https://…", "items": {"T1-1": {…}}}}}
``` Per item: `name`, `price` (number, formatted in `currency`, or a
string shown as is), `image` (relative to the catalogue), `about`, `origin`, `proof` (a page that proves the origin),
`seller`, `currency`, and the links `buy`, `ask` (the seller's own assistant or chat about this product), `try_on` (the
seller's try-on page). Catalogue-level `buy`, `ask`, `try_on` are templates for every item: `{sku}` and `{slot}` are
filled in. Links must be https (or the viewer's own site); the viewer opens them in a new tab.

The viewer takes no order and no payment and keeps nothing: Buy goes to the seller's web shop, social-media shop,
payment link or an order router that picks a local supplier for the buyer's country. Catalogue files and images on
another site need CORS (`Access-Control-Allow-Origin`): catalogues to load at all, images to show on the shelf (the card
shows them either way).
