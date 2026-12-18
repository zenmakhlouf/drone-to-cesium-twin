# Aukerman texture comparison

The experiment compares three texture caps on identical 3D Tiles 1.1 inputs. Use the corrected 1.0 model as a reference for the whole pipeline. To isolate the effect of resizing, compare A, B and C to each other.

| Preset | LOD-0, fine | LOD-1 | LOD-2, coarse |
| --- | ---: | ---: | ---: |
| A · Quality | 4096 | 2048 | 1024 |
| B · Balanced | 2048 | 1024 | 512 |
| C · Performance | 1024 | 512 | 256 |

Each cap is the maximum dimension in pixels. Smaller images keep their resolution. Every preset starts from the upgraded GLBs, encodes ETC1S at quality 128, then applies Meshopt high with 14-bit positions.

## Build the three copies

Use Node 24, npm, KTX-Software 4.4+ on PATH, and the dependencies from `npm ci`. This dataset uses one GLB per tile. The inputs are the orientation-corrected `public/tiles/model/tileset.json` and the corresponding `public/tiles/tiles11/tileset.json` with their binary files.

<details>
<summary>Recreate the 1.1 input if it is missing</summary>

Follow the [dataset setup](README.md) first. From the repository root, remove null child lists in a separate working manifest and upgrade it. These commands expect a new output directory.

```sh
node -e 'const fs=require("node:fs"),d="public/tiles/model/";const t=JSON.parse(fs.readFileSync(d+"tileset.json"));fs.writeFileSync(d+"tileset.clean.json",JSON.stringify(t,(k,v)=>k==="children"&&v===null?undefined:v,2),{flag:"wx"})'
npx 3d-tiles-tools@0.5.4 upgrade -i public/tiles/model/tileset.clean.json -o public/tiles/tiles11 --targetVersion 1.1
```

</details>

From the repository root, `./scripts/compress.sh --plan` checks input paths, headers, the root transform and tools. `./scripts/compress.sh` runs the batch. The expected count is 48 input tiles and 144 outputs.

- The shell entry point resolves glTF-Transform 4.5.1 once. The Node driver follows the manifest, preserves relative tile paths, removes null transforms from the copies and checks each output GLB's KTX2 dimensions and required extensions.
- Run one compressor at a time. Ctrl-C stops the run. Repeat the same command to resume. The driver verifies completed files against SHA-256 hashes in `.tile-work/progress.json`. Source or encoder changes invalidate the previous batch.
- Outputs are in `public/tiles/bench/{A,B,C}/`. Only a completed batch gets `public/tiles/bench/index.json`. Vite copies public assets into production builds. Keep experimental outputs out of a public deployment unless you intend to ship them.
- These checks cover pipeline integrity. Run the 3D Tiles spec checker separately for each candidate before drawing conclusions about compliance.

## Compare

`npm run benchmark` opens the local dashboard. If Vite is already running, use `/?bench` on that server. Click **Run comparison**. Keep the tab visible and avoid other GPU workloads. Changing tabs cancels the pass. A failed dataset gets a failure marker and an error in the export.

One WebGL viewer renders the local tiles at 1280 × 720 with a fixed clock, no terrain or imagery, a 512 MiB tileset cache, 512 MiB overflow and maximum screen-space error of 16. Each pass loads a fresh tileset, waits for five consecutive visible, settled frames, measures a 3-second overview and flies the same 20-second route from 850 m to 60 m range and back. The camera moves by elapsed time so slower runs follow the same route.

| Reading | Interpretation |
| --- | --- |
| Disk MiB | Bytes in the active manifest plus referenced tiles, divided by 1,048,576. Filesystem allocation and unreferenced files are excluded. |
| Load s | Time from requesting the manifest to the settled overview, including the five-frame check. A 90-second overview timeout marks a failure. |
| Still | Average FPS at the overview. Use this to check the 60 FPS goal with the site in frame. |
| Flight | Rendered frame count divided by elapsed flight time, including streaming stalls. |
| 1% low | 1000 divided by the mean of the slowest 1% of flight frame intervals in milliseconds, rounded up to a whole number of frames. |
| Peak MiB | Maximum Cesium-reported tileset memory sampled after renders, including startup. Total process and GPU memory may be higher. |
| Ready | Share of flight time with visible content and Cesium reporting no pending tile work. Coarser replacement tiles can still be visible. |

Use **Export JSON** before the next run. The report includes settings, build fingerprint, browser, measurement order, per-frame intervals, visible tile count at the overview, maximum number of LOD-0 tiles visible in the close segment, blank frames and maximum memory-adjusted screen-space error. The browser may cache files and shaders. Label the first pass separately, repeat in both orders and compare median results across warm runs. The dashboard reverses the order each time.

Check the **overview** and **detail** links after the timing runs. They open the normal World Terrain viewer at matching poses, so they require the usual Cesium ion token. Look at the same path edges, foliage and texture seams at the same window size. Watch for blurred details, popping and missing tiles. Record the visual trade-offs alongside the timings. Repeat the winning configuration in the regular viewer before quoting performance with terrain enabled.

## Matched detail views

The [README comparison](README.md#what-survived-compression) uses two full-detail leaves, `LOD-0/Mesh-XL-YL-XL-YR` for the parking lot and `LOD-0/Mesh-XR-YR-XR-YL` for the trees. To repeat the comparison without loading the original overview, serve a temporary one-tile manifest for each view. Use the source root transform and refinement mode with the leaf’s bounding box and content URI. Point at the unchanged corrected-original B3DM or B GLB, using the corresponding asset version. Set the temporary leaf’s geometric error to zero.

Use CesiumJS 1.147.0 with Chromium and SwiftShader, a 960 × 600 viewport, no globe, terrain or skybox, and the clock fixed at 2026-06-21 17:00 UTC. Look at the tile bounding sphere center with heading 0°, pitch −76° and range 78 m. Wait for five consecutive visible frames with `tilesLoaded` true. Compare camera position, direction and up between captures. Keep these stills separate from the dashboard timings.

## Cold overview

After rebuilding the corrected original and B, run the production build and preview server from the repository root.

```sh
npm run build
npm run preview -- --host 127.0.0.1 --port 4193 --strictPort
```

In another terminal at the repository root, install the test dependency outside the project and write results to a fresh directory.

```sh
deps=$(mktemp -d)
npm install --prefix "$deps" playwright-core@1.65.2
"$deps/node_modules/.bin/playwright-core" install chromium
out=$(mktemp -d)
NODE_PATH="$deps/node_modules" node scripts/cold.cjs "$out"
echo "$out"
```

The [runner](scripts/cold.cjs) launches a fresh Chromium process per trial, blocks service workers and disables the HTTP cache. It runs original/B, B/original, original/B. Opening `/?bench&cold=original` or `/?bench&cold=B` manually selects one overview but leaves cache management to you. The regular `/?bench` still runs the four-way comparison.

The 18 December 2026 run used Chromium 159.0.8154.6, Apple M3 Metal via ANGLE, Cesium 1.147, a 1440 × 900 browser viewport at device scale 1 and a 1280 × 720 canvas. Camera heading 30°, pitch −75°, range 850 m, globe off. The local server ran without throttling. OS file caches were left intact.

The timer starts before `fromUrl` and includes manifest loading. A 90 s timeout or error leaves `loadMs` empty. Each trial saves a frame trace, a screenshot and a network log. Inspect the five final frames for visible tiles and `tilesLoaded`, then compare coverage across screenshots. Loading completion alone cannot establish interactivity or texture sharpness.

In the [summary](reports/cold/comparison.csv), memory is Cesium’s tileset estimate. Responses include repeat requests. Transfer totals use browser Resource Timing estimates. Five original entries reported zero bytes across the three trials. No CDP response reported a disk cache hit. Disabling the HTTP cache can amplify repeated transfer costs.
