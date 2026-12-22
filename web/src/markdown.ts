// A small Markdown renderer for replies. Text is escaped first, so replies can't inject HTML.
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

function inline(s: string) {
  const code: string[] = [];
  s = esc(s).replace(/`([^`]+)`/g, (_, c) => '\u0000' + (code.push(c) - 1) + '\u0000');
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
       .replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>')
       .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => '<code>' + code[+i] + '</code>');
}

export function md(text: string) {
  const lines = text.replace(/\r/g, '').split('\n'), out: string[] = [];
  const isList = (l: string) => /^\s*([-*+]|\d+[.)])\s+/.test(l);
  const isBlock = (l: string) => /^(```|#{1,6}\s|>|\|)/.test(l) || isList(l);
  for (let i = 0; i < lines.length;) {
    const l = lines[i];
    if (/^```/.test(l)) {
      const buf: string[] = [];
      for (i++; i < lines.length && !/^```/.test(lines[i]); i++) buf.push(lines[i]);
      i++;
      out.push('<div class="codeblock"><button type="button" class="copycode" aria-label="Copy code">Copy</button>' +
               '<pre><code>' + esc(buf.join('\n')) + '</code></pre></div>');
    } else if (/^#{1,6}\s/.test(l)) {
      out.push('<p class="h">' + inline(l.replace(/^#+\s*/, '')) + '</p>'); i++;
    } else if (/^>/.test(l)) {
      const buf: string[] = [];
      for (; i < lines.length && /^>/.test(lines[i]); i++) buf.push(inline(lines[i].replace(/^>\s?/, '')));
      out.push('<blockquote>' + buf.join('<br>') + '</blockquote>');
    } else if (/^\|/.test(l)) {
      const buf: string[] = [];
      for (; i < lines.length && /^\|/.test(lines[i]); i++) buf.push(lines[i]);
      const cells = (r: string) => r.replace(/^\||\|$/g, '').split('|').map(c => inline(c.trim()));
      const body = buf.filter((r, k) => !(k === 1 && /^[|\s:-]+$/.test(r)));
      out.push('<table>' + body.map((r, k) => '<tr>' + cells(r).map(c => k ? `<td>${c}</td>` : `<th>${c}</th>`).join('') + '</tr>').join('') + '</table>');
    } else if (isList(l)) {
      const ordered = /^\s*\d/.test(l), buf: string[] = [];
      for (; i < lines.length && (isList(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && buf.length)); i++) {
        if (isList(lines[i])) buf.push(inline(lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, '')));
        else buf[buf.length - 1] += ' ' + inline(lines[i].trim());
      }
      const tag = ordered ? 'ol' : 'ul';
      out.push(`<${tag}>` + buf.map(x => `<li>${x}</li>`).join('') + `</${tag}>`);
    } else if (!l.trim()) {
      i++;
    } else {
      const buf: string[] = [];
      for (; i < lines.length && lines[i].trim() && !isBlock(lines[i]); i++) buf.push(inline(lines[i]));
      out.push('<p>' + buf.join('<br>') + '</p>');
    }
  }
  return out.join('');
}

/** Copy to the clipboard. The page is served from localhost, so the clipboard API is available;
 *  the textarea is a fallback for older browsers. */
export async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* try the fallback */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed; opacity:0';
  document.body.append(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* not supported */ }
  ta.remove();
  return ok;
}

/** same pattern as IMAGE_LABEL in viewer.py; no "#", so Claude Code's own "[Image #1]" is left alone */
export const IMAGE_LABEL = /\[Image (\d+)(?::[^\]\n]*)?\]/g;
