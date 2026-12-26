/*
 * Draws a story as a picture to share, for places where a link is no use. With
 * the story's photo where its publisher lets one be drawn: about half do.
 */
const INK = "#141414", BLOCK = "#1f1f1f", PAPER = "#fff";
const FAMILY = "Schibsted";
const SYSTEM = 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif';
const LOCAL = {
  ja: '"Hiragino Sans", "Yu Gothic UI", "Noto Sans JP", "Noto Sans CJK JP"',
  ko: '"Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", "Noto Sans CJK KR"',
  zh: '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", "Noto Sans CJK SC"',
  "zh-Hans": '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", "Noto Sans CJK SC"',
  "zh-Hant": '"PingFang TC", "Microsoft JhengHei", "Noto Sans TC", "Noto Sans CJK TC"',
  ur: '"Noto Nastaliq Urdu", "Urdu Typesetting"',
};
const UNSPACED = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff\uff66-\uff9f]/;
const NO_START = /^[\p{M}\p{Pe}\p{Pf}\p{Po}ぁ-ゟァィゥェォッャュョー々～〜%‰℃]/u; // hiragana stays with its word
const NO_END = /[\d\p{Ps}\p{Pi}$¥£€]$|^[\u0e00-\u17ff]\p{M}*$/u; // nor a number without its counter

function segment(text, lang, granularity) {
  try {
    return Array.from(new Intl.Segmenter(lang, { granularity }).segment(text), (s) => s.segment);
  } catch {
    return text.match(/\P{M}\p{M}*/gu) || [];
  }
}

/** The pieces a line may be broken between, each with the spaces that follow it. */
function pieces(text, lang) {
  const out = [];
  for (const word of text.trim().match(/[^ \n\t\u200b]+[ \n\t\u200b]*/g) || []) {
    if (!UNSPACED.test(word)) {
      if (out.length && /^[»?!:;%–—]/.test(word)) out[out.length - 1] += word;
      else out.push(word);
      continue;
    }
    segment(word, lang, "word").forEach((part, i) => {
      if (i && (NO_START.test(part) || NO_END.test(out.at(-1)))) out[out.length - 1] += part;
      else out.push(part);
    });
  }
  return out;
}

function wrap(ctx, parts, width, lang) {
  const lines = [];
  let line = "";
  const wide = (s) => ctx.measureText(s.trimEnd()).width > width;
  for (const part of parts) {
    if (!wide(line + part)) { line += part; continue; }
    if (line) lines.push(line.trimEnd());
    line = part;
    if (wide(part)) { // a word longer than the line
      line = "";
      for (const c of segment(part, lang, "grapheme")) {
        if (line && wide(line + c)) { lines.push(line); line = ""; }
        line += c;
      }
    }
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines;
}

/** As many lines, but with no scrap of a last one, where a slightly narrower measure helps. */
function tidy(ctx, parts, width, lang) {
  const plain = wrap(ctx, parts, width, lang);
  for (let w = width, lines = plain; w > width * 0.75 && lines.length === plain.length; lines = wrap(ctx, parts, w -= 40, lang)) {
    if (ctx.measureText(lines.at(-1)).width > width / 4) return lines;
  }
  return plain;
}

/** The same number of lines in the narrowest measure, so they end up even. */
function balance(ctx, parts, width, lang) {
  let best = wrap(ctx, parts, width, lang);
  if (best.length < 2) return best;
  let lo = width / 2, hi = width;
  while (hi - lo > 8) {
    const mid = (lo + hi) / 2, lines = wrap(ctx, parts, mid, lang);
    if (lines.length > best.length) lo = mid; else { hi = mid; best = lines; }
  }
  return best;
}

const W = 1080, H = 1350, M = 84; // 4:5: whole in a chat, a post and a story
const TOP = 84, FOOT = 150, GAP = 54, BEND = 140, PHOTO = 400;

/**
 * The take on a dark block, the points on paper, the `photo` above both if there is one.
 * `credit` turns the outlet's name into the line that says it is the source;
 * `labels` is { brand, site }.
 * @returns {Promise<HTMLCanvasElement>}
 */
export async function drawCard({ take, points, outlet, photo, credit, lang, dir, labels }) {
  await document.fonts.load(`650 40px ${FAMILY}`, `A${take}${points.join("")}${outlet}`).catch(() => {});
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  canvas.lang = lang; // Han and Arabic letters differ by language
  const ctx = canvas.getContext("2d", { alpha: false });
  if ("lang" in ctx) ctx.lang = lang;
  ctx.direction = dir;

  const rtl = dir === "rtl", start = rtl ? W - M : M, end = W - start;
  const own = `"${FAMILY}"`, local = LOCAL[lang];
  // Urdu numerals look wrong in a Latin face beside Nastaliq, so there the local font leads.
  const story = (lang === "ur" ? [local, own, SYSTEM] : [own, local, SYSTEM]).filter(Boolean).join(", ");
  const tight = /^[\u0000-\u052f\u1e00-\u20cf]*$/.test(take) ? -0.012 : 0;
  const font = (weight, size, family = story) => {
    ctx.font = `${weight} ${size}px ${family}`;
    ctx.letterSpacing = `${weight > 600 ? (family === own ? -0.012 : tight) * size : 0}px`;
  };
  const text = (s, x, y, color, align = "start") => { ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(s, x, y); };
  // Line height from the letters themselves: Urdu needs twice what Latin does.
  const lead = (s, size, ratio) => {
    const { actualBoundingBoxAscent: a, actualBoundingBoxDescent: d } = ctx.measureText(s);
    const height = Math.min(Math.max(size * ratio, (a + d) * 1.02), size * 2.15);
    return { height, base: (height - a - d) / 2 + a };
  };

  const width = W - 2 * M, heading = pieces(take, lang), items = points.map((p) => pieces(p, lang));
  font(450, 30);
  let source = credit(`\u2068${outlet}\u2069`);
  for (let name = segment(outlet, lang, "grapheme"); name.length > 1 && ctx.measureText(source).width > width;) {
    name = name.slice(0, -1);
    source = credit(`\u2068${name.join("").trimEnd()}…\u2069`);
  }
  const meta = lead(source, 30, 1.9);

  const head = photo ? PHOTO + 44 : TOP;
  const set = (t) => {
    const big = 54 * 2.4 ** t, small = 30 * 1.5 ** t;
    font(750, big);
    const h = { size: big, lines: balance(ctx, heading, width, lang), ...lead(take, big, 1.13) };
    font(450, small);
    const p = { size: small, gap: small * 1.1, ...lead(points.join(" "), small, 1.36) };
    p.items = items.map((parts) => tidy(ctx, parts, width, lang));
    p.total = p.items.flat().length * p.height + (items.length - 1) * p.gap;
    return { h, p, fits: head + meta.height + h.lines.length * h.height + p.total + 2 * GAP + FOOT <= H };
  };
  // The largest size that fits. Past the smallest one worth reading, the last point goes.
  const most = photo ? 0.6 : 1;
  let best = set(most);
  for (let t = most - 0.05; !best.fits; t -= 0.05) {
    if (t < (photo ? 0 : -0.35)) { if (items.length < 2) break; items.pop(); t = photo ? 0.3 : 0; }
    best = set(t);
  }
  const { h, p } = best, edge = H - FOOT - p.total - GAP;

  ctx.fillStyle = PAPER; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = BLOCK; ctx.beginPath();
  const near = rtl ? W : 0, far = W - near; // the bend is in the corner where lines end
  ctx.moveTo(near, 0); ctx.lineTo(far, 0); ctx.arcTo(far, edge, near, edge, BEND); ctx.lineTo(near, edge);
  ctx.fill();

  let y = edge - GAP - h.lines.length * h.height;
  if (photo) {
    /* What the words leave over. Cropped nearer the top, where the faces are. */
    const tall = Math.round(y - meta.height - 44), scale = Math.max(W / photo.naturalWidth, tall / photo.naturalHeight);
    const w = W / scale, h = tall / scale;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(photo, (photo.naturalWidth - w) / 2, (photo.naturalHeight - h) * 0.3, w, h, 0, 0, W, tall);
  }
  font(450, 30); text(source, start, y - meta.height + meta.base - 8, "#a0a09d");
  font(750, h.size);
  for (const line of h.lines) { text(line, start, y + h.base, PAPER); y += h.height; }

  y = edge + GAP;
  font(450, p.size);
  p.items.forEach((lines, i) => {
    if (i) { ctx.fillStyle = "#d5d5d2"; ctx.fillRect(M, Math.round(y - p.gap / 2), width, 2); }
    for (const line of lines) { text(line, start, y + p.base, INK); y += p.height; }
    y += p.gap;
  });

  const foot = H - 66, mark = rtl ? start - 49 : start + 6;
  ctx.strokeStyle = INK; ctx.lineWidth = 11; ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(mark, foot - 22); ctx.lineTo(mark + 43, foot - 22);
  ctx.moveTo(mark, foot - 3); ctx.lineTo(mark + 25, foot - 3);
  ctx.stroke();
  font(750, 36, own); text(labels.brand, rtl ? start - 68 : start + 68, foot, INK);
  font(450, 28, own); text(labels.site, end, foot, "#686866", "end");
  return canvas;
}
