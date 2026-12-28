// Nimit viewer (open source, Apache-2.0) — walk into a Nimit building on a phone, a computer or a VR headset, together.
//   computer: click to look (mouse lock), W A S D / arrows walk, Shift runs, E = the action button (sit, stand, hotspot)
//   phone:    joystick walks, drag elsewhere looks, tap the action button
//   VR:       ENTER VR; left stick walks, right stick snap-turns, trigger = the action
// Reads the building's markers (docs/FORMAT.md), talks nimit-rt/1 to a server (docs/PROTOCOL.md), branded by config.json.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { VRButton } from "three/addons/webxr/VRButton.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { makeAvatar, cleanLook, randomLook, SKIN, HAIR, HAIR_COLOR, TOP } from "./avatar.js";

const $ = (id) => document.getElementById(id);
const MOBILE = matchMedia("(pointer: coarse)").matches;
const LITE = MOBILE || /OculusBrowser|Quest|Pico|Wolvic/i.test(navigator.userAgent);
const b2t = ([x, y, z]) => new THREE.Vector3(x, z, -y);             // Blender (z up) → glTF/three (y up)

// ---------------------------------------------------------------- config + strings (branding)
const CFG = await (await fetch("./config.json", { cache: "no-cache" })).json();
const S = Object.assign({
  your_name: "Your name", room_code: "Room code", chat: "Chat", people: "People", screens: "Screens", leave: "Leave",
  show: "Show", clear: "Clear", loading: "Loading…", sit: "Sit", stand: "Stand up", solo: "On your own", online: "Live",
  offline: "Reconnecting…", say: "Say something…", all_screens: "All screens", you: "you", host: "host", joined: "joined",
  left: "left", seat_taken: "That seat is taken", not_host: "Only the host can change screens", room_full: "The room is full",
  room_key: "This room is private", hand_up: "raised a hand", join: "Join", call: "call", call_link: "Call link", set: "Set",
  your_look: "Your look", hair_short: "Short hair", hair_long: "Long hair", hair_bun: "Bun", hair_curly: "Curly",
  hair_scarf: "Headscarf", hair_none: "No hair", random: "Random", vrm_link: "Your VRM avatar (optional): https://…/me.vrm",
  vrm_loading: "Loading your VRM…", vrm_ok: "VRM avatar ready", vrm_failed: "Could not load that VRM, using the avatar above",
  call_set: "Call link updated", call_removed: "Call link removed", bad_call: "Use an https:// call link",
  help_pc: "Click to look · W A S D to walk · E to act", help_phone: "Joystick to walk · drag to look",
  view: "View", buy: "Buy", ask: "Ask about it", try_on: "Try on", close: "Close", no_checkout: "No checkout link (demo shop)",
  made_in: "Made in", proof: "Proof of origin", sold_by: "Sold by", buy_note: "You pay the seller on their own page. Nimit never sees the order.",
}, CFG.strings || {});
const B = CFG.brand || {};
document.documentElement.lang = B.lang || "en";
document.title = B.name || "Nimit";
const css = document.documentElement.style;
if (B.primary) css.setProperty("--primary", B.primary);
if (B.background) css.setProperty("--bg", B.background);
if (B.font) css.setProperty("--font", `${B.font}, system-ui, sans-serif`);
if (B.font_css) document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: B.font_css }));
$("brand").textContent = B.name || "Nimit";
$("tagline").textContent = B.tagline || "";
if (B.logo) { for (const id of ["logo", "hlogo"]) { $(id).src = B.logo; $(id).hidden = false; } }
if (B.powered_by !== false) $("powered").innerHTML = 'Building by <a href="https://github.com/sengtha/nimit-open" target="_blank" rel="noopener">Nimit</a>';
for (const el of document.querySelectorAll("[data-s]")) el.textContent = S[el.dataset.s] ?? el.textContent;
$("say").placeholder = S.say;
for (const [id, k] of [["b-screens", "screens"], ["b-leave", "leave"], ["b-hand", "hand_up"]]) { $(id).title = S[k]; $(id).setAttribute("aria-label", S[k]); }

// ---------------------------------------------------------------- renderer + scene
const renderer = new THREE.WebGLRenderer({ antialias: !MOBILE, powerPreference: "high-performance", preserveDrawingBuffer: !!window.__test });
renderer.setPixelRatio(Math.min(devicePixelRatio, LITE ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.xr.enabled = true;
document.body.appendChild(renderer.domElement);
const vrButton = VRButton.createButton(renderer); document.body.appendChild(vrButton);
const VR = navigator.xr ? await navigator.xr.isSessionSupported("immersive-vr").catch(() => false) : false;
const showVR = (on) => { vrButton.style.display = on && VR ? "" : "none"; }; showVR(false);
new MutationObserver(() => { if (!VR && vrButton.style.display !== "none") vrButton.style.display = "none"; }).observe(vrButton, { attributes: true });

const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
const hemi = new THREE.HemisphereLight(0xffffff, 0x6b6258, 1.1); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff3e0, 1.2); sun.position.set(6, 12, 4); scene.add(sun);
let baked = false;     // the building brings its own lighting (a nimit_lightmap): live lights only for people
const litByEnv = () => (baked ? { envMap: scene.environment, envMapIntensity: 1.4 } : {});

// Baked lighting (docs/FORMAT.md, nimit_lightmap): one image of the light falling on every surface, read with the
// second UV set. Real-time lights then only light the avatars; the room keeps a little reflection from the sky.
function setBaked(mk) {
  baked = !!mk;
  hemi.intensity = baked ? 0 : 1.1; sun.intensity = baked ? 0 : 1.2; scene.environmentIntensity = baked ? 0.18 : 0.55;
  renderer.toneMapping = baked ? THREE.AgXToneMapping : THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = baked ? (mk.nimit_lightmap_exposure ?? 0.8) : 1;
}
async function applyLightmap(root, glbUrl) {
  let mk = null; root.traverse((o) => { if (!mk && o.userData && o.userData.nimit_lightmap) mk = o.userData; });
  setBaked(mk);
  if (!baked) return;
  const tex = await new THREE.TextureLoader().loadAsync(new URL(mk.nimit_lightmap, new URL(glbUrl, location.href)).href);
  tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.channel = mk.nimit_lightmap_uv ?? 1;
  const gain = Math.PI * (mk.nimit_lightmap_scale || 1), done = new Map(), envDone = new Map();
  const lit = (m) => {
    if (!m || !m.isMeshStandardMaterial) return m;
    if (!done.has(m)) { const c = m.clone(); c.lightMap = tex; c.lightMapIntensity = gain; done.set(m, c); }
    return done.get(m);
  };
  const envLit = (m) => {                    // glass, blinds… (no lightmap): lit by the sky like the avatars
    if (!m || !m.isMeshStandardMaterial) return m;
    if (!envDone.has(m)) { const c = m.clone(); Object.assign(c, litByEnv()); envDone.set(m, c); }
    return envDone.get(m);
  };
  root.traverse((o) => {
    if (!o.isMesh) return;
    const f = o.geometry.attributes.uv1 ? lit : envLit;
    o.material = Array.isArray(o.material) ? o.material.map(f) : f(o.material);
  });
}
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 500);
const rig = new THREE.Group(); rig.add(camera); scene.add(rig);
addEventListener("resize", () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

const loader = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath("https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/"));

// ---------------------------------------------------------------- state
let bld = null, world = null, solids = [], yaw = 0, pitch = 0, eye = 1.6, seated = null, call = null;
const M = { spawns: [], seats: new Map(), screens: new Map(), hotspots: [], overlays: {}, products: new Map(), goods: {} };   // markers found in the building
const keys = new Set(), joy = { x: 0, y: 0 };
const net = { ws: null, you: null, role: "guest", room: "", peers: new Map(), screens: {}, tries: 0, solo: true, lastSent: null };

// ---------------------------------------------------------------- menu
const params = new URLSearchParams(location.search);
// don't overwrite what someone typed while the page was still loading
if (!$("name").value) $("name").value = params.get("name") || localStorage.getItem("nimit_name") || "";

// ---------------------------------------------------------------- your look (kept in this browser only)
const VRM_ON = (CFG.avatars || {}).vrm !== false, VRM_MB = (CFG.avatars || {}).vrm_max_mb || 20;
const vrmLib = () => import("./vrm.js");
let myLook = (() => { try { return cleanLook(JSON.parse(localStorage.getItem("nimit_look")), Math.random()); } catch { return randomLook(); } })();
const lookR = new THREE.WebGLRenderer({ canvas: $("lookcv"), antialias: true, alpha: true });
lookR.outputColorSpace = THREE.SRGBColorSpace; lookR.toneMapping = THREE.ACESFilmicToneMapping;
const lookS = new THREE.Scene(), lookC = new THREE.PerspectiveCamera(24, 156 / 236, 0.1, 20);
lookC.position.set(0.9, 1.25, -4.2); lookC.lookAt(0, 0.92, 0);
lookS.add(new THREE.HemisphereLight(0xffffff, 0x6b6258, 1.3)); const lookD = new THREE.DirectionalLight(0xffffff, 1.6); lookD.position.set(2, 4, -4); lookS.add(lookD);
let lookAv = null;
let lookTry = 0;
function setLook(L) {
  myLook = cleanLook(L); localStorage.setItem("nimit_look", JSON.stringify(myLook));
  const show = (av) => { if (lookAv) lookS.remove(lookAv.g); lookAv = av; av.g.rotation.y = 0.35; lookS.add(av.g); lookR.render(lookS, lookC); };
  show(makeAvatar(myLook));
  const n = ++lookTry;
  if (VRM_ON && myLook.vrm) {
    $("lk-msg").textContent = S.vrm_loading;
    vrmLib().then((m) => m.loadVrm(myLook.vrm, { maxMB: VRM_MB })).then((av) => { if (n !== lookTry) return;
      const s = 1.75 / av.height; av.g.scale.setScalar(Math.min(1, s)); show(av); $("lk-msg").textContent = S.vrm_ok; })
      .catch((e) => { if (n === lookTry) $("lk-msg").textContent = `${S.vrm_failed} (${e.message})`; });
  } else $("lk-msg").textContent = "";
  for (const [k, box] of [["s", "lk-s"], ["c", "lk-c"], ["t", "lk-t"]]) [...$(box).children].forEach((b, i) => b.classList.toggle("on", i === myLook[k]));
  $("lk-h").value = myLook.h;
}
for (const [k, box, colors] of [["s", "lk-s", SKIN], ["c", "lk-c", HAIR_COLOR], ["t", "lk-t", TOP]])
  colors.forEach((c, i) => { const b = document.createElement("button"); b.style.background = c; b.setAttribute("aria-label", `${k}${i}`);
    b.onclick = () => setLook({ ...myLook, [k]: i }); $(box).appendChild(b); });
HAIR.forEach((h, i) => { const o = document.createElement("option"); o.value = i; o.textContent = S["hair_" + h] || h; $("lk-h").appendChild(o); });
$("lk-h").onchange = () => setLook({ ...myLook, h: Number($("lk-h").value) });
$("lk-r").onclick = () => setLook({ ...randomLook(), vrm: myLook.vrm }); $("lk-r").title = S.random;
$("lk-v").placeholder = S.vrm_link; $("lk-v").value = myLook.vrm || ""; $("lk-v").closest(".sw").style.display = VRM_ON ? "" : "none";
$("lk-v").onchange = () => { const v = $("lk-v").value.trim(); setLook({ ...myLook, vrm: v || undefined });
  if (v && !myLook.vrm) $("lk-msg").textContent = S.vrm_failed + " (https)"; };
$("look").title = S.your_look;
setLook(myLook);
if (!$("room").value) $("room").value = params.get("room") || "";
for (const b of CFG.buildings || []) {
  const el = document.createElement("button"); el.className = "bld";
  const t = document.createElement("b"); t.textContent = b.title || b.id;
  const s = document.createElement("span"); s.textContent = b.subtitle || "";
  el.append(t, s); el.onclick = () => enter(b); $("blds").appendChild(el);
}
if (params.get("b")) { const b = (CFG.buildings || []).find((x) => x.id === params.get("b")); if (b) enter(b); }

async function enter(b) {
  bld = b; localStorage.setItem("nimit_name", $("name").value.trim());
  setCall(params.get("call") || b.call || CFG.call || null);
  net.room = ($("room").value.trim() || b.id).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64) || b.id;
  $("menu").style.display = "none"; $("load").style.display = "flex";
  const gltf = await loader.loadAsync(b.glb, (e) => { if (e.total) $("pct").textContent = Math.round((100 * e.loaded) / e.total) + "%"; });
  world = gltf.scene; world.updateMatrixWorld(true);
  await applyLightmap(world, b.glb).catch((e) => { console.warn("lightmap", e); setBaked(null); });
  scene.add(world);
  readMarkers(world);
  const w = world;
  loadProducts(b).catch((e) => console.warn("products", e)).finally(() => { if (world === w) batchStatic(w); });
  const spec = (() => { try { const s = world.userData.nimit_spec; return typeof s === "string" ? JSON.parse(s) : s || {}; } catch { return {}; } })();
  const v = spec.viewer || {};
  eye = v.eye || 1.6; viewSpawn = v;
  const sky = spec.lighting && spec.lighting.world;                    // windows and skylights show the building's sky
  scene.background = typeof sky === "string" && /^#[0-9a-f]{6}$/i.test(sky) ? new THREE.Color(sky) : null;
  placeAtSpawn("guest");                                              // until the server says who we are
  $("title").textContent = b.title || b.id; $("hud").style.display = "flex"; $("load").style.display = "none";
  $("help").style.display = "block"; $("help").textContent = MOBILE ? S.help_phone : S.help_pc;
  $("joy").style.display = MOBILE ? "block" : "none"; showVR(true);
  history.replaceState(null, "", `?b=${encodeURIComponent(b.id)}&room=${encodeURIComponent(net.room)}`);
  connect();
}

let viewSpawn = {};
function placeAtSpawn(role) {
  // the host gets a teacher/host spawn; guests a visitor/guest/observer spawn; else the building's viewer spawn
  const pick = (roles) => M.spawns.find((s) => roles.includes(s.role) && !s.seated);
  const sp = pick(role === "host" ? ["teacher", "host"] : ["visitor", "guest", "observer"]) || pick(["visitor", "guest", "observer", "teacher", "host"]);
  if (sp) { rig.position.copy(sp.pos); yaw = sp.yaw; }
  else if (viewSpawn.spawn) { const p = b2t(viewSpawn.spawn), t = b2t(viewSpawn.look || [0, 0, 1.5]); rig.position.copy(p); yaw = Math.atan2(-(t.x - p.x), -(t.z - p.z)); }
  rig.position.y = floorAt(rig.position) + eye; pitch = 0; applyLook();
}

function readMarkers(root) {
  M.spawns = []; M.seats.clear(); M.screens.clear(); M.hotspots = []; M.overlays = {}; M.products.clear(); M.goods = {}; solids = [];
  const fwd = new THREE.Vector3();
  root.traverse((o) => {
    const u = o.userData || {};
    if (o.isMesh) {
      if (!u.nimit_product_goods) solids.push(o);                     // shelves stop you, the goods on them do not
      if (o.material && o.material.emissive && o.material.emissiveIntensity > 0) o.material.toneMapped = true;
    }
    if (u.nimit_spawn) {
      const pos = o.getWorldPosition(new THREE.Vector3());
      o.getWorldDirection(fwd);                                        // a marker's front is its +Z (Blender -Y after the y-up export)
      const s = { role: u.nimit_spawn, seat: u.nimit_seat || "", seated: !!u.nimit_seated, eye: u.nimit_eye || 1.15, pos, yaw: Math.atan2(-fwd.x, -fwd.z) };
      M.spawns.push(s);
      if (s.seated) M.seats.set(s.seat || o.name, { ...s, id: s.seat || o.name });
    }
    if (u.nimit_screen) {
      const meshes = []; o.traverse((m) => m.isMesh && meshes.push(m));
      if (meshes.length && !M.screens.has(u.nimit_screen)) M.screens.set(u.nimit_screen, { meshes, orig: meshes.map((m) => m.material), size: u.nimit_screen_size, tex: null, video: null });
    }
    if (u.nimit_overlay) (M.overlays[u.nimit_overlay] ||= []).push(o);
    if (u.nimit_product) M.products.set(u.nimit_product, { id: u.nimit_product, obj: o, size: u.nimit_product_size || [0.3, 0.3], item: null, card: null });
    if (u.nimit_product_goods) (M.goods[u.nimit_product_goods] ||= []).push(o);
    if (u.nimit_hotspot) M.hotspots.push({ action: u.nimit_hotspot, label: u.nimit_label || "", target: u.nimit_target || "", radius: u.nimit_radius || 1.2, pos: o.getWorldPosition(new THREE.Vector3()) });
  });
  for (const h of M.hotspots) {                                      // a soft ring on the floor
    const ring = new THREE.Mesh(new THREE.TorusGeometry(Math.min(h.radius, 1.2) * 0.6, 0.025, 6, 48), new THREE.MeshBasicMaterial({ color: B.primary || 0xe7c07a, transparent: true, opacity: 0.7 }));
    ring.rotation.x = Math.PI / 2; ring.position.copy(h.pos); ring.position.y += 0.02; world.add(ring);
  }
  // screens: the list for the host panel (big ones first)
  const sel = $("scr"); sel.innerHTML = "";
  const all = document.createElement("option"); all.value = "*"; all.textContent = S.all_screens; sel.appendChild(all);
  [...M.screens.entries()].sort((a, b) => area(b[1]) - area(a[1])).forEach(([id]) => { const o = document.createElement("option"); o.value = id; o.textContent = id; sel.appendChild(o); });
}
const area = (s) => (s.size ? s.size[0] * s.size[1] : 0);

function leave() {
  if (net.ws) { net.ws.onclose = null; net.ws.close(); } net.ws = null;
  for (const p of net.peers.values()) scene.remove(p.g); net.peers.clear(); net.screens = {};
  Object.assign(net, { you: null, role: "guest", tries: 0, solo: true, lastSent: null });
  if (world) scene.remove(world); world = null; scene.background = null; bld = null; seated = null; setCall(null);
  for (const id of ["hud", "help", "joy", "act", "p-chat", "p-people", "p-screens", "p-product"]) $(id).style.display = "none";
  $("menu").style.display = "flex"; showVR(false); history.replaceState(null, "", location.pathname);
}
$("b-leave").onclick = () => { if (renderer.xr.isPresenting) renderer.xr.getSession().end(); leave(); };

// ---------------------------------------------------------------- live connection (nimit-rt/1)
function serverURL() {
  const s = CFG.server ?? "auto";
  if (!s) return "";
  const base = s === "auto" ? `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/rt` : s.replace(/\/$/, "");
  return `${base}/${encodeURIComponent(net.room)}`;
}
function connect() {
  const url = serverURL();
  if (!url) { net.solo = true; net.role = "host"; status(S.solo); hostUI(); placeAtSpawn("host"); return; }
  let ws;
  try { ws = new WebSocket(url); } catch { net.solo = true; status(S.solo); hostUI(); return; }
  net.ws = ws;
  ws.onopen = () => { net.tries = 0; send({ t: "hello", v: 1, name: $("name").value.trim(), look: myLook, key: params.get("key") || undefined, room_key: params.get("room_key") || undefined }); };
  ws.onmessage = (e) => { try { onMsg(JSON.parse(e.data)); } catch (err) { console.warn(err); } };
  ws.onclose = () => {
    if (!bld || net.ws !== ws) return;
    for (const p of net.peers.values()) scene.remove(p.g); net.peers.clear(); peopleUI();
    if (net.tries++ > 3 && !net.you) { net.solo = true; net.role = "host"; status(S.solo); hostUI(); return; }   // no server here: walk alone
    status(S.offline); setTimeout(() => bld && net.ws === ws && connect(), Math.min(10000, 1000 * net.tries));
  };
}
const send = (m) => { if (net.ws && net.ws.readyState === 1) net.ws.send(JSON.stringify(m)); };
function status(t) { $("status").textContent = t; }

function onMsg(m) {
  switch (m.t) {
    case "welcome":
      if (!net.you && m.role === "host" && !seated) placeAtSpawn("host");   // first welcome: the host goes to the front
      net.solo = false; net.you = m.you; net.role = m.role; status(S.online); hostUI();
      for (const [id, p] of Object.entries(m.peers || {})) addPeer(id, p);
      for (const [id, src] of Object.entries(m.screens || {})) showScreen(id, src);
      if (m.call !== undefined) setCall(m.call || params.get("call") || bld.call || CFG.call || null);
      net.lastSent = null; if (seated) send({ t: "sit", seat: seated.id });
      break;
    case "join": addPeer(m.id, m); log(null, `${m.name} ${S.joined}`); break;
    case "leave": { const p = net.peers.get(m.id); if (p) { scene.remove(p.g); net.peers.delete(m.id); log(null, `${p.name} ${S.left}`); peopleUI(); } break; }
    case "poses": for (const [id, d] of Object.entries(m.d)) { const p = net.peers.get(id); if (p) { p.to.set(d[0], d[1], d[2]); p.r = d[3]; } } break;
    case "sit": { if (m.id === net.you) break; const p = net.peers.get(m.id); if (p) { p.seat = m.seat; } if (seated && seated.id === m.seat) stand(); break; }
    case "stand": { const p = net.peers.get(m.id); if (p) p.seat = null; break; }
    case "screen": showScreen(m.id, m.src); break;
    case "call": setCall(m.url || params.get("call") || bld.call || CFG.call || null, true); break;
    case "hand": { const p = net.peers.get(m.id); if (p) { p.hand = m.up; p.handSprite.visible = m.up; peopleUI(); if (m.up) toast(`✋ ${p.name} ${S.hand_up}`); }
                   if (m.id === net.you) $("b-hand").classList.toggle("on", m.up); break; }
    case "chat": log(m.id === net.you ? S.you : m.name, m.text); break;
    case "error":
      if (m.code === "seat_taken") { toast(S.seat_taken); if (seated) stand(true); }
      else if (S[m.code]) toast(S[m.code]);
      if (["room_full", "room_key", "bad_hello"].includes(m.code)) { net.tries = 99; }
      break;
  }
}

// ---------------------------------------------------------------- other people (simple avatars)
const hue = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return (h % 360) / 360; };
function label(text, bg = "rgba(16,20,24,.85)", fg = "#fff") {
  const c = document.createElement("canvas"); c.width = 512; c.height = 112; const g = c.getContext("2d");
  g.font = `600 48px ${getComputedStyle(document.body).fontFamily}`;
  const w = Math.min(500, g.measureText(text).width + 56);
  g.fillStyle = bg; g.beginPath(); g.roundRect((512 - w) / 2, 8, w, 96, 48); g.fill();
  g.fillStyle = fg; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, 256, 58);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthTest: false, toneMapped: false })); sp.scale.set(0.9, 0.2, 1); sp.renderOrder = 10; return sp;
}
function addPeer(id, p) {
  if (id === net.you || net.peers.has(id)) return;
  const look = cleanLook(p.look, id + p.name), av = makeAvatar(look, litByEnv());
  const g = av.g;
  const tag = label(p.role === "host" ? `${p.name} · ${S.host}` : p.name); tag.position.y = 1.98;
  const handSprite = label("✋", "rgba(255,210,80,.95)", "#111"); handSprite.scale.set(0.45, 0.1, 1); handSprite.position.y = 2.2; handSprite.visible = !!p.hand;
  g.add(tag, handSprite); scene.add(g);
  const pos = new THREE.Vector3(...(p.p || [0, 0, 0]));
  g.position.copy(pos);
  if (VRM_ON && look.vrm) vrmLib().then((m) => m.loadVrm(look.vrm, { maxMB: VRM_MB, env: litByEnv(), unlit: baked })).then((v) => {
    const q = net.peers.get(id); if (!q || q.g !== g) return;                 // they left meanwhile
    for (const c of [...g.children]) if (c !== tag && c !== handSprite) g.remove(c);
    g.add(v.g); q.av = v; q.tagY = Math.min(2.4, v.height + 0.22);
  }).catch((e) => console.warn("VRM", look.vrm, e.message));
  net.peers.set(id, { name: p.name, role: p.role, look, g, av, tagY: 1.98, tag, to: pos.clone(), last: pos.clone(), speed: 0, r: p.r || 0, seat: p.seat || null, hand: !!p.hand, handSprite });
  peopleUI();
}
function updatePeers(dt) {
  for (const p of net.peers.values()) {
    const s = p.seat && M.seats.get(p.seat);
    const target = s ? s.pos : p.to, r = s ? s.yaw : p.r, sit = s ? -0.43 : 0;
    p.g.position.lerp(target, Math.min(1, dt * 8));
    p.g.rotation.y += ((r - p.g.rotation.y + Math.PI * 3) % (Math.PI * 2) - Math.PI) * Math.min(1, dt * 8);
    const v = dt > 0 ? Math.hypot(p.g.position.x - p.last.x, p.g.position.z - p.last.z) / dt : 0;
    p.speed += (v - p.speed) * Math.min(1, dt * 6); p.last.copy(p.g.position);
    p.av.pose(dt, { speed: p.speed, seated: !!s, hand: p.hand });
    p.tag.position.y = p.tagY + sit; p.handSprite.position.y = p.tagY + 0.22 + sit;
  }
}
function peopleUI() {
  $("count").textContent = net.peers.size + 1;
  const box = $("people"); box.innerHTML = "";
  const row = (name, extra) => { const d = document.createElement("div"); d.textContent = name + (extra ? " · " + extra : ""); box.appendChild(d); };
  const h = document.createElement("div"); h.style.opacity = 0.6; h.textContent = `${S.room_code}: ${net.room}`; box.appendChild(h);
  row(`${$("name").value.trim() || "…"} (${S.you})`, net.role === "host" ? S.host : "");
  for (const p of net.peers.values()) row((p.hand ? "✋ " : "") + p.name, [p.role === "host" ? S.host : "", p.seat || ""].filter(Boolean).join(" · "));
}

// ---------------------------------------------------------------- screens: images and videos on nimit_screen surfaces
function hostUI() {
  const host = net.role === "host" || net.solo;
  $("b-screens").hidden = !(host || (CFG.guests_can_change_screens && M.screens.size));
  for (const id of ["scr", "src", "show"]) $(id).style.display = M.screens.size ? "" : "none";
  $("clear").parentElement.style.display = M.screens.size ? "" : "none";
  for (const id of ["callsrc", "callset"]) $(id).parentElement.style.display = host ? "" : "none";
  document.querySelector('#p-screens h3[data-s="call_link"]').style.display = host ? "" : "none";
  peopleUI();
}

// ---------------------------------------------------------------- video call (the school's own Meet / Zoom / Teams / Jitsi…)
// Nimit hosts no calls: the room only carries a link, which opens the school's own service in a new tab.
// Sources, last wins: config.json "call" (whole site) → building "call" → ?call= in the URL → the host, live.
const CALLS = [[/(^|\.)meet\.google\.com$/, "Google Meet"], [/(^|\.)zoom\.(us|com)$/, "Zoom"],
  [/(^|\.)teams\.(microsoft|live)\.com$/, "Teams"], [/(^|\.)webex\.com$/, "Webex"], [/(^|\.)(meet\.jit\.si|8x8\.vc)$|jitsi/, "Jitsi"],
  [/(^|\.)whereby\.com$/, "Whereby"]];
function callName(url) { try { const h = new URL(url).hostname; for (const [re, n] of CALLS) if (re.test(h)) return n; } catch {} return S.call; }
function okCall(url) { try { return new URL(url).protocol === "https:"; } catch { return false; } }

function setCall(url, note) {
  call = url && okCall(url) ? url : null;
  $("b-call").hidden = !call; $("calltxt").textContent = call ? `${S.join} ${callName(call)}` : "";
  $("b-call").title = call || ""; if (call) $("callsrc").value = call;
  if (note) toast(call ? `📞 ${S.call_set}` : S.call_removed);
}
$("b-call").onclick = () => call && window.open(call, "_blank", "noopener");
$("callset").onclick = () => {
  const url = $("callsrc").value.trim(); if (!okCall(url)) { toast(S.bad_call); return; }
  if (net.solo) setCall(url, true); else send({ t: "call", url });
};
$("callclear").onclick = () => { $("callsrc").value = ""; if (net.solo) setCall(null, true); else send({ t: "call", url: null }); };
function showScreen(id, src) {
  net.screens[id] = src;
  const s = M.screens.get(id); if (!s) return;
  if (s.video) { s.video.pause(); s.video.remove(); s.video = null; }
  if (s.tex) { s.tex.dispose(); s.tex = null; }
  for (const o of M.overlays[id] || []) o.visible = !src;               // the built-in slide's decorations
  if (!src) { s.meshes.forEach((m, i) => (m.material = s.orig[i])); return; }
  let tex;
  if (/\.(mp4|webm|m3u8)(\?|$)/i.test(src)) {
    const v = Object.assign(document.createElement("video"), { src, crossOrigin: "anonymous", loop: true, muted: true, playsInline: true, autoplay: true });
    v.play().catch(() => {}); s.video = v; tex = new THREE.VideoTexture(v);
  } else {
    tex = new THREE.TextureLoader().setCrossOrigin("anonymous").load(src, undefined, undefined, () => toast("✗ " + src));
  }
  tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false; s.tex = tex;          // glTF UVs: top-left origin
  const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  s.meshes.forEach((m) => (m.material = mat));
}
$("show").onclick = () => setScreens($("src").value.trim());
$("clear").onclick = () => setScreens(null);
function setScreens(src) {
  if (src && !/^https:\/\//i.test(src) && !src.startsWith("/")) { toast("https://…"); return; }
  const ids = $("scr").value === "*" ? [...M.screens.keys()].filter((k) => area(M.screens.get(k)) > 0.3) : [$("scr").value];
  for (const id of ids) { if (net.solo) showScreen(id, src); else send({ t: "screen", id, src }); }
  for (const v of document.querySelectorAll("video")) v.muted = false;           // a click: browsers now allow sound
}

// ---------------------------------------------------------------- chat, hands, panels
function log(name, text) {
  const d = document.createElement("div");
  if (name) { const b = document.createElement("b"); b.textContent = name + ": "; d.appendChild(b); }
  d.appendChild(document.createTextNode(text)); if (!name) d.style.opacity = 0.6;
  $("log").appendChild(d); $("log").scrollTop = 1e9;
  if (name && $("p-chat").style.display !== "flex") $("b-chat").classList.add("on");
}
$("say").addEventListener("keydown", (e) => {
  e.stopPropagation();
  if (e.key !== "Enter" || !$("say").value.trim()) return;
  if (net.solo) log(S.you, $("say").value.trim()); else send({ t: "chat", text: $("say").value.trim() });
  $("say").value = "";
});
for (const el of ["say", "src", "name", "room"]) $(el).addEventListener("keydown", (e) => e.stopPropagation());
const panels = { "b-chat": "p-chat", "b-people": "p-people", "b-screens": "p-screens" };
for (const [b, p] of Object.entries(panels)) $(b).onclick = () => {
  const open = $(p).style.display !== "flex";
  for (const q of Object.values(panels)) $(q).style.display = "none";
  $(p).style.display = open ? "flex" : "none"; $(b).classList.remove("on");
  if (open && document.pointerLockElement) document.exitPointerLock();
};
let myHand = false;
$("b-hand").onclick = () => { myHand = !myHand; $("b-hand").classList.toggle("on", myHand); if (!net.solo) send({ t: "hand", up: myHand }); };
let toastT = 0;
function toast(t) { $("toast").textContent = t; $("toast").style.display = "block"; clearTimeout(toastT); toastT = setTimeout(() => ($("toast").style.display = "none"), 2600); }

// ---------------------------------------------------------------- seats and hotspots: the action button
let action = null;
function updateAction() {
  action = null;
  if (seated) action = { text: S.stand, run: () => stand() };
  else {
    const p = rig.position, taken = new Set([...net.peers.values()].map((q) => q.seat).filter(Boolean));
    let best = null, bd = 1.1;
    for (const s of M.seats.values()) { if (taken.has(s.id)) continue; const d = Math.hypot(s.pos.x - p.x, s.pos.z - p.z); if (d < bd) { bd = d; best = s; } }
    if (best) action = { text: `${S.sit} · ${best.id}`, run: () => sit(best) };
    else {
      const pr = lookedAtProduct();
      const h = M.hotspots.find((h) => Math.hypot(h.pos.x - p.x, h.pos.z - p.z) < h.radius);
      if (pr) action = { text: `${S.view} · ${pr.item.name || pr.id}`, run: () => openProduct(pr) };
      else if (h) action = { text: h.label || h.action, run: () => hotspot(h) };
    }
  }
  const btn = $("act");
  if ($("p-product").style.display === "flex") action = null;            // the product card is open
  btn.style.display = action && !renderer.xr.isPresenting ? "block" : "none";
  if (action && btn.textContent !== action.text) btn.textContent = action.text;
}
$("act").onclick = () => action && action.run();
function sit(s) {
  seated = s; rig.position.set(s.pos.x, s.pos.y + s.eye, s.pos.z); yaw = s.yaw; pitch = -0.08; applyLook();
  if (!net.solo) send({ t: "sit", seat: s.id });
}
function stand(silent) {
  if (!seated) return; const s = seated; seated = null;
  const back = new THREE.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw)).multiplyScalar(0.55);     // step back out of the chair
  rig.position.set(s.pos.x + back.x, 0, s.pos.z + back.z); rig.position.y = floorAt(rig.position) + eye;
  if (!net.solo && !silent) send({ t: "stand" });
}
function hotspot(h) {
  const t = h.target && world.getObjectByName(h.target);
  if (h.action === "open_url" && /^https:\/\//i.test(h.target)) { window.open(h.target, "_blank", "noopener"); return; }
  if (h.action === "teleport" && t) { const p = t.getWorldPosition(new THREE.Vector3()); rig.position.set(p.x, floorAt(p) + eye, p.z); return; }
  if (t) { const p = t.getWorldPosition(new THREE.Vector3()); yaw = Math.atan2(-(p.x - rig.position.x), -(p.z - rig.position.z)); pitch = Math.atan2(p.y + 1.2 - rig.position.y, Math.hypot(p.x - rig.position.x, p.z - rig.position.z)) * 0.5; applyLook(); }
  toast(h.label || h.action);
}

// ---------------------------------------------------------------- products: the seller's goods on nimit_product slots
// The building has places (slots); the seller says what is on them, in the building's "products" (an object, or the
// https URL of a JSON file on the seller's own server; docs/FORMAT.md). Buy opens the seller's own page or order
// router in a new tab: the viewer takes no order and no payment, and keeps nothing.
const okLink = (u) => { if (!u) return false; try { const x = new URL(u, location.href); return x.protocol === "https:" || x.origin === location.origin; } catch { return false; } };
const abs = (u, base) => { try { return u ? new URL(u, base).href : ""; } catch { return ""; } };
const fill = (t, it, id) => (t || "").replace(/\{sku\}/g, encodeURIComponent(it.sku || id)).replace(/\{slot\}/g, encodeURIComponent(id));
async function loadProducts(b) {
  if (!b.products || !M.products.size) return;
  const items = new Map();                                           // slot id → item, from every catalogue
  const read = async (cat, base) => {
    if (typeof cat === "string") { base = new URL(cat, base).href; cat = await (await fetch(base, { cache: "no-cache" })).json(); }
    return [cat || {}, base];
  };
  const add = (cat, base, prefix) => {
    for (const [k, it] of Object.entries(cat.items || {})) {
      const id = prefix + k;
      items.set(id, {
        ...it, currency: it.currency || cat.currency || "", seller: it.seller || cat.seller || "",
        buy: abs(fill(it.buy || cat.buy, it, k), base), ask: abs(fill(it.ask || cat.ask, it, k), base),
        try_on: abs(fill(it.try_on || cat.try_on, it, k), base), proof: abs(it.proof, base),
        image: it.image ? new URL(it.image, base).href : "",
      });
    }
  };
  // an inline catalogue's relative links start from the building file; a catalogue file's from that file
  const [cat, base] = await read(b.products, typeof b.products === "string" ? location.href : new URL(b.glb, location.href).href);
  add(cat, base, "");
  // a mall: one catalogue per tenant (nimit_shop), each on that seller's own server; its slot ids drop "<shop>/"
  await Promise.all(Object.entries(cat.shops || {}).map(async ([shop, sub]) => {
    try { const [c, bs] = await read(sub, base); add(c, bs, `${shop}/`); } catch (e) { console.warn("shop catalogue", shop, e); }
  }));
  texCache.clear();
  const made = [];
  for (const [id, slot] of M.products) {
    const it = items.get(id); if (!it) continue;
    slot.item = it;
    for (const g of M.goods[id] || []) g.visible = false;                // the stand-in goods make way for the real product
    made.push(productCard(slot).then((c) => (slot.card = c)));
  }
  await Promise.all(made);
}
const texCache = new Map();                                          // one texture per picture and per price tag
const cached = (key, make) => { if (!texCache.has(key)) texCache.set(key, make()); return texCache.get(key); };
const loadImg = (src) => new Promise((ok) => { if (!src) return ok(null); const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; });
function price(it) {
  if (it.price == null || it.price === "") return "";
  if (typeof it.price === "string") return it.price;
  try { return new Intl.NumberFormat(B.lang || "en", { style: "currency", currency: it.currency || "USD" }).format(it.price); } catch { return `${it.price} ${it.currency}`; }
}
async function productCard(slot) {
  const [w, h] = slot.size, it = slot.item;
  const pic = await cached(`p|${it.image}|${it.name}`, async () => {
    const img = await loadImg(it.image), cw = 256, ch = img ? Math.round(cw * Math.min(1.6, Math.max(0.5, img.height / img.width))) : 256;
    const c = document.createElement("canvas"); c.width = cw; c.height = ch; const g = c.getContext("2d");
    if (img) g.drawImage(img, 0, 0, cw, ch);
    else { g.fillStyle = B.primary || "#e7c07a"; g.fillRect(cw * 0.1, ch * 0.15, cw * 0.8, ch * 0.85); g.fillStyle = "#111"; g.font = `600 ${Math.round(cw / 11)}px system-ui`; g.textAlign = "center"; g.fillText((it.name || slot.id).slice(0, 16), cw / 2, ch * 0.6); }
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    return { mat: new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.05, side: THREE.DoubleSide, toneMapped: false }), aspect: ch / cw };
  });
  const tagMat = await cached(`t|${it.name}|${price(it)}`, async () => {    // the shelf-edge price tag
    const t = document.createElement("canvas"); t.width = 256; t.height = 48; const tg = t.getContext("2d");
    tg.fillStyle = "#fff"; tg.fillRect(0, 0, 256, 48); tg.fillStyle = "#111"; tg.font = "600 22px system-ui"; tg.textBaseline = "middle";
    tg.fillText((it.name || "").slice(0, 14), 8, 25); tg.textAlign = "right"; tg.fillStyle = "#b3261e"; tg.fillText(price(it), 248, 25);
    const tex = new THREE.CanvasTexture(t); tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  });
  const ph = Math.min(h, w * pic.aspect), pw = ph / pic.aspect;
  const card = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), pic.mat);
  card.position.set(0, ph / 2 + 0.005, 0); card.userData.product = slot.id; slot.obj.add(card);
  const tw = Math.min(w, 0.26), tag = new THREE.Mesh(new THREE.PlaneGeometry(tw, tw * 48 / 256), tagMat);
  tag.position.set(0, -0.02, 0.17); tag.userData.product = slot.id; slot.obj.add(tag);
  return [card, tag];
}
const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _c = new THREE.Vector3();
function lookedAtProduct() {                                         // the product you face, within arm's reach, in sight
  camera.getWorldPosition(_c); camera.getWorldDirection(_d);
  const yawC = Math.atan2(_d.x, _d.z), pitchC = Math.asin(Math.max(-1, Math.min(1, _d.y)));
  const cands = [];
  for (const s of M.products.values()) {
    if (!s.item) continue;
    s.obj.getWorldPosition(_v); _v.y += s.size[1] / 2; _v.sub(_c);
    const flat = Math.hypot(_v.x, _v.z); if (flat > 2.2 || flat < 0.15) continue;
    let h = Math.abs(Math.atan2(_v.x, _v.z) - yawC); if (h > Math.PI) h = 2 * Math.PI - h;
    if (h > 0.42) continue;                                          // left-right decides; up-down only picks the shelf row
    cands.push({ s, score: h + 0.35 * Math.abs(Math.atan2(_v.y, flat) - pitchC) + 0.08 * flat });
  }
  cands.sort((a, b) => a.score - b.score);
  for (const { s } of cands.slice(0, 6)) if (inSight(s)) return s;     // not the back of the shelf behind it
  return null;
}
function inSight(s) {
  s.obj.getWorldPosition(_v); _v.y += s.size[1] / 2;
  const to = _v.clone().sub(_c), dist = to.length();
  ray.set(_c, to.normalize()); ray.far = dist - 0.08;
  return !ray.intersectObjects(solids, false).some((hit) => { const m = hit.object.material; return !(m && (m.transparent || m.opacity < 1)); });
}
function pickProduct(x, y) {
  const cards = [...M.products.values()].filter((s) => s.card).flatMap((s) => s.card); if (!cards.length) return null;
  ray.setFromCamera(new THREE.Vector2(x, y), camera); ray.far = 6;
  const hit = ray.intersectObjects(cards, false)[0]; return hit ? M.products.get(hit.object.userData.product) : null;
}
function openProduct(s) {
  const it = s.item; if (!it) return;
  if (document.pointerLockElement) document.exitPointerLock();
  $("pd-img").src = it.image || ""; $("pd-img").hidden = !it.image;
  $("pd-name").textContent = it.name || s.id; $("pd-price").textContent = price(it);
  $("pd-about").textContent = it.about || "";
  $("pd-origin").textContent = it.origin ? `${S.made_in} ${it.origin}` : ""; $("pd-proof").hidden = !okLink(it.proof); $("pd-proof").href = okLink(it.proof) ? it.proof : "#";
  $("pd-seller").textContent = it.seller ? `${S.sold_by} ${it.seller}` : "";
  const btn = (id, url, text) => { const e = $(id); e.hidden = !okLink(url); e.textContent = text; e.onclick = () => window.open(url, "_blank", "noopener"); };
  btn("pd-buy", it.buy, S.buy); btn("pd-ask", it.ask, S.ask); btn("pd-try", it.try_on, S.try_on);
  $("pd-nobuy").hidden = okLink(it.buy); $("pd-nobuy").textContent = S.no_checkout;
  $("pd-note").textContent = okLink(it.buy) ? S.buy_note : "";
  $("p-product").style.display = "flex"; $("p-product").dataset.slot = s.id;
}
function closeProduct() { $("p-product").style.display = "none"; }
$("pd-close").onclick = closeProduct;

// Static batching: a supermarket has ~10,000 small meshes (shelves, goods); drawn one by one that is 10,000 draw calls,
// too many for a phone. Meshes that share a material are merged into a few big meshes (in chunks, so far ones are still
// culled). Screens, overlays, product cards and hidden goods stay as they are. Walking keeps testing the original
// meshes (kept out of the scene in `solids`): small meshes make the rays cheap.
function batchStatic(root) {
  const skip = new Set();
  for (const s of M.screens.values()) s.meshes.forEach((m) => skip.add(m));
  for (const list of Object.values(M.overlays)) list.forEach((o) => o.traverse((m) => skip.add(m)));
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), groups = new Map();
  root.traverse((o) => {
    if (!o.isMesh || skip.has(o) || o.isSkinnedMesh || o.isInstancedMesh || Array.isArray(o.material) || o.userData.product || o.morphTargetInfluences) return;
    for (let p = o; p && p !== root; p = p.parent) if (!p.visible) return;
    const g = o.geometry, key = `${o.material.uuid}|${Object.keys(g.attributes).sort().join(",")}|${!!g.index}`;
    if (!groups.has(key)) groups.set(key, []); groups.get(key).push(o);
  });
  let before = 0, after = 0;
  for (const list of groups.values()) {
    before += list.length;
    if (list.length < 2) { after += list.length; continue; }
    for (let i = 0; i < list.length; i += 300) {
      const part = list.slice(i, i + 300), m4 = new THREE.Matrix4();
      const geos = part.map((m) => m.geometry.clone().applyMatrix4(m4.multiplyMatrices(inv, m.matrixWorld)));
      const merged = geos.length > 1 ? mergeGeometries(geos, false) : null; geos.forEach((g) => g.dispose());
      if (!merged) { after += part.length; continue; }
      const mesh = new THREE.Mesh(merged, part[0].material); mesh.name = "batch"; mesh.userData.batch = part.length;
      root.add(mesh); for (const m of part) m.removeFromParent();
      after++;
    }
  }
  M.batched = { before, after };
}

// ---------------------------------------------------------------- walking: floors, walls, small steps only
const ray = new THREE.Raycaster();
function floorAt(pos) {
  ray.set(new THREE.Vector3(pos.x, pos.y + 0.3, pos.z), new THREE.Vector3(0, -1, 0)); ray.far = 40;
  const h = ray.intersectObjects(solids, false)[0]; return h ? h.point.y : 0;
}
function blocked(from, dir) {
  ray.set(new THREE.Vector3(from.x, from.y - eye + 0.35, from.z), dir); ray.far = 0.4;
  if (ray.intersectObjects(solids, false).length) return true;
  ray.set(new THREE.Vector3(from.x, from.y - eye + 1.1, from.z), dir);
  return ray.intersectObjects(solids, false).length > 0;
}
function move(dx, dz, dt) {
  if (seated) { if (Math.hypot(dx, dz) > 0.5) stand(); else return; }
  const f = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)), r = new THREE.Vector3(-f.z, 0, f.x);
  const v = f.multiplyScalar(-dz).add(r.multiplyScalar(dx)); if (v.lengthSq() > 1) v.normalize();
  v.multiplyScalar(1.5 * dt);
  if (v.lengthSq() > 0 && !blocked(rig.position, v.clone().normalize())) {
    const next = rig.position.clone().add(v), cur = rig.position.y - eye, fl = floorAt(new THREE.Vector3(next.x, cur + 0.4, next.z));
    if (fl - cur < 0.3) rig.position.copy(next);                                     // no climbing onto tables
  }
  const fy = floorAt(new THREE.Vector3(rig.position.x, rig.position.y - eye + 0.4, rig.position.z)) + eye;
  rig.position.y += (fy - rig.position.y) * Math.min(1, dt * 10);
}
function applyLook() { if (!renderer.xr.isPresenting) { camera.rotation.set(pitch, 0, 0); rig.rotation.set(0, yaw, 0); } }
function sendPose() {
  if (net.solo || !net.you) return;
  const p = [rig.position.x, rig.position.y - (seated ? seated.eye : eye), rig.position.z].map((x) => Math.round(x * 100) / 100), r = Math.round(yaw * 100) / 100;
  const l = net.lastSent;
  if (l && Math.abs(l[0] - p[0]) + Math.abs(l[1] - p[1]) + Math.abs(l[2] - p[2]) < 0.02 && Math.abs(l[3] - r) < 0.03) return;
  net.lastSent = [...p, r]; send({ t: "pose", p, r });
}

// ---------------------------------------------------------------- input: computer, phone, VR
renderer.domElement.addEventListener("click", (e) => {
  if (!bld || renderer.xr.isPresenting) return;
  const locked = document.pointerLockElement === renderer.domElement;
  const pr = pickProduct(locked ? 0 : (e.clientX / innerWidth) * 2 - 1, locked ? 0 : -(e.clientY / innerHeight) * 2 + 1);
  if (pr) { openProduct(pr); return; }
  if (!MOBILE) renderer.domElement.requestPointerLock();
});
addEventListener("mousemove", (e) => {
  if (document.pointerLockElement !== renderer.domElement) return;
  yaw -= e.movementX * 0.0025; pitch = Math.max(-1.4, Math.min(1.4, pitch - e.movementY * 0.0025)); applyLook();
});
addEventListener("keydown", (e) => { keys.add(e.code); if (e.code === "KeyE" && action) action.run(); });
addEventListener("keyup", (e) => keys.delete(e.code));
const J = $("joy"), K = $("knob"); let joyId = null, lookId = null, lx = 0, ly = 0;
J.addEventListener("pointerdown", (e) => { joyId = e.pointerId; J.setPointerCapture(e.pointerId); joyMove(e); });
J.addEventListener("pointermove", (e) => { if (e.pointerId === joyId) joyMove(e); });
J.addEventListener("pointerup", () => { joyId = null; joy.x = joy.y = 0; K.style.left = K.style.top = "35px"; });
function joyMove(e) {
  const b = J.getBoundingClientRect(); let x = (e.clientX - b.left - 60) / 50, y = (e.clientY - b.top - 60) / 50; const l = Math.hypot(x, y);
  if (l > 1) { x /= l; y /= l; } joy.x = x; joy.y = y; K.style.left = 35 + x * 40 + "px"; K.style.top = 35 + y * 40 + "px";
}
renderer.domElement.addEventListener("pointerdown", (e) => { if (MOBILE && lookId === null) { lookId = e.pointerId; lx = e.clientX; ly = e.clientY; } });
renderer.domElement.addEventListener("pointermove", (e) => {
  if (e.pointerId !== lookId) return; yaw -= (e.clientX - lx) * 0.005; pitch = Math.max(-1.3, Math.min(1.3, pitch - (e.clientY - ly) * 0.005));
  lx = e.clientX; ly = e.clientY; applyLook();
});
renderer.domElement.addEventListener("pointerup", (e) => { if (e.pointerId === lookId) lookId = null; });
let snapReady = true;
function vrInput(dt) {
  const s = renderer.xr.getSession(); if (!s) return;
  for (const src of s.inputSources) {
    const g = src.gamepad; if (!g || g.axes.length < 4) continue;
    const ax = g.axes[2], ay = g.axes[3];
    if (src.handedness === "left") {
      const head = new THREE.Euler().setFromQuaternion(renderer.xr.getCamera().quaternion, "YXZ");
      const saved = yaw; yaw = head.y; move(Math.abs(ax) > 0.15 ? ax : 0, Math.abs(ay) > 0.15 ? ay : 0, dt); yaw = saved;
    } else if (src.handedness === "right") {
      if (Math.abs(ax) > 0.7 && snapReady) { rig.rotation.y -= Math.sign(ax) * Math.PI / 6; snapReady = false; }
      if (Math.abs(ax) < 0.3) snapReady = true;
    }
  }
}
for (const i of [0, 1]) renderer.xr.getController(i).addEventListener("select", () => action && action.run());
renderer.xr.addEventListener("sessionstart", () => { camera.rotation.set(0, 0, 0); rig.rotation.set(0, yaw, 0); rig.position.y -= seated ? seated.eye : eye; });
renderer.xr.addEventListener("sessionend", () => { rig.position.y += seated ? seated.eye : eye; applyLook(); });

// ---------------------------------------------------------------- loop
const clock = new THREE.Clock(); let poseT = 0, actT = 0;
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);                        // slow phones still walk at full speed (steps < the 0.4 m wall ray)
  if (bld) {
    if (renderer.xr.isPresenting) vrInput(dt);
    else {
      const kx = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
      const kz = (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0) - (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0);
      const run = keys.has("ShiftLeft") || keys.has("ShiftRight") ? 2 : 1;
      if (kx || kz || joy.x || joy.y) move((kx || joy.x) * run, (kz || joy.y) * run, dt);
    }
    updatePeers(dt);
    if ((poseT += dt) > 0.1) { poseT = 0; sendPose(); }
    if ((actT += dt) > 0.2) { actT = 0; updateAction(); }
  }
  renderer.render(scene, camera);
});
window.__viewer = { rig, camera, scene, net, M, enter, sit, stand, setScreens, openProduct, closeProduct, lookedAtProduct, face: (y, p) => { yaw = y; if (p != null) pitch = p; applyLook(); }, get seated() { return seated; } };   // for tests and integrations
