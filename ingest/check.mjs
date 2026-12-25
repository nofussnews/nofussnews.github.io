/*
 * Check feeds against the production parser.
 *   node ingest/check.mjs <url> [url...]          ad hoc
 *   node ingest/check.mjs ingest/sources/x.json   every feed in a file
 * Prints one line per feed; exits 1 if any fails.
 */
import { readFileSync } from "node:fs";
import { fetchFeed } from "./feed.mjs";

const args = process.argv.slice(2);
const targets = args.flatMap((arg) => {
  if (!arg.endsWith(".json") || /^https?:/.test(arg)) return [{ url: arg, label: "" }];
  return Object.entries(JSON.parse(readFileSync(arg, "utf8"))).flatMap(([country, sources]) =>
    sources.map((s) => ({ url: s.url, label: `${country}/${s.lang} ${s.name}` }))
  );
});

const HOUR = 3_600_000;
let failed = 0;

async function check({ url, label }) {
  try {
    const items = await fetchFeed(url);
    const dated = items.filter((i) => i.published && i.published < Date.now() + HOUR);
    const newest = Math.max(0, ...dated.map((i) => i.published));
    const age = newest ? (Date.now() - newest) / HOUR : Infinity;
    const pct = (n) => `${Math.round((100 * n) / items.length)}%`;
    const ok = age < 24 * 7;
    if (!ok) failed++;
    console.log(
      `${ok ? "OK  " : "STALE"} ${label} ${url} items=${items.length} newest=${newest ? age.toFixed(1) + "h" : "undated"}` +
        ` img=${pct(items.filter((i) => i.image).length)} sum=${pct(items.filter((i) => i.summary.length > 40).length)}` +
        ` | ${items[0].title.slice(0, 70)}`
    );
  } catch (err) {
    failed++;
    console.log(`FAIL ${label} ${url} ${err.cause?.code || err.message}`);
  }
}

const queue = [...targets];
await Promise.all(
  Array.from({ length: 16 }, async () => {
    while (queue.length) await check(queue.shift());
  })
);
console.log(`${targets.length - failed}/${targets.length} usable`);
process.exit(failed ? 1 : 0);
