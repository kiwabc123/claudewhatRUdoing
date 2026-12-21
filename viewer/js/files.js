// The files Claude and Codex have read or changed since the log was last cleared, for the 3D
// code city: one block per file, grouped by folder. Built from the events alone, so it works
// for any project without asking the server for a file list.
import { splitPath } from './util.js';
import { agentOf } from './rooms.js';

export const files = new Map();   // key -> { key, name, folder, reads, edits, lines, agent, created, deleted }
const counted = new Set();        // action ids already counted (an action logs a start and a finish)
const fileOfId = new Map();       // action id -> file key, for finish events that don't repeat the path

const keyOf = p => splitPath(p).join('/').toLowerCase();   // Windows paths: \ or /, any case

// Records the file an event is about and returns its key, or null when it isn't about a file.
export function trackFile(e, room) {
  if (room !== 'library' && room !== 'coding') return null;
  const i = e.info || {}, p = i.rel || i.path;
  if (!p) return (e.id && fileOfId.get(e.id)) || null;
  const key = keyOf(p), parts = splitPath(p);
  let f = files.get(key);
  if (!f) {
    f = { key, name:parts[parts.length - 1] || p, folder:parts.slice(0, -1).join('/'),
          reads:0, edits:0, lines:0, agent:null, created:false, deleted:false, ts:e.ts };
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
  if (window.view3d && window.view3d.file) window.view3d.file(f);
  return key;
}

// The file key of an event without counting it (for replays of earlier requests)
export function fileKeyFor(e, room) {
  if (room !== 'library' && room !== 'coding') return null;
  const i = e.info || {}, p = i.rel || i.path;
  return p ? keyOf(p) : (e.id && fileOfId.get(e.id)) || null;
}

export function clearFiles() {
  files.clear(); counted.clear(); fileOfId.clear();
  if (window.view3d && window.view3d.clearFiles) window.view3d.clearFiles();
}
