// The office: where each character is, the card it shows, its queue of stops, and how many
// actions each room has had. <Office2D> draws it as rooms; every change is also passed on to the
// 3D office through its handle (./view3d) while that is mounted.
// The 2D positions depend on the rooms' sizes on screen, so they are set here directly on the
// elements <Office2D> registers, not through React state (like the 3D scene).
import { useSyncExternalStore } from 'react';
import { ROOMS, AGENTS } from './rooms';
import { files } from './files';
import { view3d } from './view3d';
import { setState, type AgentId } from '../store';

export interface Step { room: string; key: string | null; file: string | null }

export interface OfficeChar {
  a: AgentId;
  /** the room it stands in, the file it's at (3D), and the card it shows */
  current: string;
  file: string | null;
  shownKey: string | null;
  card: HTMLElement | null;
  /** stops still to show (./movement), and when the next may start */
  queue: Step[];
  nextStepAt: number;
  /** its 2D figure and card holder, while <Office2D> shows them, and its x there */
  el: HTMLElement | null;
  bubble: HTMLElement | null;
  x: number;
}

/** actions per room since the log was cleared */
export const counts: Record<string, number> = Object.fromEntries(ROOMS.map(r => [r.id, 0]));

// what <Office2D> re-renders for: the counts and the occupied rooms (a new object on each change)
interface OfficeView { counts: Record<string, number>; active: string[] }
let snap: OfficeView = { counts: { ...counts }, active: [] };
const listeners = new Set<() => void>();
function emit(patch: Partial<OfficeView>) {
  snap = { ...snap, ...patch };
  for (const fn of listeners) fn();
}
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const useOffice = () => useSyncExternalStore(subscribe, () => snap);

export function setCount(id: string) {
  emit({ counts: { ...counts } });
  view3d()?.count(id, counts[id]);
}

// Claude is always there; Codex appears with its first event. Each has its own room, card and queue.
const chars: Partial<Record<AgentId, OfficeChar>> = {};
export function char(a: AgentId): OfficeChar {
  const known = chars[a];
  if (known) return known;
  const c: OfficeChar = { a, current: 'lounge', file: null, shownKey: null, card: null,
                          queue: [], nextStepAt: 0, el: null, bubble: null, x: 0 };
  chars[a] = c;
  setState({ present: Object.keys(chars) as AgentId[] });   // draws it, and enables its "Find" button
  return c;
}
char('claude');
export const allChars = () => Object.values(chars) as OfficeChar[];

// the room boxes and the office, registered by <Office2D>
export const roomEls: Record<string, HTMLElement | null> = {};
let officeEl: HTMLElement | null = null;
export const setOfficeEl = (el: HTMLElement | null) => { officeEl = el; };

/** a character's figure (and its card holder) was drawn, or removed (null) */
export function attach2d(a: AgentId, el: HTMLElement | null, bubble: HTMLElement | null) {
  const c = char(a);
  c.el = el;
  c.bubble = bubble;
  if (!el || !bubble) return;
  bubble.replaceChildren(...(c.card ? [c.card] : []));
  position2d(c, false, false);
  fit2d(c);
}

function position2d(c: OfficeChar, animate: boolean, walked: boolean) {
  const el = c.el, room = roomEls[c.current];
  if (!el || !room || !officeEl) return;
  const o = officeEl.getBoundingClientRect(), b = room.getBoundingClientRect();
  const x = b.left - o.left + b.width - 56 + (AGENTS[c.a].dx || 0), y = b.top - o.top + b.height - 56;
  c.x = x;
  if (!animate) el.style.transition = 'none';
  el.style.transform = `translate(${x}px, ${y}px)`;
  if (!animate) { void el.offsetHeight; el.style.transition = ''; }
  if (animate && walked) {
    el.classList.remove('working');
    el.classList.add('walking');
    setTimeout(() => { el.classList.remove('walking'); el.classList.toggle('working', c.current !== 'lounge'); }, 700);
  } else {
    el.classList.toggle('working', c.current !== 'lounge');
  }
}

/** Walk a character to a room; file: the file being read or edited, if any (the 3D view walks to
 *  its block). Returns how long the 3D walk takes (ms), so the next stop can wait for it. */
export function place(a: AgentId, id: string, animate: boolean, hurry = false, file: string | null = null): number {
  const c = char(a), walked = id !== c.current;
  c.current = id;
  c.file = file;
  position2d(c, animate, walked);
  const active = [...new Set(allChars().map(c => c.current))];
  if (active.join() !== snap.active.join()) emit({ active });
  return view3d()?.place(a, id, animate, hurry, file) ?? 0;
}

// the 2D card is centred on its character; slide it sideways so it stays inside the office
function fit2d(c: OfficeChar) {
  const bubble = c.bubble, card = bubble?.firstElementChild as HTMLElement | null;
  if (!bubble || !officeEl) return;
  bubble.style.setProperty('--dx', '0px');
  if (!card) return;
  const w = card.offsetWidth, ow = officeEl.clientWidth, left = c.x + 22 - w / 2;
  const dx = Math.min(Math.max(left, 0), Math.max(0, ow - w)) - left;
  bubble.style.setProperty('--dx', dx + 'px');
  card.style.setProperty('--px', (w / 2 - dx) + 'px');
}

/** the card above a character (null: none); the 3D office gets a copy */
export function setBubble(a: AgentId, card: HTMLElement | null) {
  const c = char(a);
  c.card = card;
  if (c.bubble) {
    c.bubble.replaceChildren(...(card ? [card] : []));
    fit2d(c);
  }
  view3d()?.card(a, card ? card.cloneNode(true) as HTMLElement : null);
}

/** put everyone back where they are, without walking: after a resize or a 2D/3D switch */
export function refresh() {
  for (const c of allChars()) { place(c.a, c.current, false, false, c.file); fit2d(c); }
}
/** the same for the 2D office alone (its box changed size) */
export function refresh2d() {
  for (const c of allChars()) { position2d(c, false, false); fit2d(c); }
}

/** what the 3D office starts from when it mounts */
export const officeState = () => ({
  rooms: ROOMS, counts, agents: AGENTS, files: [...files.values()],
  chars: allChars().map(c => ({ a: c.a, current: c.current, file: c.file, card: c.card })),
});
