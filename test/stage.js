// Shared stage for look-dev pages: the game's sky, light, haze and post chain over a patch of earth.
// Pictures are drawn on request through window.__qm.shot (see tools/look.mjs with PAGE=/test/…).
import * as THREE from '../js/three.js';
import { updateAtmosphere } from '../js/atmosphere.js';
import { SunShadow } from '../js/sunshadow.js';
import { Post } from '../js/post.js';
import { generateTextures } from '../js/textures.js';
import { loadPBR, set as pbrSet, ground as pbrGround, limit as texLimit, PBR_IDS } from '../js/pbr.js';
import { makeSky, SkyTable, CloudPanorama } from '../js/sky.js';
import { DayNight, DayNightRig } from '../js/daynight.js';

export async function stage({ ground = true } = {}) {
  const P = new URLSearchParams(location.search), canvas = document.body.appendChild(document.createElement('canvas'));
  document.documentElement.style.cssText = document.body.style.cssText = 'margin:0;height:100%;background:#888'; canvas.style.cssText = 'display:block;width:100%;height:100%';
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false }); renderer.setSize(innerWidth, innerHeight, false); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene(); scene.fog = new THREE.FogExp2(0xaab2b2, 0.0002);
  const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 1500); camera.layers.enable(1); camera.position.set(0, 1.7, 14); camera.lookAt(0, 3, 0);
  const DN = new DayNight(+(P.get('time') || 9)); DN.speed = 0; DN.update(0);
  const air = { table: new SkyTable(), panorama: new CloudPanorama(+(P.get('q') || 0)) }, sky = makeSky(DN.sun, air); scene.add(sky.mesh);
  const shadows = new SunShadow(scene, 1), hemi = new THREE.HemisphereLight(0xffffff, 0x777777, 0.5); scene.add(hemi);
  texLimit.size = +(P.get('tex') || 512); const T = generateTextures(1);
  const PB = await loadPBR(PBR_IDS);
  for (const [k, id] of [['roof', 'grey_roof_tiles'], ['thatch', 'thatch_roof_angled'], ['plaster', 'plastered_wall'], ['earth', 'clay_plaster'], ['rammed', 'clay_block_wall'], ['wood', 'old_planks_02'], ['barkW', 'bark_willow'], ['barkB', 'chinese_hackberry_bark']]) T[k] = pbrSet(PB, id);
  T.road = pbrGround(PB, 'dirt'); T.photo = true;
  if (ground) { const m = new THREE.MeshStandardMaterial({ map: T.road.map, normalMap: T.road.normalMap, roughness: 1 }); for (const t of [m.map, m.normalMap]) t.repeat.set(60, 60); const g = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), m); g.rotation.x = -Math.PI / 2; g.receiveShadow = true; scene.add(g); }
  const st = { P, renderer, scene, camera, DN, air, sky, shadows, sun: shadows.wide, hemi, T, trees: null, water: null, onFrame: null, t: 0 };
  let rig = null; const post = new Post(renderer); post.resize(renderer, P.get('post') !== '0'); const fw = new THREE.Vector3();
  st.frame = (dt = 0.05) => {
    st.t += dt; rig = rig || new DayNightRig({ renderer, scene, sun: shadows.wide, hemi, sky, water: null, trees: st.trees, makeEnvSky: () => makeSky(DN.sun, air), Q: 1 });
    DN.update(0); sky.uniforms.time.value = st.t; rig.apply(DN, dt); scene.fog.density = updateAtmosphere(DN, false); camera.updateMatrixWorld(); camera.getWorldDirection(fw); fw.y = 0; fw.normalize();
    shadows.update(new THREE.Vector3(camera.position.x, 0, camera.position.z), fw, Math.max(0, camera.position.y - 1.7), DN.light); sky.mesh.position.copy(camera.position); st.onFrame && st.onFrame(dt); renderer.shadowMap.needsUpdate = true;
    post.setSun(DN.sun, DN.lightCol, DN.night > 0.5 ? 0 : 1); post.render(renderer, scene, camera, dt);
  };
  window.__qm = { world: st, state: {}, shot(n = 1) { const t0 = performance.now(); for (let i = 0; i < n; i++) st.frame(); return { url: canvas.toDataURL('image/png'), ms: Math.round(performance.now() - t0), calls: renderer.info.render.calls }; } };
  window.__place = (v) => { if (v.time != null) DN.hours = v.time; if (v.cam) { camera.position.set(...v.cam.p); camera.fov = v.cam.fov || 50; camera.updateProjectionMatrix(); camera.lookAt(...v.cam.t); } };
  return st;
}
