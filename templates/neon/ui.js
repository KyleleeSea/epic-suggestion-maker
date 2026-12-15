// Minimal in-theme overlay: signal-bar progress, an idle "continue" pulse, the begin caption
// and the bottom-left mute toggle. Everything is scoped under the .nmc- prefix.

const CSS = `
.nmc-root{position:absolute;inset:0;overflow:hidden;background:#04030c;touch-action:none;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
.nmc-root.nmc-view{cursor:pointer}
.nmc-root canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
.nmc-ui{position:absolute;inset:0;pointer-events:none;font-family:"Chakra Petch","Saira Condensed",ui-monospace,Menlo,Consolas,monospace;color:#fff}
.nmc-prog{position:absolute;left:50%;bottom:max(24px,env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;gap:7px;align-items:center;padding:8px 14px;background:rgba(4,3,12,.5);box-shadow:0 0 18px 6px rgba(4,3,12,.5);opacity:0;transition:opacity 1s ease}
.nmc-prog.nmc-on{opacity:1}
.nmc-tick{width:13px;height:4px;transform:skewX(-30deg);background:rgba(170,230,255,.34);transition:width .6s cubic-bezier(.2,.8,.2,1),background .5s,box-shadow .5s}
.nmc-tick.nmc-done{background:rgba(70,220,255,.72);box-shadow:0 0 6px rgba(25,211,255,.6)}
.nmc-tick.nmc-cur{width:34px;background:#ff2bd6;box-shadow:0 0 14px #ff2bd6,0 0 2px #fff}
.nmc-next{display:flex;gap:2px;margin-left:10px;opacity:0;transition:opacity .9s ease}
.nmc-next.nmc-on{opacity:1}
.nmc-next i{width:7px;height:7px;border-right:2px solid #c8ff2e;border-top:2px solid #c8ff2e;transform:rotate(45deg);animation:nmc-chev 1.2s ease-in-out infinite;filter:drop-shadow(0 0 4px #c8ff2e)}
.nmc-next i:nth-child(2){animation-delay:.15s}
.nmc-next i:nth-child(3){animation-delay:.3s}
@keyframes nmc-chev{0%,100%{opacity:.15}40%{opacity:1}}
.nmc-gate{position:absolute;left:0;right:0;bottom:max(8%,calc(env(safe-area-inset-bottom) + 56px));padding:22px 0;background:radial-gradient(ellipse 240px 50% at 50% 50%,rgba(4,3,12,.72),rgba(4,3,12,0));text-align:center;font-weight:600;font-size:14px;letter-spacing:.46em;text-indent:.46em;text-transform:uppercase;color:#e2fbff;text-shadow:0 0 3px #000,0 0 10px #000,0 0 16px #19d3ff,0 0 2px #19d3ff;opacity:0;transition:opacity 1.2s ease}
.nmc-gate.nmc-on{opacity:1}
.nmc-gate span{display:inline-block;animation:nmc-pulse 2.2s ease-in-out infinite}
@keyframes nmc-pulse{0%,100%{opacity:.45}50%{opacity:1}}
.nmc-mute{position:absolute;left:max(14px,env(safe-area-inset-left));bottom:max(12px,env(safe-area-inset-bottom));width:42px;height:42px;pointer-events:auto;border:0;margin:0;display:none;gap:3px;align-items:flex-end;justify-content:center;padding:13px 10px;border-radius:50%;background:rgba(4,3,12,.5);box-shadow:0 0 14px 4px rgba(4,3,12,.45);cursor:pointer;opacity:.8;transition:opacity .3s;-webkit-appearance:none;appearance:none}
.nmc-mute.nmc-on{display:flex}
.nmc-mute:hover,.nmc-mute:focus-visible{opacity:1;outline:none}
.nmc-mute i{width:3px;height:100%;background:#5fe6ff;box-shadow:0 0 6px #19d3ff;transform-origin:bottom;animation:nmc-eq 1s ease-in-out infinite}
.nmc-mute i:nth-child(2){animation-delay:-.35s}
.nmc-mute i:nth-child(3){animation-delay:-.7s}
.nmc-mute i:nth-child(4){animation-delay:-.2s}
.nmc-mute.nmc-off i{animation:none;transform:scaleY(.16);background:#ff2bd6;box-shadow:0 0 6px #ff2bd6}
@keyframes nmc-eq{0%,100%{transform:scaleY(.28)}50%{transform:scaleY(1)}}
@media (prefers-reduced-motion: reduce){.nmc-next i,.nmc-gate span,.nmc-mute i{animation-duration:3s}}
`;

export function createUI(container, { mode, count }) {
  const el = (tag, cls, parent) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (parent) parent.appendChild(e);
    return e;
  };
  const style = el('style', '', container);
  style.textContent = CSS;
  const root = el('div', 'nmc-root' + (mode === 'view' ? ' nmc-view' : ''), container);
  const ui = el('div', 'nmc-ui', root);
  const view = mode === 'view';

  const prog = el('div', 'nmc-prog', ui);
  const ticks = [];
  for (let i = 0; i < count; i++) ticks.push(el('div', 'nmc-tick', prog));
  const next = el('div', 'nmc-next', prog);
  for (let i = 0; i < 3; i++) el('i', '', next);

  const gate = el('div', 'nmc-gate', ui);
  const gateSpan = el('span', '', gate);
  gateSpan.textContent = 'Tap to receive';

  const mute = el('button', 'nmc-mute', ui);
  mute.type = 'button';
  mute.setAttribute('aria-label', 'Toggle sound');
  for (let i = 0; i < 4; i++) el('i', '', mute);
  if (view) mute.classList.add('nmc-on');
  if (!view) prog.style.display = 'none';

  return {
    root,
    mute,
    setProgress(i) {
      ticks.forEach((t, k) => {
        t.classList.toggle('nmc-cur', k === i);
        t.classList.toggle('nmc-done', k < i);
      });
    },
    showProgress(on) {
      prog.classList.toggle('nmc-on', on && view);
    },
    setIdleHint(on) {
      next.classList.toggle('nmc-on', on && view);
    },
    setGate(on) {
      gate.classList.toggle('nmc-on', on && view);
    },
    setMuted(m) {
      mute.classList.toggle('nmc-off', m);
      mute.setAttribute('aria-pressed', m ? 'true' : 'false');
    },
    destroy() {
      root.remove();
      style.remove();
    },
  };
}
