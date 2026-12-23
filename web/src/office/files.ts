// The files Claude and Codex have read or changed since the log was last cleared, for the 3D
// code city: one block per file, grouped by folder. Built from the events alone, so it works
// for any project without asking the server for a file list.
import { splitPath } from '../util';
import { agentOf } from './rooms';
import { view3d } from './view3d';
import { infoOf } from '../cardData';
import type { LogEvent } from '../log';
import type { AgentId } from '../store';

export interface FileRecord {
  key: string; name: string; folder: string;
  reads: number; edits: number; lines: number;
  /** who changed it last */
  agent: AgentId | null;
  created: boolean; deleted: boolean;
  /** last touched */
  ts: number;
}

export const files = new Map<string, FileRecord>();
const counted = new Set<string>();        // action ids already counted (an action logs a start and a finish)
const fileOfId = new Map<string, string>(); // action id -> file key, for finish events that don't repeat the path

const keyOf = (p: string) => splitPath(p).join('/').toLowerCase();   // Windows paths: \ or /, any case

/** Records the file an event is about and returns its key, or null when it isn't about a file. */
export function trackFile(e: LogEvent, room: string): string | null {
  if (room !== 'library' && room !== 'coding') return null;
  const i = infoOf(e), p = i.rel || i.path;
  if (!p) return (e.id && fileOfId.get(e.id)) || null;
  const key = keyOf(p), parts = splitPath(p);
  let f = files.get(key);
  if (!f) {
    f = { key, name: parts[parts.length - 1] || p, folder: parts.slice(0, -1).join('/'),
          reads: 0, edits: 0, lines: 0, agent: null, created: false, deleted: false, ts: e.ts };
    files.set(key, f);
  }
  if (e.id) {
    fileOfId.set(e.id, key);
    if (counted.has(e.id)) return key;
    counted.add(e.id);
  }
  f.ts = Math.max(f.ts || 0, e.ts || 0);   // last touched, for the city's "recent" colours and labels
  if (room === 'library') f.reads++;
  else {
    f.edits++;
    f.lines += (i.add || 0) + (i.rm || 0);
    f.agent = agentOf(e);
    if (e.tool === 'Write' && i.new) f.created = true;
    f.deleted = e.tool === 'Delete';
  }
  view3d()?.file(f);
  return key;
}

/** The file key of an event without counting it (for replays of earlier requests) */
export function fileKeyFor(e: LogEvent, room: string): string | null {
  if (room !== 'library' && room !== 'coding') return null;
  const i = infoOf(e), p = i.rel || i.path;
  return p ? keyOf(p) : (e.id && fileOfId.get(e.id)) || null;
}

export function clearFiles() {
  files.clear(); counted.clear(); fileOfId.clear();
  view3d()?.clearFiles();
}
