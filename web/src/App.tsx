import { useEffect } from 'react';
import { startLegacy } from './legacy';
import { Header } from './components/Header';
import { Toolbar } from './components/Toolbar';
import { Workspace } from './components/Workspace';

// The move to React goes a panel at a time. The header, toolbar (with the agents' badges) and the
// Workspace dialog are components; the rest is still markup here that the original page code in
// ./legacy (plain ES modules that find their elements by id) runs after the first render.
// App itself has no state, so it never re-renders over what that code changes: components that
// change read the shared store (./store) themselves.

export function App() {
  useEffect(() => { startLegacy(); }, []);
  return (
    <>
      <Header />

      <div id="stage">
        <div id="officecol">
          <Toolbar />
          <div id="office3d" role="img" aria-label="3D office"></div>
          <div id="office"></div>
        </div>

        <div id="chatcol">
          <div className="sectionhead">
            <h2 id="talktitle">Talk to Claude</h2>
            <nav className="chat-switch" aria-label="Chat assistant">
              <a id="talk-claude" href="?agent=claude">Claude</a>
              <a id="talk-codex" href="?agent=codex">Codex</a>
            </nav>
          </div>
          <div id="chat">
            <div id="msgs" aria-live="polite"></div>
            <div id="working" hidden></div>
            <form id="ask">
              <ul id="cmdmenu" role="listbox" aria-label="Skills and commands" hidden></ul>
              <textarea id="prompt" rows={1} aria-label="Message to Claude" aria-controls="cmdmenu"
                        aria-expanded="false" aria-autocomplete="list"
                        placeholder="Message Claude or type / for commands"></textarea>
              <span className="keys">Enter to send · Shift+Enter for a new line</span>
              <select id="mode" aria-label="What Claude may do without asking">
                <option value="default">Skip unapproved actions</option>
                <option value="acceptEdits">Allow edits</option>
                <option value="auto">Auto</option>
                <option value="plan">Plan only</option>
              </select>
              <button className="primary" id="send">Send</button>
              <button type="button" id="stop" hidden>Stop</button>
              <button type="button" id="newchat" disabled>New chat</button>
              <div id="drop">
                <ul id="imgs" aria-label="Your images"></ul>
                {/* agent.js swaps this first text node's wording between Claude and Codex */}
                <p id="drophint">
                  {'Drop or paste images here, then copy a label into your message so Claude looks at that image. '}
                  <button type="button" className="link" id="browse">Choose images</button>
                </p>
                <input type="file" id="imgfile" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden />
              </div>
            </form>
            <div id="cwdbar">
              <span id="cwd"></span>
              <button type="button" className="link" id="cwdedit">Switch folder or chat</button>
              <button type="button" className="link" id="copyresume" hidden
                      title="Copies a command that opens this chat in Claude Code in your terminal">Copy resume command</button>
              <form id="cwdform" hidden>
                <label>Folder
                  <input id="cwdinput" list="projects" spellCheck={false} autoComplete="off"
                         placeholder="Pick a folder you've used Claude in, or type a path" />
                </label>
                <button type="button" id="cwdbrowse">Select folder</button>
                <datalist id="projects"></datalist>
                <label>Chat
                  <select id="sessionpick"><option value="">Start a new chat</option></select>
                </label>
                <button id="cwdopen">Open</button>
                <button type="button" id="cwdcancel">Cancel</button>
              </form>
            </div>
          </div>
        </div>
      </div>

      <div className="sectionhead">
        <h2>Activity log</h2>
        <input id="search" type="search" placeholder="Search the log" aria-label="Search the log" />
        <select id="filter" aria-label="Show">
          <option value="all">All actions</option>
          <option value="failed">Failed only</option>
          <option value="running">Still running</option>
        </select>
      </div>
      <div id="empty">No activity yet. Ask Claude something above, or start a task in Claude Code.</div>
      <div id="nomatch" hidden>Nothing in the log matches this search or filter.</div>
      <div id="feed"></div>

      <Workspace />
    </>
  );
}
