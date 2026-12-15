// Titan's Forge — the few pieces of non-3D chrome: rune progress, idle "continue" glyph,
// the threshold caption and the mute toggle. All class names are prefixed .ttf-.
import { FONT_STACK } from './text.js';

const CSS = `
.ttf-ui{position:absolute;inset:0;pointer-events:none;overflow:hidden;font-family:${FONT_STACK};color:#ffb070;
  -webkit-user-select:none;user-select:none;}
.ttf-prog{position:absolute;left:50%;bottom:max(22px,env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;gap:15px;align-items:center;
  opacity:0;transition:opacity 1.2s ease;}
.ttf-ui.ttf-live .ttf-prog{opacity:1;}
.ttf-rune{width:7px;height:7px;transform:rotate(45deg) scale(.8);border:1px solid rgba(255,150,70,.42);background:rgba(20,8,4,.5);
  transition:transform .7s cubic-bezier(.2,.9,.2,1),background .7s ease,box-shadow .7s ease,border-color .7s ease;}
.ttf-rune.ttf-done{background:#b8430c;border-color:rgba(255,150,70,.75);box-shadow:0 0 6px rgba(255,90,10,.5);}
.ttf-rune.ttf-cur{transform:rotate(45deg) scale(1.55);background:#ffd9a0;border-color:#fff1d0;
  box-shadow:0 0 10px 2px rgba(255,150,40,.9),0 0 26px 6px rgba(255,80,0,.45);animation:ttf-pulse 2.6s ease-in-out infinite;}
@keyframes ttf-pulse{50%{box-shadow:0 0 14px 4px rgba(255,170,60,1),0 0 38px 10px rgba(255,80,0,.55);}}
.ttf-next{position:absolute;left:50%;bottom:calc(max(22px,env(safe-area-inset-bottom)) + 30px);width:26px;height:26px;margin-left:-13px;
  opacity:0;transition:opacity 1.4s ease;}
.ttf-next.ttf-on{opacity:.9;}
.ttf-next i{position:absolute;left:7px;width:11px;height:11px;border-right:1.5px solid #ffc890;border-bottom:1.5px solid #ffc890;transform:rotate(45deg);
  filter:drop-shadow(0 0 5px rgba(255,120,20,.9));animation:ttf-chev 1.9s ease-in-out infinite;}
.ttf-next i:nth-child(1){top:-2px;}
.ttf-next i:nth-child(2){top:8px;animation-delay:.22s;}
@keyframes ttf-chev{0%,100%{opacity:.15;transform:translateY(-3px) rotate(45deg);}50%{opacity:1;transform:translateY(3px) rotate(45deg);}}
.ttf-gate{position:absolute;left:0;right:0;bottom:16%;text-align:center;font-weight:600;font-size:12px;letter-spacing:.56em;text-indent:.56em;
  text-transform:uppercase;color:#ffcf9a;text-shadow:0 0 14px rgba(255,110,20,.9),0 0 3px rgba(0,0,0,.9);opacity:0;transition:opacity 1.6s ease;}
.ttf-gate.ttf-on{opacity:.85;animation:ttf-breathe 3.2s ease-in-out infinite;}
@keyframes ttf-breathe{50%{opacity:.4;}}
.ttf-mute{position:absolute;left:max(14px,env(safe-area-inset-left));bottom:max(12px,env(safe-area-inset-bottom));width:44px;height:44px;padding:0;
  border:0;background:none;pointer-events:auto;cursor:pointer;display:flex;align-items:flex-end;justify-content:center;gap:3px;padding-bottom:14px;
  opacity:.55;transition:opacity .3s ease;-webkit-tap-highlight-color:transparent;}
.ttf-mute:hover,.ttf-mute:focus-visible{opacity:1;outline:none;}
.ttf-mute:focus-visible{box-shadow:0 0 0 1px rgba(255,170,90,.7);border-radius:8px;}
.ttf-mute b{display:block;width:2px;height:14px;background:#ffb878;box-shadow:0 0 6px rgba(255,110,20,.9);transform-origin:50% 100%;
  animation:ttf-bar 1.1s ease-in-out infinite;}
.ttf-mute b:nth-child(2){animation-duration:.8s;animation-delay:-.3s;}
.ttf-mute b:nth-child(3){animation-duration:1.4s;animation-delay:-.6s;}
.ttf-mute b:nth-child(4){animation-duration:.95s;animation-delay:-.15s;}
@keyframes ttf-bar{0%,100%{transform:scaleY(.25);}50%{transform:scaleY(1);}}
.ttf-mute.ttf-off b{animation:none;transform:scaleY(.14);background:#8a6a55;box-shadow:none;}
.ttf-mute.ttf-wait b{animation-play-state:paused;transform:scaleY(.3);}
.ttf-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;outline:none;}
@media (prefers-reduced-motion: reduce){.ttf-rune.ttf-cur,.ttf-next i,.ttf-gate.ttf-on,.ttf-mute b{animation:none;}}
`;

export function buildUI(container, { count, studio, onMute }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  container.appendChild(style);
  const root = document.createElement('div');
  root.className = 'ttf-ui';
  container.appendChild(root);
  const api = { root, style, runes: [], setSlide() {}, setIdle() {}, setGate() {}, setMuted() {}, live() {}, audioReady() {} };
  if (studio) return api;

  const prog = document.createElement('div'); prog.className = 'ttf-prog';
  for (let i = 0; i < count; i++) { const r = document.createElement('div'); r.className = 'ttf-rune'; prog.appendChild(r); api.runes.push(r); }
  root.appendChild(prog);
  const next = document.createElement('div'); next.className = 'ttf-next';
  next.appendChild(document.createElement('i')); next.appendChild(document.createElement('i'));
  root.appendChild(next);
  const gate = document.createElement('div'); gate.className = 'ttf-gate'; gate.textContent = 'Strike to awaken';
  root.appendChild(gate);
  const mute = document.createElement('button'); mute.className = 'ttf-mute ttf-wait'; mute.type = 'button';
  mute.setAttribute('aria-label', 'Mute sound'); mute.setAttribute('aria-pressed', 'false');
  for (let i = 0; i < 4; i++) mute.appendChild(document.createElement('b'));
  root.appendChild(mute);
  const stop = (e) => e.stopPropagation();
  ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'mouseup'].forEach((t) => mute.addEventListener(t, stop));
  mute.addEventListener('keydown', stop);
  mute.addEventListener('click', (e) => { e.stopPropagation(); onMute(); });

  api.setSlide = (i) => api.runes.forEach((r, k) => { r.classList.toggle('ttf-done', k < i); r.classList.toggle('ttf-cur', k === i); });
  api.setIdle = (on) => next.classList.toggle('ttf-on', on);
  api.setGate = (on) => gate.classList.toggle('ttf-on', on);
  api.live = (on) => root.classList.toggle('ttf-live', on);
  api.audioReady = () => mute.classList.remove('ttf-wait');
  api.setMuted = (m) => {
    mute.classList.toggle('ttf-off', m);
    mute.setAttribute('aria-label', m ? 'Unmute sound' : 'Mute sound');
    mute.setAttribute('aria-pressed', m ? 'true' : 'false');
  };
  return api;
}
