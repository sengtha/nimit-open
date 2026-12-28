// End-to-end: someone brings their own VRM avatar (a link); the other person's browser loads it. Needs a nimit-rt/1
// server, e.g. `npx wrangler dev` in server/.   node viewer/test/vrm_avatar.mjs [http://127.0.0.1:8787] [vrm link]
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { withMirror } from "./cdn_mirror.mjs";
const BASE = process.argv[2] || "http://127.0.0.1:8787";
const VRM = process.argv[3] || "https://cdn.jsdelivr.net/gh/pixiv/three-vrm@v3.6.1/packages/three-vrm/examples/models/VRM1_Constraint_Twist_Sample.vrm";
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const b = withMirror(await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "127.0.0.1,localhost" } : undefined,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--ignore-certificate-errors"] }));
const room = "vrm" + Date.now();
const open = async (name, look) => { const p = await b.newPage({ viewport: { width: 960, height: 540 } });
  await p.addInitScript(([l]) => { window.__test = true; if (l) localStorage.setItem("nimit_look", JSON.stringify(l)); }, [look]);
  p.on("pageerror", (e) => { console.log(name, "pageerror", e.message); fails++; });
  await p.goto(`${BASE}/?b=standard_classroom&room=${room}&name=${name}`);
  await p.waitForFunction(() => window.__viewer && window.__viewer.net.you, null, { timeout: 90000 }); return p; };
const T = await open("Teacher", { s: 1, h: 0, c: 0, t: 5, b: 0 });
const V = await open("Mika", { s: 0, h: 1, c: 2, t: 1, b: 0, vrm: VRM });
await T.waitForFunction(() => [...window.__viewer.net.peers.values()].some((p) => p.av && p.av.vrm), null, { timeout: 120000 }).catch(() => {});
ok(await T.evaluate(() => [...window.__viewer.net.peers.values()].some((p) => p.look.vrm && p.av.vrm)), "the teacher sees Mika's VRM avatar");
await V.evaluate(() => window.__viewer.sit([...window.__viewer.M.seats.values()][0])); await T.waitForTimeout(1500);
ok(await T.evaluate(() => [...window.__viewer.net.peers.values()][0].seat !== null), "Mika (VRM) sits down");
const B2 = await open("Bad", { s: 2, h: 0, c: 0, t: 0, b: 0, vrm: "https://example.invalid/nope.vrm" });
await T.waitForTimeout(3000);
ok(await T.evaluate(() => { const p = [...window.__viewer.net.peers.values()].find((q) => q.name === "Bad"); return p && !p.av.vrm && typeof p.av.pose === "function"; }),
  "a broken VRM link keeps the built-in avatar");
await b.close(); console.log(fails ? `${fails} FAILED` : "ALL PASS"); process.exit(fails ? 1 : 0);
