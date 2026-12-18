# Drone survey to CesiumJS

A TypeScript viewer and reproducible 3D Tiles benchmark built from [OpenDroneMap’s Aukerman survey](https://github.com/OpenDroneMap/odm_data_aukerman) of 77 CC0 photos.

**Desktop pick · Preset B** reduced the site from **435.09 to 83.49 MiB (−80.81%)**. Both Mac flight runs cleared the 60 FPS overview target with 16 tiles visible. In that flight benchmark, the original timed out twice before the flight started, so there is no measured FPS speedup. The phone results leave the mobile choice open.

[Rebuild the experiment](BENCHMARK.md) · [17 flight attempts](reports/benchmark.csv) · [Validation by tile](reports/validation-B.csv)

## Session 3 · Cold overview

**Preset B showed the whole site in all three cold loads.** The original passed the same loading check three times, yet every screenshot was missing large parts of the site.

| Original · 20.362 s · 5 visible tiles | Preset B · 0.732 s · 16 visible tiles |
| --- | --- |
| ![Only fragments of the field and southern road appear in the original overview](reports/cold/1-original.png) | ![Preset B shows the tree line, field and southern road from the same camera](reports/cold/2-B.png) |

The first trial of each version is shown above. Click a time below to inspect the corresponding frame.

| Version | Three trials (seconds) | Median (range), seconds | Final adjusted SSE | Whole site visible |
| --- | --- | --- | --- | --- |
| Original | [20.362](reports/cold/1-original.png), [18.899](reports/cold/4-original.png), [11.078](reports/cold/5-original.png) | 18.899 (11.078–20.362) | 133.15–135.81 | 0/3 |
| B | [0.732](reports/cold/2-B.png), [0.801](reports/cold/3-B.png), [0.631](reports/cold/6-B.png) | 0.732 (0.631–0.801) | 16 | 3/3 |

The timer ran from the tileset request through five consecutive frames with visible tiles and `tilesLoaded` true. No trial hit the 90-second timeout. We checked coverage afterward using the northern tree line, field and southern road. **The times measure settling.** The missing geometry rules out an equal-quality speedup claim.

Both versions started with a screen space error (SSE) target of 16. The original peaked at 1,332–1,467 MiB of tileset memory, exceeding Cesium’s 1,024 MiB budget. Cesium relaxed the detail target and the view settled with only 3–5 tiles. B peaked at 49.77 MiB and kept all 16 overview tiles. These figures cover the fixed overview only.

Each trial used a fresh Chromium process on an Apple M3 with HTTP caching disabled, unthrottled localhost delivery and a fixed 1280 × 720 canvas. The earlier flight benchmark below used a separate procedure. Its two original timeouts remain unexplained.

[Six cold loads (CSV)](reports/cold/comparison.csv) · [Reproduce the cold overview](BENCHMARK.md#cold-overview) · [Runner](scripts/cold.cjs)

## What survived compression?

| Corrected original · 3D Tiles 1.0 | Preset B · 3D Tiles 1.1 |
| --- | --- |
| ![Original parking lot and striped access aisle](reports/detail/parking-original.png) | ![Preset B parking lot and striped access aisle](reports/detail/parking-B.png) |
| ![Original tree canopy and surrounding ground](reports/detail/trees-original.png) | ![Preset B tree canopy and surrounding ground](reports/detail/trees-B.png) |

The parking stripes and hatched area remain legible in B. Fine ground texture looks blockier. The distorted vehicle shapes and some gaps under trees are already visible in the source reconstruction.

Each row isolates one full-detail tile at the same camera pose in both versions. These views show local detail. They cannot establish how quickly the whole scene streams or whether seams appear between neighboring tiles. [Capture settings](BENCHMARK.md#matched-detail-views)

## Why the scene was expensive

Geometry ranged from 94k to 274k triangles per level. The finest level had 1,115 textures. Even the coarsest level included an 8192 × 8192 image. Estimated RGBA storage with mipmaps across each **entire level** was 4.61, 4.58 and 4.40 GB from fine to coarse. The original viewer warned that Cesium increased screen-space error to manage memory. Cesium selects a subset of tiles each frame. The estimates alone cannot tell us how many fit in the cache.

| Build | Payload format | Maximum texture edge in px, fine / middle / coarse | Site size |
| --- | --- | ---: | ---: |
| Corrected original | 1.0 · B3DM | Source | 435.09 MiB |
| Upgrade alone | 1.1 · GLB | Source | 434.82 MiB |
| A | 1.1 · GLB | 4096 / 2048 / 1024 | 120.38 MiB |
| **B** | **1.1 · GLB** | **2048 / 1024 / 512** | **83.49 MiB** |
| C | 1.1 · GLB | 1024 / 512 / 256 | 53.62 MiB |

Each size includes the active manifest and its 48 referenced files. The format upgrade alone saved 280,564 bytes. Most savings came from the processing that followed.

1. **Preserve placement.** The original stood on end because the Z-up content was interpreted as Y-up. The root box’s up half-axis measured 151 m against just 21 m north–south. Changing the root basis from East, North, Up to East, Down, North corrected the orientation without editing tile binaries. Four paired clicks placed the model about 0.3 m below Cesium World Terrain (range 0.1–0.5 m). Without ground control, that comparison gives no surveyed accuracy estimate.
2. **Upgrade delivery.** Remove 16 null child lists on a working copy. 3D Tiles Tools 0.5.4 changes the manifest to 1.1, replaces B3DM references with direct GLB paths and omits the empty root content. The compression driver later omits 48 null child transforms. The root transform, bounding volumes, hierarchy and geometric errors stay intact.
3. **Reduce texture cost.** Start each preset independently from the upgraded GLBs. Resize by detail level and encode KTX2 ETC1S at quality 128 with glTF Transform 4.5.1 and KTX-Software 4.4.2. JPEG and PNG typically expand to raw pixels for rendering. On supported devices KTX2 can transcode to a block-compressed GPU format and remain compressed in memory.
4. **Compress geometry.** Use Meshopt high with 14-bit positions for streamed buffer decoding. A larger coordinate span at the same bit depth gives coarser position steps. This experiment did not time Draco or isolate geometry savings.

## Flight benchmark

The dashboard ran at 1280 × 720 without terrain or imagery, with a 512 MiB tileset cache and 512 MiB overflow. Each completed attempt measured a 3-second overview and a 20-second flight. Pass 2 reversed the order on the Mac. Peak memory is Cesium’s tileset estimate. Total GPU and process memory can be higher.

| Mac · Chromium, localhost | Overview FPS, runs 1 / 2 | Flight FPS, runs 1 / 2 | Peak MiB | Flight ready, runs 1 / 2 |
| --- | ---: | ---: | ---: | ---: |
| Original | Both timed out at 90 s | — | — | — |
| A | 119.96 / 120.27 | 112.65 / 111.95 | 617.02 | 76.86% / 77.27% |
| **B** | **120.29 / 120.03** | **117.00 / 116.72** | **469.06** | **89.10% / 88.94%** |
| C | 119.66 / 118.20 | 117.96 / 113.50 | 230.65 | 90.67% / 88.57% |

All six completed Mac flights reached seven visible finest-level tiles in the close segment. B kept more field detail than C and stayed below the base cache budget. A offered little visible improvement for its extra memory cost.

**iPhone 12 Pro Max · Safari over a hotspot.** A completed 1/3 attempts, B 2/3 and C 3/3. Two attempts timed out and one stopped when the tab was hidden. Across the six completed flights, tiles were ready for only about 33–35% of flight time. Only two flights showed any finest-level tile during seconds 8–12, both on C and both peaking at one tile. Cache and network conditions varied. A device recommendation needs a repeatable test with comparable visible detail.

## Validation

The [original report](reports/validator-raw.json) recorded 23 top-level errors, 0 warnings and 25 informational entries. The errors contained 2,988 instances of misaligned glTF accessor offsets across 23 tiles. That error was absent in the processed B output. The experiment did not isolate which processing step cleared it.

```sh
npx 3d-tiles-validator@0.6.1 --tilesetFile public/tiles/bench/B/tileset.json --reportFile reports/validate-B.json
```

**B returned 0 errors and 48 top-level warnings**, one per GLB. The validator reported no support for `KHR_texture_basisu` or `EXT_meshopt_compression` in each file. Its nested findings included 3,134 MIME warnings for `image/ktx2`, 3,134 unrecognized-format warnings and 3,134 possible unused-image notices.

A separate check found KTX2 signatures and BasisU texture references for all 3,134 embedded images. Every file using BasisU without a fallback declared it required. The warnings are consistent with limited validator support. These checks leave full extension conformance unverified. The validator result applies only to B among the compressed presets.

## Run locally

Use Node 24 and npm. The repository contains the two original manifests. Recreate the binary tiles locally.

1. Clone the photos with `git clone --depth 1 https://github.com/OpenDroneMap/odm_data_aukerman aukerman`.
2. With the dataset at `/datasets/aukerman` in the `opendronemap/odm` image, run `python3 /code/run.py --project-path /datasets aukerman --3d-tiles`.
3. Copy the output model’s `LOD-0`, `LOD-1` and `LOD-2` directories into `public/tiles/model/`. Keep the corrected `tileset.json` and the tiler’s original `tileset.raw.json`. Check that the generated tiles match the manifest paths and bounds before using these manifests.
4. Run `npm ci`. For the World Terrain viewer, put `VITE_CESIUM_TOKEN=...` in `.env.local` and run `npm run dev`.
5. Follow the [upgrade and compression recipe](BENCHMARK.md), then run `npm run benchmark`. The local benchmark needs no ion token.

In the terrain viewer, **T** toggles the model, **G** toggles the globe and a click logs height to the console. Use `?raw` to inspect the original orientation or `?variant=B&view=detail` to inspect the compressed copy after building it.

## Licence

[MIT](LICENSE) for the code. OpenDroneMap provides the Aukerman dataset under CC0.
