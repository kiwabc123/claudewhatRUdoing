// Page state shared between React components and the page's other modules (events, office).
// Those modules write to it; components read it with useStore, and re-render when what
// they selected changes. Each panel moved to React takes its state from here.
import { useSyncExternalStore } from 'react';

export type AgentId = 'claude' | 'codex';
export const AGENT_IDS: AgentId[] = ['claude', 'codex'];
export const AGENT_NAMES: Record<AgentId, string> = { claude: 'Claude', codex: 'Codex' };

export type AgentState = 'Connecting' | 'Working' | 'Thinking' | 'Idle' | 'Offline'
  | 'Blocked' | 'Rate limited' | 'Error';

export interface PageState {
  /** null until the first poll of /events has answered or failed */
  connected: boolean | null;
  /** the header's status line: the latest thing any agent did */
  now: { text: string; idle: boolean };
  /** each agent's latest status, for the chat box's "is working" line */
  agentNow: Partial<Record<AgentId, { text: string; idle: boolean }>>;
  agentStates: Record<AgentId, AgentState>;
  /** characters standing in the office (Codex appears with its first event) */
  present: AgentId[];
  /** the 3D office has loaded */
  has3d: boolean;
  workspaceOpen: boolean;
}

let state: PageState = {
  connected: null,
  now: { text: 'Waiting for activity', idle: true },
  agentNow: {},
  agentStates: { claude: 'Connecting', codex: 'Connecting' },
  present: [],
  has3d: false,
  workspaceOpen: false,
};
const listeners = new Set<() => void>();

export const getState = () => state;

export function setState(patch: Partial<PageState>) {
  const changed = (Object.keys(patch) as (keyof PageState)[]).some(k => patch[k] !== state[k]);
  if (!changed) return;
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}

export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** Select part of the state; return a value from the state itself (or a primitive), not a new object. */
export function useStore<T>(select: (s: PageState) => T): T {
  return useSyncExternalStore(subscribe, () => select(state));
}
