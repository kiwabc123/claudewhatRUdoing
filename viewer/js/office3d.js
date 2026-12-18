// The 3D office (Three.js). Loaded as its own module script, so if Three.js can't be
// downloaded only this fails and the 2D rooms stay. It reads the page's state through
// window.officeState() and gets moves, cards and counts through window.view3d.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';

const state = window.officeState();
const host = document.getElementById('office3d');
const ROOM = 4, GAP = 1.2, F = 0.15, ACCENT = '#d97757', BODY_Y = 0.52;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- renderer, camera, lights ----------
const renderer = new THREE.WebGLRenderer({ antialias:true, alpha:true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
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

scene.add(new THREE.HemisphereLight(0xffffff, 0x9a8f80, 1.8));
const sun = new THREE.DirectionalLight(0xffffff, 2.4);
sun.position.set(-10, 22, 12);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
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

// ---------- furniture for each room (props sit in the back-left corner) ----------
const PROPS = {
  desk(g) {
    box(2.4, 0.9, 0.7, '#b5835a', -0.3, F, -0.8, g);
    box(2.6, 0.08, 0.9, '#7d5236', -0.3, F + 0.9, -0.8, g);
    cyl(0.16, 0.03, '#c9a227', 0.4, F + 0.98, -0.8, g);
    ball(0.1, '#e0b93a', 0.4, F + 1.03, -0.8, g);
    box(0.45, 0.03, 0.3, '#fffdf6', -0.8, F + 0.98, -0.8, g);
  },
  search(g) {
    box(1.8, 0.75, 1, '#9c7b5b', -0.4, F, -1.1, g);
    for (let i = 0; i < 3; i++) box(0.5, 0.02, 0.65, '#fffdf6', -0.9 + i * 0.06, F + 0.75 + i * 0.02, -1.1, g);
    cyl(0.04, 0.2, '#7a4a2a', 0.15, F + 0.75, -1.1, g);
    add(new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.05, 12, 32), mat('#3a3a3a')), 0.15, F + 1.28, -1.1, g);
    add(new THREE.Mesh(new THREE.CircleGeometry(0.28, 32), mat('#bfe3ff', { transparent:true, opacity:0.45 })), 0.15, F + 1.28, -1.1, g);
    box(0.7, 1.1, 0.6, '#8b95a5', -1.4, F, 0.6, g);
  },
  library(g) {
    box(3, 1.9, 0.1, '#6b4630', -0.2, F, -1.85, g);
    for (const x of [-1.7, 1.3]) box(0.08, 1.9, 0.5, '#6b4630', x, F, -1.6, g);
    const colors = ['#c0392b', '#2e86de', '#27ae60', '#f39c12', '#8e44ad', '#16a085', '#d35400'];
    for (let s = 0; s < 3; s++) {
      const y = F + 0.1 + s * 0.6;
      box(3, 0.05, 0.5, '#7a5236', -0.2, y, -1.6, g);
      for (let x = -1.6, i = s * 3; x < 1.05; i++) {
        const w = 0.12 + (i % 3) * 0.04, h = 0.36 + (i % 4) * 0.05;
        box(w, h, 0.34, colors[i % colors.length], x + w / 2, y + 0.05, -1.62, g);
        x += w + 0.025;
      }
    }
    box(0.8, 0.45, 0.8, '#a0522d', -0.9, F, 0.4, g);
    box(0.8, 0.55, 0.18, '#a0522d', -0.9, F + 0.45, 0.09, g);
  },
  coding(g) {
    box(2.2, 0.06, 0.9, '#e9e6df', -0.3, F + 0.72, -1.3, g);
    for (const [x, z] of [[-1.3, -1.7], [0.7, -1.7], [-1.3, -0.9], [0.7, -0.9]]) box(0.06, 0.72, 0.06, '#555', x, F, z, g);
    box(0.12, 0.25, 0.08, '#333', -0.3, F + 0.78, -1.62, g);
    box(1.0, 0.6, 0.05, '#222', -0.3, F + 0.98, -1.62, g);
    box(0.92, 0.52, 0.01, '', -0.3, F + 1.02, -1.59, g, glow('#5b8fd6'));
    box(0.6, 0.03, 0.22, '#444', -0.3, F + 0.78, -1.15, g);
    cyl(0.3, 0.08, '#333', -0.3, F + 0.45, -0.35, g);
    cyl(0.04, 0.45, '#666', -0.3, F, -0.35, g);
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
  },
  web(g) {
    cyl(0.65, 0.05, '#fdfdfd', -0.5, F + 0.72, -0.9, g);
    cyl(0.06, 0.72, '#555', -0.5, F, -0.9, g);
    cyl(0.3, 0.03, '#555', -0.5, F, -0.9, g);
    box(0.6, 0.03, 0.4, '#bbb', -0.6, F + 0.77, -0.85, g);
    const lid = box(0.6, 0.4, 0.02, '', -0.6, F + 0.79, -1.06, g, glow('#7fb3ff', 0.6));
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
      .forEach(([c, x, y]) => box(0.22, 0.22, 0.01, c, x, F + y, -1.87, g));
  },
  phone(g) {
    const x = -1.1, z = -1.1, red = '#c0392b';
    box(1.2, 0.1, 1.2, '#8e2a20', x, F, z, g);
    box(1.25, 0.12, 1.25, red, x, F + 2.1, z, g);
    for (const dx of [-0.55, 0.55]) for (const dz of [-0.55, 0.55]) box(0.1, 2, 0.1, red, x + dx, F + 0.1, z + dz, g);
    box(1.1, 2, 0.06, red, x, F + 0.1, z - 0.55, g);
    box(0.25, 0.35, 0.1, '#222', x, F + 1.1, z - 0.47, g);
    const glass = box(1.1, 1.9, 1.1, '#cfe8ff', x, F + 0.15, z, g,
      new THREE.MeshStandardMaterial({ color:'#cfe8ff', transparent:true, opacity:0.22, depthWrite:false }));
    glass.castShadow = false;
  },
  workshop(g) {
    box(2.4, 0.08, 0.9, '#9b7653', -0.3, F + 0.8, -1.4, g);
    for (const x of [-1.4, 0.8]) box(0.1, 0.8, 0.8, '#5c4330', x, F, -1.4, g);
    box(0.7, 0.35, 0.35, '#c0392b', -0.9, F + 0.88, -1.45, g);
    box(0.4, 0.05, 0.05, '#333', -0.9, F + 1.28, -1.45, g);
    box(0.5, 0.05, 0.05, '#8b5a2b', 0.1, F + 0.88, -1.15, g);
    box(0.08, 0.08, 0.22, '#555', 0.33, F + 0.88, -1.15, g);
    add(new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.06, 8, 12), mat('#8a8a8a')), 0.55, F + 1.12, -1.6, g);
    box(0.7, 0.6, 0.7, '#c49a6c', -1.3, F, 0.5, g);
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
// where Claude stands in each room (lounge: on the sofa's left seat)
const SPOT = { lounge:[-0.95, 0.38, -1.25], default:[1.1, 0, 0.6] };

// ---------- build rooms ----------
const FLOOR = { desk:'#f3d9c4', search:'#d9e4f2', library:'#e8dcc8', coding:'#d6ebdc', terminal:'#d9d9e3',
                web:'#f2e3c9', meeting:'#e6d9ef', phone:'#f2d5d5', workshop:'#e3e0d3', lounge:'#f0e6d6' };
const base = add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat('#cfc7b8')), 0, -0.15, 0, scene);
const groups = {}, floors = {}, tags = {};
for (const r of state.rooms) {
  const g = new THREE.Group();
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
const ids = state.rooms.map(r => r.id);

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
  const m = add(new THREE.Mesh(mascot.geo, mascot.material || mat(ch.color, { roughness:0.55 })), 0, 0, 0, ch.group);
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
  const ch = chars[a] = { a, color, group, body, bodyY:BODY_Y, cardEl, bubble,
                          current:'lounge', mode:'idle', walk:null, yaw:0 };
  useMascot(ch);
  if (cols) group.position.copy(spot(a, 'lounge'));
  return ch;
}
const allChars = () => Object.values(chars);
function prepareMascot(agent, geo) {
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

// ---------- state & movement ----------
let cols = 0, resetDir = false, userMoved = false;
controls.addEventListener('start', () => { userMoved = true; });
const faceFor = id => id === 'lounge' ? 0 : -1.2;
// Codex stands beside Claude so they don't overlap when they share a room
// (in the lounge: on the sofa's right seat)
const SPOT_BY = { codex:{ lounge:[0.2, 0.38, -1.25], default:[-0.05, 0, 0.85] } };
const spotOf = (a, id) => { const spots = SPOT_BY[a] || SPOT; return spots[id] || spots.default; };
function spot(a, id) {
  const s = spotOf(a, id);
  return new THREE.Vector3(s[0], F + s[1], s[2]).add(groups[id].position);
}
// Walking route: rooms are open at the front and right, so Claude backs out through its doorway,
// follows the corridor in front of the row, crosses rows through a gap between columns,
// and enters the target room the same way.
const SPEED = 4, DOOR = [1.1, 1.5], VIA = { lounge:[[0.7, -0.7]] };   // VIA: steer round the coffee table
const at = (id, x, z) => new THREE.Vector3(x, F, z).add(groups[id].position);
// SEAT_FRONT: walk along the front of the sofa to your own seat, so you never cut through the other one's
const SEAT_FRONT = { lounge:-0.7 };
const approach = (who, id) => [at(id, ...DOOR), ...(VIA[id] || []).map(([x, z]) => at(id, x, z)),
  ...(id in SEAT_FRONT ? [at(id, spotOf(who, id)[0], SEAT_FRONT[id])] : []), spot(who, id)];
function route(who, from, to) {
  const step = ROOM + GAP, a = groups[from].position, b = groups[to].position;
  const front = p => p.z + ROOM / 2 + GAP / 2;
  const ax = a.x + DOOR[0], bx = b.x + DOOR[0];
  const pts = approach(who, from).reverse().slice(1);
  pts.push(new THREE.Vector3(ax, F, front(a)));
  if (Math.abs(a.z - b.z) > 0.01) {
    const gaps = Array.from({ length:cols + 1 }, (_, c) => (c - cols / 2) * step);
    const cost = g => Math.abs(g - ax) + Math.abs(g - bx);
    const gx = gaps.reduce((best, g) => cost(g) < cost(best) ? g : best);
    pts.push(new THREE.Vector3(gx, F, front(a)), new THREE.Vector3(gx, F, front(b)));
  }
  pts.push(new THREE.Vector3(bx, F, front(b)), ...approach(who, to));
  return pts;
}

function place(a, id, animate, hurry) {
  if (!groups[id]) return 0;
  const ch = char(a), to = spot(a, id), pos = ch.group.position;
  if (animate && !reduceMotion && id !== ch.current && pos.distanceTo(to) > 0.01) {
    const pts = [pos.clone(), ...route(a, ch.current, id)], lens = [];
    for (let i = 1; i < pts.length; i++) lens.push(pts[i].distanceTo(pts[i - 1]));
    const total = lens.reduce((s, l) => s + l, 0);
    const dur = Math.min(total / SPEED, hurry ? 1.0 : 2.4) * 1000;   // long or hurried walks speed up
    ch.walk = { pts, lens, total, dur, t0:performance.now(), endYaw:faceFor(id) };
  } else {
    ch.walk = null;
    pos.copy(to);
    ch.yaw = faceFor(id);
  }
  ch.current = id;
  ch.mode = id === 'lounge' ? 'idle' : 'working';
  // light up every occupied room, in the colour of whoever is there (Claude's if both are)
  const lit = {};
  for (const c of allChars()) lit[c.current] ||= c.color;
  for (const k of ids) {
    const m = floors[k].material;
    m.emissive.set(lit[k] || '#000');
    m.emissiveIntensity = lit[k] ? 0.3 : 0;
    tags[k].classList.toggle('active', !!lit[k]);
  }
  const roomName = r => state.rooms.find(x => x.id === r).name.toLowerCase();
  host.setAttribute('aria-label', '3D office. ' +
    allChars().map(c => `${state.agents[c.a].name} is in the ${roomName(c.current)}.`).join(' '));
  return ch.walk ? ch.walk.dur : 0;
}
const card = (a, node) => { char(a).cardEl.replaceChildren(...(node ? [node] : [])); };
// Keep the card's bottom edge just above the character's head, sliding it back inside the box
// near the edges. If it has to cover the character to fit, the pointer is hidden.
const headPos = new THREE.Vector3();
function placeCard(who, w, h) {
  const cardEl = who.cardEl, c = cardEl.firstChild;
  if (!c) return;
  who.bubble.getWorldPosition(headPos).project(camera);
  const ax = (headPos.x + 1) / 2 * w, ay = (1 - headPos.y) / 2 * h;
  const cw = c.offsetWidth, ch = c.offsetHeight, m = 6;
  const left = Math.min(Math.max(ax - cw / 2, m), Math.max(m, w - cw - m));
  const want = ay - ch - 8, top = Math.min(Math.max(want, m), Math.max(m, h - ch - m));
  cardEl.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  c.style.setProperty('--px', Math.min(Math.max(ax - left, 12), cw - 12) + 'px');
  c.classList.toggle('nopoint', Math.abs(top - want) > 1 || headPos.z > 1);
}
const count = (id, n) => { if (tags[id]) tags[id].querySelector('.n').textContent = n ? '· ' + n : ''; };

// ---------- layout: 5×2 rooms on wide screens, 2×5 on narrow ones ----------
function layout() {
  const w = host.clientWidth, h = host.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h);
  labels.setSize(w, h);
  host.style.setProperty('--hosth', h + 'px');
  camera.aspect = w / h;
  const c = w < 640 ? 2 : 5, rows = Math.ceil(ids.length / c), step = ROOM + GAP;
  const changed = c !== cols;
  if (changed) {
    cols = c;
    ids.forEach((id, i) => groups[id].position.set((i % c - (c - 1) / 2) * step, 0, (Math.floor(i / c) - (rows - 1) / 2) * step));
    base.scale.set(c * step + GAP, 0.3, rows * step + GAP);
    for (const ch of allChars()) { ch.walk = null; ch.group.position.copy(spot(ch.a, ch.current)); }
  }
  // Until the user rotates the view, tilt the camera down (49° up to 64°) as the box gets taller
  // than the floor, so the floor fills the height instead of leaving empty bands above and below.
  const projH = e => rows * step * Math.sin(e) + 2.5 * Math.cos(e);
  let auto = Math.atan2(1.15, 1);
  while (auto < THREE.MathUtils.degToRad(64) && projH(auto) / (c * step) < h / w) auto += 0.01;
  const dir = camera.position.clone().sub(controls.target);
  if (changed || resetDir || !userMoved || dir.lengthSq() < 1e-6) dir.set(0, Math.sin(auto), Math.cos(auto));
  if (resetDir) userMoved = false;
  resetDir = false;
  // pull the camera back until the whole floor fits
  const elev = Math.asin(Math.min(1, Math.abs(dir.y) / dir.length())), vf = THREE.MathUtils.degToRad(camera.fov);
  const hf = 2 * Math.atan(Math.tan(vf / 2) * camera.aspect);
  const halfW = c * step / 2, halfD = projH(elev) / 2;
  const dist = Math.max(halfW / Math.tan(hf / 2), halfD / Math.tan(vf / 2)) * 1.15;
  camera.position.copy(controls.target).add(dir.normalize().multiplyScalar(dist));
  controls.minDistance = dist * 0.35;
  controls.maxDistance = dist * 1.6;
  camera.updateProjectionMatrix();
}

function tick(now) {
  requestAnimationFrame(tick);
  if (!host.offsetParent) return;   // 2D view: don't render
  const t = now / 1000;
  for (const ch of allChars()) step(ch, now, t);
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
  controls.update();
  renderer.render(scene, camera);
  labels.render(scene, camera);
  for (const ch of allChars()) placeCard(ch, host.clientWidth, host.clientHeight);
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
window.view3d = { place, card, count };
document.body.classList.add('has3d');
for (const s of state.chars) char(s.a);   // positioned by layout(), then moved to their rooms by setFlat()
layout();
new ResizeObserver(layout).observe(host);
const viewBtn = document.getElementById('view'), resetBtn = document.getElementById('resetview');
const legend = document.getElementById('legend');
resetBtn.onclick = () => { controls.target.set(0, 0, 0); resetDir = true; layout(); };
let flat = false;
try { flat = localStorage.getItem('activity-feed-view') === '2d'; } catch (e) {}
function setFlat(f) {
  document.body.classList.toggle('flat', f);
  viewBtn.textContent = f ? '3D view' : '2D view';
  resetBtn.hidden = f;
  legend.textContent = 'Numbers count the actions in each room since the log was last cleared.' +
    (f ? '' : ' Drag to rotate, scroll to zoom.');
  try { localStorage.setItem('activity-feed-view', f ? '2d' : '3d'); } catch (e) {}
  window.officeRefresh();
}
viewBtn.hidden = false;
viewBtn.onclick = () => setFlat(!document.body.classList.contains('flat'));
setFlat(flat);
for (const s of state.chars) card(s.a, s.card ? s.card.cloneNode(true) : null);
for (const id of ids) count(id, state.counts[id]);
requestAnimationFrame(tick);
