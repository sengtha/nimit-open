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
| `nimit_spawn` | spawn point nodes | where people appear: role `student`, `teacher`, `member` (office), `couple` (wedding), `visitor`, `observer`, `remote`, `guest`, `host`… The node's front is its local +Z in glTF (Blender -Y) |
| `nimit_seat`, `nimit_seated`, `nimit_eye` | spawn point nodes | seat label (`P1-3` = pod 1 seat 3; offices: `D2-5` desk pod 2 desk 5, `M-1` meeting room, `F-1` focus booth, `L-1` lounge, `K-1` kitchen; halls: `T3-7` table 3 seat 7, `Couple-1`), seated or standing, eye height (m) |
| `nimit_hotspot`, `nimit_label`, `nimit_target`, `nimit_radius` | hotspot nodes | action (`info`, `open_board`, `play_video`, `join_pod`, `open_url`, `teleport`), label, target node id or URL, trigger radius (m) |
| `nimit_screen`, `nimit_screen_size` | screen **mesh** nodes | screen id and [width, height] m. UVs are 0..1 and upright: an image or video fills it exactly |
| `nimit_overlay` | decoration nodes | screen id they decorate (a built-in slide's title, bars). Hide them while that screen shows live content |
| `nimit_device` | device roots | `camera`, `microphone`, `remote_wall`, `charging`, `vr`, `booth` |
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
