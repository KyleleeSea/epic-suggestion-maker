// Text layout for the in-world displays: canvas-rendered so any script, emoji and punctuation
// works through system font fallback. User text only ever reaches fillText / measureText.

export const DISPLAY_FONT = '"Saira Condensed"';
export const FONT_STACK = `${DISPLAY_FONT}, "Chakra Petch", system-ui, -apple-system, "Segoe UI", "Hiragino Sans", "Noto Sans", "Noto Sans CJK JP", "Microsoft YaHei", "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;

const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
export const graphemes = (s) => (segmenter ? Array.from(segmenter.segment(s), (x) => x.segment) : Array.from(s));

const CJK = /[⺀-鿿가-힯豈-﫿＀-￯]/;
const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;
const NO_BREAK_BEFORE = /^[、。，．！？）」』】〉》ー!?,.;:)\]…]/;

function tokenize(text) {
  const out = [];
  for (const word of text.split(' ')) {
    if (!word) continue;
    let buf = '';
    let first = true;
    const flush = () => {
      if (!buf) return;
      out.push({ s: buf, sp: first && out.length > 0 });
      first = false;
      buf = '';
    };
    for (const g of graphemes(word)) {
      if (CJK.test(g)) {
        flush();
        if (NO_BREAK_BEFORE.test(g) && out.length && !first) out[out.length - 1].s += g;
        else {
          out.push({ s: g, sp: first && out.length > 0 });
          first = false;
        }
      } else buf += g;
    }
    flush();
  }
  return out;
}

function wrap(ctx, tokens, maxW) {
  const lines = [];
  let cur = '';
  let broke = false;
  const pushLong = (s) => {
    // a single unbreakable run wider than the box: break by grapheme
    let piece = '';
    for (const g of graphemes(s)) {
      if (piece && ctx.measureText(piece + g).width > maxW) {
        lines.push(piece);
        piece = g;
        broke = true;
      } else piece += g;
    }
    return piece;
  };
  for (const tok of tokens) {
    const cand = cur ? cur + (tok.sp ? ' ' : '') + tok.s : tok.s;
    if (ctx.measureText(cand).width <= maxW) {
      cur = cand;
      continue;
    }
    if (cur) lines.push(cur);
    cur = ctx.measureText(tok.s).width > maxW ? pushLong(tok.s) : tok.s;
  }
  if (cur) lines.push(cur);
  let maxLine = 0;
  for (const l of lines) maxLine = Math.max(maxLine, ctx.measureText(l).width);
  return { lines, broke, maxW: maxLine };
}

// Vertical extent of the ink: first line's ascent above its baseline, last line's descent below.
function inkOf(ctx, lines, size) {
  const m0 = ctx.measureText(lines[0]);
  const m1 = lines.length > 1 ? ctx.measureText(lines[lines.length - 1]) : m0;
  let asc = m0.actualBoundingBoxAscent;
  let desc = m1.actualBoundingBoxDescent;
  if (!(asc > 0)) asc = size * 0.74;
  if (!(desc >= 0)) desc = size * 0.2;
  // keep a floor so one-letter lines such as "a" or "…" do not blow up beyond reason
  asc = Math.max(asc, size * 0.5);
  desc = Math.max(desc, size * 0.02);
  return { asc, desc };
}

// Largest type that fits the box. The box is filled by the *ink* (cap height and real
// descenders, not the font's em box), every line count is tried (fewer lines are slightly
// preferred), words are only split when a single word cannot fit, and the wrap is balanced.
export function fitText(ctx, text, boxW, boxH, opts = {}) {
  const weight = opts.weight ?? 800;
  const lh = Math.max(opts.lineHeight ?? 1.06, 1.0);
  const minSize = opts.minSize ?? 6;
  const maxSize = opts.maxSize ?? boxH * 1.4;
  const tokens = tokenize(text);
  const fontAt = (size) => `${weight} ${size}px ${FONT_STACK}`;
  const dir = RTL.test(text) ? 'rtl' : 'ltr';
  ctx.textBaseline = 'alphabetic';
  ctx.direction = dir;
  if (!tokens.length) {
    return { size: minSize, lines: [], lineHeight: minSize * lh, width: 0, height: 0, asc: 0, desc: 0, font: fontAt(minSize) };
  }
  const fits = (size, n, allowBreak) => {
    ctx.font = fontAt(size);
    const r = wrap(ctx, tokens, boxW);
    if (r.lines.length > n || r.maxW > boxW + 0.5 || (r.broke && !allowBreak)) return null;
    const ink = inkOf(ctx, r.lines, size);
    const h = (r.lines.length - 1) * lh * size + ink.asc + ink.desc;
    return h <= boxH ? r.lines.length : null;
  };
  const search = (n, allowBreak) => {
    let lo = minSize;
    let hi = Math.min(maxSize, boxH / ((n - 1) * lh + 0.52));
    if (hi < lo) return null;
    let found = null;
    for (let i = 0; i < 12; i++) {
      const mid = i === 0 ? hi : (lo + hi) / 2;
      const k = fits(mid, n, allowBreak);
      if (k) {
        found = { size: mid, n: k };
        lo = mid;
        if (i === 0) break;
      } else hi = mid;
    }
    return found;
  };
  let best = null;
  for (const allowBreak of [false, true]) {
    for (let n = 1; n <= 9; n++) {
      if (best && (boxH / ((n - 1) * lh + 0.52)) * Math.pow(0.9, n - 1) < best.score) break;
      const f = search(n, allowBreak);
      if (!f) continue;
      const score = f.size * Math.pow(0.9, f.n - 1);
      if (!best || score > best.score) best = { ...f, score, allowBreak };
    }
    if (best) break;
  }
  const size = Math.max(minSize, Math.floor(best ? best.size : minSize));
  ctx.font = fontAt(size);
  let res = wrap(ctx, tokens, boxW);
  if (res.lines.length > 1) {
    const n = res.lines.length;
    let a = boxW * 0.3;
    let b = boxW;
    for (let i = 0; i < 9; i++) {
      const m = (a + b) / 2;
      const r = wrap(ctx, tokens, m);
      if (r.lines.length <= n && (!r.broke || res.broke)) b = m;
      else a = m;
    }
    const r = wrap(ctx, tokens, b);
    if (r.lines.length <= n && (!r.broke || res.broke)) res = r;
  }
  const ink = inkOf(ctx, res.lines, size);
  const height = (res.lines.length - 1) * lh * size + ink.asc + ink.desc;
  return { size, lines: res.lines, lineHeight: size * lh, width: res.maxW, height, asc: ink.asc, desc: ink.desc, font: fontAt(size), dir };
}

// Draws a fitted block with its ink box centred on (cx, cy).
export function drawBlock(ctx, layout, cx, cy, fill = '#fff') {
  if (!layout.lines.length) return;
  ctx.font = layout.font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.direction = layout.dir || 'ltr';
  ctx.fillStyle = fill;
  const y0 = cy - layout.height / 2 + layout.asc;
  layout.lines.forEach((line, i) => {
    ctx.fillText(line, cx, y0 + i * layout.lineHeight);
  });
}
