// Studio: pick a world, write the lines with a live preview, create the share link.
import { TEMPLATE_IDS, FROM_MAX, encodeShare, cleanText, normalizeSlides } from './share.js';

const $ = (id) => document.getElementById(id);
const STORE_KEY = 'epic-suggestion-draft-v1';
const TOUR_MS = 6500;
const DOCK_MS = 620;

const loaded = await Promise.allSettled(TEMPLATE_IDS.map((id) => import(`../templates/${id}/meta.js`)));
const metas = loaded.filter((r) => r.status === 'fulfilled').map((r) => r.value.default);

function readStore() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch { return {}; }
}
const saved = readStore();
const wanted = new URLSearchParams(location.search).get('t') || saved.t;

const state = {
  index: Math.max(0, metas.findIndex((m) => m.id === wanted)),
  phase: 'pick',
  drafts: saved.drafts && typeof saved.drafts === 'object' ? saved.drafts : {},
  from: typeof saved.from === 'string' ? saved.from : '',
  focus: 0,
};

function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ t: current().id, drafts: state.drafts, from: state.from }));
  } catch { /* private mode: drafts just do not persist */ }
}

const current = () => metas[state.index];
const draft = () => (state.drafts[current().id] ||= current().slides.map(() => ''));

// ---------------------------------------------------------------- stage
const wrap = $('stage-wrap');
let live = null;      // { frame, id }
let incoming = null;
let tourTimer = 0;
let tourIndex = 0;

function post(type, data = {}) {
  live?.frame.contentWindow?.postMessage({ source: 'epic-studio', type, ...data }, location.origin);
}

function loadStage() {
  incoming?.frame.remove();
  const meta = current();
  const frame = document.createElement('iframe');
  frame.className = 'stage-frame';
  frame.tabIndex = -1;
  frame.title = `${meta.name} live preview`;
  const slide = state.phase === 'pick' ? 0 : state.focus;
  frame.src = `view.html?t=${encodeURIComponent(meta.id)}&mode=studio&slide=${slide}`;
  wrap.append(frame);
  incoming = { frame, id: meta.id };
}

function pushText() {
  post('setSlides', { slides: draft(), from: state.from });
}

function restartTour() {
  clearInterval(tourTimer);
  tourIndex = 0;
  if (state.phase !== 'pick') return;
  tourTimer = setInterval(() => {
    if (document.hidden) return;
    tourIndex = (tourIndex + 1) % current().slides.length;
    post('goTo', { index: tourIndex });
  }, TOUR_MS);
}

window.addEventListener('message', (event) => {
  if (event.origin !== location.origin) return;
  const msg = event.data;
  if (!msg || msg.source !== 'epic-viewer') return;

  if (incoming && event.source === incoming.frame.contentWindow) {
    if (msg.type === 'ready') {
      const old = live;
      live = incoming;
      incoming = null;
      live.frame.classList.add('live');
      if (old) { old.frame.classList.remove('live'); setTimeout(() => old.frame.remove(), 950); }
      pushText();
      if (state.phase !== 'pick') post('goTo', { index: state.focus });
      restartTour();
    } else if (msg.type === 'error') {
      toast('This world could not start on this device.');
    }
    return;
  }
  if (live && event.source === live.frame.contentWindow && msg.type === 'slide' && state.phase === 'write') {
    setActiveField(msg.index);
  }
});

// ---------------------------------------------------------------- pick phase
const worlds = $('worlds');

function swapText(el, text) {
  el.textContent = text;
  el.classList.remove('swap');
  void el.offsetWidth;
  el.classList.add('swap');
}

function renderPick() {
  const meta = current();
  document.documentElement.style.setProperty('--accent', meta.accent || '#ffffff');
  swapText($('t-name'), meta.name);
  swapText($('t-tag'), meta.tagline);
  $('t-count').textContent = `${String(state.index + 1).padStart(2, '0')} / ${String(metas.length).padStart(2, '0')}`;
  $('p-name').textContent = meta.name;
  for (const tab of worlds.children) {
    const on = tab.dataset.id === meta.id;
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
  }
}

function selectWorld(index) {
  const next = (index + metas.length) % metas.length;
  if (next === state.index) return;
  state.index = next;
  state.focus = 0;
  save();
  renderPick();
  loadStage();
}

function buildWorldTabs() {
  metas.forEach((meta, i) => {
    const tab = document.createElement('button');
    tab.className = 'world';
    tab.type = 'button';
    tab.setAttribute('role', 'tab');
    tab.dataset.id = meta.id;
    tab.style.setProperty('--c', meta.accent || '#fff');
    const dot = document.createElement('i');
    const name = document.createElement('span');
    name.textContent = meta.name;
    tab.append(dot, name);
    tab.addEventListener('click', () => selectWorld(i));
    worlds.append(tab);
  });
}

// ---------------------------------------------------------------- write phase
const fields = $('fields');

function autosize(area) {
  area.style.height = 'auto';
  area.style.height = `${area.scrollHeight + 2}px`;
}

function setActiveField(index) {
  for (const field of fields.children) field.classList.toggle('active', Number(field.dataset.i) === index);
}

let pushTimer = 0;
function schedulePush() {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(pushText, 180);
}

function buildFields() {
  const meta = current();
  const texts = draft();
  fields.textContent = '';
  $('lede').textContent =
    `${meta.slides.length} lines stand between your friends and destiny. Select a line to fly there and watch your words land.`;

  meta.slides.forEach((slide, i) => {
    const max = slide.maxLength ?? 90;
    const field = document.createElement('div');
    field.className = 'field';
    field.dataset.i = i;

    const label = document.createElement('label');
    label.htmlFor = `slide-${i}`;
    const num = document.createElement('span');
    num.className = 'num';
    num.textContent = String(i + 1).padStart(2, '0');
    const lab = document.createElement('span');
    lab.className = 'lab';
    lab.textContent = slide.label;
    label.append(num, lab);

    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.id = `hint-${i}`;
    hint.textContent = slide.hint;

    const box = document.createElement('div');
    box.className = 'input-wrap';
    const area = document.createElement('textarea');
    area.id = `slide-${i}`;
    area.rows = 2;
    area.placeholder = slide.default;
    area.value = texts[i] || '';
    area.setAttribute('aria-describedby', `hint-${i}`);
    area.enterKeyHint = i === meta.slides.length - 1 ? 'done' : 'next';
    const count = document.createElement('span');
    count.className = 'count';
    const showCount = () => {
      const n = Array.from(area.value).length;
      count.textContent = `${n} / ${max}`;
      count.classList.toggle('near', n >= max - 5);
    };
    showCount();

    area.addEventListener('focus', () => {
      state.focus = i;
      setActiveField(i);
      post('goTo', { index: i });
    });
    area.addEventListener('input', () => {
      const chars = Array.from(area.value.replace(/[\r\n]+/g, ' '));
      if (chars.length > max || /[\r\n]/.test(area.value)) area.value = chars.slice(0, max).join('');
      texts[i] = area.value;
      showCount();
      autosize(area);
      save();
      schedulePush();
    });
    area.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      (document.getElementById(`slide-${i + 1}`) || $('from')).focus();
    });

    box.append(area, count);
    field.append(label, hint, box);
    fields.append(field);
  });

  requestAnimationFrame(() => fields.querySelectorAll('textarea').forEach(autosize));
  setActiveField(state.focus);
}

const fromInput = $('from');
fromInput.value = state.from;
fromInput.addEventListener('input', () => {
  const chars = Array.from(fromInput.value);
  if (chars.length > FROM_MAX) fromInput.value = chars.slice(0, FROM_MAX).join('');
  state.from = fromInput.value;
  save();
  schedulePush();
});
fromInput.addEventListener('focus', () => {
  state.focus = current().slides.length - 1;
  setActiveField(-1);
  post('goTo', { index: state.focus });
});
fromInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') { event.preventDefault(); $('create').focus(); }
});

// ---------------------------------------------------------------- phases
let dockTimer = 0;

function setPhase(phase) {
  state.phase = phase;
  document.body.dataset.phase = phase;
  for (const step of document.querySelectorAll('.steps li')) step.classList.toggle('on', step.dataset.step === phase);

  const editing = phase !== 'pick';
  $('panel').inert = !editing;
  $('pick').inert = editing;
  $('view-write').hidden = phase !== 'write';
  $('foot-write').hidden = phase !== 'write';
  $('view-share').hidden = phase !== 'share';

  // Resize the world once, after the panel has finished sliding, instead of every frame.
  clearTimeout(dockTimer);
  const dock = () => {
    document.body.classList.toggle('docked', editing);
    document.body.classList.toggle('reserve', !editing);
  };
  if (editing) dockTimer = setTimeout(dock, DOCK_MS);
  else dock();

  restartTour();
}

$('go').addEventListener('click', () => {
  buildFields();
  setPhase('write');
  post('goTo', { index: state.focus });
  pushText();
  if (matchMedia('(min-width: 861px)').matches) {
    setTimeout(() => document.getElementById(`slide-${state.focus}`)?.focus({ preventScroll: true }), DOCK_MS);
  }
});

$('back').addEventListener('click', () => {
  setPhase('pick');
  post('goTo', { index: 0 });
  $('go').focus({ preventScroll: true });
});

$('prev').addEventListener('click', () => selectWorld(state.index - 1));
$('next').addEventListener('click', () => selectWorld(state.index + 1));

window.addEventListener('keydown', (event) => {
  if (state.phase !== 'pick' || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key === 'ArrowLeft') selectWorld(state.index - 1);
  if (event.key === 'ArrowRight') selectWorld(state.index + 1);
});

// ---------------------------------------------------------------- share
const linkInput = $('link');
let shareUrl = '';

$('create').addEventListener('click', async () => {
  const meta = current();
  const url = new URL('view.html', location.href);
  url.search = '';
  url.hash = await encodeShare({
    t: meta.id,
    s: normalizeSlides(meta, draft()),
    f: cleanText(state.from, FROM_MAX),
  });
  shareUrl = url.href;
  linkInput.value = shareUrl;
  $('watch').href = shareUrl;
  setPhase('share');
  post('goTo', { index: meta.slides.length - 1 });
  $('copy').focus({ preventScroll: true });
});

async function copyLink() {
  try {
    await navigator.clipboard.writeText(shareUrl);
  } catch {
    linkInput.select();
    document.execCommand('copy');
  }
  toast('Link copied. Unleash it.');
}
$('copy').addEventListener('click', copyLink);
linkInput.addEventListener('focus', () => linkInput.select());

if (navigator.share) {
  const button = $('native-share');
  button.hidden = false;
  button.addEventListener('click', () => {
    navigator.share({ title: 'An epic suggestion awaits you', url: shareUrl }).catch(() => {});
  });
}

$('edit').addEventListener('click', () => {
  setPhase('write');
  post('goTo', { index: state.focus });
});

// ---------------------------------------------------------------- toast
let toastTimer = 0;
function toast(text) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

// The world sits above the picker text, so the two never collide.
new ResizeObserver(() => {
  document.body.style.setProperty('--pick-h', `${$('pick').offsetHeight}px`);
}).observe($('pick'));

// ---------------------------------------------------------------- start
if (metas.length) {
  buildWorldTabs();
  renderPick();
  setPhase('pick');
  loadStage();
} else {
  $('t-name').textContent = 'No worlds found';
  $('go').hidden = true;
}
