// Turning message text into page content: a small Markdown renderer for replies, and
// thumbnails for the image labels in your own messages.

// Text is escaped first, so replies can't inject HTML.
const esc = s => s.replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
function inline(s) {
  const code = [];
  s = esc(s).replace(/`([^`]+)`/g, (_, c) => '\u0000' + (code.push(c) - 1) + '\u0000');
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
       .replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>')
       .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => '<code>' + code[i] + '</code>');
}
export function md(text) {
  const lines = text.replace(/\r/g, '').split('\n'), out = [];
  const isList = l => /^\s*([-*+]|\d+[.)])\s+/.test(l);
  const isBlock = l => /^(```|#{1,6}\s|>|\|)/.test(l) || isList(l);
  for (let i = 0; i < lines.length;) {
    const l = lines[i];
    if (/^```/.test(l)) {
      const buf = [];
      for (i++; i < lines.length && !/^```/.test(lines[i]); i++) buf.push(lines[i]);
      i++;
      out.push('<div class="codeblock"><button type="button" class="copycode" aria-label="Copy code">Copy</button>' +
               '<pre><code>' + esc(buf.join('\n')) + '</code></pre></div>');
    } else if (/^#{1,6}\s/.test(l)) {
      out.push('<p class="h">' + inline(l.replace(/^#+\s*/, '')) + '</p>'); i++;
    } else if (/^>/.test(l)) {
      const buf = [];
      for (; i < lines.length && /^>/.test(lines[i]); i++) buf.push(inline(lines[i].replace(/^>\s?/, '')));
      out.push('<blockquote>' + buf.join('<br>') + '</blockquote>');
    } else if (/^\|/.test(l)) {
      const buf = [];
      for (; i < lines.length && /^\|/.test(lines[i]); i++) buf.push(lines[i]);
      const cells = r => r.replace(/^\||\|$/g, '').split('|').map(c => inline(c.trim()));
      const body = buf.filter((r, k) => !(k === 1 && /^[|\s:-]+$/.test(r)));
      out.push('<table>' + body.map((r, k) => '<tr>' + cells(r).map(c => k ? `<td>${c}</td>` : `<th>${c}</th>`).join('') + '</tr>').join('') + '</table>');
    } else if (isList(l)) {
      const ordered = /^\s*\d/.test(l), buf = [];
      for (; i < lines.length && (isList(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && buf.length)); i++) {
        if (isList(lines[i])) buf.push(inline(lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, '')));
        else buf[buf.length - 1] += ' ' + inline(lines[i].trim());
      }
      const tag = ordered ? 'ol' : 'ul';
      out.push(`<${tag}>` + buf.map(x => `<li>${x}</li>`).join('') + `</${tag}>`);
    } else if (!l.trim()) {
      i++;
    } else {
      const buf = [];
      for (; i < lines.length && lines[i].trim() && !isBlock(lines[i]); i++) buf.push(inline(lines[i]));
      out.push('<p>' + buf.join('<br>') + '</p>');
    }
  }
  return out.join('');
}

// ---------- the Copy button on code blocks ----------
// One listener for every code block, including ones added later. The page is served from
// localhost, so the clipboard API is available; the textarea is a fallback for older browsers.
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed; opacity:0';
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) {}
  ta.remove();
  return ok;
}
document.addEventListener('click', async ev => {
  const btn = ev.target.closest && ev.target.closest('.copycode');
  if (!btn) return;
  const code = btn.parentNode.querySelector('pre');
  const ok = code && await copyText(code.textContent);
  btn.textContent = ok ? 'Copied' : 'Copy failed';
  btn.classList.toggle('done', !!ok);
  clearTimeout(btn._t);
  btn._t = setTimeout(() => { btn.textContent = 'Copy'; btn.classList.remove('done'); }, 1500);
});
const copyCss = document.createElement('style');
copyCss.textContent = `
  .codeblock { position:relative; }
  .codeblock pre { padding-right:64px; }
  .codeblock .copycode { position:absolute; top:6px; right:6px; z-index:1; padding:2px 8px; font-size:11px;
    border-radius:6px; border:1px solid var(--line, #444); background:var(--panel, #262624); color:var(--muted, #aaa);
    cursor:pointer; opacity:.85; }
  .codeblock .copycode:hover, .codeblock .copycode:focus-visible { opacity:1; color:var(--text, #eee); }
  .codeblock .copycode.done { color:#4caf7d; border-color:#4caf7d; }
`;
document.head.appendChild(copyCss);

// same pattern as IMAGE_LABEL in viewer.py; no "#", so Claude Code's own "[Image #1]" is left alone
const IMAGE_LABEL = /\[Image (\d+)(?::[^\]\n]*)?\]/g;

// your messages show a small thumbnail for each image label, linked to the full image
export function withImageRefs(el, text) {
  let at = 0;
  for (const m of text.matchAll(IMAGE_LABEL)) {
    el.append(text.slice(at, m.index));
    const a = document.createElement('a');
    a.className = 'imgref'; a.href = '/image/' + m[1]; a.target = '_blank';
    const img = document.createElement('img');
    img.src = a.href; img.alt = ''; img.onerror = () => img.remove();
    a.append(img, m[0]);
    el.append(a);
    at = m.index + m[0].length;
  }
  el.append(text.slice(at));
}
