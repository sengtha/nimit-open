# nimit-rt/1: live connection protocol (open, Apache-2.0)

How a viewer and a server share one live building: who is there, where they stand, who sits where, what each
screen shows, raised hands, chat. Any server that speaks this can host Nimit buildings; `server/` is a reference.

- Transport: **WebSocket**, JSON text messages, each with a type `t`. URL is the server's choice; the reference uses
  `wss://<host>/rt/<room>` (room = any name, e.g. a class code).
- Coordinates: **glTF/three.js** (metres, Y up), as the viewer sees the building. `yaw` in radians.
- Ids: seats are the building's seat labels (`nimit_seat`, e.g. `P2-3`); screens are `nimit_screen` ids (e.g. `display_main`).
- The server keeps state **in memory only**; when everyone leaves, the room is gone.

## Client → server
| `t` | fields | notes |
|---|---|---|
| `hello` | `v: 1`, `name`, `look?`, `key?`, `room_key?` | first message. `key` = host key → role `host`, else `guest`. `room_key` for private rooms. `look` = avatar `{s, h, c, t, b, vrm?}` (small whole numbers: skin, hair, hair colour, top, bottom; see viewer/avatar.js; `vrm` = optional https link to the person's own .vrm avatar, viewer/vrm.js). Servers keep only these fields |
| `pose` | `p: [x, y, z]`, `r: yaw` | position of the feet; send at most 10×/s, only when moving |
| `sit` | `seat` | take a free seat (error `seat_taken` otherwise) |
| `stand` | | leave your seat |
| `screen` | `id`, `src` (URL of an image or video, or `null` to clear) | host only (unless the server allows guests) |
| `call` | `url` (https link to the school's own video call, or `null` to clear) | host only. Kept in memory with the room |
| `hand` | `up: true/false` | raise / lower hand |
| `chat` | `text` (≤ 500 chars) | |

## Server → client
| `t` | fields | notes |
|---|---|---|
| `welcome` | `v: 1`, `you`, `role`, `peers: {id: {name, role, look, p, r, seat, hand}}`, `screens: {id: src}`, `call` (url or null) | after `hello` |
| `join` / `leave` | `id` (+ `name`, `role`, `look` on join) | |
| `poses` | `d: {id: [x, y, z, yaw]}` | batched, ≤ 10×/s, only those who moved |
| `sit` / `stand` | `id`, `seat` | |
| `screen` | `id`, `src`, `by` | |
| `call` | `url`, `by` | |
| `hand` | `id`, `up` | |
| `chat` | `id`, `name`, `text`, `at` (ms) | |
| `error` | `code`, `msg` | `bad_hello`, `room_key`, `room_full`, `seat_taken`, `not_host`, `too_fast` |

## Extending
Servers may add their own message types (prefix them, e.g. `x-quiz`); viewers ignore types they don't know.
Voice and video are not part of this protocol, and Nimit hosts no calls. The `call` message carries a link to the
school's own service (Google Meet, Zoom, Teams, Webex, Jitsi…), which viewers open in a new tab. Deeper integrations
(call video on a `nimit_screen`, spatial audio) connect to that same service with its own SDK and the school's account.
