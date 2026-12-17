// Nimit reference server (Apache-2.0). nimit-rt/1 over WebSocket: docs/PROTOCOL.md.
// - /rt/<room>   live room (one Durable Object per room; memory only — nothing is stored or logged)
// - /b/<file>    building files from your R2 bucket (optional binding BUILDINGS)
// - /health      ok
// - anything else: the viewer (static files)
const NAME = /^[A-Za-z0-9_-]{1,64}$/;
const FILE = /^([a-z0-9_-]+\/){0,2}[a-z0-9_.-]+\.(glb|json|png|jpg|webp|hdr|mp4)$/;
const TYPES = { glb: "model/gltf-binary", json: "application/json", png: "image/png", jpg: "image/jpeg", webp: "image/webp", hdr: "image/vnd.radiance", mp4: "video/mp4" };

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === "/health") return Response.json({ ok: true, protocol: "nimit-rt/1" });
    if (url.pathname.startsWith("/rt/")) {
      const room = decodeURIComponent(url.pathname.slice(4));
      if (!NAME.test(room)) return new Response("bad room name", { status: 400 });
      if (req.headers.get("upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
      return env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(req);
    }
    if (url.pathname.startsWith("/b/")) {
      const name = url.pathname.slice(3);
      if (!env.BUILDINGS || !FILE.test(name) || name.includes("..")) return new Response("not found", { status: 404 });
      const obj = await env.BUILDINGS.get(name, { onlyIf: req.headers });
      if (!obj) return new Response("not found", { status: 404 });
      const h = new Headers(); obj.writeHttpMetadata(h);
      h.set("etag", obj.httpEtag); h.set("content-type", TYPES[name.split(".").pop()]);
      h.set("cache-control", "public, max-age=3600"); h.set("access-control-allow-origin", "*");
      return new Response("body" in obj ? obj.body : null, { status: "body" in obj ? 200 : 304, headers: h });
    }
    return env.ASSETS ? env.ASSETS.fetch(req) : new Response("not found", { status: 404 });
  },
};

const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, n);
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 1000) / 1000 : 0);

// An avatar look (viewer/avatar.js): a few small whole numbers and an optional https link to a VRM; nothing else.
function cleanLook(l) {
  if (!l || typeof l !== "object") return null;
  const out = {};
  for (const k of ["s", "h", "c", "t", "b"]) if (Number.isInteger(l[k]) && l[k] >= 0 && l[k] < 32) out[k] = l[k];
  if (typeof l.vrm === "string" && l.vrm.length <= 500 && /^https:\/\/[^\s<>"']+$/i.test(l.vrm)) out.vrm = l.vrm;   // a link only: never a file
  return Object.keys(out).length ? out : null;
}

export class Room {
  constructor(state, env) {
    this.env = env;
    this.peers = new Map();      // id -> {ws, name, role, p, r, seat, hand, last, n}
    this.screens = {};           // screen id -> src
    this.call = null;            // the host's video-call link (their own Meet / Zoom / Jitsi…); memory only
    this.moved = new Set();
    this.timer = null;
    this.next = 1;
  }

  async fetch(req) {
    const [client, server] = Object.values(new WebSocketPair());
    server.accept();
    let me = null;
    server.addEventListener("message", (e) => {
      let m;
      try { m = JSON.parse(typeof e.data === "string" ? e.data : ""); } catch { return; }
      if (!m || typeof m.t !== "string") return;
      if (!me) { me = this.hello(server, m); return; }
      this.handle(me, m);
    });
    const bye = () => { if (me) this.leave(me); me = null; };
    server.addEventListener("close", bye);
    server.addEventListener("error", bye);
    return new Response(null, { status: 101, webSocket: client });
  }

  send(ws, m) { try { ws.send(JSON.stringify(m)); } catch { /* closed */ } }
  all(m, except) { const s = JSON.stringify(m); for (const [id, p] of this.peers) if (id !== except) try { p.ws.send(s); } catch {} }
  err(ws, code, msg) { this.send(ws, { t: "error", code, msg }); }

  hello(ws, m) {
    if (m.t !== "hello" || m.v !== 1) { this.err(ws, "bad_hello", "send {t:'hello', v:1, name} first"); ws.close(1008, "bad_hello"); return null; }
    if (this.env.ROOM_KEY && m.room_key !== this.env.ROOM_KEY) { this.err(ws, "room_key", "this room is private"); ws.close(1008, "room_key"); return null; }
    if (this.peers.size >= Number(this.env.MAX_PEERS || 60)) { this.err(ws, "room_full", "the room is full"); ws.close(1008, "room_full"); return null; }
    const id = "u" + this.next++;
    const role = this.env.HOST_KEY && m.key === this.env.HOST_KEY ? "host" : (!this.env.HOST_KEY && this.peers.size === 0 ? "host" : "guest");
    const p = { ws, name: clean(m.name, 40) || "Guest " + id.slice(1), role, look: cleanLook(m.look), p: [0, 0, 0], r: 0, seat: null, hand: false, last: 0, n: 0 };
    const peers = {};
    for (const [pid, q] of this.peers) peers[pid] = { name: q.name, role: q.role, look: q.look, p: q.p, r: q.r, seat: q.seat, hand: q.hand };
    this.peers.set(id, p);
    this.send(ws, { t: "welcome", v: 1, you: id, role, peers, screens: this.screens, call: this.call });
    this.all({ t: "join", id, name: p.name, role, look: p.look }, id);
    return id;
  }

  handle(id, m) {
    const me = this.peers.get(id); if (!me) return;
    const now = Date.now();
    if (now - me.last > 1000) { me.last = now; me.n = 0; }
    if (++me.n > 40) { if (me.n === 41) this.err(me.ws, "too_fast", "slow down"); return; }   // 40 messages a second at most
    switch (m.t) {
      case "pose":
        if (!Array.isArray(m.p) || m.p.length !== 3) return;
        me.p = m.p.map(num); me.r = num(m.r); this.moved.add(id); this.tick(); return;
      case "sit": {
        const seat = clean(m.seat, 40); if (!seat) return;
        for (const [pid, q] of this.peers) if (q.seat === seat && pid !== id) return this.err(me.ws, "seat_taken", seat);
        me.seat = seat; this.all({ t: "sit", id, seat }); return;
      }
      case "stand":
        if (me.seat) { const seat = me.seat; me.seat = null; this.all({ t: "stand", id, seat }); } return;
      case "screen": {
        if (me.role !== "host" && this.env.GUESTS_CAN_SCREEN !== "true") return this.err(me.ws, "not_host", "only hosts change screens");
        const sid = clean(m.id, 64); if (!sid) return;
        const src = m.src ? clean(m.src, 2000) : null;
        if (src && !/^https:\/\//i.test(src) && !src.startsWith("/")) return this.err(me.ws, "bad_src", "use an https:// URL");
        if (src) this.screens[sid] = src; else delete this.screens[sid];
        this.all({ t: "screen", id: sid, src, by: id }); return;
      }
      case "call": {
        if (me.role !== "host") return this.err(me.ws, "not_host", "only hosts set the call link");
        const url = m.url ? clean(m.url, 2000) : null;
        if (url && !/^https:\/\/[^\s]+$/i.test(url)) return this.err(me.ws, "bad_src", "use an https:// URL");
        this.call = url; this.all({ t: "call", url, by: id }); return;
      }
      case "hand":
        me.hand = !!m.up; this.all({ t: "hand", id, up: me.hand }); return;
      case "chat": {
        const text = clean(m.text, 500); if (!text) return;
        this.all({ t: "chat", id, name: me.name, text, at: now }); return;
      }
    }
  }

  tick() {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.moved.size) return;
      const d = {};
      for (const id of this.moved) { const q = this.peers.get(id); if (q) d[id] = [...q.p, q.r]; }
      this.moved.clear();
      for (const [pid, q] of this.peers) {         // everyone gets the others' moves (not their own)
        const mine = d[pid]; if (mine) delete d[pid];
        if (Object.keys(d).length) this.send(q.ws, { t: "poses", d });
        if (mine) d[pid] = mine;
      }
    }, 100);
  }

  leave(id) {
    const me = this.peers.get(id); if (!me) return;
    this.peers.delete(id); this.moved.delete(id);
    this.all({ t: "leave", id });
    if (!this.peers.size) this.screens = {};       // empty room: nothing kept
  }
}
