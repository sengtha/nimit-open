// End-to-end: the store (product slots on shelves, tables and window podiums; the seller's catalogue fills them; the
// product card; Buy opens the seller's page in a new tab). Needs a nimit-rt/1 server, e.g. `npx wrangler dev` in server/.
//   node viewer/test/store.mjs [http://127.0.0.1:8787] [building id]
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { withMirror } from "./cdn_mirror.mjs";
const BASE = process.argv[2] || "http://127.0.0.1:8787", BLD = process.argv[3] || "standard_store_baked";
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const b = withMirror(await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "127.0.0.1,localhost" } : undefined, args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--ignore-certificate-errors"] }));
const room = "store" + Date.now();
const open = async (name) => { const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  await p.addInitScript(() => { window.__test = true; }); p.on("pageerror", (e) => { console.log(name, "pageerror", e.message); fails++; });
  await p.goto(`${BASE}/?b=${BLD}&room=${room}&name=${name}`);
  await p.waitForFunction(() => window.__viewer && window.__viewer.net.you && [...window.__viewer.M.products.values()].filter((s) => s.card).length > 10, null, { timeout: 90000 }); return p; };
const seller = await open("Seller");
const m = await seller.evaluate(() => { const v = window.__viewer, M = v.M, P = [...M.products.values()];
  let markers = 0; v.scene.traverse((o) => { if (o.userData.nimit_product) markers++; });
  const shown = (id) => (M.goods[id] || []).some((g) => g.visible);
  return { markers, slots: P.length, filled: P.filter((s) => s.card).length, ids: P.map((s) => s.id), role: v.net.role, pos: v.rig.position.toArray(),
           goodsHidden: !shown("T1-1"), goodsKept: shown("A1"), hotspots: M.hotspots.map((h) => h.label) }; });
ok(m.slots > 200 && ["W-1", "W-2", "T1-1", "T2-4", "BW-1", "N1", "A1", "C-1", "C1"].every((i) => m.ids.includes(i)), `${m.slots} product slots (window, tables, brand bench, shelves, counter)`);
ok(m.filled === 77 && m.markers === m.slots, `the seller's catalogue fills 77 of them (${m.filled}); slot ids are unique (${m.markers} markers)`);
ok(m.goodsHidden && m.goodsKept, "filled slots hide the stand-in goods; empty ones keep them");
ok(m.role === "host" && m.pos[0] > 4, `the seller is the host, behind the counter (x ${m.pos[0].toFixed(1)})`);
ok(m.hotspots.includes("Counter · ask the seller"), "counter hotspot");
const buyer = await open("Buyer");
ok(await buyer.evaluate(() => window.__viewer.rig.position.z) > 3.5, "the buyer arrives at the door");
// stand 1 m in front of table 1 (Blender (-1.7, 0.4)) facing north, eyes level: the action offers its product
await buyer.evaluate(() => { const v = window.__viewer; v.rig.position.set(-1.9, 1.6, 0.6); v.face(0, 0); });
await buyer.waitForFunction(() => document.getElementById("act").textContent.startsWith("View"), null, { timeout: 15000 }).catch(() => {});
const act = await buyer.evaluate(() => { const p = window.__viewer.lookedAtProduct(); return { id: p && p.id, btn: document.getElementById("act").textContent }; });
ok(act.id && act.id.startsWith("T1-") && act.btn.startsWith("View · "), `facing the table offers "${act.btn}" (${act.id})`);
await buyer.keyboard.press("KeyE");
const card = await buyer.evaluate(() => ({ shown: document.getElementById("p-product").style.display, name: document.getElementById("pd-name").textContent,
  price: document.getElementById("pd-price").textContent, origin: document.getElementById("pd-origin").textContent, buy: !document.getElementById("pd-buy").hidden,
  noAsk: document.getElementById("pd-ask").hidden && document.getElementById("pd-try").hidden && document.getElementById("pd-proof").hidden }));
ok(card.shown === "flex" && card.name && /\$/.test(card.price) && card.origin.startsWith("Made in") && card.buy && card.noAsk, `product card: ${card.name} ${card.price} · ${card.origin}`);
await buyer.screenshot({ path: "out/store_card.png" });
const [tab] = await Promise.all([buyer.context().waitForEvent("page"), buyer.click("#pd-buy")]);
await tab.waitForLoadState();
ok(/checkout-demo(\.html)?\?item=[a-z_]+&slot=T1-/.test(tab.url()), "Buy opens the seller's page in a new tab: " + tab.url().replace(BASE, ""));
await tab.close(); await buyer.click("#pd-close");
// the window podium from inside the shop, looking south at it
await buyer.evaluate(() => { const v = window.__viewer; v.rig.position.set(-3.6, 1.6, 3.2); v.face(Math.PI, -0.2); });
await buyer.waitForTimeout(500);
ok(await buyer.evaluate(() => window.__viewer.lookedAtProduct()?.id) === "W-1", "the window podium's hero product");
await buyer.evaluate(() => { const v = window.__viewer; v.rig.position.set(0, 1.6, 2.6); v.face(0, -0.05); });
await buyer.waitForTimeout(1500); await buyer.screenshot({ path: "out/store_view.png" });
await b.close(); console.log(fails ? `${fails} FAILED` : "ALL PASS"); process.exit(fails ? 1 : 0);
