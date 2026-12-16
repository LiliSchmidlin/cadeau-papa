import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { Reflector } from "three/addons/objects/Reflector.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const $ = s => document.querySelector(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const easeInOut = t => t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
const easeOut = t => 1 - (1 - t) ** 3;
const easeIn = t => t * t * t;

/* =============================== Son (synthétisé, aucun fichier) =============================== */
let ac, muted = false;
const sfx = {
  init() { ac ??= new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === "suspended") ac.resume(); },
  tone(f, d, type = "sine", g = .1, when = 0) {
    if (muted || !ac) return;
    const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + when;
    o.type = type; o.frequency.value = f;
    v.gain.setValueAtTime(g, t); v.gain.exponentialRampToValueAtTime(.0001, t + d);
    o.connect(v).connect(ac.destination); o.start(t); o.stop(t + d);
  },
  noise(d, freq = 1000, g = .2, when = 0) {
    if (muted || !ac) return;
    const buf = ac.createBuffer(1, ac.sampleRate * d, ac.sampleRate), data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource(), f = ac.createBiquadFilter(), v = ac.createGain(), t = ac.currentTime + when;
    src.buffer = buf; f.type = "bandpass"; f.frequency.value = freq;
    v.gain.setValueAtTime(g, t); v.gain.exponentialRampToValueAtTime(.0001, t + d);
    src.connect(f).connect(v).connect(ac.destination); src.start(t);
  },
  blip()   { this.tone(1100, .02, "square", .012); },
  step(inside) { this.tone(inside ? 90 : 60, .09, "sine", .16); this.noise(.07, inside ? 500 : 2500, inside ? .04 : .07); }, // neige qui crisse dehors
  door()   { this.noise(1.1, 380, .2); this.tone(85, .8, "triangle", .14); },
  whoosh() { this.noise(.7, 1400, .12); },
  pickup() { [660, 880, 1320].forEach((f, k) => this.tone(f, .18, "triangle", .1, k * .08)); },
  coin()   { this.tone(1900, .15, "triangle", .12); this.tone(2600, .3, "triangle", .1, .07); },
  tick(i)  { this.tone(900 + i * 160, .03, "square", .02); },
  ratchet(){ this.tone(420, .02, "square", .04); },
  thunk()  { this.tone(110, .18, "triangle", .3); this.tone(65, .25, "sine", .3); },
  tease()  { [0, .15, .3].forEach(w => this.tone(660, .1, "square", .03, w)); },
  win()    { [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, k) => this.tone(f, .3, "triangle", .14, k * .11));
             for (let k = 0; k < 16; k++) this.tone(1800 + Math.random() * 1000, .08, "sine", .05, .9 + k * .07); },
  bzzt()   { this.tone(55, .5, "sawtooth", .08); this.noise(.4, 4000, .06); },
  rattle() { [0, .07, .14, .3].forEach(w => this.tone(200, .05, "square", .05, w)); },
  tear()   { this.noise(.35, 3200, .18); },
  clink()  { [.25, .38, .48].forEach((w, k) => this.tone(1500 - k * 200, .08, "triangle", .06, w)); }, // le jeton qui tombe dans la machine
  print()  { for (let k = 0; k < 26; k++) this.tone(170 + Math.random() * 50, .06, "sawtooth", .025, k * .1); },
};
const buzz = p => navigator.vibrate?.(p); // retour haptique sur téléphone
$("#mute").onclick = e => {
  muted = !muted;
  e.currentTarget.textContent = muted ? "🔇" : "🔊";
  e.currentTarget.setAttribute("aria-pressed", muted);
};

/* =============================== Interface : objectif, dialogues =============================== */
function setGoal(text) {
  const o = $("#objective");
  $("#goal").textContent = text;
  o.classList.remove("flash"); void o.offsetWidth; o.classList.add("flash");
}
let dlgNext = null;
function say(who, text) {
  const box = $("#dialog"), out = box.querySelector(".text");
  box.querySelector(".who").textContent = who;
  out.textContent = "";
  box.classList.add("open");
  return new Promise(resolve => {
    let i = 0, full = false;
    const timer = setInterval(() => {
      out.textContent = text.slice(0, ++i);
      if (i % 2) sfx.blip();
      if (i >= text.length) { full = true; clearInterval(timer); }
    }, 26);
    dlgNext = () => {
      if (!full) { full = true; clearInterval(timer); out.textContent = text; return; }
      dlgNext = null; box.classList.remove("open"); resolve();
    };
  });
}
async function talk(lines) { for (const [who, text] of lines) await say(who, text); }
$("#dialog").addEventListener("click", () => dlgNext?.());
addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && dlgNext) { e.preventDefault(); dlgNext(); } });

/* =============================== Rendu =============================== */
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, matchMedia("(pointer: coarse)").matches ? 1.5 : 2)); // téléphones plafonnés pour la fluidité, net sur écran Retina
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const MOBILE = matchMedia("(pointer: coarse)").matches;
renderer.toneMappingExposure = 1.15;
renderer.domElement.id = "gl";
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x060b18);
scene.fog = new THREE.FogExp2(0x0a1324, 0.024);
const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 400);

// reflets de la salle (lustre, néons) pour le chrome et la laque des machines uniquement
const envTex = (() => {
  const pm = new THREE.PMREMGenerator(renderer), env = new THREE.Scene();
  env.add(new THREE.Mesh(new THREE.SphereGeometry(10, 16, 8), new THREE.MeshBasicMaterial({ color: 0x2a0a10, side: THREE.BackSide })));
  for (const [x, y, z, c] of [[0, 8, 0, 0xffe0b0], [6, 2, 4, 0xff3d6b], [-6, 2, 4, 0xffc23a], [0, 3, -8, 0xffffff]]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(3, 1.2, 3), new THREE.MeshBasicMaterial({ color: c })); m.position.set(x, y, z); env.add(m);
  }
  return pm.fromScene(env, .04).texture;
})();
const shiny = (mat, k = 1) => Object.assign(mat, { envMap: envTex, envMapIntensity: k });
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), .32, .12, .95)); // halo des néons et ampoules
composer.addPass(new OutputPass());

function fitView() {
  const a = innerWidth / innerHeight;
  camera.aspect = a;
  // en portrait (téléphone) on élargit le champ pour garder la même largeur de décor
  camera.fov = clamp(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(32.5)) / a)), 55, 90);
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
}
fitView();
addEventListener("resize", fitView);
const halfHfov = () => Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect);

/* =============================== Textures dessinées =============================== */
const EMOJI = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
function canvasTex(w, h, draw, repeat) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}
// lignes : [texte, police, couleur]
function textTex(lines, { w = 1536, h = 384, bg = "#000", glow = null, border = null } = {}) {
  return canvasTex(w, h, g => {
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
    if (border) { g.strokeStyle = border; g.lineWidth = h * .05; g.strokeRect(h * .04, h * .04, w - h * .08, h - h * .08); }
    g.textAlign = "center"; g.textBaseline = "middle";
    lines.forEach(([text, font, color], i) => {
      const y = h * (i + 1) / (lines.length + 1);
      g.font = font; g.fillStyle = color;
      if (glow) { g.shadowColor = glow; g.shadowBlur = h * .035; g.fillText(text, w / 2, y, w * .9); } // halo léger du tube
      g.shadowBlur = 0; g.fillText(text, w / 2, y, w * .9); // lettres nettes par-dessus
    });
  });
}
const emojiCache = new Map();
function emojiTex(e, bg = null) {
  const key = e + bg;
  if (!emojiCache.has(key)) emojiCache.set(key, canvasTex(256, 256, g => {
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, 256, 256); }
    g.font = `180px ${EMOJI}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(e, 128, 142);
  }));
  return emojiCache.get(key);
}
const woodTex = canvasTex(512, 512, (g, w, h) => {
  for (let y = 0; y < h; y += 32) {
    const v = Math.random() * 14 - 7;
    g.fillStyle = `rgb(${62 + v},${39 + v * .6},${22 + v * .3})`; g.fillRect(0, y, w, 32);
    g.strokeStyle = "rgba(0,0,0,.18)"; g.lineWidth = 1;
    for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(0, y + 4 + Math.random() * 24); g.bezierCurveTo(w * .3, y + Math.random() * 32, w * .7, y + Math.random() * 32, w, y + 4 + Math.random() * 24); g.stroke(); }
    g.fillStyle = "#1a0f07"; g.fillRect(0, y + 29, w, 3);
  }
}, [3, 2]);
const redWallTex = canvasTex(128, 512, (g, w, h) => {
  g.fillStyle = "#5a0f1c"; g.fillRect(0, 0, 64, h); g.fillStyle = "#480a15"; g.fillRect(64, 0, 64, h);
  g.fillStyle = "#24050a"; g.fillRect(0, h * .8, w, h * .2);
  g.fillStyle = "#c9952b"; g.fillRect(0, h * .8 - 6, w, 8); g.fillRect(0, 0, w, 10);
}, [16, 1]);
const carpetTex = canvasTex(128, 128, (g, w) => {
  g.fillStyle = "#2b0a3d"; g.fillRect(0, 0, w, w);
  g.fillStyle = "#3d1056"; g.beginPath(); g.moveTo(64, 8); g.lineTo(120, 64); g.lineTo(64, 120); g.lineTo(8, 64); g.fill();
  g.fillStyle = "#c8102e"; g.beginPath(); g.arc(64, 64, 12, 0, 7); g.fill();
  g.fillStyle = "#d4a017"; for (const [x, y] of [[0, 0], [128, 0], [0, 128], [128, 128], [64, 64]]) { g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); }
}, [9, 10]);
const dot = canvasTex(64, 64, g => {
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, "#fff"); r.addColorStop(1, "#fff0");
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
});

// bande de rouleau : les symboles se suivent autour du cylindre (symbole k face à nous quand rotation.x = k·2π/n)
function reelStrip(syms, r, w) {
  const n = syms.length, cell = 256, h = Math.round(cell * w / (2 * Math.PI * r / n)); // pixels carrés une fois enroulés
  const tex = canvasTex(cell * n, h, g => {
    g.fillStyle = "#f6f1e4"; g.fillRect(0, 0, cell * n, h);
    g.textAlign = "center"; g.textBaseline = "middle"; g.font = `${cell * .62}px ${EMOJI}`;
    syms.forEach((s, k) => {
      g.save(); g.translate((k + .5) * cell, h / 2); g.rotate(Math.PI / 2); // la bande défile verticalement à l'écran
      g.shadowColor = "#0005"; g.shadowBlur = 10; g.shadowOffsetX = 4; g.shadowOffsetY = 4;
      g.fillStyle = "#000"; g.fillText(s, 0, cell * .04); g.restore(); // opaque : l'alpha du pinceau s'applique aussi aux emoji
      g.fillStyle = "#0002"; g.fillRect(k * cell, 0, 3, h); // fine séparation entre symboles
    });
  });
  tex.wrapS = THREE.RepeatWrapping; tex.offset.x = .5 / n;
  const mat = new THREE.MeshBasicMaterial({ map: tex, color: 0xd1d1d1 }); // rouleau rétroéclairé : insensible aux lampes (sinon tout blanc)
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 64, 1, true), mat); cyl.rotation.z = Math.PI / 2;
  const g = new THREE.Group(); g.add(cyl);
  for (const x of [-w / 2, w / 2]) { const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.02, r * 1.02, .008, 48), M.silver); cap.rotation.z = Math.PI / 2; cap.position.x = x; g.add(cap); }
  return { g, mat };
}
// ombre en haut et en bas de la fenêtre : le rouleau paraît bombé
const reelShade = canvasTex(64, 256, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, "#000f"); gr.addColorStop(.28, "#0000"); gr.addColorStop(.72, "#0000"); gr.addColorStop(1, "#000f"); g.fillStyle = gr; g.fillRect(0, 0, w, h); });

/* =============================== Matériaux partagés =============================== */
const M = {
  snow: new THREE.MeshStandardMaterial({ color: 0xdfe7f3, roughness: 1 }),
  wood: new THREE.MeshStandardMaterial({ map: woodTex, roughness: .85 }),
  darkWood: new THREE.MeshStandardMaterial({ color: 0x2a180c, roughness: .8 }),
  red: new THREE.MeshStandardMaterial({ map: redWallTex, roughness: .9 }),
  gold: shiny(new THREE.MeshStandardMaterial({ color: 0xd4a72c, roughness: .3, metalness: .85 })),
  silver: shiny(new THREE.MeshStandardMaterial({ color: 0xd8dde4, roughness: .25, metalness: .9 })),
  chrome: shiny(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .12, metalness: 1 })),
  black: new THREE.MeshStandardMaterial({ color: 0x0a0a0c, roughness: .6 }),
  bulbA: new THREE.MeshStandardMaterial({ color: 0xffd76a, emissive: 0xffc23a, emissiveIntensity: 1.8 }),
  bulbB: new THREE.MeshStandardMaterial({ color: 0xffd76a, emissive: 0xffc23a, emissiveIntensity: .3 }),
};
const rbox = (w, h, d, mat, x = 0, y = 0, z = 0, r = .03) => { const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), mat); m.position.set(x, y, z); return m; };
const box = (w, h, d, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return m; };
const glowMat = (tex, intensity = 1.5) => new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: intensity, roughness: .5 });
const plane = (w, h, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.set(x, y, z); return m; };
const sprite = (tex, scale, x, y, z) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true })); s.scale.set(scale, scale, 1); s.position.set(x, y, z); return s; };
const bulbs = [];
function bulbRow(parent, n, x0, x1, y, z, r = .035) {
  for (let i = 0; i < n; i++) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), i % 2 ? M.bulbA : M.bulbB);
    b.position.set(x0 + (x1 - x0) * i / (n - 1), y, z); parent.add(b); bulbs.push(b);
  }
}

const xmasMats = [0xff3040, 0x30ff60, 0x3a8bff, 0xffc23a].map(c => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 2 }));
const xmasGeo = new THREE.SphereGeometry(1, 8, 6);
function lightString(parent, pts, n, r = .045) { // guirlande le long d'une ligne brisée
  const path = new THREE.CurvePath();
  for (let i = 1; i < pts.length; i++) path.add(new THREE.LineCurve3(pts[i - 1], pts[i]));
  for (let i = 0; i < n; i++) { const m = new THREE.Mesh(xmasGeo, xmasMats[i % 4]); m.scale.setScalar(r); m.position.copy(path.getPointAt(i / (n - 1))); parent.add(m); }
}

/* =============================== Lumières, ciel, neige =============================== */
scene.add(new THREE.HemisphereLight(0x8fa8d8, 0x101820, .45));
const moonLight = new THREE.DirectionalLight(0xb8c8ff, .8); moonLight.position.set(-30, 40, 12); moonLight.target.position.set(0, 0, -8);
moonLight.castShadow = true; moonLight.shadow.mapSize.setScalar(MOBILE ? 1024 : 2048);
Object.assign(moonLight.shadow.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 5, far: 120 });
moonLight.shadow.bias = -.0005; moonLight.shadow.normalBias = .04;
scene.add(moonLight, moonLight.target);
const moon = new THREE.Mesh(new THREE.SphereGeometry(5, 32, 16), new THREE.MeshBasicMaterial({ color: 0xfffbe8, fog: false }));
moon.position.set(-70, 60, -140); scene.add(moon);
{
  const n = 1500, p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const v = V(Math.random() - .5, Math.random() * .9 + .1, Math.random() - .5).normalize().multiplyScalar(190);
    v.toArray(p, i * 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, color: 0xffffff, fog: false })));
}
const snowN = 2500, snowPos = new Float32Array(snowN * 3);
for (let i = 0; i < snowN; i++) { snowPos[i * 3] = (Math.random() - .5) * 70; snowPos[i * 3 + 1] = Math.random() * 22; snowPos[i * 3 + 2] = -9 + Math.random() * 50; }
const snowGeo = new THREE.BufferGeometry(); snowGeo.setAttribute("position", new THREE.BufferAttribute(snowPos, 3));
scene.add(new THREE.Points(snowGeo, new THREE.PointsMaterial({ size: .09, map: dot, transparent: true, depthWrite: false, color: 0xffffff })));

/* =============================== Forêt =============================== */
function treeGeometry() {
  const parts = [], snow = new THREE.Color(0xe3ebf6), green = new THREE.Color(0x173a2b);
  const paint = (geo, fn) => {
    const p = geo.attributes.position, col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) fn(p.getX(i), p.getY(i), p.getZ(i)).toArray(col, i * 3);
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    return geo;
  };
  const trunk = new THREE.CylinderGeometry(.16, .24, 1.4, 6); trunk.translate(0, .7, 0);
  parts.push(paint(trunk, () => new THREE.Color(0x2e1d10)));
  for (let i = 0; i < 5; i++) {
    const r = 1.5 * (1 - i * .17), h = 1.7 - i * .1, y = .9 + i * .95;
    const cone = new THREE.ConeGeometry(r, h, 9, 3), pos = cone.attributes.position;
    for (let k = 0; k < pos.count; k++) { // branches irrégulières (fonction de l'angle : pas de fente à la couture)
      const a = Math.atan2(pos.getZ(k), pos.getX(k)), f = 1 + .16 * Math.sin(a * 5 + i * 1.7);
      pos.setX(k, pos.getX(k) * f); pos.setZ(k, pos.getZ(k) * f);
    }
    cone.computeVertexNormals();
    paint(cone, (x, yy, z) => {
      const t = (yy + h / 2) / h, a = Math.atan2(z, x), patch = Math.sin(a * 3 + yy * 6 + i * 2.3);
      return t > .3 && patch > .1 ? green.clone().lerp(snow, .85) : green.clone().multiplyScalar(.8 + .3 * Math.sin(a * 7));
    });
    cone.translate(0, y + h / 2, 0);
    parts.push(cone);
  }
  return mergeGeometries(parts);
}
{
  const spots = [];
  const free = (x, z) => !(Math.abs(x) < 11 && z > -30 && z < -6) && !(Math.abs(x) < 6 && z > -8 && z < 18) && Math.hypot(x + 8, z - 3) > 7;
  while (spots.length < 320) {
    const x = (Math.random() - .5) * 130, z = -80 + Math.random() * 125;
    if (free(x, z)) spots.push([x, z]);
  }
  const trees = new THREE.InstancedMesh(treeGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9 }), spots.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
  spots.forEach(([x, z], i) => {
    const s = .9 + Math.random() * 1.1;
    q.setFromAxisAngle(V(0, 1, 0), Math.random() * 6.3);
    trees.setMatrixAt(i, m.compose(V(x, 0, z), q, V(s, s * (.9 + Math.random() * .35), s)));
    trees.setColorAt(i, c.setScalar(.75 + Math.random() * .4));
  });
  scene.add(trees);
}

/* =============================== Sol, allée, lanternes, étang =============================== */
{
  const ground = plane(400, 400, M.snow); ground.rotation.x = -Math.PI / 2; scene.add(ground);
  const carpet = plane(2.2, 9, new THREE.MeshStandardMaterial({ color: 0x9e1020, roughness: .8 }), 0, .015, -5.5);
  carpet.rotation.x = -Math.PI / 2; scene.add(carpet);
  for (const x of [-2.3, 2.3]) for (const z of [-3, 3.5]) {
    scene.add(box(.1, 2.6, .1, M.black, x, 1.3, z));
    scene.add(box(.28, .36, .28, new THREE.MeshStandardMaterial({ color: 0xffd08a, emissive: 0xffb050, emissiveIntensity: 2.5 }), x, 2.75, z));
    if (z < 0) { const l = new THREE.PointLight(0xffb866, 7, 11, 2); l.position.set(x, 2.6, z); scene.add(l); }
  }
  // étang gelé : vrai reflet (forêt, lune, lumières du casino)
  const pond = new Reflector(new THREE.CircleGeometry(1, 48), {
    textureWidth: 512, textureHeight: 512, color: 0x7d8ba3, clipBias: .003,
  });
  pond.rotation.x = -Math.PI / 2; pond.scale.set(5.5, 3, 1); pond.position.set(-8, .03, 3); scene.add(pond);
  const rim = new THREE.Mesh(new THREE.RingGeometry(1, 1.1, 48), M.snow);
  rim.rotation.x = -Math.PI / 2; rim.scale.set(5.5, 3, 1); rim.position.set(-8, .04, 3); scene.add(rim);
  const rock = new THREE.MeshStandardMaterial({ color: 0x5b616c, roughness: .9 });
  for (let i = 0; i < 9; i++) {
    const a = i / 9 * 6.3 + Math.random() * .4, r = new THREE.Mesh(new THREE.DodecahedronGeometry(.35 + Math.random() * .3), rock);
    r.position.set(-8 + Math.cos(a) * 6.1, .1, 3 + Math.sin(a) * 3.4); r.scale.y = .55; r.rotation.y = a; scene.add(r);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(.3, 10, 6, 0, 6.3, 0, 1.2), M.snow); cap.position.copy(r.position).y += .12; scene.add(cap);
  }
}

const crystal = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff0d0, emissiveIntensity: .25, metalness: .2, roughness: .05, transparent: true, opacity: .85 });
const candle = new THREE.MeshStandardMaterial({ color: 0xfff1c4, emissive: 0xffd88a, emissiveIntensity: .9 });
function chandelier(z) {
  const g = new THREE.Group(); g.position.set(0, 3.55, z);
  g.add(box(.03, .8, .03, M.gold, 0, .45, 0));
  for (const [r, y] of [[.65, 0], [.38, .22]]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, .025, 8, 40), M.gold); ring.rotation.x = Math.PI / 2; ring.position.y = y; g.add(ring);
    const n = Math.round(r * 16);
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2, x = Math.cos(a) * r, zz = Math.sin(a) * r;
      const c = new THREE.Mesh(new THREE.SphereGeometry(.045, 8, 6), candle); c.position.set(x, y + .07, zz); g.add(c);
      const d = new THREE.Mesh(new THREE.OctahedronGeometry(.045), crystal); d.scale.y = 1.8; d.position.set(x, y - .12, zz); g.add(d);
    }
  }
  const heart = new THREE.Mesh(new THREE.OctahedronGeometry(.14), crystal); heart.scale.y = 1.6; heart.position.y = -.25; g.add(heart);
  g.traverse(o => o.userData.noShadow = true); // le lustre ne fait pas d'ombre géante au sol
  return g;
}
// lumière du plafond qui projette les ombres des machines, du sapin et des tabourets
{
  const sp = new THREE.SpotLight(0xffe2b0, 75, 16, 1.2, .9, 1.4);
  sp.position.set(0, 4.25, -18.5); sp.target.position.set(0, 0, -19.5);
  sp.castShadow = true; sp.shadow.mapSize.setScalar(MOBILE ? 1024 : 2048);
  sp.shadow.camera.near = .5; sp.shadow.camera.far = 14; sp.shadow.bias = -.0005; sp.shadow.normalBias = .03;
  scene.add(sp, sp.target);
}

/* =============================== Le chalet (casino) =============================== */
const clickables = [];
let H_CHIMNEY = 10;
const doorL = new THREE.Group(), doorR = new THREE.Group();
const doorLight = new THREE.PointLight(0xffb060, 5, 14, 2);
let signMat;
{
  const W = 14, D = 16, H = 4.4, Z0 = -10, Z1 = -26, T = .3, DW = 2.2, DH = 2.7; // proportions réelles : on se sentait minuscule
  const ext = M.wood, intr = M.red;
  // faces d'une boîte : +x, -x, +y, -y, +z, -z
  const wall = (w, h, d, x, y, z, mats) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats); m.position.set(x, y, z); scene.add(m); };
  const side = (W - DW) / 2;
  wall(side, H, T, -(DW / 2 + side / 2), H / 2, Z0, [ext, ext, ext, ext, ext, intr]);
  wall(side, H, T, DW / 2 + side / 2, H / 2, Z0, [ext, ext, ext, ext, ext, intr]);
  wall(DW, H - DH, T, 0, DH + (H - DH) / 2, Z0, [ext, ext, ext, ext, ext, intr]);
  wall(W + T, H, T, 0, H / 2, Z1, [ext, ext, ext, ext, intr, ext]);
  wall(T, H, D, -W / 2, H / 2, (Z0 + Z1) / 2, [intr, ext, ext, ext, ext, ext]);
  wall(T, H, D, W / 2, H / 2, (Z0 + Z1) / 2, [ext, intr, ext, ext, ext, ext]);
  // toit à deux pans enneigé + pignons + cheminée
  const a = .49, span = W / 2 + .4, slabW = span / Math.cos(a) + .6;
  for (const s of [-1, 1]) {
    const roof = new THREE.Mesh(new THREE.BoxGeometry(slabW, .3, D + 1.6), [M.darkWood, M.darkWood, M.snow, M.darkWood, M.darkWood, M.darkWood]);
    roof.position.set(s * span / 2, H + span / 2 * Math.tan(a), (Z0 + Z1) / 2); roof.rotation.z = -s * a; scene.add(roof);
  }
  const gable = new THREE.Shape([new THREE.Vector2(-W / 2, 0), new THREE.Vector2(W / 2, 0), new THREE.Vector2(0, (W / 2) * Math.tan(a))]);
  for (const z of [Z0 - T / 2, Z1 - T / 2]) {
    const g = new THREE.Mesh(new THREE.ExtrudeGeometry(gable, { depth: T, bevelEnabled: false }), M.wood);
    g.position.set(0, H, z); scene.add(g);
  }
  const top = H + (W / 2) * Math.tan(a);
  lightString(scene, [V(-W / 2 - .3, H + .05, Z0 + .9), V(0, top + .2, Z0 + .9), V(W / 2 + .3, H + .05, Z0 + .9)], 46, .06); // au bord avant du toit (sinon caché par le débord)
  scene.add(box(1, 3, 1, new THREE.MeshStandardMaterial({ color: 0x4a4f58, roughness: .9 }), 3.6, H + 2.3, -20));
  scene.add(box(1.15, .25, 1.15, M.snow, 3.6, H + 3.85, -20)); H_CHIMNEY = H + 4;
  // intérieur : sol moquette, plafond
  const floor = plane(W, D, new THREE.MeshStandardMaterial({ map: carpetTex, roughness: 1 }), 0, .01, (Z0 + Z1) / 2); floor.rotation.x = -Math.PI / 2; scene.add(floor);
  const ceil = plane(W, D, new THREE.MeshStandardMaterial({ color: 0x1c0609, roughness: 1 }), 0, H - .01, (Z0 + Z1) / 2); ceil.rotation.x = Math.PI / 2; scene.add(ceil);
  // enseigne néon + ampoules
  const signTex = textTex([["CASINO", "900 300px Georgia", "#ffe6f0"], ["R O Y A L   P A L A C E", "bold 120px Georgia", "#f2c94c"]],
    { w: 2048, h: 680, bg: "#120207", glow: "#ff3d8b", border: "#d4a72c" });
  signMat = glowMat(signTex, 1.5);
  const sign = plane(4.4, 1.46, signMat, 0, 3.95, Z0 + T / 2 + .02); scene.add(sign);
  bulbRow(scene, 14, -2.05, 2.05, 4.78, Z0 + .22, .05); bulbRow(scene, 14, -2.05, 2.05, 3.12, Z0 + .22, .05);
  // fenêtres éclairées
  const winTex = canvasTex(128, 160, (g, w, h) => {
    const r = g.createRadialGradient(64, 120, 10, 64, 100, 120); r.addColorStop(0, "#ffe7a0"); r.addColorStop(.6, "#d9822b"); r.addColorStop(1, "#5a2400");
    g.fillStyle = r; g.fillRect(0, 0, w, h); g.fillStyle = "#2a180c"; g.fillRect(60, 0, 8, h); g.fillRect(0, 76, w, 8);
  });
  for (const x of [-4.3, 4.3]) {
    scene.add(plane(1.5, 1.9, glowMat(winTex, 1.3), x, 2.4, Z0 + T / 2 + .02));
    scene.add(box(1.7, .12, .2, M.snow, x, 1.38, Z0 + .25));
  }
  // cadre doré et portes battantes
  // cadre doré légèrement rentré dans l'ouverture : jamais dans le même plan que le mur (sinon ça scintille)
  scene.add(box(.14, DH, .4, M.gold, -DW / 2 - .06, DH / 2, Z0)); scene.add(box(.14, DH, .4, M.gold, DW / 2 + .06, DH / 2, Z0));
  scene.add(box(DW + .28, .14, .4, M.gold, 0, DH + .06, Z0));
  const doorMat = new THREE.MeshStandardMaterial({ map: woodTex.clone(), color: 0x8a6a50, roughness: .7 });
  for (const [g, s] of [[doorL, -1], [doorR, 1]]) {
    g.position.set(s * DW / 2, 0, Z0);
    const leaf = box(DW / 2 - .02, DH - .04, .1, doorMat, -s * (DW / 4), DH / 2, 0);
    const handle = box(.06, .45, .08, M.gold, -s * (DW / 2 - .15), DH / 2, .09);
    const wreath = new THREE.Mesh(new THREE.TorusGeometry(.24, .07, 8, 20), new THREE.MeshStandardMaterial({ color: 0x1f5a32, roughness: .9 }));
    wreath.position.set(-s * (DW / 4), 2.35, .1);
    const bow = box(.16, .1, .04, new THREE.MeshStandardMaterial({ color: 0xc8102e, roughness: .5 }), -s * (DW / 4), 2.12, .16);
    g.add(leaf, handle, wreath, bow); scene.add(g);
  }
  doorLight.position.set(0, 2.6, Z0 + 1.6); scene.add(doorLight);
  const flood = new THREE.SpotLight(0xffc890, 60, 30, .75, .6, 1.5); // éclaire la façade depuis l'allée
  flood.position.set(0, .4, -1); flood.target.position.set(0, 3.5, Z0); scene.add(flood, flood.target);
  const doorHit = box(DW + 1, DH + 2.5, .6, new THREE.MeshBasicMaterial({ visible: false }), 0, (DH + 2.5) / 2, Z0 + .3);
  doorHit.userData = { action: "door", label: "Entrer au casino" }; scene.add(doorHit); clickables.push(doorHit);
  // lumières de la salle
  for (const z of [-13, -17.5, -21.5]) {
    const l = new THREE.PointLight(0xffd8a0, 16, 20, 1.5); l.position.set(0, 3.7, z); scene.add(l);
    scene.add(chandelier(z));
  }
}

const smoke = Array.from({ length: 26 }, (_, i) => {
  const s = sprite(dot, 1, 3.6, 0, -20); s.material.color.set(0x8a93a3); s.material.depthWrite = false; s.userData.k = i / 26; scene.add(s); return s;
});

/* =============================== Personnages =============================== */
const people = [];
function faceTex({ beard = false, mustache = false, hair = "#3a2a1c" } = {}) {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = "#f1c7a5"; g.fillRect(0, 0, w, h);
    const cx = 128;
    g.fillStyle = "#e9a98f"; for (const x of [cx - 52, cx + 52]) { g.beginPath(); g.ellipse(x, 150, 16, 10, 0, 0, 7); g.globalAlpha = .45; g.fill(); g.globalAlpha = 1; } // joues
    for (const x of [cx - 30, cx + 30]) { // yeux
      g.fillStyle = "#fff"; g.beginPath(); g.ellipse(x, 112, 14, 10, 0, 0, 7); g.fill();
      g.fillStyle = "#4a3222"; g.beginPath(); g.arc(x + 1, 113, 7, 0, 7); g.fill();
      g.fillStyle = "#111"; g.beginPath(); g.arc(x + 1, 113, 3.5, 0, 7); g.fill();
      g.fillStyle = "#fff"; g.beginPath(); g.arc(x + 3, 110, 2, 0, 7); g.fill();
      g.strokeStyle = hair; g.lineWidth = 6; g.lineCap = "round"; g.beginPath(); g.moveTo(x - 15, 92); g.quadraticCurveTo(x, 84, x + 15, 92); g.stroke(); // sourcils
    }
    g.strokeStyle = "#c98d72"; g.lineWidth = 4; g.beginPath(); g.moveTo(cx, 120); g.quadraticCurveTo(cx - 8, 145, cx + 2, 150); g.stroke(); // nez
    if (beard) { g.fillStyle = hair; g.beginPath(); g.moveTo(cx - 70, 130); g.quadraticCurveTo(cx - 60, 230, cx, 236); g.quadraticCurveTo(cx + 60, 230, cx + 70, 130); g.quadraticCurveTo(cx, 200, cx - 70, 130); g.fill(); }
    if (beard || mustache) { g.fillStyle = hair; g.beginPath(); g.ellipse(cx - 18, 166, 22, 8, -.2, 0, 7); g.ellipse(cx + 18, 166, 22, 8, .2, 0, 7); g.fill(); }
    g.strokeStyle = "#8a3b2e"; g.lineWidth = 5; g.beginPath(); g.moveTo(cx - 20, 180); g.quadraticCurveTo(cx, 194, cx + 20, 180); g.stroke(); // sourire
  });
}
function makePerson({ top = 0x111111, legs = 0x15151a, hair = 0x3a2a1c, beard = false, mustache = false, bowtie = false, shirt = false, sweater = false, hairCss = "#3a2a1c" }) {
  const P = new THREE.Group(), mat = c => new THREE.MeshStandardMaterial({ color: c, roughness: .75 });
  const skin = mat(0xf1c7a5), topMat = sweater ? new THREE.MeshStandardMaterial({ map: canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = "#b3122a"; g.fillRect(0, 0, w, h); g.fillStyle = "#fff";
    for (const y of [70, 180]) for (let x = 0; x < w; x += 32) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + 16, y - 16); g.lineTo(x + 32, y); g.lineTo(x + 16, y + 16); g.fill(); } // motifs de pull de Noël
    g.fillStyle = "#1e6b3a"; g.fillRect(0, 118, w, 22);
  }, [2, 1]), roughness: .95 }) : mat(top);
  const cap = (r, l, m, x, y, z) => { const o = new THREE.Mesh(new THREE.CapsuleGeometry(r, l, 6, 14), m); o.position.set(x, y, z); P.add(o); return o; };
  for (const x of [-.09, .09]) { cap(.075, .62, mat(legs), x, .45, 0); const shoe = rbox(.11, .07, .24, mat(0x0c0c0c), x, .04, .04, .03); P.add(shoe); }
  const torso = cap(.2, .4, topMat, 0, 1.17, 0); torso.scale.z = .7;
  if (shirt) { const sh = plane(.14, .34, mat(0xf4f4f4), 0, 1.25, .142); P.add(sh); }
  if (bowtie) { const bt = mat(0xa0101c); for (const x of [-.035, .035]) { const c = new THREE.Mesh(new THREE.ConeGeometry(.035, .07, 4), bt); c.rotation.z = x > 0 ? Math.PI / 2 : -Math.PI / 2; c.position.set(x, 1.42, .15); P.add(c); } }
  const arms = [-1, 1].map(s => { const a = new THREE.Group(); a.position.set(s * .25, 1.38, 0); const arm = new THREE.Mesh(new THREE.CapsuleGeometry(.06, .46, 6, 12), topMat); arm.position.y = -.27; a.add(arm); const hand = new THREE.Mesh(new THREE.SphereGeometry(.065, 14, 10), skin); hand.position.y = -.55; a.add(hand); a.rotation.z = s * .12; P.add(a); return a; });
  const head = new THREE.Group(); head.position.y = 1.62; P.add(head);
  cap(.05, .06, skin, 0, 1.5, 0);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(.13, 32, 24), new THREE.MeshStandardMaterial({ map: faceTex({ beard, mustache, hair: hairCss }), roughness: .7 }));
  skull.scale.set(.92, 1.08, 1); skull.rotation.y = -Math.PI / 2; head.add(skull); // la texture place le visage face à +z
  const hairM = mat(hair), hairCap = new THREE.Mesh(new THREE.SphereGeometry(.137, 24, 12, 0, Math.PI * 2, 0, 1.25), hairM); hairCap.rotation.x = -.35; hairCap.scale.set(.95, 1.08, 1.02); head.add(hairCap);
  for (const x of [-.12, .12]) { const ear = new THREE.Mesh(new THREE.SphereGeometry(.03, 10, 8), skin); ear.position.set(x, 0, 0); ear.scale.z = .6; head.add(ear); }
  const person = { g: P, head, torso, arms, wave: 0 };
  people.push(person);
  return person;
}

/* =============================== Salle : caissier, machines, enseignes =============================== */
const cashier = new THREE.Group();
let alertSprite;
{
  cashier.position.set(-5.6, 0, -12.6);
  // comptoir en acajou, panneaux de velours encadrés d'or, plateau en marbre
  const mahogany = shiny(new THREE.MeshStandardMaterial({ map: woodTex, color: 0x9a4a2a, roughness: .35, metalness: .1 }), .5);
  const marble = shiny(new THREE.MeshStandardMaterial({ roughness: .15, map: canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = "#efece6"; g.fillRect(0, 0, w, h);
    for (let k = 0; k < 14; k++) { g.strokeStyle = `rgba(120,115,110,${.15 + Math.random() * .3})`; g.lineWidth = .5 + Math.random() * 2; g.beginPath(); let x = Math.random() * w, y = 0; g.moveTo(x, y); while (y < h) { x += (Math.random() - .5) * 60; y += 20 + Math.random() * 40; g.lineTo(x, y); } g.stroke(); }
  }) }), .8);
  const velvet = new THREE.MeshStandardMaterial({ color: 0x5a0d1c, roughness: .95 });
  cashier.add(rbox(1, 1.04, 2.7, mahogany, 0, .52, 0, .03), rbox(1.25, .06, 2.95, marble, .06, 1.07, 0, .02));
  cashier.add(rbox(1.04, .08, 2.74, M.gold, 0, .06, 0, .02), rbox(1.04, .03, 2.74, M.gold, 0, .99, 0, .01));
  for (const z of [-.86, 0, .86]) {
    const pnl = plane(.7, .62, velvet, .505, .53, z); pnl.rotation.y = Math.PI / 2; cashier.add(pnl);
    for (const [w, h, y, zz] of [[.035, .035, .86, 0], [.035, .035, .2, 0]]) cashier.add(box(.02, h, .74, M.gold, .51, y, z + zz));
    for (const d of [-.37, .37]) cashier.add(box(.02, .7, .035, M.gold, .51, .53, z + d));
  }
  // sur le comptoir : sonnette, piles de jetons, lampe de banquier
  const bell = new THREE.Group(); bell.position.set(.35, 1.1, .7);
  bell.add(new THREE.Mesh(new THREE.CylinderGeometry(.07, .07, .015, 24), M.black), new THREE.Mesh(new THREE.SphereGeometry(.06, 20, 10, 0, 6.3, 0, 1.57), M.gold).translateY(.008), new THREE.Mesh(new THREE.SphereGeometry(.012, 8, 6), M.gold).translateY(.075));
  cashier.add(bell);
  const chipCols = [0xc8102e, 0x1e4fa8, 0x2e7d32, 0x111111, 0xf2f2f2];
  for (let k = 0; k < 5; k++) for (let n = 0; n < 4 + (k * 3) % 5; n++) {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, .009, 18), new THREE.MeshStandardMaterial({ color: chipCols[k], roughness: .5 }));
    c.position.set(.25, 1.105 + n * .01, -.2 - k * .075); cashier.add(c);
  }
  const lamp = new THREE.Group(); lamp.position.set(.25, 1.1, -.85);
  lamp.add(new THREE.Mesh(new THREE.CylinderGeometry(.06, .07, .02, 20), M.gold), new THREE.Mesh(new THREE.CylinderGeometry(.008, .008, .3, 8), M.gold).translateY(.15));
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(.035, .1, .08, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0x1e6b3a, side: THREE.DoubleSide, roughness: .3 }));
  shade.position.set(0, .3, 0); lamp.add(shade);
  const lampLight = new THREE.PointLight(0xffe2a0, .6, 2, 2); lampLight.position.set(0, .22, 0); lamp.add(lampLight);
  cashier.add(lamp);
  // mur du fond : boiserie, miroir encadré
  cashier.add(rbox(.1, 2.6, 3, mahogany, -1.2, 1.3, 0, .02));
  cashier.add(box(.04, 1.1, 2.2, shiny(new THREE.MeshStandardMaterial({ color: 0x7a6650, roughness: .35, metalness: .6 }), .6), -1.13, 1.55, 0), box(.05, 1.2, 2.3, M.gold, -1.145, 1.55, 0));
  const s = plane(1.9, .5, glowMat(textTex([["C A I S S E", "bold 150px Trebuchet MS", "#f2c94c"]], { w: 1140, h: 300, bg: "#000", border: "#d4a72c" }), 1.7), -1.14, 2.42, 0);
  s.rotation.y = Math.PI / 2; cashier.add(s);
  const clerk = makePerson({ top: 0x111114, bowtie: true, shirt: true, hair: 0x2a1d12, hairCss: "#2a1d12", mustache: true });
  clerk.g.position.set(-.7, 0, 0); clerk.g.rotation.y = Math.PI / 2; clerk.waving = true; cashier.add(clerk.g); cashier.userData.clerk = clerk;
  alertSprite = sprite(canvasTex(128, 128, g => { g.fillStyle = "#f2c94c"; g.beginPath(); g.arc(64, 64, 60, 0, 7); g.fill(); g.fillStyle = "#000"; g.font = "bold 96px Georgia"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("!", 64, 70); }), .3, -.55, 2.02, 0);
  cashier.add(alertSprite);
  cashier.userData = { action: "cashier", label: "Le caissier" }; scene.add(cashier); clickables.push(cashier);
}
const MACHINE_S = .8;
const MACHINES = [
  { sign: "HORS SERVICE", color: 0x4a4a4a, syms: ["🍋", "🍋", "❌"], pos: [-5.5, -16.6], yaw: Math.PI / 2, pull: "broken",
    lines: [["Papa", "« Hors service »… Elle doit être en panne depuis 1998."]] },
  { sign: "MÉGA CHAUSSETTES", color: 0x1f6f4a, syms: ["🧦", "🧦", "🍋"], pos: [-5.5, -20.6], yaw: Math.PI / 2, pull: "spin",
    lines: [["Papa", "Presque ! Le gros lot, c'était une paire de chaussettes."], ["Papa", "J'en ai déjà reçu l'an dernier… tant mieux."]] },
  { sign: "RÉSERVÉE", color: 0x6a1b9a, syms: ["🍒", "7️⃣", "🍒"], pos: [5.5, -13.6], yaw: -Math.PI / 2, npc: "🧔",
    lines: [["Le monsieur", "Hé ! C'est MA machine, je suis là depuis 18 h !"],
            ["Le monsieur", "Par contre, il paraît qu'il y en a une à ton nom, tout au fond de la salle…"]] },
  { sign: "PULL MOCHE", color: 0xb71c1c, syms: ["🎄", "🦌", "🎄"], pos: [5.5, -17.6], yaw: -Math.PI / 2, pull: "spin",
    lines: [["Papa", "Ouf, perdu. Le gros lot, c'était un pull de Noël qui clignote."], ["Papa", "Tentant… mais non."]] },
  { sign: "S-WORKS", color: 0x1d1d1d, syms: ["🚲", "🚲", "🔒"], pos: [5.5, -21.6], yaw: -Math.PI / 2, pull: "locked",
    lines: [["Papa", "Un vélo S-Works… le rêve !"], ["Papa", "Mais elle est fermée par un cadenas. Ce sera pour une autre fois."]] },
];
// silhouette de borne vue de profil (z vers l'avant) : socle, ventre, pupitre à boutons, vitre des rouleaux, fronton
const CAB = [[-.35, 0], [.36, 0], [.36, .82], [.5, .9], [.5, .96], [.3, 1.06], [.1, 1.08], [.1, 1.64], [.36, 1.72], [-.35, 1.72]]; // fenêtre en retrait pour les rouleaux
const POOL = ["🍋", "🍒", "⭐", "🔔", "🍇", "🍉", "💎", "7️⃣"];
function cabinetGeo(w) {
  const geo = new THREE.ExtrudeGeometry(new THREE.Shape(CAB.map(([z, y]) => new THREE.Vector2(z, y))),
    { depth: w - .04, bevelEnabled: true, bevelSize: .02, bevelThickness: .02, bevelSegments: 3 });
  geo.rotateY(-Math.PI / 2); geo.translate((w - .04) / 2, 0, 0);
  return geo;
}
for (const it of MACHINES) {
  const g = new THREE.Group();
  const body = shiny(new THREE.MeshStandardMaterial({ color: it.color, roughness: .28, metalness: .45 }), .6);
  g.add(rbox(.98, .1, .82, M.black, 0, .05, 0, .02), new THREE.Mesh(cabinetGeo(.9), body));
  // fronton chromé + enseigne
  g.add(rbox(.96, .44, .76, M.chrome, 0, 1.94, 0, .05));
  it.signMat = glowMat(textTex([[it.sign, "bold 105px Trebuchet MS", "#f2c94c"]], { w: 960, h: 300, bg: "#120207" }), 1.4);
  g.add(plane(.86, .32, it.signMat, 0, 1.94, .382));
  // vitre des rouleaux encadrée de chrome
  // rouleaux : le symbole final de chaque rouleau est en position 0
  it.reels = it.syms.map((s, i) => {
    const strip = [s, ...POOL.filter(p => p !== s)].slice(0, 8);
    const r = reelStrip(strip, .15, .2); r.mat.color.setScalar(.82); r.g.position.set((i - 1) * .245, 1.36, .14); g.add(r.g); return r;
  });
  g.add(plane(.86, .56, M.black, 0, 1.36, .125)); // fond de la fenêtre
  for (const x of [-.44, .44]) g.add(rbox(.04, .58, .27, body, x, 1.36, .23, .015)); // joues de la fenêtre
  g.add(plane(.8, .32, new THREE.MeshBasicMaterial({ map: reelShade, transparent: true, depthWrite: false }), 0, 1.36, .3)); // calé sur le diamètre des rouleaux
  for (const [w, h, x, y] of [[.92, .04, 0, 1.645], [.92, .04, 0, 1.075]]) g.add(rbox(w, h, .06, M.chrome, x, y, .345, .015));
  // pupitre : boutons inclinés
  for (const [x, c] of [[-.26, 0xff3333], [-.09, 0xffc23a], [.09, 0x3a8bff], [.26, 0x33dd33]]) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(.045, .05, .03, 20), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: .8, roughness: .3 }));
    b.position.set(x, 1.0, .42); b.rotation.x = .5; g.add(b);
  }
  // ventre décoré + bac à pièces chromé + filets chromés sur les côtés
  g.add(plane(.74, .55, new THREE.MeshStandardMaterial({ map: textTex([[it.syms[0] + " " + it.syms[0] + " " + it.syms[0], `150px ${EMOJI}`, "#fff"], ["JACKPOT", "900 110px Georgia", "#f2c94c"]], { w: 900, h: 660, bg: "#160a1e", border: "#d4a72c" }), roughness: .3, metalness: .2 }), 0, .48, .385));
  g.add(rbox(.5, .1, .14, M.chrome, 0, .2, .42, .03), rbox(.42, .05, .1, M.black, 0, .23, .45, .015));
  for (const x of [-.465, .465]) g.add(rbox(.025, 1.66, .06, M.chrome, x, .86, .34, .01));
  it.lever = new THREE.Group(); it.lever.position.set(.53, 1.2, .12); g.add(it.lever);
  it.lever.add(box(.05, .55, .05, M.silver, 0, .25, 0));
  const knob = new THREE.Mesh(new THREE.SphereGeometry(.07, 14, 10), new THREE.MeshStandardMaterial({ color: 0xdd2222, roughness: .3 })); knob.position.set(0, .56, 0); it.lever.add(knob);
  // tabouret de bar
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(.2, .24, .04, 20), M.black).translateZ(.8).translateX(-.32).translateY(.02));
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, .66, 8), M.silver).translateZ(.8).translateX(-.32).translateY(.35));
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(.21, .19, .1, 20), new THREE.MeshStandardMaterial({ color: 0x8e1020, roughness: .6 })).translateZ(.8).translateX(-.32).translateY(.71));
  bulbRow(g, 7, -.4, .4, 2.2, .3, .028);
  if (it.npc) { // le monsieur qui garde « sa » machine
    const man = makePerson({ sweater: true, legs: 0x2b3a55, hair: 0x6b5a4a, hairCss: "#6b5a4a", beard: true });
    man.g.position.set(-1, 0, .3); man.g.rotation.y = .7; man.g.scale.setScalar(1 / MACHINE_S); g.add(man.g);
  }
  g.position.set(it.pos[0], 0, it.pos[1]); g.rotation.y = it.yaw; g.scale.setScalar(MACHINE_S);
  g.userData = { action: "machine", it, label: `Machine « ${it.sign} »` }; scene.add(g); clickables.push(g);
}
for (const [text, x, yaw, z] of [["★ JACKPOT DE NOËL AU FOND → ★", -6.82, Math.PI / 2, -18.6], ["★ ← PAPA, C'EST PAR LÀ ★", 6.82, -Math.PI / 2, -19.6]]) {
  const p = plane(3.6, .6, glowMat(textTex([[text, "bold 128px Trebuchet MS", "#ffe6f0"]], { w: 2048, h: 340, bg: "#000", glow: "#ff3d8b", border: "#ff3d8b" }), 1.7), x, 3.1, z);
  p.rotation.y = yaw; scene.add(p);
}

{
  const tree = new THREE.Group(); tree.position.set(-5.4, 0, -24.4);
  const green = new THREE.MeshStandardMaterial({ color: 0x1d5a35, roughness: .8 });
  tree.add(new THREE.Mesh(new THREE.CylinderGeometry(.1, .14, .5, 8), M.darkWood).translateY(.25));
  for (let i = 0; i < 4; i++) tree.add(new THREE.Mesh(new THREE.ConeGeometry(1.1 - i * .23, 1, 12), green).translateY(.85 + i * .6));
  const spiral = Array.from({ length: 40 }, (_, k) => { const t = k / 39, a = t * Math.PI * 9, r = 1.05 * (1 - t) + .08; return V(Math.cos(a) * r, .5 + t * 2.4, Math.sin(a) * r); });
  lightString(tree, spiral, 44, .04);
  tree.add(sprite(emojiTex("⭐"), .55, 0, 3.15, 0));
  const ribbon = M.gold;
  for (const [x, z, w, h, c] of [[.7, .5, .45, .35, 0xc8102e], [-.6, .6, .4, .3, 0x1e4fa8], [.1, .9, .35, .4, 0x2e7d32], [.9, -.2, .3, .25, 0xf2f2f2]]) {
    const gift = box(w, h, w, new THREE.MeshStandardMaterial({ color: c, roughness: .5 }), x, h / 2, z);
    gift.add(box(w + .01, h + .01, .05, ribbon), box(.05, h + .01, w + .01, ribbon)); gift.rotation.y = x; tree.add(gift);
  }
  scene.add(tree);
  // cordons de velours qui mènent à la machine de Papa
  const velvet = new THREE.MeshStandardMaterial({ color: 0x9e1020, roughness: .55 });
  for (const x of [-.95, .95]) {
    const posts = [-23.6, -22.4, -21.2].map(z => { const p = new THREE.Group(); p.position.set(x, 0, z);
      p.add(new THREE.Mesh(new THREE.CylinderGeometry(.13, .15, .04, 16), M.gold).translateY(.02), new THREE.Mesh(new THREE.CylinderGeometry(.025, .025, .9, 8), M.gold).translateY(.47), new THREE.Mesh(new THREE.SphereGeometry(.05, 10, 8), M.gold).translateY(.95));
      scene.add(p); return z; });
    for (let i = 1; i < posts.length; i++) {
      const z0 = posts[i - 1], z1 = posts[i];
      const curve = new THREE.QuadraticBezierCurve3(V(x, .9, z0), V(x, .55, (z0 + z1) / 2), V(x, .9, z1));
      scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 16, .025, 6), velvet));
    }
  }
}

/* =============================== La machine de Papa =============================== */
const WIN = "💈"; // le coupon Momo Barber : c'est TOUJOURS le résultat
const SYMBOLS = ["🚲", WIN, "🎁", "🍾", "🍝", "⭐", "🍒", "🎁"]; // 🚲 = vélo S-Works VTT
const N = SYMBOLS.length, STEP = Math.PI * 2 / N;
const special = new THREE.Group();
const reels = [], lever = new THREE.Group();
const specialLight = new THREE.PointLight(0xff3355, 3, 7, 2);
let slot, ticket, lcd, arrowSprite, knobMat, slotMat;
{
  const S = MACHINE_S;
  special.position.set(0, 0, -24.6); special.scale.setScalar(S);
  const navy = shiny(new THREE.MeshStandardMaterial({ color: 0x14305a, roughness: .25, metalness: .5 }), .6);
  special.add(rbox(1.24, .1, .86, M.black, 0, .05, 0, .02), rbox(1.1, 1.75, .75, navy, 0, .97, 0, .05), rbox(1.16, .55, .8, M.chrome, 0, 2.12, 0, .06));
  for (const x of [-.56, .56]) special.add(rbox(.03, 1.7, .06, M.chrome, x, .97, .36, .012));
  special.add(rbox(.55, .1, .16, M.chrome, 0, .2, .42, .03), rbox(.47, .05, .12, M.black, 0, .23, .45, .015)); // bac à pièces
  special.add(plane(1.06, .46, glowMat(textTex([["JACKPOT", "900 225px Georgia", "#ff4757"], ["RÉSERVÉE À PAPA", "bold 96px Trebuchet MS", "#ffffff"]],
    { w: 1350, h: 585, bg: "#0a1220", glow: "#ff4757" }), 1.8), 0, 2.12, .402));
  bulbRow(special, 12, -.52, .52, 2.43, .36, .03);
  // rouleaux : tambours de 8 symboles
  [-.26, 0, .26].forEach((x, i) => {
    const order = SYMBOLS.slice().sort(() => Math.random() - .5), winIdx = order.indexOf(WIN);
    const { g, mat } = reelStrip(order, .2, .22); mat.color.setScalar(.82); g.position.set(x, 1.4, .375);
    g.rotation.x = ((winIdx + 3 + i) % N) * STEP; // départ : pas sur 💈
    special.add(g); reels.push({ g, winIdx, mat });
  });
  // vitre bombée + cadre + ligne de gain
  special.add(box(.86, .07, .26, M.silver, 0, 1.68, .48), box(.86, .07, .26, M.silver, 0, 1.12, .48), box(.07, .63, .26, M.silver, -.43, 1.4, .48), box(.07, .63, .26, M.silver, .43, 1.4, .48));
  special.add(plane(.8, .44, new THREE.MeshBasicMaterial({ map: reelShade, transparent: true, depthWrite: false }), 0, 1.4, .6));
  // panneau : écran LCD + fente à jeton
  special.add(box(.98, .3, .06, M.black, 0, .93, .405));
  const lcdCanvas = document.createElement("canvas"); lcdCanvas.width = 512; lcdCanvas.height = 96;
  const lcdTex = new THREE.CanvasTexture(lcdCanvas); lcdTex.colorSpace = THREE.SRGBColorSpace;
  lcd = { tex: lcdTex, set(t) { const g = lcdCanvas.getContext("2d"); g.fillStyle = "#071007"; g.fillRect(0, 0, 512, 96); g.font = "bold 46px Courier New"; g.fillStyle = "#7dff8a"; g.shadowColor = "#7dff8a"; g.shadowBlur = 10; g.textBaseline = "middle"; g.fillText(t, 18, 50, 476); lcdTex.needsUpdate = true; } };
  lcd.set("INSÈRE UN JETON");
  special.add(plane(.64, .12, glowMat(lcdTex, 1.2), -.13, .93, .437));
  // plaque chromée ; seul un fin liseré autour de la fente s'allume (comme les vraies machines)
  slotMat = new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xffc860, emissiveIntensity: 0, roughness: .4 });
  slot = rbox(.13, .22, .04, M.chrome, .36, .93, .44, .012);
  for (const [w, h, x, y] of [[.042, .006, 0, .074], [.042, .006, 0, -.074], [.006, .154, -.018, 0], [.006, .154, .018, 0]]) slot.add(box(w, h, .006, slotMat, x, y, .023));
  slot.add(box(.022, .13, .01, M.black, 0, 0, .021));
  slot.userData = { action: "slot", label: "Fente à jeton" }; special.add(slot);
  // fente à ticket + ticket (imprimé du haut vers le bas)
  special.add(box(.5, .03, .03, M.black, 0, .72, .385));
  const tTex = canvasTex(320, 480, (g, w, h) => {
    g.fillStyle = "#fffdf3"; g.fillRect(0, 0, w, h); g.fillStyle = "#222"; g.textAlign = "center";
    g.font = "bold 26px Courier New"; g.fillText("✂ MOMO BARBER ✂", w / 2, 60); g.fillRect(30, 80, w - 60, 2);
    g.font = "900 46px Courier New"; g.fillText("BON POUR", w / 2, 160); g.fillText("UNE COUPE", w / 2, 212);
    g.font = "20px Courier New"; g.fillStyle = "#666"; g.fillText("Valable chez Momo Barber", w / 2, 262);
    g.fillStyle = "#222"; g.font = "24px Courier New"; g.fillText("Joyeux Noël Papa ❤", w / 2, 330); g.fillText("De la part de", w / 2, 366); g.fillText("Lili et Léa", w / 2, 398);
    g.font = "16px Courier New"; g.fillStyle = "#888"; g.fillText("N° 2026-PAPA", w / 2, 450);
  });
  const tGeo = new THREE.PlaneGeometry(.3, .45); tGeo.translate(0, -.225, 0); // origine en haut : on "imprime" en étirant vers le bas
  ticket = new THREE.Mesh(tGeo, new THREE.MeshStandardMaterial({ map: tTex, color: 0xb8b8b8, roughness: .95, emissive: 0xffffff, emissiveMap: tTex, emissiveIntensity: 0, side: THREE.DoubleSide }));
  ticket.position.set(0, .715, .405); ticket.scale.y = .001; ticket.visible = false; ticket.userData = { action: "ticket", label: "Ton ticket !" }; special.add(ticket);
  // levier
  lever.position.set(.68, 1.3, .12);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(.08, .08, .12, 20), M.silver); hub.rotation.z = Math.PI / 2; lever.add(hub);
  lever.add(box(.05, .6, .05, M.silver, .02, .3, 0));
  knobMat = new THREE.MeshStandardMaterial({ color: 0xdd1f2f, emissive: 0xff2244, emissiveIntensity: 0, roughness: .25 });
  const knob = new THREE.Mesh(new THREE.SphereGeometry(.085, 20, 14), knobMat); knob.position.set(.02, .63, 0); lever.add(knob);
  lever.userData = { action: "lever", label: "Levier" }; special.add(lever);
  arrowSprite = sprite(textTex([["▼  C'EST ICI  ▼", "900 90px Trebuchet MS", "#ff4757"]], { w: 800, h: 160, bg: null, glow: "#ff4757" }), 1, 0, 3.05, 0);
  arrowSprite.scale.set(1.6, .32, 1); arrowSprite.material.color.setScalar(2); special.add(arrowSprite);
  specialLight.position.set(0, 2.4, 1.3); special.add(specialLight);
  special.userData = { action: "special", label: "Machine « Réservée à Papa »" }; scene.add(special); clickables.push(special);
}

/* =============================== Animations pilotées par la boucle =============================== */
const clock = new THREE.Clock();
const tweens = new Set();
const tween = (dur, fn) => new Promise(res => tweens.add({ t0: clock.elapsedTime, dur, fn, res }));

/* =============================== Caméra : marche guidée + regard libre =============================== */
const baseQ = new THREE.Quaternion(), offQ = new THREE.Quaternion(), offE = new THREE.Euler(0, 0, 0, "YXZ");
let yawOff = 0, pitchOff = 0, walking = false, bobPhase = 0, lastStep = 0;
const lookQ = (eye, target) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(eye, target, V(0, 1, 0)));
function place(eye, target) { camera.position.copy(eye); baseQ.copy(lookQ(eye, target)); }
const inside = () => camera.position.z < -10.2;

// marche le long de points [{eye, look}], vitesse ~ marche humaine
const smooth = t => t * t * (3 - 2 * t);
async function walk(points, speed = 2.6) {
  baseQ.multiply(offQ.setFromEuler(offE.set(pitchOff, yawOff, 0))); yawOff = pitchOff = 0; // on repart du regard actuel
  baseQ.setFromEuler(offE.setFromQuaternion(baseQ, "YXZ").set(offE.x, offE.y, 0)); // sans pencher la tête
  // 1) on tourne la tête vers la destination, sur place (comme quelqu'un qui repère ce qu'il va voir)
  const first = points[0], qTurn = lookQ(camera.position, first.look), ang = baseQ.angleTo(qTurn);
  if (ang > .15 && camera.position.distanceTo(first.eye) > .3) {
    const q0 = baseQ.clone();
    await tween(clamp(ang / 1.8, .35, 1.1), t => baseQ.slerpQuaternions(q0, qTurn, smooth(t)));
  }
  // 2) on marche en gardant la cible au centre du regard ; les virages se fondent d'un tronçon à l'autre
  walking = true;
  for (let i = 0; i < points.length; i++) {
    const p0 = camera.position.clone(), q0 = baseQ.clone(), { eye, look } = points[i];
    const dur = Math.max(.6, p0.distanceTo(eye) / speed);
    const ease = points.length === 1 ? smooth : i === 0 ? t => t * t : i === points.length - 1 ? easeOut : t => t;
    await tween(dur, t => {
      const e = ease(t); camera.position.lerpVectors(p0, eye, e);
      const aim = camera.position.distanceTo(look) > .4 ? lookQ(camera.position, look) : lookQ(eye, look);
      baseQ.slerpQuaternions(q0, aim, smooth(Math.min(1, t * 2.2)));
    });
  }
  walking = false;
}
const DOOR_OUT = { eye: V(0, 1.65, -6.4), look: V(0, 2.1, -10) };
const DOOR_IN = { eye: V(0, 1.65, -11.8), look: V(0, 1.5, -24) };
// point de vue devant un objet (position au sol, orientation de sa face avant)
function viewOf(x, z, yaw, dist, lookY = 1.4, eyeY = 1.65) {
  return { eye: V(x + Math.sin(yaw) * dist, eyeY, z + Math.cos(yaw) * dist), look: V(x, lookY, z) };
}
const goInside = target => walk(inside() ? [target] : [DOOR_OUT, DOOR_IN, target]);

/* =============================== Scénario =============================== */
let phase = "intro", locked = true, hasToken = false, inserted = false, spun = false, leverAngle = 0;

$("#replay").onclick = () => location.replace(location.pathname); // sans le raccourci de test #machine

async function start() {
  sfx.init();
  $("#start").classList.add("gone");
  if (location.hash === "#machine") { // raccourci de test : directement devant la machine, jeton en poche
    doorL.rotation.y = 1.75; doorR.rotation.y = -1.75; phase = "inside"; hasToken = true; alertSprite.visible = false;
    place(viewOf(0, -24.6, 0, 3.2, 1.5).eye, V(0, 1.5, -24.6));
    return visitSpecial();
  }
  place(V(0, 16, 40), V(0, 3, -10));
  await walk([{ eye: V(0, 1.65, 11), look: V(0, 2.8, -10) }], 5.5); // plongée sur la forêt
  await talk([["", "Une invitation à ton nom t'attend au Casino Royal Palace…"]]);
  setGoal("Entre dans le casino (clique sur la porte)");
  $("#hint").classList.add("show");
  phase = "outside"; locked = false;
}

async function enterCasino() {
  locked = true;
  await walk([DOOR_OUT]);
  sfx.door();
  await tween(1.4, t => { const e = easeInOut(t) * 1.75; doorL.rotation.y = e; doorR.rotation.y = -e; doorLight.intensity = 5 + 12 * t; });
  await walk([DOOR_IN]);
  phase = "inside";
  const turn = walk([{ eye: DOOR_IN.eye, look: V(-5.6, 1.5, -12.6) }], 1); // on se tourne vers le caissier qui nous appelle
  await talk([["Caissier", "Bonsoir Monsieur ! Bienvenue au Casino Royal Palace."], ["Caissier", "Approchez donc, j'ai quelque chose pour vous."]]);
  await turn;
  setGoal("Va voir le caissier 🤵 (à gauche)");
  locked = false;
}

async function visitCashier() {
  locked = true;
  await goInside(viewOf(-5.6, -12.6, Math.PI / 2, 3.2, 1.6));
  if (hasToken) await talk([["Caissier", "Votre machine vous attend tout au fond de la salle. Bonne chance !"]]);
  else {
    await talk([["Caissier", "Deux charmantes demoiselles, Lili et Léa, ont laissé ceci à votre nom…"]]);
    hasToken = true; alertSprite.visible = false; $("#pocket").classList.add("has"); sfx.pickup(); buzz(25);
    await talk([["★", "Tu as reçu 1 jeton spécial !"], ["Caissier", "Elles ont dit qu'une machine vous attendait au fond de la salle. À vous de jouer !"]]);
    setGoal("Trouve ta machine, tout au fond de la salle");
    await walk([{ eye: camera.position.clone(), look: V(0, 1.5, -24.6) }], 1); // on se tourne vers le fond de la salle
  }
  locked = false;
}

// la porte marche dans les deux sens : on peut ressortir prendre l'air, puis revenir
async function goOutside() {
  locked = true;
  await walk([{ eye: V(0, 1.65, -11.6), look: V(0, 1.6, -4) }, { eye: V(0, 1.65, -6.4), look: V(0, 1.7, 2) }, { eye: V(0, 1.65, -2), look: V(-3, 1.8, 10) }]);
  await sleep(900);
  await walk([{ eye: V(0, 1.65, -1.6), look: V(0, 2.4, -10) }], 1); // on se retourne vers le casino pour pouvoir y revenir
  locked = false;
}
async function goIn() {
  locked = true;
  await walk([DOOR_OUT, DOOR_IN]);
  locked = false;
}

async function visitMachine(it) {
  locked = true;
  await goInside(viewOf(it.pos[0], it.pos[1], it.yaw, 2.3, 1.15));
  await tryMachine(it);
  await talk(it.lines);
  locked = false;
}

// Papa tire le levier des autres machines « pour voir »
async function tryMachine(it) {
  if (!it.pull) return;
  if (it.pull === "locked") { // cadenas : le levier ne bouge presque pas
    sfx.rattle(); buzz([20, 40, 20]);
    return tween(.45, t => it.lever.rotation.x = Math.sin(t * Math.PI * 6) * .08 * (1 - t));
  }
  sfx.ratchet();
  await tween(.3, t => it.lever.rotation.x = easeIn(t) * 1.2);
  tween(.5, t => it.lever.rotation.x = 1.2 * (1 - easeOut(t)));
  if (it.pull === "broken") { // l'écran grésille puis s'éteint
    sfx.bzzt(); buzz(120);
    const base = it.reels.map(r => r.g.rotation.x);
    await tween(1, t => {
      it.signMat.emissiveIntensity = Math.random() < .35 ? .15 : 1.4;
      it.reels.forEach((r, i) => r.g.rotation.x = base[i] + (Math.random() - .5) * .12 * (1 - t));
    });
    it.signMat.emissiveIntensity = 1.4; it.reels.forEach((r, i) => r.g.rotation.x = base[i]); return;
  }
  // les rouleaux tournent et s'arrêtent l'un après l'autre sur le résultat (perdant)
  await Promise.all(it.reels.map((r, i) => {
    const a0 = r.g.rotation.x, a1 = Math.PI * 2 * (Math.ceil(a0 / (Math.PI * 2)) + 2 + i);
    let last = 0;
    return tween(1 + i * .45, t => { r.g.rotation.x = a0 + (a1 - a0) * easeOut(t); const k = Math.floor(r.g.rotation.x / (Math.PI / 4)); if (k !== last) { last = k; sfx.tick(i); } })
      .then(() => { sfx.thunk(); buzz(25); });
  }));
}

async function visitSpecial() {
  locked = true;
  if (!hasToken) {
    await goInside(viewOf(0, -24.6, 0, 3.2, 1.5));
    await talk([["Papa", "« Réservée à Papa »… c'est pour moi, ça !"], ["Papa", "Mais il me faut un jeton. Le caissier, à l'entrée, en a peut-être un."]]);
    locked = false; return;
  }
  await goInside(viewOf(0, -24.6, 0, 3.2, 1.5));
  await talk([["Papa", "« Réservée à Papa »… C'est forcément pour moi !"]]);
  const dist = (.9 + 1.05 / Math.tan(halfHfov())) * MACHINE_S; // assez loin pour voir toute la machine et le levier, même en portrait
  await walk([viewOf(0, -24.6, 0, dist, 1.45 * MACHINE_S, 1.6)], 1.6);
  phase = "machine"; arrowSprite.visible = false;
  $("#hint").classList.remove("show");
  $("#coin").hidden = false;
  setGoal("Glisse le jeton dans la fente (ou clique dessus)");
  locked = false;
}

async function insertCoin() {
  if (inserted || phase !== "machine") return;
  inserted = true;
  $("#coin").hidden = true; $("#pocket").classList.remove("has");
  const coin = new THREE.Mesh(new THREE.CylinderGeometry(.07, .07, .015, 32), M.gold);
  const from = camera.localToWorld(V(-.25, -.3, -.8)), to = slot.getWorldPosition(V());
  scene.add(coin);
  await tween(.6, t => { const e = easeIn(t); coin.position.lerpVectors(from, to, e); coin.rotation.set(Math.PI / 2 * (1 - e), 0, Math.PI / 2 * e); coin.scale.setScalar(1 - e * .6); });
  scene.remove(coin); sfx.coin(); sfx.clink(); buzz(30);
  lcd.set("TIRE LE LEVIER");
  setGoal("Tire le levier vers le bas (ou clique dessus) !");
}

function setLever(a) { leverAngle = a; lever.rotation.x = a; }
async function autoPull() {
  if (!inserted || spun) return lcd.set(inserted ? "★ JACKPOT ★" : "INSÈRE UN JETON");
  sfx.ratchet();
  await tween(.25, t => setLever(1.5 * easeIn(t)));
  releaseLever(true);
}
async function releaseLever(go) {
  const a0 = leverAngle;
  tween(.5, t => setLever(a0 * (1 - easeOut(t)) - Math.sin(t * Math.PI) * .12 * (1 - t))); // retour avec rebond
  if (go) spin();
}

async function spin() {
  if (spun || !inserted) return;
  spun = true; locked = true;
  lcd.set("BONNE CHANCE…"); setGoal("…");
  const D = [1.9, 2.7, 4.3];
  const runs = reels.map((r, i) => {
    const a0 = r.g.rotation.x, target = r.winIdx * STEP;
    const k = Math.ceil((a0 + Math.PI * 2 * (3 + i) - target) / (Math.PI * 2));
    const a1 = target + k * Math.PI * 2, over = .08;
    let lastIdx = Math.floor(a0 / STEP);
    return tween(D[i], t => {
      r.g.rotation.x = a0 + (a1 + over - a0) * easeOut(t);
      const idx = Math.floor(r.g.rotation.x / STEP); if (idx !== lastIdx) { lastIdx = idx; sfx.tick(i); }
    }).then(() => { sfx.thunk(); buzz(40); return tween(.3, t => r.g.rotation.x = a1 + over * (1 - easeOut(t))); });
  });
  await runs[1];
  lcd.set("ENCORE UN…"); sfx.tease(); teasing = true;
  await runs[2];
  teasing = false; winning = true;
  lcd.set("★ JACKPOT ★"); sfx.win(); confetti(); buzz([80, 60, 80, 60, 250]);
  await sleep(1100);
  ticket.visible = true; sfx.print(); lcd.set("PRENDS TON TICKET");
  const dist = (.9 + 1.05 / Math.tan(halfHfov())) * MACHINE_S;
  await Promise.all([ // on baisse les yeux vers le ticket pendant qu'il sort
    tween(2.6, t => ticket.scale.y = Math.max(.001, Math.floor(t * 26) / 26)), // impression saccadée
    walk([viewOf(0, -24.6, 0, dist * .85, .62, 1.3)], 1)]);
  setGoal("Prends ton ticket ! (clique dessus)");
  ticketReady = true; locked = false;
}
let teasing = false, winning = false, ticketReady = false;

async function takeTicket() {
  if (!ticketReady) return;
  ticketReady = false; locked = true; sfx.tear(); buzz(30); tip.classList.remove("show");
  const from = ticket.getWorldPosition(V()), to = camera.localToWorld(V(0, 0, -.45));
  special.remove(ticket); scene.add(ticket); ticket.scale.setScalar(1.25);
  const q0 = ticket.quaternion.clone(); ticket.quaternion.copy(special.quaternion);
  await tween(.8, t => { const e = easeInOut(t); ticket.position.lerpVectors(from, to, e); ticket.quaternion.slerpQuaternions(q0, camera.quaternion, e); });
  $("#fade").classList.add("on"); await sleep(650);
  $("#final").classList.add("active"); document.body.dataset.scene = "final"; tip.classList.remove("show");
  $("#fade").classList.remove("on");
  makeSnow($("#final .snow"), 60); sfx.win(); confetti();
}

function makeSnow(el, n) {
  el.innerHTML = Array.from({ length: n }, () =>
    `<i style="left:${Math.random() * 100}%;font-size:${6 + Math.random() * 10}px;animation-duration:${6 + Math.random() * 8}s;animation-delay:-${Math.random() * 14}s">❄</i>`).join("");
}
function confetti() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const c = $("#fx"), ctx = c.getContext("2d");
  c.width = innerWidth; c.height = innerHeight;
  const cols = ["#f2c94c", "#ff4757", "#c8102e", "#14305a", "#fff"];
  const ps = Array.from({ length: 220 }, () => ({
    x: innerWidth / 2, y: innerHeight * .35, vx: (Math.random() - .5) * 18, vy: -Math.random() * 17 - 4,
    a: Math.random() * 6, va: (Math.random() - .5) * .4, s: 5 + Math.random() * 7, c: cols[Math.random() * cols.length | 0],
  }));
  const t0 = performance.now();
  requestAnimationFrame(function f(now) {
    ctx.clearRect(0, 0, c.width, c.height);
    for (const p of ps) {
      p.vy += .35; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.a += p.va;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
    }
    if (now - t0 < 5000) requestAnimationFrame(f); else ctx.clearRect(0, 0, c.width, c.height);
  });
}

/* =============================== Clics, glisser pour regarder, levier, jeton =============================== */
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function pick(x, y, list = clickables) {
  ndc.set(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  for (const h of ray.intersectObjects(list, true)) {
    if (h.distance > 30) break;
    for (let o = h.object; o; o = o.parent) if (o.userData.action) return o;
  }
  return null;
}
function act(o) {
  const a = o?.userData.action;
  if (phase === "machine") {
    if (a === "door" && !inserted && !locked) { phase = "inside"; $("#coin").hidden = true; arrowSprite.visible = true; setGoal("Trouve ta machine, tout au fond de la salle"); return goOutside(); }
    if (a === "slot") insertCoin();
    else if (a === "lever") autoPull();
    else if (a === "ticket") takeTicket();
    return;
  }
  if (locked || !a) return;
  if (a === "door" && phase === "outside") enterCasino();
  else if (phase !== "inside") return;
  else if (a === "door") inside() ? goOutside() : goIn();
  else if (a === "cashier") visitCashier();
  else if (a === "machine") visitMachine(o.userData.it);
  else if (a === "special") visitSpecial();
}
const machineParts = () => [slot, lever, ticket, ...clickables.filter(o => o.userData.action === "door")];
const cv = renderer.domElement, tip = $("#tip");
let ptr = null;
cv.addEventListener("pointerdown", e => {
  sfx.init(); tip.classList.remove("show");
  const hit = phase === "machine" ? pick(e.clientX, e.clientY, machineParts()) : null;
  ptr = { x: e.clientX, y: e.clientY, moved: false, lever: hit === lever && inserted && !spun, a0: leverAngle };
  cv.setPointerCapture(e.pointerId);
});
cv.addEventListener("pointermove", e => {
  if (!ptr) { // survol : curseur main sur ce qui est cliquable
    const o = !locked && !ptr && (phase === "machine" ? pick(e.clientX, e.clientY, machineParts()) : pick(e.clientX, e.clientY));
    cv.style.cursor = o ? "pointer" : "grab";
    const label = e.pointerType === "mouse" && o && (o.userData.action === "door" && inside() ? "Sortir" : o.userData.label);
    tip.classList.toggle("show", !!label);
    if (label) { tip.textContent = label; tip.style.left = e.clientX + "px"; tip.style.top = e.clientY + "px"; }
    return;
  }
  const dx = e.clientX - ptr.x, dy = e.clientY - ptr.y;
  if (Math.hypot(dx, dy) > 6) ptr.moved = true;
  if (ptr.lever) {
    const a = clamp(dy / 160, 0, 1) * 1.5;
    if ((a * 6 | 0) !== (leverAngle * 6 | 0)) { sfx.ratchet(); buzz(6); } // crans du levier
    setLever(a);
  } else if (ptr.moved && phase !== "intro") {
    yawOff -= (e.movementX || 0) * .004; // on peut faire demi-tour
    pitchOff = clamp(pitchOff - (e.movementY || 0) * .004, -.5, .5);
  }
});
cv.addEventListener("pointerup", e => {
  if (!ptr) return;
  const p = ptr; ptr = null;
  if (p.lever && p.moved) return releaseLever(leverAngle > 1.0);
  if (!p.moved) act(phase === "machine" ? pick(e.clientX, e.clientY, machineParts()) : pick(e.clientX, e.clientY));
});

// le jeton (2D) : glisser sur la fente, ou simple clic
const coinBtn = $("#coin");
let cd = null;
coinBtn.addEventListener("pointerdown", e => { sfx.init(); cd = { x: e.clientX, y: e.clientY }; coinBtn.setPointerCapture(e.pointerId); coinBtn.classList.add("dragging"); });
coinBtn.addEventListener("pointermove", e => { if (cd) coinBtn.style.translate = `${e.clientX - cd.x}px ${e.clientY - cd.y}px`; });
coinBtn.addEventListener("pointerup", e => {
  if (!cd) return;
  const tap = Math.hypot(e.clientX - cd.x, e.clientY - cd.y) < 6; cd = null;
  coinBtn.classList.remove("dragging");
  if (tap || pick(e.clientX, e.clientY, [slot])) insertCoin(); else coinBtn.style.translate = "";
});
coinBtn.addEventListener("click", e => { if (e.detail === 0) insertCoin(); });

/* =============================== Boucle =============================== */
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), .05), t = clock.elapsedTime;
  for (const tw of tweens) {
    const k = clamp((t - tw.t0) / tw.dur, 0, 1); tw.fn(k);
    if (k >= 1) { tweens.delete(tw); tw.res(); }
  }
  // regard : orientation guidée + décalage libre (revient doucement en marchant)
  if (walking) { yawOff *= .9; pitchOff *= .9; }
  offQ.setFromEuler(offE.set(pitchOff + Math.sin(t * .9) * .005, yawOff + Math.sin(t * .53) * .007, 0)); // légère respiration
  camera.quaternion.copy(baseQ).multiply(offQ);
  // balancement de la marche + pas
  if (walking) {
    bobPhase += dt * 9;
    camera.position.y += Math.sin(bobPhase) * .0025;
    if (t - lastStep > .42) { sfx.step(inside()); lastStep = t; }
  }
  // neige
  for (let i = 0; i < snowN; i++) {
    let y = snowPos[i * 3 + 1] - dt * (.6 + (i % 7) * .08);
    if (y < 0) y += 22;
    snowPos[i * 3 + 1] = y; snowPos[i * 3] += Math.sin(t * .7 + i) * dt * .15;
  }
  snowGeo.attributes.position.needsUpdate = true;
  // ampoules, néon, flèche, éclairage spécial
  const fast = winning ? 6 : 1.2, on = Math.floor(t * fast * 2) % 2;
  M.bulbA.emissiveIntensity = on ? 1.8 : .25; M.bulbB.emissiveIntensity = on ? .25 : 1.8;
  xmasMats.forEach((m, k) => m.emissiveIntensity = .9 + Math.sin(t * (winning ? 9 : 2.2) + k * 1.6) * .7);
  for (const s of smoke) {
    const k = (s.userData.k + t * .06) % 1;
    s.position.set(3.6 + Math.sin(k * 5 + s.userData.k * 9) * .3 + k * 1.6, H_CHIMNEY + k * 7, -20 - k * .8);
    s.scale.setScalar(.6 + k * 2.6); s.material.opacity = .45 * Math.sin(k * Math.PI);
  }
  signMat.emissiveIntensity = (t % 4.3 > 4.0 && t % .2 < .1) ? .4 : 1.5; // grésillement
  alertSprite.position.y = 2.02 + Math.abs(Math.sin(t * 4)) * .08;
  // personnages : respiration, tête qui suit le joueur, le caissier fait signe tant qu'il a le jeton
  for (const p of people) {
    p.torso.scale.y = 1 + Math.sin(t * 1.6 + p.g.id) * .012;
    const local = p.g.worldToLocal(camera.position.clone());
    const yaw = clamp(Math.atan2(local.x, local.z), -1, 1);
    p.head.rotation.y += (yaw - p.head.rotation.y) * Math.min(1, dt * 3);
    p.head.rotation.x += (clamp(-Math.atan2(local.y - 1.62, Math.hypot(local.x, local.z)), -.3, .3) - p.head.rotation.x) * Math.min(1, dt * 3);
    const waving = p.waving && alertSprite.visible && phase === "inside";
    p.arms[1].rotation.z += ((waving ? 2.6 + Math.sin(t * 7) * .35 : .12) - p.arms[1].rotation.z) * Math.min(1, dt * 5);
  }
  arrowSprite.position.y = 3.05 + Math.abs(Math.sin(t * 3.5)) * .12;
  specialLight.intensity = teasing ? 4 + Math.sin(t * 25) * 3 : winning ? 4 + Math.sin(t * 12) * 2 : 3;
  slotMat.emissiveIntensity = phase === "machine" && !inserted ? .7 + Math.sin(t * 3) * .5 : 0; // respiration douce
  knobMat.emissiveIntensity = inserted && !spun ? 1 + Math.sin(t * 7) : 0;
  if (ticketReady) ticket.material.emissiveIntensity = Math.abs(Math.sin(t * 3)) * .06; // très léger, juste pour attirer l'œil
  if (winning) for (const r of reels) r.mat.color.setScalar(.82 + Math.abs(Math.sin(t * 5)) * .5); // les 💈 pulsent
  composer.render();
});

/* =============================== Démarrage =============================== */
place(V(0, 16, 40), V(0, 3, -10));
scene.traverse(o => {
  if (!o.isMesh) return;
  o.receiveShadow = true;
  o.castShadow = !o.userData.noShadow && !(o.material.transparent);
});
window.__ready3d = true;
const play = $("#play");
play.disabled = false; play.textContent = "▶ Commencer";
play.onclick = () => { play.disabled = true; start(); };
