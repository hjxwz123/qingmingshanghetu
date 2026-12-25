import * as THREE from './three.js';
import { ATMO, updateAtmosphere } from './atmosphere.js';
import { nextFrame, clamp, lerp, smoothstep } from './util.js';
import { generateTextures, buildSignAtlas, SCROLLS } from './textures.js';
import { buildPlan, paintToWorld, worldToPaint, regionAt, WATER_Y, PAINT } from './layout.js';
import { buildTerrain, Water } from './terrain.js';
import { Kit, LIGHTS, WIND, makeMaterials, buildHouse, buildStall, buildProp, buildFence, buildWallSeg, buildGate, buildRevetments } from './arch.js';
import { buildRainbowBridge, buildFlatBridge } from './bridge.js';
import { buildWharves, buildBankPlants } from './wharves.js';
import { Post } from './post.js';
import { Motes } from './motes.js';
import { RiverAir } from './riverair.js';
import { Boats } from './boats.js';
import { Trees } from './trees.js';
import { Crowd, makeAvatar } from './figures.js';
import { peopleLibrary } from './people.js';
import { loadRBAnimals } from './animals.js';
import { GroundCover } from './grass.js';
import { loadPBR, set as pbrSet, ground as pbrGround, PBR_IDS, limit as texLimit } from './pbr.js';
import { Player, Solids } from './player.js';
import { makeSky, CloudPanorama, SkyTable } from './sky.js';
import { SunShadow } from './sunshadow.js';
import { DayNight, DayNightRig, LightPool, clockText } from './daynight.js';
import { Interact } from './interact.js';
import { buildOutskirts } from './outskirts.js';
import { ScrollView } from './scroll.js';
import { Ambience } from './audio.js';

const params = new URLSearchParams(location.search);
const mobile = matchMedia('(pointer: coarse)').matches || /Mobi|Android/i.test(navigator.userAgent);
let Q = params.get('q') === 'low' ? 0 : params.get('q') === 'high' ? 1 : mobile ? 0 : 1;
try { const s = localStorage.getItem('qm-quality'); if (s != null && !params.get('q')) Q = +s; } catch (e) {}

// look-dev: ?slice=x,z,r builds only what stands within r metres of a point, &cast=man,woman,… loads a few people, &tex=512 shrinks textures
const slice = (params.get('slice') || '').split(',').map(Number); if (params.get('cast')) globalThis.__peopleOnly = params.get('cast').split(',');
function cutPlan(plan) {
  const [x, z, r] = slice, near = (a, b) => Math.hypot(a - x, b - z) < r;
  for (const k of ['buildings', 'stalls', 'props', 'trees', 'fields']) plan[k] = plan[k].filter((o) => near(o.x, o.z));
  plan.boats = plan.boats.filter((o) => near(o.x, o.z) || !plan.boats.some((b) => near(b.x, b.z)));
}

const $ = (s) => document.querySelector(s);
const ui = {
  scroll: $('#sv'), world: $('#world'), canvas: $('#gl'), mist: $('#mist'), mistText: $('#mist .t'), load: $('#load'), loadBar: $('#load i'), loadText: $('#load span'),
  place: $('#place'), placeN: $('#place .n'), placeS: $('#place .s'), placeT: $('#place .x'), mini: $('#mini'), miniDot: $('#mini .dot'), miniFov: $('#mini .fov'),
  lockHint: $('#lockhint'), btnFly: $('#b-fly'), hint: $('#hint'), btnBack: $('#b-back'), btnView: $('#b-view'), btnSound: $('#b-sound'), btnQ: $('#b-q'), joy: $('#joy'), joyK: $('#joy i'),
  svRegion: $('#sv-region'),
};

// ---------------------------------------------------------------- state
const S = { mode: 'scroll', ready: false, building: false, progress: 0, t: 0, pending: null, fly: null, regionName: '', scale: 1, qT: 0, qN: 0, qWarm: 0, qUp: 0, qLow: 0 };
const sunDir = new THREE.Vector3(0.768, 0.53, 0.359).normalize();
const DN = new DayNight(params.get('time') != null ? +params.get('time') : 9); if (params.get('tspeed') != null) DN.speed = +params.get('tspeed');
let renderer, scene, camera, world = {};

const scrollView = new ScrollView(ui.scroll, { onEnter: (s, v) => enterAt(s, v) });
scrollView.onRegion = (r) => { ui.svRegion.querySelector('.n').textContent = r.name; ui.svRegion.querySelector('.s').textContent = r.sub; ui.svRegion.querySelector('.x').textContent = r.text; };
requestAnimationFrame(() => { scrollView.layout(); scrollView.scrollToS(0.985, false); });
scrollView.loadTiles(['assets/scroll_hi_0.jpg', 'assets/scroll_hi_1.jpg', 'assets/scroll_hi_2.jpg', 'assets/scroll_hi_3.jpg'].map((u, i) => u));
// load the right-hand (opening) tile first
scrollView.tiles.forEach((t, i) => (t.fetchPriority = i === 3 ? 'high' : 'low'));

function setProgress(p, label) { S.progress = p; ui.loadBar.style.width = `${(p * 100).toFixed(1)}%`; ui.loadText.textContent = label ? `${label} · ${(p * 100).toFixed(0)}%` : `${(p * 100).toFixed(0)}%`; if (S.mode !== 'scroll') ui.mistText.textContent = `正在营造汴京 · ${(p * 100).toFixed(0)}%`; }

// ---------------------------------------------------------------- build
async function build() {
  S.building = true;
  const t0 = performance.now();
  renderer = new THREE.WebGLRenderer({ canvas: ui.canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(pixelRatio());
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  world.contact = new Post(renderer);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.14, 4800); camera.layers.enable(1);
  scene.fog = new THREE.FogExp2(new THREE.Color(0.6, 0.68, 0.74), 0.0002);
  const air = { table: new SkyTable(), panorama: new CloudPanorama(Q) };
  const sky = makeSky(sunDir, air); scene.add(sky.mesh); world.sky = sky;
  // lights
  const shadows = new SunShadow(scene, Q), sun = shadows.wide; world.sun = sun; world.shadows = shadows;
  const hemi = new THREE.HemisphereLight(new THREE.Color(0.62, 0.68, 0.78), new THREE.Color(0.42, 0.37, 0.3), 0.55); scene.add(hemi); world.hemi = hemi;
  await nextFrame(); setProgress(0.03, '绘制材质');

  // fonts for signboards
  const fontStack = '"Ma Shan Zheng", "KaiTi", "STKaiti", "Kaiti SC", "Noto Serif SC", serif';
  const fontP = (document.fonts && document.fonts.load) ? Promise.race([document.fonts.load('80px "Ma Shan Zheng"', '孙羊店正十千脚赵太丞家解刘上色沉檀拣香久住王员外新酒'), new Promise((r) => setTimeout(r, 3500))]) : Promise.resolve();
  texLimit.size = +params.get('tex') || (Q >= 1 ? 4096 : 512);
  const T = generateTextures(Q); await nextFrame();
  setProgress(0.06, '载入材质');
  try {
    const PB = await loadPBR(PBR_IDS, (f) => setProgress(0.06 + f * 0.04, '载入材质'));
    T.roof = pbrSet(PB, 'grey_roof_tiles'); T.thatch = pbrSet(PB, 'thatch_roof_angled'); T.plaster = pbrSet(PB, 'plastered_wall');
    T.earth = pbrSet(PB, 'clay_plaster'); T.rammed = pbrSet(PB, 'clay_block_wall'); T.wood = pbrSet(PB, 'old_planks_02');
    T.soil = pbrGround(PB, 'brown_mud_dry'); T.road = pbrGround(PB, 'dirt'); T.grass = pbrGround(PB, 'withered_grass'); T.grass2 = pbrGround(PB, 'sparse_grass'); T.field = pbrGround(PB, 'farm_soil');
    T.barkW = pbrSet(PB, 'bark_willow'); T.barkB = pbrSet(PB, 'chinese_hackberry_bark'); T.photo = true;
  } catch (e) { console.warn('photo textures unavailable, using procedural ones', e); }
  setProgress(0.1, '规划街巷');
  const plan = buildPlan(); if (slice.length === 3) cutPlan(plan); world.plan = plan; await nextFrame(); setProgress(0.15, '平整土地');
  const terr = buildTerrain(plan, T, Q); scene.add(terr.group); world.terrain = terr; await nextFrame(); setProgress(0.24, '引汴河水');
  const water = new Water(renderer, scene, plan, sun, { reflect: Q >= 1, scale: Q >= 1 ? 0.5 : 0.35 }); world.water = water;
  await fontP; await nextFrame();
  // sign atlas
  const signs = []; const signText = {};
  for (const b of plan.buildings) for (const s of b.signs || []) { signs.push({ id: s.id, text: s.text, dir: s.dir, style: s.style }); signText[s.id] = s.text; }
  signs.push({ id: 'xinjiu', text: '新酒', dir: 'v', style: 'flag' }, { id: 'flag0', text: '新酒', dir: 'v', style: 'flag' }, { id: 'flag1', text: '小酒', dir: 'v', style: 'flag', dye: '#7c3328' }, { id: 'flag2', text: '酒', dir: 'v', style: 'flag' }, ...SCROLLS);
  const atlas = buildSignAtlas(signs, fontStack);
  const mats = makeMaterials(T, atlas.tex, DN.uGlow, terr.ground); world.mats = mats;
  setProgress(0.27, '营造屋宇');
  const solids = [];
  const ctx = { heightAt: terr.heightAt, solids, atlas, signText };
  const kit = new Kit();
  ctx.buildHouse = (b) => buildHouse(kit, b, ctx);
  let i = 0; const NB = plan.buildings.length;
  for (const b of plan.buildings) { buildHouse(kit, b, ctx); if (++i % 30 === 0) { setProgress(0.27 + 0.33 * (i / NB), '营造屋宇'); await nextFrame(); } }
  setProgress(0.6, '修筑城门与虹桥'); await nextFrame();
  buildGate(kit, plan, ctx);
  buildRainbowBridge(kit, plan, ctx);
  const flatBridges = [];
  for (const p of plan.props) {
    if (p.type === 'flatBridge') { const y = buildFlatBridge(kit, p, ctx, { width: 3.2 }); flatBridges.push({ x: p.x, z: p.z, hw: p.len / 2 + 0.5, hd: 1.6, y }); }
    else if (p.type === 'plankBridge') { const y = buildFlatBridge(kit, p, ctx, { width: 2.4, step: 3.5, oneRail: true, lift: 0.1 }); flatBridges.push({ x: p.x, z: p.z, hw: p.len / 2 + 0.5, hd: 1.2, y }); }
    else buildProp(kit, p, ctx);
  }
  for (const st of plan.stalls) buildStall(kit, st, ctx);
  for (const f of plan.fences) buildFence(kit, f, ctx);
  for (const w of plan.walls) buildWallSeg(kit, w[0], w[1], w[2], w[3], ctx);
  buildRevetments(kit, plan, ctx);
  buildWharves(kit, plan, ctx);
  buildBankPlants(kit, plan, ctx);
  setProgress(0.66, '合成几何'); await nextFrame();
  const statics = new THREE.Group(); statics.name = 'statics'; world.statics = statics;
  world.detailClusters = [];
  world.tris = kit.build(mats, statics, world.detailClusters); scene.add(statics);
  // surface height for agents (bridge decks override the ground)
  const B = plan.bridge;
  const surfaceY = (x, z) => {
    const d = B.deckAt(x, z); if (d != null) return d;
    for (const f of flatBridges) if (Math.abs(x - f.x) < f.hw && Math.abs(z - f.z) < f.hd) return f.y;
    return terr.heightAt(x, z);
  };
  ctx.surfaceY = surfaceY; world.surfaceY = surfaceY;
  setProgress(0.7, '泊船'); await nextFrame();
  const boats = new Boats(plan, mats, scene); world.boats = boats;
  setProgress(0.76, '植柳'); await nextFrame();
  const trees = new Trees(plan, T, scene, ctx, Q); world.trees = trees; trees.setSun(sunDir, sun.color);
  setProgress(0.82, '远郊田野'); await nextFrame();
  if (slice.length !== 3 || params.has('far')) try { world.outskirts = buildOutskirts({ plan, terr, T, mats, water, Q, scene, trees }); } catch (e) { console.warn('outskirts failed', e); }
  trees.finish(renderer);
  setProgress(0.86, '行人往来'); await nextFrame();
  world.solids = new Solids(solids); ctx.solidGrid = world.solids;
  let people = null; try { people = await peopleLibrary(Q, { value: 0 }); } catch (e) { console.warn('people fallback', e); }
  await loadRBAnimals();
  const crowd = new Crowd(plan, ctx, scene, boats, Q, people); world.crowd = crowd;
  world.cover = new GroundCover(scene, terr, plan, world.solids, Q, trees.uTime);
  world.motes = new Motes(scene, Q);
  const avatar = makeAvatar(scene, crowd.uTime, people); avatar.mesh.layers.set(1);
  const player = new Player(camera, ui.canvas, world.solids, world.outskirts ? world.outskirts.heightAt : terr.heightAt, avatar); world.player = player;
  if (world.outskirts) player.extraBlocked = world.outskirts.blocked;
  player.onView = (m) => { ui.btnView.textContent = m === 'fp' ? '第一人称' : '第三人称'; };
  player.onLockChange = (l) => { ui.lockHint.hidden = l || S.mode !== 'world' || mobile; ui.world.classList.toggle('locked', l); };
  player.onJoy = (j) => { if (!j) { ui.joy.hidden = true; return; } ui.joy.hidden = false; ui.joy.style.transform = `translate(${j.x0 - 50}px, ${j.y0 - 50}px)`; const dx = clamp(j.x - j.x0, -40, 40), dy = clamp(j.y - j.y0, -40, 40); ui.joyK.style.transform = `translate(${dx}px, ${dy}px)`; };
  if (params.get('view') === 'tp') player.toggleView();
  player.onFly = (on) => { ui.btnFly.classList.toggle('on', on); ui.btnFly.textContent = on ? '飞行中' : '飞行'; };
  world.dn = new DayNightRig({ renderer, scene, sun, hemi, sky, water, trees, makeEnvSky: () => makeSky(sunDir, air), Q }); world.dn.apply(DN.update(0));
  world.air = new RiverAir(scene, plan, kit.steamSources, LIGHTS, sky.uniforms.cloudField.value);
  world.lights = new LightPool(scene, Q >= 1 ? 6 : 3, LIGHTS, boats);
  world.interact = new Interact({ world, DN, signText, isActive: () => S.mode === 'world' && !S.fly });
  setProgress(0.93, '点染'); await nextFrame();
  onResize();
  // warm up shaders
  camera.position.set(0, 40, 60); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  try { renderer.compile(scene, camera); } catch (e) {}
  setProgress(1, '');
  world.buildMs = performance.now() - t0;
  window.__stats = { buildMs: Math.round(world.buildMs), tris: world.tris, buildings: plan.buildings.length, trees: plan.trees.length, agents: crowd.agents.length, solids: solids.length, treeTris: Math.round(trees.tris) };
  console.log('built', JSON.stringify(window.__stats));
  S.ready = true; S.building = false; ui.load.classList.add('done');
  if (S.pending) { const p = S.pending; S.pending = null; arrive(p.s, p.v, p.opts); }
}

// ---------------------------------------------------------------- transitions
function enterAt(s, v, opts = {}) {
  if (S.mode !== 'scroll') return;
  S.mode = 'enter';
  ambience.start(); ui.btnSound.classList.toggle('off', false);
  ui.mist.classList.add('on'); ui.mistText.textContent = S.ready ? '' : `正在营造汴京 · ${(S.progress * 100).toFixed(0)}%`;
  ui.scroll.classList.add('leaving');
  ui.scroll.style.setProperty('--zx', `${s * 100}%`); ui.scroll.style.setProperty('--zy', `${v * 100}%`);
  setTimeout(() => { if (S.ready) arrive(s, v, opts); else S.pending = { s, v, opts }; }, opts.instant ? 0 : 900);
}

function arrive(s, v, opts = {}) {
  const [x, z] = paintToWorld(clamp(s, 0, 1), clamp(v, 0, 1));
  const P = world.player; let tx = x, tz = z;
  // snapping: clicks on the bridge land on the deck
  const B = world.plan.bridge; const [lx, u] = B.toLocal(x, z); let high = false;
  if (Math.abs(lx) < 10 && Math.abs(u) < B.half + 3) { const uu = clamp(u, -B.half + 2, B.half - 2); const l2 = clamp(lx, -2.5, 2.5); tx = B.cx + l2 * B.az + uu * B.ax; tz = B.cz - l2 * B.ax + uu * B.az; high = true; }
  const yaw = opts.yaw ?? (high ? Math.atan2(-B.ax,-B.az) + (u > 0 ? Math.PI : 0) : 0);
  world.boats.beginVisit();
  P.teleport(tx, tz, yaw, high);
  ui.scroll.hidden = true; ui.scroll.classList.remove('leaving'); ui.world.hidden = false;
  S.mode = 'world'; P.enabled = false;
  P.update(0);
  if (opts.instant || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    S.fly = null; P.enabled = true; ui.mist.classList.remove('on');
  } else {
    const end = camera.position.clone(), endQ = camera.quaternion.clone();
    const start = high ? new THREE.Vector3(B.cx-34*B.az-8*B.ax, WATER_Y+11, B.cz+34*B.ax-8*B.az)
      : new THREE.Vector3(tx, P.pos.y+46, tz+62);
    const focus = high ? new THREE.Vector3(B.cx,B.deckY(0)-0.9,B.cz) : new THREE.Vector3(tx,P.pos.y,tz-6);
    const bend = high ? new THREE.Vector3(B.cx-21*B.az-8*B.ax, end.y+13, B.cz+21*B.ax-8*B.az)
      : start.clone().lerp(end,0.35).add(new THREE.Vector3(0,4,0));
    const above = end.clone(); above.y += high ? 11 : 8;
    const path = new THREE.CubicBezierCurve3(start,bend,above,end);
    camera.position.copy(start); camera.lookAt(focus);
    S.fly = {startTime:performance.now(), duration:high ? 4700 : 3400, path, endQ, focus,
      startQ:camera.quaternion.clone(), bridge:high};
    setTimeout(() => ui.mist.classList.remove('on'), 120);
  }
  updatePlace(true);
  ui.hint.classList.add('show'); clearTimeout(S.hintT); S.hintT = setTimeout(() => ui.hint.classList.remove('show'), 9000);
  if (!S.loopOn) { S.loopOn = true; S.last = performance.now(); requestAnimationFrame(loop); }
}

function finishArrival() {
  if (!S.fly || S.mode !== 'world') return;
  S.fly=null;
  const player=world.player;
  player.enabled=true; player.update(0); ui.lockHint.hidden=player.locked || mobile;
}
ui.canvas.addEventListener('pointerdown', finishArrival);
addEventListener('keydown', e => {
  if (['Escape','KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)) finishArrival();
});

function exitToScroll() {
  if (S.mode !== 'world') return;
  S.fly = null; S.mode = 'exit'; ui.mist.classList.add('on'); ui.mistText.textContent = '';
  if (document.pointerLockElement) document.exitPointerLock();
  world.player.enabled = false;
  setTimeout(() => {
    ui.world.hidden = true; ui.scroll.hidden = false; S.mode = 'scroll';
    const [s, v] = worldToPaint(world.player.pos.x, world.player.pos.z);
    scrollView.layout(); scrollView.scrollToS(clamp(s, 0, 1), false); scrollView.showMarker(clamp(s, 0, 1), clamp(v, 0, 1));
    ui.mist.classList.remove('on');
  }, 600);
}

function teleportTo(s, v) {
  finishArrival(); ui.mist.classList.add('on', 'quick');
  setTimeout(() => {
    const [x, z] = paintToWorld(s, v); world.player.teleport(x, z, world.player.yaw);
    ui.mist.classList.remove('on'); setTimeout(() => ui.mist.classList.remove('quick'), 500);
  }, 280);
}

// ---------------------------------------------------------------- HUD
function updatePlace(force) {
  const [s, v] = worldToPaint(world.player.pos.x, world.player.pos.z);
  const r = regionAt(clamp(s, 0, 0.999));
  if (force || r.name !== S.regionName) {
    S.regionName = r.name; ui.place.classList.remove('show'); void ui.place.offsetWidth;
    ui.placeN.textContent = r.name; ui.placeS.textContent = r.sub; ui.placeT.textContent = r.text; ui.place.classList.add('show');
    clearTimeout(S.placeT); S.placeT = setTimeout(() => ui.place.classList.remove('show'), 7000);
  }
  ui.miniDot.style.left = `${clamp(s, 0, 1) * 100}%`; ui.miniDot.style.top = `${clamp(v, 0, 1) * 100}%`;
  ui.miniFov.style.transform = `rotate(${-world.player.yaw}rad)`;
}
ui.mini.addEventListener('click', (e) => { const r = ui.mini.getBoundingClientRect(); teleportTo(clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)); });
ui.btnBack.addEventListener('click', exitToScroll);
const btnMap = document.getElementById('b-map'), btnMusic = document.getElementById('b-music');
const toggleMap = () => { ui.mini.hidden = !ui.mini.hidden; btnMap.classList.toggle('on', !ui.mini.hidden); };
btnMap.addEventListener('click', toggleMap);
addEventListener('keydown', (e) => { if (S.mode === 'world' && e.code === 'KeyN' && e.target.tagName !== 'INPUT') toggleMap(); });
btnMusic.addEventListener('click', () => { const on = ambience.toggleMusic(); btnMusic.classList.toggle('off', !on); });
ui.btnView.addEventListener('click', () => { finishArrival(); world.player?.toggleView(); });
ui.btnFly.addEventListener('click', () => { finishArrival(); const P = world.player; if (!P) return; P.setFly(!P.fly); if (P.fly && mobile) { P.pos.y += 6; } });
ui.btnSound.addEventListener('click', () => { if (ambience.on) { ambience.stop(); ui.btnSound.classList.add('off'); } else { ambience.start(); ui.btnSound.classList.remove('off'); } });
ui.btnQ.textContent = Q >= 1 ? '画质 · 高' : '画质 · 省';
ui.btnQ.addEventListener('click', () => { Q = Q >= 1 ? 0 : 1; try { localStorage.setItem('qm-quality', String(Q)); } catch (e) {} applyQuality(); ui.btnQ.textContent = Q >= 1 ? '画质 · 高' : '画质 · 省'; });
ui.lockHint.addEventListener('click', () => ui.canvas.click());
addEventListener('keydown', (e) => {
  if (S.mode === 'world' && (e.code === 'KeyM' || e.code === 'Tab')) { e.preventDefault(); exitToScroll(); }
  if (S.mode === 'world' && e.code === 'KeyH') ui.hint.classList.toggle('show');
});
// Resolution follows the machine: render scale steps down when frames are slow and back up when there is room.
const pixelRatio = () => Math.max(0.5, Math.min(devicePixelRatio, Q >= 1 ? 1.5 : 1) * S.scale);
function pace(dt) {
  if (S.fly || params.has('q') || document.hidden) return; S.qT += dt; S.qN++; if (S.qT < 1.6) return;
  const ms = S.qT / S.qN * 1000; S.qT = S.qN = 0; if (S.qWarm++ < 1) return; // the first moments still compile shaders
  const old = S.scale, now = ms > 24 ? Math.max(0.55, old * Math.max(0.75, Math.sqrt(18 / ms))) : ms < 13.5 && S.qUp < 3 ? Math.min(1, old * 1.12) : old;
  if (now > old) S.qUp++; // a few tries only, so it settles instead of hunting
  if (Math.abs(now - old) > 0.03) { S.scale = now; renderer.setPixelRatio(pixelRatio()); onResize(); }
  else if (ms > 45 && old < 0.6 && Q >= 1) { if (++S.qLow >= 2) { Q = 0; S.scale = 0.8; applyQuality(); ui.btnQ.textContent = '画质 · 省'; } }
}
function applyQuality() {
  if (!renderer) return;
  renderer.setPixelRatio(pixelRatio());
  world.water.enabled = Q >= 1; world.water.scale = Q >= 1 ? 0.5 : 0.35;
  world.shadows.setQuality(Q);
  world.crowd.radius = Q >= 1 ? 190 : 120; world.crowd.lod0 = Q >= 1 ? 18 : 10; world.crowd.lod1 = Q >= 1 ? 60 : 38;
  onResize();
}
function onResize() {
  if (!renderer) return; renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  world.contact?.resize(renderer, Q >= 1);
  const pr = renderer.getPixelRatio(); world.water && world.water.setSize(innerWidth * pr, innerHeight * pr);
}
addEventListener('resize', onResize);

// ---------------------------------------------------------------- loop
const ambience = new Ambience();
function loop(now) {
  if (S.mode === 'scroll') { S.loopOn = false; return; }
  if (params.has('paused')) { window.__frames = 1; return; } // look-dev: frames are drawn by __qm.shot()
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - S.last) / 1000 || 0.016); S.last = now; S.t += dt;
  frame(dt);
}
const _v = new THREE.Vector3(), _pl = new THREE.Vector3(), _fw = new THREE.Vector3();
const _night0 = new THREE.Color(0.9, 0.97, 1.12), _night1 = new THREE.Color(1.06, 0.98, 0.9);
function frame(dt) {
  const P = world.player, t = S.t;
  if (S.fly) {
    const f = S.fly, progress = clamp((performance.now()-f.startTime)/f.duration,0,1);
    // Ease gently into the landing. The first half keeps the arch framed as
    // the camera crosses the water, then blends to the playable camera pose.
    const k = smoothstep(0,1,progress);
    f.path.getPoint(k,camera.position);
    if (f.bridge) camera.lookAt(f.focus); else camera.quaternion.copy(f.startQ);
    camera.quaternion.slerp(f.endQ,smoothstep(0.16,0.90,k));
    if (progress===1) finishArrival();
  } else P.update(dt);
  if (world.camOverride) { const c = world.camOverride; camera.position.set(c.p[0], c.p[1], c.p[2]); camera.lookAt(c.t[0], c.t[1], c.t[2]); if (c.fov && camera.fov !== c.fov) { camera.fov = c.fov; camera.updateProjectionMatrix(); } if (c.nofog) scene.fog.density = 0; }
  camera.updateMatrixWorld();
  const detailRange = Q >= 1 ? 48 : 22;
  for (const { batch, bounds } of world.detailClusters) {
    batch.visible = bounds.distanceToPoint(camera.position) < detailRange;
  }
  const sun = world.sun; const gy = world.outskirts ? world.outskirts.heightAt(camera.position.x, camera.position.z) : P.pos.y;
  const alt = Math.max(0, camera.position.y - gy - 1.7);
  camera.getWorldDirection(_fw); _fw.y = 0; if (_fw.lengthSq() > 1e-6) _fw.normalize();
  const nofog = world.camOverride && world.camOverride.nofog;
  DN.update(dt); world.sky.uniforms.time.value = t; world.dn.apply(DN, dt); scene.fog.density = updateAtmosphere(DN, Q < 1); if (nofog) scene.fog.density = ATMO.uAtmoP.value.z = 0;
  world.shadows.update(_v.set(camera.position.x, gy, camera.position.z), _fw, alt, DN.light);
  world.sky.mesh.position.copy(camera.position); if (world.outskirts?.hills) world.outskirts.hills.position.set(camera.position.x, 0, camera.position.z);
  world.air.update(t, DN, Q);
  S.boatT = (S.boatT || 0) + dt * (1 - 0.97 * DN.night);
  world.boats.update(S.boatT, dt*(1-DN.night), camera); world.trees.update(t, camera); world.crowd.update(dt, t, camera, P, DN); world.cover.update(camera); world.motes.update(t, camera, DN, alt);
  const lantern = DN.uGlow.value > 0.15 && P.lantern !== false ? _pl.set(P.pos.x - Math.sin(P.yaw) * 0.55 + Math.cos(P.yaw) * 0.45, P.pos.y + 0.85, P.pos.z - Math.cos(P.yaw) * 0.55 - Math.sin(P.yaw) * 0.45) : null;
  world.lights.update(dt, camera, DN.uGlow.value, world.crowd.lanterns || [], lantern);
  if (world.crowd.lanternMesh) world.crowd.lanternMesh.visible = DN.uGlow.value > 0.01;
  world.interact.update(dt);
  // skip the planar-reflection pass when no open water is near enough to matter
  const wd = world.plan.water.sample(camera.position.x, camera.position.z);
  world.water.enabled = Q >= 1 && wd < 140;
  world.water.update(camera, t, DN.light, sun.color, world.boats);
  renderer.shadowMap.needsUpdate = true;
  { // sun for the shafts, bloom and grade follow the clock
    const post = world.contact, G = post.grade, n = DN.night, g = DN.gold;
    post.setSun(DN.sun, DN.lightCol, smoothstep(-2, 6, DN.elev) * (1 - n) * Math.min(1, 0.22 + 0.7 * g + 0.6 * DN.mist)); // high clear sun: hardly any shafts, or they veil the view
    G.highTint.setRGB(1.03 + 0.02 * g, 1.0, 0.95).lerp(_night1, n);
    G.shadowTint.setRGB(0.95 - 0.03 * g, 0.98, 1.05 + 0.03 * g).lerp(_night0, n);
    G.saturation = 1.04 - 0.16 * g - 0.18 * n; G.contrast = 1.07 + 0.03 * n;
    post.final.uniforms.bloomStrength.value = 0.045 + 0.06 * n + 0.02 * g;
  }
  WIND.value = t;
  world.contact.render(renderer, scene, camera, dt);
  if (((t * 10) | 0) % 3 === 0) { updatePlace(false); updateClock(); }
  // ambience mix
  if (ambience.on && ((t * 10) | 0) % 2 === 0) {
    const L = world.plan.riverLine; const n = L.nearest(P.pos.x, P.pos.z); const at = L.at(n.s); const dw = Math.max(0, n.d - (at.w || 30) / 2);
    let near = 0; for (const a of world.crowd.agents) { if (a.x == null || a.on === false) continue; const dx = a.x - P.pos.x, dz = a.z - P.pos.z; if (dx * dx + dz * dz < 400) near++; }
    ambience.update({ water: Math.exp(-dw / 25), crowd: clamp(near / 25, 0, 1), country: smoothstep(150, 260, P.pos.x), night: DN.night, day: DN.day, hours: DN.hours });
  }
  window.__frames = (window.__frames || 0) + 1;
  pace(dt);
}

// ---------------------------------------------------------------- clock
const SPEEDS = [0, 60, 360, 1800];
function updateClock() {
  if (!ui.clock) return; const c = clockText(DN.hours);
  ui.clockT.textContent = `${c.sc}${c.watch}`; ui.clockN.textContent = c.t;
  ui.clockSpd.textContent = DN.speed === 0 ? '停' : DN.speed === 60 ? '慢' : DN.speed === 360 ? '中' : '快';
  if (ui.clockR && document.activeElement !== ui.clockR) ui.clockR.value = DN.hours.toFixed(2);
}
function setupClock() {
  ui.clock = document.getElementById('clock'); if (!ui.clock) return;
  ui.clockT = ui.clock.querySelector('.sc'); ui.clockN = ui.clock.querySelector('.t'); ui.clockSpd = ui.clock.querySelector('.spd'); ui.clockR = ui.clock.querySelector('input');
  ui.clockSpd.addEventListener('click', (e) => { e.stopPropagation(); DN.speed = SPEEDS[(SPEEDS.indexOf(DN.speed) + 1) % SPEEDS.length]; updateClock(); });
  ui.clockR.addEventListener('input', () => { DN.hours = +ui.clockR.value; updateClock(); });
  addEventListener('keydown', (e) => {
    if (S.mode !== 'world' || e.target.tagName === 'INPUT') return;
    if (e.code === 'KeyT') { DN.speed = SPEEDS[(SPEEDS.indexOf(DN.speed) + 1) % SPEEDS.length]; updateClock(); }
    else if (e.code === 'BracketRight') { DN.hours = (DN.hours + 1) % 24; updateClock(); }
    else if (e.code === 'BracketLeft') { DN.hours = (DN.hours + 23) % 24; updateClock(); }
    else if (e.code === 'KeyL' && world.player) { world.player.lantern = world.player.lantern === false; }
  });
}
setupClock();
window.__dn = DN;

// ---------------------------------------------------------------- boot
setTimeout(() => build().catch((e) => { console.error(e); ui.loadText.textContent = '场景生成失败：' + e.message; const er = document.getElementById('error'); if (er) { er.hidden = false; er.textContent = '场景生成失败：' + e.message; } }), 60);
// test hook / deep link: ?at=s,v&yaw=deg
window.__qm = { enterAt, exitToScroll, arrive, get world() { return world; }, get state() { return S; },
  // draw a few frames now and return the picture (used by tools/multishot.mjs)
  shot(frames = 2, dt = 0.05) { const t0 = performance.now(); for (let i = 0; i < frames; i++) { S.t += dt; frame(dt); } const url = renderer.domElement.toDataURL('image/png'); return { url, ms: Math.round(performance.now() - t0), calls: renderer.info.render.calls, tris: renderer.info.render.triangles }; } };
if (params.get('at')) {
  const [s, v] = params.get('at').split(',').map(Number); const yaw = params.has('yaw') ? (+params.get('yaw') * Math.PI) / 180 : undefined;
  setTimeout(() => enterAt(s, v, { instant: params.has('instant'), yaw }), 100);
}
