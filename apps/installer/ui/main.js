// Freewrite Setup page (issue #156): splash, intro over the blurred desktop,
// then the skin with its pages. The Rust side (src-tauri/src/main.rs) does the
// real work; outside Tauri (`pnpm --filter @freewrite/installer preview`) a
// mock backend fakes it, so the page can be worked on in a browser.
import { CURSOR_SKINS } from "../../web/src/features/cursors/cursorSkins";
import { TrailRenderer, resolveTrail } from "../../web/src/features/cursors/cursorTrails";
import { createStripes, STRIPES_BY_SKIN } from "./stripes";

const $ = (id) => document.getElementById(id);
const stage = $("stage"), skin = $("skin"), card = $("card"), fx = $("fx"), g = fx.getContext("2d"), desk = $("desk");
const R1 = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Set once there is an invite link; the Discord button stays hidden until then. */
const DISCORD_URL = "";

// --- Backend ------------------------------------------------------------------------

const T = window.__TAURI__;
const mock = {
  listeners: {},
  async invoke(cmd, args) {
    if (cmd === "info") return { version: "dev", demo: true, defaultDir: "C:\\Users\\you\\AppData\\Local\\Programs\\Freewrite", requiredBytes: 320e6 };
    if (cmd === "load_settings") { try { return JSON.parse(localStorage.getItem("fwsetup") || "{}"); } catch { return {}; } }
    if (cmd === "save_settings") { try { localStorage.setItem("fwsetup", JSON.stringify(args.settings)); } catch {} return; }
    if (cmd === "install") {
      let p = 0;
      const files = ["resources/app.asar", "Freewrite.exe", "locales/en-US.pak", "resources/LICENSE.txt", "Uninstall Freewrite.exe"];
      const t = setInterval(() => {
        p = Math.min(100, p + 2);
        mock.emit("install-progress", { percent: p, file: files[(p / 2) % files.length] });
        if (p >= 100) { clearInterval(t); mock.emit("install-done", { ok: true, message: "" }); }
      }, 70);
      return;
    }
    if (cmd === "open_url") { window.open(args.url, "_blank", "noopener"); return; }
    if (cmd === "quit") { document.body.innerHTML = ""; return; }
    return null;
  },
  emit(name, payload) { (mock.listeners[name] || []).forEach((f) => f({ payload })); },
  listen(name, f) { (mock.listeners[name] ||= []).push(f); },
};
const invoke = (cmd, args) => (T ? T.core.invoke(cmd, args) : mock.invoke(cmd, args));
const listen = (name, f) => (T ? T.event.listen(name, f) : mock.listen(name, f));
const win = T ? T.window.getCurrentWindow() : null;
if (!T) {
  // Browser preview: paint a stand-in desktop so the transparent window shows something.
  const c = document.createElement("canvas"); c.width = 640; c.height = 400;
  const x = c.getContext("2d"), gr = x.createLinearGradient(0, 0, 0, 400);
  gr.addColorStop(0, "#5aa9e6"); gr.addColorStop(0.6, "#b6e3c6"); gr.addColorStop(0.61, "#5c9e5e"); gr.addColorStop(1, "#3f7d48");
  x.fillStyle = gr; x.fillRect(0, 0, 640, 400); x.fillStyle = "#f4f6fb"; x.fillRect(40, 60, 220, 150);
  document.body.style.background = `url(${c.toDataURL()}) center/cover`;
  desk.src = c.toDataURL();
}

let info = { version: "", demo: true, defaultDir: "", requiredBytes: 0 };
let settings = { skipIntro: false, muted: false };
const saveSettings = () => invoke("save_settings", { settings });
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const rm = () => reducedMotion;
if (rm()) document.body.classList.add("rm");

// --- Skin (one of the app's themes, at random every run) -------------------------------

const SKINS = ["default", "frutiger", "gradients", "pc98"];
// Preview only: #<skin>-<picture>, with an optional stripes style (e.g. #pc98-2, #default-1-glass), picks them instead of chance.
const forced = !T && /^#(\w+)-(\d)(?:-(\w+))?$/.exec(location.hash);
const skinId = forced && SKINS.includes(forced[1]) ? forced[1] : pick(SKINS);
document.documentElement.dataset.t = skinId;
$("tlogo").src = skinId === "default" ? "assets/spark.webp" : `assets/logo-${skinId}.webp`;
const css = (k) => getComputedStyle(document.documentElement).getPropertyValue(k).trim();

// --- Audio --------------------------------------------------------------------------------

let ac = null, master, music, an, paused = false, songNode = null;
const song = new Audio("assets/freewrite-installer-theme.mp3");
song.loop = true;
song.preload = "auto";
function audio() {
  if (ac) return ac;
  try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch { return null; }
  master = ac.createGain(); master.connect(ac.destination);
  music = ac.createGain(); music.gain.value = 0.6;
  an = ac.createAnalyser(); an.fftSize = 2048;
  music.connect(an); an.connect(master);
  return ac;
}
// UI sounds: soft CC0 samples (Kenney "Interface Sounds", Pixel Level Beginner pops), see assets/CREDITS.md.
const SFX_FILES = ["click", "next", "back", "tick", "burst", "done", "error", "sparkle", "pop-1", "pop-2", "pop-3", "pop-4"];
const buffers = {};
let sfxLoading = null;
function loadSfx() {
  sfxLoading ||= Promise.all(SFX_FILES.map((n) => fetch(`assets/sfx/${n}.ogg`).then((r) => r.arrayBuffer()).then((b) => ac.decodeAudioData(b)).then((d) => (buffers[n] = d)).catch(() => {})));
  return sfxLoading;
}
/** Plays a sample with a tiny random pitch wobble so repeated clicks feel alive. */
function play(name, { gain = 0.5, rate = 1, delay = 0 } = {}) {
  if (!audio()) return;
  const b = buffers[name];
  if (!b) { loadSfx().then(() => buffers[name] && play(name, { gain, rate, delay })); return; }
  const src = ac.createBufferSource(), v = ac.createGain();
  src.buffer = b; src.playbackRate.value = rate * (0.97 + Math.random() * 0.06);
  v.gain.value = gain;
  src.connect(v).connect(master); src.start(ac.currentTime + delay);
}
const ui = {
  click: () => play("click", { gain: 0.45 }),
  tick: () => play("tick", { gain: 0.2 }),
  page: () => play("next", { gain: 0.55 }),
  back: () => play("back", { gain: 0.55, rate: 0.9 }),
  sparkle: () => play("sparkle", { gain: 0.4 }),
  boom: () => play("burst", { gain: 0.6 }),
  pop: (i) => play(`pop-${(i % 4) + 1}`, { gain: 0.4, rate: [1, 1.12, 1.26, 1.5, 1.68][i % 5] }),
  finish: () => play("done", { gain: 0.6 }),
  error: () => play("error", { gain: 0.55 }),
};

// Splash jingle; the theme starts once it has finished.
const jingle = new Audio("assets/freewrite-jingle.ogg");
jingle.preload = "auto";
let jingleNode = null, jinglePlaying = false;
function playJingle() {
  if (!audio()) return false;
  ac.resume();
  if (!jingleNode) {
    try { jingleNode = ac.createMediaElementSource(jingle); const g = ac.createGain(); g.gain.value = 0.5; jingleNode.connect(g).connect(an); } catch {}
  }
  jinglePlaying = true;
  jingle.onended = () => { jinglePlaying = false; startMusic(); };
  jingle.play().catch(() => { jinglePlaying = false; });
  return true;
}
function startMusic() {
  if (!audio()) return;
  ac.resume();
  loadSfx();
  if (!songNode) { try { songNode = ac.createMediaElementSource(song); songNode.connect(music); } catch {} }
  if (paused || jinglePlaying) return;
  song.play().catch(() => {}); setPlay();
}
/** Pause is the only music control; it is remembered for next time (settings.muted). */
const icon = (d) => `<span class="ic" style="--m:url(&quot;data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path d='${d}'/></svg>`)}&quot;)"></span>`;
const PLAY = "M7 4v16l13-8z", PAUSE = "M6 4h4v16H6zm8 0h4v16h-4z";
function setPlay() {
  $("play").innerHTML = icon(paused ? PLAY : PAUSE);
  $("play").title = paused ? "Play" : "Pause";
  $("pstate").textContent = paused ? "Paused" : "Playing";
}
$("play").onclick = () => {
  paused = !paused;
  if (paused) { song.pause(); if (jinglePlaying) { jingle.pause(); jinglePlaying = false; } } else startMusic();
  settings.muted = paused; saveSettings(); setPlay(); ui.click();
};

// --- One-sided mono audio line, outside the window's right edge ----------------------------

const cv = $("viz"), cx = cv.getContext("2d");
let td = null, ph = 0;
function drawViz() {
  const w = cv.clientWidth, h = cv.clientHeight, dpr = devicePixelRatio || 1;
  if (!w) return;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  cx.setTransform(dpr, 0, 0, dpr, 0, 0); cx.clearRect(0, 0, w, h);
  const a1 = css("--a1"), a3 = css("--a3");
  const gr = cx.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, "#fff"); gr.addColorStop(0.4, a1); gr.addColorStop(1, a3);
  const live = an && !paused;
  if (an) { td = td || new Uint8Array(an.fftSize); an.getByteTimeDomainData(td); }
  ph += 0.04;
  const n = 140, pts = [];
  for (let i = 0; i <= n; i++) {
    let v;
    if (live) { let s = 0; const k = Math.floor((i / n) * (td.length - 8)); for (let j = 0; j < 8; j++) s += Math.abs(td[k + j] - 128); v = Math.min(1, (s / 8 / 128) * (rm() ? 1.2 : 3)); }
    else v = (Math.sin(i * 0.22 + ph) * 0.5 + 0.5) * 0.06;
    pts.push([2 + v * (w - 6), (i / n) * h]);
  }
  for (const [lw, al, bl] of [[7, 0.25, 14], [2.2, 1, 0]]) {
    cx.beginPath(); cx.lineWidth = lw; cx.globalAlpha = al; cx.strokeStyle = gr; cx.shadowColor = a1; cx.shadowBlur = bl;
    pts.forEach(([x, y], i) => (i ? cx.lineTo(x, y) : cx.moveTo(x, y))); cx.stroke();
  }
  cx.globalAlpha = 0.5; cx.shadowBlur = 0; cx.fillStyle = "#fff"; cx.fillRect(0, 0, 1.5, h); cx.globalAlpha = 1;
}

// --- Sky inside the window: one of the background pictures, tinted to the skin's theme --------
// Each run picks a picture and a theme at random; the theme recolors the picture
// (PC-98 also pixelates it), and stars, a plexus web and sparkles drift on top.

const sky = $("sky"), sg = sky.getContext("2d");
const BACKGROUNDS = ["assets/bg-1.webp", "assets/bg-2.webp", "assets/bg-3.webp"];
const bgImg = new Image();
bgImg.src = (forced && BACKGROUNDS[Number(forced[2]) - 1]) || pick(BACKGROUNDS);
const TINTS = {
  default: [["soft-light", 0.3, ["--sky2", "--sky3"]]],
  frutiger: [["color", 0.22, ["--sky2", "--a3"]], ["screen", 0.14, ["--sky4", "--sky4"]]],
  gradients: [["color", 0.4, ["--sky2", "--a3"]], ["soft-light", 0.25, ["--a1", "--a3"]]],
  pc98: [["color", 0.55, ["--sky3", "--a3"]], ["multiply", 0.25, ["--sky2", "--sky2"]]],
};
let bgLayer = null, bgKey = "";
/** The tinted picture, rendered once per window size (cover fit, 8% margin for the slow pan). */
function renderBackground(w, h) {
  const key = `${w}x${h}`;
  if (bgKey === key || !bgImg.complete || !bgImg.naturalWidth) return;
  const d = devicePixelRatio || 1, W = Math.round(w * 1.08 * d), H = Math.round(h * 1.08 * d);
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d");
  const s = Math.max(W / bgImg.naturalWidth, H / bgImg.naturalHeight), iw = bgImg.naturalWidth * s, ih = bgImg.naturalHeight * s;
  if (skinId === "pc98") {
    const px = document.createElement("canvas"); px.width = Math.max(1, Math.round(W / 6)); px.height = Math.max(1, Math.round(H / 6));
    const pg = px.getContext("2d"); pg.drawImage(bgImg, (px.width - iw / 6) / 2, (px.height - ih / 6) / 2, iw / 6, ih / 6);
    x.imageSmoothingEnabled = false; x.drawImage(px, 0, 0, W, H);
  } else x.drawImage(bgImg, (W - iw) / 2, (H - ih) / 2, iw, ih);
  for (const [op, al, [c1, c2]] of TINTS[skinId] || []) {
    const gr = x.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, css(c1)); gr.addColorStop(1, css(c2));
    x.globalCompositeOperation = op; x.globalAlpha = al; x.fillStyle = gr; x.fillRect(0, 0, W, H);
  }
  x.globalCompositeOperation = "source-over"; x.globalAlpha = 1;
  if (skinId === "pc98") { x.fillStyle = "#0000004d"; for (let y = 0; y < H; y += Math.max(2, Math.round(3 * d))) x.fillRect(0, y, W, Math.max(1, Math.round(d))); }
  bgLayer = c; bgKey = key;
}
bgImg.onload = () => (bgKey = "");

const STARS = Array.from({ length: 60 }, () => ({ x: Math.random(), y: Math.random() * 0.55, r: R1(0.4, 1.3), p: R1(0, 7), s: R1(1, 3) }));
const NODES = Array.from({ length: 26 }, () => ({ x: Math.random(), y: Math.random() * 0.7, vx: R1(-1, 1) * 0.00025, vy: R1(-1, 1) * 0.00018 }));
const SPARKS = Array.from({ length: 10 }, () => ({ x: Math.random(), y: Math.random() * 0.8, r: R1(3, 8), p: R1(0, 7) }));
let shoot = null;
function star4(c, x, y, r, a, col) {
  c.save(); c.globalAlpha = a; c.fillStyle = col; c.shadowColor = col; c.shadowBlur = r * 2; c.translate(x, y); c.beginPath();
  for (let i = 0; i < 8; i++) { const rr = i % 2 ? r * 0.22 : r, an2 = (i * Math.PI) / 4 - Math.PI / 2; c.lineTo(Math.cos(an2) * rr, Math.sin(an2) * rr); }
  c.fill(); c.restore();
}
function drawSky(now) {
  const w = sky.clientWidth, h = sky.clientHeight, d = devicePixelRatio || 1;
  if (!w) return;
  if (sky.width !== Math.round(w * d)) { sky.width = Math.round(w * d); sky.height = Math.round(h * d); }
  sg.setTransform(d, 0, 0, d, 0, 0);
  const t = now / 1000, motion = !rm();
  const [s1, a4, spark] = ["--sky1", "--a4", "--spark"].map(css);
  renderBackground(w, h);
  if (bgLayer) {
    // Slow drift across the 8% margin.
    const k = motion ? 0.5 + 0.5 * Math.sin(t * 0.05) : 0.5, k2 = motion ? 0.5 + 0.5 * Math.cos(t * 0.037) : 0.5;
    sg.drawImage(bgLayer, -w * 0.08 * k, -h * 0.08 * k2, w * 1.08, h * 1.08);
  } else { sg.fillStyle = s1; sg.fillRect(0, 0, w, h); }
  sg.fillStyle = "#fff";
  for (const s of STARS) { sg.globalAlpha = 0.2 + 0.6 * (0.5 + 0.5 * Math.sin(t * s.s + s.p)); sg.beginPath(); sg.arc(s.x * w, s.y * h, s.r, 0, 7); sg.fill(); }
  sg.globalAlpha = 1;
  if (motion) for (const n of NODES) { n.x += n.vx; n.y += n.vy; if (n.x < 0 || n.x > 1) n.vx *= -1; if (n.y < 0 || n.y > 0.7) n.vy *= -1; }
  sg.lineWidth = 0.8;
  for (let i = 0; i < NODES.length; i++) for (let j = i + 1; j < NODES.length; j++) {
    const A = NODES[i], B = NODES[j], dd = Math.hypot((A.x - B.x) * w, (A.y - B.y) * h), lim = w * 0.16;
    if (dd < lim) { sg.globalAlpha = (1 - dd / lim) * 0.35; sg.strokeStyle = a4; sg.beginPath(); sg.moveTo(A.x * w, A.y * h); sg.lineTo(B.x * w, B.y * h); sg.stroke(); }
  }
  sg.fillStyle = a4;
  for (const n of NODES) { sg.globalAlpha = 0.7; sg.beginPath(); sg.arc(n.x * w, n.y * h, 1.5, 0, 7); sg.fill(); }
  sg.globalAlpha = 1;
  for (const s of SPARKS) { const k = 0.5 + 0.5 * Math.sin(t * 1.3 + s.p); star4(sg, s.x * w, s.y * h, s.r * (0.6 + 0.6 * k), 0.25 + 0.6 * k, spark); }
  if (motion && !shoot && Math.random() < 0.004) shoot = { x: R1(0.1, 0.6), y: R1(0.05, 0.3), t };
  if (shoot) {
    const k = (t - shoot.t) / 0.9;
    if (k > 1) shoot = null;
    else {
      const x = (shoot.x + k * 0.35) * w, y = (shoot.y + k * 0.18) * h, lg = sg.createLinearGradient(x, y, x - w * 0.12, y - h * 0.06);
      lg.addColorStop(0, "#fff"); lg.addColorStop(1, "#fff0"); sg.strokeStyle = lg; sg.lineWidth = 2; sg.globalAlpha = 1 - k;
      sg.beginPath(); sg.moveTo(x, y); sg.lineTo(x - w * 0.12, y - h * 0.06); sg.stroke(); sg.globalAlpha = 1;
    }
  }
}

// --- The user's pointer: a random cursor skin with its matching trail ------------------------

const trailCanvas = $("trail");
const trail = new TrailRenderer(trailCanvas);
const pointerSkin = pick(CURSOR_SKINS);
const pointer = { kind: resolveTrail("auto", pointerSkin.id), color: css("--a1") || "#6f8bff" };
const fitTrail = () => trail.resize(innerWidth, innerHeight);
fitTrail();
addEventListener("resize", fitTrail);
document.documentElement.style.cursor = `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(pointerSkin.svg(pointer.color, "own"))}") ${pointerSkin.hotspot.x} ${pointerSkin.hotspot.y}, auto`;
addEventListener("pointermove", (e) => { if (!rm() && pointer.kind) trail.feed("own", e.clientX, e.clientY, pointer.kind, pointer.color); });
document.documentElement.addEventListener("pointerleave", () => trail.drop("own"));

// --- Pages -------------------------------------------------------------------------------------

const ICON = {
  install: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 7a3 3 0 1 1 0 6 3 3 0 0 1 0-6z",
  options: "M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.6 7.6 0 0 0-1.7-1L15 3h-4l-.4 2.9a7.6 7.6 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1c.5.4 1.1.7 1.7 1L11 21h4l.4-2.9c.6-.3 1.2-.6 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z",
  readme: "M3 5c3-1 6-1 9 1 3-2 6-2 9-1v14c-3-1-6-1-9 1-3-2-6-2-9-1z",
  web: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm6.9 6h-3a15 15 0 0 0-1.3-3.9A8 8 0 0 1 18.9 8zM12 4c.8 1.2 1.5 2.5 1.9 4h-3.8c.4-1.5 1.1-2.8 1.9-4zM4.3 14a8 8 0 0 1 0-4h3.4a16 16 0 0 0 0 4zm.8 2h3a15 15 0 0 0 1.3 3.9A8 8 0 0 1 5.1 16zm3-8h-3a8 8 0 0 1 4.3-3.9C8.8 5.3 8.4 6.6 8.1 8zM12 20c-.8-1.2-1.5-2.5-1.9-4h3.8c-.4 1.5-1.1 2.8-1.9 4zm2.3-6H9.7a14 14 0 0 1 0-4h4.6a14 14 0 0 1 0 4zm.3 5.9c.6-1.2 1-2.5 1.3-3.9h3a8 8 0 0 1-4.3 3.9zM16.3 14a16 16 0 0 0 0-4h3.4a8 8 0 0 1 0 4z",
  quit: "M11 2h2v10h-2zm6.4 2.6-1.4 1.4A7 7 0 1 1 8 6L6.6 4.6a9 9 0 1 0 10.8 0z",
};
const LINK_ICONS = {
  discord: '<path d="M19.6 5.3A17 17 0 0 0 15.4 4l-.5 1a15.7 15.7 0 0 0-5.8 0L8.6 4a17 17 0 0 0-4.2 1.3C1.7 9.3 1 13.2 1.3 17a17 17 0 0 0 5.2 2.6l1.1-1.8c-.6-.2-1.2-.5-1.7-.9l.4-.3a12 12 0 0 0 11.4 0l.4.3c-.5.4-1.1.7-1.7.9l1.1 1.8a17 17 0 0 0 5.2-2.6c.4-4.4-.7-8.3-2.7-11.7zM8.5 14.7c-1 0-1.9-.9-1.9-2.1s.8-2.1 1.9-2.1 1.9 1 1.9 2.1-.8 2.1-1.9 2.1zm7 0c-1 0-1.9-.9-1.9-2.1s.8-2.1 1.9-2.1 1.9 1 1.9 2.1-.8 2.1-1.9 2.1z"/>',
  itch: '<path d="M3 3h18l2 5c0 1.5-1.2 2.6-2.6 2.6S18 9.5 18 8c0 1.5-1.2 2.6-2.6 2.6S12.8 9.5 12.8 8c0 1.5-1.2 2.6-2.6 2.6S7.6 9.5 7.6 8c0 1.5-1.2 2.6-2.6 2.6S2.4 9.5 2.4 8L3 3zm1 9.2c.4.1.7.1 1 .1 1 0 1.9-.4 2.6-1 .7.6 1.6 1 2.6 1s1.9-.4 2.6-1c.7.6 1.6 1 2.6 1s1.9-.4 2.6-1c.7.6 1.6 1 2.6 1 .3 0 .6 0 1-.1V20c0 .6-.4 1-1 1H5c-.6 0-1-.4-1-1v-7.8z"/>',
  github: '<path d="M12 1.5a10.5 10.5 0 0 0-3.3 20.5c.5.1.7-.2.7-.5v-1.9c-2.9.6-3.5-1.3-3.5-1.3-.5-1.2-1.2-1.5-1.2-1.5-1-.7.1-.7.1-.7 1 .1 1.6 1.1 1.6 1.1.9 1.6 2.5 1.2 3.1.9.1-.7.4-1.2.7-1.4-2.3-.3-4.8-1.2-4.8-5.2 0-1.1.4-2.1 1.1-2.8-.1-.3-.5-1.4.1-2.8 0 0 .9-.3 2.9 1.1a10 10 0 0 1 5.2 0c2-1.4 2.9-1.1 2.9-1.1.6 1.4.2 2.5.1 2.8.7.8 1.1 1.7 1.1 2.8 0 4-2.5 4.9-4.8 5.2.4.3.7 1 .7 1.9v2.9c0 .3.2.6.7.5A10.5 10.5 0 0 0 12 1.5z"/>',
};
const LINKS = () =>
  `<div class="links">${[
    DISCORD_URL && ["discord", "Discord", DISCORD_URL, "#5865f2"],
    ["itch", "itch.io", "https://loupystudio-software.itch.io/freewrite", "#fa5c5c"],
    ["github", "GitHub", "https://github.com/Loupystudio-software/Freewrite", "#24292f"],
  ]
    .filter(Boolean)
    .map(([k, l, u, c]) => `<a href="${u}" style="--c:${c}"><svg viewBox="0 0 24 24">${LINK_ICONS[k]}</svg>${l}</a>`)
    .join("")}</div>`;
const CHIBI = '<img class="chibi" src="assets/chibi.webp" alt="Freewrite-chan">';

let licenseText = "";
fetch("LICENSE.txt").then((r) => (r.ok ? r.text() : "")).then((t) => { licenseText = t; }).catch(() => {});

const opts = { dir: "", desktopShortcut: true, startMenu: true, fileTypes: true, launch: true };
let installState = { percent: 0, log: [], error: "" };

const P = [
  { id: "welcome", nav: "install", h: () => `<div class="has-chibi"><h2>Welcome to Freewrite Setup!</h2><p class="mono">This will install Freewrite ${esc(info.version)} on your computer.<br>We hope you enjoy writing with us!</p><p>Freewrite is a free branching narrative editor and planning tool for indie teams.</p><p class="small">Pause the music from the player any time.</p></div>${CHIBI}` },
  { id: "license", nav: "install", h: () => `<h2>License</h2><div class="box mono" style="white-space:pre-wrap">${esc(licenseText || "Freewrite is free software under the GNU General Public License, version 3 or later.")}</div><label class="ck"><input type="checkbox" id="agree"> I accept the license</label>`, need: () => $("agree")?.checked },
  {
    id: "options", nav: "options", next: "Install ›",
    h: () => `<h2>Options</h2><div class="path"><input id="dir" value="${esc(opts.dir)}" aria-label="Install folder" spellcheck="false"><button class="gb" id="browse">Browse…</button></div><p class="small">About ${Math.round(info.requiredBytes / 1e6)} MB needed.</p>
      <label class="ck"><input type="checkbox" id="o-desk" ${opts.desktopShortcut ? "checked" : ""}> Desktop shortcut</label>
      <label class="ck"><input type="checkbox" id="o-start" ${opts.startMenu ? "checked" : ""}> Start menu shortcut</label>
      <label class="ck"><input type="checkbox" id="o-types" ${opts.fileTypes ? "checked" : ""}> Open .json, .asset, .fwdb, .fwdd and .fwtt files with Freewrite</label>
      <label class="ck"><input type="checkbox" id="o-intro" ${settings.skipIntro ? "checked" : ""}> Skip the intro next time</label>`,
    enter() {
      $("dir").oninput = (e) => { opts.dir = e.target.value; $("next").disabled = !opts.dir.trim(); };
      $("o-desk").onchange = (e) => (opts.desktopShortcut = e.target.checked);
      $("o-start").onchange = (e) => (opts.startMenu = e.target.checked);
      $("o-types").onchange = (e) => (opts.fileTypes = e.target.checked);
      $("o-intro").onchange = (e) => { settings.skipIntro = e.target.checked; saveSettings(); };
      $("browse").onclick = async () => {
        if (!T?.dialog) return;
        const dir = await T.dialog.open({ directory: true, defaultPath: opts.dir });
        if (typeof dir === "string") { opts.dir = dir.replace(/[\\/]Freewrite$/i, "") + "\\Freewrite"; render(); }
      };
    },
  },
  {
    id: "installing", nav: "install", lock: true,
    h: () => `<h2>Installing Freewrite…</h2><p>Please wait while Freewrite is installed on your computer.</p><div class="prog"><i id="bar"></i><b id="pct">0%</b></div><div class="log" id="log"></div>`,
    enter: startInstall,
  },
  {
    id: "done", nav: "install", next: "Finish",
    h: () => `<div class="has-chibi"><h2>Thank you!</h2><p>Freewrite is installed. Thank you for trying it and for supporting free tools for writers.</p><p>Come say hi, share your stories and follow updates:</p>${LINKS()}<label class="ck" style="margin-top:1cqw"><input type="checkbox" id="o-launch" ${opts.launch ? "checked" : ""}> Launch Freewrite now</label></div>${CHIBI}`,
    enter() { ui.finish(); $("o-launch").onchange = (e) => (opts.launch = e.target.checked); },
  },
  {
    id: "failed", nav: "install", next: "Try again",
    h: () => `<h2>Something went wrong</h2><p class="err">${esc(installState.error)}</p><p>Nothing was changed that can't be fixed by running Setup again. If it keeps failing, please tell us on GitHub.</p>${LINKS()}`,
    enter() { ui.error(); },
  },
  { id: "readme", nav: "readme", side: true, h: () => `<h2>Readme</h2><div class="box mono">Freewrite ${esc(info.version)}<br><br>· Branching dialogue editor with DS4U export<br>· Real-time collaboration, host from the app<br>· GDD documents, moodboards, location maps<br>· Free and open source (GPL-3.0)<br><br>Updates install in one click from inside the app.<br><br>Installer theme: "Freewrite installer theme" by Loupystudio software, CC BY 4.0.</div>` },
  { id: "web", nav: "web", side: true, h: () => `<h2>Website</h2><p>Freewrite lives on itch.io and GitHub.</p>${LINKS()}<p class="small" style="margin-top:1.4cqw">Freewrite is made by Loupystudio software.</p>` },
];
const idx = (id) => P.findIndex((p) => p.id === id);
const NAV = [["install", "Install"], ["options", "Options"], ["readme", "Readme"], ["web", "Website"], ["quit", "Quit"]];
let cur = 0, ret = 0;
function render() {
  const p = P[cur];
  card.innerHTML = `<div class="pg">${p.h()}</div>`;
  $("nav").innerHTML = NAV.map(([k, l]) => `<button data-k="${k}" class="${k === p.nav ? "cur" : ""}">${icon(ICON[k])}${l}</button>`).join("");
  $("back").disabled = (cur === 0 || p.lock || p.id === "done" || p.id === "failed") && !p.side;
  $("cancel").disabled = !!p.lock;
  $("next").textContent = p.side ? "OK" : p.next || "Next ›";
  $("next").disabled = !!p.lock;
  if (p.enter) p.enter();
  if (p.need) { const u = () => ($("next").disabled = !p.need()); u(); card.onchange = u; } else card.onchange = null;
}
const go = (i) => { cur = i; render(); };
const locked = () => !!P[cur].lock;
$("nav").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  ui.click();
  const k = b.dataset.k, p = P[cur];
  if (p.lock) return;
  if (k === "quit") return quit();
  if (k === "readme" || k === "web") { if (!p.side) ret = cur; go(idx(k)); return; }
  if (k === "options" && ["welcome", "license"].includes(p.id)) { go(idx("license")); return; }
  if (k === "options" && !["done", "failed"].includes(p.id)) { go(idx("options")); return; }
  if (p.side) go(ret);
};
$("next").onclick = () => {
  const p = P[cur];
  if (p.side) { ui.back(); return go(ret); }
  if (p.id === "done") { if (opts.launch) invoke("launch_app", { dir: opts.dir }); return quit(); }
  if (p.id === "failed") { ui.page(); return go(idx("installing")); }
  ui.page(); go(cur + 1);
};
$("back").onclick = () => { const p = P[cur]; if (p.side) { ui.back(); return go(ret); } if (cur > 0) { ui.back(); go(cur - 1); } };
$("cancel").onclick = () => { ui.click(); if (!locked()) quit(); };
$("xbtn").onclick = () => { ui.click(); if (!locked()) quit(); };
$("minb").onclick = () => { ui.click(); win?.minimize(); };
card.addEventListener("click", (e) => {
  if (e.target.matches("input,button")) ui.click();
  const a = e.target.closest("a[href^='https://']");
  if (a) { e.preventDefault(); invoke("open_url", { url: a.href }); }
});

function startInstall() {
  installState = { percent: 0, log: [], error: "" };
  invoke("install", { options: { dir: opts.dir.trim(), desktopShortcut: opts.desktopShortcut, startMenu: opts.startMenu, fileTypes: opts.fileTypes } });
}
listen("install-progress", ({ payload }) => {
  if (P[cur].id !== "installing") return;
  const pct = Math.round(payload.percent);
  $("bar").style.width = pct + "%";
  $("pct").textContent = pct + "%";
  if (payload.file && payload.file !== installState.log[installState.log.length - 1]) {
    installState.log.push(payload.file);
    const l = $("log");
    l.innerHTML = installState.log.slice(-6).map((f) => `&gt; ${esc(f)}`).join("<br>");
    if (installState.log.length % 3 === 0) ui.tick();
  }
});
listen("install-done", ({ payload }) => {
  P[idx("installing")].lock = true;
  if (payload.ok) setTimeout(() => { ui.page(); go(idx("done")); }, 500);
  else { installState.error = payload.message || "The install did not finish."; go(idx("failed")); }
});
function quit() {
  skin.classList.remove("on");
  song.pause();
  setTimeout(() => invoke("quit"), 450);
}

// --- Effects canvas: splash, intro and the sparkles around the skin ---------------------------

const imgs = CURSOR_SKINS.map((s, i) => {
  const im = new Image();
  im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(s.svg(["#4f8ef7", "#ff5fa2", "#8b5cf6", "#22d3ee", "#ff55ff", "#f59e0b", "#34d399", "#ef4444", "#a3e635", "#f472b6"][i % 10], "i" + i));
  return im;
});
const logo = new Image();
logo.src = $("tlogo").src;
let parts = [], t0 = 0, mode = "", shock = [];
// Stripes light up as the splash logo flies off, and linger behind the window once it has landed.
const SPLASH = 2.4, STRIPES_AT = 1.9, LAND = 3.7, STRIPES_FADE = 1.4; // seconds; LAND counts from the end of the splash
let stripes = null, stripesT0 = 0;
function startStripes() {
  const styles = STRIPES_BY_SKIN[skinId];
  stripes = createStripes($("stripes"), {
    style: styles.includes(forced?.[3]) ? forced[3] : pick(styles),
    css, land: SPLASH - STRIPES_AT + LAND, fade: STRIPES_FADE,
  });
  stripesT0 = t0 + STRIPES_AT * 1000;
}
function endStripes() { stripes?.dispose(); stripes = null; }
function sizeFx() { const d = devicePixelRatio || 1; fx.width = fx.clientWidth * d; fx.height = fx.clientHeight * d; g.setTransform(d, 0, 0, d, 0, 0); }
function star(x, y, r, a, col) {
  g.save(); g.globalAlpha = a; g.fillStyle = col; g.translate(x, y); g.beginPath();
  for (let i = 0; i < 8; i++) { const rr = i % 2 ? r * 0.25 : r, a2 = (i * Math.PI) / 4; g.lineTo(Math.cos(a2) * rr, Math.sin(a2) * rr); }
  g.fill(); g.restore();
}
function burst(x, y, a1, a3) {
  ui.boom();
  shock.push({ x, y, r: fx.clientWidth * 0.6, t: performance.now(), c: "#fff" }, { x, y, r: fx.clientWidth * 0.4, t: performance.now() + 120, c: a1 });
  for (let i = 0; i < 90; i++) { const a = Math.random() * 7, v = 2 + Math.random() * 7; parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 2 + Math.random() * 5, life: 0.6 + Math.random() * 0.8, c: [a1, a3, "#fff"][i % 3] }); }
}
function loop(now) {
  requestAnimationFrame(loop);
  const t = (now - t0) / 1000, W = fx.clientWidth, H = fx.clientHeight, cxm = W / 2, cym = H / 2;
  g.clearRect(0, 0, W, H);
  const a1 = css("--a1"), a3 = css("--a3");
  if (stripes) {
    const st = (now - stripesT0) / 1000;
    if (st > SPLASH - STRIPES_AT + LAND + STRIPES_FADE) endStripes();
    else if (st > 0) stripes.draw(st);
  } else if (mode === "intro" && t < LAND + 0.5) { // no WebGL: a plain veil with faint rays
    const veil = Math.min(1, t / 0.8) * (t > LAND ? Math.max(0, 1 - (t - LAND) / 0.5) : 1);
    if (veil) {
      const gr = g.createRadialGradient(cxm, cym, 0, cxm, cym, W * 0.7);
      g.globalAlpha = veil; gr.addColorStop(0, css("--sky2") + "40"); gr.addColorStop(1, css("--sky1") + "cc"); g.fillStyle = gr; g.fillRect(0, 0, W, H); g.globalAlpha = 1;
      g.save(); g.translate(cxm, cym); g.rotate(t * 0.25); g.globalAlpha = 0.1 * veil; g.fillStyle = "#fff";
      for (let i = 0; i < 12; i++) { g.rotate(Math.PI / 6); g.beginPath(); g.moveTo(0, 0); g.lineTo(W, -W * 0.06); g.lineTo(W, W * 0.06); g.fill(); }
      g.restore();
    }
  }
  shock = shock.filter((s) => {
    const k = (now - s.t) / 700;
    if (k > 1) return false;
    if (k < 0) return true;
    g.beginPath(); g.strokeStyle = s.c; g.globalAlpha = 1 - k; g.lineWidth = 6 * (1 - k) + 1; g.arc(s.x, s.y, k * s.r, 0, 7); g.stroke(); g.globalAlpha = 1;
    return true;
  });
  parts = parts.filter((p) => { p.life -= 1 / 60; p.x += p.vx; p.y += p.vy; p.vx *= 0.985; p.vy *= 0.985; if (p.life <= 0) return false; star(p.x, p.y, p.r, Math.min(1, p.life * 1.5), p.c); return true; });
  if (mode === "splash") {
    const k = Math.min(1, t / 0.5), s = (1 - (1 - k) ** 3) * (t > 1.9 ? 1 + (t - 1.9) * 1.2 : 1), a = t > 1.9 ? Math.max(0, 1 - (t - 1.9) * 2.2) : k;
    const S = Math.min(W, H), L = S * 0.4 * s;
    g.save(); g.globalAlpha = a; g.shadowColor = a1; g.shadowBlur = 40; g.translate(cxm, cym); g.rotate((1 - k) * -0.4); if (logo.complete) g.drawImage(logo, -L / 2, -L / 2, L, L); g.restore();
    g.globalAlpha = a; g.fillStyle = "#fff"; g.font = `${S * 0.09}px Audiowide, sans-serif`; g.textAlign = "center"; g.shadowColor = a1; g.shadowBlur = 24;
    g.fillText("Freewrite", cxm, cym + S * 0.3 * Math.min(1, s)); g.shadowBlur = 0; g.globalAlpha = 1;
    if (Math.random() < 0.6) parts.push({ x: cxm + (Math.random() - 0.5) * S * 0.5, y: cym + (Math.random() - 0.5) * S * 0.35, vx: (Math.random() - 0.5) * 1.2, vy: -Math.random() * 1.2, r: 2 + Math.random() * 5, life: 1, c: Math.random() < 0.5 ? "#fff" : a3 });
  }
  if (mode === "intro") {
    const n = imgs.length, R = Math.min(W, H) * 0.3;
    imgs.forEach((im, i) => {
      const left = i % 2 === 0, lt = t - (0.25 + i * 0.09);
      if (lt < 0 || t > 3.75) return;
      const ang0 = (i / n) * Math.PI * 2, spin = t * 1.6;
      let x, y, sc = Math.min(W, H) * 0.07;
      if (lt < 0.9) {
        const k = lt / 0.9, e = 1 - (1 - k) ** 3, sx = left ? -60 : W + 60, sy = H * (0.15 + 0.7 * (i / n));
        const tx = cxm + Math.cos(ang0 + spin) * R, ty = cym + Math.sin(ang0 + spin) * R * 0.62, mx = (sx + tx) / 2, my = sy < cym ? -H * 0.1 : H * 1.1;
        x = (1 - e) ** 2 * sx + 2 * (1 - e) * e * mx + e * e * tx; y = (1 - e) ** 2 * sy + 2 * (1 - e) * e * my + e * e * ty;
        if (Math.random() < 0.8) parts.push({ x, y, vx: 0, vy: 0, r: 2 + Math.random() * 3, life: 0.6, c: i % 3 ? a1 : "#fff" });
      } else if (t < 3.1) {
        x = cxm + Math.cos(ang0 + spin) * R; y = cym + Math.sin(ang0 + spin) * R * 0.62;
        if (Math.random() < 0.25) parts.push({ x, y, vx: 0, vy: 0, r: 2, life: 0.4, c: a3 });
      } else {
        const k = Math.min(1, (t - 3.1) / 0.6), rr = R * (1 - k * 0.95);
        x = cxm + Math.cos(ang0 + spin) * rr; y = cym + Math.sin(ang0 + spin) * rr * 0.62; sc *= 1 - k * 0.7;
      }
      g.save(); g.translate(x, y); g.shadowColor = "#0008"; g.shadowBlur = 8; g.drawImage(im, -sc / 2, -sc / 2, sc, sc); g.restore();
    });
    if (t > LAND && !skin.classList.contains("on")) { burst(cxm, cym, a1, a3); showSkin(true); }
    if (!stripes && t > 3.9 && t < 4.3) { g.fillStyle = `rgba(255,255,255,${(1 - (t - 3.9) / 0.4) * 0.7})`; g.fillRect(0, 0, W, H); }
    if (t > 4.6) mode = "";
  }
  if (skin.classList.contains("on")) {
    drawViz();
    drawSky(now);
    if (!mode && !rm() && Math.random() < 0.12) {
      const r = stage.querySelector(".body").getBoundingClientRect(), side = Math.random();
      const x = side < 0.5 ? r.left + Math.random() * r.width : side < 0.75 ? r.left - 10 : r.right + 10;
      const y = side < 0.5 ? (Math.random() < 0.5 ? r.top - 8 : r.bottom + 8) : r.top + Math.random() * r.height;
      parts.push({ x, y, vx: (Math.random() - 0.5) * 0.3, vy: -0.25 - Math.random() * 0.4, r: 2 + Math.random() * 4, life: 1.2 + Math.random(), c: Math.random() < 0.5 ? "#fff" : a3 });
    }
  }
}

// --- Window choreography -------------------------------------------------------------------------

let monitor = null; // { x, y, w, h, scale } in physical pixels
let skinSize = { w: 1100, h: 688 }; // logical pixels
const later = (ms) => new Promise((r) => setTimeout(r, ms));

function sizeStage(w, h) {
  stage.style.setProperty("--sw", w + "px");
  stage.style.setProperty("--sh", h + "px");
}
async function readMonitor() {
  if (!T) return null;
  const m = await T.window.currentMonitor();
  if (!m) return null;
  return { x: m.position.x, y: m.position.y, w: m.size.width, h: m.size.height, scale: m.scaleFactor };
}
async function placeWindow(lw, lh, center = true) {
  if (!win || !monitor) return;
  const { PhysicalPosition, PhysicalSize } = T.dpi;
  const pw = Math.round(lw * monitor.scale), phh = Math.round(lh * monitor.scale);
  await win.setSize(new PhysicalSize(pw, phh));
  if (center) await win.setPosition(new PhysicalPosition(monitor.x + Math.round((monitor.w - pw) / 2), monitor.y + Math.round((monitor.h - phh) / 2)));
}

/** See-through parts of the window let clicks reach the desktop. */
let passThrough = null;
function watchClickThrough() {
  if (!win) return;
  setInterval(async () => {
    try {
      const [c, pos] = await Promise.all([T.window.cursorPosition(), win.outerPosition()]);
      const x = (c.x - pos.x) / monitor.scale, y = (c.y - pos.y) / monitor.scale;
      const el = document.elementFromPoint(x, y);
      const solid = !!el?.closest(".hit, .skip");
      if (solid === passThrough) return;
      passThrough = solid;
      await win.setIgnoreCursorEvents(!solid);
    } catch {}
  }, 60);
}

function showSkin(fromIntro) {
  $("skip").style.display = "none";
  if (!fromIntro) { mode = ""; parts = []; endStripes(); }
  desk.classList.remove("blur");
  setTimeout(() => desk.classList.remove("on"), fromIntro ? 500 : 0);
  render();
  skin.classList.add("on");
  startMusic();
  // Once the parts have landed, shrink the window to the skin itself.
  setTimeout(enterSkinWindow, fromIntro ? 1500 : 900);
}
let inSkinWindow = false;
async function enterSkinWindow() {
  if (inSkinWindow) return;
  inSkinWindow = true;
  if (win) {
    await placeWindow(skinSize.w, skinSize.h);
    document.body.classList.add("skin-mode");
    sizeFx(); fitTrail();
    watchClickThrough();
  } else document.body.classList.add("skin-mode-preview");
}

async function start() {
  [info, settings] = await Promise.all([invoke("info"), invoke("load_settings").then((s) => ({ skipIntro: false, muted: false, ...(s || {}) }))]);
  opts.dir = info.defaultDir;
  paused = !!settings.muted;
  setPlay();
  monitor = await readMonitor();
  const vw = monitor ? monitor.w / monitor.scale : innerWidth, vh = monitor ? monitor.h / monitor.scale : innerHeight;
  const w = Math.round(Math.min(1240, vw * 0.82, (vh * 0.86) / 0.625));
  skinSize = { w, h: Math.round(w * 0.625) };
  sizeStage(skinSize.w, skinSize.h);
  requestAnimationFrame(loop);

  if (rm() || settings.skipIntro) {
    if (win) { await placeWindow(skinSize.w, skinSize.h); await win.show(); await win.setFocus(); }
    t0 = performance.now();
    showSkin(false);
    return;
  }
  // Splash and intro cover the whole screen: capture it first, then show the window over it.
  if (win && monitor) {
    const shot = await invoke("capture_desktop", { x: monitor.x + Math.round(monitor.w / 2), y: monitor.y + Math.round(monitor.h / 2) });
    if (shot) desk.src = shot;
    const { PhysicalPosition, PhysicalSize } = T.dpi;
    await win.setPosition(new PhysicalPosition(monitor.x, monitor.y));
    await win.setSize(new PhysicalSize(monitor.w, monitor.h));
    await win.setAlwaysOnTop(true);
    await win.show();
    await win.setFocus();
  }
  sizeFx();
  fitTrail();
  mode = "splash"; t0 = performance.now();
  startStripes();
  if (paused || !playJingle()) ui.sparkle();
  shock.push({ x: fx.clientWidth / 2, y: fx.clientHeight / 2, r: Math.min(fx.clientWidth, fx.clientHeight) * 0.6, t: performance.now() + 150, c: "#fff" });
  await later(SPLASH * 1000);
  mode = "intro"; t0 = performance.now();
  stripesT0 = t0 - (SPLASH - STRIPES_AT) * 1000; // timers can be late: stay in step with the window
  $("skip").style.display = "block";
  startMusic();
  if (desk.src) desk.classList.add("on");
  requestAnimationFrame(() => desk.classList.add("blur"));
  imgs.forEach((_, i) => setTimeout(() => mode === "intro" && ui.pop(i), 250 + i * 90));
  setTimeout(() => win?.setAlwaysOnTop(false), 4800);
}
$("skip").onclick = () => { win?.setAlwaysOnTop(false); showSkin(false); };
addEventListener("keydown", (e) => { if (e.key === "Escape" && $("skip").style.display === "block") $("skip").onclick(); });
addEventListener("resize", sizeFx);
start();
