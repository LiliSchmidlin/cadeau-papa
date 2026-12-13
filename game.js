"use strict";
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const keys = new Set();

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
  step()   { this.tone(75 + Math.random() * 20, .08, "sine", .18); this.noise(.05, 300, .05); },
  door()   { this.noise(1, 450, .18); this.tone(95, .7, "triangle", .15); },
  whoosh() { this.noise(.7, 1400, .12); },
  pickup() { [660, 880, 1320].forEach((f, k) => this.tone(f, .18, "triangle", .1, k * .08)); },
  coin()   { this.tone(1900, .15, "triangle", .12); this.tone(2600, .3, "triangle", .1, .07); },
  buzz()   { this.tone(110, .25, "sawtooth", .08); },
  tick(i)  { this.tone(900 + i * 160, .03, "square", .02); },
  ratchet(){ this.tone(420, .02, "square", .04); },
  thunk()  { this.tone(110, .18, "triangle", .3); this.tone(65, .25, "sine", .3); },
  tease()  { [0, .15, .3].forEach(w => this.tone(660, .1, "square", .03, w)); },
  win()    { [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, k) => this.tone(f, .3, "triangle", .14, k * .11));
             for (let k = 0; k < 16; k++) this.tone(1800 + Math.random() * 1000, .08, "sine", .05, .9 + k * .07); },
  print()  { for (let k = 0; k < 26; k++) this.tone(170 + Math.random() * 50, .06, "sawtooth", .025, k * .1); },
};
$("#mute").onclick = e => {
  muted = !muted;
  e.currentTarget.textContent = muted ? "🔇" : "🔊";
  e.currentTarget.setAttribute("aria-pressed", muted);
};

/* =============================== Interface : objectif, dialogues, scènes =============================== */
function setGoal(text) {
  const o = $("#objective");
  $("#goal").textContent = text;
  o.classList.remove("flash"); void o.offsetWidth; o.classList.add("flash");
}

let dlgNext = null; // avance le dialogue en cours (clic, Entrée, Espace)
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
      if (!full) { full = true; clearInterval(timer); out.textContent = text; return; } // 1er clic : affiche tout
      dlgNext = null; box.classList.remove("open"); resolve();
    };
  });
}
async function talk(lines) { for (const [who, text] of lines) await say(who, text); }
$("#dialog").addEventListener("click", () => dlgNext?.());

const LEFT = ["arrowleft", "q", "a"], RIGHT = ["arrowright", "d"];
addEventListener("keydown", e => {
  if ((e.key === "Enter" || e.key === " ") && dlgNext) { e.preventDefault(); dlgNext(); return; }
  const k = e.key.toLowerCase();
  if (LEFT.includes(k)) keys.add("left");
  if (RIGHT.includes(k)) keys.add("right");
});
addEventListener("keyup", e => {
  const k = e.key.toLowerCase();
  if (LEFT.includes(k)) keys.delete("left");
  if (RIGHT.includes(k)) keys.delete("right");
});

async function goTo(id) {
  $("#fade").classList.add("on"); await sleep(650);
  $$(".scene").forEach(s => s.classList.toggle("active", s.id === id));
  document.body.dataset.scene = id;
  $("#fade").classList.remove("on"); await sleep(300);
}

function makeSnow(el, n) {
  el.innerHTML = Array.from({ length: n }, () =>
    `<i style="left:${Math.random() * 100}%;font-size:${6 + Math.random() * 10}px;animation-duration:${6 + Math.random() * 8}s;animation-delay:-${Math.random() * 14}s">❄</i>`
  ).join("");
}
$$(".bulbs").forEach(b => b.innerHTML = '<i class="bulb"></i>'.repeat(16));

/* =============================== 1. La rue =============================== */
makeSnow($("#street .snow"), 70);

// Un sapin / épicéa : silhouette en étages dentelés, neige sur le haut de chaque branche (côté lune plus éclairé)
function tree(x, base, h, fill, snow) {
  const n = 5 + (h > 250) * 2, w = h * (.36 + Math.random() * .12), trunk = h * .035;
  const tier = i => {
    const y = base - h * .1 - h * .82 * (1 - (i + 1) / n);
    const hw = w / 2 * (.18 + .82 * (i + 1) / n) * (.9 + Math.random() * .2);
    return { y, hw };
  };
  const T = Array.from({ length: n }, (_, i) => tier(i));
  const left = T.flatMap(({ y, hw }, i) => i < n - 1 ? [[x - hw, y], [x - hw * .35, y - h * .045]] : [[x - hw, y]]);
  const right = T.slice().reverse().flatMap(({ y, hw }, i) => i > 0 ? [[x + hw * .35, y - h * .045], [x + hw, y]] : [[x + hw, y]]);
  const yl = T[n - 1].y, pts = [[x, base - h], ...left, [x - trunk, yl], [x - trunk, base], [x + trunk, base], [x + trunk, yl], ...right];
  let svg = `<path d="M${pts.map(p => p.map(v => v.toFixed(1)).join(",")).join("L")}Z" fill="${fill}"/>`;
  if (snow) for (const { y, hw } of T) {
    svg += `<path d="M${x - hw},${y}L${x - hw * .62},${y - h * .05}L${x - hw * .3},${y - h * .05}Z" fill="#e4ecf8" opacity="${snow}"/>`
         + `<path d="M${x + hw},${y}L${x + hw * .62},${y - h * .05}L${x + hw * .3},${y - h * .05}Z" fill="#e4ecf8" opacity="${snow * .5}"/>`;
  }
  return svg;
}
function forest() {
  let back = "", front = "";
  for (let x = -20; x < 1620; x += 18 + Math.random() * 20) back += tree(x, 600, 90 + Math.random() * 90, "#1c2e47", .22);   // lointain
  for (let x = -20; x < 1620; x += 45 + Math.random() * 45) back += tree(x, 600, 190 + Math.random() * 230, "#101d30", .4); // milieu
  for (let x = 480; x < 1120; x += 55 + Math.random() * 40) back += tree(x, 600, 480 + Math.random() * 110, "#182b45", .5); // derrière le chalet, dépassent du toit
  for (const [a, b] of [[-60, 330], [1270, 1660]])                                                                      // premier plan, sur les côtés
    for (let x = a; x < b; x += 80 + Math.random() * 60) front += tree(x, 640, 380 + Math.random() * 200, "#070e18", .55);
  $("#forest-back").innerHTML = back;
  $("#forest-front").innerHTML = front;
}
forest();
let doorsOpen = false;
$("#doors").addEventListener("click", async () => {
  if (doorsOpen) return; doorsOpen = true;
  sfx.init(); sfx.door();
  $("#street").classList.add("open");
  await sleep(1300);
  const d = $("#doors").getBoundingClientRect();
  $("#street").style.transformOrigin = `${d.x + d.width / 2}px ${d.y + d.height * .6}px`;
  sfx.whoosh(); $("#street").classList.add("enter");
  await sleep(1050); // le zoom continue pendant le fondu au noir
  await goTo("hall");
  hallStart();
});

/* =============================== 2. La salle =============================== */
const HALL = [
  { type: "cashier" },
  { type: "machine", sign: "HORS SERVICE", c: "#4a4a4a", syms: ["🍋", "🍋", "❌"],
    lines: [["Papa", "« Hors service »… Elle doit être en panne depuis 1998."]] },
  { type: "machine", sign: "MÉGA CHAUSSETTES", c: "#1f6f4a", syms: ["🧦", "🧦", "🧦"],
    lines: [["Papa", "Gros lot : une paire de chaussettes."], ["Papa", "J'en ai déjà reçu l'an dernier… on passe."]] },
  { type: "machine", sign: "RÉSERVÉE", c: "#6a1b9a", syms: ["🍒", "7️⃣", "🍒"], npc: "🧔",
    lines: [["Le monsieur", "Hé ! C'est MA machine, je suis là depuis 18 h !"],
            ["Le monsieur", "Par contre, il paraît qu'il y en a une à ton nom, tout au fond de la salle…"]] },
  { type: "machine", sign: "PULL MOCHE", c: "#b71c1c", syms: ["🎄", "🦌", "🎄"],
    lines: [["Papa", "Gros lot : un pull de Noël qui clignote."], ["Papa", "Tentant… mais non."]] },
  { type: "machine", sign: "S-WORKS", c: "#1d1d1d", syms: ["🚲", "🚲", "🔒"],
    lines: [["Papa", "Un vélo S-Works… le rêve !"], ["Papa", "Mais elle est fermée par un cadenas. Ce sera pour une autre fois."]] },
  { type: "special" },
];
const SPACING = 340, START = 360, SPEED = .55; // vitesse en px/ms
const world = $("#world"), hall = $("#hall");
let worldW = 0, zoomW = 1, camX = 0, dir = 0, target = null, onArrive = null;
let locked = true, hallOn = false, hasToken = false;

function buildHall() {
  let x = START, items = "";
  HALL.forEach((it, i) => {
    it.x = x;
    x += SPACING + (HALL[i + 1]?.type === "special" ? 120 : 0);
    if (it.type === "cashier") {
      items += `<button class="cashier alert" data-i="${i}" style="left:${it.x}px" aria-label="Parler au caissier">
        <span class="cashier-sign">CAISSE</span>
        <span class="cashier-booth"><span class="cashier-window"><span class="cashier-npc">🤵</span></span><span class="desk"></span></span></button>`;
      return;
    }
    const sp = it.type === "special", syms = sp ? ["❓", "❓", "❓"] : it.syms, sign = sp ? "RÉSERVÉE À PAPA" : it.sign;
    items += `<button class="mini${sp ? " special" : ""}" data-i="${i}" style="left:${it.x}px;--c:${it.c || "#14305a"}" aria-label="Machine ${sign}">
      ${sp ? `<span class="arrow-here">▼ C'EST ICI ▼</span>` : ""}
      <span class="mini-sign">${sign}</span>
      <span class="mini-cab">
        <span class="mini-head"><span class="mini-bulbs">${"<i></i>".repeat(7)}</span>${sp ? "JACKPOT" : "★ 777 ★"}</span>
        <span class="mini-screen">${syms.map(s => `<span>${s}</span>`).join("")}</span>
        <span class="mini-panel"></span>
      </span>
      <span class="mini-lever"></span>
      ${it.npc ? `<span class="npc">${it.npc}</span>` : ""}</button>`;
  });
  worldW = x + 300;
  let deco = "";
  for (let lx = 190; lx < worldW; lx += SPACING) deco += `<span class="lamp" style="left:${lx}px"></span>`;
  deco += `<span class="wall-sign" style="left:${START + SPACING * 1.5}px">JACKPOT DE NOËL AU FOND →</span>`;
  deco += `<span class="wall-sign" style="left:${START + SPACING * 4.5}px">PAPA, C'EST PAR LÀ →</span>`;
  world.style.width = worldW + "px";
  world.innerHTML = `<div class="wall"></div><div class="floor"></div>${deco}${items}`;
}

function fitHall() { zoomW = innerHeight / 800; world.style.zoom = zoomW; } // la salle fait 800px de haut "virtuels"

let lastT = 0, lastStep = 0;
function loop(now) {
  if (!hallOn) return;
  const dt = Math.min(50, now - (lastT || now)); lastT = now;
  const vw = innerWidth / zoomW, min = vw / 2, max = Math.max(min, worldW - vw / 2);
  let d = 0;
  if (!locked) {
    d = dir || (keys.has("right") - keys.has("left"));
    if (d) { target = null; onArrive = null; }
    else if (target !== null) {
      const t = clamp(target, min, max);
      if (Math.abs(t - camX) <= SPEED * dt) {
        camX = t; target = null;
        const cb = onArrive; onArrive = null; cb?.();
      } else d = Math.sign(t - camX);
    }
  }
  const prev = camX;
  camX = clamp(camX + d * SPEED * dt, min, max);
  const moving = Math.abs(camX - prev) > .01;
  if (moving && now - lastStep > 320) { sfx.step(); lastStep = now; }
  const bob = moving ? -Math.abs(Math.sin(now / 160)) * 6 : 0; // balancement de la marche
  world.style.transform = `translate(${(vw / 2 - camX).toFixed(1)}px,${bob.toFixed(1)}px)`;
  requestAnimationFrame(loop);
}

world.addEventListener("click", e => {
  const el = e.target.closest("[data-i]");
  if (!el || locked) return;
  sfx.init();
  const it = HALL[el.dataset.i];
  target = it.x; onArrive = () => interact(it, el);
});
for (const [id, d] of [["#walk-left", -1], ["#walk-right", 1]]) {
  const b = $(id);
  b.addEventListener("pointerdown", () => { sfx.init(); dir = d; });
  for (const ev of ["pointerup", "pointerleave", "pointercancel"]) b.addEventListener(ev, () => dir = 0);
}

// ambiance : une machine au hasard "tourne" de temps en temps
setInterval(() => {
  if (!hallOn) return;
  const screens = $$(".mini:not(.special) .mini-screen");
  const s = screens[Math.random() * screens.length | 0];
  s?.classList.remove("spin"); void s?.offsetWidth; s?.classList.add("spin");
}, 1400);

async function hallStart() {
  hallOn = true;
  camX = HALL[0].x + 160;
  requestAnimationFrame(loop);
  await sleep(500);
  await talk([["Caissier", "Bonsoir Monsieur ! Bienvenue au Casino Royal Palace."],
              ["Caissier", "Approchez donc, j'ai quelque chose pour vous."]]);
  setGoal("Va voir le caissier 🤵 (clique sur lui)");
  hall.classList.add("ready");
  locked = false;
}

async function interact(it, el) {
  locked = true;
  if (it.type === "cashier") await cashier(el);
  else if (it.type === "special") {
    if (!hasToken) {
      await talk([["Papa", "« Réservée à Papa »… c'est pour moi, ça !"],
                  ["Papa", "Mais il me faut un jeton. Le caissier, à l'entrée, en a peut-être un."]]);
    } else {
      await talk([["Papa", "« Réservée à Papa »… C'est forcément pour moi !"]]);
      return enterMachine(); // on ne déverrouille pas : on quitte la salle
    }
  } else await talk(it.lines);
  locked = false;
}

async function cashier(el) {
  if (hasToken) return talk([["Caissier", "Votre machine vous attend tout au fond de la salle, sur la droite. Bonne chance !"]]);
  await talk([["Caissier", "Deux charmantes demoiselles, Lili et Léa, ont laissé ceci à votre nom…"]]);
  hasToken = true;
  el.classList.remove("alert");
  $("#pocket").classList.add("has");
  sfx.pickup();
  await talk([["★", "Tu as reçu 1 jeton spécial !"],
              ["Caissier", "Elles ont dit qu'une machine vous attendait au fond de la salle. À vous de jouer !"]]);
  setGoal("Trouve ta machine, tout au fond de la salle →");
}

async function enterMachine() {
  hallOn = false;
  sfx.whoosh(); hall.classList.add("zoom-in");
  await sleep(700);
  await goTo("machine");
  fitStage();
  $("#slot").classList.add("wait");
  setGoal("Glisse le jeton dans la fente de la machine");
}

/* =============================== 3. La machine =============================== */
const WIN = "💈"; // le coupon Momo Barber : c'est TOUJOURS le résultat
const SYMBOLS = ["🚲", WIN, "🎁", "🍾", "🍝", "⭐", "🍒"]; // 🚲 = vélo S-Works VTT
const H = 96;                         // hauteur d'une case (= .cell)
const DURATIONS = [1900, 2700, 4300]; // le 3e rouleau traîne pour le suspense
const rnd = () => SYMBOLS[Math.random() * SYMBOLS.length | 0];
const rndNot = x => { let s; do s = rnd(); while (s === x); return s; };
const msg = t => $("#msg").textContent = t;

function fitStage() { $(".stage").style.zoom = Math.min(1, (innerHeight - 90) / 880, (innerWidth - 16) / 520); }

const reels = [0, 1, 2].map(() => {
  const el = document.createElement("div"); el.className = "reel";
  const strip = document.createElement("div"); strip.className = "strip";
  el.append(strip); $("#reels").append(el);
  const r = { el, strip, vis: [rnd(), rndNot(WIN), rnd()] };
  render(r, r.vis); return r;
});
function render(r, list) { r.strip.innerHTML = list.map(s => `<div class="cell">${s}</div>`).join(""); }

const easeOut = t => 1 - (1 - t) ** 3;
function spinReel(r, i, D) {
  // 3 symboles visibles + défilement aléatoire + [voisin, 💈, voisin] + 1 case de marge pour le rebond
  const list = [...r.vis, ...Array.from({ length: Math.round(D / 55) }, rnd), rndNot(WIN), WIN, rndNot(WIN), rnd()];
  render(r, list);
  const dist = (list.length - 4) * H, over = 24, KICK = 140, SETTLE = 320;
  return new Promise(done => {
    const t0 = performance.now(); let last = 0, lastIdx = 0, lastTick = 0, thunked = false;
    requestAnimationFrame(function frame(now) {
      const t = now - t0;
      let p;
      if (t < KICK)   p = -16 * Math.sin(Math.PI * t / KICK);                         // petit recul au départ
      else if (t < D) p = (dist + over) * easeOut((t - KICK) / (D - KICK));            // défilement
      else            p = dist + over * (1 - easeOut(Math.min(1, (t - D) / SETTLE))); // rebond
      r.strip.style.transform = `translateY(${-p}px)`;
      r.strip.style.filter = `blur(${Math.min(Math.abs(p - last) / 14, 5).toFixed(1)}px)`; // flou de vitesse
      last = p;
      const idx = Math.floor(p / H);
      if (idx !== lastIdx && now - lastTick > 45) { sfx.tick(i); lastTick = now; }
      lastIdx = idx;
      if (t >= D && !thunked) { thunked = true; sfx.thunk(); }
      if (t < D + SETTLE) return requestAnimationFrame(frame);
      r.strip.style.filter = "none";
      r.vis = list.slice(-4, -1);
      r.strip.children[list.length - 3].classList.add("hit");
      done();
    });
  });
}

/* --- Le jeton : glisser dans la fente (ou simple clic) --- */
const coin = $("#coin"), lever = $("#lever"), ticket = $("#ticket");
let inserted = false, spun = false, busy = false, cd = null, off = { x: 0, y: 0 };

coin.addEventListener("pointerdown", e => {
  if (inserted) return;
  sfx.init();
  cd = { x: e.clientX - off.x, y: e.clientY - off.y, sx: e.clientX, sy: e.clientY };
  coin.setPointerCapture(e.pointerId); coin.classList.add("dragging");
});
coin.addEventListener("pointermove", e => {
  if (!cd) return;
  off = { x: e.clientX - cd.x, y: e.clientY - cd.y };
  coin.style.translate = `${off.x}px ${off.y}px`;
});
coin.addEventListener("pointerup", e => {
  if (!cd) return;
  const tap = Math.hypot(e.clientX - cd.sx, e.clientY - cd.sy) < 6;
  cd = null; coin.classList.remove("dragging");
  const c = coin.getBoundingClientRect(), s = $("#slot").getBoundingClientRect();
  const cx = c.x + c.width / 2, cy = c.y + c.height / 2;
  const near = cx > s.left - 40 && cx < s.right + 40 && cy > s.top - 40 && cy < s.bottom + 40;
  if (tap || near) insertCoin();
  else { off = { x: 0, y: 0 }; coin.style.translate = ""; } // retour à sa place
});
coin.addEventListener("click", e => { if (e.detail === 0) insertCoin(); }); // clavier

async function insertCoin() {
  if (inserted) return; inserted = true;
  const c = coin.getBoundingClientRect(), s = $("#slot").getBoundingClientRect();
  const bx = c.x + c.width / 2 - off.x, by = c.y + c.height / 2 - off.y; // centre du jeton sans déplacement
  coin.classList.add("in");
  coin.style.translate = `${s.x + s.width / 2 - bx}px ${s.y + s.height / 2 - by}px`;
  await sleep(650);
  sfx.coin();
  coin.hidden = true;
  $("#pocket").classList.remove("has");
  $("#slot").classList.remove("wait");
  $("#credit").textContent = "1";
  msg("TIRE LE LEVIER");
  lever.classList.add("ready");
  setGoal("Tire le levier vers le bas !");
}

/* --- Le levier : glisser vers le bas, ou clic / Entrée --- */
let drag = null;
const setPull = p => lever.style.setProperty("--p", p);
async function autoPull() {
  if (busy || spun) return;
  sfx.init(); setPull(1); sfx.ratchet();
  await sleep(260); setPull(0); spin();
}
lever.addEventListener("pointerdown", e => {
  if (busy || spun) return;
  sfx.init();
  drag = { y: e.clientY, p: 0 }; lever.setPointerCapture(e.pointerId); lever.classList.add("dragging");
});
lever.addEventListener("pointermove", e => {
  if (!drag) return;
  const p = clamp((e.clientY - drag.y) / 150, 0, 1);
  if ((p * 8 | 0) !== (drag.p * 8 | 0)) sfx.ratchet(); // crans du levier
  drag.p = p; setPull(p);
});
lever.addEventListener("pointerup", () => {
  if (!drag) return;
  const p = drag.p; drag = null; lever.classList.remove("dragging");
  if (p < .05) autoPull();            // simple clic
  else { setPull(0); if (p > .7) spin(); }
});
lever.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); autoPull(); } });

async function spin() {
  if (busy || spun) return;
  if (!inserted) { sfx.buzz(); msg("INSÈRE UN JETON"); return; }
  busy = spun = true;
  lever.classList.remove("ready");
  $("#credit").textContent = "0";
  msg("BONNE CHANCE…"); setGoal("…");
  const runs = reels.map((r, i) => spinReel(r, i, DURATIONS[i]));
  await runs[1];
  reels[2].el.classList.add("tease"); msg("ENCORE UN…"); sfx.tease();
  await runs[2];
  reels[2].el.classList.remove("tease");
  $("#machine").classList.add("win"); msg("★ JACKPOT ★"); sfx.win(); confetti();
  await sleep(1100);
  ticket.classList.add("out"); sfx.print(); msg("RÉCUPÈRE TON TICKET !");
  await sleep(2800);
  ticket.classList.add("grab");
  setGoal("Prends ton ticket ! (clique dessus)");
}

/* =============================== 4. Le cadeau =============================== */
ticket.addEventListener("click", async () => {
  if (!ticket.classList.contains("grab")) return;
  ticket.classList.remove("grab");
  sfx.pickup();
  await goTo("final");
  makeSnow($("#final .snow"), 60);
  sfx.win(); confetti();
});
$("#replay").onclick = () => location.reload();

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
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c;
      ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
    }
    if (now - t0 < 5000) requestAnimationFrame(f); else ctx.clearRect(0, 0, c.width, c.height);
  });
}

/* =============================== Démarrage =============================== */
buildHall(); fitHall(); fitStage();
addEventListener("resize", () => { fitHall(); fitStage(); });
