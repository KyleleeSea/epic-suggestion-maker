// Share-link codec. The whole suggestion lives in the URL hash, so nothing is
// ever sent to a server: view.html#<kind>.<base64url>
//   kind "z" = deflate-raw compressed JSON, kind "j" = plain JSON.
// Payload: { t: templateId, s: string[] slides, f: string from }

export const TEMPLATE_IDS = ['cosmos', 'forge', 'neon'];
export const FROM_MAX = 40;

const enc = new TextEncoder();
const dec = new TextDecoder();

function toB64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64Url(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '==='.slice((b64.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function pipe(bytes, stream) {
  const writer = stream.writable.getWriter();
  writer.write(bytes);
  writer.close();
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

export async function encodeShare({ t, s, f }) {
  const payload = { t, s };
  if (f) payload.f = f;
  const raw = enc.encode(JSON.stringify(payload));
  let best = 'j.' + toB64Url(raw);
  if (typeof CompressionStream === 'function') {
    try {
      const packed = 'z.' + toB64Url(await pipe(raw, new CompressionStream('deflate-raw')));
      if (packed.length < best.length) best = packed;
    } catch { /* keep the plain form */ }
  }
  return best;
}

export async function decodeShare(hash) {
  try {
    const dot = hash.indexOf('.');
    if (dot < 1) return null;
    const kind = hash.slice(0, dot);
    let bytes = fromB64Url(hash.slice(dot + 1));
    if (kind === 'z') bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
    else if (kind !== 'j') return null;
    const data = JSON.parse(dec.decode(bytes));
    if (!data || typeof data !== 'object') return null;
    return {
      t: typeof data.t === 'string' ? data.t : '',
      s: Array.isArray(data.s) ? data.s : [],
      f: typeof data.f === 'string' ? data.f : '',
    };
  } catch {
    return null;
  }
}

// Collapse whitespace and cut to a length, counting real characters (emoji-safe).
export function cleanText(value, maxLength) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\s+/g, ' ').trim();
  return Array.from(text).slice(0, maxLength).join('').trim();
}

// Always hand a template exactly meta.slides.length non-empty strings.
export function normalizeSlides(meta, input) {
  return meta.slides.map((slide, i) => {
    const text = cleanText(input?.[i], slide.maxLength ?? 90);
    return text || slide.default;
  });
}
