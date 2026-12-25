import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeBody, decodeEntities, parseFeed, siteOf } from "../ingest/feed.mjs";
import { extractText } from "../ingest/article.mjs";
import { canonicalUrl, dropRepeats, dropSections, groupStories, isService, mergeGroup, prominence, rank, sharedAcross, smallerImage, toStory, topicOf, trimSummary } from "../ingest/story.mjs";

const NOW = Date.UTC(2026, 11, 24, 12);
const story = (t, s, hoursAgo = 1, extra = {}) => ({ id: t + s, t, s, d: "", u: "https://x.test/", i: "", c: "", p: NOW - hoursAgo * 3.6e6, ...extra });

test("parses RSS with CDATA, escaped markup and media images", () => {
  const [item] = parseFeed(
    `<rss><channel><title>Feed</title><item><title><![CDATA[A &amp; B]]></title><link>https://x.test/a</link>
     <description>&lt;p&gt;Hello &lt;b&gt;there&lt;/b&gt;&lt;/p&gt;</description><pubDate>Thu, 24 Dec 2026 10:00:00 GMT</pubDate>
     <media:content url="https://x.test/s.jpg" width="100"/><media:content url="https://x.test/l.jpg?a=1&amp;b=2" width="900"/></item></channel></rss>`,
    "https://x.test/"
  );
  assert.equal(item.title, "A & B");
  assert.equal(item.summary, "Hello there");
  assert.equal(item.image, "https://x.test/l.jpg?a=1&b=2");
  assert.equal(item.published, Date.UTC(2026, 11, 24, 10));
});

test("takes the smallest photo that is wide enough, or else the widest", () => {
  const pick = (...widths) => parseFeed(`<rss><item><title>A</title><link>https://x.test/a</link>${widths.map((w) => `<media:content url="https://x.test/${w}.jpg" width="${w}"/>`).join("")}</item></rss>`, "https://x.test/")[0].image;
  assert.equal(pick(140, 4000, 1000, 460), "https://x.test/1000.jpg");
  assert.equal(pick(140, 700, 460), "https://x.test/700.jpg");
});

test("asks for a smaller photo only where the publisher serves one", () => {
  assert.equal(smallerImage("https://www.theglobeandmail.com/resizer/v2/A.jpg?auth=1&smart=true&width=6500&height=4333"), "https://www.theglobeandmail.com/resizer/v2/A.jpg?auth=1&smart=true&width=1000");
  assert.equal(smallerImage("https://i.f1g.fr/media/cms/3000x1680_crop/2026/a.png"), "https://i.f1g.fr/media/cms/1000x560_crop/2026/a.png");
  assert.equal(smallerImage("https://ichef.bbci.co.uk/ace/ws/800/a.png"), "https://ichef.bbci.co.uk/ace/ws/800/a.png.webp");
  for (const url of ["", "https://x.test/wp-content/uploads/a.jpg", "https://www.nacion.com/resizer/v2/A.jpg?auth=1&width=800&height=600"]) assert.equal(smallerImage(url), url);
});

test("a translated card's outlets go by one name", () => {
  const { m } = mergeGroup([story("Same", "הארץ", 1, { a: "Haaretz", b: {} }), story("Same", "Haaretz"), story("Same", "דבר", 2, { a: "Davar" })]);
  assert.deepEqual(m.map((s) => s.a), ["Davar"]);
});

test("parses Atom links and RDF items", () => {
  const atom = `<feed><entry><title>T</title><link rel="self" href="/no"/><link rel="alternate" href="/yes"/><updated>2026-12-24T10:00:00Z</updated></entry></feed>`;
  assert.equal(parseFeed(atom, "https://x.test/")[0].url, "https://x.test/yes");
  const rdf = `<rdf:RDF><items><rdf:Seq/></items><item rdf:about="x"><title>R</title><link>https://x.test/r</link><dc:date>2026-12-24T10:00:00Z</dc:date></item></rdf:RDF>`;
  assert.equal(parseFeed(rdf, "https://x.test/").length, 1);
});

test("never emits non-http links or images", () => {
  const xml = `<rss><item><title>Bad</title><link>javascript:alert(1)</link></item><item><title>Ok</title><link>https://x.test/</link><enclosure type="image/png" url="data:image/png;base64,AA"/></item></rss>`;
  const items = parseFeed(xml, "https://x.test/");
  assert.equal(items.length, 1);
  assert.equal(items[0].image, "");
});

test("decodes entities without throwing on junk", () => {
  assert.equal(decodeEntities("caf&eacute; &#8217; &#x1F600; &#99999999; &bogus;"), "café ’ 😀  &bogus;");
});

test("strips tracking parameters but keeps real ones", () => {
  assert.equal(canonicalUrl("https://x.test/a?id=3&utm_source=rss&at_medium=RSS#top"), "https://x.test/a?id=3");
});

test("reads topics from categories and URL sections, not headline slugs", () => {
  const item = (url, categories = []) => ({ url, categories });
  assert.equal(topicOf(item("https://x.test/deportes/algo"), {}), "sports");
  assert.equal(topicOf(item("https://x.test/a", ["खेल"]), {}), "sports");
  assert.equal(topicOf(item("https://x.test/news/business"), {}), "");
  assert.equal(topicOf(item("https://x.test/a"), { topic: "health" }), "health");
});

test("summaries end cleanly and never repeat the headline", () => {
  assert.equal(trimSummary("Same headline", "Same headline"), "");
  const long = trimSummary(`${"A sentence that says something useful here. ".repeat(12)}`, "x");
  assert.ok(long.length <= 320 && long.endsWith("."));
  assert.ok(!trimSummary("Body text long enough to keep around. The post Title appeared first on Site.", "x").includes("appeared first"));
});

test("rejects undated, future and week-old items", () => {
  const source = { name: "X", url: "https://x.test/rss" };
  const item = { title: "A reasonable headline", summary: "", url: "https://x.test/a", image: "", categories: [] };
  for (const published of [0, NOW + 5 * 3.6e6, NOW - 8 * 24 * 3.6e6]) assert.equal(toStory({ ...item, published }, source, NOW), null);
  assert.ok(toStory({ ...item, published: NOW - 1000 }, source, NOW));
});

test("groups the same event across outlets and leaves others alone", () => {
  const groups = groupStories([
    story("Parliament passes landmark climate bill after marathon debate", "One"),
    story("Landmark climate bill passes parliament after long debate", "Two"),
    story("Local team wins championship final in extra time", "Three"),
  ]);
  assert.deepEqual(groups.map((g) => g.length).sort(), [1, 2]);
  const merged = mergeGroup(groups.find((g) => g.length === 2));
  assert.equal(merged.m.length, 1);
});

test("groups headlines in scripts without spaces", () => {
  const groups = groupStories([story("日本銀行が政策金利の引き上げを決定", "A"), story("日本銀行、政策金利の引き上げ決定", "B"), story("大谷翔平が新記録を達成した", "C")]);
  assert.equal(groups.length, 2);
});

test("ranking favours wide coverage and mixes outlets", () => {
  const many = Array.from({ length: 6 }, (_, i) => story(`Story ${i}`, "Loud", 1));
  const wide = story("Wide", "Quiet", 1, { m: [{ s: "a" }, { s: "b" }, { s: "c" }] });
  const other = story("Other", "Third", 2);
  const out = rank([...many, other, wide], NOW, 10);
  assert.equal(out[0].t, "Wide");
  assert.ok(out.findIndex((s) => s.s === "Third") <= 2);
  assert.equal(out.length, 8);
});

test("a photo address the publisher's template failed to fill is no photo", () => {
  const image = (url) =>
    parseFeed(`<rss><channel><item><title>A</title><link>https://x.test/a</link><media:content url="${url}" medium="image"/></item></channel></rss>`, "https://x.test/feed")[0].image;
  assert.equal(image("undefined"), "");
  assert.equal(image("https://x.test/null"), "");
  assert.equal(image("https://x.test/p.jpg"), "https://x.test/p.jpg");
});

test("reads UTF-8 even when the server names another charset", () => {
  assert.match(decodeBody(Buffer.from("<rss>ලංකාදීප</rss>"), "text/xml;charset=iso-8859-1"), /ලංකාදීප/);
  assert.match(decodeBody(Buffer.from([0x3c, 0x61, 0x3e, 0x63, 0x61, 0x66, 0xe9]), "text/xml;charset=iso-8859-1"), /café/);
});

test("leaves out paid articles and what a source says to skip, and corrects a fast clock", () => {
  const source = { name: "Paper", url: "https://x.test/feed", lang: "en" };
  const item = (url, published = NOW) => ({ title: "A long enough headline", summary: "", url, image: "", categories: [], published });
  assert.equal(toStory(item("https://x.test/publirreportaje/casino"), source, NOW), null);
  assert.equal(toStory(item("https://x.test/betting/odds"), { ...source, skip: "/betting/" }, NOW), null);
  assert.ok(toStory(item("https://x.test/news/a"), { ...source, skip: "/betting/" }, NOW));
  assert.equal(toStory(item("https://x.test/news/a", NOW + 7 * 3.6e6), { ...source, ahead: 8 }, NOW).p, NOW - 3.6e6);
});

test("tags nobody closed cannot stall the build", () => {
  const start = Date.now();
  const n = 100_000;
  for (const open of ["<a", "<item ", "<item>", "<p>", "<!--", "<![CDATA[", "<img ", "<script>", "<link "]) {
    parseFeed(open.repeat(n), "https://x.test/");
    parseFeed(`<item><title>${open.repeat(n)}</title><link>https://x.test/a</link></item>`, "https://x.test/");
    extractText(open.repeat(n));
  }
  assert.ok(Date.now() - start < 3000, `${Date.now() - start} ms`);
});

test("keeps the other outlets when stories are grouped a second time", () => {
  const [a, b, c] = [story("Bill passes", "One"), story("Bill passes", "Two"), story("Bill passes", "Three")];
  const once = mergeGroup([a, b]);
  assert.equal(mergeGroup([once]).m.length, 1);
  assert.deepEqual(new Set(mergeGroup([once, c]).m.map((m) => m.s)).size, 2);
});

test("keeps the latest of a programme that always has the same title", () => {
  const list = [["A", "Evening News"], ["B", "Evening news"], ["A", "Evening news"], ["A", "Other"]].map(([s, t], id) => ({ id, s, t }));
  assert.deepEqual(dropRepeats(list).map((s) => s.id), [0, 1, 3]);
});

test("asks for the photo, not its thumbnail", () => {
  const image = (i) => toStory({ title: "A headline long enough", url: "https://a.com/x", image: i, summary: "", published: 1e12, categories: [] }, { name: "A" }, 1e12)?.i;
  assert.equal(image("https://a.com/wp-content/uploads/2026/12/x-150x150.jpg"), "https://a.com/wp-content/uploads/2026/12/x.jpg");
  assert.equal(image("https://a.com/wp-content/uploads/2026/12/x-1024x768.jpg"), "https://a.com/wp-content/uploads/2026/12/x-1024x768.jpg");
  assert.equal(image("https://a.com/wp-content/uploads/x.jpg?w=200"), "https://a.com/wp-content/uploads/x.jpg");
  assert.equal(image("https://a.com/wp-content/uploads/x.jpg?w=1200"), "https://a.com/wp-content/uploads/x.jpg?w=1200");
  assert.equal(image("https://www.youtube.com/embed/abc"), "");
  assert.equal(image("https://a.com/i/thumbnail/60x60/b/x.jpg"), "");
});

test("groups an event two outlets headline differently, by their summaries", () => {
  const s = (id, outlet, t, d) => ({ id, s: outlet, t, d, i: "", c: "", p: 1e12 });
  const list = [
    s("1", "A", "Szczecin blast leaves dozens homeless", "An explosion in a Szczecin apartment block injured nine people and gas engineers evacuated the building."),
    s("2", "B", "Nine injured in Szczecin apartment blast", "Gas engineers evacuated the building after an explosion in Szczecin injured nine people early on Thursday."),
    s("3", "C", "Szczecin hosts winter market", "Stalls open in the old town until January with music, food and a skating rink for families."),
  ];
  assert.deepEqual(groupStories(list).map((g) => g.map((x) => x.id).sort().join("")).sort(), ["12", "3"]);
});

test("leaves out services, keeps news that mentions them", () => {
  const kept = (title) => Boolean(toStory({ title, url: "https://a.com/x", image: "", summary: "", published: 1e12, categories: [] }, { name: "A", url: "" }, 1e12));
  for (const t of ["Horóscopo de hoy, 24 de diciembre", "What channel is Kilmarnock v Rangers on?", "SuperEnalotto, i numeri di oggi"]) assert.equal(kept(t), false, t);
  for (const t of ["EFCC quizzes senator over missing funds", "Lotto winner donates millions to hospital", "Casino fire kills four in Nevada"]) assert.equal(kept(t), true, t);
});

test("drops the place and agency a summary opens with", () => {
  const rest = "Two men were arrested on Tuesday after a long investigation.";
  for (const lead of ["SHAH ALAM - ", "(Adnkronos) - ", "MANILA, Philippines — ", "DHAKA (AFP), Dec 24: "]) assert.equal(trimSummary(lead + rest, "x"), rest);
  assert.equal(trimSummary(`BDI-${rest}`, "x"), `BDI-${rest}`);
});

test("finds what many countries lead with", () => {
  const story = (id, s, t = "Caretaker secretary-general appointed after deadlock") => ({ id, s, t, d: "", i: "", c: "", p: 1e12 });
  const editions = "abcdef".split("").map((k) => [k, [story(k, k), story(`${k}9`, k, ["Bridge repairs finished early", "Teachers win pay dispute", "Farmers welcome heavy rain", "Museum opens new wing", "Hospital gets second scanner", "Mayor resigns over budget"]["abcdef".indexOf(k)])]]);
  assert.equal(sharedAcross(editions).length, 1);
  assert.equal(sharedAcross(editions.slice(1)).length, 0);
});

test("knows an outlet's own domain", () => {
  assert.equal(siteOf("https://feeds.example.co.uk/x"), "example.co.uk");
  assert.equal(siteOf("https://www.vox.cg/feed"), "vox.cg");
  assert.equal(siteOf("https://news.example.com"), "example.com");
});

test("joins two halves of one event, not two events", () => {
  const joined = groupStories([
    story("Pakistan suicide bombing kills 27 at funeral", "A", 5),
    story("Suicide bombing at Pakistan funeral kills dozens", "B", 4),
    story("Pakistan funeral bombing: death toll rises to 27", "C", 3),
    story("Pakistan wins cricket series against Sri Lanka", "D", 2),
  ]);
  assert.deepEqual(joined.map((g) => g.length).sort(), [1, 3]);
});

test("does not hide a new event under a similar one from days ago", () => {
  const quakes = [["Strong earthquake strikes northern Japan, tsunami warning issued", "A", 140], ["Earthquake strikes northern Japan, tsunami warning in place", "B", 139], ["Earthquake strikes northern Japan: tsunami warning issued", "C", 2], ["Strong earthquake strikes northern Japan, tsunami warning", "D", 1]];
  assert.deepEqual(groupStories(quakes.map((q) => story(...q))).map((g) => g.length), [2, 2]);
});

test("one outlet serving many countries is not many countries' news", () => {
  const one = story("Rais atangaza baraza jipya la mawaziri leo", "BBC Swahili");
  assert.equal(sharedAcross(["ke", "tz", "ug", "rw"].map((p) => [p, [one]]), 3).length, 0);
});

test("marks a daily column, not a rising toll", () => {
  const seen = (titles) => dropRepeats(titles.map((t, i) => story(t, "A", 1 + 24 * i)));
  assert.equal(seen(["Zapping 24 December", "Zapping 23 December", "Zapping 22 December"])[0].r, 1);
  assert.equal(seen(["Death toll rises to 46,120", "Death toll rises to 45,980"])[0].r, undefined);
});

test("a sister title running the same text is not a second opinion", () => {
  const same = mergeGroup([story("Masterpieces sold for 300 dollars", "Herald"), story("Masterpieces sold for 300 dollars", "Age")]);
  const own = mergeGroup([story("Masterpieces sold for 300 dollars", "Herald"), story("Old masters nearly went for a song", "Age")]);
  assert.ok(same.k < own.k);
  assert.equal(same.m.length, 1);
});

test("outlets vote on a topic, unless a brief has set it", () => {
  const group = [story("Lightning kills six", "A", 1, { c: "sports", d: "x".repeat(90) }), story("Six killed by lightning", "B", 1, { c: "environment" }), story("Lightning: six dead", "C", 1, { c: "environment" })];
  assert.equal(mergeGroup(group).c, "environment");
  group[0].b = { q: "q", p: ["p"], n: 1 };
  assert.equal(mergeGroup(group).c, "sports");
});

test("reads prominence only from feeds somebody ordered", () => {
  const at = (hours) => ({ published: NOW - hours * 3.6e6 });
  assert.ok(prominence([1, 2, 3, 4, 5, 6, 7, 8, 9].map(at)).every((x) => x === 0));
  assert.ok(prominence([9, 8, 7, 6, 5, 4, 3, 2, 1].map(at)).every((x) => x === 0));
  assert.deepEqual(prominence([9, 2, 7, 1, 8, 3, 6, 4, 5].map(at)).slice(0, 2), [1, 0.9]);
});

test("ranks what several countries carry above a fresher single report", () => {
  const list = rank([story("local item", "A", 1), story("world event", "B", 4, { w: 8 })], NOW, 2);
  assert.equal(list[0].t, "world event");
});

test("one busy outlet cannot fill the page", () => {
  const busy = Array.from({ length: 100 }, (_, i) => story(`busy ${i}`, "Busy", 0));
  const top = rank([...busy, ...["B", "C", "D"].map((s) => story(`from ${s}`, s, 6))], NOW, 10);
  assert.ok(["B", "C", "D"].every((s) => top.some((x) => x.s === s)));
});

test("drops bulletins named after the outlet and section names after headlines", () => {
  assert.ok(isService("tagesschau 20:00 Uhr", "Tagesschau"));
  assert.ok(isService("Morning News", "Morning News"));
  for (const [t, s] of [["Independent inquiry into flood deaths opens", "Independent"], ["NPR CEO resigns", "NPR"], ["NPR cuts 300 jobs", "NPR"], ["Nationwide blackout", "Nation"]]) assert.ok(!isService(t, s), t);
  assert.deepEqual(dropSections(["One thing | Life", "Two things | Life", "Three | Life", "Talks | what next"].map((t) => ({ t }))).map((s) => s.t), ["One thing", "Two things", "Three", "Talks | what next"]);
});
