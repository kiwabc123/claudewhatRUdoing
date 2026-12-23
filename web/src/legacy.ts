// Starts the page code still in ./legacy (the 2D and 3D office), and gives the rest of the page
// what it needs from it. Nothing else may import those modules directly: each looks up its
// elements when it loads, so it may only load after React has rendered the page.
import { setState, type AgentId } from './store';
import type { CardData } from './cardData';
import type { LogEvent } from './log';

export interface OfficeChar {
  a: AgentId;
  el: HTMLElement;
  /** the room it stands in, the file it's at (3D), and the card it shows */
  current: string;
  file: string | null;
  shownKey: string | null;
}

export interface LegacyApi {
  allChars(): OfficeChar[];
  /** walk a character to a room (and file); returns how long the 3D walk takes (ms) */
  place(a: AgentId, room: string, animate: boolean, hurry?: boolean, file?: string | null): number;
  /** show the card kept under `key` above a character (null: none) */
  showCard(a: AgentId, key: string | null): void;
  /** show a card built from merged events (replays) */
  showCardData(a: AgentId, card: CardData | null): void;
  /** the file an event is about, without counting it */
  fileKeyFor(e: LogEvent, room: string): string | null;
  /** empties the log here and in viewer.py */
  clearAll(): Promise<void>;
}

/** null until the page code has started */
export let legacy: LegacyApi | null = null;

let started = false;
export async function startLegacy() {
  if (started) return;
  started = true;
  await import('./legacy/main.js');
  const [office2d, cards, files, events] = await Promise.all([
    import('./legacy/office2d.js'), import('./legacy/cards.js'), import('./legacy/files.js'), import('./events'),
  ]);
  legacy = {
    allChars: office2d.allChars,
    place: office2d.place,
    showCard: cards.showCard,
    showCardData: cards.showCardData,
    fileKeyFor: files.fileKeyFor,
    clearAll: events.clearAll,
  };
  // the 3D office is optional: if it fails, the 2D rooms stay
  try {
    await import('./legacy/office3d.js');
    setState({ has3d: true });
  } catch (err) {
    console.error('3D office failed to load', err);
  }
}
