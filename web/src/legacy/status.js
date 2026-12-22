// The header's status line and connection dot.
import { $ } from './util.js';
import { roomOf, agentOf, AGENTS } from './rooms.js';

let nowText = '', nowIdle = true, offline = false;
export const nowBy = {};   // latest status of each agent, for the chat box's "is working" line
const listeners = [];
export const onStatusChange = fn => listeners.push(fn);

export function setNow(e) {
  const room = roomOf(e), a = agentOf(e);
  const text = e.status === 'finished' ? 'Idle in the lounge, waiting for you'
    : e.status === 'prompt' ? 'Reading your request at the front desk'
    : `Working in the ${room.name.toLowerCase()}` + (e.detail ? ': ' + e.detail : '');
  nowIdle = e.status === 'finished';
  nowText = a === 'claude' ? text : AGENTS[a].name + ': ' + text;
  nowBy[a] = { text, idle:nowIdle };
  $('now').textContent = nowText;
  $('now').className = nowIdle ? 'idle' : '';
  for (const fn of listeners) fn();
}

export function setConnected(ok) {
  if (ok) {
    $('live').className = 'dot live';
    $('live').title = 'Connected to the viewer';
    if (offline) {                                   // back online: put the real status back
      offline = false;
      $('now').textContent = nowText || 'Waiting for activity';
      $('now').className = nowText && !nowIdle ? '' : 'idle';
    }
  } else {
    offline = true;
    $('live').className = 'dot';
    $('live').title = 'Not connected to the viewer';
    $('now').textContent = 'Viewer offline. Start viewer.py again to reconnect.';
    $('now').className = 'idle';
  }
}
