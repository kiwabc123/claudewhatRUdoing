// Replay an earlier request: step through its actions in the office (2D and 3D) while the live
// feed waits. It moves by steps, not real time, so long thinking pauses don't drag.
// <ReplayBar> shows it.
import { useSyncExternalStore } from 'react';
import { roomFor, agentOf, AGENTS } from './office/rooms';
import { place, allChars } from './office/office';
import { showCard, showCardData } from './office/cards';
import { fileKeyFor } from './office/files';
import { cardKeyOf, mergeCard, type CardData } from './cardData';
import type { LogEvent } from './log';
import type { AgentId } from './store';

/** every event since the log was last cleared */
export const history: LogEvent[] = [];
/** read by the office's movement and the event feed: live moves wait while this is on */
export const replay = { on: false };

export interface PromptItem { value: string; label: string }
export type Speed = 1 | 3 | 8;
interface ReplayState {
  /** the newest 15 requests, plus the active replay if older */
  prompts: PromptItem[];
  /** the request being replayed ('' when live) */
  pick: string;
  playing: boolean;
  speed: Speed;
  /** the step shown, of how many, and what it is */
  step: number;
  steps: number;
  label: string;
}

let state: ReplayState = { prompts: [], pick: '', playing: false, speed: 3, step: 0, steps: 0, label: '' };
const listeners = new Set<() => void>();
function set(patch: Partial<ReplayState>) {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}
export const getReplay = () => state;
export function useReplay<T>(select: (s: ReplayState) => T): T {
  return useSyncExternalStore(fn => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => select(state));
}

const clock = (ts: number) => new Date(ts * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// ---------- the list of requests ----------
let listTimer = 0;
export function remember(e: LogEvent) {
  history.push(e);
  if (history.length > 20000) history.splice(0, 5000);
  if (e.status === 'prompt' && !listTimer) listTimer = window.setTimeout(() => { listTimer = 0; fillList(); }, 500);
}
export function clearHistory() { history.length = 0; fillList(); }

function fillList() {
  const prompts: PromptItem[] = [];
  history.forEach(e => {
    if (e.status !== 'prompt') return;
    const a = agentOf(e), who = a === 'claude' ? '' : AGENTS[a].name + ' · ';
    const text = String(e.detail || 'Request').replace(/\s+/g, ' ');
    prompts.push({ value: e.ts + '|' + e.session, label: `${clock(e.ts)} · ${who}${text.length > 60 ? text.slice(0, 59) + '…' : text}` });
  });
  const list = prompts.slice(-15).reverse();
  // The loaded run remains playable even after its events leave history.
  const selected = state.prompts.find(p => p.value === state.pick);
  if (selected && !list.some(p => p.value === state.pick)) list.push(selected);
  set({ prompts: list });
}

// ---------- the steps of one request ----------
interface Run { evs: LogEvent[]; steps: number[]; k: number; a: AgentId }
let run: Run | null = null;
/** where each character was live, to go back to */
let saved: { a: AgentId; room: string; file: string | null; key: string | null }[] | null = null;
let timer = 0;

function load(value: string): Run | null {
  const cut = value.indexOf('|'), ts = value.slice(0, cut), session = value.slice(cut + 1);
  const start = history.findIndex(e => e.status === 'prompt' && String(e.ts) === ts && e.session === session);
  if (start < 0) return null;
  const evs: LogEvent[] = [];
  for (let i = start; i < history.length; i++) {
    const e = history[i];
    if (e.session !== session) continue;
    if (i > start && e.status === 'prompt') break;
    evs.push(e);
  }
  const steps: number[] = [];
  evs.forEach((e, i) => { if (e.status !== 'done') steps.push(i); });   // like the live feed: starts, failures, finish
  return { evs, steps, k: 0, a: agentOf(evs[0]) as AgentId };
}

// the card of step k: its action's events merged, up to the next step (so it shows how it ended)
function cardAt(r: Run, k: number): CardData | null {
  const e = r.evs[r.steps[k]];
  if (e.status === 'finished') return null;
  const key = cardKeyOf(e), end = k + 1 < r.steps.length ? r.steps[k + 1] : r.evs.length;
  let c: CardData | null = null;
  for (let i = r.steps[k]; i < end; i++) if (cardKeyOf(r.evs[i]) === key) c = mergeCard(c, r.evs[i]);
  return c;
}

/** show step k; returns how long the walk there takes (ms) */
export function go(k: number, animate = true): number {
  if (!run) return 0;
  run.k = Math.max(0, Math.min(run.steps.length - 1, k));
  const e = run.evs[run.steps[run.k]], room = roomFor(e);
  const walk = place(run.a, room, animate, state.playing && state.speed > 1, fileKeyFor(e, room));
  showCardData(run.a, cardAt(run, run.k));
  const what = e.status === 'prompt' ? 'new request' : e.status === 'finished' ? 'finished'
             : (e.tool || '') + (e.status === 'failed' ? ' (failed)' : '');
  set({ step: run.k, label: `Step ${run.k + 1} of ${run.steps.length} · ${clock(e.ts)} · ${what}` });
  return walk || 0;
}

function tick() {
  if (!state.playing || !run) return;
  if (run.k >= run.steps.length - 1) { setPlaying(false); return; }
  const walk = go(run.k + 1);
  timer = window.setTimeout(tick, Math.max(walk + 150, 1500 / state.speed));
}

export function setPlaying(p: boolean) {
  clearTimeout(timer);
  set({ playing: p });
  if (p && run) {
    if (run.k >= run.steps.length - 1) go(0, false);
    timer = window.setTimeout(tick, 1500 / state.speed);
  }
}
export const setSpeed = (speed: Speed) => set({ speed });
/** a step chosen by hand pauses the replay */
export function stepTo(k: number) { if (run) { setPlaying(false); go(k); } }
export const stepBy = (d: number) => stepTo((run?.k ?? 0) + d);

export function startReplay(value: string) {
  if (!value) return stopReplay();
  const r = load(value);
  if (!r || !r.steps.length) return;
  if (!replay.on) saved = allChars().map(c => ({ a: c.a, room: c.current, file: c.file, key: c.shownKey }));
  setPlaying(false);
  replay.on = true;
  document.body.classList.add('replaying');
  run = r;
  set({ pick: value, steps: r.steps.length,
    prompts: state.prompts.filter((p, i) => i < 15 || p.value === value) });
  go(0);
  setPlaying(true);
}

/** leave the replay; back = put the characters where the live feed has them */
export function stopReplay(back = true) {
  if (!replay.on) return;
  setPlaying(false);
  replay.on = false;
  run = null;
  document.body.classList.remove('replaying');
  set({ pick: '', step: 0, steps: 0, label: '', prompts: state.prompts.slice(0, 15) });
  if (back && saved) for (const s of saved) { place(s.a, s.room, true, false, s.file); showCard(s.a, s.key); }
  saved = null;
}

addEventListener('keydown', ev => { if (ev.key === 'Escape' && replay.on) stopReplay(); });
