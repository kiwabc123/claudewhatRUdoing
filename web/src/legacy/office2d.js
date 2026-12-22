// The 2D office: one box per room, and a character for Claude (and Codex once it shows up).
// Every move is passed on to the 3D view (office3d.js) through window.view3d when it has loaded.
import { $ } from './util.js';
import { ROOMS, AGENTS } from './rooms.js';
import { files } from './files.js';
import { setState } from '../store';

const office = $('office');
const roomEl = {};
export const counts = {};
for (const r of ROOMS) {
  const d = document.createElement('div');
  d.className = 'room';
  d.innerHTML = `<div class="icon">${r.icon}</div><div class="name">${r.name}</div>
                 <div class="what">${r.what}</div><div class="count"></div>`;
  office.appendChild(d);
  roomEl[r.id] = d; counts[r.id] = 0;
}

// Claude is always there; Codex appears with its first event. Each has its own room, card and queue.
const chars = {};
export function char(a) {
  if (chars[a]) return chars[a];
  const el = document.createElement('div');
  el.className = 'agent';
  el.style.setProperty('--ac', AGENTS[a].color);
  el.title = AGENTS[a].name;
  el.innerHTML = '<div class="bubble"></div><div class="body"></div>';
  el.querySelector('.body').textContent = AGENTS[a].glyph;
  office.appendChild(el);
  chars[a] = { a, el, bubble:el.querySelector('.bubble'), current:'lounge', file:null, x:0,
               queue:[], nextStepAt:0, shownKey:null };
  setState({ present: Object.keys(chars) });   // enables its "Find" button
  return chars[a];
}
char('claude');
export const allChars = () => Object.values(chars);

// returns how long the 3D walk takes (ms), so the next stop can wait for it;
// file: the file being read or edited, if any (the 3D view walks to its block)
export function place(a, id, animate, hurry, file = null) {
  const c = char(a), el = c.el;
  const room = roomEl[id], o = office.getBoundingClientRect(), b = room.getBoundingClientRect();
  const x = b.left - o.left + b.width - 56 + (AGENTS[a].dx || 0), y = b.top - o.top + b.height - 56;
  c.x = x;
  if (!animate) { el.style.transition = 'none'; }
  el.style.transform = `translate(${x}px, ${y}px)`;
  if (!animate) { el.offsetHeight; el.style.transition = ''; }
  if (animate && id !== c.current) {
    el.classList.remove('working');
    el.classList.add('walking');
    setTimeout(() => { el.classList.remove('walking'); el.classList.toggle('working', c.current !== 'lounge'); }, 700);
  } else {
    el.classList.toggle('working', id !== 'lounge');
  }
  c.current = id;
  c.file = file;
  const here = new Set(allChars().map(c => c.current));
  for (const k in roomEl) roomEl[k].classList.toggle('active', here.has(k));
  return window.view3d ? window.view3d.place(a, id, animate, hurry, file) : 0;
}

// the 2D card is centred on its character; slide it sideways so it stays inside the office
function fit2d(c) {
  const card = c.bubble.firstChild;
  c.bubble.style.setProperty('--dx', '0px');
  if (!card) return;
  const w = card.offsetWidth, ow = office.clientWidth, left = c.x + 22 - w / 2;
  const dx = Math.min(Math.max(left, 0), Math.max(0, ow - w)) - left;
  c.bubble.style.setProperty('--dx', dx + 'px');
  card.style.setProperty('--px', (w / 2 - dx) + 'px');
}
export function setBubble(a, card) {
  const c = char(a);
  c.bubble.replaceChildren(...(card ? [card] : []));
  fit2d(c);
  if (window.view3d) window.view3d.card(a, card ? card.cloneNode(true) : null);
}
export function setCount(id) {
  roomEl[id].querySelector('.count').textContent = counts[id] || '';
  if (window.view3d) window.view3d.count(id, counts[id]);
}

// read by the 3D view when it loads
window.officeState = () => ({ rooms:ROOMS, counts, agents:AGENTS, files:[...files.values()],
  chars:allChars().map(c => ({ a:c.a, current:c.current, file:c.file, card:c.bubble.firstChild })) });
const refresh = () => { for (const c of allChars()) { place(c.a, c.current, false, false, c.file); fit2d(c); } };
window.officeRefresh = refresh;
addEventListener('resize', refresh);
