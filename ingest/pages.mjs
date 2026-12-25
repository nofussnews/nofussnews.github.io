/*
 * Plain pages for people who come from a shared link, a search engine or
 * without scripts. All of this is third-party text: nothing goes in unescaped,
 * and nothing but http(s) addresses becomes a link.
 *
 * A story's page does not forward to the app. It shows the whole brief as it
 * is, at once and without scripts, also when the story has left the front page.
 */
const SITE = process.env.SITE || "https://nofussnews.github.io/";
const ISSUES = "https://github.com/nofussnews/nofussnews.github.io/issues/new";
const KEPT = 7 * 24 * 3_600_000;
const MOST = 10_000;
const RTL = /^(ar|ckb|dv|fa|he|ps|sd|ur)\b/;

const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escape = (text) => String(text ?? "").replace(/[&<>"']/g, (c) => ENTITIES[c]);

/** An address ready for an attribute, or "" if it is not a web address. */
export function link(address, protocols = /^https?:$/) {
  try {
    const url = new URL(address);
    return protocols.test(url.protocol) ? escape(url.href) : "";
  } catch {
    return "";
  }
}

/**
 * What to make pages for: every story with a brief in these editions, and
 * those of the last week that have left them, newest first, while their outlet
 * is still a source. A story in several countries opens where it ranks highest.
 * An English translation shares its story's id, so its name ends in -en.
 */
export function keepPages(carried, editions, now, isSource) {
  const current = new Map();
  for (const [key, stories] of editions) {
    const [place, lang] = key.split(/\.(.*)/s);
    stories.forEach(({ id, s, a, u, i, p, o, b }, position) => {
      const name = o ? `${id}-en` : id;
      if (!b || !/^[0-9a-f]{12}$/.test(id) || current.get(name)?.position <= position) return;
      current.set(name, { position, page: { name, id, place, lang, s, a, u, i, p, q: b.q, points: b.p } });
    });
  }
  const older = carried.filter(({ name, place, s, p }) => !current.has(name) && p > now - KEPT && isSource(place, s));
  return [...[...current.values()].map(({ page }) => page), ...older.sort((a, b) => b.p - a.p)].slice(0, MOST);
}

/* As the app shows it: a headline has no full stop, unless it ends in initials. */
const takeOf = (q) => q.replace(/([^.\p{Lu}])[.。।]$/u, "$1");

export function storyPage({ name, id, place, lang, s, a, u, i, p, q, points }, strings) {
  const words = strings[lang.split("-")[0]] || strings.en;
  const take = escape(takeOf(q));
  const outlet = escape(a || s);
  const photo = link(i, /^https:$/);
  const source = link(u);
  const address = link(new URL(`s/${name}.html`, SITE));
  const app = escape(`../?${new URLSearchParams({ place, story: id, lang })}`);
  const date = new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeZone: "UTC" }).format(p);
  return `<!doctype html>
<html lang="${escape(lang)}" dir="${RTL.test(lang) ? "rtl" : "ltr"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' https:; style-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'">
<title>${take}</title>
<meta name="description" content="${escape(points[0])}">
<meta name="author" content="${outlet}">
<meta name="robots" content="noindex">
<meta property="og:site_name" content="No Fuss News">
<meta property="og:type" content="article">
<meta property="og:title" content="${take}">
<meta property="og:description" content="${escape(points[0])}">
<meta property="og:url" content="${address}">
<meta property="og:image" content="${photo || link(new URL("icons/preview.png", SITE))}">
<meta name="twitter:card" content="summary_large_image">
<link rel="canonical" href="${address}">
<link rel="icon" href="../icons/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="../app.css">
</head>
<body>
<header id="head"><a class="brand" href="../"><img src="../icons/mark.svg" alt="" width="22" height="22"><span dir="ltr">No Fuss News</span></a></header>
<main class="scroller view narrow">
<article class="page open">
${photo && `<div class="pic"><img class="on" src="${photo}" alt="" referrerpolicy="no-referrer"></div>\n`}<p class="meta"><bdi>${outlet}</bdi><span><time datetime="${new Date(p).toISOString()}">${escape(date)}</time></span></p>
<h1 class="take">${take}</h1>
<div class="points"><div class="points-in">
<ul>${points.map((point) => `<li>${escape(point)}</li>`).join("")}</ul>
${source && `<p class="foot"><a dir="auto" href="${source}" rel="noopener noreferrer">${escape(words.readAt).replace("{source}", () => `<bdi>${outlet}</bdi>`)}</a></p>\n`}</div></div>
<a class="btn" href="${app}">${escape(words.more)}</a>
<p class="also" dir="auto">${escape(words.aiSummary)} · <a href="${escape(`${ISSUES}?${new URLSearchParams({ title: takeOf(q), body: u })}`)}" rel="noopener noreferrer">${escape(words.reportMistake)}</a></p>
</article>
</main>
</body>
</html>
`;
}

/** Puts the top stories into the front page, for whoever reads it without scripts. */
export function topStories(html, stories) {
  const items = stories.map((s) => {
    const href = s.b ? escape(`s/${s.id}${s.o ? "-en" : ""}.html`) : link(s.u);
    return `<li><a href="${href}">${escape(s.b ? takeOf(s.b.q) : s.t)}</a></li>`;
  });
  return html.replace(/<noscript>[\s\S]*?<\/noscript>/, () => `<noscript>\n      <h1>No Fuss News</h1>\n      <ul>\n        ${items.join("\n        ")}\n      </ul>\n    </noscript>`);
}
