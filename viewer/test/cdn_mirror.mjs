// Test helper. CDN_MIRROR=<dir>: pages fetch CDN files (three.js, the Draco decoder, VRM) with curl and keep them in
// <dir>, for test machines where the browser cannot reach the CDN. Without CDN_MIRROR it changes nothing.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
const TYPES = { wasm: "application/wasm", json: "application/json" };
export function withMirror(browser) {
  const dir = process.env.CDN_MIRROR; if (!dir) return browser;
  mkdirSync(dir, { recursive: true });
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (...a) => {
    const p = await newPage(...a);
    await p.route(/^https:\/\/(cdn\.jsdelivr\.net|unpkg\.com|www\.gstatic\.com)\//, (r) => {
      const u = r.request().url(), f = `${dir}/${u.replace(/[^A-Za-z0-9._-]/g, "_")}`;
      try { if (!existsSync(f)) execFileSync("curl", ["-sfL", "-o", f, u]); } catch { return r.abort(); }
      r.fulfill({ body: readFileSync(f), headers: { "access-control-allow-origin": "*", "content-type": TYPES[u.split(".").pop()] || "application/javascript" } });
    });
    return p;
  };
  return browser;
}
