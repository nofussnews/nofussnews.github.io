/*
 * Build the static data the app reads.
 *   node ingest/build.mjs [--out www/data] [--only in,ke,world]
 *
 * Writes index.json (stories per place and language), outlets.json and one <place>.<lang>.json
 * per edition; beside that folder, s/<id>.html for every story with a brief.
 * Existing files in --out are merged in, so a feed that is down for one run
 * does not empty its country. With SITE set, a run that starts with nothing
 * first takes back what that address has published, and index.html gets the
 * day's top stories for readers and search engines without scripts.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { briefOrder, writeBriefs } from "./brief.mjs";
import { fetchFeed } from "./feed.mjs";
import { keepPages, storyPage, topStories } from "./pages.mjs";
import { dropRepeats, dropSections, dropStockImages, groupStories, HOUR, isService, mergeGroup, prominence, rank, sharedAcross, toStory } from "./story.mjs";

const { values: opts } = parseArgs({
  options: { out: { type: "string", default: "www/data" }, only: { type: "string" } },
});
const MAX_STORIES = 120;
const MAX_POOL = 500;
const CONCURRENCY = 32;
const PER_HOST = 3;
const FETCH_TIME = 5 * 60_000; // whatever has not answered by then waits for the next run
const now = Date.now();

const sourceDir = new URL("./sources/", import.meta.url);
const places = {};
for (const file of readdirSync(sourceDir).filter((f) => f.endsWith(".json"))) {
  Object.assign(places, JSON.parse(readFileSync(new URL(file, sourceDir), "utf8")));
}
const only = opts.only?.split(",");
const jobs = Object.entries(places)
  .filter(([place]) => !only || only.includes(place))
  .flatMap(([place, sources]) => sources.map((source) => ({ place, source })));

mkdirSync(opts.out, { recursive: true });
if (process.env.SITE && !only && !existsSync(join(opts.out, "index.json"))) await restore(process.env.SITE);

async function restore(site) {
  const take = async (name) => {
    const res = await fetch(new URL(`data/${name}`, site), { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    const text = await res.text();
    const data = JSON.parse(text);
    writeFileSync(join(opts.out, name), text);
    return data;
  };
  try {
    const { places } = await take("index.json");
    const names = Object.entries(places).flatMap(([place, langs]) => Object.keys(langs).map((lang) => `${place}.${lang}.json`)).filter((name) => /^[\w-]+(\.[\w-]+)+$/.test(name));
    const count = names.length;
    await Promise.all(Array.from({ length: 16 }, async () => {
      while (names.length) await take(names.pop()).catch(() => {});
    }));
    console.log(`took back ${count} editions from ${site}`);
  } catch (err) {
    console.log(`nothing to take back: ${err.message}`);
  }
}

/* --- Fetch, politely: a few connections per host, one retry unless it hangs. --- */
const active = new Map();
const failures = [];
const editions = new Map();
const fetched = new Map();
const queue = [...jobs];
const hung = new Map(); // host -> timeouts
const stopFetching = Date.now() + FETCH_TIME;

function fetchOnce(url) {
  if (!fetched.has(url)) {
    fetched.set(url, fetchFeed(url).catch((err) => {
      const { host } = new URL(url);
      if (err.name === "TimeoutError") {
        hung.set(host, (hung.get(host) || 0) + 1);
        throw err;
      }
      return new Promise((r) => setTimeout(r, 1500)).then(() => fetchFeed(url));
    }));
  }
  return fetched.get(url);
}

async function worker() {
  while (queue.length) {
    const next = queue.findIndex((j) => (active.get(new URL(j.source.url).host) || 0) < PER_HOST);
    if (next < 0) {
      await new Promise((r) => setTimeout(r, 50));
      continue;
    }
    const [{ place, source }] = queue.splice(next, 1);
    const host = new URL(source.url).host;
    active.set(host, (active.get(host) || 0) + 1);
    try {
      if (Date.now() > stopFetching) throw new Error("out of time");
      if (hung.get(host) >= 3) throw new Error("host is not answering");
      const items = await fetchOnce(source.url);
      const heights = prominence(items);
      const stories = dropSections(dropStockImages(items.slice(0, 100).map((item, i) => ((s) => s && { ...s, l: heights[i] })(toStory(item, source, now))).filter(Boolean)));
      const key = `${place}.${source.lang}`;
      if (!editions.has(key)) editions.set(key, []);
      editions.get(key).push(...stories);
    } catch (err) {
      failures.push(`${place} ${source.name} ${source.url}: ${err.cause?.code || err.message}`);
    } finally {
      active.set(host, active.get(host) - 1);
    }
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));

/* --- Merge with the previous run, group, rank, write. --- */
const write = (name, data) => {
  const path = join(opts.out, name);
  writeFileSync(`${path}.tmp`, JSON.stringify(data));
  renameSync(`${path}.tmp`, path);
};
const previous = (name) => {
  try {
    return JSON.parse(readFileSync(join(opts.out, name), "utf8"));
  } catch {
    return null;
  }
};

const wanted = new Map();
for (const { place, source } of jobs) {
  const key = `${place}.${source.lang}`;
  if (!wanted.has(key)) wanted.set(key, new Map());
  wanted.get(key).set(source.name, new URL(source.url).origin);
}

/* Verdicts on stories already sent to the model, shared by every edition. Not published. */
const LEDGER = new URL("../.cache/briefs.json", import.meta.url);
let ledger = new Map();
try {
  ledger = new Map(JSON.parse(readFileSync(LEDGER, "utf8")).filter(([, v]) => v.at > now - 9 * 24 * HOUR));
} catch {
  /* First run. */
}
const brief = (story) => {
  const { b, e, c } = ledger.get(story.id) || {};
  return b ? { ...story, b, ...(e && { e }), c: c || story.c } : story;
};

const index = { built: now, places: only ? previous("index.json")?.places || {} : {} };
if (only) for (const place of only) delete index.places[place];
let total = 0;
const outlets = only ? previous("outlets.json") || {} : {};
if (only) for (const place of only) delete outlets[place];

/* First pass: what each edition would show. */
const ranked = new Map();
const pools = new Map();
for (const [key, sources] of wanted) {
  const byId = new Map();
  for (const { m, ...s } of previous(`${key}.json`)?.stories || []) {
    if (!s.o && sources.has(s.s) && !isService(s.t, s.s) && s.p > now - 7 * 24 * HOUR) byId.set(s.id, s);
  }
  for (const s of editions.get(key) || []) {
    /* The same article often sits in a main feed and a topic feed; keep the topic. */
    const known = byId.get(s.id);
    /* Some feeds stamp old articles with a new time, so the first one stands. A brief outlives a lost ledger. */
    byId.set(s.id, { ...s, c: s.c || known?.c || "", p: Math.min(s.p, known?.p ?? s.p), l: Math.max(s.l, known?.l || 0), ...(known?.b && { b: known.b }) });
  }
  const pool = dropRepeats([...byId.values()].map(brief).filter((s) => s.b?.n !== 0).sort((a, b) => b.p - a.p)).slice(0, MAX_POOL);
  pools.set(key, pool);
  ranked.set(key, rank(groupStories(pool).map(mergeGroup), now, MAX_STORIES));
}

/*
 * Second pass: what several countries' editions of a language carry counts for
 * more in each of them, and the world edition also gets what many lead with.
 */
const shared = new Map();
for (const lang of new Set([...ranked.keys()].map((key) => key.split(/\.(.*)/s)[1]))) {
  const recent = [...ranked].filter(([k]) => k.split(/\.(.*)/s)[1] === lang && !k.startsWith("world.")).map(([k, list]) => [k, list.filter((s) => s.p > now - 24 * HOUR)]);
  shared.set(lang, recent.length > 2 ? sharedAcross(recent, 3) : []);
}
for (const [key, pool] of pools) {
  const [place, lang] = key.split(/\.(.*)/s);
  const reach = new Map(shared.get(lang).flatMap(({ ids, w }) => ids.map((id) => [id, w])));
  const wide = shared.get(lang).map(({ ids, ...s }) => s);
  if (!wide.length) continue;
  const own = new Set(pool.map((s) => s.id));
  const guests = new Set(wide.filter((s) => !own.has(s.id) && !(place === "world" && s.w >= 6)));
  const groups = groupStories([...pool.map((s) => ({ ...s, w: reach.get(s.id) || 0 })), ...wide.filter((s) => !own.has(s.id))]);
  /* A guest only lends its weight: the story shown is this edition's own. */
  const merged = groups.map((group) => {
    const home = group.filter((s) => !guests.has(s));
    return home.length ? { ...mergeGroup(home), w: Math.max(...group.map((s) => s.w || 0)) } : null;
  });
  ranked.set(key, rank(merged.filter(Boolean), now, MAX_STORIES));
}

/* Then briefs. */
try {
  await writeBriefs(briefOrder(ranked, wanted), ledger);
} catch (err) {
  console.log(`briefs: stopped, ${err.message}`);
}
mkdirSync(new URL(".", LEDGER), { recursive: true });
writeFileSync(LEDGER, JSON.stringify([...ledger]));
for (const [key, stories] of ranked) ranked.set(key, stories.map(brief));

/*
 * Briefs written from other languages also come in English, so an English
 * reader can follow a country whose own press does not publish in it.
 */
for (const [key, stories] of [...ranked]) {
  const [place, lang] = key.split(/\.(.*)/s);
  if (lang === "en") continue;
  const latin = new Map(places[place].map((source) => [source.name, source.latin]));
  const named = (s) => (latin.get(s.s) ? { ...s, a: latin.get(s.s) } : s);
  const translated = stories
    .filter((s) => s.e && s.b)
    .map(({ e, m, ...s }) => ({ ...named(s), t: e.q, d: "", o: lang, b: { ...s.b, ...e }, ...(m && { m: m.map(named) }) }));
  if (!translated.length) continue;
  const target = `${place}.en`;
  ranked.set(target, [...(ranked.get(target) || []), ...translated]);
  if (!wanted.has(target)) wanted.set(target, new Map());
  for (const s of translated) wanted.get(target).set(s.s, wanted.get(key).get(s.s));
}

const finished = [];
for (const [key, list] of ranked) {
  const usable = list.filter((s) => s.b?.n !== 0);
  const stories = key.endsWith(".en") ? rank(groupStories(usable).map(mergeGroup), now, MAX_STORIES) : usable;
  if (!stories.length) continue;
  finished.push([key, stories]);
  total += stories.length;
}

/*
 * Feeds come and go over the years, and stories outlive a bad hour, so what
 * counts is what readers would get. Half of the last edition gone means our
 * network or our bug: that is not published.
 */
const before = only ? 0 : Object.values(previous("index.json")?.places || {}).flatMap((langs) => Object.values(langs)).reduce((a, b) => a + b, 0);
if (total < before / 2 || (!before && failures.length > jobs.length * 0.4)) {
  console.log(`not published: ${total} stories, ${before} before, ${failures.length} of ${jobs.length} feeds failed`);
  process.exit(1);
}

for (const [key, stories] of finished) {
  write(`${key}.json`, { built: now, stories: stories.map(({ e, k, w, l, r, ...s }) => s) });
  const [place, lang] = key.split(/\.(.*)/s);
  (index.places[place] ||= {})[lang] = stories.length;
  outlets[place] = [...new Set([...(outlets[place] || []), ...wanted.get(key).keys()])];
}
write("index.json", index);
write("outlets.json", outlets); // only the settings need it, so it is not in the index
if (!only) {
  const keep = new Set(["index.json", "outlets.json", ...Object.entries(index.places).flatMap(([p, l]) => Object.keys(l).map((x) => `${p}.${x}.json`))]);
  for (const file of readdirSync(opts.out)) if (!keep.has(file)) rmSync(join(opts.out, file));
}

/*
 * A page for every story with a brief, so a shared link shows what it is about.
 * Links outlive the front page, so what they need is carried between runs.
 */
const PAGES = new URL("../.cache/pages.json", import.meta.url);
let carried = [];
try {
  carried = JSON.parse(readFileSync(PAGES, "utf8"));
} catch {
  /* First run. */
}
const pages = keepPages(carried, finished, now, (place, outlet) => places[place]?.some((source) => source.name === outlet));
const root = join(opts.out, "..");
const strings = Object.fromEntries(readdirSync(new URL("../www/i18n/", import.meta.url)).map((file) => [file.slice(0, -5), JSON.parse(readFileSync(new URL(`../www/i18n/${file}`, import.meta.url), "utf8"))]));
mkdirSync(join(root, "s"), { recursive: true });
let bytes = 0;
for (const page of pages) {
  const html = storyPage(page, strings);
  bytes += Buffer.byteLength(html);
  writeFileSync(join(root, "s", `${page.name}.html`), html);
}
const current = new Set(pages.map(({ name }) => `${name}.html`));
for (const file of readdirSync(join(root, "s"))) if (/^[0-9a-f]{12}(-en)?\.html$/.test(file) && !current.has(file)) rmSync(join(root, "s", file));
writeFileSync(PAGES, JSON.stringify(pages));
console.log(`${pages.length} pages to share, ${(bytes / 1e6).toFixed(1)} MB`);

const home = join(root, "index.html");
const world = new Map(finished).get("world.en");
if (process.env.SITE && world && existsSync(home)) writeFileSync(home, topStories(readFileSync(home, "utf8"), world.slice(0, 20)));

console.log(
  `${Object.keys(index.places).length} places, ${wanted.size} editions, ${total} stories, ` +
    `${jobs.length - failures.length}/${jobs.length} feeds in ${((Date.now() - now) / 1000).toFixed(0)}s`
);
for (const failure of failures) console.log(`  failed: ${failure}`);
/* Exit explicitly: a publisher holding a connection open would keep this process alive. */
process.exit(0);
