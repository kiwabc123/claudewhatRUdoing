// Under the message box: the folder the assistant works in, switching folder or saved chat,
// and copying a command that continues the chat in a terminal.
import { useEffect, useRef, useState } from 'react';
import { addMessage, apiFor, post, useChat } from '../chat';
import { copyText } from '../markdown';
import { ago } from '../util';
import type { AgentId } from '../store';
import { CHAT_TEXT } from './chatText';

export function CwdBar() {
  const agent = useChat(s => s.agent), cwd = useChat(s => s.cwd), session = useChat(s => s.session);
  const busy = useChat(s => s.busy), resumed = useChat(s => s.resumed);
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const text = CHAT_TEXT[agent];
  useEffect(() => setEditing(false), [agent]);   // the other assistant has its own folders and chats

  // `;` works in PowerShell and bash
  async function copyResume() {
    const cmd = `cd '${cwd.replaceAll("'", "''")}'; ${text.resumeCommand} ${session}`;
    if (await copyText(cmd)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } else {
      addMessage('note', 'Copy failed. Run this in a terminal to continue the chat:\n' + cmd);
    }
  }

  return (
    <div id="cwdbar">
      <span id="cwd" hidden={editing}>
        {cwd && text.name + ' works in ' + cwd + (resumed ? '. Follow-ups continue this chat.' : '')}
      </span>
      <button type="button" className="link" id="cwdedit" hidden={editing} disabled={busy}
              onClick={() => setEditing(true)}>Switch folder or chat</button>
      <button type="button" className="link" id="copyresume" hidden={!session} title={text.copyResume}
              onClick={copyResume}>{copied ? 'Copied. Paste it in a terminal' : 'Copy resume command'}</button>
      {editing && <FolderForm agent={agent} cwd={cwd} session={session} close={() => setEditing(false)} />}
    </div>
  );
}

interface SessionInfo { id: string; title: string; mtime: number }
interface Project { cwd: string; mtime: number; count: number }

function FolderForm({ agent, cwd, session, close }: { agent: AgentId; cwd: string; session: string; close: () => void }) {
  const [path, setPath] = useState(cwd);
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);   // null: none loaded (yet)
  const [pick, setPick] = useState('');
  const [projects, setProjects] = useState<Project[]>([]);
  const [picking, setPicking] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const loadedFor = useRef<string | null>(null), timer = useRef(0), alive = useRef(true);
  const api = apiFor(agent);

  // the saved chats of the folder typed so far (the last request wins)
  async function loadSessions(folder: string) {
    folder = folder.trim();
    if (folder === loadedFor.current) return;
    loadedFor.current = folder;
    setSessions(null);
    setPick('');
    if (!folder) return;
    try {
      const d: { sessions: SessionInfo[] } = await (await fetch(api + '/sessions?cwd=' + encodeURIComponent(folder))).json();
      if (folder !== loadedFor.current || !alive.current) return;   // the folder changed while loading
      setSessions(d.sessions);
      if (d.sessions.some(s => s.id === session)) setPick(session);
    } catch { /* leave just "Start a new chat" */ }
  }

  useEffect(() => {
    alive.current = true;   // again, after Strict Mode's trial unmount
    input.current?.focus();
    loadSessions(path);
    fetch(api + '/projects').then(r => r.json())
      .then((d: { projects: Project[] }) => { if (alive.current) setProjects(d.projects); })
      .catch(() => { /* typing a path still works */ });
    return () => { alive.current = false; clearTimeout(timer.current); };
  }, []);

  async function browse() {
    setPicking(true);
    try {
      const response = await fetch('/pick-folder', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cwd: path }),
      });
      if (!response.ok) throw new Error();
      const { path: picked } = await response.json();
      if (picked && alive.current) { setPath(picked); loadSessions(picked); }
    } catch {
      alert('Could not open the folder picker. Restart the viewer or type the path manually.');
    } finally {
      if (alive.current) setPicking(false);
    }
  }

  return (
    <form id="cwdform" onSubmit={async e => {
      e.preventDefault();
      if (pick === session && path.trim() === cwd) return close();   // already here
      if (await post(pick ? '/resume' : '/cwd', { path, session: pick })) close();
    }}>
      <label>Folder
        <input id="cwdinput" ref={input} list="projects" spellCheck={false} autoComplete="off" placeholder={CHAT_TEXT[agent].folder}
               value={path}
               onChange={e => {
                 setPath(e.target.value);
                 clearTimeout(timer.current);
                 const v = e.target.value;
                 timer.current = window.setTimeout(() => loadSessions(v), 300);
               }}
               onBlur={e => loadSessions(e.target.value)} />
      </label>
      <button type="button" id="cwdbrowse" disabled={picking} onClick={browse}>Select folder</button>
      <datalist id="projects">
        {projects.map(p => <option key={p.cwd} value={p.cwd} label={ago(p.mtime) + ', ' + p.count + ' chats'} />)}
      </datalist>
      <label>Chat
        <select id="sessionpick" value={pick} onChange={e => setPick(e.target.value)}>
          <option value="">{sessions && !sessions.length ? 'Start a new chat (no saved chats in this folder)' : 'Start a new chat'}</option>
          {sessions?.map(s => (
            <option key={s.id} value={s.id}>{s.title + ' (' + ago(s.mtime) + (s.id === session ? ', this chat' : '') + ')'}</option>
          ))}
        </select>
      </label>
      <button id="cwdopen">{pick ? 'Continue this chat' : 'Open'}</button>
      <button type="button" id="cwdcancel" onClick={close}>Cancel</button>
    </form>
  );
}
