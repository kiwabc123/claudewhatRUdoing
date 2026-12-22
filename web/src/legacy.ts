// Starts the page code still in ./legacy, and gives components what they need from it.
// Components must not import those modules directly: each looks up its elements when it loads,
// so it may only load after React has rendered the page.
import { setState, type AgentId } from './store';
import type { LogGroup } from './legacyTypes';

export interface LegacyApi {
  /** the activity log's requests, oldest first, changed in place as events arrive */
  groups: LogGroup[];
  allChars(): { a: AgentId; el: HTMLElement }[];
  /** POST to the chat API of whichever agent the chat box talks to; false if it failed */
  post(path: string, body?: object): Promise<boolean>;
  /** empties the log here and in viewer.py */
  clearAll(): Promise<void>;
  /** who the chat box talks to right now */
  chatAgent(): AgentId;
}

/** null until the page code has started */
export let legacy: LegacyApi | null = null;

let started = false;
export async function startLegacy() {
  if (started) return;
  started = true;
  await import('./legacy/main.js');
  const [log, office2d, chat, events, agent] = await Promise.all([
    import('./legacy/log.js'), import('./legacy/office2d.js'), import('./legacy/chat.js'),
    import('./legacy/events.js'), import('./legacy/agent.js'),
  ]);
  legacy = {
    groups: log.groups,
    allChars: office2d.allChars,
    post: chat.post,
    clearAll: events.clearAll,
    chatAgent: () => agent.chatAgent as AgentId,
  };
  // the 3D office is optional: if it fails, the 2D rooms stay
  try {
    await import('./legacy/office3d.js');
    setState({ has3d: true });
  } catch (err) {
    console.error('3D office failed to load', err);
  }
}
