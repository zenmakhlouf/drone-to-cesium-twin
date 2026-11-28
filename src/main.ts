import * as Cesium from 'cesium';
import './style.css';

Cesium.Ion.defaultAccessToken = import.meta.env.VITE_CESIUM_TOKEN;

const viewer = new Cesium.Viewer('app', {
  terrain: Cesium.Terrain.fromWorldTerrain(),
});

// ?raw loads the tileset exactly as the tiler wrote it (standing up like a wall), for comparison
const url = location.search.includes('raw') ? '/tiles/model/tileset.raw.json' : '/tiles/model/tileset.json';
const tileset = await Cesium.Cesium3DTileset.fromUrl(url);
viewer.scene.primitives.add(tileset);
await viewer.zoomTo(tileset);

// T = hide/show the model, G = hide/show the ground
window.addEventListener('keydown', (e) => {
  if (e.key === 't') tileset.show = !tileset.show;
  if (e.key === 'g') viewer.scene.globe.show = !viewer.scene.globe.show;
});

// Click = print the height of whatever is under the mouse
const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
handler.setInputAction((e: Cesium.ScreenSpaceEventHandler.PositionedEvent) => {
  const p = viewer.scene.pickPosition(e.position);
  if (!p) return console.log('nothing there');
  const h = Cesium.Cartographic.fromCartesian(p).height;
  const what = !viewer.scene.globe.show ? 'MODEL' : !tileset.show ? 'GROUND' : 'BOTH ON';
  console.log(what, h.toFixed(1) + ' m');
}, Cesium.ScreenSpaceEventType.LEFT_CLICK);