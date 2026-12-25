import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { keepPages, link, storyPage, topStories } from "../ingest/pages.mjs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const strings = Object.fromEntries(["en", "ar"].map((lang) => [lang, JSON.parse(read(`../www/i18n/${lang}.json`))]));
const NOW = Date.UTC(2026, 11, 24, 12);
const HOUR = 3_600_000;
const id = (n) => n.toString(16).padStart(12, "0");
const story = (n, extra = {}) => ({ id: id(n), t: "T", s: "Outlet", u: "https://x.test/a?b=1&c=2", i: "https://x.test/p.jpg", p: NOW - HOUR, b: { q: "The bank cut its rate.", p: ["Loans cost less.", "It starts Monday."] }, ...extra });
const pageOf = (s, key = "us.en") => storyPage(keepPages([], [[key, [s]]], NOW, () => true)[0], strings);

test("a story's page carries its preview, its brief and the way into the app", () => {
  const html = pageOf(story(1));
  assert.match(html, /<meta property="og:title" content="The bank cut its rate">/);
  assert.match(html, /<meta property="og:description" content="Loans cost less\.">/);
  assert.match(html, /<meta property="og:image" content="https:\/\/x\.test\/p\.jpg">/);
  assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.match(html, /<link rel="canonical" href="https:\/\/[^"]+\/s\/000000000001\.html">/);
  assert.match(html, /href="https:\/\/x\.test\/a\?b=1&amp;c=2"/);
  assert.match(html, /Read at <bdi>Outlet<\/bdi>/);
  assert.match(html, /href="\.\.\/\?place=us&amp;story=000000000001&amp;lang=en"/);
  assert.match(html, /<li>It starts Monday\.<\/li>/);
});

test("hostile text stays text, and only web addresses become links", () => {
  const bad = `"><img src=x onerror=alert(1)><script>'$&`;
  const html = pageOf(story(1, { s: bad, u: "javascript:alert(1)", i: "http://x.test/p.jpg", b: { q: `Take ${bad}`, p: [bad, "{source}"] } }));
  const plain = pageOf(story(1, { u: "", i: "" }));
  const tags = (s) => s.match(/<\w+/g).join();
  assert.equal(tags(html), tags(plain));
  assert.ok(!html.includes("javascript:") && !html.includes("http://x.test"));
  assert.match(html, /<meta property="og:title" content="Take &quot;&gt;&lt;img src=x onerror=alert\(1\)&gt;&lt;script&gt;&#39;\$&amp;">/);
  assert.equal(link('https://x.test/"><b>'), "https://x.test/%22%3E%3Cb%3E");
  assert.equal(link("https://x.test/?a='"), "https://x.test/?a=%27");
  for (const address of ["javascript:alert(1)", "data:text/html,x", "/relative", "", undefined]) assert.equal(link(address), "");
});

test("a page reads in its story's direction and words", () => {
  const html = pageOf(story(1, { s: "النهار", b: { q: "خفض البنك الفائدة", p: ["تنخفض كلفة القروض."] } }), "lb.ar");
  assert.match(html, /<html lang="ar" dir="rtl">/);
  assert.ok(html.includes(strings.ar.more) && html.includes("<bdi>النهار</bdi>"));
  assert.match(pageOf(story(1, { s: "النهار", a: "Annahar", o: "ar" }), "lb.en"), /<bdi>Annahar<\/bdi>/);
});

test("a page names the place where its story ranks highest, and outlives the front page for a week", () => {
  const [a, b] = [story(1), story(2)];
  const run = keepPages([], [["ke.en", [b, a]], ["us.en", [a, story(3, { b: undefined })]], ["ke.sw", [story(4, { o: "sw" })]]], NOW, () => true);
  assert.deepEqual(run.map(({ name, place }) => `${name} ${place}`).sort(), [`${id(1)} us`, `${id(2)} ke`, `${id(4)}-en ke`]);
  assert.equal(keepPages(run, [["ke.en", [b]]], NOW, () => true).length, 3);
  assert.equal(keepPages(run, [["ke.en", [b]]], NOW, (place) => place !== "us").length, 2);
  assert.equal(keepPages(run, [], NOW + 8 * 24 * HOUR, () => true).length, 0);
  assert.equal(keepPages([], [["us.en", [story(1, { id: "../../x" })]]], NOW, () => true).length, 0);
});

test("the front page takes the top stories where the build puts them, run after run", () => {
  const html = read("../www/index.html");
  const once = topStories(html, [story(1), story(2, { b: undefined, t: "</noscript><b>$&", u: "https://x.test/" })]);
  assert.match(once, /<li><a href="s\/000000000001\.html">The bank cut its rate<\/a><\/li>/);
  assert.match(once, /<a href="https:\/\/x\.test\/">&lt;\/noscript&gt;&lt;b&gt;\$&amp;<\/a>/);
  assert.equal(topStories(once, [story(1)]).match(/<li>/g).length, 1);
  assert.equal(once.replace(/<noscript>[\s\S]*<\/noscript>/, ""), html.replace(/<noscript>[\s\S]*<\/noscript>/, ""));
});

test("every outlet that may be translated has a name in Latin script", () => {
  const latin = /^[\p{Script=Latin}\p{N}\p{P}\p{S}\s\p{M}]+$/u;
  for (const file of readdirSync(new URL("../ingest/sources/", import.meta.url))) {
    for (const [place, sources] of Object.entries(JSON.parse(read(`../ingest/sources/${file}`)))) {
      for (const { name, latin: other, lang } of sources) {
        if (latin.test(name) || lang === "en") continue;
        assert.ok(other && latin.test(other), `${place}: ${name}`);
        assert.ok(sources.every((s) => s.name !== name || s.latin === other), `${place}: ${name} has two names`);
      }
    }
  }
});
