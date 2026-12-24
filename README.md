# davidjeremieanand.com

Personal site. One file, no build step, no dependencies.

## Why it's a single file

The whole page is `index.html` — markup and CSS together, no JavaScript, no webfonts, no
external requests of any kind. That is a deliberate performance decision rather than
laziness:

- **One request.** The browser fetches the document and it is done. There is no CSS file to
  block rendering, no font to swap in late and reflow the page, no analytics script.
- **No layout shift.** Type is set in system font stacks, so the first paint is the final
  paint. A webfont would cost an extra request and a visible reflow for a face most readers
  would not consciously notice.
- **The graphics are inline SVG.** The calibrated scales under each figure are a few `<line>`
  elements, which cost less than an image request and stay sharp at any density.

Total weight is roughly 25 KB uncompressed, well under one TCP round trip after compression.

## Local preview

No tooling required — open the file:

```bash
start index.html
```

Or serve it if you prefer a real origin:

```bash
python -m http.server 8000
```

## Deployment

Published with GitHub Pages from the default branch. Pushing to `main` deploys.

### Pointing a custom domain at it

1. Register the domain.
2. At the DNS host, create these records:

   | type | name | value |
   |---|---|---|
   | `A` | `@` | `185.199.108.153` |
   | `A` | `@` | `185.199.109.153` |
   | `A` | `@` | `185.199.110.153` |
   | `A` | `@` | `185.199.111.153` |
   | `CNAME` | `www` | `jeremie2002-sudo.github.io` |

3. Add the domain under **Settings → Pages → Custom domain**. That writes a `CNAME` file to
   the repo.
4. Wait for the certificate to issue, then tick **Enforce HTTPS**.

Do step 3 only after DNS has propagated. Adding the `CNAME` file first makes GitHub redirect
the `github.io` address to a domain that does not resolve yet, which takes the site offline
until DNS catches up.

## The model section (`#model`)

Between About and Work sits one live three.js scene, built entirely in code in
[`model.js`](model.js): a transformer block machined from metal and glass (embeddings
carrying the hero's sentence as tokens, LayerNorm, attention with eight heads and an etched
causal pattern, LayerNorm, feed-forward, output, residual-stream rods). Scrolling takes it
apart, then dives into the feed-forward layer, which opens into a 6 → 24 → 6 neural network
that runs a real forward pass on its own seeded weights. No model files, images, video or
audio files: textures are drawn into canvases at boot, sound is synthesized.

- **Scroll is the camera.** The section is a 560vh track with a sticky stage; `CUES` in
  `model.js` maps scroll progress to shots (framed by size, so phones and monitors match,
  plus `ex` explode, `net` network out, `nex` network apart), and `BEATS` maps it to the five
  blocks of copy.
- **Interactions:** cursor (or phone tilt) turns the studio light; *Hold to run it* sends
  "I build AI systems, then prove they" up the block and through the network every ~1.8 s
  and lights the next token, "work"; *Blueprint* swaps every surface for its edges.
- **Cost:** nothing on first paint. three.js (vendored, unmodified r187, in `vendor/three/`,
  ~435 KB gzipped as unminified files) and `model.js` load only after the page's `load`
  event (or 4 s, whichever is first), once the reader is within half a screen.
- **Fallbacks:** no WebGL2 → the beats render as ordinary prose; `prefers-reduced-motion`
  → one still frame of the block with no scroll-driven motion. Quality steps down (pixel
  ratio, then bloom) if the frame rate drops under 40 fps.
- **Phones and tablets** (`pointer: coarse`) run a lighter build: half-size textures, a 1024
  shadow map, 2x MSAA, about 1.3 million pixels. At desktop settings the scene took about
  1 GB on a 3x phone and iOS Safari killed the tab. If a tab still dies while the scene
  runs, the next loads show the prose for a week (`localStorage` key `dja-mdl`).
- `window.__model` exposes `setBlueprint`, `setRunning`, the scene and labels for console poking.
