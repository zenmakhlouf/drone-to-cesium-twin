# drone-to-cesium-twin

An open drone survey (OpenDroneMap's Aukerman dataset, 77 photos, CC0) processed into 3D Tiles and loaded in a TypeScript CesiumJS app.

## Session 1 results (28 Nov 2026)
- **Orientation:** the tiles hold Z-up glTF, but Cesium treats glTF content as Y-up, so the model stood up like a wall. The root box gave it away: its up half-axis (151 m) was larger than its north-south one (21 m). Fix: the root transform's axis columns changed from East, North, Up to East, Down, North. Tile files untouched.
- **Height:** the model sits about 0.3 m below Cesium World Terrain (4 paired click samples, -0.1 to -0.5 m). No ground control, so this is consistency with the terrain, not accuracy.
- **Rendering:** estimated about 4.5 GB of decoded textures per detail level (1,115 textures on the finest level; the coarsest level still carries full-resolution images) against Cesium's default 512 MB tileset budget. Cesium warns that it is rendering at a larger screen-space error. Geometry is small: 94k to 274k triangles per level.
- **Validation (3d-tiles-validator 0.6.1):** 23 errors, all one type (glTF accessor byteOffset not 4-byte aligned, 2,988 instances in 23 of 48 tiles), 0 warnings, 25 infos. tileset.json itself: no errors.

Next: 3D Tiles 1.1, compressed and resized textures, then the validator again.