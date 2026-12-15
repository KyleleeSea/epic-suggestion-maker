// Viewer host: decodes the share link, loads the chosen template and mounts it.
// In studio mode (inside the editor's iframe) it also takes commands from the parent page.
import { TEMPLATE_IDS, FROM_MAX, decodeShare, cleanText, normalizeSlides } from './share.js';

const stage = document.getElementById('stage');
const veil = document.getElementById('veil');
const veilText = document.getElementById('veil-text');
const makeLink = document.getElementById('make');

const query = new URLSearchParams(location.search);
const mode = query.get('mode') === 'studio' ? 'studio' : 'view';
const inFrame = window.parent !== window;

function tellParent(message) {
  if (inFrame) window.parent.postMessage({ source: 'epic-viewer', ...message }, location.origin);
}

function fail(error) {
  console.error(error);
  veil.classList.add('failed');
  veilText.textContent = 'This experience could not start on this device.';
  makeLink.classList.add('show');
  tellParent({ type: 'error' });
}

async function main() {
  const payload = location.hash.length > 1 ? await decodeShare(location.hash.slice(1)) : null;
  let id = payload?.t || query.get('t') || TEMPLATE_IDS[0];
  if (!TEMPLATE_IDS.includes(id)) id = TEMPLATE_IDS[0];

  const meta = (await import(`../templates/${id}/meta.js`)).default;
  document.documentElement.style.setProperty('--accent', meta.accent || '#fff');
  document.documentElement.style.setProperty('--bg', meta.background || '#000');

  const slides = normalizeSlides(meta, payload?.s);
  const from = cleanText(payload?.f, FROM_MAX);
  const total = slides.length;
  const startSlide = Math.min(total - 1, Math.max(0, parseInt(query.get('slide'), 10) || 0));

  let makeTimer = 0;
  const onSlideChange = (index) => {
    tellParent({ type: 'slide', index, total });
    if (mode === 'view' && index === total - 1 && !makeTimer) {
      makeTimer = setTimeout(() => makeLink.classList.add('show'), 3500);
    }
  };

  const { mount } = await import(`../templates/${id}/index.js`);
  const controller = await mount(stage, { slides, from, mode, startSlide, onSlideChange });
  window.__epic = controller;

  veil.classList.add('gone');
  setTimeout(() => veil.remove(), 1400);
  tellParent({ type: 'ready', id, total });

  if (mode === 'studio') {
    window.addEventListener('message', (event) => {
      if (event.origin !== location.origin || event.source !== window.parent) return;
      const msg = event.data;
      if (!msg || msg.source !== 'epic-studio') return;
      if (msg.type === 'goTo') controller.goTo(msg.index);
      if (msg.type === 'setSlides') {
        controller.setSlides(normalizeSlides(meta, msg.slides), cleanText(msg.from, FROM_MAX));
      }
    });
  }
}

main().catch(fail);
