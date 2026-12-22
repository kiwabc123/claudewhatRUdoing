// Typed calls to viewer.py used by the React components. Paths are relative, so they work both
// from viewer.py itself and from the Vite dev server, which forwards them.
import type { AgentId } from './store';

export interface ChatSearchResult {
  agent: AgentId;
  session: string;
  /** the folder the chat worked in */
  path: string;
  excerpt: string;
  /** the chat's last few messages, "role: text" */
  recent: string[];
  mtime: number;
}
export interface ChatSearch { results: ChatSearchResult[]; more: boolean }

export async function searchChats(q: string, offset: number, signal?: AbortSignal): Promise<ChatSearch> {
  const response = await fetch('/workspace?' + new URLSearchParams({ q, offset: String(offset) }), { signal });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.json();
}

export interface AgentUsage {
  session: string;
  mtime?: number;
  input?: number | null;
  output?: number | null;
  /** Codex only: share of the rate limit used, and when it resets (epoch seconds) */
  percent?: number | null;
  reset?: number | null;
}
export type Usage = Partial<Record<AgentId, AgentUsage>> & { error?: string };

export class UsageError extends Error {}

export async function readUsage(signal?: AbortSignal): Promise<Usage> {
  let response: Response;
  try {
    response = await fetch('/workspace/usage', { signal });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new UsageError('Couldn’t reach the viewer. Check that office.cmd is still running.');
  }
  if (response.status === 404)
    throw new UsageError('This viewer was started before usage tracking was added. Restart office.cmd to see token usage.');
  let data: Usage;
  try {
    if (!response.ok) throw new Error('HTTP ' + response.status);
    data = await response.json();
  } catch (err) {
    throw new UsageError('Couldn’t read usage records (' + (err as Error).message + ').');
  }
  if (data.error) throw new UsageError('Couldn’t read usage records: ' + data.error);
  return data;
}
