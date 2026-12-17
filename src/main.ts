import * as Cesium from 'cesium';
import './style.css';
import { compare, setPose, tileUrl, variants } from './benchmark';

const query = new URLSearchParams(location.search);
if (query.has('bench')) {
  await compare();
} else {
  await explore();
}

async function explore() {
  Cesium.Ion.defaultAccessToken = import.meta.env.VITE_CESIUM_TOKEN;

  const viewer = new Cesium.Viewer('app', {
    terrain: Cesium.Terrain.fromWorldTerrain(),
  });

  // ?raw loads the tileset exactly as the tiler wrote it (standing up like a wall), for comparison
  const variant = variants.find(v => v === query.get('variant')) ?? 'original';
  const url = query.has('raw') ? '/tiles/model/tileset.raw.json' : tileUrl(variant);
  const tileset = await Cesium.Cesium3DTileset.fromUrl(url);
  viewer.scene.primitives.add(tileset);
  const view = query.get('view');
  if (view === 'detail' || view === 'overview') {
    setPose(viewer, tileset, view === 'detail' ? 0.5 : 0);
    viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
  } else {
    await viewer.zoomTo(tileset);
  }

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
}
