// Protocol test against a running server: npx wrangler dev (port 8787), then: node test/rt_test.mjs [ws://127.0.0.1:8787]
const BASE = process.argv[2] || "ws://127.0.0.1:8787";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (c, msg) => { console.log((c ? "PASS " : "FAIL ") + msg); if (!c) fails++; };

function client(room, hello) {
  const ws = new WebSocket(`${BASE}/rt/${room}`), got = [];
  const c = { ws, got, send: (m) => ws.send(JSON.stringify(m)), last: (t) => [...got].reverse().find((m) => m.t === t),
              all: (t) => got.filter((m) => m.t === t) };
  ws.onmessage = (e) => got.push(JSON.parse(e.data));
  c.ready = new Promise((res, rej) => { ws.onopen = () => { c.send({ t: "hello", v: 1, ...hello }); res(); }; ws.onerror = rej; });
  c.closed = new Promise((res) => (ws.onclose = (e) => res(e.code)));
  return c;
}
const room = "test" + Date.now();
const a = client(room, { name: "Teacher", key: process.env.HOST_KEY || "" }); await a.ready; await sleep(200);
const b = client(room, { name: "Dara", look: { s: 3, h: 4, c: 1, t: 7, b: 2, x: "<script>", t2: 999 } }); await b.ready; await sleep(200);
ok(a.last("welcome")?.role === "host", "first in (no HOST_KEY) is host");
ok(b.last("welcome")?.role === "guest" && Object.keys(b.last("welcome").peers).length === 1, "second is guest and sees the host");
ok(a.last("join")?.name === "Dara", "host sees Dara join");
ok(JSON.stringify(a.last("join")?.look) === JSON.stringify({ s: 3, h: 4, c: 1, t: 7, b: 2 }), "Dara's avatar look is shared (unknown fields dropped)");
{ const v = client(room, { name: "Vee", look: { s: 1, vrm: "https://example.org/me.vrm" } }); await v.ready;
  const x = client(room, { name: "Xan", look: { s: 1, vrm: "javascript:alert(1)" } }); await x.ready; await sleep(250);
  const j = a.all("join");
  ok(j.find((m) => m.name === "Vee")?.look?.vrm === "https://example.org/me.vrm", "a VRM link (https) is shared");
  ok(!j.find((m) => m.name === "Xan")?.look?.vrm, "a non-https VRM link is dropped");
  v.ws.close(); x.ws.close(); await sleep(250); }

b.send({ t: "pose", p: [1, 0, 2], r: 0.5 }); await sleep(300);
const pz = a.last("poses"); ok(pz && Object.values(pz.d)[0][0] === 1, "poses are batched to others");
ok(!b.last("poses"), "nobody gets their own pose back");

b.send({ t: "sit", seat: "P1-1" }); await sleep(150);
a.send({ t: "sit", seat: "P1-1" }); await sleep(150);
ok(a.last("sit")?.seat === "P1-1" && a.last("error")?.code === "seat_taken", "a taken seat is refused");

b.send({ t: "screen", id: "display_main", src: "https://example.org/slide.png" }); await sleep(150);
ok(b.last("error")?.code === "not_host", "guests can't change screens");
a.send({ t: "screen", id: "display_main", src: "https://example.org/slide.png" }); await sleep(150);
ok(b.last("screen")?.src === "https://example.org/slide.png", "host changes a screen for everyone");
a.send({ t: "screen", id: "display_main", src: "javascript:alert(1)" }); await sleep(150);
ok(a.last("error")?.code === "bad_src", "non-https screen sources are refused");

b.send({ t: "call", url: "https://meet.google.com/abc-defg-hij" }); await sleep(150);
ok(b.last("error")?.code === "not_host", "guests can't set the call link");
a.send({ t: "call", url: "http://zoom.us/j/1" }); await sleep(150);
ok(a.last("error")?.code === "bad_src", "non-https call links are refused");
a.send({ t: "call", url: "https://meet.google.com/abc-defg-hij" }); await sleep(150);
ok(b.last("call")?.url === "https://meet.google.com/abc-defg-hij", "host's call link reaches everyone");

b.send({ t: "hand", up: true }); b.send({ t: "chat", text: "Hello <b>teacher</b>\u0007" }); await sleep(150);
ok(a.last("hand")?.up === true, "raised hand reaches the host");
ok(a.last("chat")?.text === "Hello <b>teacher</b>" && a.last("chat")?.name === "Dara", "chat relayed (control chars stripped)");

const c = client(room, { name: "Late" }); await c.ready; await sleep(200);
const w = c.last("welcome");
ok(w.screens.display_main && Object.values(w.peers).some((p) => p.seat === "P1-1" && p.hand), "late joiner gets screens, seats, hands");
ok(Object.values(w.peers).some((p) => p.look && p.look.h === 4), "late joiner gets avatar looks");
ok(w.call === "https://meet.google.com/abc-defg-hij", "late joiner gets the call link");

for (let i = 0; i < 60; i++) b.send({ t: "pose", p: [i, 0, 0], r: 0 }); await sleep(150);
ok(b.last("error")?.code === "too_fast", "flooding is limited");

b.ws.close(); await sleep(200);
ok(a.last("leave"), "leaving is announced");
const bad = client(room + "x", {}); bad.ws.onopen = () => bad.send({ t: "pose" });
ok((await bad.closed) === 1008, "no hello → closed");
a.ws.close(); c.ws.close();
process.exit(fails ? 1 : 0);
