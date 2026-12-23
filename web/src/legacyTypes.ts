// What the React components use from the 3D office (legacy/office3d.js).
import type { AgentId } from './store';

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
