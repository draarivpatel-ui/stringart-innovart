# StringArt Studio

StringArt is a standalone, zero-dependency, offline-first geometric nail-loom, envelope-curve, and craft fabrication studio created for InnovArt 2027. It runs entirely in the browser and includes a deterministic CommonJS and browser-compatible geometry engine.

AI coding tools wrote most of the code and tests under human direction.

## What it does

- Computes exact millimeter nail coordinates for circle, polygon, and four-quadrant parabolic-axis frames.
- Supports 16 to 360 nails and warns when the nearest nail spacing is below 4.0 mm.
- Generates up to four independent thread layers with modular, constant-step, or parabolic chord rules.
- Skips zero-length self-chords deterministically.
- Measures geometric thread length, nail-wrap allowance, knot allowance, meters, and yards.
- Decomposes each layer graph into minimum continuous winding runs and ordered nail-by-nail instructions.
- Computes vector tension at every nail, force direction, chord degree, radial and tangential force components, peak stress, and whole-board equilibrium.
- Exports fabrication-ready SVG, formula-injection-safe CSV, Markdown maker sheets, and validated JSON workspaces.
- Provides a responsive light and dark studio with localStorage autosave, print styles, keyboard-accessible controls, a winding scrubber, and a nail-stress heatmap.

## Zero-dependency offline use

There are no runtime or development packages to install. Open `index.html` directly in a modern browser, or serve the folder with any local static file server. One convenient option is:

```sh
python3 -m http.server 8000
```

Then open the local server address printed by that tool. The service worker caches the application shell and icons for offline repeat visits when the app is served rather than opened as a file.

## Verification

The test suite uses only the built-in Node test runner:

```sh
npm test
```

If Node is available but npm is not, run:

```sh
node --test tests/stringart.test.mjs
```

Additional local checks:

```sh
npm run check
npm run verify
```

The verification script scans project files for forbidden network URL byte sequences and non-ASCII dash bytes, confirms empty dependency maps, and confirms that no `.git` directory exists.

## Engine use in Node

```js
const engine = require("./src/stringart_engine.js");
const preset = engine.getPreset("prime-star-mandala");
const analysis = engine.analyzeProject(preset.config);
console.log(analysis.totals.totalMeters);
console.log(analysis.forces.equilibrium.passed);
```

## Engine use in a browser

Load `src/stringart_engine.js` before application code. The global is `window.StringArtEngine`.

## Frame geometry

Circle and polygon nails use the board center as their coordinate center. The parabolic-axis frame distributes nails along east, south, west, and north rays, with one shared nail at the exact center corner used by all four axis pairs. Polygon nails are distributed by equal perimeter distance, not merely by angle, so spacing remains fabrication-consistent along every edge.

All coordinates are measured in millimeters from the upper-left board reference. The generated SVG uses the same millimeter coordinate space.

## Chord rules

- `modular`: `from = i`, `to = round(m * i + shift) mod N`.
- `constant-step`: `from = i`, `to = (i + step) mod N`.
- `parabolic`: adjacent orthogonal axis nails are paired in opposite parameter order to make the classic corner envelope in each quadrant.

`stride` samples every stride-th source nail. A stride of 2 uses every second source nail, a stride of 3 every third, and so on.

## Physical model

Every chord applies its layer tension along the chord direction at both endpoints. Equal and opposite endpoint vectors are pair-cancelled and then accumulated with compensated floating-point summation. The board equilibrium residual is reported in Newtons and is expected to be below `1e-9` N.

Thread budgeting includes:

1. Exact summed chord geometry.
2. One full nail circumference per chord endpoint using `pi * nailDiameterMm`.
3. `knotAllowanceMm` once per continuous winding run or tie-off.

The winding analyzer treats chords as an undirected multigraph. Connected components with zero or two odd-degree vertices can be wound as one trail. A component with `2r` odd vertices requires at least `r` trails. Closed Eulerian cycles count as one continuous run and one physical tie-off.

## Keyboard access

- The winding scrubber is a native range control.
- Focus the loom canvas and use Left or Right to scrub by 2 percent.
- Home jumps to 0 percent and End jumps to 100 percent.
- All editor, export, import, theme, and print controls are native buttons, labels, selects, or inputs.

## Files

- `index.html`: application shell.
- `styles.css`: responsive light, dark, mobile, and print presentation.
- `src/app.js`: browser interface and canvas renderers.
- `src/stringart_engine.js`: deterministic geometry, physics, graph, validation, preset, and export engine.
- `sw.js`: offline application-shell cache.
- `manifest.webmanifest`: install metadata with local PNG icons.
- `tests/stringart.test.mjs`: unit, equilibrium, graph, export, round-trip, and deterministic fuzz tests.
- `scripts/check_syntax.mjs`: syntax checker driver.
- `scripts/verify.mjs`: project hygiene scanner.
