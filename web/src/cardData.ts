// An action's card data: its start and finish events merged under one key, so a card that is
// already showing updates in place. Used by the office's cards (legacy/cards.js) and replays.
import type { LogEvent } from './log';

export type CardData = LogEvent & { info: Record<string, unknown> };

/** the key an event's card is kept under: its action's id, or its prompt */
export const cardKeyOf = (e: LogEvent) => e.status === 'prompt' ? 'prompt:' + e.ts : e.id || 'ts:' + e.ts;

export const mergeCard = (old: CardData | null | undefined, e: LogEvent): CardData =>
  old ? { ...old, ...e, tool: old.tool || e.tool, info: { ...old.info, ...e.info } }
      : { ...e, info: { ...e.info } };
