// Images: drop, paste or choose them; each gets a label to copy into the message.
import { $ } from './util.js';
import { addMsg } from './chat.js';

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const promptEl = $('prompt');

async function copyLabel(btn, label) {
  try {
    await navigator.clipboard.writeText(label);
    btn.textContent = 'Copied';
  } catch (err) {
    btn.textContent = 'Copy failed';
  }
  setTimeout(() => { btn.textContent = 'Copy'; }, 1500);
}

// upload one image; resolves to its label, or null after showing what went wrong
async function addImage(file) {
  const li = document.createElement('li');
  li.className = 'img busy';
  li.innerHTML = '<a target="_blank"><img alt=""></a><span class="lbl"></span>' +
                 '<button type="button" class="copy" disabled>Copy</button>' +
                 '<button type="button" class="x" aria-label="Remove from this list">✕</button>';
  li.querySelector('.lbl').textContent = 'Adding ' + file.name + '…';
  li.querySelector('.x').onclick = () => li.remove();
  $('imgs').append(li);
  const fail = text => { li.remove(); addMsg({ role:'error', text, ts:Date.now() / 1000 }); return null; };
  if (!IMAGE_TYPES.includes(file.type)) return fail(`${file.name} isn't a PNG, JPEG, GIF or WebP image.`);
  if (file.size > 20 * 1024 * 1024) return fail(`${file.name} is over 20 MB. Images can be up to 20 MB.`);
  let d;
  try {
    const r = await fetch('/image', { method:'POST', body:file,
      headers:{ 'Content-Type':file.type, 'X-Filename':encodeURIComponent(file.name) } });
    d = await r.json().catch(() => ({ error:'The running viewer.py is an older version. Stop it (Ctrl+C) and start it again.' }));
  } catch (err) {
    return fail('The viewer is offline, so the image wasn\'t added. Start viewer.py again.');
  }
  if (d.error) return fail(d.error);
  li.classList.remove('busy');
  li.querySelector('a').href = d.url;
  li.querySelector('img').src = d.url;
  const lbl = li.querySelector('.lbl');
  lbl.textContent = d.label; lbl.title = d.path;
  const copy = li.querySelector('.copy');
  copy.disabled = false;
  copy.setAttribute('aria-label', 'Copy ' + d.label);
  copy.onclick = () => copyLabel(copy, d.label);
  return d.label;
}
const addImages = files => Promise.all([...files].map(addImage));

$('browse').onclick = () => $('imgfile').click();
$('imgfile').onchange = () => { addImages($('imgfile').files); $('imgfile').value = ''; };

// drop anywhere on the chat panel; elsewhere, stop the browser from opening the image instead
const chatEl = $('chat'), hasFiles = ev => [...(ev.dataTransfer?.types || [])].includes('Files');
let dragDepth = 0;
chatEl.addEventListener('dragenter', ev => { if (hasFiles(ev)) { dragDepth++; chatEl.classList.add('dragging'); } });
chatEl.addEventListener('dragleave', ev => { if (hasFiles(ev) && --dragDepth <= 0) { dragDepth = 0; chatEl.classList.remove('dragging'); } });
chatEl.addEventListener('drop', ev => {
  if (!hasFiles(ev)) return;
  ev.preventDefault();
  dragDepth = 0; chatEl.classList.remove('dragging');
  addImages(ev.dataTransfer.files);
});
addEventListener('dragover', ev => { if (hasFiles(ev)) { ev.preventDefault(); ev.dataTransfer.dropEffect = chatEl.contains(ev.target) ? 'copy' : 'none'; } });
addEventListener('drop', ev => { if (hasFiles(ev)) ev.preventDefault(); });

// pasting a screenshot into the message box adds it and puts its label where you pasted
promptEl.addEventListener('paste', async ev => {
  const files = [...(ev.clipboardData?.files || [])].filter(f => f.type.startsWith('image/'));
  if (!files.length) return;
  ev.preventDefault();
  const at = promptEl.selectionStart, end = promptEl.selectionEnd;
  const labels = (await addImages(files)).filter(Boolean);
  if (!labels.length) return;
  const v = promptEl.value, text = labels.join(' ');
  promptEl.value = v.slice(0, at) + text + v.slice(end);
  promptEl.selectionStart = promptEl.selectionEnd = at + text.length;
  promptEl.focus();
});
