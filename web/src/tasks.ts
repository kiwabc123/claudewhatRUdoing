// The Workspace's task queue, saved in this browser under the same key as before the move to React.
import type { AgentId } from './store';

export interface Task { id: string; text: string; agent: AgentId; blocked?: boolean }
const KEY = 'office.taskQueue';

export function loadTasks(): Task[] {
  try {
    const tasks = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(tasks) ? tasks : [];
  } catch {
    return [];
  }
}
export function saveTasks(tasks: Task[]) {
  try { localStorage.setItem(KEY, JSON.stringify(tasks)); } catch { /* private mode */ }
}

// A task opened in the chat leaves the queue once it is actually sent (chat.js fires office:sent).
let pending: Task | null = null;
export const setPendingTask = (task: Task) => { pending = task; };
window.addEventListener('office:sent', ev => {
  const { agent, text } = (ev as CustomEvent<{ agent: AgentId; text: string }>).detail;
  if (pending?.agent !== agent || pending.text !== text) return;
  const id = pending.id;
  saveTasks(loadTasks().filter(t => t.id !== id));
  pending = null;
});
