/* Fetch and parse RSS 2.0, RSS 1.0 (RDF) and Atom feeds. No dependencies. */

export const USER_AGENT = "Mozilla/5.0 (compatible; NewsFeedReader/2.0)";
const MAX_BYTES = 6_000_000;

const NAMED = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…",
  mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
  laquo: "«", raquo: "»", bull: "•", middot: "·", copy: "©", reg: "®",
  trade: "™", euro: "€", pound: "£", deg: "°", shy: "", zwnj: "\u200c",
  zwj: "\u200d", iexcl: "¡", iquest: "¿", ordf: "ª", ordm: "º", sbquo: "‚", bdquo: "„",
};
const ACCENTS = {
  grave: "\u0300", acute: "\u0301", circ: "\u0302", tilde: "\u0303",
  uml: "\u0308", ring: "\u030a", cedil: "\u0327", caron: "\u030c",
};

export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (whole, body) => {
    if (body[0] === "#") {
      const code = /^#x/i.test(body) ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
        ? String.fromCodePoint(code)
        : "";
    }
    if (body in NAMED) return NAMED[body];
    const accent = /^([a-z])(grave|acute|circ|tilde|uml|ring|cedil|caron)$/i.exec(body);
    if (accent) return (accent[1] + ACCENTS[accent[2].toLowerCase()]).normalize("NFC");
    return { szlig: "ß", aelig: "æ", AElig: "Æ", oslash: "ø", Oslash: "Ø" }[body] ?? whole;
  });
}

/*
 * Markup is scanned forwards, once. A pattern such as <p>...</p> looks again to
 * the end of the text for every tag nobody closed, and a single broken page
 * could then hold up the whole build for hours.
 */

/** Replaces everything between two marks. */
function between(text, open, close, replace) {
  let out = "";
  let at = 0;
  for (;;) {
    const start = text.indexOf(open, at);
    const end = start < 0 ? -1 : text.indexOf(close, start + open.length);
    if (end < 0) return out + text.slice(at);
    out += text.slice(at, start) + replace(text.slice(start + open.length, end));
    at = end + close.length;
  }
}

/** Every closed element of these names ("item|entry"): where it starts and ends, and its inner markup. */
export function elements(text, names, limit = Infinity) {
  const open = new RegExp(`<(${names})(?=[\\s>])`, "gi");
  const unclosed = new Set();
  const found = [];
  for (let m; found.length < limit && (m = open.exec(text)); ) {
    const name = m[1].toLowerCase();
    if (unclosed.has(name)) continue;
    const inner = text.indexOf(">", open.lastIndex) + 1;
    if (!inner) break;
    const close = new RegExp(`</${name}\\s*>`, "gi");
    close.lastIndex = inner;
    const c = close.exec(text);
    if (!c) {
      unclosed.add(name);
      continue;
    }
    found.push({ start: m.index, end: close.lastIndex, inner: text.slice(inner, c.index) });
    open.lastIndex = close.lastIndex;
  }
  return found;
}

/** Every opening tag of these names, whole. */
function tags(text, names) {
  const open = new RegExp(`<(?:${names})\\b`, "gi");
  const found = [];
  for (let m; (m = open.exec(text)); ) {
    const end = text.indexOf(">", open.lastIndex) + 1;
    if (!end) break;
    found.push(text.slice(m.index, end));
    open.lastIndex = end;
  }
  return found;
}

/** The text without these elements. */
export function without(text, names) {
  let out = "";
  let at = 0;
  for (const { start, end } of elements(text, names)) {
    out += `${text.slice(at, start)} `;
    at = end;
  }
  return out + text.slice(at);
}

const unwrap = (s) => between(s, "<![CDATA[", "]]>", (inner) => inner);

/** Raw inner markup of the first of `names` present in the block. */
function tag(block, ...names) {
  for (const name of names) {
    const [first] = elements(block, name, 1);
    if (first && unwrap(first.inner).trim()) return first.inner.trim();
  }
  return "";
}

function attr(element, name) {
  const m = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(element);
  return m ? decodeEntities(m[2] ?? m[3] ?? "").trim() : "";
}

/** Markup to plain text. Feeds commonly double-escape, hence two passes. */
export function plain(raw) {
  let s = unwrap(raw);
  for (let i = 0; i < 2; i++) {
    s = between(without(decodeEntities(s), "script|style|figcaption"), "<!--", "-->", () => " ").replace(/<\/?[a-z][^<>]*>/gi, " ");
  }
  return s.replace(/[\s\u00a0]+/g, " ").trim();
}

function httpUrl(raw, base) {
  try {
    const address = decodeEntities(unwrap(raw)).trim();
    if (address.length > 2000) return "";
    const url = new URL(address, base);
    return /^https?:$/.test(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function findLink(block, base) {
  const rss = tag(block, "link");
  if (rss && !rss.includes("<link")) {
    const url = httpUrl(rss, base);
    if (url) return url;
  }
  const links = tags(block, "(?:atom:)?link");
  const pick = links.find((l) => /rel=["']alternate/i.test(l)) || links.find((l) => !/\srel=/i.test(l));
  if (pick && attr(pick, "href")) return httpUrl(attr(pick, "href"), base);
  const guid = tag(block, "guid");
  return /^https?:/i.test(unwrap(guid)) ? httpUrl(guid, base) : "";
}

const WIDE_ENOUGH = 800; // for a card on a sharp screen

function findImage(block, base) {
  const media = tags(block, "media:content|media:thumbnail|enclosure")
    .map((el) => ({ el, url: attr(el, "url"), width: Number(attr(el, "width")) || 0 }))
    .filter(({ el, url }) => {
      if (!url) return false;
      const type = attr(el, "type") || attr(el, "medium");
      return type ? /image/i.test(type) : /thumbnail/i.test(el) || !/\.(mp[34]|m4a|webm|pdf)(\?|$)/i.test(url);
    })
    .sort((a, b) => b.width - a.width);
  /* The smallest that will do, or else the largest there is. */
  let url = (media.findLast(({ width }) => width >= WIDE_ENOUGH) || media[0])?.url;
  if (!url) {
    const own = unwrap(tag(block, "image", "thumbnail", "featured_image"));
    if (own) url = /<url>/i.test(own) ? tag(own, "url") : /^https?:\S+$/i.test(own) ? own : "";
  }
  if (!url) {
    const html = decodeEntities(unwrap(block));
    const img = tags(html, "img").find(
      (el) => !/pixel|feedburner|doubleclick|1x1|emoji|gravatar|width=["']1["']/i.test(el)
    );
    if (img) url = attr(img, "src");
  }
  /* Some publishers' templates print a missing photo as a word. */
  const resolved = url && !/(^|\/)(undefined|null)$/.test(url) ? httpUrl(url, base) : "";
  /* The app is served over HTTPS, where insecure images are blocked anyway. */
  return resolved.replace(/^http:/, "https:");
}

export function parseFeed(xml, base) {
  return elements(xml, "item|entry")
    .map(({ inner: block }) => {
      const date = plain(tag(block, "pubDate", "published", "dc:date", "updated", "date"));
      const time = Date.parse(date);
      const categories = [
        ...elements(block, "category").map((c) => plain(c.inner)),
        ...tags(block, "category").filter((el) => el.endsWith("/>")).map((el) => attr(el, "term")),
      ].filter(Boolean);
      return {
        title: plain(tag(block, "title")),
        summary: plain(tag(block, "description", "summary", "content:encoded", "content")),
        url: findLink(block, base),
        image: findImage(block, base),
        published: Number.isNaN(time) ? 0 : time,
        categories,
      };
    })
    .filter((item) => item.title && item.url);
}

export function decodeBody(buffer, contentType) {
  const head = buffer.subarray(0, 200).toString("latin1");
  const charset =
    /encoding=["']([\w-]+)["']/i.exec(head)?.[1] || /charset=["']?([\w-]+)/i.exec(contentType)?.[1] || "utf-8";
  try {
    /* Servers often name the wrong charset. Text that is valid UTF-8 is UTF-8. */
    if (!/^iso-2022/i.test(charset)) return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    /* It really is something older. */
  }
  try {
    return new TextDecoder(charset).decode(buffer);
  } catch {
    return new TextDecoder("utf-8").decode(buffer);
  }
}

/** The domain somebody registered: news.example.co.uk is example.co.uk. */
export function siteOf(url) {
  const parts = new URL(url).hostname.split(".");
  return parts.slice(/^(ac|co|com|edu|go|gob|gov|info|ne|net|news|or|org)$/.test(parts.at(-2)) && parts.length > 2 ? -3 : -2).join(".");
}

export async function fetchFeed(url, { timeout = 15000 } = {}) {
  const res = await fetch(url, {
    headers: {
      "user-agent": USER_AGENT,
      accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5",
    },
    signal: AbortSignal.timeout(timeout),
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`HTTP ${res.status}`);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new Error("feed too large");
    chunks.push(chunk);
  }
  const xml = decodeBody(Buffer.concat(chunks), res.headers.get("content-type") || "");
  const items = parseFeed(xml, res.url);
  if (!items.length) throw new Error("no items");
  /* An address that lapsed and now serves somebody else's stories is not that outlet any more. */
  const [asked, got] = [siteOf(url), siteOf(res.url)];
  if (asked !== got && !items.some((i) => i.url && siteOf(i.url) === asked)) throw new Error(`moved to ${got}`);
  return items;
}
