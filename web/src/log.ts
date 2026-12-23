// The activity log's data: one group per request, its actions (rows) in order inside it.
// events.ts fills it as events arrive and calls logChanged(); <LogSection> shows it.
// Groups and rows are changed in place; each has a version (v) that goes up when it changes,
// so the view re-renders only what changed.
import { useSyncExternalStore } from 'react';
import { roomOf, agentOf } from './office/rooms';
import type { AgentId } from './store';

/** one line of events.jsonl, as /events returns it */
export interface LogEvent {
  ts: number;
  session?: string;
  agent?: string;
  source?: string;
  status: string;   // prompt, running, done, failed, finished, …
  tool?: string;
  id?: string;
  detail?: string;
  full?: string;
  error?: string;
  stopped?: boolean;
  info?: Record<string, unknown>;
}

export interface LogRow {
  owner: LogGroup;
  key: number;
  e: LogEvent;
  start: number;
  status: string;
  full?: string;
  error?: string;
  /** seconds it took, once it ended */
  took?: number;
  room: string;
  v: number;
}

export interface LogGroup {
  key: number;
  session: string;
  agent: AgentId;
  source?: string;
  start: number;
  end: number;
  /** time of its latest event */
  last: number;
  state: 'working' | 'done' | 'stopped';
  actions: number;
  failed: number;
  prompt: string;
  /** ids of actions still running */
  running: Set<string>;
  rows: LogRow[];
  day: string;
  open: boolean;
  v: number;
}

export type LogFilter = 'all' | 'failed' | 'running';

interface LogState {
  /** goes up with every change to the groups */
  version: number;
  query: string;
  filter: LogFilter;
  /** anything arrived since the log was last cleared */
  hasEvents: boolean;
}

/** every request since the log was last cleared, oldest first */
export const groups: LogGroup[] = [];
/** each action's row by its id, and each session's current request */
export const rows: Record<string, LogRow> = {};
export const openGroup: Record<string, LogGroup> = {};

let state: LogState = { version: 0, query: '', filter: 'all', hasEvents: false };
const listeners = new Set<() => void>();
function set(patch: Partial<LogState>) {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}
export const getLog = () => state;
export function useLog<T>(select: (s: LogState) => T): T {
  return useSyncExternalStore(fn => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => select(state));
}

/** tell the view the groups changed (once per batch of events) */
export const logChanged = () => set({ version: state.version + 1, hasEvents: groups.length > 0 || state.hasEvents });
export const setQuery = (query: string) => set({ query });
export const setFilter = (filter: LogFilter) => set({ filter });

export const dayKey = (ts: number) => new Date(ts * 1000).toDateString();

let keys = 0;
export function newGroup(e: LogEvent, prompt: string | null): LogGroup {
  const g: LogGroup = {
    key: ++keys, session: e.session || '', agent: agentOf(e) as AgentId, source: e.source,
    start: e.ts, end: 0, last: e.ts, state: 'working', actions: 0, failed: 0, prompt: prompt || '',
    running: new Set(), rows: [], day: dayKey(e.ts), open: true, v: 0,
  };
  groups.push(g);
  openGroup[g.session] = g;
  return g;
}

export const touch = (g: LogGroup) => { g.v++; };

/** the agent finished (or moved on to a new request): anything still "Running" never reported back */
export function settle(g: LogGroup, end: 'done' | 'stopped', ts: number) {
  for (const id of g.running) if (rows[id]) setRowStatus(rows[id], 'stopped');
  g.running.clear();
  if (g.state === 'working') { g.state = end; g.end = ts; }
  touch(g);
}

export function newRow(e: LogEvent, g: LogGroup): LogRow {
  const r: LogRow = { key: ++keys, owner: g, e, start: e.ts, status: e.status, room: roomOf(e)!.name, v: 0 };
  g.rows.push(r);
  g.actions++;
  if (e.id) rows[e.id] = r;
  return r;
}

export function setRowStatus(r: LogRow, status: string, e?: LogEvent) {
  r.status = status;
  r.v++;
  if (!e) return;
  if (e.full) r.full = e.full;
  if (e.error) r.error = e.error;
  if (status !== 'running' && e.ts > r.start) r.took = e.ts - r.start;
}

/** empty the log (it was cleared on the server) */
export function clearLog() {
  groups.length = 0;
  for (const k in rows) delete rows[k];
  for (const k in openGroup) delete openGroup[k];
  set({ version: state.version + 1, hasEvents: false });
}

/** open a request in the log and scroll to it (from Workspace's task board) */
export function revealGroup(g: LogGroup) {
  g.open = true;
  touch(g);
  set({ query: '', filter: 'all', version: state.version + 1 });
  requestAnimationFrame(() => document.getElementById('group-' + g.key)?.scrollIntoView({ block: 'start' }));
}

/** search the log for some text and bring the search box into view (from the 3D code city) */
export function searchLog(text: string, smooth = true) {
  setQuery(text);
  document.getElementById('search')?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' });
}

// ---------- search & filter ----------
export interface Match { show: boolean; hits: boolean[] }
const cache = new WeakMap<LogGroup, { v: number; q: string; f: LogFilter; m: Match }>();

/** which of a group's rows match the search and filter, and whether to show the group */
export function matchGroup(g: LogGroup, q: string, f: LogFilter): Match {
  const c = cache.get(g);
  if (c && c.v === g.v && c.q === q && c.f === f) return c.m;
  const active = !!q || f !== 'all';
  let m: Match;
  if (!active) m = { show: true, hits: g.rows.map(() => true) };
  else {
    const promptHit = !q || g.prompt.toLowerCase().includes(q);
    const hits = g.rows.map(r => {
      const text = ((r.e.tool || '') + ' ' + (r.full || r.e.detail || '') + ' ' + (r.error || '')).toLowerCase();
      return (f === 'all' || r.status === f) && (promptHit || text.includes(q));
    });
    m = { show: hits.some(Boolean) || (f === 'all' && promptHit), hits };
  }
  cache.set(g, { v: g.v, q, f, m });
  return m;
}
