// Nimit avatars (open source, Apache-2.0): small 3D people built from shapes in the browser — nothing to download.
// A look is a few small numbers, shared through the room (docs/PROTOCOL.md, `look`); nobody stores it:
//   { s: skin, h: hair style, c: hair colour, t: top colour, b: bottom colour, vrm?: https link to your own .vrm (vrm.js) }
// The avatar stands on its origin, faces -Z (like the viewer's camera) and animates walking, sitting and a raised hand.
import * as THREE from "three";

export const SKIN = ["#f6d7c3", "#eac0a0", "#d9a27e", "#b97a56", "#8d5a3b", "#5e3b26"];
export const HAIR = ["short", "long", "bun", "curly", "scarf", "none"];
export const HAIR_COLOR = ["#1c1714", "#3b2a20", "#6b4a2f", "#a8743f", "#d9b26f", "#8a8a8a"];
export const TOP = ["#3a6ea5", "#c2453a", "#3f8f5f", "#e0a33a", "#7a4fa0", "#2f3b48", "#e9e6df", "#d0668a", "#2a9d9b", "#8c6a4a"];
export const BOTTOM = ["#28313b", "#3d4a5c", "#5a4636", "#7c7f86", "#1d1d1f"];
const MAX = { s: SKIN.length, h: HAIR.length, c: HAIR_COLOR.length, t: TOP.length, b: BOTTOM.length };

/** A valid look: keeps known fields in range, fills the rest from `seed` (a name) so people differ by default. */
export function cleanLook(look, seed = "") {
  let h = 2166136261;
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const out = {};
  for (const [k, n] of Object.entries(MAX)) {
    const v = look && Number.isInteger(look[k]) && look[k] >= 0 && look[k] < n ? look[k] : (h = Math.imul(h ^ 0x9e37, 2654435761) >>> 0) % n;
    out[k] = v;
  }
  if (look && typeof look.vrm === "string" && look.vrm.length <= 500 && /^https:\/\/[^\s]+$/i.test(look.vrm)) out.vrm = look.vrm;
  return out;
}
export function randomLook() {
  const out = {};
  for (const [k, n] of Object.entries(MAX)) out[k] = Math.floor(Math.random() * n);
  return out;
}

// shared geometry and materials: dozens of people in a room cost little
const G = {
  limb: new THREE.CapsuleGeometry(0.06, 0.34, 4, 10), arm: new THREE.CapsuleGeometry(0.045, 0.24, 4, 10),
  torso: new THREE.CapsuleGeometry(0.16, 0.3, 6, 14), hips: new THREE.CapsuleGeometry(0.13, 0.05, 6, 14),
  head: new THREE.SphereGeometry(0.115, 20, 16), neck: new THREE.CylinderGeometry(0.045, 0.05, 0.08, 10),
  hand: new THREE.SphereGeometry(0.045, 10, 8), shoe: new THREE.BoxGeometry(0.09, 0.06, 0.2),
  eye: new THREE.SphereGeometry(0.014, 8, 6),
  cap: new THREE.SphereGeometry(0.125, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
  back: new THREE.CapsuleGeometry(0.1, 0.16, 4, 12), bun: new THREE.SphereGeometry(0.06, 12, 10),
  curl: new THREE.IcosahedronGeometry(0.05, 0), scarf: new THREE.SphereGeometry(0.135, 20, 16, Math.PI * 1.5 + 0.75, Math.PI * 2 - 1.5, 0, Math.PI * 0.8),   // open at the face (-Z)
};
const mats = new Map();
function mat(color, extra = {}) {
  const key = [color, extra.envMap ? extra.envMap.uuid : "", extra.envMapIntensity ?? "", extra.roughness ?? "", extra.side ?? ""].join("|");
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...extra }));
  return mats.get(key);
}
const mesh = (geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); return o; };

const HIP_STAND = 0.9, HIP_SIT = 0.47;

/** Build an avatar. `env` = extra material settings (e.g. envMap for baked rooms). Returns { g, pose(dt, state) }. */
export function makeAvatar(look, env = {}) {
  const L = cleanLook(look);
  const skin = mat(SKIN[L.s], env), top = mat(TOP[L.t], env), bottom = mat(BOTTOM[L.b], env);
  const hairM = mat(HAIR_COLOR[L.c], { roughness: 0.9, ...env }), shoeM = mat("#202226", env), eyeM = mat("#111111", env);
  const g = new THREE.Group();
  const pelvis = new THREE.Group(); pelvis.position.y = HIP_STAND; g.add(pelvis);
  pelvis.add(mesh(G.hips, bottom, 0, 0.03, 0)); pelvis.children[0].scale.set(1.12, 1, 0.72);
  const chest = new THREE.Group(); chest.position.y = 0.08; pelvis.add(chest);
  chest.add(mesh(G.torso, top, 0, 0.24, 0));
  chest.children[0].scale.set(1.1, 1, 0.72);
  chest.add(mesh(G.neck, skin, 0, 0.53, 0));
  const head = new THREE.Group(); head.position.y = 0.66; chest.add(head);
  head.add(mesh(G.head, skin));
  head.add(mesh(G.eye, eyeM, -0.04, 0.015, -0.105), mesh(G.eye, eyeM, 0.04, 0.015, -0.105));   // which way they face
  const style = HAIR[L.h];
  if (style === "scarf") {
    head.add(mesh(G.scarf, mat(TOP[(L.t + 3) % TOP.length], { side: THREE.DoubleSide, ...env }), 0, 0.005, 0.01));
  } else if (style !== "none") {
    const cap = mesh(G.cap, hairM, 0, 0.005, 0.012); cap.rotation.x = 0.4; head.add(cap);   // forehead free, back covered
    if (style === "long") head.add(mesh(G.back, hairM, 0, -0.08, 0.07));
    if (style === "bun") head.add(mesh(G.bun, hairM, 0, 0.1, 0.1));
    if (style === "curly") for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2; head.add(mesh(G.curl, hairM, Math.cos(a) * 0.1, 0.06 + (i % 2) * 0.03, Math.sin(a) * 0.1 + 0.02));
    }
  }
  const limb = (x, y, upperGeo, lowerGeo, m, endGeo, endM, len) => {       // a joint chain: pivot → upper → pivot → lower
    const top = new THREE.Group(); top.position.set(x, y, 0);
    top.add(mesh(upperGeo, m, 0, -len / 2, 0));
    const mid = new THREE.Group(); mid.position.y = -len; top.add(mid);
    mid.add(mesh(lowerGeo, m, 0, -len / 2, 0));
    const end = mesh(endGeo, endM, 0, -len - 0.02, 0); mid.add(end);
    return { top, mid, end };
  };
  const legs = [-0.09, 0.09].map((x) => limb(x, 0, G.limb, G.limb, bottom, G.shoe, shoeM, 0.43));
  for (const l of legs) { l.end.position.set(0, -0.45, -0.04); pelvis.add(l.top); }
  const arms = [-0.22, 0.22].map((x) => limb(x, 0.44, G.arm, G.arm, top, G.hand, skin, 0.29));
  for (const a of arms) { a.end.material = skin; chest.add(a.top); a.top.rotation.z = Math.sign(a.top.position.x) * 0.08; }
  arms.forEach((a) => (a.mid.children[0].material = skin));   // forearms: short sleeves

  let phase = 0, sitK = 0, handK = 0;
  /** state: { speed (m/s), seated (bool), hand (bool) } */
  function pose(dt, st) {
    const k = Math.min(1, dt * 8);
    sitK += ((st.seated ? 1 : 0) - sitK) * k;
    handK += ((st.hand ? 1 : 0) - handK) * k;
    const walk = st.seated ? 0 : Math.min(1, st.speed / 1.4);
    phase += dt * (4 + st.speed * 3) * (walk > 0.05 ? 1 : 0);
    const swing = Math.sin(phase) * 0.55 * walk;
    pelvis.position.y = HIP_STAND + (HIP_SIT - HIP_STAND) * sitK + Math.abs(Math.cos(phase)) * 0.02 * walk;
    pelvis.position.z = 0.06 * sitK;                                  // sit back into the chair
    legs.forEach((l, i) => {
      const s = i ? -swing : swing;
      l.top.rotation.x = s * (1 - sitK) + (Math.PI / 2) * sitK;      // thighs forward when seated
      l.mid.rotation.x = -Math.max(0, -s) * 0.6 * (1 - sitK) - (Math.PI / 2) * sitK;
    });
    arms.forEach((a, i) => {
      const s = i ? swing : -swing;
      const up = i === 1 ? handK : 0;                                  // right arm raises the hand
      a.top.rotation.x = s * 0.7 * (1 - up) + (Math.PI * 0.95) * up - 0.25 * sitK * (1 - up);
      a.mid.rotation.x = -0.15 - 0.6 * sitK * (1 - up);
    });
  }
  pose(0, { speed: 0, seated: false, hand: false });
  return { g, pose, height: 1.75 };
}
