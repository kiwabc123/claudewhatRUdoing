// The header's status line and connection state (shown by <Header>), and each agent's latest
// status for the chat box's "is working" line.
import { roomOf, agentOf, AGENTS } from './legacy/rooms.js';
import { setState, type AgentId } from './store';

interface Event { status?: string; detail?: string; agent?: string; tool?: string }

/** latest status of each agent, for the chat box's "is working" line */
export const nowBy: Partial<Record<AgentId, { text: string; idle: boolean }>> = {};
const listeners: (() => void)[] = [];
export const onStatusChange = (fn: () => void) => { listeners.push(fn); };

export function setNow(e: Event) {
  const room = roomOf(e)!, a = agentOf(e) as AgentId;
  const text = e.status === 'finished' ? 'Idle in the lounge, waiting for you'
    : e.status === 'prompt' ? 'Reading your request at the front desk'
    : `Working in the ${room.name.toLowerCase()}` + (e.detail ? ': ' + e.detail : '');
  const idle = e.status === 'finished';
  nowBy[a] = { text, idle };
  setState({ now: { text: a === 'claude' ? text : AGENTS[a].name + ': ' + text, idle } });
  for (const fn of listeners) fn();
}

export function setConnected(ok: boolean) {
  setState({ connected: ok });
}
