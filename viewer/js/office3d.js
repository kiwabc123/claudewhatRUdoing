// The 3D office (Three.js). Loaded as its own module script, so if Three.js can't be
// downloaded only this fails and the 2D rooms stay. It reads the page's state through
// window.officeState() and gets moves, cards, counts and files through window.view3d.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';

const state = window.officeState();
const host = document.getElementById('office3d');
const ROOM = 4, GAP = 1.2, F = 0.15, ACCENT = '#d97757', BODY_Y = 0.52;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
// The scene is only redrawn every frame while something moves; idle, about 4 times a second
// (enough for the blinking lights and the TV). Anything that changes the picture sets this.
let wake = true;

// ---------- renderer, camera, lights ----------
const renderer = new THREE.WebGLRenderer({ antialias:true, alpha:true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));   // sharper costs a lot of GPU for little gain
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
host.prepend(renderer.domElement);
const labels = new CSS2DRenderer();
labels.domElement.className = 'labels';
host.appendChild(labels.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 300);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.enablePan = false;
controls.minPolarAngle = 0.25;
controls.maxPolarAngle = Math.PI * 0.42;

const sky = new THREE.HemisphereLight(0xffffff, 0x9a8f80, 1.8);
scene.add(sky);
const sun = new THREE.DirectionalLight(0xffffff, 2.4);
sun.position.set(-10, 22, 12);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left:-16, right:16, top:16, bottom:-16, near:1, far:70 });
scene.add(sun);

// ---------- tiny modelling helpers (y = bottom for box/cyl, centre for sphere) ----------
const mats = {};
const mat = (color, extra) => mats[color + JSON.stringify(extra || {})] ||=
  new THREE.MeshStandardMaterial({ color, roughness:0.8, ...extra });
function add(mesh, x, y, z, parent) {
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
const box = (w, h, d, c, x, y, z, g, m) => add(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m || mat(c)), x, y + h / 2, z, g);
const cyl = (r, h, c, x, y, z, g, rb = r) => add(new THREE.Mesh(new THREE.CylinderGeometry(r, rb, h, 24), mat(c)), x, y + h / 2, z, g);
const ball = (r, c, x, y, z, g) => add(new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), mat(c)), x, y, z, g);
const glow = (c, i = 0.8) => new THREE.MeshStandardMaterial({ color:'#111', emissive:c, emissiveIntensity:i });
const leds = [];
let tv = null;   // lounge TV screen, animated in tick()
// props that show what's happening (see activity() and tick())
let bell = null, laptop = null, statusFill = null;
const magnifier = [], phone = [], notes = [], smoke = [];

// ---------- furniture for each room (props sit in the back-left corner) ----------
const PROPS = {
  desk(g) {
    box(2.4, 0.9, 0.7, '#b5835a', -0.3, F, -0.8, g);
    box(2.6, 0.08, 0.9, '#7d5236', -0.3, F + 0.9, -0.8, g);
    cyl(0.16, 0.03, '#c9a227', 0.4, F + 0.98, -0.8, g);
    bell = ball(0.1, '#e0b93a', 0.4, F + 1.03, -0.8, g);   // rings when a request comes in
    bell.userData.y = bell.position.y;
    box(0.45, 0.03, 0.3, '#fffdf6', -0.8, F + 0.98, -0.8, g);
  },
  search(g) {
    box(1.8, 0.75, 1, '#9c7b5b', -0.4, F, -1.1, g);
    for (let i = 0; i < 3; i++) box(0.5, 0.02, 0.65, '#fffdf6', -0.9 + i * 0.06, F + 0.75 + i * 0.02, -1.1, g);
    cyl(0.04, 0.2, '#7a4a2a', 0.15, F + 0.75, -1.1, g);
    // the magnifying glass spins while searching
    magnifier.push(add(new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.05, 12, 32), mat('#3a3a3a')), 0.15, F + 1.28, -1.1, g));
    magnifier.push(add(new THREE.Mesh(new THREE.CircleGeometry(0.28, 32), mat('#bfe3ff', { transparent:true, opacity:0.45, side:THREE.DoubleSide })), 0.15, F + 1.28, -1.1, g));
    box(0.7, 1.1, 0.6, '#8b95a5', -1.4, F, 0.6, g);
  },
  terminal(g) {
    for (const x of [-1.35, -0.4, 0.55]) {
      box(0.8, 1.9, 0.8, '#2d3038', x, F, -1.45, g);
      for (let i = 0; i < 8; i++) {
        const y = F + 0.2 + i * 0.2;
        box(0.4, 0.08, 0.01, '#454a57', x + 0.12, y, -1.045, g);
        const led = box(0.05, 0.04, 0.01, '', x - 0.25, y + 0.02, -1.045, g, glow('#2ecc71', 1.2));
        led.userData.p = Math.random() * 6;
        leds.push(led);
      }
    }
    // a status strip on the middle rack: sweeps while a command runs, green when it worked, red when it failed
    box(0.7, 0.16, 0.02, '#111', -0.4, F + 1.7, -1.04, g);
    statusFill = box(0.66, 0.11, 0.02, '', -0.4, F + 1.725, -1.025, g, glow('#f0a020', 0));
    // smoke from the racks when a command fails
    for (let i = 0; i < 6; i++) {
      const puff = ball(1, '#8a8a8a', -0.4 + (i - 2.5) * 0.25, F + 2, -1.45, g);
      puff.material = new THREE.MeshStandardMaterial({ color:'#8a8a8a', transparent:true, opacity:0, depthWrite:false });
      puff.castShadow = false;
      puff.visible = false;
      smoke.push(puff);
    }
  },
  web(g) {
    cyl(0.65, 0.05, '#fdfdfd', -0.5, F + 0.72, -0.9, g);
    cyl(0.06, 0.72, '#555', -0.5, F, -0.9, g);
    cyl(0.3, 0.03, '#555', -0.5, F, -0.9, g);
    box(0.6, 0.03, 0.4, '#bbb', -0.6, F + 0.77, -0.85, g);
    const lid = laptop = box(0.6, 0.4, 0.02, '', -0.6, F + 0.79, -1.06, g, glow('#7fb3ff', 0.6));   // flickers while a page loads
    lid.rotation.x = -0.25;
    cyl(0.07, 0.14, '#fff', -0.05, F + 0.77, -0.7, g);
    cyl(0.06, 0.01, '#5b3a1e', -0.05, F + 0.91, -0.7, g);
    cyl(0.25, 0.06, '#c0392b', -0.5, F + 0.45, 0.1, g);
    cyl(0.04, 0.45, '#555', -0.5, F, 0.1, g);
  },
  meeting(g) {
    box(2.2, 0.06, 1.2, '#a07850', -0.3, F + 0.7, -0.5, g);
    for (const x of [-1.2, 0.6]) box(0.08, 0.7, 1, '#6d4c33', x, F, -0.5, g);
    for (const x of [-0.9, 0.3]) for (const z of [-1.3, 0.35]) box(0.45, 0.45, 0.45, '#4a6fa5', x, F, z, g);
    box(2, 1, 0.05, '#ffffff', -0.3, F + 0.4, -1.9, g);
    [['#f7d154', -0.9, 1.0], ['#f39c9c', -0.55, 0.75], ['#9cd3f3', 0.1, 0.95], ['#b8e994', 0.4, 0.7]]
      .forEach(([c, x, y]) => notes.push(box(0.22, 0.22, 0.01, c, x, F + y, -1.87, g)));   // pulse while planning
    // the merged Helpers station also covers asking you and connectors: a desk phone, which rings
    // while Claude is waiting for your answer
    phone.push(box(0.34, 0.1, 0.24, '#c0392b', 0.45, F + 0.76, -0.55, g));
    phone.push(box(0.36, 0.06, 0.08, '#8e2a20', 0.45, F + 0.86, -0.6, g));
    for (const p of phone) p.userData.x = p.position.x;
  },
  lounge(g) {
    // a two-seater: Claude on the left seat, Codex on the right (see SPOT and SPOT_BY)
    const c = '#5b7fa6';
    box(2.8, 0.4, 0.9, c, -0.4, F, -1.4, g);                             // seat
    box(2.8, 0.55, 0.25, c, -0.4, F + 0.4, -1.72, g);                    // back
    for (const x of [-1.675, 0.875]) box(0.25, 0.3, 0.9, c, x, F + 0.4, -1.4, g);   // arms
    box(0.04, 0.12, 0.7, '#4d6d90', -0.4, F + 0.4, -1.3, g);             // seam between the cushions
    box(1.2, 0.4, 0.55, '#7d5236', -0.3, F, -0.15, g);
    cyl(0.07, 0.13, '#fff', -0.05, F + 0.4, -0.15, g);
    cyl(0.22, 0.4, '#b5653d', 1.5, F, -1.5, g, 0.17);
    add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.45, 1), mat('#4f8a4b', { flatShading:true })), 1.5, F + 0.85, -1.5, g);
    // TV on the left wall above a low media console, screen facing into the room
    box(0.4, 0.35, 1.3, '#6b4630', -1.65, F, 0.55, g);                   // media console
    box(0.41, 0.02, 1.2, '#4a3020', -1.645, F + 0.16, 0.55, g);          // shelf line on its front
    box(0.18, 0.06, 0.3, '#222', -1.62, F + 0.35, 0.15, g);              // game console
    box(0.1, 0.08, 0.7, '#2a2a2a', -1.6, F + 0.35, 0.65, g);             // soundbar
    box(0.06, 0.64, 1.1, '#1b1b1b', -1.81, F + 0.55, 0.55, g);           // TV frame
    tv = box(0.01, 0.56, 1.02, '', -1.775, F + 0.59, 0.55, g, glow('#3b6fb6', 0.15));   // screen
  },
};

// ---------- floor plan ----------
// Six stations in a U round the code city, joined by one walkway (the ring). Stations are the
// old 4×4 rooms; the city in the middle has one block per file the agents read or changed.
const RING = { L:-5.1, R:5.1, B:-3.1, F:3.9 };      // the walkway: its left, right, back and front lines
const STATIONS = {                                    // centre, and which walkway line the door opens onto
  search:   { x:-6.9, z:-5.3, side:'B' },
  meeting:  { x:-2.3, z:-5.3, side:'B' },
  web:      { x: 2.3, z:-5.3, side:'B' },
  terminal: { x: 6.9, z:-5.3, side:'B' },
  desk:     { x:-7.4, z: 0.4, side:'L' },
  lounge:   { x: 7.4, z: 0.4, side:'R', mirror:true },   // mirrored, so it opens towards the city
};
const FLOOR_W = 19.4, FLOOR_D = 12.2, CZ = -1.5;      // the whole floor, and its centre's z
// Local clock keyframes. Interpolate colours in Three's linear colour space.
const lightingFrames = {
  day:    [0xffffff, 1.8, 0xffffff, 2.4, 0, 0],
  morning:[0xffeee1, 1.6, 0xffce93, 2.1, 1, 0.1],
  sunset: [0xe2ccff, 1.2, 0xff9552, 2.1, 3, 0.35],
  night:  [0x91b6ff, 0.95, 0x879fff, 0.65, 9, 0.85],
  late:   [0x799df0, 0.72, 0x849cff, 0.4, 6, 1],
};
const lightingTimes = [[0,'late'],[5.5,'late'],[6,'morning'],[7,'morning'],[9,'day'],
  [17,'day'],[17.5,'sunset'],[18,'night'],[21.5,'night'],[22,'late'],[24,'late']];
function lightingAt(mode, date) {
  if (mode !== 'auto') return [lightingFrames[mode], lightingFrames[mode], 0];
  const hour = date.getHours() + date.getMinutes()/60 + date.getSeconds()/3600;
  const next = lightingTimes.findIndex(([time]) => time > hour);
  const [start, from] = lightingTimes[next-1], [end, to] = lightingTimes[next];
  const t = (hour - start)/(end - start);
  return [lightingFrames[from], lightingFrames[to], t*t*(3-2*t)];
}
const lamps = ['desk','lounge','web'].map(id => {
  const light = new THREE.PointLight(0xffbc70, 0, 5);
  const {x,z} = STATIONS[id];
  light.position.set(x, 2.1, z - 0.65);
  scene.add(light);
  return light;
});
let screenBoost = 0;
function updateLighting() {
  const [a,b,t] = lightingAt(lighting.value, new Date());
  const mix = i => THREE.MathUtils.lerp(a[i], b[i], t);
  sky.color.setHex(a[0]).lerp(new THREE.Color(b[0]), t);
  sky.intensity = mix(1);
  sun.color.setHex(a[2]).lerp(new THREE.Color(b[2]), t);
  sun.intensity = mix(3);
  for (const lamp of lamps) lamp.intensity = mix(4);
  screenBoost = mix(5);
  host.style.backgroundColor = screenBoost ? 'rgba(9,18,42,' + screenBoost + ')' : '';
  wake = true;
}

// where Claude stands in each station (lounge: on the sofa's left seat), in the station's own coordinates
const SPOT = { lounge:[-0.95, 0.38, -1.25], default:[1.1, 0, 0.6] };

// ---------- build the stations ----------
const FLOOR = { desk:'#f3d9c4', search:'#d9e4f2', terminal:'#d9d9e3', web:'#f2e3c9', meeting:'#e6d9ef', lounge:'#f0e6d6' };
const base = add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat('#cfc7b8')), 0, -0.15, CZ, scene);
base.scale.set(FLOOR_W, 0.3, FLOOR_D);
const groups = {}, floors = {}, tags = {};
for (const r of state.rooms) {
  const st = STATIONS[r.id];
  if (!st) continue;                                   // reading and editing happen in the city
  const g = new THREE.Group();
  g.position.set(st.x, 0, st.z);
  if (st.mirror) g.scale.x = -1;
  floors[r.id] = box(ROOM, F, ROOM, '', 0, 0, 0, g,
    new THREE.MeshStandardMaterial({ color:FLOOR[r.id] || '#eee', roughness:0.9 }));
  box(ROOM, 1.3, 0.12, '#fbfaf7', 0, F, -ROOM / 2 + 0.06, g);
  box(0.12, 1.3, ROOM, '#fbfaf7', -ROOM / 2 + 0.06, F, 0, g);
  PROPS[r.id]?.(g);
  const el = document.createElement('div');
  el.className = 'label3d';
  el.innerHTML = `${r.icon} ${r.name} <span class="n"></span>`;
  const tag = new CSS2DObject(el);
  tag.position.set(0.3, 0.3, ROOM / 2 - 0.35);
  g.add(tag);
  tags[r.id] = el;
  groups[r.id] = g;
  scene.add(g);
}
const ids = Object.keys(groups);
// the walkway, raised to floor height so walking on it looks right
const PATH = '#d6cfc1';
box(14.4, F, 0.5, PATH, 0, 0, RING.B, scene);
box(RING.R - RING.L + 0.5, F, 0.5, PATH, 0, 0, RING.F, scene);
for (const x of [RING.L, RING.R]) box(0.5, F, RING.F - RING.B, PATH, x, 0, (RING.B + RING.F) / 2, scene);

// ---------- the code city: districts (folders) of blocks (files) ----------
// Two rows of districts, each with a street in front; a character reading or editing a file
// stands on the street in front of its block. Districts come from the project's own folders:
// the biggest folder is split into its subfolders until there are 8. A district's width follows
// how many files it holds, and blocks shrink to fit. Only the MAX_BLOCKS most recently touched
// files get a block; older ones are counted in their district's "+N".
const CITY = { x0:-4.4, x1:4.4, z0:-2.4, z1:3.2 };
const LOT_Z = [-1.4, 1.4], STREET_Z = [0.0, 2.8], LOT_D = 2.0, LOT_GAP = 0.2, MAX_LOTS = 8, MAX_BLOCKS = 160;
const MAX_H = 1.0, FADE = 15 * 60;                      // tallest block; seconds a touch takes to fade
const city = new THREE.Group();
scene.add(city);
box(CITY.x1 - CITY.x0, F, CITY.z1 - CITY.z0, '#e2dccf', (CITY.x0 + CITY.x1) / 2, 0, (CITY.z0 + CITY.z1) / 2, city);
for (const z of STREET_Z) box(CITY.x1 - CITY.x0, 0.01, 0.55, '#cfc7b8', (CITY.x0 + CITY.x1) / 2, F, z, city);
const signEl = document.createElement('div');
signEl.className = 'label3d';
const sign = new CSS2DObject(signEl);
sign.position.set(0, F + 0.05, CITY.z1 + 0.2);
city.add(sign);
const cityCounts = { library:0, coding:0 };
function updateSign() {
  signEl.innerHTML = `📚 Reading <span class="n">${cityCounts.library ? '· ' + cityCounts.library : ''}</span>` +
                     ` &nbsp;💻 Editing <span class="n">${cityCounts.coding ? '· ' + cityCounts.coding : ''}</span>`;
}
updateSign();

const known = new Map();                 // key -> the page's file record (updated in place by files.js)
let lots = [], blocks = new Map(), extraOf = new Map(), cityDirty = false;
const blockGeo = new THREE.BoxGeometry(1, 1, 1);
const capMats = {};
const capMat = c => capMats[c] ||= new THREE.MeshStandardMaterial({ color:c, roughness:0.5 });
const bandMat = new THREE.MeshStandardMaterial({ color:'#7fa6e0', roughness:0.6 });

// Split folders into at most MAX_LOTS districts, from the folder all files share downwards.
function districts(list) {
  const segs = list.map(f => f.folder.split('/').filter(Boolean));
  let common = segs[0] ? segs[0].length : 0;
  for (const s of segs) {
    let i = 0;
    while (i < common && i < s.length && s[i] === segs[0][i]) i++;
    common = i;
  }
  // a group: files under one folder path (depth = how many folders below the common one it names)
  const make = (path, items) => ({ path, items });
  let groups = [make([], list.map((f, i) => ({ f, s:segs[i].slice(common) })))];
  const splitOf = g => {
    const by = new Map();
    for (const it of g.items) {
      const k = it.s.length > g.path.length ? it.s[g.path.length] : '';   // '' = files right in this folder
      if (!by.has(k)) by.set(k, []);
      by.get(k).push(it);
    }
    return [...by].map(([k, items]) => make(k ? [...g.path, k] : g.path, items));
  };
  // Keep splitting the biggest folder into its subfolders; past MAX_LOTS districts the smallest
  // share one "other folders" district. Keep whichever step left the biggest district smallest.
  const bySize = gs => [...gs].sort((p, q) => q.items.length - p.items.length);
  const collapse = gs => gs.length <= MAX_LOTS ? gs : (s => [...s.slice(0, MAX_LOTS - 1),
    { path:null, items:s.slice(MAX_LOTS - 1).flatMap(g => g.items) }])(bySize(gs));
  const worst = gs => Math.max(...gs.map(g => g.items.length));
  const splittable = g => { const parts = splitOf(g); return parts.length > 1 || parts[0].path.length > g.path.length; };
  let best = groups, bestScore = worst(groups);
  for (let step = 0; step < 40; step++) {
    const g = bySize(groups).find(splittable);
    if (!g) break;
    groups = groups.filter(x => x !== g).concat(splitOf(g));
    const c = collapse(groups), score = worst(c);
    if (score < bestScore) { best = c; bestScore = score; }
  }
  groups = best;
  const root = (segs[0] || []).slice(0, common).pop();      // the shared folder's own name
  return groups.map(g => ({
    name: g.path === null ? 'other folders' : g.path.length ? g.path.slice(-2).join('/') + '/' : (root ? root + '/' : 'project root'),
    files: g.items.map(it => it.f),
  }));
}

function disposeCity() {
  for (const b of blocks.values()) { city.remove(b.mesh); b.mesh.material.dispose(); }
  for (const lot of lots) { city.remove(lot.label); city.remove(lot.plate); }
  blocks = new Map(); extraOf = new Map(); lots = [];
}
// Lay the city out again from scratch (when a new file appears; batched to once a frame)
function rebuildCity() {
  cityDirty = false;
  disposeCity();
  const all = [...known.values()];
  if (!all.length) return;
  const shown = new Set([...all].sort((p, q) => (q.ts || 0) - (p.ts || 0)).slice(0, MAX_BLOCKS));
  const ds = districts(all);
  // two rows, balanced by file count; biggest districts placed first
  const rows = [[], []], tot = [0, 0];
  for (const d of [...ds].sort((p, q) => q.files.length - p.files.length)) {
    const r = tot[0] <= tot[1] ? 0 : 1;
    rows[r].push(d); tot[r] += d.files.length;
  }
  const W = CITY.x1 - CITY.x0 - 0.4;
  rows.forEach((row, r) => {
    if (!row.length) return;
    const free = W - LOT_GAP * (row.length - 1), minW = 1.0;
    // width follows file count, but every district gets at least minW
    const shares = row.map(d => Math.max(1, d.files.filter(f => shown.has(f)).length));
    const sum = shares.reduce((s, n) => s + n, 0);
    let widths = shares.map(n => Math.max(minW, free * n / sum));
    const k = free / widths.reduce((s, w) => s + w, 0);
    widths = widths.map(w => w * k);
    let x = CITY.x0 + 0.2;
    row.forEach((d, i) => {
      const w = widths[i], cx = x + w / 2, cz = LOT_Z[r];
      x += w + LOT_GAP;
      const lot = { x:cx, row:r, name:d.name, extra:0 };
      lot.plate = box(w, 0.04, LOT_D, '#f1ede4', cx, F, cz, city);
      lot.el = document.createElement('div');
      lot.el.className = 'label3d district';
      lot.label = new CSS2DObject(lot.el);
      lot.label.position.set(cx, F + 0.05, cz + LOT_D / 2 + 0.05);
      city.add(lot.label);
      lots.push(lot);
      // blocks on a square grid that fits all of this district's shown files, front row first
      const mine = d.files.filter(f => shown.has(f)), n = mine.length;
      for (const f of d.files) if (!shown.has(f)) { extraOf.set(f.key, lot); lot.extra++; }
      lot.el.textContent = lot.name + (lot.extra ? ` +${lot.extra}` : '');
      if (!n) return;
      let cell = Math.min(0.5, Math.sqrt((w - 0.1) * (LOT_D - 0.1) / n));
      while (Math.floor((w - 0.1) / cell) * Math.floor((LOT_D - 0.1) / cell) < n) cell *= 0.95;
      const cols = Math.max(1, Math.floor((w - 0.1) / cell));
      mine.forEach((f, j) => {
        const c = j % cols, rr = Math.floor(j / cols), inRow = Math.min(cols, n - rr * cols);
        const bx = cx + (c - (inRow - 1) / 2) * cell, bz = cz + LOT_D / 2 - 0.05 - cell / 2 - rr * cell;
        const mesh = add(new THREE.Mesh(blockGeo, new THREE.MeshStandardMaterial({ color:'#d9dee6', roughness:0.6 })),
                         bx, 0, bz, city);
        mesh.userData.key = f.key;
        // a roof square in the colour of whoever last edited it, and a band at the base if it was also read
        const cap = new THREE.Mesh(blockGeo, capMat('#000'));
        const band = new THREE.Mesh(blockGeo, bandMat);
        mesh.add(cap, band);
        blocks.set(f.key, { mesh, cap, band, f, x:bx, row:r, size:cell * 0.78 });
      });
    });
  });
  styleCity();
  // characters standing at a block walk over to where it is now
  for (const ch of allChars()) {
    if (ch.where.street == null) continue;
    const to = cityTarget(ch.a, ch.where.fileKey);
    ch.where = to;
    const pos = ch.group.position;
    if (pos.distanceTo(to.pos) > 0.01) {
      const pts = [pos.clone(), to.pos], lens = [pts[0].distanceTo(pts[1])];
      ch.walk = { pts, lens, total:lens[0], dur:Math.min(lens[0] / SPEED, 0.8) * 1000, t0:performance.now(), endYaw:to.yaw };
    }
  }
}

// Height: relative to the busiest file here. Colour: amber for changes, blue for reads,
// fading to neutral over FADE seconds since the file was last touched.
const NEUTRAL = new THREE.Color('#c9c9c6'), EDIT = new THREE.Color('#ee8a0a'), READ = new THREE.Color('#5b8fe0');
const busy = f => f.lines + 2 * f.edits;
const hotLabels = [];                                   // the 3 most recently touched files, named
function styleCity() {
  wake = true;
  let max = 1;
  for (const b of blocks.values()) if (b.f.edits) max = Math.max(max, busy(b.f));
  const now = Date.now() / 1000;
  for (const b of blocks.values()) {
    const f = b.f, s = b.size, m = b.mesh.material;
    const h = f.deleted ? 0.05 : f.edits ? 0.22 + (MAX_H - 0.22) * Math.log1p(busy(f)) / Math.log1p(max) : 0.12;
    b.mesh.scale.set(s, h, s);
    b.mesh.position.y = F + 0.04 + h / 2;
    const fresh = Math.max(0, 1 - (now - (f.ts || 0)) / FADE);
    m.color.copy(NEUTRAL).lerp(f.edits ? EDIT : READ, 0.12 + 0.88 * fresh);
    m.transparent = f.deleted;
    m.opacity = f.deleted ? 0.35 : 1;
    // children are scaled with the block, so their sizes are given as fractions of it
    b.cap.visible = !!f.edits && !f.deleted;
    if (b.cap.visible) {
      b.cap.material = capMat((state.agents[f.agent] || state.agents.claude).color);
      const ch = Math.min(0.5, 0.05 / h);
      b.cap.scale.set(0.45, ch, 0.45);                  // a small square on the roof, so amber stays the main colour
      b.cap.position.y = 0.5 + ch / 2;
    }
    b.band.visible = !!f.edits && f.reads > 0 && !f.deleted;
    if (b.band.visible) {
      const bh = Math.min(0.4, 0.05 / h);
      b.band.scale.set(1.04, bh, 1.04);
      b.band.position.y = -0.5 + bh / 2;
    }
  }
  // name the 3 most recently touched files, if touched in the last FADE seconds
  const recent = [...blocks.values()].filter(b => now - (b.f.ts || 0) < FADE)
    .sort((p, q) => q.f.ts - p.f.ts).slice(0, 3);
  while (hotLabels.length < 3) {
    const el = document.createElement('div');
    el.className = 'label3d hotfile';
    const o = new CSS2DObject(el);
    scene.add(o);
    hotLabels.push({ el, o });
  }
  hotLabels.forEach((l, i) => {
    const b = recent[i];
    l.o.visible = !!b;
    if (!b) return;
    l.el.textContent = b.f.name;
    b.mesh.getWorldPosition(l.o.position);
    l.o.position.y = F + 0.04 + b.mesh.scale.y + 0.15;
  });
}
// a file was read or changed (also called for the backlog at load)
function file(f) {
  if (!known.has(f.key)) { known.set(f.key, f); cityDirty = true; return; }
  known.set(f.key, f);
  const b = blocks.get(f.key);
  if (b) { b.f = f; styleCity(); }
  else cityDirty = true;                                // an older file touched again: give it a block
}
const ensureCity = () => { if (cityDirty) rebuildCity(); };
function clearFiles() {
  wake = true;
  known.clear();
  disposeCity();
  for (const l of hotLabels) l.o.visible = false;
  for (const ch of allChars()) if (ch.where.block) ch.where = { ...ch.where, block:null };
}

// ---------- hover a block for its file; click it to show that file in the log ----------
const tip = document.createElement('div');
tip.className = 'tip3d';
tip.hidden = true;
host.appendChild(tip);
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function blockAt(ev) {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set((ev.clientX - r.left) / r.width * 2 - 1, -(ev.clientY - r.top) / r.height * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects([...blocks.values()].map(b => b.mesh), false)[0];
  return hit && blocks.get(hit.object.userData.key);
}
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' })[c]);
const agoText = t => {
  const s = Date.now() / 1000 - t;
  return s < 60 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago'
       : Math.round(s / 86400) + ' days ago';
};
function showTip(b, ev) {
  const f = b.f, r = host.getBoundingClientRect();
  const who = f.agent ? (state.agents[f.agent] || state.agents.claude).name : null;
  const parts = [];
  if (f.reads) parts.push(`read ${f.reads}×`);
  if (f.edits) parts.push(`changed ${f.edits}×` + (f.lines ? ` (${f.lines} lines)` : '') + (who ? ` by ${who}` : ''));
  if (f.created) parts.push('new file');
  if (f.deleted) parts.push('deleted');
  tip.innerHTML = `<b>${esc(f.name)}</b><span>${esc(f.folder.split('/').slice(-3).join('/') || '')}/</span>` +
                  `<span>${esc(parts.join(' · '))}</span><span>${f.ts ? 'last ' + agoText(f.ts) : ''} · click to show in the log</span>`;
  tip.hidden = false;
  const x = ev.clientX - r.left, y = ev.clientY - r.top;
  const left = Math.min(x + 14, r.width - tip.offsetWidth - 6), top = y + 16 + tip.offsetHeight > r.height ? y - tip.offsetHeight - 10 : y + 16;
  tip.style.transform = `translate(${Math.max(6, left)}px, ${Math.max(6, top)}px)`;
}
let downAt = null, hovered = null;
renderer.domElement.addEventListener('pointerdown', ev => { downAt = [ev.clientX, ev.clientY]; });
renderer.domElement.addEventListener('pointermove', ev => {
  if (ev.buttons) { tip.hidden = true; return; }        // dragging the view
  const b = blockAt(ev);
  hovered = b;
  renderer.domElement.style.cursor = b ? 'pointer' : '';
  if (b) showTip(b, ev); else tip.hidden = true;
});
renderer.domElement.addEventListener('pointerleave', () => { tip.hidden = true; hovered = null; });
renderer.domElement.addEventListener('pointerup', ev => {
  if (!downAt || Math.hypot(ev.clientX - downAt[0], ev.clientY - downAt[1]) > 5) return;   // a drag, not a click
  const b = blockAt(ev), search = document.getElementById('search');
  if (!b || !search) return;
  search.value = b.f.name;
  search.dispatchEvent(new Event('input', { bubbles:true }));
  search.scrollIntoView({ behavior:reduceMotion ? 'auto' : 'smooth', block:'center' });
});

// ---------- a small key in the corner of the 3D box ----------
const key3d = document.createElement('div');
key3d.className = 'key3d';
key3d.innerHTML =
  '<span><i class="k-short"></i><i class="k-tall"></i>more changes</span>' +
  '<span><i class="k-edit"></i>changed lately</span><span><i class="k-read"></i>read lately</span>' +
  '<span><i class="k-old"></i>not lately</span>' +
  `<span><i class="k-cap" style="--c:${state.agents.claude.color}"></i>Claude</span>` +
  `<span><i class="k-cap" style="--c:${state.agents.codex.color}"></i>Codex</span>`;
host.appendChild(key3d);
const css = document.createElement('style');
css.textContent = `
  #office3d .label3d.district { font-size:12px; opacity:.92; }
  #office3d .label3d.hotfile { font-size:12px; font-weight:600; color:#7a4a08; background:#fff4dc; border-color:#e9a23b; }
  #office3d .tip3d { position:absolute; left:0; top:0; z-index:1001; pointer-events:none; display:flex; flex-direction:column;
    gap:2px; max-width:300px; padding:8px 10px; border-radius:8px; font-size:12px; line-height:1.35;
    background:var(--panel, #262624); color:var(--text, #eee); border:1px solid var(--line, #444);
    box-shadow:0 6px 20px rgba(0,0,0,.35); }
  #office3d .tip3d b { font-size:13px; word-break:break-all; }
  #office3d .tip3d span { color:var(--muted, #aaa); }
  #office3d .key3d { position:absolute; left:10px; bottom:10px; z-index:2; display:flex; flex-wrap:wrap; gap:4px 12px;
    max-width:calc(100% - 20px); padding:6px 10px; border-radius:8px; font-size:12px; pointer-events:none;
    background:rgba(32,32,30,.82); color:#ddd; }
  #office3d .key3d span { display:inline-flex; align-items:flex-end; gap:5px; white-space:nowrap; }
  #office3d .key3d i { display:inline-block; width:9px; border-radius:1px; }
  #office3d .key3d .k-short { height:6px; background:#c9b28a; } #office3d .key3d .k-tall { height:14px; background:#c9b28a; margin-left:-2px; }
  #office3d .key3d .k-edit { height:11px; background:#ee8a0a; } #office3d .key3d .k-read { height:6px; background:#5b8fe0; }
  #office3d .key3d .k-old { height:11px; background:#c9c9c6; }
  #office3d .key3d .k-cap { height:9px; width:9px; border-radius:2px; background:var(--c); }
`;
document.head.appendChild(css);


// ---------- the characters: Claude, and Codex once its first event arrives ----------
// Keep the capsule with eyes until the agent's own mesh is ready.
const mascots = {};
const chars = {};
// Project the artwork in the original Codex STL coordinates, before scaling.
function codexMaterial(geo) {
  const pos = geo.attributes.position;
  const uv = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, 0.5 + pos.getX(i) / 104, 0.5 + pos.getY(i) / 104);
  }
  // Keep the reverse side and limbs solid blue.
  for (let i = 0; i < pos.count; i += 3) {
    if (Math.max(pos.getZ(i), pos.getZ(i+1), pos.getZ(i+2)) < 10) {
      for (let j = i; j < i + 3; j++) uv.setXY(j, 0, 0);
    }
  }
  geo.setAttribute('uv', uv);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#4979ef';
  ctx.fillRect(0, 0, 1024, 1024);
  ctx.translate(512, 512);
  ctx.scale(1024 / 104, 1024 / 104);
  ctx.fillStyle = '#14204b';
  ctx.beginPath();
  ctx.roundRect(-21.7, -23, 43.4, 31.5, 7);
  ctx.fill();
  function promptMark(x, y, scale, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-13, -6);
    ctx.lineTo(-6, 0);
    ctx.lineTo(-13, 6);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fillRect(4, 2.8, 10, 2.5);
    ctx.restore();
  }
  promptMark(0, -7, 1, '#94f5ff');
  promptMark(0, 26, 0.56, '#f6f8ff');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    map, roughness:0.72, emissive:0xffffff, emissiveMap:map, emissiveIntensity:0.28
  });
}
function useMascot(ch) {
  const mascot = mascots[ch.a];
  if (!mascot) return;
  const m = add(new THREE.Mesh(mascot.geo, mascot.material || mat(ch.color, { roughness:0.55, vertexColors:true })), 0, 0, 0, ch.group);
  ch.group.remove(ch.body);
  ch.body = m;
  ch.bodyY = 0;
  ch.bubble.position.y = mascot.top + 0.45;
}
function char(a) {
  if (chars[a]) return chars[a];
  const color = (state.agents[a] || state.agents.claude).color, group = new THREE.Group();
  const body = add(new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.4, 8, 20), mat(color, { roughness:0.5 })), 0, BODY_Y, 0, group);
  for (const x of [-0.12, 0.12]) ball(0.05, '#1f1e1d', x, 0.3, 0.29, body);
  // the activity card hangs from this point above the head (placed each frame in placeCard)
  const cardEl = document.createElement('div');
  cardEl.className = 'card3d';
  host.appendChild(cardEl);
  const bubble = new THREE.Object3D();
  bubble.position.set(0, 1.55, 0);
  group.add(bubble);
  scene.add(group);
  const where = stationTarget(a, 'lounge');
  const ch = chars[a] = { a, color, group, body, bodyY:BODY_Y, cardEl, bubble,
                          current:'lounge', where, mode:'idle', walk:null, yaw:where.yaw };
  useMascot(ch);
  group.position.copy(where.pos);
  return ch;
}
const allChars = () => Object.values(chars);
function prepareMascot(agent, geo) {
  if (agent === 'claude') {
    // Only the eyes extend beyond the face at Z = 33 in clawd.stl.
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3).fill(1);
    for (let i = 0; i < pos.count; i += 3) {
      if (Math.max(pos.getZ(i), pos.getZ(i + 1), pos.getZ(i + 2)) > 33) {
        colors.fill(0, i * 3, i * 3 + 9);
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  const material = agent === 'codex' ? codexMaterial(geo) : null;
  // the STL is already Y-up with its face on +Z, matching the scene: just centre it on the floor
  geo.computeBoundingBox();
  const bb = geo.boundingBox, size = bb.getSize(new THREE.Vector3());
  const s = 1.0 / Math.max(size.x, size.z);   // 1 unit wide: fits the 1.2-wide corridors
  geo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  geo.scale(s, s, s);
  mascots[agent] = { geo, material, top:size.y * s };
  if (chars[agent]) useMascot(chars[agent]);
}
const loader = new STLLoader();
loader.load('/clawd.stl', geo => prepareMascot('claude', geo));
loader.load('/codex.stl', geo => prepareMascot('codex', geo));

// ---------- where a character goes, and how it walks there ----------
let resetDir = false, userMoved = false, laidOut = false;
controls.target.set(0, 0, CZ);
controls.addEventListener('start', () => { userMoved = true; });
const faceFor = id => id === 'lounge' ? 0 : -1.2;
// Codex stands beside Claude so they don't overlap when they share a station
// (in the lounge: on the sofa's other seat)
const SPOT_BY = { codex:{ lounge:[0.2, 0.38, -1.25], default:[-0.05, 0, 0.85] } };
const spotOf = (a, id) => { const spots = SPOT_BY[a] || SPOT; return spots[id] || spots.default; };
// DOOR: where a station is entered; VIA: steer round the coffee table;
// SEAT_FRONT: walk along the front of the sofa to your own seat, never through the other one's
const SPEED = 4, DOOR = [1.1, 1.5], VIA = { lounge:[[0.7, -0.7]] }, SEAT_FRONT = { lounge:-0.7 };
const V = (x, z, y = F) => new THREE.Vector3(x, y, z);

// A target is where a character stands: pos and yaw, the walkway point it joins from (attach),
// and the points from there to pos (inner). City targets also know their street and block.
function stationTarget(a, id) {
  const st = STATIONS[id], g = groups[id], mx = st.mirror ? -1 : 1, s = spotOf(a, id);
  const local = (x, z, y = F) => V(x * mx, z, y).add(g.position);
  const pos = local(s[0], s[2], F + s[1]), entry = local(...DOOR);
  const inner = [entry, ...(VIA[id] || []).map(([x, z]) => local(x, z)),
                 ...(id in SEAT_FRONT ? [local(s[0], SEAT_FRONT[id])] : []), pos];
  const attach = st.side === 'B' ? { x:entry.x, z:RING.B } : { x:RING[st.side], z:entry.z };
  return { key:'station:' + id, pos, yaw:faceFor(id), inner, attach };
}
function cityTarget(a, key) {
  // the file's block; a file without a block (an older one) uses its district; else the city's middle
  ensureCity();
  const b = key && blocks.get(key), lot = key && !b && extraOf.get(key);
  const x = (b ? b.x : lot ? lot.x : 0) + (a === 'codex' ? 0.45 : 0), row = b ? b.row : lot ? lot.row : 0;
  const z = STREET_Z[row], pos = V(x, z);
  return { key:'city:' + (b || lot ? key : '') + ':' + row, pos, yaw:Math.PI, street:row, block:b || null, fileKey:key,
           inner:[pos], attach:{ x:x < 0 ? RING.L : RING.R, z } };
}
function target(a, id, key) {
  if (id === 'library' || id === 'coding') return cityTarget(a, key);
  return groups[id] ? stationTarget(a, id) : null;
}

// The walkway is a rectangle; the back line also runs past its corners to the outer stations.
// ringPath gives the corner points between two walkway points, the shorter way round.
const RW = RING.R - RING.L, RH = RING.F - RING.B, PER = 2 * (RW + RH);
const CORNERS = [[RING.L, RING.B, 0], [RING.R, RING.B, RW], [RING.R, RING.F, RW + RH], [RING.L, RING.F, 2 * RW + RH]];
function perim(p) {
  if (p.z === RING.B) return p.x - RING.L;
  if (p.x === RING.R) return RW + (p.z - RING.B);
  if (p.z === RING.F) return RW + RH + (RING.R - p.x);
  return 2 * RW + RH + (RING.F - p.z);
}
function ringPath(a, b) {
  const onRect = p => ({ x:Math.min(Math.max(p.x, RING.L), RING.R), z:p.z });
  const pa = onRect(a), pb = onRect(b), sa = perim(pa), sb = perim(pb);
  const fwd = (sb - sa + PER) % PER, dir = fwd <= PER - fwd ? 1 : -1, dist = dir > 0 ? fwd : PER - fwd;
  const pts = [V(a.x, a.z)];
  if (pa.x !== a.x) pts.push(V(pa.x, pa.z));
  CORNERS.map(([x, z, s]) => ({ x, z, d:dir > 0 ? (s - sa + PER) % PER : (sa - s + PER) % PER }))
    .filter(c => c.d > 1e-6 && c.d < dist - 1e-6).sort((p, q) => p.d - q.d)
    .forEach(c => pts.push(V(c.x, c.z)));
  pts.push(V(pb.x, pb.z));
  if (pb.x !== b.x) pts.push(V(b.x, b.z));
  return pts;
}
function route(from, to) {
  if (from.street != null && from.street === to.street) return [to.pos];   // along the same street
  return [...from.inner.slice(0, -1).reverse(), ...ringPath(from.attach, to.attach), ...to.inner];
}

function place(a, id, animate, hurry, key) {
  const to = target(a, id, key);
  if (!to) return 0;
  const ch = char(a), pos = ch.group.position;
  if (animate && !reduceMotion && to.key !== ch.where.key && pos.distanceTo(to.pos) > 0.01) {
    const pts = [pos.clone(), ...route(ch.where, to)], lens = [];
    for (let i = 1; i < pts.length; i++) lens.push(pts[i].distanceTo(pts[i - 1]));
    const total = lens.reduce((s, l) => s + l, 0);
    const dur = Math.min(total / SPEED, hurry ? 1.0 : 2.4) * 1000;   // long or hurried walks speed up
    ch.walk = { pts, lens, total, dur, t0:performance.now(), endYaw:to.yaw };
  } else {
    ch.walk = null;
    pos.copy(to.pos);
    ch.yaw = to.yaw;
  }
  ch.current = id;
  ch.where = to;
  ch.mode = id === 'lounge' ? 'idle' : 'working';
  // light up every occupied station, in the colour of whoever is there (Claude's if both are)
  const lit = {};
  for (const c of allChars()) lit[c.current] ||= c.color;
  for (const k of ids) {
    const m = floors[k].material;
    m.emissive.set(lit[k] || '#000');
    m.emissiveIntensity = lit[k] ? 0.3 : 0;
    tags[k].classList.toggle('active', !!lit[k]);
  }
  signEl.classList.toggle('active', !!(lit.library || lit.coding));
  const roomName = r => state.rooms.find(x => x.id === r).name.toLowerCase();
  host.setAttribute('aria-label', '3D office. ' +
    allChars().map(c => `${state.agents[c.a].name} is in the ${roomName(c.current)}.`).join(' '));
  return ch.walk ? ch.walk.dur : 0;
}
const card = (a, node) => { char(a).cardEl.replaceChildren(...(node ? [node] : [])); wake = true; };
// Keep each card's bottom edge just above its character's head, sliding it back inside the box
// near the edges. If it has to cover the character to fit, the pointer is hidden.
// When both characters are close together (the same station, or neighbouring blocks), their cards
// would cover each other: the second one moves beside the first, or above or below it if there's
// no room at the sides. A moved card loses its pointer; its name and colour still say whose it is.
const headPos = new THREE.Vector3();
function placeCards(w, h) {
  const m = 6, gap = 8, placed = [];
  const hits = (r, o) => r.left < o.left + o.w + gap && r.left + r.w + gap > o.left && r.top < o.top + o.h + gap && r.top + r.h + gap > o.top;
  const fits = r => r.left >= m && r.top >= m && r.left + r.w <= w - m && r.top + r.h <= h - m;
  for (const who of allChars()) {
    const cardEl = who.cardEl, c = cardEl.firstChild;
    if (!c) continue;
    who.bubble.getWorldPosition(headPos).project(camera);
    const ax = (headPos.x + 1) / 2 * w, ay = (1 - headPos.y) / 2 * h;
    const cw = c.offsetWidth, ch = c.offsetHeight;
    const want = ay - ch - 8;
    let r = { left:Math.min(Math.max(ax - cw / 2, m), Math.max(m, w - cw - m)),
              top:Math.min(Math.max(want, m), Math.max(m, h - ch - m)), w:cw, h:ch };
    let moved = false;
    const other = placed.find(o => hits(r, o));
    if (other) {
      // beside it, on the side this character stands on, then the other side
      const right = { ...r, left:other.left + other.w + gap }, left = { ...r, left:other.left - cw - gap };
      const tries = [
        ...(ax >= other.ax ? [right, left] : [left, right]),
        { ...r, top:other.top - ch - gap },                              // above it
        { ...r, top:other.top + other.h + gap },                         // below it
      ];
      const ok = tries.find(t => fits(t) && !placed.some(o => hits(t, o)));
      if (ok) { r = ok; moved = true; }
    }
    placed.push({ ...r, ax });
    cardEl.style.transform = `translate(${Math.round(r.left)}px, ${Math.round(r.top)}px)`;
    c.style.setProperty('--px', Math.min(Math.max(ax - r.left, 12), cw - 12) + 'px');
    c.classList.toggle('nopoint', moved || Math.abs(r.top - want) > 1 || headPos.z > 1);
  }
}
function count(id, n) {
  wake = true;
  if (id in cityCounts) { cityCounts[id] = n || 0; updateSign(); }
  else if (tags[id]) tags[id].querySelector('.n').textContent = n ? '· ' + n : '';
}

// ---------- what each character is doing, for the props ----------
// acts[a] = { c, room, t0 }: the card data of its current action, and when it last changed
const acts = {}, popped = new Set(), pops = [];
const fileKey = i => String(i.rel || i.path || '').split(/[\\/]+/).filter(Boolean).join('/').toLowerCase();
function activity(a, c, room) {
  wake = true;
  const sig = c ? (c.id || c.ts) + ':' + c.status : '', old = acts[a];
  acts[a] = c ? { c, room, sig, t0:old && old.sig === sig ? old.t0 : performance.now() } : null;
  // a finished edit floats its "+added −removed" up from the file's block
  const i = c && c.info || {};
  if (c && room === 'coding' && c.status !== 'running' && c.id && !popped.has(c.id) && (i.add || i.rm || c.status === 'failed')) {
    popped.add(c.id);
    if (popped.size > 500) popped.delete(popped.values().next().value);
    ensureCity();
    const b = blocks.get(fileKey(i));
    if (!b) return;
    const el = document.createElement('div');
    el.className = 'label3d pop3d' + (c.status === 'failed' ? ' failed' : '');
    el.innerHTML = c.status === 'failed' ? '✕ failed'
      : (i.add ? `<span class="a">+${i.add}</span>` : '') + (i.add && i.rm ? ' ' : '') + (i.rm ? `<span class="r">−${i.rm}</span>` : '');
    const o = new CSS2DObject(el);
    b.mesh.getWorldPosition(o.position);
    o.position.y = F + 0.04 + b.mesh.scale.y + 0.2;
    scene.add(o);
    pops.push({ o, el, y0:o.position.y, t0:performance.now() });
  }
}
// the most recent action in a station, by either character
function actIn(room) {
  let best = null;
  for (const k in acts) { const x = acts[k]; if (x && x.room === room && (!best || x.t0 > best.t0)) best = x; }
  return best;
}
const PLAN_TOOLS = new Set(['TodoWrite', 'TaskCreate', 'TaskUpdate', 'EnterPlanMode', 'ExitPlanMode']);
// One frame of the props; returns true while one of them is animating (so frames keep coming)
function animateProps(now, t) {
  let busy = false;
  const ease = (o, k, v) => { o[k] += (v - o[k]) * 0.2; };
  // server room: status strip, LEDs and smoke
  const term = actIn('terminal'), st = term && term.c.status, age = term ? (now - term.t0) / 1000 : 1e9;
  if (statusFill) {
    const m = statusFill.material;
    if (st === 'running') {
      m.emissive.set('#f0a020'); m.emissiveIntensity = 1.2;
      statusFill.scale.x = 0.3;
      statusFill.position.x = -0.4 + (reduceMotion ? 0 : Math.sin(t * 2.5) * 0.23);
      busy = true;
    } else {
      statusFill.scale.x = 1; statusFill.position.x = -0.4;
      if (st === 'failed') { m.emissive.set('#e74c3c'); m.emissiveIntensity = reduceMotion || Math.sin(t * 6) > 0 ? 1.4 : 0.4; busy = true; }
      else if (st === 'done' && age < 6) { m.emissive.set('#2ecc71'); m.emissiveIntensity = 1.2; busy = true; }
      else m.emissiveIntensity = 0;
    }
  }
  const failed = st === 'failed';
  for (const l of leds) l.material.emissive.set(failed ? '#e74c3c' : '#2ecc71');
  smoke.forEach((p, i) => {
    p.visible = failed && !reduceMotion;
    if (!p.visible) return;
    const ph = (t * 0.45 + i / smoke.length) % 1;
    p.position.y = F + 1.95 + ph * 1.1;
    p.scale.setScalar(0.08 + ph * 0.22);
    p.material.opacity = 0.55 * (1 - ph);
  });
  // search room: the magnifying glass spins
  const searching = actIn('search')?.c.status === 'running';
  for (const m of magnifier) {
    if (searching && !reduceMotion) { m.rotation.y = t * 4; busy = true; }
    else ease(m.rotation, 'y', Math.round(m.rotation.y / Math.PI) * Math.PI);
  }
  // internet café: the laptop screen flickers while loading
  if (laptop) {
    const loading = actIn('web')?.c.status === 'running';
    laptop.material.emissiveIntensity = loading && !reduceMotion ? 0.7 + 0.6 * Math.abs(Math.sin(t * 9)) : 0.6;
    busy ||= loading;
  }
  // helpers: the phone rings while you're asked something; notes pulse while planning
  const help = actIn('meeting'), helpAge = help ? (now - help.t0) / 1000 : 1e9;
  const ringing = help && help.c.tool === 'AskUserQuestion' && help.c.status === 'running';
  for (const p of phone) p.position.x = p.userData.x + (ringing && !reduceMotion ? Math.sin(t * 50) * 0.02 : 0);
  const planning = help && PLAN_TOOLS.has(help.c.tool) && helpAge < 4;
  for (const n of notes) n.scale.setScalar(planning && !reduceMotion ? 1 + 0.25 * Math.abs(Math.sin(t * 5)) : 1);
  busy ||= ringing || planning;
  // front desk: the bell bounces when a request comes in
  const desk = actIn('desk'), deskAge = desk && desk.c.status === 'prompt' ? (now - desk.t0) / 1000 : 1e9;
  if (bell) {
    const k = deskAge < 2.5 && !reduceMotion ? 1 - deskAge / 2.5 : 0;
    bell.position.y = bell.userData.y + Math.abs(Math.sin(deskAge * 12)) * 0.1 * k;
    busy ||= k > 0;
  }
  // "+added −removed" tags float up and fade
  for (let i = pops.length - 1; i >= 0; i--) {
    const p = pops[i], a = (now - p.t0) / 1000;
    if (a > 3.5) { scene.remove(p.o); pops.splice(i, 1); continue; }
    p.o.position.y = p.y0 + a * 0.3;
    p.el.style.opacity = String(Math.min(1, 3 * (1 - a / 3.5)));
    busy = true;
  }
  return busy;
}

// ---------- camera: fit the whole floor in the box ----------
const FIT_PTS = [];
for (const x of [-FLOOR_W / 2, FLOOR_W / 2]) for (const z of [CZ - FLOOR_D / 2, CZ + FLOOR_D / 2])
  for (const y of [0, 1.7]) FIT_PTS.push(new THREE.Vector3(x, y, z));
function layout() {
  wake = true;
  const w = host.clientWidth, h = host.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h);
  labels.setSize(w, h);
  host.style.setProperty('--hosth', h + 'px');
  camera.aspect = w / h;
  const first = !laidOut;
  laidOut = true;
  // Until the user rotates the view, tilt the camera down (49° up to 64°) as the box gets taller
  // than the floor, so the floor fills the height instead of leaving empty bands above and below.
  const projH = e => FLOOR_D * Math.sin(e) + 2.5 * Math.cos(e);
  let auto = Math.atan2(1.15, 1);
  while (auto < THREE.MathUtils.degToRad(64) && projH(auto) / FLOOR_W < h / w) auto += 0.01;
  const dir = camera.position.clone().sub(controls.target);
  if (first || resetDir || !userMoved || dir.lengthSq() < 1e-6) dir.set(0, Math.sin(auto), Math.cos(auto));
  if (resetDir) userMoved = false;
  resetDir = false;
  // Fit the floor's outline as the camera sees it (walls included), then centre it:
  // a few rounds of measuring the projected corners, moving the pivot and pulling back.
  dir.normalize();
  const t = new THREE.Vector3(0, 0, CZ), q = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3();
  const vf = THREE.MathUtils.degToRad(camera.fov);
  let dist = 25;
  camera.updateProjectionMatrix();
  for (let i = 0; i < 8; i++) {
    camera.position.copy(t).addScaledVector(dir, dist);
    camera.lookAt(t);
    camera.updateMatrixWorld();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const c of FIT_PTS) {
      q.copy(c).project(camera);
      x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
    }
    const hh = Math.tan(vf / 2) * dist, hw = hh * camera.aspect;
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    up.setFromMatrixColumn(camera.matrixWorld, 1);
    t.addScaledVector(right, (x0 + x1) / 2 * hw).addScaledVector(up, (y0 + y1) / 2 * hh);
    dist *= Math.max((x1 - x0) / 2 / 0.97, (y1 - y0) / 2 / 0.95);
  }
  controls.target.copy(t);
  camera.position.copy(t).addScaledVector(dir, dist);
  controls.minDistance = dist * 0.3;
  controls.maxDistance = dist * 1.6;
  camera.updateProjectionMatrix();
}

const glowing = new Set();   // blocks lit up this frame
let lastStyle = 0, lastFrame = 0, propsBusy = false;
const turning = ch => { const d = ch.yaw - ch.group.rotation.y; return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) > 0.02; };
function tick(now) {
  requestAnimationFrame(tick);
  if (!host.offsetParent) return;   // 2D view: don't render
  // while the view is dragged or still gliding, a character walks, works or turns: every frame;
  // otherwise about 4 frames a second
  const moving = controls.update();
  const busy = moving || wake || propsBusy || allChars().some(ch => ch.walk || ch.mode === 'working' || turning(ch));
  if (!busy && now - lastFrame < 250) return;
  wake = false;
  lastFrame = now;
  const t = now / 1000;
  ensureCity();
  if (now - lastStyle > 2000) { lastStyle = now; styleCity(); }   // recent files fade as time passes
  for (const ch of allChars()) step(ch, now, t);
  // the block a character is reading or editing glows in that character's colour
  for (const b of glowing) b.mesh.material.emissiveIntensity = 0;
  glowing.clear();
  for (const ch of allChars()) {
    const b = ch.where.block;
    if (!b || ch.walk) continue;
    b.mesh.material.emissive.set(ch.color);
    b.mesh.material.emissiveIntensity = 0.35 + (reduceMotion ? 0 : 0.2 * Math.sin(t * 5));
    glowing.add(b);
  }
  propsBusy = animateProps(now, t);
  const anyIn = id => allChars().some(ch => ch.current === id);
  const speed = anyIn('terminal') ? 14 : 3;
  for (const l of leds) l.material.emissiveIntensity = Math.sin(t * speed + l.userData.p) > 0 ? 1.6 : 0.15;
  // the TV is on while Claude relaxes in the lounge, with slowly shifting colours; dim otherwise
  if (tv) {
    if (chars.claude && chars.claude.current === 'lounge') {
      const s = reduceMotion ? 0 : t;
      tv.material.emissive.setHSL(0.58 + 0.08 * Math.sin(s * 0.7), 0.6, 0.4 + 0.08 * Math.sin(s * 1.3));
      tv.material.emissiveIntensity = 1.1 + (reduceMotion ? 0 : Math.sin(s * 7) * 0.08);
    } else {
      tv.material.emissiveIntensity = 0.15;
    }
  }
  if (tv) tv.material.emissiveIntensity += screenBoost * 0.55;
  if (laptop) laptop.material.emissiveIntensity += screenBoost * 0.65;
  renderer.render(scene, camera);
  labels.render(scene, camera);
  placeCards(host.clientWidth, host.clientHeight);
  nudgePops();
}
// a "+added −removed" tag hidden under a card moves to the card's left, or right if there's no room
function nudgePops() {
  if (!pops.length) return;
  const cards = allChars().map(ch => ch.cardEl.firstChild).filter(Boolean).map(c => c.getBoundingClientRect());
  const box = host.getBoundingClientRect();
  for (const p of pops) {
    p.el.style.marginLeft = '0px';
    const r = p.el.getBoundingClientRect();
    const c = cards.find(c => r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top);
    if (!c) continue;
    const left = c.left - 8 - r.right, right = c.right + 8 - r.left;
    p.el.style.marginLeft = (r.left + left > box.left ? left : right) + 'px';
  }
}

// one frame of one character: follow its walk, then waddle, bob or breathe
function step(ch, now, t) {
  const { walk, body, group } = ch;
  let gait = 0, walking = false;
  if (walk) {
    // ease in and out over the whole route, then find the segment the character is on
    const k = Math.min(1, (now - walk.t0) / walk.dur), e = k * k * (3 - 2 * k);
    let d = e * walk.total, i = 0;
    while (i < walk.lens.length - 1 && d > walk.lens[i]) d -= walk.lens[i++];
    const p0 = walk.pts[i], p1 = walk.pts[i + 1];
    group.position.lerpVectors(p0, p1, walk.lens[i] ? Math.min(1, d / walk.lens[i]) : 1);
    if (p1.x !== p0.x || p1.z !== p0.z) ch.yaw = Math.atan2(p1.x - p0.x, p1.z - p0.z);
    gait = e * walk.total * 5.5;   // step phase follows distance, so fast walks take quicker steps
    walking = true;
    if (k >= 1) { ch.yaw = walk.endYaw; ch.walk = null; }
  }
  // waddle while walking: bob up and rock side to side with each step
  const bob = walking ? Math.abs(Math.sin(gait)) * 0.08
            : ch.mode === 'working' ? Math.abs(Math.sin(t * 6)) * 0.06 : 0;
  body.position.y = ch.bodyY + bob;
  body.rotation.z += ((walking ? Math.sin(gait) * 0.14 : 0) - body.rotation.z) * 0.3;
  body.scale.y = ch.mode === 'idle' && !walking ? 1 + Math.sin(t * 2) * 0.02 : 1;
  const d = ch.yaw - group.rotation.y;
  group.rotation.y += Math.atan2(Math.sin(d), Math.cos(d)) * (walking ? 0.25 : 0.15);
}

// ---------- hook into the page ----------
function focusAgent(a) {
  const actor = chars[a];
  if (!actor) return;
  const direction = camera.position.clone().sub(controls.target).normalize();
  controls.target.copy(actor.group.position);
  camera.position.copy(controls.target).addScaledVector(direction, 9);
  controls.update();
}
window.view3d = { place, card, count, file, clearFiles, activity, focusAgent };
document.body.classList.add('has3d');
for (const f of state.files) file(f);      // files read or changed before this view loaded
for (const s of state.chars) char(s.a);   // moved to their stations by setFlat() below
layout();
new ResizeObserver(layout).observe(host);
const viewBtn = document.getElementById('view'), resetBtn = document.getElementById('resetview');
// The props show most of what's happening, so 3D cards are short by default: no diff or command
// output (the 2D cards keep them). "Card details" brings them back.
const detailBtn = document.createElement('button');
detailBtn.id = 'carddetail';
resetBtn.after(detailBtn);
const lighting = document.createElement('select');
lighting.setAttribute('aria-label', 'Office lighting');
lighting.title = 'Auto uses local time. Sunset starts at 5 PM and night begins at 6 PM.';
for (const mode of ['Auto','Day','Sunset','Night']) lighting.add(new Option(mode, mode.toLowerCase()));
detailBtn.after(lighting);
const lightingKey = 'activity-feed-lighting';
try {
  const saved = localStorage.getItem(lightingKey);
  if (['day','sunset','night'].includes(saved)) lighting.value = saved;
} catch {}
lighting.onchange = () => {
  updateLighting();
  try { localStorage.setItem(lightingKey, lighting.value); } catch {}
};
setInterval(() => {
  if (lighting.value === 'auto' && !document.hidden && !flat) updateLighting();
}, 10000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) updateLighting(); });
const setDetail = on => {
  document.body.classList.toggle('carddetail', on);
  detailBtn.textContent = on ? 'Short cards' : 'Card details';
  detailBtn.setAttribute('aria-pressed', String(on));
  try { localStorage.setItem('activity-feed-carddetail', on ? '1' : '0'); } catch (e) {}
  wake = true;
};
let detail = false;
try { detail = localStorage.getItem('activity-feed-carddetail') === '1'; } catch (e) {}
setDetail(detail);
detailBtn.onclick = () => setDetail(!document.body.classList.contains('carddetail'));
const cardCss = document.createElement('style');
cardCss.textContent = `
  body:not(.carddetail) .card3d .card pre:not(.cmd) { display:none; }
  body:not(.carddetail) .card3d .card pre.cmd { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:320px; }
  #office3d .label3d.pop3d { font-size:13px; font-weight:700; transition:none; }
  #office3d .label3d.pop3d .a { color:#2e9e5b; } #office3d .label3d.pop3d .r { color:#d9534f; }
  #office3d .label3d.pop3d.failed { color:#d9534f; border-color:#d9534f; }
`;
document.head.appendChild(cardCss);
const legend = document.getElementById('legend');
resetBtn.onclick = () => { controls.target.set(0, 0, CZ); resetDir = true; layout(); };
let flat = false;
try { flat = localStorage.getItem('activity-feed-view') === '2d'; } catch (e) {}
function setFlat(f) {
  document.body.classList.toggle('flat', f);
  viewBtn.textContent = f ? '3D view' : '2D view';
  resetBtn.hidden = f;
  detailBtn.hidden = f;
  lighting.hidden = f;
  updateLighting();
  legend.textContent = f ? 'Numbers count the actions in each room since the log was last cleared.'
    : 'Each block in the middle is a file. Hover one to see it, click it to find it in the log. Drag to rotate, scroll to zoom.';
  try { localStorage.setItem('activity-feed-view', f ? '2d' : '3d'); } catch (e) {}
  window.officeRefresh();
}
viewBtn.hidden = false;
viewBtn.onclick = () => setFlat(!document.body.classList.contains('flat'));
setFlat(flat);
for (const s of state.chars) card(s.a, s.card ? s.card.cloneNode(true) : null);
for (const r of state.rooms) count(r.id, state.counts[r.id]);
requestAnimationFrame(tick);
