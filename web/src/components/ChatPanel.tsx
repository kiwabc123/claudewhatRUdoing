// The chat column: who you talk to, the conversation, the message box and the folder bar.
import { memo, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { AGENT_IDS, useStore } from '../store';
import { startChat, switchAgent, useChat, type ChatMessage } from '../chat';
import { md, copyText, IMAGE_LABEL } from '../markdown';
import { fmt } from '../legacy/util.js';
import { CHAT_TEXT } from './chatText';
import { AskForm } from './AskForm';
import { CwdBar } from './CwdBar';
import { useImages } from './Images';

export function ChatPanel() {
  const agent = useChat(s => s.agent);
  const images = useImages();
  const [dragging, setDragging] = useState(false);
  const chatEl = useRef<HTMLDivElement>(null), depth = useRef(0);
  useEffect(() => { startChat(); }, []);

  // drop images anywhere on the chat; elsewhere, stop the browser from opening them instead
  useEffect(() => {
    const over = (ev: DragEvent) => {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      ev.dataTransfer!.dropEffect = chatEl.current?.contains(ev.target as Node) ? 'copy' : 'none';
    };
    const drop = (ev: DragEvent) => { if (hasFiles(ev)) ev.preventDefault(); };
    addEventListener('dragover', over);
    addEventListener('drop', drop);
    return () => { removeEventListener('dragover', over); removeEventListener('drop', drop); };
  }, []);

  return (
    <div id="chatcol" className={agent === 'codex' ? 'codex-chat' : undefined}>
      <div className="sectionhead">
        <h2 id="talktitle">Talk to {CHAT_TEXT[agent].name}</h2>
        {/* real links, so a new tab or window still works; a plain click swaps the chat in place */}
        <nav className="chat-switch" aria-label="Chat assistant">
          {AGENT_IDS.map(a => (
            <a key={a} id={'talk-' + a} href={'?agent=' + a} aria-current={a === agent ? 'page' : undefined}
               onClick={e => {
                 if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                 e.preventDefault();
                 switchAgent(a);
               }}>{CHAT_TEXT[a].name}</a>
          ))}
        </nav>
      </div>
      <div id="chat" ref={chatEl} className={dragging ? 'dragging' : undefined}
           onDragEnter={e => { if (hasFiles(e)) { depth.current++; setDragging(true); } }}
           onDragLeave={e => { if (hasFiles(e) && --depth.current <= 0) { depth.current = 0; setDragging(false); } }}
           onDrop={e => {
             if (!hasFiles(e)) return;
             e.preventDefault();
             depth.current = 0;
             setDragging(false);
             images.add(e.dataTransfer.files);
           }}>
        <Messages />
        <Working />
        <AskForm images={images} />
        <CwdBar />
      </div>
    </div>
  );
}

const hasFiles = (ev: { dataTransfer: DataTransfer | null }) => [...(ev.dataTransfer?.types || [])].includes('Files');

function Messages() {
  const messages = useChat(s => s.messages), agent = useChat(s => s.agent);
  const box = useRef<HTMLDivElement>(null), atBottom = useRef(true);
  // follow new messages, unless you've scrolled up to read
  useLayoutEffect(() => {
    if (atBottom.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [messages]);
  return (
    <div id="msgs" aria-live="polite" ref={box} onClick={copyCode}
         onScroll={e => { const b = e.currentTarget; atBottom.current = b.scrollHeight - b.scrollTop - b.clientHeight < 40; }}>
      {messages.map(m => <Message key={m.key} m={m} markdown={m.role === agent} />)}
    </div>
  );
}

const WHO: Partial<Record<ChatMessage['role'], string>> = { you: 'You', claude: 'Claude', codex: 'Codex', error: 'Error' };

// memo: a message never changes, so only new ones are rendered (and their Markdown parsed)
const Message = memo(function Message({ m, markdown }: { m: ChatMessage; markdown: boolean }) {
  return (
    <div className={'msg ' + m.role}>
      {WHO[m.role] && <span className="who">{WHO[m.role] + ', ' + fmt(m.ts)}</span>}
      {markdown ? <div className="body md" dangerouslySetInnerHTML={{ __html: md(m.text) }} />
        : m.role === 'you' ? <div className="body"><ImageRefs text={m.text} /></div>
        : <div className="body">{m.text}</div>}
    </div>
  );
});

// your messages show a small thumbnail for each image label, linked to the full image
function ImageRefs({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const m of text.matchAll(IMAGE_LABEL)) {
    parts.push(text.slice(at, m.index));
    parts.push(
      <a key={m.index} className="imgref" href={'/image/' + m[1]} target="_blank">
        <img src={'/image/' + m[1]} alt="" onError={e => { e.currentTarget.style.display = 'none'; }} />{m[0]}
      </a>);
    at = m.index! + m[0].length;
  }
  parts.push(text.slice(at));
  return <>{parts}</>;
}

// the Copy button on code blocks in replies (they're rendered from Markdown, so one listener here)
const resetTimers = new WeakMap<HTMLElement, number>();
async function copyCode(ev: MouseEvent) {
  const btn = (ev.target as HTMLElement).closest<HTMLElement>('.copycode');
  if (!btn) return;
  const code = btn.parentElement?.querySelector('pre');
  const ok = !!code && await copyText(code.textContent || '');
  btn.textContent = ok ? 'Copied' : 'Copy failed';
  btn.classList.toggle('done', ok);
  clearTimeout(resetTimers.get(btn));
  resetTimers.set(btn, window.setTimeout(() => { btn.textContent = 'Copy'; btn.classList.remove('done'); }, 1500));
}

function Working() {
  const busy = useChat(s => s.busy), agent = useChat(s => s.agent);
  const now = useStore(s => s.agentNow[agent]);
  return (
    <div id="working" hidden={!busy}>
      {CHAT_TEXT[agent].name + ' is working. ' + (now && !now.idle ? now.text : 'Starting up…')}
    </div>
  );
}
