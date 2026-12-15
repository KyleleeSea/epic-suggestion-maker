// Titan's Forge — text layout. The maker's words are drawn to a high-resolution 2D canvas
// (fillText only: every script and emoji, no HTML parsing) and become the engraving mask.
import * as THREE from 'three';

const FONT_URL = 'https://fonts.googleapis.com/css2?family=Cinzel:wght@500..900&display=swap';
const LINK_ID = 'ttf-font-cinzel';
export const FONT_STACK = '"Cinzel", "Trajan Pro", "Hiragino Mincho ProN", "Yu Mincho", "Songti SC", "Noto Serif CJK JP", "Noto Serif", "Times New Roman", "Geeza Pro", "Noto Naskh Arabic", "Noto Sans Devanagari", serif, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Resolves true when Cinzel is usable; false means we carry on with the fallback stack.
let fontUsers = 0, ownLink = null;
export function releaseFont() {
  fontUsers = Math.max(0, fontUsers - 1);
  if (!fontUsers && ownLink) { ownLink.remove(); ownLink = null; }
}

export async function loadFont(timeout = 1600) {
  fontUsers++;
  try {
    let link = document.getElementById(LINK_ID);
    if (!link) {
      link = ownLink = document.createElement('link');
      link.id = LINK_ID; link.rel = 'stylesheet'; link.href = FONT_URL;
      const loaded = new Promise((res) => { link.onload = res; link.onerror = res; });
      document.head.appendChild(link);
      await Promise.race([loaded, wait(timeout)]);
    }
    await Promise.race([
      Promise.all([document.fonts.load('700 48px "Cinzel"', 'Forge'), document.fonts.load('900 48px "Cinzel"', 'Forge')]),
      wait(timeout),
    ]);
    return document.fonts.check('700 48px "Cinzel"');
  } catch { return false; }
}

export function fontReady() {
  try { return document.fonts.check('700 48px "Cinzel"'); } catch { return false; }
}

const segmenter = (typeof Intl !== 'undefined' && Intl.Segmenter) ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
function graphemes(str) {
  if (segmenter) return Array.from(segmenter.segment(str), (s) => s.segment);
  return Array.from(str);
}
// Scripts written without spaces: allow a break between any two graphemes.
const NO_SPACE = /[⺀-鿿ꥠ-꥿가-퟿豈-﫿＀-￯฀-໿က-႟ក-៿]|[\uD840-\uD87F][\uDC00-\uDFFF]/;
const NO_BREAK_BEFORE = /^[、。，．！？）」』】〉》〕：；,.!?)\]}…ー～゛゜ぁぃぅぇぉっゃゅょァィゥェォッャュョ]/;
const LATIN_ONLY = /^[\u0000-ɏḀ-ỿ -⁯₠-⃏]*$/;
const RTL_FIRST = /^[^A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF\u2E80-\uD7FF]*[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const TALL_SCRIPT = /[֐-ࣿऀ-෿฀-࿿က-႟ក-៿]/;

// Tokens: { s: text, sp: needs a space before it when not first on a line }
function tokenize(text) {
  const out = [];
  for (const word of text.split(/\s+/)) {
    if (!word) continue;
    const g = graphemes(word);
    if (NO_SPACE.test(word)) {
      let cur = ''; let first = true;
      const flush = () => { if (cur) { out.push({ s: cur, sp: first }); first = false; cur = ''; } };
      for (let i = 0; i < g.length; i++) {
        const ch = g[i];
        if (NO_SPACE.test(ch)) {
          if (NO_BREAK_BEFORE.test(ch) && (cur || out.length)) {
            if (cur) cur += ch; else out[out.length - 1].s += ch;
          } else { flush(); cur = ch; flush(); }
        } else if (NO_BREAK_BEFORE.test(ch) && !cur && out.length && !first) {
          out[out.length - 1].s += ch;
        } else { cur += ch; if (i + 1 < g.length && NO_SPACE.test(g[i + 1])) flush(); }
      }
      flush();
    } else if (g.length > 16) {
      for (let i = 0; i < g.length; i += 4) out.push({ s: g.slice(i, i + 4).join(''), sp: i === 0 });
    } else {
      out.push({ s: word, sp: true });
    }
  }
  return out;
}

function breakLines(tokens, widths, spaceW, limit) {
  const lines = []; let cur = []; let w = 0;
  for (let i = 0; i < tokens.length; i++) {
    const add = widths[i] + (cur.length && tokens[i].sp ? spaceW : 0);
    if (cur.length && w + add > limit) { lines.push({ idx: cur, w }); cur = [i]; w = widths[i]; }
    else { cur.push(i); w += add; }
  }
  if (cur.length) lines.push({ idx: cur, w });
  return lines;
}

function joinLine(tokens, idx) {
  let s = '';
  idx.forEach((ti, k) => { s += (k && tokens[ti].sp ? ' ' : '') + tokens[ti].s; });
  return s;
}

// Find the line count and font size that make the text as large as possible inside the box.
function fitText(ctx, text, weight, boxW, boxH, maxSize, lineH, spacingEm) {
  const REF = 100;
  ctx.font = `${weight} ${REF}px ${FONT_STACK}`;
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacingEm * REF}px`;
  const tokens = tokenize(text);
  if (!tokens.length) return { lines: [], size: 0 };
  const widths = tokens.map((t) => ctx.measureText(t.s).width);
  const spaceW = ctx.measureText('n n').width - ctx.measureText('nn').width;
  const total = widths.reduce((a, b, i) => a + b + (i && tokens[i].sp ? spaceW : 0), 0);
  const widest = Math.max(...widths);
  let best = null;
  const maxLines = Math.min(tokens.length, boxH > boxW * 1.15 ? 13 : 9);
  for (let n = 1; n <= maxLines; n++) {
    let lo = Math.max(widest, total / n * 0.98), hi = total + 1;
    for (let k = 0; k < 18; k++) {
      const mid = (lo + hi) / 2;
      if (breakLines(tokens, widths, spaceW, mid).length <= n) hi = mid; else lo = mid;
    }
    const lines = breakLines(tokens, widths, spaceW, hi);
    const lw = Math.max(...lines.map((l) => l.w));
    const size = Math.min(boxW / lw * REF, boxH / (lines.length * lineH), maxSize);
    // prefer fewer lines unless more lines buy a clearly larger size
    if (!best || size > best.size * 1.04) best = { size, lines, n: lines.length };
  }
  const strings = best.lines.map((l) => joinLine(tokens, l.idx));
  let size = best.size;
  // verify against real shaping (kerning, ligatures, joined scripts) and shrink if needed
  for (let pass = 0; pass < 3; pass++) {
    ctx.font = `${weight} ${size}px ${FONT_STACK}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacingEm * size}px`;
    const w = Math.max(...strings.map((s) => ctx.measureText(s).width));
    if (w <= boxW) break;
    size *= (boxW / w) * 0.995;
  }
  return { lines: strings, size };
}

/**
 * One text surface = a sharp RGBA canvas (premultiplied; alpha is the engraving mask, rgb carries
 * emoji colour) + a quarter-res glow canvas (R: tight blur for the bevel, G: wide blur for the halo).
 */
export class TextSurface {
  constructor(maxDim, anisotropy) {
    this.maxDim = maxDim;
    this.canvas = document.createElement('canvas');
    this.glowCanvas = document.createElement('canvas');
    this.probe = document.createElement('canvas');
    this.probe.width = 96; this.probe.height = 96;
    this.ctx = this.canvas.getContext('2d');
    this.gctx = this.glowCanvas.getContext('2d');
    this.pctx = this.probe.getContext('2d', { willReadFrequently: true });
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.premultiplyAlpha = true;
    this.tex.colorSpace = THREE.NoColorSpace;
    this.tex.anisotropy = anisotropy;
    this.tex.minFilter = THREE.LinearMipmapLinearFilter;
    this.tex.magFilter = THREE.LinearFilter;
    this.tex.generateMipmaps = true;
    this.glow = new THREE.CanvasTexture(this.glowCanvas);
    this.glow.colorSpace = THREE.NoColorSpace;
    this.glow.minFilter = THREE.LinearFilter; this.glow.magFilter = THREE.LinearFilter;
    this.glow.generateMipmaps = false;
    this.texel = new THREE.Vector2(1 / 2048, 1 / 1024);
    this.gtexel = new THREE.Vector2(1 / 512, 1 / 256);
    this.points = new Float32Array(0);   // uv pairs lying on the glyphs (spark emitters)
    this.aspect = 0;
  }

  render(text, aspect, opts = {}) {
    const { signature = '', heavy = false } = opts;
    const W = Math.round(aspect >= 1 ? this.maxDim : this.maxDim * aspect);
    const H = Math.round(aspect >= 1 ? this.maxDim / aspect : this.maxDim);
    const c = this.canvas, ctx = this.ctx;
    if (c.width !== W || c.height !== H) {
      c.width = W; c.height = H;
      this.glowCanvas.width = Math.max(64, W >> 2); this.glowCanvas.height = Math.max(64, H >> 2);
      this.tex.dispose(); this.glow.dispose();
    }
    this.aspect = aspect;
    this.texel.set(1 / W, 1 / H);
    this.gtexel.set(1.3 / this.glowCanvas.width, 1.3 / this.glowCanvas.height);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const minDim = Math.min(W, H);
    const padX = Math.max(W * 0.085, minDim * 0.105), padY = Math.max(H * 0.12, minDim * 0.105);
    let boxW = W - padX * 2, boxH = H - padY * 2;
    const latin = LATIN_ONLY.test(text);
    const tall = TALL_SCRIPT.test(text);
    const lineH = tall ? 1.5 : (latin ? 1.16 : 1.28);
    const spacing = latin ? (heavy ? 0.05 : 0.03) : 0;
    const weight = heavy ? 900 : 700;

    let sig = signature ? `— ${signature}` : '';
    let sigSize = 0, sigBlock = 0, sigLines = [sig];
    if (sig) {
      sigSize = minDim * 0.062;
      ctx.font = `600 ${sigSize}px ${FONT_STACK}`;
      if ('letterSpacing' in ctx) ctx.letterSpacing = LATIN_ONLY.test(sig) ? `${sigSize * 0.12}px` : '0px';
      const sw = ctx.measureText(sig).width;
      if (sw > boxW * 1.25 && sig.indexOf(' ', 2) > 0) {
        // too long for one line at a readable size: break at the space nearest the middle
        let cut = -1, bestD = 1e9;
        for (let k = 3; k < sig.length - 1; k++) if (sig[k] === ' ' && Math.abs(k - sig.length / 2) < bestD) { bestD = Math.abs(k - sig.length / 2); cut = k; }
        if (cut > 0) sigLines = [sig.slice(0, cut), sig.slice(cut + 1)];
      }
      const widest = Math.max(...sigLines.map((l) => ctx.measureText(l).width));
      if (widest > boxW) sigSize *= boxW / widest;
      sigBlock = sigSize * (2.3 + (sigLines.length - 1) * 1.25);
      boxH -= sigBlock;
    }

    const fit = fitText(ctx, text, weight, boxW, boxH, Math.min(boxH * 0.62, minDim * 0.42), lineH, spacing);
    const size = fit.size;
    ctx.font = `${weight} ${size}px ${FONT_STACK}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacing * size}px`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.direction = RTL_FIRST.test(text) ? 'rtl' : 'ltr';
    ctx.fillStyle = '#fff';
    const mH = ctx.measureText('H');
    const cap = (mH.actualBoundingBoxAscent || size * 0.7);
    const blockH = fit.lines.length * size * lineH;
    const top = padY + (boxH - blockH) / 2;
    const cx = W / 2 + (spacing * size) / 2;
    fit.lines.forEach((line, i) => {
      const y = top + i * size * lineH + (size * lineH + cap) / 2;
      ctx.fillText(line, cx, y);
    });
    if (sig) {
      ctx.font = `600 ${sigSize}px ${FONT_STACK}`;
      const ls = LATIN_ONLY.test(sig) ? sigSize * 0.12 : 0;
      if ('letterSpacing' in ctx) ctx.letterSpacing = `${ls}px`;
      ctx.direction = RTL_FIRST.test(signature) ? 'rtl' : 'ltr';
      const yLast = H - padY - sigSize * 0.41;
      const y = yLast - (sigLines.length - 1) * sigSize * 1.25;
      sigLines.forEach((l, i) => ctx.fillText(l, W / 2 + ls / 2, y + i * sigSize * 1.25));
      // a small chiselled rule above the signature
      const rw = Math.min(boxW * 0.22, ctx.measureText(sigLines[0]).width * 0.5);
      ctx.fillRect(W / 2 - rw, y - sigSize * 1.38, rw * 2, Math.max(2, sigSize * 0.045));
      const dsz = sigSize * 0.14;
      ctx.save(); ctx.translate(W / 2, y - sigSize * 1.38 + sigSize * 0.022); ctx.rotate(Math.PI / 4);
      ctx.fillRect(-dsz, -dsz, dsz * 2, dsz * 2); ctx.restore();
    }
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';

    // glow / bevel map
    const g = this.gctx, gw = this.glowCanvas.width, gh = this.glowCanvas.height;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetX = 0;
    g.fillStyle = '#000'; g.fillRect(0, 0, gw, gh);
    g.globalCompositeOperation = 'lighter';
    const off = gw * 2 + 64;
    g.shadowOffsetX = off; g.shadowOffsetY = 0;
    g.shadowColor = '#ff0000'; g.shadowBlur = Math.max(1.5, Math.min(gw, gh) * 0.008);
    g.drawImage(c, -off, 0, gw, gh);
    g.shadowColor = '#00ff00'; g.shadowBlur = Math.min(gw, gh) * 0.07;
    g.drawImage(c, -off, 0, gw, gh);
    g.drawImage(c, -off, 0, gw, gh);
    g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetX = 0;
    g.globalCompositeOperation = 'source-over';

    // glyph sample points for spark emitters
    const p = this.pctx, pw = this.probe.width, ph = this.probe.height;
    p.clearRect(0, 0, pw, ph);
    p.drawImage(c, 0, 0, pw, ph);
    const data = p.getImageData(0, 0, pw, ph).data;
    const pts = [];
    for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
      if (data[(y * pw + x) * 4 + 3] > 110) pts.push((x + 0.5) / pw, 1 - (y + 0.5) / ph);
    }
    this.points = new Float32Array(pts);
    this.tex.needsUpdate = true;
    this.glow.needsUpdate = true;
  }

  dispose() {
    this.tex.dispose(); this.glow.dispose();
    this.canvas.width = this.canvas.height = 1;
    this.glowCanvas.width = this.glowCanvas.height = 1;
  }
}
