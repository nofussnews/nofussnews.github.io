/* Turning raw feed items into clean, classified, grouped and ranked stories. Pure functions only. */
import { createHash } from "node:crypto";

export const HOUR = 3_600_000;
const MAX_SUMMARY = 320;

/* Section names as publishers write them in category tags and URL paths. */
const TOPIC_WORDS = {
  sports: "sport sports deporte deportes esporte esportes esports futbol fútbol futebol football soccer cricket olahraga spor calcio olympics tennis fussball fußball sporten спорт खेल क्रिकेट رياضة الرياضة ورزش کھیل খেলা விளையாட்டு క్రీడలు 体育 體育 运动 スポーツ 스포츠 thethao the-thao กีฬา αθλητικά ספורט",
  business: "business economy economic economia economía economie économie wirtschaft finance finances finanzas finanza finanzen markets market negocios negócios dinero money ekonomi ekonomia gospodarka bisnis talous economics companies экономика бизнес економіка व्यापार बिज़नेस कारोबार اقتصاد الاقتصاد کاروبار অর্থনীতি வணிகம் 财经 財經 经济 經濟 経済 ビジネス 경제 kinhdoanh kinh-doanh เศรษฐกิจ οικονομία",
  technology: "technology tech tecnologia tecnología technologie technologies technik digital teknologi teknoloji numerique numérique gadgets internet netzwelt технологии наука-и-техника технології टेक टेक्नोलॉजी تكنولوجيا ٹیکنالوجی প্রযুক্তি 科技 テクノロジー it 과학기술 congnghe cong-nghe เทคโนโลยี",
  science: "science sciences ciencia ciência ciencias scienza wissen wissenschaft bilim sains nauka space espacio наука विज्ञान علوم سائنس বিজ্ঞান 科学 科學 과학 khoa-hoc",
  health: "health salud saúde saude sante santé salute gesundheit saglik sağlık kesehatan zdrowie medicine wellness здоровье здоров'я स्वास्थ्य हेल्थ صحة الصحة صحت স্বাস্থ্য 健康 医療 건강 suc-khoe",
  entertainment: "entertainment entretenimiento entretenimento cultura culture kultur kultura arts art movies film films cine cinema music musica música musique celebrity celebrities espectaculos espectáculos hiburan magazin bollywood television tv lifestyle spettacoli культура मनोरंजन बॉलीवुड فن ثقافة شوبز বিনোদন சினிமா సినిమా 娱乐 娛樂 エンタメ 芸能 연예 giai-tri บันเทิง",
  environment: "environment climate environnement ambiente medioambiente meio-ambiente clima climat umwelt klima lingkungan cevre çevre planet planete planète экология पर्यावरण بيئة পরিবেশ 环境 環境 환경",
  politics: "politics politica política politique politik polityka policy election elections elecciones eleições parliament government siyaset politiikka politiek политика політика राजनीति سياسة سیاست রাজনীতি அரசியல் రాజకీయాలు 政治 정치 chinh-tri การเมือง πολιτική",
};
const TOPIC_OF = new Map(
  Object.entries(TOPIC_WORDS).flatMap(([topic, words]) => words.split(" ").map((w) => [w, topic]))
);

/** Topic from the source, then the item's own category tags, then its URL sections. */
export function topicOf(item, source) {
  if (source.topic) return source.topic;
  for (const category of item.categories.slice(0, 5)) {
    const key = category.toLowerCase().trim();
    const hit = TOPIC_OF.get(key) || key.split(/[\s/,&>|]+/).map((w) => TOPIC_OF.get(w)).find(Boolean);
    if (hit) return hit;
  }
  /* The last segment is the headline slug, where section words mean nothing. */
  let parts = [];
  try {
    parts = decodeURIComponent(new URL(item.url).pathname).toLowerCase().split("/").filter(Boolean).slice(0, -1);
  } catch {
    /* Malformed escape in the path: no section to read. */
  }
  return parts.map((p) => TOPIC_OF.get(p)).find(Boolean) || "";
}

export function canonicalUrl(raw) {
  const url = new URL(raw);
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|at_|fbclid|gclid|xtor|traffic_source|maca|cmp|ref$|rss$|source$|ns_|ito$)/i.test(key)) {
      url.searchParams.delete(key);
    }
  }
  return url.href;
}

export const idOf = (url) => createHash("sha1").update(url).digest("hex").slice(0, 12);

/* Where and by whom, as agencies open a report: "MANILA, Philippines —", "(Adnkronos) -", "DHAKA (AFP), Dec 24:". */
const DATELINE = /^\s*(?:\([^)]{2,45}\)\s*(?:[-–—=:]\s*)?|[A-Z][A-Z' ]{2,30}(?:,\s*[A-Z][\w .]{2,30}){0,3}\s*(?:,\s*)?(?:\([^)]{2,25}\)\s*)?(?:,?\s*\p{L}{3,9}\.? \d{1,2}(?:, \d{4})?)?(?:\s+-|\s*[–—:])+\s*|▲\s*)/u;

export function trimSummary(text, title) {
  let s = text
    .replace(/\s*The post .{0,300}? (appeared first|first appeared) on .*$/is, "")
    .replace(/\s*(\[?(…|\.\.\.)\]?\s*)?(Read more|Continue reading|Read full story|Leer más|Lire la suite|Weiterlesen)\b.{0,40}$/i, "…")
    .replace(/\s*\[(…|\.\.\.|&hellip;)\]\s*$/, "…")
    .trim();
  if (s.startsWith(title)) s = s.slice(title.length).replace(/^[\s.:|–—-]+/, "");
  s = s.replace(DATELINE, "");
  if (s.length < 25) return "";
  if (s.length <= MAX_SUMMARY) return s;
  const cut = s.slice(0, MAX_SUMMARY);
  /* Prefer a whole sentence, in any script; otherwise break on a space. */
  const sentence = Math.max(...[". ", "! ", "? ", "。", "！", "？", "।", "؟ ", "۔"].map((p) => cut.lastIndexOf(p)));
  if (sentence > MAX_SUMMARY * 0.45) return cut.slice(0, sentence + 1).trim();
  const space = cut.lastIndexOf(" ");
  return `${(space > MAX_SUMMARY * 0.6 ? cut.slice(0, space) : cut).trim()}…`;
}

function cleanTitle(title, source) {
  const name = source.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let s = title.replace(new RegExp(`\\s+[-–—|]\\s+${name}\\s*$`, "i"), "");
  /* AllAfrica prefixes every headline with the country it is about. */
  if (/allafrica\.com/.test(source.url)) s = s.replace(/^[\p{L} '&-]{3,32}: /u, "");
  return s
    .replace(/[\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g, "") // invisible; the joiners some scripts need stay
    .replace(/^\s*(live|en direct|en vivo|en directo|ao vivo|diretta|video|vídeo|vidéo|watch|видео|breaking( news)?)\s*[:|–-]\s+/i, "")
    .trim();
}

/* Some publishers advertise a thumbnail but serve larger sizes at a predictable address. */
const largerImage = (url) =>
  url
    .replace(/(ichef\.bbci\.co\.uk\/(?:ace\/(?:standard|ws)|news))\/\d+\//, "$1/800/")
    /* WordPress keeps the original beside its thumbnails. */
    .replace(/(\/uploads\/.*)-[12]?\d{2}x\d{2,3}(?=\.(?:jpe?g|png|webp)$)/i, "$1")
    .replace(/(\/wp-content\/[^?]+)\?(?:.*&)?w=[12]?\d{2}(?:&.*)?$/, "$1")
    .replace(/(img\.haarets\.co\.il\/.+\?)width=108&height=81$/, "$1width=800&height=600")
    .replace(/(images\.skynewsarabia\.com\/images\/.+)\/95\/53\//, "$1/800/450/");

/* Others send the photographer's original, of several megabytes. Each of these was seen to serve a smaller one. */
const SMALLER = [
  [/^https:\/\/(www\.(1news\.co\.nz|cronista\.com|ctvnews\.ca|elfinancierocr\.com|elnuevodia\.com|infobae\.com|nacion\.com|theglobeandmail\.com|thenationalnews\.com)|imagenes\.elpais\.com|images\.english\.elpais\.com|grupooctubre-pagina12-prod\.web\.arc-cdn\.net)\/resizer\/v2\//, (url) => {
    const { searchParams: query } = url;
    if (query.has("width") && query.get("width") <= 1000) return;
    query.delete("height");
    query.set("width", 1000);
  }],
  [/^https:\/\/(admin\.cnnbrasil\.com\.br|kffhealthnews\.org|laopinion\.com|variety\.com)\/wp-content\/uploads\/[^?]+$/, (url) => (url.search = "w=1000")],
  [/^https:\/\/images\.tagesschau\.de\/.+\?width=1920$/, (url) => (url.search = "width=960")],
  [/^https:\/\/npr\.brightspotcdn\.com\/dims3\//, (url) => (url.pathname = url.pathname.replace(/\/resize\/\d{4}x\d+!\//, "/resize/1000x/"))],
  [/^https:\/\/i\.f1g\.fr\/.+\/3000x\d+_crop\//, (url) => (url.pathname = url.pathname.replace(/\/3000x(\d+)_crop\//, (_, height) => `/1000x${Math.round(height / 3)}_crop/`))],
  [/^https:\/\/bilder\.deutschlandfunk\.de\/.+-1920x1920\.jpg$/, (url) => (url.pathname = url.pathname.replace("-1920x1920.jpg", "-1280x720.jpg"))],
  [/^https:\/\/e3\.365dm\.com\/.+\/1920x1080\//, (url) => (url.pathname = url.pathname.replace("/1920x1080/", "/768x432/"))],
  [/^https:\/\/ichef\.bbci\.co\.uk\/.+\.png$/, (url) => (url.pathname += ".webp")],
];

/** The same photo in a size made for a screen, where its publisher offers one. */
export function smallerImage(address) {
  const change = SMALLER.find(([pattern]) => pattern.test(address))?.[1];
  if (!change) return address;
  const url = new URL(address);
  change(url);
  return url.href;
}

/* Sections where publishers put articles somebody paid for. */
const PAID = /\/(publirreportajes?|publireportages?|publi-?editorial|advertorials?|sponsored(-content)?|branded-content|partner-content)\//i;

/*
 * Headlines that are plainly a service, not news. Each was checked against a
 * day of every edition; single words such as "quiz" or "lotto" hit real news.
 */
const SERVICE = new RegExp(
  [
    "(^|[^\\p{L}])(superenalotto|euro ?millions?\\b.*(result|résultat|tirage|sorteo|numbers)|eurojackpot.*zahl|lotto (results?|6 ?aus)|kết quả xổ số|numeri vincenti|dia de sorte|mega-sena|lotof[aá]cil|今彩539|威力彩|大樂透|ผลสลากกินแบ่ง|kábala, sorteo)",
    "horoscop[eo]|hor[oó]scopo|oroscopo|horoskop|rashifal|гороскоп|राशिफल|राशीभविष्य|রাশিফল|ராசி ?பலன்|రాశి ?ఫలాలు|રાશિફળ|ରାଶିଫଳ|ਰਾਸ਼ੀਫਲ|രാശിഫലം|ഇന്നത്തെ രാശി|حظك اليوم|오늘의 운세|今日の運勢|星座運勢|ดวงรายวัน|burç yorum",
    "(how|where) to watch\\b.*\\b(match|fight|game|live|online|tv|stream)|\\bwhere to watch: tv|what channel is|tv channel, (live )?stream|onde assistir (ao|a|à)|dónde ver .*(vivo|tv|online)|dove vedere .*(tv|streaming)|sur quelle chaîne (voir|regarder)",
    "^\\W*((\\w+ ){0,4}(daily|news|am|pm|sports?) )?quiz\\s*([:|.,]|$)|\\bdaily quiz\\b|\\bnews quiz\\b",
    "\\bpromo ?code\\b|\\bcode promo\\b|\\bbetting guide\\b|\\bbest bets\\b|spabreaks",
    "^\\W*(podcast|listen|écoutez|escucha)\\s*[:|]|^\\W*avis de recrutement",
  ].join("|"),
  "iu"
);

/** A service, or a bulletin that is only its outlet's name and an hour or date: "Tagesschau 20:00 Uhr". */
export function isService(title, outlet) {
  const [name, own] = [title.toLowerCase(), outlet.toLowerCase()];
  return SERVICE.test(title) || (name.startsWith(own) && /^[^\p{L}\p{N}]*(\d{1,4}[:./-]\d{1,2}\S*(\s+\p{L}+)?)?[^\p{L}\p{N}]*$/u.test(name.slice(own.length)));
}

/**
 * A source may say `skip`, a pattern for addresses or headlines that are not
 * news, and `ahead`, the hours by which its feed's clock runs fast.
 */
export function toStory(item, source, now) {
  const published = item.published - (source.ahead || 0) * HOUR;
  if (!item.published || published > now + HOUR || published < now - 7 * 24 * HOUR) return null;
  const url = canonicalUrl(item.url);
  const title = cleanTitle(item.title, source);
  if (title.length < 8 || title.length > 300) return null;
  if (PAID.test(url) || isService(title, source.name) || (source.skip && new RegExp(source.skip, "i").test(`${url} ${title}`))) return null;
  return {
    id: idOf(url),
    t: title,
    d: trimSummary(item.summary, item.title),
    u: url,
    i: /\.(svg|gif)(\?|$)|youtube\.com\/embed|\/thumbnail\/60x60\/|logo|placeholder|default[-_]?(image|img)/i.test(item.image) ? "" : smallerImage(largerImage(item.image)),
    p: Math.min(published, now),
    s: source.name,
    c: topicOf(item, source),
  };
}

/** A section name a publisher ends its headlines with, seen on several of them: "… | Business". */
export function dropSections(stories) {
  const tail = (s) => /\s[|｜]\s*([^|｜]{1,30})$/u.exec(s.t)?.[1];
  const uses = new Map();
  for (const s of stories) if (tail(s)) uses.set(tail(s), (uses.get(tail(s)) || 0) + 1);
  for (const s of stories) if (uses.get(tail(s)) > 2) s.t = s.t.replace(/\s*[|｜][^|｜]*$/u, "");
  return stories;
}

/**
 * One of each: a bulletin that differs only by its hour or date shows its
 * latest, marked `r` when it came on three days, as a daily column does and a
 * rising toll seldom. Newest first.
 */
export function dropRepeats(stories) {
  const latest = new Map();
  for (const s of stories) {
    const name = `${s.s}\n${s.t.toLowerCase().replace(/\p{Nd}+/gu, "#")}`;
    const known = latest.get(name);
    if (!known) latest.set(name, { story: s, last: s, days: 1 });
    else if (known.last.t !== s.t && known.last.p - s.p > 12 * HOUR) Object.assign(known, { last: s, days: known.days + 1 });
  }
  return [...latest.values()].map(({ story, days }) => (days > 2 ? { ...story, r: 1 } : story));
}

/** Drop images a source repeats across stories: those are house placeholders. */
export function dropStockImages(stories) {
  const uses = new Map();
  for (const s of stories) if (s.i) uses.set(s.i, (uses.get(s.i) || 0) + 1);
  for (const s of stories) if (uses.get(s.i) > 2) s.i = "";
  return stories;
}

/* --- Grouping --- */

const JOIN = 0.18; // average likeness at which two groups are one event

export const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u; // Korean has spaces, but its endings change every word

export function tokensOf(title) {
  const s = title.toLowerCase().normalize("NFKC");
  if (UNSPACED.test(s)) {
    const chars = [...s.replace(/[^\p{L}\p{N}\p{M}]+/gu, "")];
    return new Set(chars.slice(1).map((c, i) => chars[i] + c));
  }
  const words = s.split(/[^\p{L}\p{N}\p{M}]+/u).filter((w) => [...w].length > 2 || /^\d+$/.test(w));
  /* Trimming long words folds most inflections together: bomber, bombing, bombings. */
  return new Set(words.map((w) => [...w].slice(0, 6).join("")));
}

/**
 * Group stories about the same event, by overlap between headlines with rare
 * words counting for more. Weighting by rarity needs no stop-word lists, so it
 * works the same in every language.
 */
export function groupStories(stories, { threshold = 0.24, window = 48 * HOUR } = {}) {
  const sets = stories.map((s) => tokensOf(s.t));
  const frequency = new Map();
  for (const set of sets) for (const t of set) frequency.set(t, (frequency.get(t) || 0) + 1);
  const weight = (t) => Math.log(1 + (stories.length + 50) / frequency.get(t)) ** 2;
  const sum = (tokens) => tokens.reduce((n, t) => n + weight(t), 0);
  const totals = sets.map((set) => sum([...set]));
  const similarity = (i, j) => {
    const shared = [...sets[i]].filter((t) => sets[j].has(t));
    const both = sum(shared);
    const score = shared.length < 3 ? 0 : both / (totals[i] + totals[j] - both);
    return score < threshold && sameEvent(i, j) ? threshold : score;
  };

  /* Two outlets may word the headline differently; their summaries then give it away. */
  const texts = stories.map((s) => tokensOf(`${s.t} ${(s.d || "").slice(0, 220)}`));
  const uses = new Map();
  for (const set of texts) for (const t of set) uses.set(t, (uses.get(t) || 0) + 1);
  const rarity = (t) => Math.log(1 + (stories.length + 50) / uses.get(t)) ** 2;
  const add = (tokens) => tokens.reduce((n, t) => n + rarity(t), 0);
  const whole = texts.map((set) => add([...set]));
  const rare = Math.max(6, stories.length * 0.05);
  const sameEvent = (i, j) => {
    if (stories[i].s === stories[j].s) return false;
    if ([...sets[i]].filter((t) => sets[j].has(t) && uses.get(t) <= rare).length < 2) return false;
    const shared = [...texts[i]].filter((t) => texts[j].has(t));
    const both = add(shared);
    return shared.length >= 4 && both / (whole[i] + whole[j] - both) >= 0.16;
  };

  const parent = stories.map((_, i) => i);
  const index = new Map();
  const order = stories.map((_, i) => i).sort((a, b) => stories[a].p - stories[b].p);
  const common = Math.max(12, stories.length * 0.05);
  for (const i of order) {
    const candidates = new Set();
    for (const t of sets[i]) if (frequency.get(t) <= common) for (const j of index.get(t) || []) candidates.add(j);
    let best = -1;
    let bestScore = threshold;
    for (const j of candidates) {
      if (stories[i].p - stories[j].p > window) continue;
      const score = similarity(i, j);
      if (score < bestScore) continue;
      /* Must also resemble the story that started the group, or chains drift off topic. */
      if (parent[j] !== j && similarity(i, parent[j]) < threshold * 0.6) continue;
      [best, bestScore] = [j, score];
    }
    if (best >= 0) parent[i] = parent[best];
    for (const t of sets[i]) index.has(t) ? index.get(t).push(i) : index.set(t, [i]);
  }
  const groups = new Map();
  stories.forEach((_, i) => {
    const root = parent[i];
    groups.has(root) ? groups.get(root).push(i) : groups.set(root, [i]);
  });
  const near = (group) => {
    const times = group.map((i) => stories[i].p);
    return Math.max(...times) - Math.min(...times) <= window;
  };
  return joinGroups([...groups.values()], near, similarity, sets, frequency, common).map((group) => group.map((i) => stories[i]));
}

/**
 * Reports are taken one at a time, so an event can start two groups before the
 * headline that connects them arrives. Two groups are one when their headlines
 * are alike on average, which one stray likeness cannot bring about.
 */
function joinGroups(members, inTime, similarity, sets, frequency, common) {
  const index = new Map();
  members.forEach((list, g) => {
    for (const t of new Set(list.flatMap((i) => [...sets[i]]))) if (frequency.get(t) <= common) index.has(t) ? index.get(t).push(g) : index.set(t, [g]);
  });
  const into = members.map((_, g) => g);
  const root = (g) => (into[g] === g ? g : (into[g] = root(into[g])));
  const pairs = [];
  members.forEach((list, a) => {
    if (list.length < 2) return;
    const near = new Map();
    for (const t of new Set(list.flatMap((i) => [...sets[i]]))) if (frequency.get(t) <= common) for (const b of index.get(t)) near.set(b, (near.get(b) || 0) + 1);
    for (const [b, shared] of near) {
      if (b === a || shared < 2 || (members[b].length > 1 && b < a)) continue;
      const mean = alike(list, members[b], similarity);
      if (mean >= JOIN) pairs.push([mean, a, b]);
    }
  });
  for (const [, a, b] of pairs.sort((x, y) => y[0] - x[0])) {
    const [x, y] = [root(a), root(b)];
    if (x === y || !inTime([...members[x], ...members[y]]) || alike(members[x], members[y], similarity) < JOIN) continue;
    members[x] = [...members[x], ...members[y]];
    members[y] = [];
    into[y] = x;
  }
  return members.filter((list) => list.length);
}

const alike = (a, b, similarity) => {
  const [some, others] = [a.slice(0, 8), b.slice(0, 8)];
  return some.reduce((n, i) => n + others.reduce((m, j) => m + similarity(i, j), 0), 0) / (some.length * others.length);
};

/**
 * One story per group: the most complete version leads, other outlets are
 * listed under it. For ranking it also carries k, how many other outlets there
 * are, w, how many countries, and l, the best place a publisher gave it.
 */
export function mergeGroup(group) {
  const quality = (s) => (s.b ? 6 : 0) - (/(…|\.\.\.)$/.test(s.t) ? 3 : 0) + (s.i ? 2 : 0) + (s.d.length > 80 ? 2 : s.d ? 1 : 0);
  const [lead, ...rest] = [...group].sort((a, b) => quality(b) - quality(a) || b.p - a.p);
  const outlet = (s) => s.a || s.s; // a translated card gives its outlet's name in Latin script
  const seen = new Set([outlet(lead)]);
  /* English editions are grouped a second time, so a story may already stand for several. */
  const more = [lead, ...rest].flatMap((s) => [s, ...(s.m || [])]).filter((s) => !seen.has(outlet(s)) && seen.add(outlet(s)));
  /* The same text in a sister title or from the same agency is hardly a second opinion. */
  const versions = new Set([lead, ...more].map(({ t }) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ""))).size - 1;
  const most = (key) => Math.max(0, ...group.map((s) => s[key] || 0));
  /* An outlet's own section can mislead, so the outlets vote; a brief has read the article. */
  const votes = new Map();
  for (const { c } of [lead, ...rest]) if (c) votes.set(c, (votes.get(c) || 0) + 1);
  const topic = (lead.b && lead.c) || [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
  const story = { ...lead, c: topic, k: Math.max(versions + 0.25 * (more.length - versions), most("k")), w: most("w"), l: most("l") };
  delete story.m;
  if (more.length) story.m = more.slice(0, 6).map(({ id, s, a, t, u }) => ({ id, s, ...(a && { a }), t, u }));
  return story;
}

/**
 * What the world is talking about: stories that several countries' own
 * editions carry. Takes [place, stories] pairs. Adds `w`, the number of
 * countries, or of outlets if fewer, as one outlet may serve several
 * countries, and `ids`, every report of the story.
 */
export function sharedAcross(editions, countries = 6) {
  const places = new Map();
  const all = new Map();
  for (const [place, stories] of editions) {
    for (const s of stories) {
      if (!places.has(s.id)) places.set(s.id, new Set());
      places.get(s.id).add(place);
      all.set(s.id, s);
    }
  }
  return groupStories([...all.values()])
    .map((group) => {
      const reports = group.flatMap((s) => [s, ...(s.m || [])]);
      const countries = new Set(group.flatMap((s) => [...places.get(s.id)])).size;
      return { ...mergeGroup(group), w: Math.min(countries, new Set(reports.map((s) => s.s)).size), ids: reports.map((s) => s.id) };
    })
    .filter((s) => s.w >= countries);
}

/**
 * How high the publisher itself put each item, 1 at the top to 0 from the
 * tenth on. Most feeds only list the latest first, which says nothing more
 * than the time does; those give 0 throughout.
 */
export function prominence(items) {
  const times = items.slice(0, 20).map((i) => i.published).filter(Boolean);
  let pairs = 0;
  let inOrder = 0;
  times.forEach((a, i) => times.slice(i + 1).forEach((b) => (pairs++, a >= b && inOrder++)));
  const edited = times.length >= 8 && Math.abs(inOrder / pairs - 0.5) < 0.3; // neither newest nor oldest first
  return items.map((_, i) => (edited ? Math.max(0, 1 - i / 10) : 0));
}

const HALF_LIFE = 14 * HOUR;
const REACH = 0.5; // for each doubling of the countries that carry a story
const PROMINENCE = 0.8; // for the top item of an edited feed
const QUESTION = 0.7; // a headline that asks instead of telling
const SERIES = 0.4; // a column that comes every day under the same name
const SAME_OUTLET = 0.6;
const SAME_TOPIC = 0.9;

/**
 * Freshness, lifted by how many outlets and countries carry the story and by
 * how high its own publisher put it, spread across outlets and topics.
 */
export function rank(stories, now, limit) {
  const pool = stories
    .map((s) => ({
      s,
      score:
        (1 +
          0.8 * Math.log2(1 + (s.k ?? s.m?.length ?? 0)) +
          REACH * Math.log2(Math.max(1, s.w || 0)) +
          PROMINENCE * (s.l || 0) +
          (s.i ? 0.25 : 0) +
          (s.d ? 0.15 : 0) +
          0.5 * Math.max(0, (s.b?.n ?? 1) - 1)) *
        (/[?？؟]/.test(s.t) ? QUESTION : 1) *
        (s.r ? SERIES : 1) *
        0.5 ** ((now - s.p) / HALF_LIFE),
    }))
    .sort((a, b) => b.score - a.score);
  const out = [];
  const used = new Map();
  while (pool.length && out.length < limit) {
    /* Each recent appearance of an outlet, or of a topic, discounts its next one. */
    let best = 0;
    let bestScore = -1;
    for (let i = 0; i < pool.length && pool[i].score > bestScore; i++) {
      const { s } = pool[i];
      const score = pool[i].score * SAME_OUTLET ** (used.get(s.s) || 0) * (s.c ? SAME_TOPIC ** (used.get(`#${s.c}`) || 0) : 1);
      if (score > bestScore) [best, bestScore] = [i, score];
    }
    const [{ s }] = pool.splice(best, 1);
    out.push(s);
    for (const [k, v] of used) used.set(k, v * 0.9);
    for (const key of [s.s, `#${s.c}`]) used.set(key, (used.get(key) || 0) + 1);
  }
  return out;
}
