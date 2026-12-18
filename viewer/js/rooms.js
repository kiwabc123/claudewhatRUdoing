// Which room each tool sends a character to, and who the characters are.

export const ROOMS = [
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
  { id:'meeting',  icon:'🗂️', name:'Planning room',  what:'Plans, to-dos, helpers',
    tools:['TodoWrite','TaskCreate','TaskUpdate','TaskList','TaskGet','Task','Agent',
           'EnterPlanMode','ExitPlanMode','Skill','SendMessage'] },
  { id:'phone',    icon:'📞', name:'Phone booth',    what:'Asking you / connectors',
    tools:['AskUserQuestion'], prefix:'mcp__' },
  { id:'workshop', icon:'🧰', name:'Workshop',       what:'Other tools' },
  { id:'lounge',   icon:'☕', name:'Lounge',         what:'Done, waiting for you' },
];

export function roomFor(e) {
  if (e.status === 'prompt')   return 'desk';
  if (e.status === 'finished') return 'lounge';
  const t = e.tool || '';
  for (const r of ROOMS) {
    if (r.tools && r.tools.includes(t)) return r.id;
    if (r.prefix && t.startsWith(r.prefix)) return r.id;
  }
  return 'workshop';
}
export const roomOf = e => ROOMS.find(r => r.id === roomFor(e));

// who did it: Claude, or Codex (events from codex_watcher.py carry agent:"codex")
export const AGENTS = {
  claude: { name:'Claude', color:'#d97757', glyph:'✻' },
  codex:  { name:'Codex',  color:'#3f7fd9', glyph:'❖', dx:-50 },   // dx: stands beside Claude, not on him
};
export const agentOf = e => e.agent === 'codex' ? 'codex' : 'claude';
