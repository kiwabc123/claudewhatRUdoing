// Which room each tool sends a character to, and who the characters are.
import type { AgentId } from '../store';

export interface Room {
  id: string; icon: string; name: string; what: string;
  tools?: string[];
  /** tools whose names start with this go here too */
  prefix?: string;
}

export const ROOMS: Room[] = [
  { id:'desk',     icon:'🛎️', name:'Front desk',     what:'Reading your request' },
  { id:'search',   icon:'🔍', name:'Search room',    what:'Finding files & text',
    tools:['Grep','Glob','LS','ToolSearch','WebSearch'] },
  { id:'library',  icon:'📚', name:'Library',        what:'Reading files',
    tools:['Read','NotebookRead'] },
  { id:'coding',   icon:'💻', name:'Coding PC',      what:'Writing & editing code',
    tools:['Edit','MultiEdit','Write','NotebookEdit','Delete'] },
  { id:'terminal', icon:'🖥️', name:'Server room',    what:'Running commands',
    tools:['Bash','BashOutput','KillShell','KillBash','PowerShell','Monitor'] },
  { id:'web',      icon:'🌐', name:'Internet café',  what:'Reading web pages',
    tools:['WebFetch'] },
  // the rarely used kinds of work share one station: plans and helpers, asking you,
  // connectors, and any tool not listed elsewhere
  { id:'meeting',  icon:'🗂️', name:'Helpers',        what:'Plans, helpers, asking you, other tools',
    tools:['TodoWrite','TaskCreate','TaskUpdate','TaskList','TaskGet','Task','Agent',
           'EnterPlanMode','ExitPlanMode','Skill','SendMessage','AskUserQuestion'], prefix:'mcp__' },
  { id:'lounge',   icon:'☕', name:'Lounge',         what:'Done, waiting for you' },
];

interface RoutedEvent { status?: string; tool?: string; agent?: string }

export function roomFor(e: RoutedEvent): string {
  if (e.status === 'prompt')   return 'desk';
  if (e.status === 'finished') return 'lounge';
  const t = e.tool || '';
  for (const r of ROOMS) {
    if (r.tools && r.tools.includes(t)) return r.id;
    if (r.prefix && t.startsWith(r.prefix)) return r.id;
  }
  return 'meeting';
}
export const roomOf = (e: RoutedEvent) => ROOMS.find(r => r.id === roomFor(e))!;

// who did it: Claude, or Codex (events from codex_watcher.py carry agent:"codex")
export const AGENTS: Record<AgentId, { name: string; color: string; glyph: string; dx?: number }> = {
  claude: { name:'Claude', color:'#d97757', glyph:'✻' },
  codex:  { name:'Codex',  color:'#3f7fd9', glyph:'❖', dx:-50 },   // dx: stands beside Claude, not on him
};
export const agentOf = (e: { agent?: string }): AgentId => e.agent === 'codex' ? 'codex' : 'claude';
