// End-to-end: the virtual office (desk, meeting, booth, lounge and kitchen seats, two shared screens, hotspots,
// walking into the meeting room). Needs a nimit-rt/1 server, e.g. `npx wrangler dev` in server/.
//   node viewer/test/office.mjs [http://127.0.0.1:8787] [building id]
// standard_office* = the free office (no booths, one screen); any other id = the full office (add-ons).
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { withMirror } from "./cdn_mirror.mjs";
const BASE = process.argv[2] || "http://127.0.0.1:8787", BLD = process.argv[3] || "standard_office_baked";
const FULL = !BLD.startsWith("standard_office");
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const b = withMirror(await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "127.0.0.1,localhost" } : undefined, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--ignore-certificate-errors"] }));
const room = "office" + Date.now();
const open = async (name) => { const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  await p.addInitScript(() => { window.__test = true; }); p.on("pageerror", (e) => { console.log(name, "pageerror", e.message); fails++; });
  await p.goto(`${BASE}/?b=${BLD}&room=${room}&name=${name}`); await p.waitForFunction(() => window.__viewer && window.__viewer.net.you && window.__viewer.M.seats.size, null, { timeout: 90000 }); return p; };
const lead = await open("Lead");
const m = await lead.evaluate(() => { const M = window.__viewer.M; return { seats: [...M.seats.keys()], screens: [...M.screens.keys()], hotspots: M.hotspots.map((h) => h.label), role: window.__viewer.net.role, pos: window.__viewer.rig.position.toArray() }; });
const has = (p) => m.seats.filter((s) => s.startsWith(p)).length;
ok(has("D") === 24, `24 desk seats (${has("D")})`);
const NB = FULL ? 2 : 0;
ok(has("M-") === 8 && has("F-") === NB && has("L-") === 5 && has("K-") === 4, `meeting 8 · booths ${NB} · lounge 5 · kitchen 4 (${has("M-")} ${has("F-")} ${has("L-")} ${has("K-")})`);
ok(m.screens.includes("meeting_screen") && m.screens.includes("townhall_screen") === FULL, "screens: " + m.screens.join(", "));
ok(["Meeting room", "Kitchen · coffee", ...(FULL ? ["All-hands corner"] : [])].every((l) => m.hotspots.includes(l)), "hotspots: " + m.hotspots.join(", "));
ok(m.role === "host" && m.pos[0] < -8, `the first person is the host, in the lounge (x ${m.pos[0].toFixed(1)})`);
const dara = await open("Dara");
const first = FULL ? "F-1" : "D2-4";
await dara.evaluate((s) => { const v = window.__viewer; v.sit(v.M.seats.get(s)); }, first);
await lead.waitForTimeout(800);
ok(await lead.evaluate((s) => [...window.__viewer.net.peers.values()].some((p) => p.name === "Dara" && p.seat === s), first), `Dara sits at ${first} and the host sees it`);
// walk through the open meeting-room door (Blender (6.6, 1.4) → three (6.6, -1.4)), facing north
await dara.evaluate(() => { const v = window.__viewer; v.stand(); v.rig.position.set(6.6, 1.65, -1.4); v.face(0); });
await dara.keyboard.down("KeyW");   // software rendering is slow: walk until through, at most 20 s
await dara.waitForFunction(() => window.__viewer.rig.position.z < -3.4, null, { timeout: 20000 }).catch(() => {});
await dara.keyboard.up("KeyW");
const z = await dara.evaluate(() => window.__viewer.rig.position.z);
ok(z < -3.2 && z > -7, `walks into the meeting room through the glass door (Blender y ${(-z).toFixed(1)})`);
await dara.evaluate(() => { const v = window.__viewer; v.sit(v.M.seats.get("M-2")); });
await lead.waitForTimeout(800);
ok(await lead.evaluate(() => [...window.__viewer.net.peers.values()].some((p) => p.seat === "M-2")), "then sits at meeting seat M-2");
await dara.screenshot({ path: "out/office_meeting_seat.png" });
await lead.screenshot({ path: "out/office_host.png" });
await b.close(); console.log(fails ? `${fails} FAILED` : "ALL PASS"); process.exit(fails ? 1 : 0);
