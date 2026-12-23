// The chat box's state: who you talk to, the conversation, the draft and the permission mode.
// Prompts run as a background `claude -p` (or `codex exec`) in viewer.py; replies are polled
// from /chat (or /codex/chat) every second. <ChatPanel> shows it; Workspace uses it too.
import { useSyncExternalStore } from 'react';
import type { AgentId } from './store';

export type Role = 'you' | 'claude' | 'codex' | 'error' | 'note';
export interface ChatMessage { role: Role; text: string; ts: number; key: number }
export type Mode = 'default' | 'acceptEdits' | 'auto' | 'plan';

export interface ChatState {
  agent: AgentId;
  messages: ChatMessage[];
  /** a reply is being written */
  busy: boolean;
  /** the folder the agent works in, and the saved chat follow-ups continue (if any) */
  cwd: string;
  session: string;
  resumed: boolean;
  draft: string;
  mode: Mode;
}

const agentInUrl = (): AgentId =>
  new URLSearchParams(location.search).get('agent') === 'codex' ? 'codex' : 'claude';

let state: ChatState = {
  agent: agentInUrl(), messages: [], busy: false, cwd: '', session: '', resumed: false, draft: '', mode: 'default',
};
const listeners = new Set<() => void>();
function set(patch: Partial<ChatState>) {
  state = { ...state, ...patch };
  for (const fn of listeners) fn();
}
export const getChat = () => state;
export function useChat<T>(select: (s: ChatState) => T): T {
  return useSyncExternalStore(fn => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => select(state));
}

/** where this agent's chat API lives in viewer.py */
export const apiFor = (a: AgentId) => a === 'codex' ? '/codex' : '';

let key = 0;
export function addMessage(role: Role, text: string, ts = Date.now() / 1000) {
  set({ messages: [...state.messages, { role, text, ts, key: ++key }] });
}
export const setDraft = (draft: string) => set({ draft });
export const setMode = (mode: Mode) => set({ mode });
export const focusPrompt = () => document.getElementById('prompt')?.focus();

// ---------- polling ----------
let epoch = 0;          // bumped whenever the chat on screen is replaced; late replies are dropped
let next = 0;           // how many of the server's messages we have
let polling = false, again = false;

interface ChatSnapshot {
  messages: { role: Role; text: string; ts: number }[];
  next: number; busy: boolean; cwd: string; session: string | null; resumed: boolean;
}

async function pollOnce(): Promise<void> {
  const mine = epoch;
  let d: ChatSnapshot;
  try {
    d = await (await fetch(apiFor(state.agent) + '/chat?since=' + next)).json();
  } catch {
    return;   // the event poll already shows that the viewer is offline
  }
  if (mine !== epoch) return;
  if (d.next < next) {   // a new chat started in viewer.py
    next = 0;
    set({ messages: [] });
    return pollOnce();
  }
  next = d.next;
  const added = d.messages.map(m => ({ ...m, key: ++key }));
  set({ messages: added.length ? [...state.messages, ...added] : state.messages,
        busy: d.busy, cwd: d.cwd, session: d.session || '', resumed: d.resumed });
}

/** Check for new messages now. If a check is already running, another follows it, so a reply
 *  to something just done is never missed (or left waiting for the next second). */
export async function poll() {
  if (polling) { again = true; return; }
  polling = true;
  try {
    do { again = false; await pollOnce(); } while (again);
  } finally {
    polling = false;
  }
}

function forgetChat() {
  epoch++;
  next = 0;
  set({ messages: [], busy: false, cwd: '', session: '', resumed: false });
}

/** polls every second and follows Back / Forward; returns a function that stops both */
export function startChat() {
  poll();   // a check already running is followed by one more, never run twice at once
  const timer = setInterval(poll, 1000);
  const onPop = () => switchAgent(agentInUrl(), false);   // browser Back / Forward
  addEventListener('popstate', onPop);
  return () => { clearInterval(timer); removeEventListener('popstate', onPop); };
}

/** Talk to the other assistant. Only the chat panel changes: the office and log keep running. */
export function switchAgent(a: AgentId, pushUrl = true) {
  if (a === state.agent) return;
  if (pushUrl) history.pushState(null, '', '?agent=' + a);
  set({ agent: a });
  forgetChat();
  poll();
}

// ---------- actions ----------
const OLD_VIEWER = 'The running viewer.py is an older version. Stop it (Ctrl+C) and start it again.';

/** POST to the current agent's chat API; shows any error in the chat. False if it failed. */
export async function post(path: string, body: object = {}): Promise<boolean> {
  try {
    const r = await fetch(apiFor(state.agent) + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const d: { error?: string | null } = await r.json().catch(() => ({ error: OLD_VIEWER }));
    if (!d.error && ['/resume', '/new', '/cwd'].includes(path)) forgetChat();
    if (d.error) addMessage('error', d.error);
    return !d.error;
  } catch {
    addMessage('error', 'The viewer is offline. Start viewer.py again.');
    return false;
  } finally {
    poll();
  }
}

/** Send the draft. Workspace's task queue hears about it through the office:sent event. */
export async function send() {
  const text = state.draft.trim(), agent = state.agent;
  if (!text) return;
  if (await post('/ask', { prompt: text, mode: state.mode })) {
    set({ draft: '' });
    window.dispatchEvent(new CustomEvent('office:sent', { detail: { agent, text } }));
  }
}
