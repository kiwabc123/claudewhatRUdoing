// An action's card data: its start and finish events merged under one key, so a card that is
// already showing updates in place. Used by the office's cards (office/cards.ts) and replays.
import type { LogEvent } from './log';

export type CardData = LogEvent & { info: Record<string, unknown> };

/** the key an event's card is kept under: its action's id, or its prompt */
export const cardKeyOf = (e: LogEvent) => e.status === 'prompt' ? 'prompt:' + e.ts : e.id || 'ts:' + e.ts;

export const mergeCard = (old: CardData | null | undefined, e: LogEvent): CardData =>
  old ? { ...old, ...e, tool: old.tool || e.tool, info: { ...old.info, ...e.info } }
      : { ...e, info: { ...e.info } };

/** the details hooks and codex_watcher.py add to an event (all optional) */
export interface EventInfo {
  path?: string; rel?: string;
  /** Write: a new file; Edit: how many edits, lines added and removed, and some of them */
  new?: boolean; edits?: number; add?: number; rm?: number; minus?: string[]; plus?: string[];
  /** Bash and PowerShell: the command, its description, folder and the first lines of output */
  cmd?: string; desc?: string; bg?: boolean; cwd?: string; out?: string[];
}
export const infoOf = (e: { info?: Record<string, unknown> }) => (e.info || {}) as EventInfo;
