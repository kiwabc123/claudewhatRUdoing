// Each character works through a queue of stops, so quick actions are still visible: each stop
// is shown for at least 0.9s, and the next one waits until the character has walked there.
// A long backlog makes it hurry and skip ahead. Claude and Codex move independently.
import { allChars, place } from './office';
import { showCard } from './cards';
import { replay } from '../replay';

let timer: ReturnType<typeof setInterval> | undefined;

/** starts the walks; returns a function that stops them */
export function startMovement() {
  clearInterval(timer);
  timer = setInterval(() => {
    for (const c of allChars()) {
      if (replay.on) { if (c.queue.length > 8) c.queue.splice(0, c.queue.length - 4); continue; }   // live moves wait
      if (!c.queue.length || performance.now() < c.nextStepAt) continue;
      if (c.queue.length > 8) c.queue.splice(0, c.queue.length - 4);
      const step = c.queue.shift()!;
      const walkMs = place(c.a, step.room, true, c.queue.length > 2, step.file);
      showCard(c.a, step.key);
      c.nextStepAt = performance.now() + Math.max(900, walkMs + 300);
    }
  }, 100);
  return () => clearInterval(timer);
}
