/* Inside the model, live.
 *
 * One three.js canvas, pinned behind the copy of #model. A transformer
 * block, machined from metal and glass, comes apart into its layers; the
 * feed-forward layer then opens into the small neural network it actually
 * is, whose layers pull apart in turn. Hold the button and the hero's own
 * sentence, "I build AI systems, then prove they", runs up through the
 * block and out comes the next token.
 *
 *   geometry   rounded-rect slabs, ExtrudeGeometry with fine polished bevels
 *   materials  MeshPhysicalMaterial: satin faces, polished edges, real glass
 *   light      a tiny photo studio baked to PMREM; the cursor turns it
 *   direction  a cue list pinned to scroll progress; the camera eases in
 *   pulse      one clock drives every glow, tick and signal
 *   finish     MSAA, HDR, glints-only bloom, ACES, grain
 *
 * No model files, images, video or audio files: every texture is drawn
 * into a canvas at boot, every sound is synthesized. The network runs a
 * real forward pass on its own (random) weights, so what lights up is
 * what the arithmetic says, not an animation.
 *
 * Loaded lazily by modelBoot in index.html, only when the section nears.
 */

import * as THREE from "three";
import { EffectComposer } from "./vendor/three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "./vendor/three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "./vendor/three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "./vendor/three/addons/postprocessing/OutputPass.js";
import { ShaderPass } from "./vendor/three/addons/postprocessing/ShaderPass.js";

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };
const easeIO = (t) => { t = clamp01(t); return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };

/* The hero's thesis, minus its last word. The block's job is to say it. */
const TOKENS = ["I", "build", "AI", "systems", ",", "then", "prove", "they"];
const NEXT = "work";

/* Seeded, so the weights and textures are the same on every visit. */
function rng(seed) {
  return function () {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------ */
/* Geometry: every slab is a rounded rectangle, extruded.              */
/* ------------------------------------------------------------------ */

function rrect(w, d, r, path) {
  path = path || new THREE.Shape();
  const x = -w / 2, y = -d / 2;
  r = Math.min(r, w / 2, d / 2);
  path.moveTo(x + r, y);
  path.lineTo(x + w - r, y); path.absarc(x + w - r, y + r, r, -Math.PI / 2, 0);
  path.lineTo(x + w, y + d - r); path.absarc(x + w - r, y + d - r, r, 0, Math.PI / 2);
  path.lineTo(x + r, y + d); path.absarc(x + r, y + d - r, r, Math.PI / 2, Math.PI);
  path.lineTo(x, y + r); path.absarc(x + r, y + r, r, Math.PI, 1.5 * Math.PI);
  return path;
}

/* Caps get UVs 0..1 across the part's own footprint, so a canvas texture
   maps once onto each face; walls get a plain strip. */
function uvFor(w, d) {
  return {
    generateTopUV(g, v, a, b, c) {
      const f = (i) => new THREE.Vector2(v[i * 3] / w + .5, v[i * 3 + 1] / d + .5);
      return [f(a), f(b), f(c)];
    },
    generateSideWallUV() {
      return [new THREE.Vector2(0, 0), new THREE.Vector2(1, 0), new THREE.Vector2(1, 1), new THREE.Vector2(0, 1)];
    },
  };
}

/* A w x d slab, h tall, its underside at y0. The bevel eats into the
   outline (bevelOffset = -b) so the part keeps its true size. Groups:
   0 = the flat faces, 1 = walls and bevel, hence [face, edge] materials. */
function slab(w, d, h, r, b, y0) {
  const geo = new THREE.ExtrudeGeometry(rrect(w, d, r), {
    depth: Math.max(.001, h - 2 * b), steps: 1, curveSegments: 18,
    bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 6,
    UVGenerator: uvFor(w, d),
  });
  geo.rotateX(-Math.PI / 2);          /* extrude along +y; shape y becomes -z */
  geo.translate(0, y0 + b, 0);
  return geo;
}

/* ------------------------------------------------------------------ */
/* Textures, drawn at boot.                                            */
/* ------------------------------------------------------------------ */

/* Phones get the same scene on a fraction of the memory: at desktop
   settings it held about a gigabyte of textures and buffers on a 3x
   screen, and iOS Safari kills a tab long before that. start() sets this
   before anything is drawn. Drawing code keeps its full-size coordinates;
   the canvas underneath is simply smaller. */
let LITE = false;
function canvas(w, h, k = LITE ? .5 : 1) {
  const c = document.createElement("canvas");
  c.width = Math.round(w * k); c.height = Math.round((h || w) * k);
  const g = c.getContext("2d");
  if (k !== 1) g.scale(k, k);
  return [c, g];
}
function tex(c, srgb) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = LITE ? 4 : 16;
  /* Once a texture is on the GPU its canvas is a second copy; let it go. */
  if (LITE) t.onUpdate = () => { c.width = c.height = 0; };
  return t;
}
const MONO = '"SF Mono", Menlo, Consolas, "Liberation Mono", monospace';

/* Machined metal is never flat: a height field of long brush strokes and a
   few pits, turned into a tiling normal map. */
function brushedNormal() {
  const S = 512, [hc, h] = canvas(S, S, 1), rnd = rng(91);   /* read back pixel by pixel: always 1:1 */
  h.fillStyle = "#808080"; h.fillRect(0, 0, S, S);
  for (let i = 0; i < 5200; i++) {
    const v = 96 + rnd() * 64; h.fillStyle = `rgba(${v},${v},${v},.55)`;
    const x = rnd() * S, y = rnd() * S, w = 30 + rnd() * 300;
    h.fillRect(x, y, w, 1); if (x + w > S) h.fillRect(x - S, y, w, 1);
  }
  for (let i = 0; i < 260; i++) { h.fillStyle = "rgba(60,60,60,.5)"; h.beginPath(); h.arc(rnd() * S, rnd() * S, .6 + rnd() * 1.1, 0, 7); h.fill(); }
  const src = h.getImageData(0, 0, S, S).data, [nc, n] = canvas(S, S, 1), img = n.createImageData(S, S), o = img.data;
  const at = (x, y) => src[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (at(x - 1, y) - at(x + 1, y)) * 2.2, dy = (at(x, y - 1) - at(x, y + 1)) * 2.2, l = Math.hypot(dx, dy, 1), i = (y * S + x) * 4;
    o[i] = (dx / l * .5 + .5) * 255; o[i + 1] = (dy / l * .5 + .5) * 255; o[i + 2] = (1 / l * .5 + .5) * 255; o[i + 3] = 255;
  }
  n.putImageData(img, 0, 0);
  const t = tex(nc); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2);
  return t;
}

/* The board under the attention heads: solder mask, gold traces, vias,
   a pad row under each head, silkscreen. */
function boardTex(W, D) {
  const S = 2048, H = Math.round(S * D / W), [c, g] = canvas(S, H), [rc, r] = canvas(S, H), rnd = rng(33);
  g.fillStyle = "#0c1713"; g.fillRect(0, 0, S, H);
  r.fillStyle = "rgb(120,120,120)"; r.fillRect(0, 0, S, H);
  const G = 32, gold = "#d2a851";
  for (const [ctx, col] of [[g, gold], [r, "rgb(60,60,60)"]]) { ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineCap = "round"; ctx.lineJoin = "round"; }
  const line = (pts, w) => { for (const ctx of [g, r]) { ctx.lineWidth = w; ctx.beginPath(); pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke(); } };
  const dot = (x, y, rad) => { for (const ctx of [g, r]) { ctx.beginPath(); ctx.arc(x, y, rad, 0, 7); ctx.fill(); } g.fillStyle = "#0c1713"; g.beginPath(); g.arc(x, y, rad * .42, 0, 7); g.fill(); g.fillStyle = gold; };
  for (let i = 0; i < 150; i++) {
    let x = Math.round(rnd() * S / G) * G, y = Math.round(rnd() * H / G) * G; const pts = [[x, y]];
    for (let k = 0; k < 4; k++) { const d = Math.floor(rnd() * 8), l = (1 + Math.floor(rnd() * 5)) * G; x += [1, 1, 0, -1, -1, -1, 0, 1][d] * l; y += [0, 1, 1, 1, 0, -1, -1, -1][d] * l; pts.push([x, y]); }
    line(pts, rnd() < .18 ? 9 : 4.5); dot(x, y, 9); if (rnd() < .5) dot(pts[0][0], pts[0][1], 9);
  }
  for (let k = 0; k < 8; k++) {
    const x = S * (.5 + (-21 + k * 6) / W);
    for (let j = 0; j < 22; j++) { const y = H * .14 + j * H * .033; for (const ctx of [g, r]) { ctx.fillRect(x - 26, y, 14, H * .016); ctx.fillRect(x + 12, y, 14, H * .016); } }
  }
  g.fillStyle = "#e8e2d2"; g.font = `600 ${S * .012}px ${MONO}`;
  for (let k = 0; k < 8; k++) g.fillText("H" + (k + 1), S * (.5 + (-21 + k * 6) / W) - 14, H * .93);
  g.fillText("ATTN-8H  REV B   QK · OV", S * .03, H * .05);
  return { map: tex(c, true), rough: tex(rc) };
}

/* An engraved plate: the colour map darkens the marks, the roughness map
   frosts them, which is how a laser etch on metal actually reads. */
function etched(W, D, marks, rough) {
  const S = 2048, H = Math.round(S * D / W);
  const [mc, m] = canvas(S, H), [rc, r] = canvas(S, H);
  m.fillStyle = "#fff"; m.fillRect(0, 0, S, H);
  const base = Math.round(255 * rough);
  r.fillStyle = `rgb(${base},${base},${base})`; r.fillRect(0, 0, S, H);
  const rnd = rng(W * 7 + D);
  for (let i = 0; i < 1800; i++) {                       /* fine machining marks */
    const v = base + (rnd() - .5) * 30;
    r.fillStyle = `rgb(${v},${v},${v})`;
    r.fillRect(0, rnd() * H, S, 1);
  }
  for (const [ctx, ink] of [[m, "#8a8681"], [r, "rgb(200,200,200)"]]) {
    ctx.fillStyle = ink; ctx.strokeStyle = ink; ctx.textBaseline = "middle";
    for (const k of marks) {
      ctx.font = `${k.w || 500} ${S * k.s}px ${MONO}`;
      ctx.textAlign = k.a || "left";
      ctx.fillText(k.t, S * k.x, H * k.y);
    }
  }
  return { map: tex(mc, true), rough: tex(rc) };
}

/* A token tile: the word printed on the top face (map) and the same word
   in light (emit), which glows as the signal passes. hide = the word is
   only ever light, never ink: the next token exists only while it runs. */
function tokenTile(word, W, D, hide) {
  const px = 192, w = Math.round(W * px), h = Math.round(D * px);
  const [mc, m] = canvas(w, h), [ec, e] = canvas(w, h);
  m.fillStyle = "#f2ede5"; m.fillRect(0, 0, w, h);
  e.fillStyle = "#000"; e.fillRect(0, 0, w, h);
  let size = h * .34;
  m.font = `600 ${size}px ${MONO}`;
  const mw = m.measureText(word).width;
  if (mw > w * .8) size *= w * .8 / mw;
  for (const [ctx, ink] of [[m, hide ? null : "#2b2622"], [e, "#fff"]]) {
    if (!ink) continue;
    ctx.font = `600 ${size}px ${MONO}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = ink; ctx.fillText(word, w / 2, h / 2 + size * .04);
  }
  if (hide) {
    m.fillStyle = "#b9b3aa"; m.font = `500 ${h * .11}px ${MONO}`; m.textAlign = "center"; m.textBaseline = "middle";
    m.fillText("NEXT TOKEN", w / 2, h * .82);
  }
  return { map: tex(mc, true), emit: tex(ec, true) };
}

/* The attention pattern, etched into the glass: 8 x 8, causal, so each
   token only ever looks at itself and the ones before it. Each row is a
   softmax that sums to one. */
function attentionDecal() {
  const S = 1024, n = TOKENS.length, pad = 40, cell = (S - pad * 2) / n, rnd = rng(8);
  const [c, g] = canvas(S);
  g.clearRect(0, 0, S, S);
  for (let i = 0; i < n; i++) {
    const raw = [];
    for (let j = 0; j <= i; j++) raw.push(Math.exp(rnd() * 2.6 + (j === i ? .6 : 0)));
    const sum = raw.reduce((a, b) => a + b, 0);
    for (let j = 0; j < n; j++) {
      const x = pad + j * cell, y = pad + i * cell;
      if (j <= i) {
        const a = raw[j] / sum;
        g.fillStyle = `rgba(255,170,80,${.18 + .82 * Math.sqrt(a)})`;
        g.fillRect(x + 6, y + 6, cell - 12, cell - 12);
      } else {
        g.strokeStyle = "rgba(255,255,255,.14)"; g.lineWidth = 3;
        g.strokeRect(x + 8, y + 8, cell - 16, cell - 16);
      }
    }
  }
  return tex(c, true);
}

/* The feed-forward housing: one vent per hidden unit (24, four times the
   six the network below shows on each side), and the 4x mark. */
function ffnFace(W, D, slots) {
  const S = 2048, H = Math.round(S * D / W);
  const [mc, m] = canvas(S, H), [rc, r] = canvas(S, H), [ec, e] = canvas(S, H);
  m.fillStyle = "#fff"; m.fillRect(0, 0, S, H);
  r.fillStyle = "rgb(100,100,100)"; r.fillRect(0, 0, S, H);
  e.fillStyle = "#000"; e.fillRect(0, 0, S, H);
  const span = S * .76, x0 = (S - span) / 2, step = span / slots, sw = step * .36;
  for (let i = 0; i < slots; i++) {
    const x = x0 + i * step + (step - sw) / 2, y = H * .18, h = H * .56;
    const round = (ctx, col) => {
      ctx.fillStyle = col; ctx.beginPath();
      ctx.roundRect(x, y, sw, h, sw / 2); ctx.fill();
    };
    round(m, "#3a3836"); round(r, "rgb(210,210,210)"); round(e, "#fff");
  }
  for (const [ctx, ink] of [[m, "#8a8681"], [r, "rgb(200,200,200)"]]) {
    ctx.fillStyle = ink; ctx.textBaseline = "middle";
    ctx.font = `600 ${S * .03}px ${MONO}`; ctx.textAlign = "left";
    ctx.fillText("FEED-FORWARD", x0, H * .86);
    ctx.textAlign = "right"; ctx.fillText("d → 4d → d", x0 + span, H * .86);
  }
  return { map: tex(mc, true), rough: tex(rc), emit: tex(ec, true) };
}

/* ------------------------------------------------------------------ */
/* The studio: a dark room, one off-axis softbox, strip lights, baked  */
/* into a PMREM environment. Metal and glass are only as good as what  */
/* they reflect.                                                       */
/* ------------------------------------------------------------------ */

function studio(renderer) {
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.SphereGeometry(80, 32, 16),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(.006, .007, .009), side: THREE.BackSide })));
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(.03, .028, .026) }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -24; s.add(floor);
  const panel = (w, h, k, pos, col) => {
    col = col || [1, 1, 1];
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(col[0] * k, col[1] * k, col[2] * k), side: THREE.DoubleSide }));
    m.position.set(pos[0], pos[1], pos[2]); m.lookAt(0, 0, 0); s.add(m);
  };
  panel(22, 14, 2.5, [-22, 20, 20]);                 /* key softbox, off-axis */
  panel(2.4, 34, 7, [30, 4, 12]);                    /* strip: the edge line */
  panel(2.4, 30, 4.5, [-28, 6, -20]);                /* strip: back rim */
  panel(40, 2, 2.2, [0, 34, -16], [1, .72, .42]);    /* warm top bar, the site's ember */
  panel(10, 10, .9, [10, -18, 26], [.55, .62, 1]);   /* cool bounce from below */
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(s, .02, .1, 200).texture;
  pm.dispose();
  return env;
}

/* ------------------------------------------------------------------ */
/* Sound: synthesized, no files. Ticks are filtered noise bursts; the  */
/* hum is a low saw through a lowpass with a faint whine on top.       */
/* ------------------------------------------------------------------ */

class Sound {
  ensure() {
    if (!this.ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ac = new AC();
      this.out = this.ac.createGain(); this.out.gain.value = .55; this.out.connect(this.ac.destination);
      const len = this.ac.sampleRate * .08;
      this.noise = this.ac.createBuffer(1, len, this.ac.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    if (this.ac.state === "suspended") this.ac.resume();
    return this.ac;
  }
  tick(level = 1, freq = 2600) {
    const ac = this.ac; if (!ac || ac.state !== "running") return;
    const src = ac.createBufferSource(); src.buffer = this.noise;
    const bp = ac.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = freq; bp.Q.value = 4;
    const g = ac.createGain(); g.gain.value = .22 * level;
    src.connect(bp).connect(g).connect(this.out); src.start();
  }
  charge(p) {
    const ac = this.ac; if (!ac) return;
    if (!this.ch) {
      this.ch = ac.createOscillator(); this.ch.type = "sine";
      this.chg = ac.createGain(); this.chg.gain.value = 0;
      this.ch.connect(this.chg).connect(this.out); this.ch.start();
    }
    const t = ac.currentTime;
    this.ch.frequency.setTargetAtTime(160 + p * 520, t, .03);
    this.chg.gain.setTargetAtTime(p > 0 ? .02 + p * .03 : 0, t, .05);
  }
  hum(on) {
    const ac = this.ac; if (!ac) return;
    const t = ac.currentTime;
    if (on && !this.h) {
      const g = ac.createGain(); g.gain.value = 0; g.connect(this.out);
      const lp = ac.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 240; lp.connect(g);
      const a = ac.createOscillator(); a.type = "sawtooth"; a.frequency.value = 55; a.connect(lp);
      const b = ac.createOscillator(); b.type = "sine"; b.frequency.value = 110; b.connect(lp);
      const wg = ac.createGain(); wg.gain.value = .003; wg.connect(g);
      const w = ac.createOscillator(); w.type = "sine"; w.frequency.value = 3150; w.connect(wg);
      [a, b, w].forEach((o) => o.start());
      g.gain.setTargetAtTime(.07, t, .5);
      this.h = { g, osc: [a, b, w] };
    } else if (!on && this.h) {
      const h = this.h; this.h = null;
      h.g.gain.setTargetAtTime(0, t, .25);
      h.osc.forEach((o) => o.stop(t + 1.5));
    }
  }
}

/* ------------------------------------------------------------------ */
/* The camera script. Each cue is a shot pinned to scroll progress;    */
/* frames are sizes ("fit 100 mm"), not distances, so the same cue     */
/* works on a phone and a monitor.                                     */
/*   ex  = block exploded   net = network out of the FFN               */
/*   nex = network's own layers pulled apart   ts = time scale         */
/* ------------------------------------------------------------------ */

const NET_Y = 14.1 + 3.5 + 34;          /* FFN centre, block exploded */
const CUES = [
  { at: 0,   frame: 112, polar: 62, az: -30, ox: .2,  ty: 14,    ex: .2 },
  { at: .1,  frame: 108, polar: 58, az: -20, ox: .2,  ty: 16,    ex: .3 },
  { at: .22, frame: 158, polar: 72, az: -34, ox: .03, ty: 35,    ex: 1 },
  { at: .34, frame: 150, polar: 66, az: -14, ox: .03, ty: 35,    ex: 1 },
  { at: .46, frame: 90,  polar: 82, az: -12, ox: .1,  ty: NET_Y, ex: 1, net: 1, ts: .4 },
  { at: .55, frame: 86,  polar: 78, az: 4,   ox: .1,  ty: NET_Y, ex: 1, net: 1, ts: .4 },
  { at: .66, frame: 118, polar: 74, az: 14,  ox: .04, ty: NET_Y, ex: 1, net: 1, nex: 1 },
  { at: .78, frame: 112, polar: 68, az: 32,  ox: .04, ty: NET_Y, ex: 1, net: 1, nex: 1 },
  { at: .9,  frame: 108, polar: 56, az: 190, ox: .2,  ty: 14,    ex: .2 },
  { at: 1,   frame: 110, polar: 60, az: 330, ox: .2,  ty: 14,    ex: .2 },
];
const KEYS = ["frame", "polar", "az", "ox", "ty", "ex", "net", "nex", "ts"];
const DEF = { net: 0, nex: 0, ts: 1 };

function sampleCues(p, out) {
  let i = 0;
  while (i < CUES.length - 2 && p > CUES[i + 1].at) i++;
  const a = CUES[i], b = CUES[i + 1];
  const t = easeIO((p - a.at) / (b.at - a.at));
  for (const k of KEYS) {
    const va = a[k] !== undefined ? a[k] : DEF[k], vb = b[k] !== undefined ? b[k] : DEF[k];
    out[k] = lerp(va, vb, t);
  }
  return out;
}

/* Beats of copy: [in, out] windows on the same progress axis. */
const BEATS = [[-1, .14], [.18, .37], [.42, .58], [.62, .8], [.85, 2]];

/* ------------------------------------------------------------------ */

export async function start(section, opts) {
  const still = !!(opts && opts.still);
  LITE = !!(opts && opts.lite);
  const stage = section.querySelector(".mdl-stage");
  const cvs = section.querySelector("#mdl-gl");
  const leads = section.querySelector("#mdl-leads");
  const labelBox = section.querySelector("#mdl-labels");
  const beats = [...section.querySelectorAll(".mdl-beat")];
  const ctl = section.querySelector("#mdl-ctl");
  const holdBtn = section.querySelector("#mdl-hold");
  const holdLbl = section.querySelector("#mdl-hold-lbl");
  const bpBtn = section.querySelector("#mdl-bp");

  const renderer = new THREE.WebGLRenderer({ canvas: cvs, antialias: false, alpha: true, powerPreference: "high-performance" });
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;          /* each layer shades the one below */

  let time = 0, last = performance.now(), visible = true, dirty = true, raf = 0;

  const scene = new THREE.Scene();
  scene.environment = studio(renderer);
  scene.environmentIntensity = 1.7;     /* satin faces need more of the softbox than polished edges */
  const camera = new THREE.PerspectiveCamera(30, 1, .5, 2000);
  /* Metal lives on reflections; the matte parts (printed tiles, etched
     marks) need a little direct light too, from the softbox's side. */
  const key = new THREE.DirectionalLight(0xfff4e8, 1.4); key.position.set(-44, 96, 44); key.target.position.set(0, 34, 0); scene.add(key, key.target);
  key.castShadow = true; key.shadow.mapSize.setScalar(LITE ? 1024 : 4096); key.shadow.bias = LITE ? -.0012 : -.0004; key.shadow.normalBias = LITE ? .16 : .06; key.shadow.radius = LITE ? 2 : 5;
  Object.assign(key.shadow.camera, { left: -80, right: 80, top: 72, bottom: -72, near: 10, far: 260 }); key.shadow.camera.updateProjectionMatrix();
  scene.add(new THREE.HemisphereLight(0xc8d4ff, 0x1a1410, .5));

  const phys = (o) => new THREE.MeshPhysicalMaterial(o);
  const polished = () => phys({ color: 0xe4e0d9, metalness: 1, roughness: .07 });
  const BR = brushedNormal(), NSC = () => new THREE.Vector2(.5, .5);
  const M_STEEL = phys({ color: 0xd8d5cf, metalness: 1, roughness: .16 });
  const M_BLACK = phys({ color: 0x141518, metalness: .7, roughness: .34, clearcoat: .5, clearcoatRoughness: .3 });
  const M_GOLD = phys({ color: 0xd9ab4c, metalness: 1, roughness: .2 });
  const M_BRASS = phys({ color: 0xb98a3c, metalness: 1, roughness: .3 });
  /* A socket-head screw at each corner: washer, head, hex recess, and a
     brass standoff hanging below the plate. */
  const G_HEAD = new THREE.CylinderGeometry(.62, .62, .34, 40), G_HEX = new THREE.CylinderGeometry(.3, .3, .2, 6), G_WASH = new THREE.CylinderGeometry(.86, .86, .08, 40);
  const G_POST = new THREE.CylinderGeometry(.42, .42, 1, 6);
  function hardware(g, hw, hd, top, bot, post) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = sx * hw, z = sz * hd;
      add(g, G_WASH, M_STEEL).position.set(x, top + .04, z);
      add(g, G_HEAD, M_STEEL).position.set(x, top + .25, z);
      add(g, G_HEX, M_BLACK).position.set(x, top + .34, z);
      if (post) { const p = add(g, G_POST, M_BRASS); p.scale.y = post; p.position.set(x, bot - post / 2, z); }
    }
  }
  const EMBER = 0xffa040;

  /* ================= the block, bottom to top ======================= */
  const block = new THREE.Group();
  scene.add(block);
  const meshes = [];
  const add = (parent, geo, mat, y) => {
    const m = new THREE.Mesh(geo, mat);
    if (y) m.position.y = y;
    parent.add(m); meshes.push(m); return m;
  };
  const parts = [];
  const part = (name, obj, lift, order, ext) => {
    block.add(obj);
    const mats = new Set();
    obj.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => mats.add(m)); });
    for (const m of mats) { m.userData.op = m.opacity; m.userData.noDepth = m.transparent && !m.depthWrite; }
    const [hx, hz, y] = ext, c = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) c.push(new THREE.Vector3(sx * hx, y, sz * hz));
    const p = { name, obj, lift, order, mats: [...mats], pts: () => c, base: obj.position.y, fade: 1 };
    parts.push(p); return p;
  };

  /* Embeddings: a dark plate carrying the eight input tokens. */
  const tileMats = [];
  const embed = new THREE.Group();
  {
    const e = etched(60, 40, [{ t: "EMBED · 8 TOKENS · d = 512", x: .04, y: .9, s: .026 }], .38);
    add(embed, slab(60, 40, 2.4, 1.6, .12, 0),
      [phys({ color: 0x3b3e45, metalness: 1, roughness: 1, roughnessMap: e.rough, map: e.map, normalMap: BR, normalScale: NSC() }), polished()]);
    hardware(embed, 28, 18, 2.4, 0, 0);
    const sock = slab(7, 7, .22, .8, .05, 2.4);                 /* a seat under every tile */
    const finger = new THREE.BoxGeometry(.7, .06, 2.2);          /* edge-connector contacts */
    const pad = new THREE.BoxGeometry(.45, .1, .8);
    for (let i = 0; i < 8; i++) add(embed, sock, [M_BLACK, M_STEEL]).position.x = -25.2 + i * 7.2;
    for (let i = 0; i < 34; i++) add(embed, finger, M_GOLD).position.set(-18.15 + i * 1.1, 2.43, 18.6);
    for (let i = 0; i < 8; i++) for (const dz of [-4.3, 4.3]) for (let k = 0; k < 4; k++) add(embed, pad, M_GOLD).position.set(-25.2 + i * 7.2 - 2.1 + k * 1.4, 2.45, dz);
    const tileGeo = slab(6.4, 6.4, .7, .7, .08, 2.6);
    const edge = phys({ color: 0xe9e3d8, metalness: 0, roughness: .2, clearcoat: 1, clearcoatRoughness: .08 });
    TOKENS.forEach((w, i) => {
      const t = tokenTile(w, 6.4, 6.4);
      const m = phys({ color: 0xffffff, map: t.map, metalness: 0, roughness: .22, clearcoat: 1, clearcoatRoughness: .06,
        emissive: EMBER, emissiveMap: t.emit, emissiveIntensity: 0 });
      tileMats.push(m);
      add(embed, tileGeo, [m, edge]).position.x = -25.2 + i * 7.2;
    });
  }
  const pEmbed = part("embed", embed, 0, .1, [30, 20, 2.4]);

  const norm = (y0) => {
    const g = new THREE.Group();
    const e = etched(56, 36, [{ t: "LAYERNORM", x: .04, y: .88, s: .03, w: 600 }, { t: "μ = 0   σ = 1", x: .96, y: .88, s: .026, a: "right" }], .14);
    add(g, slab(56, 36, .8, 1.4, .12, y0), [phys({ color: 0xdcd8d2, metalness: 1, roughness: 1, roughnessMap: e.rough, map: e.map, normalMap: BR, normalScale: NSC(), anisotropy: .5 }), polished()]);
    hardware(g, 26, 16, y0 + .8, y0, 1.6);
    const slot = new THREE.BoxGeometry(9, .1, .5);               /* milled alignment slots */
    for (const sx of [-1, 1]) add(g, slot, M_BLACK).position.set(sx * 14, y0 + .78, -13);
    return g;
  };
  const pNorm1 = part("norm1", norm(3.3), 7, .25, [28, 18, 4.1]);

  /* Attention: a glass block, eight heads standing inside it, the causal
     attention pattern etched into its top. */
  const finMat = phys({ color: 0x2c3039, metalness: .9, roughness: .3, emissive: EMBER, emissiveIntensity: 0 });
  const decalMat = new THREE.MeshBasicMaterial({ map: attentionDecal(), transparent: true, depthWrite: false });
  const attn = new THREE.Group();
  {
    /* Clear glass that reflects the studio and shows the heads inside.
       (Refractive transmission would only refract the empty, transparent
       canvas behind it, which renders as a flat slab.) */
    const glass = phys({ color: 0xdfe6ff, metalness: 0, roughness: .04, ior: 1.5, specularIntensity: 1,
      clearcoat: 1, clearcoatRoughness: .02, transparent: true, opacity: .2, depthWrite: false, side: THREE.DoubleSide });
    add(attn, slab(60, 40, 8, 1.6, .35, 4.5), [glass, glass]);
    const b = boardTex(56, 36);
    add(attn, slab(56, 36, .5, 1.2, .06, 4.75), [phys({ map: b.map, roughnessMap: b.rough, roughness: 1, metalness: .35, clearcoat: .6, clearcoatRoughness: .25 }), M_GOLD]);
    hardware(attn, 27, 17, 12.5, 4.5, 2.2);
    const fin = new THREE.BoxGeometry(.5, 6, 30), foot = new THREE.BoxGeometry(1.5, .5, 31), cap = new THREE.BoxGeometry(.7, .18, 30.2);
    const wire = new THREE.CylinderGeometry(.09, .09, 1.5, 8);
    for (let k = 0; k < 8; k++) {
      const x = -21 + k * 6;
      add(attn, fin, finMat, 8.5).position.x = x;
      add(attn, foot, M_BLACK).position.set(x, 5.5, 0);          /* each head stands in a carrier */
      add(attn, cap, M_GOLD).position.set(x, 11.55, 0);
      for (let j = 0; j < 11; j++) add(attn, wire, M_GOLD).position.set(x + (j % 2 ? 1.05 : -1.05), 5.9, -13.5 + j * 2.7);
    }
    const rimShape = rrect(60.6, 40.6, 1.9); rimShape.holes.push(rrect(58.2, 38.2, 1));
    const rim = new THREE.ExtrudeGeometry(rimShape, { depth: .5, bevelEnabled: true, bevelThickness: .1, bevelSize: .1, bevelSegments: 3, curveSegments: 18 });
    rim.rotateX(-Math.PI / 2);
    for (const y of [4.4, 12.1]) add(attn, rim, polished()).position.y = y;   /* the glass sits in two chrome bezels */
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), decalMat);
    decal.rotation.x = -Math.PI / 2; decal.position.set(0, 12.53, 0); decal.renderOrder = 2;
    attn.add(decal);
  }
  const pAttn = part("attn", attn, 16, .45, [30, 20, 12.5]);
  const pNorm2 = part("norm2", norm(12.9), 25, .6, [28, 18, 13.7]);

  /* Feed-forward: the widest part, because it is four times wider. */
  const ffnMat = (() => {
    const f = ffnFace(72, 40, 24);
    return phys({ color: 0xd2cec7, metalness: 1, roughness: 1, roughnessMap: f.rough, map: f.map,
      anisotropy: .8, emissive: EMBER, emissiveMap: f.emit, emissiveIntensity: 0, normalMap: BR, normalScale: NSC() });
  })();
  const ffn = new THREE.Group();
  add(ffn, slab(72, 40, 7, 2, .25, 14.1), [ffnMat, polished()]);
  hardware(ffn, 33.5, 17.5, 21.1, 14.1, 1);
  {
    const fin = slab(.55, 1.5, 5, .2, .08, 15.1);                 /* heat-sink fins, front and back */
    for (let i = 0; i < 48; i++) for (const sz of [-1, 1]) add(ffn, fin, [M_BLACK, M_BLACK]).position.set(-30.55 + i * 1.3, 0, sz * 20.6);
    const port = slab(1.2, 5, 2.2, .3, .08, 16.5), pin = new THREE.BoxGeometry(.3, .9, 3.4);   /* side ports: 6 in, 6 out */
    for (const sx of [-1, 1]) for (let i = 0; i < 6; i++) { add(ffn, port, [M_BLACK, M_STEEL]).position.set(sx * 36.3, 0, -13.75 + i * 5.5); add(ffn, pin, M_GOLD).position.set(sx * 36.95, 17.6, -13.75 + i * 5.5); }
  }
  const pFfn = part("ffn", ffn, 34, .78, [36, 20, 21.1]);

  /* Output: a dark plate and one tile, blank until the block has run. */
  const outTile = tokenTile(NEXT, 16, 8, true);
  const outMat = phys({ color: 0xffffff, map: outTile.map, metalness: 0, roughness: .22, clearcoat: 1, clearcoatRoughness: .06,
    emissive: EMBER, emissiveMap: outTile.emit, emissiveIntensity: 0 });
  const out = new THREE.Group();
  {
    const e = etched(60, 40, [{ t: "OUTPUT · SOFTMAX OVER 50,257", x: .04, y: .9, s: .026 }], .3);
    add(out, slab(60, 40, 2, 1.6, .12, 21.5), [phys({ color: 0xc9c5be, metalness: 1, roughness: 1, roughnessMap: e.rough, map: e.map, anisotropy: .6, normalMap: BR, normalScale: NSC() }), polished()]);
    hardware(out, 28, 18, 23.5, 21.5, 1.4);
    add(out, slab(17.2, 9.2, .3, 1, .06, 23.5), [M_BLACK, M_STEEL]);        /* the tile's seat */
    const opad = new THREE.BoxGeometry(.5, .1, 1), ledGeo = new THREE.SphereGeometry(.32, 20, 14);
    for (let i = 0; i < 12; i++) for (const dz of [-5.3, 5.3]) add(out, opad, M_GOLD).position.set(-7.15 + i * 1.3, 23.55, dz);
    for (let i = 0; i < 5; i++) add(out, ledGeo, phys({ color: 0x1a1a1a, emissive: i < 3 ? 0x6fe08f : EMBER, emissiveIntensity: 1.6, roughness: .2 })).position.set(21 + i * 1.5, 23.6, 15);
    add(out, slab(16, 8, .7, .8, .08, 23.8), [outMat, phys({ color: 0xe9e3d8, roughness: .2, clearcoat: 1 })]);
  }
  const pOut = part("out", out, 46, 1, [30, 20, 23.5]);

  /* The residual stream: two polished rods up the back, an "add" ring
     where each sublayer's output joins it. They stretch with the explode. */
  const RES_H = 23.5;
  const rodMat = phys({ color: 0xe9e6e0, metalness: 1, roughness: .06, emissive: EMBER, emissiveIntensity: 0 });
  const resid = new THREE.Group();
  const rods = [], rings = [];
  {
    const cyl = new THREE.CylinderGeometry(1.1, 1.1, RES_H, 64); cyl.translate(0, RES_H / 2, 0);
    const tor = new THREE.TorusGeometry(1.9, .45, 24, 96); tor.rotateX(Math.PI / 2);
    for (const sx of [-1, 1]) {
      const r = add(resid, cyl, rodMat); r.position.set(sx * 40, 0, -16); rods.push(r);
      add(resid, new THREE.CylinderGeometry(2.6, 2.9, .9, 64), M_BLACK).position.set(sx * 40, -.45, -16);
      add(resid, new THREE.CylinderGeometry(1.7, 1.7, 1.6, 24), M_STEEL).position.set(sx * 40, .8, -16);
      for (const [p, y] of [[pAttn, 12.5], [pFfn, 21.1]]) {
        const ring = add(resid, tor, rodMat); ring.position.set(sx * 40, y, -16);
        rings.push({ ring, p, y });
      }
    }
  }
  const pResid = part("resid", resid, 0, 0, [40, 16, 0]);
  pResid.fixed = true;
  block.traverse((o) => {
    if (!o.isMesh) return;
    const clear = [].concat(o.material).some((m) => m.transparent);
    o.castShadow = !clear; o.receiveShadow = !clear;
  });
  /* The floor exists only as the shadow it catches. */
  const groundMat = new THREE.ShadowMaterial({ opacity: .42 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(260, 200), groundMat);
  ground.rotation.x = -Math.PI / 2; ground.position.y = -1.2; ground.receiveShadow = true; scene.add(ground);
  let residH = RES_H;
  pResid.pts = () => [new THREE.Vector3(-40, residH * .58, -16), new THREE.Vector3(40, residH * .58, -16)];

  /* ================= the network inside the FFN ===================== */
  /* Six in, twenty-four hidden (four times wider), six out: the shape of
     a transformer's feed-forward layer, small enough to see. It runs a
     real forward pass: hidden = relu(W1 x + b1), out = W2 hidden. */
  const COLS = [
    { n: 6, rows: 3, cols: 2, x0: -26, x1: -42 },
    { n: 24, rows: 6, cols: 4, x0: 0, x1: 0 },
    { n: 6, rows: 3, cols: 2, x0: 26, x1: 42 },
  ];
  const N = COLS.reduce((a, c) => a + c.n, 0);
  const layerOf = [], first = [];
  COLS.forEach((c, L) => { first.push(layerOf.length); for (let i = 0; i < c.n; i++) layerOf.push(L); });
  const net = new THREE.Group();
  net.visible = false;
  scene.add(net);

  const wr = rng(512);
  const W1 = [], W2 = [], B1 = [];
  for (let j = 0; j < 24; j++) { W1.push(Array.from({ length: 6 }, () => (wr() * 2 - 1) * .9)); B1.push((wr() - .55) * .4); }
  for (let k = 0; k < 6; k++) W2.push(Array.from({ length: 24 }, () => (wr() * 2 - 1) * .6));
  const acts = new Float32Array(N);
  function forward(seed) {
    const r = rng(seed), x = Array.from({ length: 6 }, () => r() * 2 - 1);
    const h = W1.map((w, j) => Math.max(0, w.reduce((s, v, i) => s + v * x[i], B1[j])));
    const o = W2.map((w) => w.reduce((s, v, j) => s + v * h[j], 0));
    const nx = Math.max(...x.map(Math.abs)) || 1, nh = Math.max(...h) || 1, no = Math.max(...o.map(Math.abs)) || 1;
    x.forEach((v, i) => acts[i] = Math.abs(v) / nx);
    h.forEach((v, j) => acts[6 + j] = v / nh);
    o.forEach((v, k) => acts[30 + k] = Math.abs(v) / no);
  }
  forward(1);

  const shellMat = phys({ color: 0xe6ebf5, metalness: .1, roughness: .03, clearcoat: 1, clearcoatRoughness: .02, iridescence: .6, iridescenceIOR: 1.35,
    envMapIntensity: 1.6, transparent: true, opacity: .34, depthWrite: false });
  const ringMat = phys({ color: 0xe9e6e0, metalness: 1, roughness: .1, transparent: true, opacity: 0 });
  const ringGeo = new THREE.TorusGeometry(1.56, .1, 16, 72); ringGeo.rotateY(Math.PI / 2);
  const bands = new THREE.InstancedMesh(ringGeo, ringMat, N);
  const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const shells = new THREE.InstancedMesh(new THREE.SphereGeometry(1.5, 64, 40), shellMat, N);
  const cores = new THREE.InstancedMesh(new THREE.SphereGeometry(.72, 40, 24), coreMat, N);
  shells.renderOrder = 3;
  for (let i = 0; i < N; i++) cores.setColorAt(i, new THREE.Color(0, 0, 0));
  bands.instanceMatrix = shells.instanceMatrix;      /* same placement as the shells */
  net.add(cores, bands, shells);

  /* Edges: every input to every hidden unit, every hidden unit to every
     output. Brightness is the weight's size times the source's activation;
     warm for positive weights, cool for negative. The pulse is a band that
     travels along each edge on the shared clock. */
  const edges = [];
  for (let i = 0; i < 6; i++) for (let j = 0; j < 24; j++) edges.push([i, 6 + j, 0, W1[j][i]]);
  for (let j = 0; j < 24; j++) for (let k = 0; k < 6; k++) edges.push([6 + j, 30 + k, 1, W2[k][j]]);
  const E = edges.length;
  const eg = new THREE.BufferGeometry();
  const ePos = new Float32Array(E * 6), eT = new Float32Array(E * 2), eL = new Float32Array(E * 2),
    eW = new Float32Array(E * 2), eA = new Float32Array(E * 2);
  edges.forEach(([a, b, L, w], k) => {
    eT[k * 2] = 0; eT[k * 2 + 1] = 1; eL[k * 2] = eL[k * 2 + 1] = L; eW[k * 2] = eW[k * 2 + 1] = w;
  });
  eg.setAttribute("position", new THREE.BufferAttribute(ePos, 3));
  eg.setAttribute("aT", new THREE.BufferAttribute(eT, 1));
  eg.setAttribute("aL", new THREE.BufferAttribute(eL, 1));
  eg.setAttribute("aW", new THREE.BufferAttribute(eW, 1));
  eg.setAttribute("aA", new THREE.BufferAttribute(eA, 1));
  function edgeActs() {
    edges.forEach(([a], k) => { eA[k * 2] = eA[k * 2 + 1] = acts[a]; });
    eg.attributes.aA.needsUpdate = true;
  }
  edgeActs();
  const edgeMat = new THREE.ShaderMaterial({
    uniforms: {
      uPulse: { value: -1 }, uRun: { value: 0 }, uFade: { value: 0 },
      uPos: { value: new THREE.Color(1, .55, .2) }, uNeg: { value: new THREE.Color(.35, .3, 1) }, uAlphaK: { value: .2 },
    },
    vertexShader: `attribute float aT; attribute float aL; attribute float aW; attribute float aA;
      varying float vP; varying float vW; varying float vA;
      void main(){ vP = aL + aT; vW = aW; vA = aA; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uPulse; uniform float uRun; uniform float uFade; uniform float uAlphaK;
      uniform vec3 uPos; uniform vec3 uNeg; varying float vP; varying float vW; varying float vA;
      void main(){
        float hit = exp(-pow((vP - uPulse) * 3.2, 2.0)) * uRun;
        float k = abs(vW) * (0.22 + 0.35 * vA + (0.3 + vA) * hit * 2.8) * uFade;
        vec3 c = (vW >= 0.0 ? uPos : uNeg) * k;
        gl_FragColor = vec4(c, clamp(k * uAlphaK, 0.0, 1.0));
      }`,
    transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });
  const edgeLines = new THREE.LineSegments(eg, edgeMat);
  edgeLines.frustumCulled = false;
  net.add(edgeLines);

  /* The network as a built object: every weight is a glass fibre plugged
     into its two neurons with a gold ferrule, and each layer hangs on
     chrome posts between a plinth and a top rail. The light in the lines
     above is what travels down the fibres. */
  const rig = new THREE.Group(); net.add(rig);
  const fibreMat = phys({ color: 0xcdd5e6, metalness: 0, roughness: .16, clearcoat: 1, clearcoatRoughness: .05, transparent: true, opacity: 0, depthWrite: false });
  const fibreGeo = new THREE.CylinderGeometry(.045, .045, 1, 8, 1, true);
  const fibres = new THREE.InstancedMesh(fibreGeo, fibreMat, E); fibres.frustumCulled = false; fibres.renderOrder = 2;
  const rigMats = [
    phys({ color: 0xd9ab4c, metalness: 1, roughness: .2 }),                                  /* 0 gold */
    phys({ color: 0xe6e3dd, metalness: 1, roughness: .09 }),                                 /* 1 chrome */
    phys({ color: 0x15161a, metalness: .75, roughness: .32, clearcoat: .6, clearcoatRoughness: .25, normalMap: BR, normalScale: NSC() }),  /* 2 anodised */
  ];
  const ferrules = new THREE.InstancedMesh(new THREE.CylinderGeometry(.13, .1, .5, 12), rigMats[0], E * 2); ferrules.frustumCulled = false;
  rig.add(fibres, ferrules);
  const G_RPOST = new THREE.CylinderGeometry(.14, .14, 1, 20), G_PLINTH = new THREE.BoxGeometry(4.4, 1, 1), G_TRIM = new THREE.BoxGeometry(4.7, .16, 1),
    G_RAIL = new THREE.BoxGeometry(.7, .4, 1), G_FOOT = new THREE.CylinderGeometry(.5, .6, .5, 24), G_NUT = new THREE.CylinderGeometry(.3, .3, .3, 6);
  const racks = COLS.map((c) => {
    const mk = (geo, m) => { const o = new THREE.Mesh(geo, rigMats[m]); o.castShadow = true; o.receiveShadow = true; rig.add(o); return o; };
    return {
      posts: Array.from({ length: c.cols }, () => mk(G_RPOST, 1)), nuts: Array.from({ length: c.cols * 2 }, () => mk(G_NUT, 0)),
      plinth: mk(G_PLINTH, 2), trim: mk(G_TRIM, 1), rail: mk(G_RAIL, 2), feet: [mk(G_FOOT, 1), mk(G_FOOT, 1)],
    };
  });
  const netGroundMat = new THREE.ShadowMaterial({ opacity: 0 });
  const netGround = new THREE.Mesh(new THREE.PlaneGeometry(180, 110), netGroundMat);
  netGround.rotation.x = -Math.PI / 2; netGround.position.y = -17.4; netGround.receiveShadow = true; rig.add(netGround);
  cores.castShadow = true; bands.castShadow = true; ferrules.castShadow = true;

  const nodePos = Array.from({ length: N }, () => new THREE.Vector3());
  let lastNex = -1;
  const o3 = new THREE.Object3D(), UP = new THREE.Vector3(0, 1, 0), dv = new THREE.Vector3();
  function layoutNet(nex) {
    if (Math.abs(nex - lastNex) < 1e-4) return;
    lastNex = nex;
    COLS.forEach((c, L) => {
      const sp = 5, spz = 5 * (1 + nex * .7);
      for (let i = 0; i < c.n; i++) {
        const row = Math.floor(i / c.cols), col = i % c.cols;
        nodePos[first[L] + i].set(lerp(c.x0, c.x1, nex), (row - (c.rows - 1) / 2) * sp, (col - (c.cols - 1) / 2) * spz);
      }
    });
    for (let i = 0; i < N; i++) {
      o3.position.copy(nodePos[i]); o3.updateMatrix();
      shells.setMatrixAt(i, o3.matrix); cores.setMatrixAt(i, o3.matrix);
    }
    shells.instanceMatrix.needsUpdate = cores.instanceMatrix.needsUpdate = true;
    shells.computeBoundingSphere(); cores.computeBoundingSphere();
    edges.forEach(([a, b], k) => {
      nodePos[a].toArray(ePos, k * 6); nodePos[b].toArray(ePos, k * 6 + 3);
      dv.subVectors(nodePos[b], nodePos[a]); const len = dv.length(); dv.multiplyScalar(1 / len);
      o3.quaternion.setFromUnitVectors(UP, dv);
      o3.position.copy(nodePos[a]).addScaledVector(dv, len / 2); o3.scale.set(1, len - 3.2, 1); o3.updateMatrix(); fibres.setMatrixAt(k, o3.matrix);
      o3.scale.set(1, 1, 1);
      o3.position.copy(nodePos[a]).addScaledVector(dv, 1.66); o3.updateMatrix(); ferrules.setMatrixAt(k * 2, o3.matrix);
      o3.quaternion.setFromUnitVectors(UP, dv.negate());
      o3.position.copy(nodePos[b]).addScaledVector(dv, 1.66); o3.updateMatrix(); ferrules.setMatrixAt(k * 2 + 1, o3.matrix);
    });
    o3.quaternion.identity(); o3.scale.set(1, 1, 1);
    fibres.instanceMatrix.needsUpdate = ferrules.instanceMatrix.needsUpdate = true;
    COLS.forEach((c, L) => {
      const R = racks[L], x = lerp(c.x0, c.x1, nex), spz = 5 * (1 + nex * .7), Hh = (c.rows - 1) * 5 / 2, D = (c.cols - 1) * spz;
      R.posts.forEach((m, i) => {
        const z = (i - (c.cols - 1) / 2) * spz;
        m.position.set(x, -.3, z); m.scale.y = Hh * 2 + 5.6;
        R.nuts[i * 2].position.set(x, Hh + 2.75, z); R.nuts[i * 2 + 1].position.set(x, -Hh - 2.95, z);
      });
      R.plinth.position.set(x, -Hh - 3.6, 0); R.plinth.scale.z = D + 5.4;
      R.trim.position.set(x, -Hh - 3.1, 0); R.trim.scale.z = D + 5.7;
      R.rail.position.set(x, Hh + 2.4, 0); R.rail.scale.z = D + 2.4;
      R.feet.forEach((m, i) => m.position.set(x, -Hh - 4.35, (i ? 1 : -1) * (D / 2 + 1.4)));
    });
    eg.attributes.position.needsUpdate = true;
  }
  layoutNet(0);

  /* ================= labels ========================================= */
  /* Each label: an object to follow, candidate points in its space (the
     dot snaps to whichever sits furthest toward the label's column). */
  const L = (n, a, b, sh) => ({ n, a, b, sh: sh || a });
  const labels = [
    { set: "block", obj: out, pts: pOut.pts, l: L("01", "Output", `Next token: “${NEXT}”`) },
    { set: "block", obj: ffn, pts: pFfn.pts, l: L("02", "Feed-forward", "A neural network, four times wider", "FFN") },
    { set: "block", obj: pNorm2.obj, pts: pNorm2.pts, l: L("03", "LayerNorm", "Rescales before the network", "Norm") },
    { set: "block", obj: attn, pts: pAttn.pts, l: L("04", "Attention", "Eight heads; each word reads the ones before") },
    { set: "block", obj: pNorm1.obj, pts: pNorm1.pts, l: L("05", "LayerNorm", "Rescales before attention", "Norm") },
    { set: "block", obj: embed, pts: pEmbed.pts, l: L("06", "Embeddings", "Your words, as vectors", "Embed") },
    { set: "block", obj: resid, pts: () => pResid.pts(), l: L("07", "Residual stream", "Adds each layer's output back in", "Residual") },
    { set: "net", obj: net, pts: () => [nodePos[0], nodePos[1]], l: L("01", "Input", "One token, six of its numbers") },
    { set: "net", obj: net, pts: () => [nodePos[6], nodePos[7], nodePos[8], nodePos[9]], l: L("02", "Hidden layer", "Four times wider, then ReLU", "Hidden") },
    { set: "net", obj: net, pts: () => [nodePos[30], nodePos[31]], l: L("03", "Output", "Back to six, added to the stream") },
    { set: "net", obj: net, pts: () => { const a = nodePos[4], b = nodePos[6 + 20]; return [a.clone().lerp(b, .5)]; }, l: L("04", "Weights", "Warm positive, cool negative") },
  ];
  const NS = "http://www.w3.org/2000/svg";
  for (const lb of labels) {
    const el = document.createElement("div");
    el.className = "mdl-lbl";
    el.innerHTML = `<b>${lb.l.n}</b><span class="l">${lb.l.a}</span><span class="s">${lb.l.sh}</span><i>${lb.l.b}</i>`;
    labelBox.appendChild(el);
    const pl = document.createElementNS(NS, "polyline");
    const dot = document.createElementNS(NS, "circle"); dot.setAttribute("r", "2.2");
    leads.append(pl, dot);
    Object.assign(lb, { el, pl, dot, w: 0 });
  }

  /* ================= blueprint: surfaces swapped for edges ========== */
  let bpBuilt = false, bp = false;
  const bpLines = [];
  const lineMat = new THREE.LineBasicMaterial({ color: 0xffb454, transparent: true, opacity: .9, toneMapped: false });
  const wireMat = new THREE.MeshBasicMaterial({ color: 0xffb454, wireframe: true, transparent: true, opacity: .4, toneMapped: false });
  function buildBlueprint() {
    for (const m of meshes) {
      const ln = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 28), lineMat);
      ln.position.copy(m.position); ln.rotation.copy(m.rotation); ln.scale.copy(m.scale);
      ln.visible = false; m.parent.add(ln); bpLines.push({ ln, m });
    }
    const ws = new THREE.InstancedMesh(new THREE.SphereGeometry(1.5, 10, 6), wireMat, N);
    ws.instanceMatrix = shells.instanceMatrix; ws.visible = false; net.add(ws);
    bpLines.push({ ln: ws, m: shells });
    bpBuilt = true;
  }
  function setBlueprint(on) {
    if (on && !bpBuilt) buildBlueprint();
    bp = on;
    for (const { ln, m } of bpLines) { ln.visible = on; m.visible = !on; }
    rig.visible = !on; bands.visible = !on;
    bpBtn.setAttribute("aria-pressed", String(on));
    dirty = true;
  }

  /* ================= theme ========================================== */
  let lightTheme = false;
  function themeColors() {
    const cs = getComputedStyle(document.documentElement);
    const ember = cs.getPropertyValue("--ember").trim() || "#ffb454";
    const violet = cs.getPropertyValue("--violet").trim() || "#6e4fd8";
    const ground = cs.getPropertyValue("--ground-rgb").trim().split(/\s+/).map(Number);
    lightTheme = (ground[0] || 0) > 128;
    lineMat.color.set(ember); wireMat.color.set(ember);
    edgeMat.uniforms.uPos.value.set(ember); edgeMat.uniforms.uNeg.value.set(violet);
    /* On a dark page the edges are light; on a light page, ink. */
    edgeMat.uniforms.uAlphaK.value = lightTheme ? 1.6 : .2;
    if (!lightTheme) { edgeMat.uniforms.uPos.value.multiplyScalar(1.6); edgeMat.uniforms.uNeg.value.multiplyScalar(2.2); }
    coreTint.set(ember);
    dirty = true;
  }
  const coreTint = new THREE.Color();
  themeColors();
  new MutationObserver(themeColors).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", themeColors);

  /* ================= post: MSAA, HDR, bloom, ACES, grain ============ */
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: LITE ? 2 : Math.min(8, renderer.capabilities.maxSamples || 4) });
  const composer = new EffectComposer(renderer, rt);
  /* The scene is only ever drawn into the second target (two swaps a
     frame); the first just carries full-screen passes. */
  if (LITE) { composer.renderTarget1.samples = 0; composer.renderTarget1.depthBuffer = false; }
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .34, .22, 1.05);
  /* The stock bloom blends with alpha too, which would turn the whole
     transparent canvas opaque. Add light, leave coverage alone. */
  {
    const bm = bloom.blendMaterial;
    bm.blending = THREE.CustomBlending; bm.blendEquation = THREE.AddEquation;
    bm.blendSrc = THREE.OneFactor; bm.blendDst = THREE.OneFactor;
    bm.blendSrcAlpha = THREE.ZeroFactor; bm.blendDstAlpha = THREE.OneFactor;
  }
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grain = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uAmt: { value: .045 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; uniform float uAmt; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){
        vec4 c = texture2D(tDiffuse, vUv);
        /* Glow over empty canvas has colour but no coverage; give it
           coverage equal to its brightness so the page composites it as
           light everywhere, not only where something solid sits. */
        c.a = max(c.a, max(max(c.r, c.g), c.b));
        float n = h(gl_FragCoord.xy + fract(uTime) * 91.7) - .5;
        c.rgb += n * uAmt * c.a;
        gl_FragColor = c;
      }`,
  });
  composer.addPass(grain);

  /* ================= sizing and adaptive quality ==================== */
  /* Full device resolution first (up to 3x). It only steps down when the
     frame rate stays low, and never below the screen's own pixel grid
     unless the device is a 1x screen that still cannot keep up. */
  const NATIVE = Math.min(window.devicePixelRatio || 1, LITE
    ? Math.max(1, Math.min(2, Math.sqrt(1.3e6 / Math.max(1, stage.clientWidth * stage.clientHeight))))   /* about 1.3 million pixels */
    : 3);
  const DPRS = [...new Set([NATIVE, Math.min(NATIVE, 2), Math.min(NATIVE, 1.5), 1])];
  let q = 0, W = 1, H = 1;
  function resize() {
    W = Math.max(1, stage.clientWidth); H = Math.max(1, stage.clientHeight);
    renderer.setPixelRatio(DPRS[q]);
    renderer.setSize(W, H, false);
    composer.setPixelRatio(DPRS[q]);
    composer.setSize(W, H);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
    for (const lb of labels) lb.w = lb.el.offsetWidth;
    leads.setAttribute("viewBox", `0 0 ${W} ${H}`);
    dirty = true;
  }
  let fpsT = 0, fpsN = 0, lowRuns = 0;
  function quality(dt) {
    /* A hidden or throttled tab reports terrible frame times that say
       nothing about the GPU; never lower the resolution because of them. */
    if (document.hidden || dt > .25) { fpsT = 0; fpsN = 0; lowRuns = 0; return; }
    fpsT += dt; fpsN++;
    if (fpsT < 2) return;
    const fps = fpsN / fpsT; fpsT = 0; fpsN = 0;
    if (fps >= (LITE ? 48 : 30)) { lowRuns = 0; return; }
    if (++lowRuns < 2) return;                 /* two slow windows in a row */
    lowRuns = 0;
    if (q < DPRS.length - 1) { q++; resize(); }
    else if (bloom.enabled) bloom.enabled = false;
  }

  /* ================= input ========================================== */
  const ptr = { x: 0, y: 0, tx: 0, ty: 0 };
  if (matchMedia("(pointer: fine)").matches) {
    addEventListener("pointermove", (e) => {
      ptr.tx = e.clientX / innerWidth * 2 - 1; ptr.ty = e.clientY / innerHeight * 2 - 1;
      if (still) dirty = true;
    }, { passive: true });
  }
  let tiltOn = false;
  function askTilt() {
    if (tiltOn || !("DeviceOrientationEvent" in window) || matchMedia("(pointer: fine)").matches) return;
    const listen = () => {
      tiltOn = true;
      addEventListener("deviceorientation", (e) => {
        if (e.gamma == null) return;
        ptr.tx = Math.max(-1, Math.min(1, e.gamma / 30));
        ptr.ty = Math.max(-1, Math.min(1, (e.beta - 45) / 30));
      });
    };
    const rp = DeviceOrientationEvent.requestPermission;
    if (typeof rp === "function") rp().then((s) => { if (s === "granted") listen(); }).catch(() => {});
    else listen();
  }

  /* Hold to run. The same press unlocks audio and tilt, which browsers
     gate behind a gesture. */
  const sound = new Sound();
  let holding = false, hold = 0, running = false, run = 0, done = false;
  function press(e) {
    if (e && e.button > 0) return;
    if (holding) return;
    holding = true; done = false;
    sound.ensure(); askTilt();
    wake();
  }
  function release() { holding = false; sound.charge(0); }
  holdBtn.addEventListener("pointerdown", (e) => { holdBtn.setPointerCapture && holdBtn.setPointerCapture(e.pointerId); press(e); });
  holdBtn.addEventListener("pointerup", release);
  holdBtn.addEventListener("pointercancel", release);
  holdBtn.addEventListener("lostpointercapture", release);
  holdBtn.addEventListener("contextmenu", (e) => e.preventDefault());
  holdBtn.addEventListener("keydown", (e) => {
    if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); press(); }
  });
  holdBtn.addEventListener("keyup", (e) => { if (e.key === " " || e.key === "Enter") release(); });
  function setRunning(on) {
    running = on;
    holdBtn.setAttribute("aria-pressed", String(on));
    holdLbl.textContent = on ? "Hold to stop it" : "Hold to run it";
    sound.tick(1.4, on ? 1800 : 900); sound.hum(on);
    if (on) phase = 0;
    dirty = true;
  }
  bpBtn.addEventListener("click", () => setBlueprint(!bp));
  ctl.hidden = false;

  /* ================= the loop: one clock drives everything ========== */
  const cur = sampleCues(0, {}), tgt = {};
  const v3 = new THREE.Vector3(), envRot = { x: 0, y: 0 };
  let phase = 0, passes = 1, stage6 = -1, lastPose = "";
  if (LITE) { renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true; }

  function progress() {
    if (still) return 0;
    const r = section.getBoundingClientRect();
    return clamp01(-r.top / Math.max(1, r.height - innerHeight));
  }

  function place(c) {
    const narrow = W < 760;
    const fov = camera.fov * DEG;
    const frame = c.frame * (narrow ? .92 : 1);
    const fit = (frame / 2) / Math.tan(fov / 2) / Math.min(1, camera.aspect);
    const polar = (c.polar + ptr.y * 3 + (still ? 0 : Math.sin(time * .21) * 1.5)) * DEG;
    const az = (c.az + ptr.x * 5 + (still ? 0 : Math.sin(time * .17) * 3)) * DEG;
    camera.position.set(
      fit * Math.sin(polar) * Math.sin(az),
      c.ty + fit * Math.cos(polar),
      fit * Math.sin(polar) * Math.cos(az));
    camera.lookAt(0, c.ty, 0);
    const ox = narrow ? 0 : c.ox, oy = narrow ? .14 : 0;
    camera.setViewOffset(W, H, -ox * W, -oy * H, W, H);
  }

  /* The exploded view: every part gets a lift and an order; top parts
     leave first and come back last. */
  function explode(e) {
    for (const p of parts) {
      if (p.fixed) continue;
      const delay = (1 - p.order) * .42;
      p.t = ease((e - delay) / .58);
      p.obj.position.y = p.base + p.lift * p.t;
    }
    residH = RES_H + pOut.lift * pOut.t;
    for (const r of rods) r.scale.y = residH / RES_H;
    for (const r of rings) r.ring.position.y = r.y + r.p.lift * r.p.t;
  }

  /* As the network comes out, the block dissolves around it: the FFN last,
     so the network visibly grows out of it. */
  function setFade(p, f) {
    if (Math.abs(p.fade - f) < 1e-3) return;
    p.fade = f;
    for (const m of p.mats) {
      m.opacity = m.userData.op * f;
      m.transparent = f < .999 || m.userData.noDepth;
      m.depthWrite = m.userData.noDepth ? false : f > .6;
    }
    p.obj.visible = f > .01;
  }
  function netShow(n) {
    const a = ease(n);
    for (const p of parts) setFade(p, p === pFfn ? 1 - clamp01((n - .2) * 2.2) : 1 - clamp01(n * 2.4));
    net.visible = a > .005;
    net.scale.setScalar(lerp(.12, 1, a));
    net.position.set(0, pFfn.obj.position.y + 14.1 + 3.5, 0);
    edgeMat.uniforms.uFade.value = a;
    shellMat.opacity = .34 * a; ringMat.opacity = a;
    fibreMat.opacity = .17 * a; netGroundMat.opacity = .4 * a;
    for (const m of rigMats) { m.opacity = a; m.transparent = a < .999; }
    groundMat.opacity = .42 * (1 - clamp01(n * 2.4));
  }

  function layoutLabels() {
    const blockShow = still ? 0 : clamp01((cur.ex - .6) / .3) * (1 - clamp01(cur.net * 3));
    const netShowAmt = still ? 0 : clamp01((cur.net - .75) / .25);
    const set = netShowAmt > blockShow ? "net" : "block";
    const show = Math.max(blockShow, netShowAmt);
    labelBox.style.opacity = show; leads.style.opacity = show;
    const active = labels.filter((lb) => lb.set === set);
    for (const lb of labels) {
      const on = lb.set === set && show > 0;
      lb.el.style.display = on ? "" : "none";
      lb.pl.style.display = lb.dot.style.display = on ? "" : "none";
    }
    if (show <= 0) return;
    const narrow = W < 760;
    const cols = [[], []];
    let right = 0;
    active.forEach((lb, i) => {
      const side = narrow ? i % 2 : 1;
      let best = null;
      for (const c of lb.pts()) {
        v3.copy(c); lb.obj.localToWorld(v3); v3.project(camera);
        const sx = (v3.x * .5 + .5) * W, sy = (-v3.y * .5 + .5) * H;
        const score = side ? sx : -sx;
        if (!best || score > best.score) best = { sx, sy, score };
      }
      lb.sx = best.sx; lb.sy = best.sy;
      right = Math.max(right, lb.sx);
      cols[side].push(lb);
    });
    const maxW = Math.max(...active.map((lb) => lb.w || lb.el.offsetWidth));
    cols.forEach((list, s) => {
      if (!list.length) return;
      list.sort((a, b) => a.sy - b.sy);
      const gap = narrow ? 28 : 42;
      let y = -1e9;
      for (const lb of list) { lb.ly = Math.max(lb.sy, y + gap); y = lb.ly; }
      const over = y - (H - (narrow ? 90 : 60));
      if (over > 0) for (const lb of list) lb.ly -= over;
      const colX = narrow ? (s === 0 ? 10 : W - 10) : Math.min(W - maxW - 24, right + 36);
      for (const lb of list) {
        const w = lb.w || lb.el.offsetWidth;
        const left = narrow && s === 0;
        const lx = left ? colX : (narrow ? colX - w : colX);
        lb.el.style.transform = `translate(${lx.toFixed(1)}px, ${(lb.ly - 8).toFixed(1)}px)`;
        lb.el.style.textAlign = narrow && s === 1 ? "right" : "left";
        const ex = left ? colX + w + 6 : (narrow ? colX - w - 6 : colX - 8);
        const elbow = left ? ex + 12 : ex - 12;
        lb.pl.setAttribute("points", `${ex.toFixed(1)},${lb.ly.toFixed(1)} ${elbow.toFixed(1)},${lb.ly.toFixed(1)} ${lb.sx.toFixed(1)},${lb.sy.toFixed(1)}`);
        lb.dot.setAttribute("cx", lb.sx.toFixed(1)); lb.dot.setAttribute("cy", lb.sy.toFixed(1));
      }
    });
  }

  function beatsFor(p) {
    beats.forEach((b, i) => {
      const [a, z] = BEATS[i];
      const v = still ? 1 : clamp01((p - a) / .045) * clamp01((z - p) / .045);
      b.style.setProperty("--v", v.toFixed(3));
      b.classList.toggle("on", v > .02);
    });
  }

  /* Where each layer sits on the way up, 0 = embeddings, 1 = output. */
  const AT = { embed: .04, attn: .34, ffn: .68, out: .96 };
  const col = new THREE.Color();

  function tick(now) {
    raf = 0;
    const rawDt = (now - last) / 1000, dt = Math.min(.05, rawDt); last = now;
    const p = progress();
    sampleCues(p, tgt);
    const k = still ? 1 : 1 - Math.exp(-dt * 4.2);
    for (const key of KEYS) cur[key] += (tgt[key] - cur[key]) * k;
    ptr.x += (ptr.tx - ptr.x) * (still ? 1 : 1 - Math.exp(-dt * 3));
    ptr.y += (ptr.ty - ptr.y) * (still ? 1 : 1 - Math.exp(-dt * 3));

    time += dt * cur.ts;                        /* slow motion is one multiply */

    /* hold ring */
    if (holding && !done) {
      hold = Math.min(1, hold + dt / 1.1);
      sound.charge(hold);
      if (hold >= 1) { done = true; setRunning(!running); sound.charge(0); }
    } else hold = Math.max(0, hold - dt * (done ? 1.6 : 3));
    holdBtn.style.setProperty("--hold", hold.toFixed(3));

    /* one pass of the sentence up the block every ~1.8 s while running */
    run += ((running ? 1 : 0) - run) * (still ? 1 : 1 - Math.exp(-dt * (running ? 2 : 3)));
    if (running) {
      phase += dt * cur.ts / 1.8;
      if (phase >= 1) { phase -= 1; passes++; forward(passes); edgeActs(); }
      const s6 = Math.floor(phase * 6);
      if (s6 !== stage6) { stage6 = s6; if (s6 < 5) sound.tick(.3 + s6 * .05, 1500 + s6 * 320); }
    }
    const u = running || run > .01 ? phase : -1;
    const bump = (x, w = 7) => Math.exp(-Math.pow((u - x) * w, 2)) * run;

    for (const m of tileMats) m.emissiveIntensity = .08 * run + 2.4 * bump(AT.embed);
    finMat.emissiveIntensity = 3 * bump(AT.attn);
    decalMat.color.setScalar(.75 + 2.6 * bump(AT.attn));
    ffnMat.emissiveIntensity = .08 * run + 2.6 * bump(AT.ffn);
    const lit = u > AT.out - .06 ? 1 : 0;      /* the answer stays up once it lands */
    outMat.emissiveIntensity = run * (lit * 1.1 + 2 * bump(AT.out, 9));
    rodMat.emissiveIntensity = run * (.12 + .5 * Math.max(bump(AT.attn + .1), bump(AT.ffn + .1)));

    /* the network's own pulse runs on the same phase: column 0 at the
       start, column 2 at the end */
    const pulse = phase * 2.8 - .3;
    edgeMat.uniforms.uPulse.value = pulse;
    edgeMat.uniforms.uRun.value = run;
    const a = ease(cur.net);
    for (let i = 0; i < N; i++) {
      const hit = Math.exp(-Math.pow((layerOf[i] - pulse) * 2.4, 2)) * run;
      const g = (.12 + acts[i] * (.75 + hit * 3.2)) * a;
      cores.setColorAt(i, col.copy(coreTint).multiplyScalar(lightTheme ? Math.min(1, .3 + g * .7) : g));
    }
    cores.instanceColor.needsUpdate = true;

    explode(cur.ex);
    layoutNet(cur.nex);
    netShow(cur.net);
    /* The light never moves, so on a phone the shadows are redrawn only
       while the parts do: that is a second pass over the whole scene. */
    if (LITE) {
      const pose = `${cur.ex.toFixed(3)} ${cur.nex.toFixed(3)} ${cur.net.toFixed(3)} ${bp}`;
      renderer.shadowMap.needsUpdate = pose !== lastPose; lastPose = pose;
    }

    /* the studio turns with the cursor */
    envRot.x += (ptr.y * .45 - envRot.x) * k; envRot.y += (-ptr.x * .8 - envRot.y) * k;
    scene.environmentRotation.set(envRot.x, envRot.y, 0);

    place(cur);
    beatsFor(p);
    layoutLabels();
    grain.uniforms.uTime.value = time;
    composer.render(dt);
    dirty = false;

    if (!still) quality(rawDt);
    if (visible && (!still || holding || hold > 0 || running || run > .002)) wake();
  }
  function wake() { if (!raf) { last = performance.now() - 16; raf = requestAnimationFrame(tick); } }

  new IntersectionObserver((es) => {
    visible = es[0].isIntersecting;
    if (visible) wake();
  }).observe(section);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && visible) wake(); });
  if (still) {
    const kick = () => { if (dirty) wake(); };
    addEventListener("pointermove", kick, { passive: true });
    setInterval(kick, 250);
  }

  new ResizeObserver(resize).observe(stage);
  resize();
  explode(0); netShow(0); place(cur);

  /* Compile every shader behind the curtain, then fade in: no hitching
     on the first frame the reader actually sees. The network is compiled
     too, though it starts hidden. */
  net.visible = true;
  try { await renderer.compileAsync(scene, camera); } catch (e) { /* compile on first draw instead */ }
  net.visible = false;
  composer.render(0);
  section.classList.add("mdl-on");
  wake();

  /* Exposed for poking at from the console. */
  return { renderer, scene, camera, setBlueprint, setRunning, labels };
}
