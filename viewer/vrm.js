// VRM avatars (open source, Apache-2.0): bring your own avatar as a link to a .vrm file (the open 3D-avatar standard;
// free to make, e.g. in VRoid Studio). Nimit stores no avatar: each browser in the room loads the file straight from
// that link. Loaded only when someone uses one; three-vrm (MIT, pixiv) comes from the CDN like three.js.
// Same interface as avatar.js: { g, pose(dt, {speed, seated, hand}), height }, standing on its origin, facing -Z.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const LIB = "https://cdn.jsdelivr.net/npm/@pixiv/three-vrm@3.6.1/lib/three-vrm.module.min.js";
let lib = null;
const files = new Map();                     // url → Promise<ArrayBuffer>: one download per link, many people

export const okVrmUrl = (u) => typeof u === "string" && u.length <= 500 && /^https:\/\/[^\s]+$/i.test(u);

async function download(url, maxMB) {
  const res = await fetch(url, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer" });
  if (!res.ok) throw new Error(`VRM ${res.status}`);
  const max = maxMB * 1024 * 1024, len = Number(res.headers.get("content-length") || 0);
  if (len > max) throw new Error(`VRM too big (${(len / 1048576).toFixed(1)} MB)`);
  const reader = res.body.getReader(), parts = []; let got = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    got += value.length; if (got > max) { reader.cancel(); throw new Error("VRM too big"); }
    parts.push(value);
  }
  const buf = new Uint8Array(got); let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; }
  return buf.buffer;
}

/** Load a VRM avatar from `url` (https, CORS-enabled, ≤ maxMB). Rejects on any problem: keep the built-in avatar. */
export async function loadVrm(url, { maxMB = 20, env = {}, unlit = false } = {}) {
  if (!okVrmUrl(url)) throw new Error("VRM link must be https");
  lib ||= import(LIB);
  const { VRMLoaderPlugin, VRMUtils } = await lib;
  if (!files.has(url)) files.set(url, download(url, maxMB).catch((e) => { files.delete(url); throw e; }));
  const data = await files.get(url);
  const loader = new GLTFLoader(); loader.register((p) => new VRMLoaderPlugin(p));
  const gltf = await loader.parseAsync(data.slice(0), "");
  const vrm = gltf.userData.vrm; if (!vrm || !vrm.humanoid) throw new Error("not a VRM avatar");
  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.combineSkeletons?.(gltf.scene);
  VRMUtils.rotateVRM0(vrm);                                         // VRM 0.x and 1.0 both face +Z now
  // VRM's toon shader (MToon) needs live lights. Rooms with baked lighting switch those off: draw the avatar with its
  // own colours and no shading there (it suits the toon style), and drop the outline pass.
  const flat = (m) => {
    if (!m || m.isMeshBasicMaterial) return m;
    if (m.isOutline) return new THREE.MeshBasicMaterial({ visible: false });
    return new THREE.MeshBasicMaterial({ map: m.map || null, color: m.color ? m.color.clone() : 0xffffff, transparent: m.transparent,
      opacity: m.opacity ?? 1, alphaTest: m.alphaTest || 0, side: m.side, depthWrite: m.depthWrite });
  };
  vrm.scene.traverse((o) => {
    o.frustumCulled = false;
    if (!o.isMesh) return;
    if (unlit) o.material = Array.isArray(o.material) ? o.material.map(flat) : flat(o.material);
    else for (const m of [].concat(o.material)) if (m && "envMap" in m && env.envMap) { m.envMap = env.envMap; m.envMapIntensity = env.envMapIntensity ?? 1; }
  });
  const g = new THREE.Group(), turn = new THREE.Group();
  turn.rotation.y = Math.PI; turn.add(vrm.scene); g.add(turn);     // face -Z like the viewer's people

  const bone = (n) => vrm.humanoid.getNormalizedBoneNode(n);
  const B = Object.fromEntries(["hips", "leftUpperLeg", "rightUpperLeg", "leftLowerLeg", "rightLowerLeg", "leftUpperArm", "rightUpperArm",
    "leftLowerArm", "rightLowerArm", "spine"].map((n) => [n, bone(n)]));
  vrm.update(0); vrm.scene.updateMatrixWorld(true);
  const hipY = B.hips ? B.hips.getWorldPosition(new THREE.Vector3()).y : 0.9;
  const box = new THREE.Box3().setFromObject(vrm.scene), height = Math.max(1, box.max.y - box.min.y);
  const SEAT = 0.47;

  let phase = 0, sitK = 0, handK = 0;
  function pose(dt, st) {
    const k = Math.min(1, dt * 8);
    sitK += ((st.seated ? 1 : 0) - sitK) * k;
    handK += ((st.hand ? 1 : 0) - handK) * k;
    const walk = st.seated ? 0 : Math.min(1, st.speed / 1.4);
    phase += dt * (4 + st.speed * 3) * (walk > 0.05 ? 1 : 0);
    const swing = Math.sin(phase) * 0.5 * walk;
    turn.position.y = (SEAT - hipY) * sitK;                          // drop the hips onto the seat
    turn.position.z = -0.06 * sitK;
    const set = (b, x = 0, y = 0, z = 0) => b && b.rotation.set(x, y, z);
    // normalized VRM bones, model facing +Z: legs hang along -Y, arms point out along ±X (T-pose)
    set(B.leftUpperLeg, swing * (1 - sitK) - (Math.PI / 2) * sitK);
    set(B.rightUpperLeg, -swing * (1 - sitK) - (Math.PI / 2) * sitK);
    set(B.leftLowerLeg, Math.max(0, swing) * 0.6 * (1 - sitK) + (Math.PI / 2) * sitK);
    set(B.rightLowerLeg, Math.max(0, -swing) * 0.6 * (1 - sitK) + (Math.PI / 2) * sitK);
    set(B.leftUpperArm, -swing * 0.6, 0, -1.25);                     // arms down by the sides
    set(B.rightUpperArm, swing * 0.6 * (1 - handK), 0, 1.25 * (1 - handK) - 1.45 * handK);
    set(B.leftLowerArm, 0, -0.25 - 0.5 * sitK, 0);
    set(B.rightLowerArm, 0, (0.25 + 0.5 * sitK) * (1 - handK), 0);
    vrm.update(dt);
  }
  pose(0, { speed: 0, seated: false, hand: false });
  return { g, pose, height, vrm };
}
