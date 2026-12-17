import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/cormorant-garamond/500.css';
import { feature } from 'topojson-client';
import world from 'world-atlas/countries-110m.json';
// NYC Open Data borough boundaries (water excluded), simplified to ~25 m.
// OpenStreetMap highways (simplified) + shield positions: { m: motorways, t: other routes, s: [label, kind, lon, lat] }.
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { company, departments, clinics, PHOTO_HOST } from './content.js';

const $ = (s) => document.querySelector(s);
const C = company.colors;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
document.documentElement.style.setProperty('--primary', C.primary);
document.documentElement.style.setProperty('--accent', C.accent);
document.documentElement.style.setProperty('--ink', C.ink);

// ---------- renderer / camera / shared loop ----------
const renderer = new THREE.WebGLRenderer({ canvas: $('#c'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 2000);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.addEventListener('start', () => (controls.autoRotate = false));
const look = new THREE.Vector3();

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  // On wide screens, centre the 3D scene in the space left of the side panel.
  // The street keeps its story text on the left, so it stays centred.
  if (innerWidth > 900 && document.body.dataset.view !== 'egypt') camera.setViewOffset(innerWidth + 450, innerHeight, 450, 0, innerWidth, innerHeight);
  else camera.clearViewOffset();
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

let tween = null;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
function flyTo(pos, target, ms = 1400) {
  controls.enabled = false;
  return new Promise((done) => {
    tween = { p0: camera.position.clone(), l0: look.clone(), p1: pos.clone(), l1: target.clone(), t0: performance.now(), ms: reduceMotion ? 1 : ms, done };
  });
}
function jumpTo(pos, target) {
  tween = null;
  camera.position.copy(pos);
  look.copy(target);
  controls.target.copy(target);
  camera.lookAt(look);
}

// ---------- labels (HTML pinned to 3D points) ----------
const labels = [];
// side: 'top' centres the label above the point, 'right' puts it beside it; dy nudges it in px.
function addLabel(view, obj, html, onClick, cls = '', side = 'top', dy = 0) {
  const el = document.createElement(onClick ? 'button' : 'div');
  el.className = `label ${cls}`;
  el.innerHTML = html;
  if (onClick) el.addEventListener('click', onClick);
  $('#labels').append(el);
  labels.push({ view, obj, el, side, dy });
  return el;
}
const tmp = new THREE.Vector3();
function updateLabels() {
  for (const l of labels) {
    const show = l.view === current.key;
    l.el.style.display = show ? '' : 'none';
    if (!show) continue;
    l.obj.getWorldPosition(tmp);
    // On the globe, hide labels on the far side.
    const facing = current.key !== 'globe' || tmp.dot(camera.position.clone().sub(tmp)) > 0;
    tmp.project(camera);
    const vis = facing && tmp.z < 1;
    l.el.style.opacity = vis ? 1 : 0;
    l.el.style.pointerEvents = vis ? '' : 'none';
    const sx = (tmp.x * 0.5 + 0.5) * innerWidth, sy = (-tmp.y * 0.5 + 0.5) * innerHeight + l.dy;
    l.el.style.transform =
      l.side === 'right' ? `translate(${sx + 14}px,${sy}px) translate(0,-50%)`
      : l.side === 'center' ? `translate(${sx}px,${sy}px) translate(-50%,-50%)`
      : `translate(-50%,-100%) translate(${sx}px,${sy}px)`;
  }
}

// ---------- picking ----------
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function pick(e) {
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(current.pickables, true)[0];
  let o = hit?.object;
  while (o && !o.userData.onPick) o = o.parent;
  return o;
}
let downAt = null;
renderer.domElement.addEventListener('pointerdown', (e) => (downAt = [e.clientX, e.clientY]));
renderer.domElement.addEventListener('pointerup', (e) => {
  // Ignore drags (orbiting), only treat real clicks as picks.
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5 || tween) return;
  pick(e)?.userData.onPick();
});
renderer.domElement.addEventListener('pointermove', (e) => {
  const o = pick(e);
  renderer.domElement.style.cursor = o ? 'pointer' : '';
  current.onHover?.(o);
});

// ---------- UI helpers ----------
const panel = $('#panel');
function showPanel(html) {
  panel.innerHTML = html;
  panel.hidden = false;
  panel.scrollTop = 0;
}
const hidePanel = () => (panel.hidden = true);
const hint = (t) => ($('#hint').textContent = t);
function crumbs(...parts) {
  $('#crumbs').innerHTML = parts.map((p, i) => (i < parts.length - 1 ? `<button data-go="${p[1]}">${p[0]}</button><span>/</span>` : `<b>${p[0]}</b>`)).join('');
  $('#crumbs').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => go(b.dataset.go)));
}
const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });

// =====================================================================
// VIEW 1: GLOBE
// =====================================================================
function latLon(lat, lon, r) {
  const phi = ((lon + 180) / 360) * Math.PI * 2;
  const th = ((90 - lat) * Math.PI) / 180;
  return new THREE.Vector3(-Math.cos(phi) * Math.sin(th) * r, Math.cos(th) * r, Math.sin(phi) * Math.sin(th) * r);
}
function globeTexture() {
  const c = Object.assign(document.createElement('canvas'), { width: 4096, height: 2048 });
  const g = c.getContext('2d');
  g.fillStyle = '#0d2f4f';
  g.fillRect(0, 0, c.width, c.height);
  const X = (lon) => ((lon + 180) / 360) * c.width;
  const Y = (lat) => ((90 - lat) / 180) * c.height;
  for (const f of feature(world, world.objects.countries).features) {
    const name = f.properties.name;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    g.beginPath();
    for (const rings of polys)
      for (const ring of rings) ring.forEach(([lon, lat], i) => (i ? g.lineTo(X(lon), Y(lat)) : g.moveTo(X(lon), Y(lat))));
    g.fillStyle = name === 'Egypt' || name === 'United States of America' ? C.primary : '#3f6f63';
    g.fill('evenodd');
    g.strokeStyle = 'rgba(255,255,255,.25)';
    g.lineWidth = 1.5;
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function buildGlobe() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#050b18');
  scene.add(new THREE.AmbientLight('#ffffff', 1.2));
  const sun = new THREE.DirectionalLight('#ffffff', 2);
  sun.position.set(-3, 2, 4);
  scene.add(sun);
  const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), new THREE.MeshStandardMaterial({ map: globeTexture(), roughness: 0.9 }));
  scene.add(earth);
  const glow = new THREE.Mesh(new THREE.SphereGeometry(1.08, 64, 32), new THREE.MeshBasicMaterial({ color: C.primary, transparent: true, opacity: 0.12, side: THREE.BackSide }));
  scene.add(glow);
  const stars = new THREE.BufferGeometry().setFromPoints(Array.from({ length: 1500 }, () => new THREE.Vector3().randomDirection().multiplyScalar(40 + Math.random() * 40)));
  scene.add(new THREE.Points(stars, new THREE.PointsMaterial({ color: '#ffffff', size: 0.12, sizeAttenuation: true })));

  const pickables = [];
  const pins = [
    { lat: 30.04, lon: 31.24, title: 'Egypt', sub: 'Back office · the patient journey', go: 'egypt' },
    { lat: 40.9, lon: -73.6, title: 'New York', sub: `${clinics.length} clinics · patients come in here`, go: 'ny' },
  ];
  const rings = [];
  for (const p of pins) {
    const pos = latLon(p.lat, p.lon, 1.005);
    const pin = new THREE.Group();
    pin.position.copy(pos);
    pin.lookAt(pos.clone().multiplyScalar(2));
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.018, 16, 16), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.03, 0.04, 48), new THREE.MeshBasicMaterial({ color: C.accent, transparent: true, side: THREE.DoubleSide }));
    const hit = new THREE.Mesh(new THREE.SphereGeometry(0.08), new THREE.MeshBasicMaterial({ visible: false }));
    pin.add(dot, ring, hit);
    rings.push(ring);
    pin.userData.onPick = () => enterFromGlobe(p);
    pickables.push(pin);
    earth.add(pin);
    addLabel('globe', pin, `<b>${p.title}</b><small>${p.sub}</small>`, () => enterFromGlobe(p), 'pin');
  }
  async function enterFromGlobe(p) {
    hidePanel();
    await flyTo(latLon(p.lat, p.lon, 1.6), new THREE.Vector3(), 1200);
    go(p.go);
  }
  return {
    scene,
    pickables,
    enter() {
      crumbs(['World', 'globe']);
      $('#tourbar').hidden = true;
      jumpTo(latLon(28, -22, 3.4 / Math.min(1, camera.aspect * 1.3)), new THREE.Vector3());
      Object.assign(controls, { enabled: true, enablePan: false, minDistance: 1.8, maxDistance: 8, autoRotate: !reduceMotion, autoRotateSpeed: 0.35, maxPolarAngle: Math.PI, minPolarAngle: 0 });
      showPanel(`
        <p class="eyebrow">Welcome to</p>
        <h1>${company.name}</h1>
        <p>${company.intro}</p>
        <p>We work as one team across two places:</p>
        <ul>
          <li><b>Egypt</b> — the back office: marketing, leads, billing, rehab, patient experience, finance, data &amp; IT and HR.</li>
          <li><b>New York</b> — ${clinics.length} clinics where patients are treated, and the patient care coordinators (PCCs).</li>
        </ul>
        <p class="muted">Click a glowing pin on the globe to start. Drag to spin it.</p>
        <div class="row"><button class="btn" data-go="egypt">Start the tour in Egypt</button><button class="btn ghost" data-go="ny">See the NY clinics</button></div>`);
      panel.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => enterFromGlobe(pins.find((p) => p.go === b.dataset.go))));
      hint('');
    },
    update(t) {
      rings.forEach((r) => {
        const k = (t * 0.6) % 1;
        r.scale.setScalar(1 + k * 2.5);
        r.material.opacity = 1 - k;
      });
    },
  };
}

// =====================================================================
// VIEW 2: EGYPT STREET — departments in the order a patient meets them
// =====================================================================
const SPACING = 24;
const START = 10;
const ROAD = 7; // half-width of the road
// Seeded random so the city looks the same on every visit.
function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const canvasTex = (cv, srgb = true) => {
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};
const newCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

// Curtain-wall facade: reflective glass panes, matte floor slabs, and offices lit floor by floor.
function facadeMaterial(cols, floors, rand, tint = '#3d5568') {
  const cw = 24, ch = 32;
  const base = newCanvas(cols * cw, floors * ch), glow = newCanvas(cols * cw, floors * ch), pbr = newCanvas(cols * cw, floors * ch);
  const b = base.getContext('2d'), g = glow.getContext('2d'), p = pbr.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, glow.width, glow.height);
  for (let f = 0; f < floors; f++) {
    const floorLit = rand() < 0.5;
    const floorA = 0.45 + rand() * 0.4;
    const warm = rand() < 0.6;
    for (let c = 0; c < cols; c++) {
      const x = c * cw, y = f * ch;
      b.fillStyle = tint;
      b.fillRect(x, y, cw, ch);
      p.fillStyle = 'rgb(0,25,170)'; // G = roughness, B = metalness
      p.fillRect(x, y, cw, ch);
      b.fillStyle = '#56606a';
      b.fillRect(x, y + ch - 6, cw, 6);
      b.fillRect(x, y, 2, ch);
      p.fillStyle = 'rgb(0,140,30)';
      p.fillRect(x, y + ch - 6, cw, 6);
      p.fillRect(x, y, 2, ch);
      const lit = rand() < (floorLit ? 0.93 : 0.04);
      const a = lit ? floorA * (0.85 + rand() * 0.15) : 0.03 + rand() * 0.04;
      g.fillStyle = warm ? `rgba(255,226,190,${a})` : `rgba(215,232,255,${a})`;
      g.fillRect(x + 2, y, cw - 2, ch - 6);
      // Ceiling light line at the top of lit offices.
      if (lit) {
        g.fillStyle = `rgba(255,255,255,${a})`;
        g.fillRect(x + 2, y + 2, cw - 2, 2);
      }
    }
  }
  return new THREE.MeshStandardMaterial({
    map: canvasTex(base), emissiveMap: canvasTex(glow), emissive: '#ffffff', emissiveIntensity: 1.3,
    roughnessMap: canvasTex(pbr, false), metalnessMap: canvasTex(pbr, false), roughness: 1, metalness: 1, envMapIntensity: 0.9,
  });
}
function signTexture(num, title, sub, color) {
  const c = newCanvas(1024, 256), g = c.getContext('2d');
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.font = '300 120px system-ui, sans-serif';
  g.fillText(num, 40, 128);
  g.fillStyle = '#ffffff';
  g.font = '700 92px system-ui, sans-serif';
  g.fillText(title, 230, 108, 760);
  g.fillStyle = 'rgba(255,255,255,.6)';
  g.font = '500 38px system-ui, sans-serif';
  g.fillText(sub.toUpperCase(), 234, 190, 760);
  g.fillStyle = color;
  g.fillRect(200, 40, 4, 176);
  return canvasTex(c);
}
function stoneTexture(tile, color, joint) {
  const c = newCanvas(256, 256), g = c.getContext('2d');
  g.fillStyle = color;
  g.fillRect(0, 0, 256, 256);
  const r = rng(tile);
  for (let i = 0; i < 3000; i++) {
    g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${r() * 0.06})`;
    g.fillRect(r() * 256, r() * 256, 2, 2);
  }
  if (joint) {
    g.strokeStyle = joint;
    g.lineWidth = 2;
    for (let i = 0; i <= 256; i += tile) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.moveTo(0, i); g.lineTo(256, i); g.stroke();
    }
  }
  const t = canvasTex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// Palm with drooping textured fronds.
const frondMat = (() => {
  const c = newCanvas(128, 512), g = c.getContext('2d');
  g.strokeStyle = '#4d6b2e';
  g.lineWidth = 5;
  g.beginPath(); g.moveTo(64, 512); g.lineTo(64, 0); g.stroke();
  for (let y = 500; y > 10; y -= 9) {
    const len = 58 * Math.sin((y / 512) * Math.PI * 0.9 + 0.2);
    g.strokeStyle = y % 2 ? '#3f7a34' : '#4e8a3a';
    g.lineWidth = 4;
    for (const s of [-1, 1]) {
      g.beginPath(); g.moveTo(64, y); g.lineTo(64 + s * len, y - 26); g.stroke();
    }
  }
  return new THREE.MeshStandardMaterial({ map: canvasTex(c), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.75 });
})();
const frondGeo = (() => {
  const geo = new THREE.PlaneGeometry(1.8, 5, 1, 10);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) + 2.5) / 5;
    pos.setXYZ(i, pos.getX(i) * (1 - t * 0.3), t * 1.2 - t * t * 2.6, t * 4.6);
  }
  geo.computeVertexNormals();
  return geo;
})();
function palm(x, z, rand) {
  const g = new THREE.Group();
  const h = 7 + rand() * 2.5;
  const trunkGeo = new THREE.CylinderGeometry(0.2, 0.32, h, 10, 8);
  trunkGeo.translate(0, h / 2, 0);
  const lean = (rand() - 0.5) * 1.2;
  const pos = trunkGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setX(i, pos.getX(i) + (pos.getY(i) / h) ** 2 * lean);
  trunkGeo.computeVertexNormals();
  const trunk = new THREE.Mesh(trunkGeo, mat('#7d6a55', { roughness: 0.95 }));
  trunk.castShadow = true;
  g.add(trunk);
  for (let i = 0; i < 9; i++) {
    const f = new THREE.Mesh(frondGeo, frondMat);
    f.position.set(lean, h, 0);
    f.rotation.set((rand() - 0.5) * 0.4, (i / 9) * Math.PI * 2 + rand() * 0.4, 0, 'YXZ');
    g.add(f);
  }
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.9, 0.9, 24), mat('#2a2d31', { roughness: 0.4, metalness: 0.3 }));
  pot.position.y = 0.45;
  g.add(pot);
  g.position.set(x, 0.25, z);
  return g;
}

function buildStreet() {
  const scene = new THREE.Scene();
  const L = START * 2 + (departments.length - 1) * SPACING;
  const rand = rng(7);

  // Dusk sky, also used as the reflection map so glass reflects the real sky.
  const sky = new Sky();
  sky.scale.setScalar(2000);
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(89), THREE.MathUtils.degToRad(-110));
  sky.material.uniforms.turbidity.value = 4;
  sky.material.uniforms.rayleigh.value = 2.2;
  sky.material.uniforms.mieCoefficient.value = 0.004;
  sky.material.uniforms.mieDirectionalG.value = 0.85;
  sky.material.uniforms.sunPosition.value.copy(sunDir);
  const envScene = new THREE.Scene();
  envScene.add(sky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(envScene).texture;
  scene.add(sky);
  scene.fog = new THREE.FogExp2('#6f7488', 0.004);

  scene.add(new THREE.HemisphereLight('#b4c6e6', '#3a3a40', 1.2));
  const sun = new THREE.DirectionalLight('#dfe6ff', 0.9);
  sun.position.copy(sunDir).multiplyScalar(220).add(new THREE.Vector3(L / 2, 0, 0));
  sun.target.position.set(L / 2, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  Object.assign(sun.shadow.camera, { left: -L / 2 - 40, right: L / 2 + 40, top: L / 2 + 40, bottom: -L / 2 - 40, far: 600 });
  scene.add(sun, sun.target);

  // Ground, road, sidewalks.
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(L + 800, 800), mat('#4a443c', { roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.x = L / 2;
  ground.receiveShadow = true;
  const asphalt = stoneTexture(512, '#2c2e33');
  asphalt.repeat.set((L + 200) / 12, 2);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(L + 200, ROAD * 2), mat('#ffffff', { map: asphalt, roughness: 0.5, metalness: 0.1 }));
  road.rotation.x = -Math.PI / 2;
  road.position.set(L / 2, 0.01, 0);
  road.receiveShadow = true;
  scene.add(ground, road);
  const tiles = stoneTexture(64, '#bdb7ad', 'rgba(0,0,0,.18)');
  tiles.repeat.set((L + 200) / 4, 1.5);
  for (const s of [-1, 1]) {
    const walk = new THREE.Mesh(new THREE.BoxGeometry(L + 200, 0.25, 6), mat('#ffffff', { map: tiles, roughness: 0.8 }));
    walk.position.set(L / 2, 0.125, s * (ROAD + 3));
    walk.receiveShadow = true;
    const curb = new THREE.Mesh(new THREE.BoxGeometry(L + 200, 0.3, 0.3), mat('#d8d4cc', { roughness: 0.6 }));
    curb.position.set(L / 2, 0.15, s * ROAD);
    scene.add(walk, curb);
    // Dashed lane lines.
    for (let x = -60; x < L + 60; x += 6) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(3, 0.15), new THREE.MeshStandardMaterial({ color: '#e8e8e8', roughness: 0.6 }));
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(x, 0.02, s * ROAD * 0.5);
      scene.add(dash);
    }
  }

  // The patient path: a glowing line down the middle with light pulses travelling along it.
  const path = new THREE.Mesh(new THREE.PlaneGeometry(L + 40, 0.18), new THREE.MeshBasicMaterial({ color: new THREE.Color(C.accent).multiplyScalar(1.2), toneMapped: false }));
  path.rotation.x = -Math.PI / 2;
  path.position.set(L / 2 - 10, 0.03, 0);
  scene.add(path);
  const pulseMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(C.accent).multiplyScalar(4), toneMapped: false, transparent: true });
  const pulseGeo = new THREE.PlaneGeometry(2.4, 0.5);
  pulseGeo.rotateX(-Math.PI / 2);
  const chevrons = [];
  for (let x = -20; x < L + 20; x += 12) {
    const m = new THREE.Mesh(pulseGeo, pulseMat);
    m.position.set(x, 0.04, 0);
    m.userData.x0 = x;
    chevrons.push(m);
    scene.add(m);
  }

  // Streetlights (instanced: one draw call per part).
  const spots = [];
  // Half-way between stops, so no pole blocks a building's front door.
  for (let x = START - 6 - 48; x < L + 60; x += 12) for (const s of [-1, 1]) spots.push([x, s]);
  const metal = mat('#2b2f35', { roughness: 0.35, metalness: 0.8 });
  const parts = [
    [new THREE.CylinderGeometry(0.09, 0.13, 8, 8), metal, (x, s) => [x, 4, s * (ROAD + 0.8)]],
    [new THREE.BoxGeometry(0.12, 0.12, 2.2), metal, (x, s) => [x, 8, s * (ROAD - 0.2)]],
    [new THREE.BoxGeometry(0.35, 0.08, 1.4), new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff2dd').multiplyScalar(3), toneMapped: false }), (x, s) => [x, 7.92, s * (ROAD - 0.8)]],
  ];
  const m4 = new THREE.Matrix4();
  for (const [geo, material, place] of parts) {
    const inst = new THREE.InstancedMesh(geo, material, spots.length);
    spots.forEach(([x, s], i) => inst.setMatrixAt(i, m4.makeTranslation(...place(x, s))));
    inst.castShadow = material === metal;
    scene.add(inst);
  }

  // Distant skyline for depth.
  const skyline = [0, 1, 2].map((k) => facadeMaterial(14, 26, rng(100 + k), ['#2d3e4d', '#36434d', '#3b4552'][k]));
  skyline.forEach((m) => (m.emissiveIntensity = 0.6));
  for (let i = 0; i < 50; i++) {
    const s = i % 2 ? 1 : -1;
    const w = 10 + rand() * 14, d = 10 + rand() * 14, h = 25 + rand() * 70;
    const t = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), skyline[i % 3]);
    t.position.set(20 + rand() * (L + 120), h / 2, s * (60 + rand() * 90)); // x > 20 keeps the overview camera clear
    scene.add(t);
  }

  // Warm lobby light, brighter at the ceiling.
  const lobbyGlow = (() => {
    const c = newCanvas(64, 128), g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, '#fff1dc');
    gr.addColorStop(0.15, '#c99a6a');
    gr.addColorStop(1, '#5a4030');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 128);
    return canvasTex(c);
  })();
  const pickables = [];
  const markers = [];
  const fin = mat('#c9d0d6', { roughness: 0.3, metalness: 0.9 });
  const stone = mat('#ffffff', { map: stoneTexture(128, '#4b5058', 'rgba(255,255,255,.05)'), roughness: 0.4, metalness: 0.2 });
  const stops = departments.map((d, i) => {
    const side = i % 2 === 0 ? -1 : 1;
    const x = START + i * SPACING;
    const tw = 12, td = 10; // tower footprint
    const pw = tw + 4, pd = td + 4, ph = 7; // podium
    const z = side * (ROAD + 6 + pd / 2);
    const th = d.portal ? 0 : 20 + Math.floor(rand() * 5) * 4;
    const b = new THREE.Group();
    b.position.set(x, 0, z);
    b.rotation.y = side === 1 ? Math.PI : 0;
    const shadowy = [];

    // Podium: stone with a bright double-height glass lobby.
    const podium = new THREE.Mesh(new THREE.BoxGeometry(pw, ph, pd), stone);
    podium.position.y = ph / 2;
    const lobby = new THREE.Mesh(new THREE.BoxGeometry(pw - 3, 4.2, 0.2), facadeMaterial(10, 1, () => 0.2, '#2a3540'));
    lobby.material.emissiveMap = lobbyGlow;
    lobby.material.emissiveIntensity = 1;
    lobby.position.set(0, 2.1, pd / 2);
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(8, 0.3, 3), mat('#f2f0ec', { roughness: 0.4 }));
    canopy.position.set(0, 4.4, pd / 2 + 1.5);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.04, 2.6), new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff4e4').multiplyScalar(2), toneMapped: false }));
    strip.position.set(0, 4.23, pd / 2 + 1.5);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(11, 1.9, 0.15), mat('#0e1216', { roughness: 0.25, metalness: 0.6 }));
    panel.position.set(0, 6, pd / 2 + 0.1);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(10.6, 2.65), new THREE.MeshBasicMaterial({ map: signTexture(String(i + 1).padStart(2, '0'), d.short, d.portal ? 'Gate to New York' : d.location, d.color), transparent: true, toneMapped: false }));
    sign.material.color.setScalar(1.25);
    sign.position.set(0, 6, pd / 2 + 0.2);
    b.add(podium, lobby, canopy, strip, panel, sign);
    shadowy.push(podium, canopy);

    const led = (w, h, dp) => new THREE.Mesh(new THREE.BoxGeometry(w, h, dp), new THREE.MeshBasicMaterial({ color: new THREE.Color(d.color).multiplyScalar(2.2), toneMapped: false }));
    if (th) {
      // Glass tower, sometimes with a set-back top, crowned with an LED ring in the team's colour.
      const tower = new THREE.Mesh(new THREE.BoxGeometry(tw, th, td), facadeMaterial(8, th / 3.5, rand));
      tower.position.y = ph + th / 2;
      b.add(tower);
      shadowy.push(tower);
      let top = ph + th, cw = tw, cd = td;
      if (rand() < 0.5) {
        const sh = 8 + Math.floor(rand() * 3) * 3.5;
        const upper = new THREE.Mesh(new THREE.BoxGeometry(tw * 0.7, sh, td * 0.7), facadeMaterial(6, sh / 3.5, rand, '#34495b'));
        upper.position.y = top + sh / 2;
        b.add(upper);
        shadowy.push(upper);
        top += sh;
        cw *= 0.7;
        cd *= 0.7;
      }
      // Dark roof with a thin LED outline and rooftop plant boxes.
      const roof = new THREE.Mesh(new THREE.BoxGeometry(cw, 0.6, cd), mat('#2a2e33', { roughness: 0.7 }));
      roof.position.y = top + 0.3;
      const unit = new THREE.Mesh(new THREE.BoxGeometry(cw * 0.35, 1.6, cd * 0.3), mat('#3a3f45', { roughness: 0.6, metalness: 0.4 }));
      unit.position.set(cw * 0.15, top + 1.1, -cd * 0.15);
      b.add(roof, unit);
      for (const [w, dp, px, pz] of [[cw + 0.2, 0.18, 0, cd / 2], [cw + 0.2, 0.18, 0, -cd / 2], [0.18, cd + 0.2, cw / 2, 0], [0.18, cd + 0.2, -cw / 2, 0]]) {
        const edge = led(w, 0.18, dp);
        edge.position.set(px, top + 0.6, pz);
        b.add(edge);
      }
      const corner = led(0.22, top - ph, 0.22);
      corner.position.set(-cw / 2 - 0.05, ph + (top - ph) / 2, cd / 2 + 0.05);
      b.add(corner);
      // Vertical aluminium fins on the street face.
      const fins = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, th, 0.5), fin, 7);
      for (let k = 0; k < 7; k++) fins.setMatrixAt(k, m4.makeTranslation(-tw / 2 + 1 + k * ((tw - 2) / 6), ph + th / 2, td / 2 + 0.25));
      fins.castShadow = true;
      b.add(fins);
    } else {
      // The gate to New York: a glowing ring portal in front of a low pavilion.
      const ring = new THREE.Mesh(new THREE.TorusGeometry(5.5, 0.28, 16, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(C.accent).multiplyScalar(3), toneMapped: false }));
      ring.position.set(0, 7.5, pd / 2 + 4.5);
      const ring2 = new THREE.Mesh(new THREE.TorusGeometry(6.2, 0.06, 8, 96), ring.material);
      ring2.position.copy(ring.position);
      const roofLed = led(pw + 0.3, 0.2, 0.2);
      roofLed.position.set(0, ph, pd / 2 + 0.1);
      b.add(ring, ring2, roofLed);
      b.userData.spin = ring2;
    }
    // "You are here" marker on the sidewalk.
    const marker = new THREE.Mesh(new THREE.RingGeometry(1.3, 1.6, 64), new THREE.MeshBasicMaterial({ color: new THREE.Color(d.color).multiplyScalar(2.5), toneMapped: false, transparent: true }));
    marker.rotation.x = -Math.PI / 2;
    marker.position.set(0, 0.27, pd / 2 + 4.2);
    marker.visible = false;
    b.add(marker);
    markers.push(marker);
    for (const m of shadowy) (m.castShadow = true), (m.receiveShadow = true);
    b.userData.onPick = () => goStep(i);
    pickables.push(b);
    scene.add(b);
    if (i < departments.length - 1) scene.add(palm(x + SPACING / 2, side * (ROAD + 3), rand), palm(x + SPACING / 2, -side * (ROAD + 3), rand));
    return { x, side, z, b };
  });

  // Bloom makes the LEDs, signs and streetlights glow.
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.6, 0.45, 1.0);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const sizeComposer = () => {
    composer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    composer.setSize(innerWidth, innerHeight);
  };
  addEventListener('resize', sizeComposer);
  sizeComposer();

  // ---- Scroll-driven walk. p = 0 is the overview, p = i + 1 stands in front of team i. ----
  const N = departments.length;
  // Camera + look-target waypoints: overview, then for each team a walking point on the road and the stop itself.
  const way = [[new THREE.Vector3(-50, 70, -30), new THREE.Vector3(L * 0.38, 0, 0)]];
  stops.forEach(({ x, side }, i) => {
    const mx = ((i ? stops[i - 1].x : START - 30) + x) / 2;
    way.push([new THREE.Vector3(mx, 3.2, 0), new THREE.Vector3(mx + 30, 6, 0)]);
    // Aim past the building so it sits on the right half of the screen, clear of the story text.
    way.push([new THREE.Vector3(x, 2.2, -side * (ROAD + 4)), new THREE.Vector3(x + side * 8, 10, side * (ROAD + 13))]);
  });
  const camPath = new THREE.CatmullRomCurve3(way.map((w) => w[0]));
  const lookPath = new THREE.CatmullRomCurve3(way.map((w) => w[1]));
  console.assert(way.length === 2 * N + 1, 'one overview + two waypoints per team');

  let p = 0, target = 0, snapAt = 0, lastT = 0, shown = -1;
  const clampP = (v) => Math.max(0, Math.min(N, v));
  const goTo = (v) => ((target = clampP(v)), (snapAt = 0));
  const goStep = (i) => goTo(i + 1);
  const nudge = (dir) => goTo(Math.round(target) + dir);
  // Free scrolling, then settle on the nearest team once the wheel stops.
  const scrollBy = (amount) => ((target = clampP(target + amount)), (snapAt = performance.now() + 220));
  const active = (e) => current === views.egypt && !e.target.closest?.('#panel');
  addEventListener('wheel', (e) => active(e) && scrollBy(e.deltaY * 0.0012), { passive: true });
  let touchY = null;
  addEventListener('touchstart', (e) => (touchY = e.touches[0].clientY), { passive: true });
  addEventListener('touchmove', (e) => {
    if (!active(e) || touchY === null) return;
    scrollBy((touchY - e.touches[0].clientY) * 0.004);
    touchY = e.touches[0].clientY;
  }, { passive: true });
  addEventListener('keydown', (e) => {
    if (current !== views.egypt || e.target.closest('input,textarea')) return;
    if (['ArrowDown', 'ArrowRight', 'PageDown'].includes(e.key)) nudge(1);
    if (['ArrowUp', 'ArrowLeft', 'PageUp'].includes(e.key)) nudge(-1);
  });

  const stepsEl = $('#steps');
  stepsEl.innerHTML = departments.map((d, i) => `<li><button data-i="${i}" title="${d.name}" style="--c:${d.color}"><span>${i + 1}</span><em>${d.short}</em></button></li>`).join('');
  stepsEl.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => goStep(+b.dataset.i)));
  $('#prev').addEventListener('click', () => nudge(-1));
  $('#next').addEventListener('click', () => nudge(1));

  const story = $('#story');
  const pad = (n) => String(n).padStart(2, '0');
  const list = (items) => `<ul>${items.map((x) => `<li>${x}</li>`).join('')}</ul>`;
  function showDetails(i) {
    const d = departments[i];
    showPanel(`
      <button class="close" id="close" aria-label="Close">&times;</button>
      <p class="eyebrow" style="color:${d.color}">${d.location}</p>
      <h2>${d.name}</h2>
      <p class="lead">${d.summary}</p>
      <h3>What they do</h3>${list(d.does)}
      <div class="flow">
        <div><h4>Gets work from</h4><p>${d.from}</p></div>
        <div><h4>Hands work to</h4><p>${d.to}</p></div>
      </div>
      ${d.note ? `<p class="note">${d.note}</p>` : ''}`);
    $('#close').addEventListener('click', hidePanel);
  }
  function renderStory(k) {
    const d = departments[k - 1];
    story.innerHTML = k === 0
      ? `<p class="kicker">Egypt · Back office</p>
         <h2>Follow a patient down the street.</h2>
         <p class="sub">${N} teams, one journey: from the first ad a patient sees to the calls after their visit. The glowing green line is their path.</p>
         <p class="cue">Scroll to walk</p>`
      : `<p class="count"><b>${pad(k)}</b> / ${pad(N)}</p>
         <p class="kicker" style="--c:${d.color}">${d.name} · ${d.location}</p>
         <h2>${d.headline}</h2>
         <p class="sub">${d.summary}</p>
         <div class="row">
           <button class="btn light" id="more">What they do</button>
           ${d.portal ? '<button class="btn glass" id="to-ny">Open the New York map</button>' : ''}
         </div>`;
    $('#more')?.addEventListener('click', () => showDetails(k - 1));
    $('#to-ny')?.addEventListener('click', () => go('ny'));
    hidePanel();
    stepsEl.querySelectorAll('button').forEach((b, j) => {
      b.classList.toggle('on', j === k - 1);
      b.classList.toggle('done', j < k - 1);
    });
    $('#prev').disabled = k === 0;
    $('#next').disabled = k === N;
  }
  return {
    scene,
    pickables,
    enter() {
      crumbs(['World', 'globe'], ['Egypt office']);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 0.6;
      controls.enabled = false;
      controls.autoRotate = false;
      $('#tourbar').hidden = false;
      hidePanel();
      hint('');
      p = target = 0;
      shown = -1;
    },
    update(t) {
      const now = performance.now();
      const dt = lastT ? Math.min(0.05, (now - lastT) / 1000) : 0;
      lastT = now;
      if (snapAt && now > snapAt) goTo(Math.round(target));
      p += (target - p) * (1 - Math.exp(-dt * (reduceMotion ? 30 : 3.5)));
      if (Math.abs(target - p) < 1e-4) p = target;
      camera.position.copy(camPath.getPoint(p / N));
      look.copy(lookPath.getPoint(p / N));
      camera.lookAt(look);

      // Text for the nearest stop fades in as the camera settles on it.
      const k = Math.round(p);
      if (k !== shown) renderStory((shown = k));
      const vis = 1 - THREE.MathUtils.smoothstep(Math.abs(p - k), 0.12, 0.38);
      story.style.opacity = vis;
      story.style.pointerEvents = vis > 0.5 ? '' : 'none';
      $('#rail').style.setProperty('--p', p / N);

      for (const m of chevrons) m.position.x = m.userData.x0 + ((t * 6) % 12);
      markers.forEach((m, j) => (m.visible = j === k - 1 && vis > 0.5));
      if (k > 0) {
        const m = markers[k - 1];
        m.scale.setScalar(1 + Math.sin(t * 3) * 0.12);
        m.material.opacity = 0.75 + Math.sin(t * 3) * 0.25;
      }
      for (const st of stops) if (st.b.userData.spin) st.b.userData.spin.rotation.z = t * 0.4;
    },
    render() {
      composer.render();
    },
  };
}

// =====================================================================
// VIEW 3: NEW YORK — state map with clinic pins
// =====================================================================
const NY0 = { lat: 40.71, lon: -73.93, s: 110 };
const nyXZ = (lon, lat) => [(lon - NY0.lon) * Math.cos((NY0.lat * Math.PI) / 180) * NY0.s, -(lat - NY0.lat) * NY0.s];
function stateMesh(f, color, depth) {
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const shapes = polys.map((rings) => {
    const toV = (ring) => ring.map(([lon, lat]) => {
      const [x, z] = nyXZ(lon, lat);
      return new THREE.Vector2(x, -z);
    });
    const s = new THREE.Shape(toV(rings[0]));
    s.holes = rings.slice(1).map((r) => new THREE.Path(toV(r)));
    return s;
  });
  const geo = new THREE.ExtrudeGeometry(shapes, { depth, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, mat(color));
  m.receiveShadow = true;
  m.castShadow = false;
  return m;
}
// The NY map data is ~500 KB, so it downloads only when someone opens the map.
function buildNY({ nycBoroughs, nycHighways, neighbors }) {
  const scene = new THREE.Scene();
  // Poster palette: blue water, off-white land, faint green tint for the boroughs.
  scene.background = new THREE.Color('#7fbde6');
  scene.add(new THREE.HemisphereLight('#ffffff', '#9fb4c4', 1.6));
  const sun = new THREE.DirectionalLight('#ffffff', 1.8);
  sun.position.set(-40, 80, 40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90, far: 250 });
  scene.add(sun);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), mat('#7fbde6', { roughness: 0.6 }));
  water.rotation.x = -Math.PI / 2;
  water.position.y = -0.05;
  water.receiveShadow = true;
  scene.add(water);
  // Detailed borough shapes show the rivers; coarse neighbouring counties are flat context underneath.
  for (const b of nycBoroughs) {
    const m = stateMesh({ geometry: { type: 'MultiPolygon', coordinates: b.polygons } }, '#eef4ea', 0.25);
    scene.add(m);
    const biggest = b.polygons.reduce((x, y) => (y[0].length > x[0].length ? y : x));
    const box = new THREE.Box3().setFromPoints(biggest[0].map(([lon, lat]) => new THREE.Vector3(...nyXZ(lon, lat), 0)));
    const mark = new THREE.Object3D();
    const c = box.getCenter(new THREE.Vector3());
    mark.position.set(c.x, 1, c.y);
    scene.add(mark);
    addLabel('ny', mark, b.name, null, 'borough');
  }
  // Pre-cut from us-atlas counties-10m: the counties around NYC, minus the five boroughs.
  for (const f of neighbors) scene.add(stateMesh(f, '#f6f6f2', 0.1));

  // The coarse NJ county shapes spill over the Hudson; repaint the river and Upper Bay along the real NJ shoreline.
  // East edge runs inside Manhattan/Bronx/Brooklyn/Staten Island, which sit higher and hide it.
  const hudson = [[-73.905, 40.97], [-73.93, 40.9], [-73.962, 40.852], [-73.975, 40.82], [-74.012, 40.77], [-74.025, 40.745], [-74.032, 40.715], [-74.05, 40.7], [-74.075, 40.665], [-74.115, 40.645], [-74.08, 40.632], [-74.02, 40.625], [-74.0, 40.66], [-73.995, 40.705], [-73.975, 40.745], [-73.94, 40.8], [-73.915, 40.87], [-73.895, 40.97]];
  const river = new THREE.ExtrudeGeometry(new THREE.Shape(hudson.map(([lon, lat]) => { const [x, z] = nyXZ(lon, lat); return new THREE.Vector2(x, -z); })), { depth: 0.15, bevelEnabled: false });
  river.rotateX(-Math.PI / 2);
  scene.add(new THREE.Mesh(river, water.material));
  // Highways: pixel-width lines so they stay crisp at every zoom level.
  const roadMats = [];
  for (const [lines, color, width] of [[nycHighways.t, '#c3cad0', 1.4], [nycHighways.m, '#f2bd45', 2.4]]) {
    const pos = [];
    for (const l of lines)
      for (let i = 0; i < l.length - 2; i += 2) {
        const [x1, z1] = nyXZ(l[i], l[i + 1]), [x2, z2] = nyXZ(l[i + 2], l[i + 3]);
        pos.push(x1, 0.28, z1, x2, 0.28, z2);
      }
    const m = new LineMaterial({ color, linewidth: width });
    roadMats.push(m);
    scene.add(new LineSegments2(new LineSegmentsGeometry().setPositions(pos), m));
  }
  const sizeRoads = () => roadMats.forEach((m) => m.resolution.set(innerWidth, innerHeight));
  addEventListener('resize', sizeRoads);
  sizeRoads();
  for (const [label, kind, lon, lat] of nycHighways.s) {
    const o = new THREE.Object3D();
    const [x, z] = nyXZ(lon, lat);
    o.position.set(x, 0.3, z);
    scene.add(o);
    addLabel('ny', o, label, null, `shield ${kind.toLowerCase()}`, 'center');
  }

  const pickables = [];
  // Red teardrop map markers, like the poster.
  const red = mat('#e0322b', { roughness: 0.35, emissive: '#e0322b', emissiveIntensity: 0.15 });
  const ballGeo = new THREE.SphereGeometry(0.55, 32, 24);
  const tipGeo = new THREE.ConeGeometry(0.47, 1.25, 32, 1, true);
  tipGeo.rotateX(Math.PI);
  const dotGeo = new THREE.SphereGeometry(0.2, 16, 12);
  const white = mat('#ffffff', { roughness: 0.4 });
  const pins = clinics.map((c, i) => {
    const [x, z] = nyXZ(c.lon, c.lat);
    const pin = new THREE.Group();
    pin.position.set(x, 0.25, z);
    const ball = new THREE.Mesh(ballGeo, red);
    ball.position.y = 1.55;
    const tip = new THREE.Mesh(tipGeo, red);
    tip.position.y = 0.85;
    const dot = new THREE.Mesh(dotGeo, white);
    dot.position.set(0, 1.6, 0.42);
    for (const m of [ball, tip]) m.castShadow = true;
    pin.add(ball, tip, dot);
    pin.userData.onPick = () => openClinic(i);
    pickables.push(pin);
    scene.add(pin);
    c.label = addLabel('ny', ball, `<b>${c.name}</b><small>${c.address}</small>`, () => openClinic(i), 'clinic', 'right', c.tagDy || 0);
    return pin;
  });

  const home = () => {
    const pts = clinics.map((c) => nyXZ(c.lon, c.lat));
    const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
    const cz = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    return [new THREE.Vector3(cx, 38, cz + 30), new THREE.Vector3(cx, 0, cz)];
  };
  function listPanel() {
    pins.forEach((p) => p.scale.setScalar(1));
    showPanel(`
      <p class="big16">${clinics.length}</p>
      <h2>Clinics Across New York</h2>
      <p class="lead">One Mission: Healing You Closer to Home.</p>
      <p>Patients come to one of our clinics for physical therapy. The <b>patient care coordinator (PCC)</b> at the front desk greets them, handles the intake form and the first visit, and keeps the clinic in sync with the Egypt back office.</p>
      <p class="muted">Click a pin or a clinic below. Drag to move around, scroll to zoom.</p>
      <ol class="clinics">${clinics.map((c, i) => `<li><button data-i="${i}"><b>${c.name}</b><small>${c.address}</small></button></li>`).join('')}</ol>`);
    panel.querySelectorAll('[data-i]').forEach((b) => b.addEventListener('click', () => openClinic(+b.dataset.i)));
  }
  async function openClinic(i) {
    const c = clinics[i];
    pins.forEach((p, j) => p.scale.setScalar(j === i ? 1.5 : 1));
    clinics.forEach((k, j) => k.label.classList.toggle('on', j === i));
    const q = encodeURIComponent(`${company.name} ${c.address}`);
    showPanel(`
      <button class="btn ghost small" id="all">&larr; All clinics</button>
      <p class="eyebrow">Clinic ${i + 1} of ${clinics.length}</p>
      <h2>${c.name}</h2>
      <p class="lead">${c.address}</p>
      ${c.photos
        ? `<figure class="gallery">
            <img id="hero" src="${PHOTO_HOST + c.photos[0]}" alt="${c.name} clinic">
            ${c.photos.length > 1 ? `<div class="thumbs">${c.photos.map((ph, j) => `<button data-src="${PHOTO_HOST + ph}" class="${j ? '' : 'on'}" aria-label="Photo ${j + 1}"><img src="${PHOTO_HOST + ph}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}
            <figcaption>Photos: handsofhopeny.com</figcaption>
          </figure>`
        : `<div class="row"><a class="btn" href="https://www.google.com/maps/search/?api=1&query=${q}" target="_blank" rel="noopener">See it on Google Maps</a></div>
           <p class="muted">We don't have photos of this clinic yet; Google Maps has Street View of the front door.</p>`}`);
    panel.querySelectorAll('.thumbs button').forEach((b) =>
      b.addEventListener('click', () => {
        $('#hero').src = b.dataset.src;
        panel.querySelectorAll('.thumbs button').forEach((x) => x.classList.toggle('on', x === b));
      }));
    $('#all').addEventListener('click', () => {
      clinics.forEach((k) => k.label.classList.remove('on'));
      listPanel();
      const [p, t] = home();
      flyTo(p, t);
    });
    const [x, z] = nyXZ(c.lon, c.lat);
    await flyTo(new THREE.Vector3(x, 14, z + 13), new THREE.Vector3(x, 0, z), 1200);
  }
  return {
    scene,
    pickables,
    enter() {
      crumbs(['World', 'globe'], ['Egypt office', 'egypt'], ['New York clinics']);
      $('#tourbar').hidden = true;
      const [p, t] = home();
      jumpTo(p.clone().add(new THREE.Vector3(0, 60, 40)), t);
      flyTo(p, t, 1600);
      Object.assign(controls, { enablePan: true, minDistance: 6, maxDistance: 160, autoRotate: false, maxPolarAngle: Math.PI / 2.3, minPolarAngle: 0 });
      listPanel();
      hint('');
    },
    onHover(o) {
      clinics.forEach((c, j) => c.label.classList.toggle('hover', o === pickables[j]));
    },
  };
}

// ---------- view switching ----------
// Only the globe is built at startup; the street and the NY map are built the first time they are opened.
const views = { globe: buildGlobe(), egypt: null, ny: null };
const loadNY = () => Promise.all([import('./data/nyc-boroughs.json'), import('./data/nyc-highways.json'), import('./data/nyc-neighbors.json')])
  .then(([b, h, n]) => buildNY({ nycBoroughs: b.default, nycHighways: h.default, neighbors: n.default }));
let current = null;
let switching = false;
async function go(name) {
  if (switching || (views[name] && views[name] === current)) return;
  switching = true;
  const fade = $('#fade');
  if (current) {
    fade.classList.add('on');
    await new Promise((r) => setTimeout(r, reduceMotion ? 0 : 450));
  }
  if (!views[name]) {
    hint(name === 'ny' ? 'Loading the New York map…' : 'Building the street…');
    await new Promise((r) => setTimeout(r, 30)); // let the hint paint before the heavy build
    try {
      views[name] = name === 'ny' ? await loadNY() : buildStreet();
    } catch {
      hint('Could not load this part of the tour. Check the connection and try again.');
      fade.classList.remove('on');
      switching = false;
      return;
    }
  }
  tween?.done();
  tween = null;
  current = views[name];
  current.key = name;
  document.body.dataset.view = name;
  resize();
  renderer.toneMapping = THREE.NoToneMapping;
  current.enter();
  fade.classList.remove('on');
  switching = false;
}
$('#home').addEventListener('click', () => go('globe'));

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const t = clock.getElapsedTime();
  if (tween) {
    const k = Math.min(1, (performance.now() - tween.t0) / tween.ms);
    const e = ease(k);
    camera.position.lerpVectors(tween.p0, tween.p1, e);
    look.lerpVectors(tween.l0, tween.l1, e);
    camera.lookAt(look);
    if (k === 1) {
      const done = tween.done;
      tween = null;
      controls.target.copy(look);
      controls.enabled = current !== views.egypt;
      done();
    }
  } else if (controls.enabled) {
    controls.update();
    look.copy(controls.target);
  }
  current.update?.(t);
  if (current.render) current.render();
  else renderer.render(current.scene, camera);
  updateLabels();
});
go('globe');
$('#loading').remove();
