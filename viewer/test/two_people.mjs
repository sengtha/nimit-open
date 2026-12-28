// End-to-end: two browsers in one room through a nimit-rt/1 server (e.g. `npx wrangler dev` in server/).
//   node viewer/test/two_people.mjs [http://127.0.0.1:8787] [out_dir] [slide.png]
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");   // the preinstalled (global) Playwright
import { withMirror } from "./cdn_mirror.mjs";
import fs from "node:fs";
const BASE = process.argv[2] || "http://127.0.0.1:8787", OUT = process.argv[3] || "out/viewer_test", SLIDE = process.argv[4];
fs.mkdirSync(OUT, { recursive: true });
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = withMirror(await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] }));
const room = "e2e" + Date.now();
async function person(name) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  page.on("pageerror", (e) => { console.log(`[${name}] pageerror`, e.message); fails++; });
  await page.addInitScript((n) => { window.__test = true; if (n === "Dara") localStorage.setItem("nimit_look", JSON.stringify({ s: 4, h: 4, c: 0, t: 2, b: 1 })); }, name);
  if (SLIDE) await page.route("**/test-slide.png", (r) => r.fulfill({ body: fs.readFileSync(SLIDE), contentType: "image/png" }));
  await page.goto(`${BASE}/?b=standard_classroom&room=${room}&name=${name}`);
  await page.waitForFunction(() => window.__viewer && window.__viewer.net.you, null, { timeout: 60000 });
  return page;
}
const A = await person("Teacher");
const Bp = await person("Dara");
await sleep(800);
const st = (p) => p.evaluate(() => { const v = window.__viewer; return { role: v.net.role, peers: [...v.net.peers.values()].map((x) => ({ name: x.name, seat: x.seat, p: x.g.position.toArray() })),
  seats: v.M.seats.size, screens: v.M.screens.size, hotspots: v.M.hotspots.length, spawns: v.M.spawns.length, pos: v.rig.position.toArray() }; });
let a = await st(A), b = await st(Bp);
ok(a.role === "host" && b.role === "guest", `roles: ${a.role} / ${b.role}`);
ok(a.seats >= 24 && a.screens >= 20 && a.hotspots >= 1, `markers: ${a.seats} seats, ${a.screens} screens, ${a.hotspots} hotspots, ${a.spawns} spawns`);
ok(a.peers.length === 1 && a.peers[0].name === "Dara", "host sees Dara");
ok(a.pos[1] > 1.4 && a.pos[1] < 1.8, `host stands at eye height (y=${a.pos[1].toFixed(2)})`);

// Dara walks forward 2 s with W
await Bp.keyboard.down("KeyW"); await sleep(2000); await Bp.keyboard.up("KeyW"); await sleep(600);
const b2 = await st(Bp); a = await st(A);
const walked = Math.hypot(b2.pos[0] - b.pos[0], b2.pos[2] - b.pos[2]);
ok(walked > 1, `Dara walked ${walked.toFixed(2)} m`);
const seen = a.peers[0].p;
ok(Math.hypot(seen[0] - b2.pos[0], seen[2] - b2.pos[2]) < 0.3, "host sees Dara where she is");

// Dara sits at a free seat
await Bp.evaluate(() => { const v = window.__viewer; v.sit(v.M.seats.get("P1-1") || [...v.M.seats.values()][0]); });
await sleep(700); a = await st(A);
ok(a.peers[0].seat, `host sees Dara seated at ${a.peers[0].seat}`);
// host tries the same seat → refused, Dara keeps it
await A.evaluate((s) => window.__viewer.sit(window.__viewer.M.seats.get(s)), a.peers[0].seat); await sleep(700);
ok(!(await A.evaluate(() => window.__viewer.seated)), "a taken seat is refused for the host");

// host shows a slide on all big screens
if (SLIDE) {
  await A.evaluate(() => { document.getElementById("scr").value = "*"; window.__viewer.setScreens("/test-slide.png"); }); await sleep(1500);
  const shown = await Bp.evaluate(() => Object.values(window.__viewer.net.screens).filter(Boolean).length);
  ok(shown >= 1, `guest receives ${shown} screen(s)`);
  // Dara looks at the front display from her seat
  await Bp.evaluate(() => { const v = window.__viewer; const s = v.M.screens.get("display_main"); const p = s.meshes[0].getWorldPosition(new v.rig.position.constructor());
    v.rig.rotation.y = Math.atan2(-(p.x - v.rig.position.x), -(p.z - v.rig.position.z)); v.camera.rotation.x = 0.05; });
  await sleep(1200);
  await Bp.screenshot({ path: `${OUT}/guest_seated_slide.png` });
}
// chat + hand
await Bp.keyboard.press("Escape");
await Bp.click("#b-hand"); await Bp.click("#b-chat"); await Bp.fill("#say", "Hello teacher"); await Bp.press("#say", "Enter"); await sleep(700);
const chat = await A.evaluate(() => document.getElementById("log").textContent);
ok(chat.includes("Dara: Hello teacher"), "chat reaches the host");
ok(await A.evaluate(() => [...window.__viewer.net.peers.values()][0].hand), "raised hand reaches the host");
ok(await A.evaluate(() => { const p = [...window.__viewer.net.peers.values()][0]; return p.look.h === 4 && p.look.s === 4 && p.av.g.children.length === 3 && typeof p.av.pose === "function"; }), "host sees Dara's chosen avatar (headscarf, skin 4)");
// host goes back to the front and turns toward Dara
await A.evaluate(() => { const v = window.__viewer; const t = v.M.spawns.find((s) => s.role === "teacher"); v.rig.position.set(t.pos.x - 1.2, 1.6, t.pos.z - 0.9); const d = [...v.net.peers.values()][0].g.position;
  v.rig.rotation.y = Math.atan2(-(d.x - v.rig.position.x), -(d.z - v.rig.position.z)); v.camera.rotation.x = -0.12; });
await sleep(1000);
await A.screenshot({ path: `${OUT}/host_view.png` });
await Bp.close(); await sleep(800);
// typing a room code before the page has finished loading must not be lost
const C = await browser.newPage(); await C.goto(`${BASE}/`); await C.fill("#room", room + "typed"); await C.fill("#name", "Early");
await C.waitForFunction(() => window.__viewer, null, { timeout: 60000 }); await C.click(".bld");
await C.waitForFunction(() => window.__viewer.net.you, null, { timeout: 60000 });
ok((await C.evaluate(() => window.__viewer.net.room)) === room + "typed", "a room code typed during loading is kept");
await C.close();
ok((await st(A)).peers.length === 0, "Dara leaving is seen");
await browser.close();
process.exit(fails ? 1 : 0);
