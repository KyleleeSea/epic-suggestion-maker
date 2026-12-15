// Minimal in-world HUD: a constellation progress line, an idle "continue" pulse,
// the mute toggle (bottom-left) and the begin-gate caption. No web chrome.

const CSS = `
.cosmos-hud{position:absolute;inset:0;pointer-events:none;overflow:hidden;font-family:"Josefin Sans","Avenir Next","Futura","Century Gothic",system-ui,sans-serif;color:#e9e2ff;-webkit-font-smoothing:antialiased}
.cosmos-prog{position:absolute;left:50%;bottom:max(20px,env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;align-items:center;gap:0;opacity:0;transition:opacity 1.2s ease}
.cosmos-prog.cosmos-on{opacity:1}
.cosmos-prog::before{content:"";position:absolute;inset:-16px -34px;z-index:-1;background:radial-gradient(ellipse at center,rgba(6,3,22,.62),rgba(6,3,22,0) 70%)}
.cosmos-seg{width:18px;height:1px;background:linear-gradient(90deg,rgba(215,202,255,.75),rgba(215,202,255,.3));transform-origin:left center;transition:background .8s ease,opacity .8s ease;opacity:.5}
.cosmos-seg.cosmos-done{opacity:.9}
.cosmos-dot{position:relative;width:5px;height:5px;transform:rotate(45deg);border:1px solid rgba(222,210,255,.85);box-sizing:border-box;transition:all .7s cubic-bezier(.2,.8,.2,1)}
.cosmos-dot.cosmos-done{background:rgba(214,200,255,.85);border-color:transparent}
.cosmos-dot.cosmos-cur{background:#fff;border-color:transparent;width:7px;height:7px;box-shadow:0 0 10px 2px rgba(190,160,255,.9),0 0 26px 6px rgba(120,220,255,.35)}
.cosmos-dot.cosmos-cur::after{content:"";position:absolute;inset:-7px;border:1px solid rgba(220,205,255,.5);border-radius:50%;animation:cosmos-ping 2.6s ease-out infinite}
@keyframes cosmos-ping{0%{transform:scale(.5);opacity:.9}100%{transform:scale(1.9);opacity:0}}
.cosmos-hint{position:absolute;left:50%;bottom:calc(max(20px,env(safe-area-inset-bottom)) + 30px);width:34px;height:34px;margin-left:-17px;opacity:0;transition:opacity 1.4s ease}
.cosmos-hint.cosmos-on{opacity:.95}
.cosmos-hint::before{content:"";position:absolute;inset:-12px;border-radius:50%;background:radial-gradient(circle,rgba(6,3,22,.6),rgba(6,3,22,0) 70%)}
.cosmos-hint i{position:absolute;inset:0;border:1px solid rgba(238,228,255,.95);border-radius:50%;animation:cosmos-ripple 2.4s cubic-bezier(.2,.7,.3,1) infinite}
.cosmos-hint i:nth-child(2){animation-delay:1.2s}
.cosmos-hint b{position:absolute;left:50%;top:50%;width:7px;height:7px;margin:-4px 0 0 -6px;border-right:1.5px solid #fff;border-bottom:1.5px solid #fff;transform:rotate(-45deg);animation:cosmos-nudge 2.4s ease-in-out infinite}
@keyframes cosmos-ripple{0%{transform:scale(.45);opacity:0}25%{opacity:.9}100%{transform:scale(1.25);opacity:0}}
@keyframes cosmos-nudge{0%,100%{transform:translateX(-2px) rotate(-45deg);opacity:.6}50%{transform:translateX(3px) rotate(-45deg);opacity:1}}
.cosmos-mute{position:absolute;left:max(14px,env(safe-area-inset-left));bottom:max(12px,env(safe-area-inset-bottom));width:40px;height:40px;padding:0;border:0;background:none;color:#dcd0ff;cursor:pointer;pointer-events:auto;opacity:0;transition:opacity 1.2s ease;-webkit-tap-highlight-color:transparent}
.cosmos-mute.cosmos-on{opacity:.78}
.cosmos-mute.cosmos-on:hover{opacity:1}
.cosmos-mute:focus-visible{outline:1px solid rgba(220,205,255,.8);outline-offset:2px;border-radius:50%}
.cosmos-mute svg{width:22px;height:22px;overflow:visible;filter:drop-shadow(0 0 4px rgba(6,3,22,.95)) drop-shadow(0 0 1.5px rgba(6,3,22,.9))}
.cosmos-mute .cosmos-wave{transition:opacity .4s ease,transform .4s ease;transform-origin:8px 12px}
.cosmos-mute.cosmos-off .cosmos-wave{opacity:0;transform:scale(.6)}
.cosmos-mute .cosmos-slash{opacity:0;transition:opacity .3s ease}
.cosmos-mute.cosmos-off .cosmos-slash{opacity:1}
.cosmos-gate{position:absolute;left:0;top:0;transform:translate(-50%,0);white-space:nowrap;font-size:12px;font-weight:600;letter-spacing:.55em;text-indent:.55em;text-transform:uppercase;color:rgba(238,230,255,.95);text-shadow:0 0 16px rgba(150,120,255,.95),0 0 3px rgba(8,4,24,.9);opacity:0;transition:opacity 1.6s ease}
.cosmos-gate.cosmos-on{opacity:1;animation:cosmos-breathe 3.2s ease-in-out infinite}
@keyframes cosmos-breathe{0%,100%{opacity:.45}50%{opacity:1}}
@media (prefers-reduced-motion: reduce){.cosmos-hint i,.cosmos-hint b,.cosmos-dot.cosmos-cur::after,.cosmos-gate.cosmos-on{animation-duration:6s}}
`;

const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl(name, attrs, parent) {
  const el = document.createElementNS(SVG_NS, name);
  for (const k in attrs) el.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(el);
  return el;
}

export function createHud(container, { total, onMute }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  const root = document.createElement('div');
  root.className = 'cosmos-hud';
  root.appendChild(style);

  const prog = document.createElement('div');
  prog.className = 'cosmos-prog';
  prog.setAttribute('aria-hidden', 'true');
  const dots = [], segs = [];
  for (let i = 0; i < total; i++) {
    if (i > 0) { const s = document.createElement('span'); s.className = 'cosmos-seg'; prog.appendChild(s); segs.push(s); }
    const d = document.createElement('span'); d.className = 'cosmos-dot'; prog.appendChild(d); dots.push(d);
  }
  root.appendChild(prog);

  const hint = document.createElement('div');
  hint.className = 'cosmos-hint';
  hint.setAttribute('aria-hidden', 'true');
  hint.appendChild(document.createElement('i'));
  hint.appendChild(document.createElement('i'));
  hint.appendChild(document.createElement('b'));
  root.appendChild(hint);

  const mute = document.createElement('button');
  mute.className = 'cosmos-mute';
  mute.type = 'button';
  mute.setAttribute('aria-label', 'Toggle sound');
  mute.setAttribute('aria-pressed', 'false');
  const svg = svgEl('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.4', 'stroke-linecap': 'round' }, mute);
  svgEl('circle', { cx: '8', cy: '12', r: '2.2', fill: 'currentColor', stroke: 'none' }, svg);
  svgEl('path', { class: 'cosmos-wave', d: 'M12.2 8.2a5.4 5.4 0 0 1 0 7.6' }, svg);
  svgEl('path', { class: 'cosmos-wave', d: 'M15.4 5.4a9.4 9.4 0 0 1 0 13.2' }, svg);
  svgEl('path', { class: 'cosmos-wave', d: 'M18.6 2.8a13.2 13.2 0 0 1 0 18.4', opacity: '.55' }, svg);
  svgEl('path', { class: 'cosmos-slash', d: 'M13 8.5l7 7M20 8.5l-7 7' }, svg);
  let muted = false;
  const stop = (e) => e.stopPropagation();
  mute.addEventListener('pointerdown', stop);
  mute.addEventListener('pointerup', stop);
  mute.addEventListener('keydown', stop);
  mute.addEventListener('click', (e) => {
    e.stopPropagation();
    muted = !muted;
    mute.classList.toggle('cosmos-off', muted);
    mute.setAttribute('aria-pressed', String(muted));
    onMute(muted);
    mute.blur();
  });
  root.appendChild(mute);

  const gate = document.createElement('div');
  gate.className = 'cosmos-gate';
  gate.textContent = 'touch to ignite';
  root.appendChild(gate);

  container.appendChild(root);

  return {
    root,
    setProgress(index) {
      dots.forEach((d, i) => {
        d.classList.toggle('cosmos-cur', i === index);
        d.classList.toggle('cosmos-done', i < index);
      });
      segs.forEach((s, i) => s.classList.toggle('cosmos-done', i < index));
    },
    showProgress(on) { prog.classList.toggle('cosmos-on', on); },
    showHint(on) { hint.classList.toggle('cosmos-on', on); },
    showMute(on) { mute.classList.toggle('cosmos-on', on); },
    showGate(on) { gate.classList.toggle('cosmos-on', on); },
    placeGate(x, y) { gate.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, 0)`; },
    destroy() { root.remove(); },
  };
}
