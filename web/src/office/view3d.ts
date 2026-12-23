// The 3D office's handle: what the rest of the page can ask of it. It is null until <Office3D>
// has mounted the scene (office3d.js), and again after it unmounts, so every caller checks.
import type { AgentId } from '../store';
import type { CardData } from '../cardData';
import type { FileRecord } from './files';

export const LIGHTING = ['auto', 'day', 'sunset', 'night'] as const;
export type Lighting = typeof LIGHTING[number];

export interface View3D {
  /** walk a character to a room (and a file's block); returns how long the walk takes (ms) */
  place(a: AgentId, room: string, animate: boolean, hurry: boolean, file: string | null): number;
  /** the card above a character (a copy of the 2D one), or none */
  card(a: AgentId, node: HTMLElement | null): void;
  /** actions in a room since the log was cleared */
  count(room: string, n: number): void;
  /** a file was read or changed */
  file(f: FileRecord): void;
  clearFiles(): void;
  /** what a character is doing, for the props (the bell, the server racks, …) */
  activity(a: AgentId, c: CardData | null, room: string | null): void;
  focusAgent(a: AgentId): void;
  setFlat(flat: boolean): void;
  setDetail(on: boolean): void;
  setLighting(mode: Lighting): void;
  resetView(): void;
  /** stop drawing, and remove the scene and everything it added to the page */
  dispose(): void;
}

let view: View3D | null = null;
export const view3d = () => view;
export const setView3d = (v: View3D | null) => { view = v; };
