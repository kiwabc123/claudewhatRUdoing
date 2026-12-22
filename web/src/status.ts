// The header's status line, each agent's latest status (the chat box's "is working" line)
// and the connection state, kept in the store for <Header> and <ChatPanel>.
import { roomOf, agentOf, AGENTS } from './legacy/rooms.js';
import { getState, setState, type AgentId } from './store';

interface Event { status?: string; detail?: string; agent?: string; tool?: string }

export function setNow(e: Event) {
  const room = roomOf(e)!, a = agentOf(e) as AgentId;
  const text = e.status === 'finished' ? 'Idle in the lounge, waiting for you'
    : e.status === 'prompt' ? 'Reading your request at the front desk'
    : `Working in the ${room.name.toLowerCase()}` + (e.detail ? ': ' + e.detail : '');
  const idle = e.status === 'finished';
  setState({
    now: { text: a === 'claude' ? text : AGENTS[a].name + ': ' + text, idle },
    agentNow: { ...getState().agentNow, [a]: { text, idle } },
  });
}

export function setConnected(ok: boolean) {
  setState({ connected: ok });
}
