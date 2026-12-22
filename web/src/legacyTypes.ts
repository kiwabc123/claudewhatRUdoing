// Shapes of the objects the legacy page code keeps, as the React components read them.
import type { AgentId } from './store';

/** one request in the activity log (log.js) */
export interface LogGroup {
  session: string;
  agent: AgentId;
  start: number;
  last?: number;
  state: 'working' | 'done' | 'stopped';
  actions: number;
  failed: number;
  prompt: string;
  running: Set<string>;
  /** the request's <details> in the log, and its list of actions */
  el: HTMLDetailsElement;
  list: HTMLElement;
}

/** one action in a request, kept on its list item as li._row */
export interface LogRow {
  e: { tool?: string; detail?: string };
  status: 'running' | 'done' | 'failed' | 'stopped' | string;
  start: number;
}

/** the 3D office's calls (office3d.js), once it has loaded */
export interface View3D {
  focusAgent(a: AgentId): void;
  setFlat(flat: boolean): void;
  setDetail(on: boolean): void;
  setLighting(mode: Lighting): void;
  resetView(): void;
}
export const LIGHTING = ['auto', 'day', 'sunset', 'night'] as const;
export type Lighting = typeof LIGHTING[number];

declare global {
  interface Window { view3d?: View3D }
}
