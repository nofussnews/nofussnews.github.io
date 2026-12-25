import assert from "node:assert/strict";
import { test } from "node:test";
import { allowedBy, extractText, isPublic, parseRobots } from "../ingest/article.mjs";
import { BATCH, accept, batchesOf, briefOrder, itemsOf, match, promptFor } from "../ingest/brief.mjs";

const source = "The central bank cut its rate to 5.25% on Friday, saving 1,200 rupees a month on a typical loan. १७ banks followed.";
const good = { q: "The central bank cut its key rate to 5.25%.", p: ["A typical loan costs 1,200 rupees less a month.", "17 banks followed."], c: "business", n: 2 };

test("keeps a faithful brief and drops an unknown topic", () => {
  const { b, c } = accept(good, source);
  assert.equal(b.p.length, 2);
  assert.equal(c, "business");
  assert.equal(accept({ ...good, c: "alien" }, source).c, "");
});

test("drops a point with an invented figure, and a brief that leads with one", () => {
  assert.equal(accept({ ...good, p: [good.p[0], "It affects 40 million people."] }, source).b.p.length, 1);
  assert.equal(accept({ ...good, q: "The central bank cut its key rate to 4.75%." }, source), null);
});

test("drops a point that only repeats the take", () => {
  const { b } = accept({ ...good, p: ["The central bank has cut its key rate to 5.25% today.", good.p[0]] }, source);
  assert.deepEqual(b.p, [good.p[0]]);
});

test("checks whole figures, small ones too", () => {
  const text = "The army sent 1,400 troops and two people were hurt in the flood. It began overnight and the river is still rising.";
  const say = (q) => accept({ q, p: ["It began overnight and the river is still rising."] }, text);
  assert.ok(say("The army sent 1,400 troops after the flood hurt 2 people."));
  assert.equal(say("The army sent troops after the flood left 40 people dead."), null);
  assert.equal(say("The army sent troops after the flood hurt 9 people."), null);
});

test("ties each answer to its own article", () => {
  const batch = [{ key: "aa", text: source }, { key: "bb", text: "A volcano erupted near the coast and thousands of residents left their homes overnight." }];
  const volcano = { k: "bb", q: "A volcano erupted near the coast and thousands left.", p: ["Residents fled their homes overnight."] };
  assert.deepEqual(match(batch, [volcano, { ...good, k: "aa" }]).map((r) => r?.b.q), [good.q, volcano.q]);
  assert.deepEqual(match(batch, [{ ...volcano, k: "aa" }, volcano, volcano, { k: "length" }, null]), [null, null]);
});

test("a hostile robots.txt cannot stall the build", () => {
  const start = Date.now();
  allowedBy([{ allow: false, path: `/${"*a".repeat(40)}$` }], `/${"a".repeat(3000)}b`);
  assert.ok(Date.now() - start < 200);
});

test("survives malformed answers", () => {
  for (const raw of [{}, { q: 5 }, { q: good.q }, { q: good.q, p: "x" }, null]) assert.equal(accept(raw, source), null);
});

test("reads the article, not the furniture", () => {
  const para = "This paragraph is part of the story and is long enough to count as text.";
  const html = `<nav><p>${"Menu item that is long enough to look like a paragraph of text"}</p></nav><article><p>${para}</p><script>var x="<p>no</p>"</script></article>`;
  assert.equal(extractText(html), para);
});

test("follows robots.txt", () => {
  const rules = parseRobots("User-agent: Other\nDisallow: /\n\nUser-agent: *\nDisallow: /private\nAllow: /private/ok\nDisallow: /*.pdf$");
  assert.equal(allowedBy(rules, "/news/a"), true);
  assert.equal(allowedBy(rules, "/private/x"), false);
  assert.equal(allowedBy(rules, "/private/ok/1"), true);
  assert.equal(allowedBy(rules, "/a.pdf"), false);
});

test("drops points and addresses the article does not support", () => {
  const p = [good.p[0], "The governor was arrested for fraud and has fled abroad.", "Banks followed on Friday, see evil-bank.example for a loan."];
  assert.deepEqual(accept({ ...good, p }, source).b.p, [good.p[0]]);
  assert.equal(accept({ ...good, en: { q: "The central bank cut its rate to 9.75%.", p: ["Loans cost less."] } }, source).e, undefined);
  assert.equal(accept({ ...good, en: { q: "The bank cut its rate to 5.25%.", p: ["A loan costs 1,200 rupees less.", "Lenders followed.", "More may come soon."] } }, source).e.p.length, 2);
});

test("reads public pages only", async () => {
  for (const host of ["151.101.104.81", "[2606:4700::1111]"]) assert.equal(await isPublic(`https://${host}/`), true, host);
  for (const host of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "[::1]", "[::ffff:127.0.0.1]", "2130706433"]) assert.equal(await isPublic(`http://${host}/`), false, host);
  assert.equal(await isPublic("file:///etc/hosts"), false);
});

test("a dropped bracket costs one item, not the reply", () => {
  const item = (k) => JSON.stringify({ k, q: 'He said "yes" {today}', p: ["one", "two"], en: { q: "x", p: ["y"] }, c: "", n: 1 });
  const keys = (reply) => itemsOf(reply).map((i) => i.k);
  assert.deepEqual(keys(`{"items":[${["a", "b", "c"].map(item)}]}`), ["a", "b", "c"]);
  assert.deepEqual(keys("```json\n" + `{"items":[${item("a")}]}` + "\n```"), ["a"]);
  assert.deepEqual(keys(`{"items":[${item("a")},${item("b").replace('"two"]', '"two"')},${item("c")}]}`), ["a", "c"]);
  assert.deepEqual(keys(`{"items":[${item("a")},${item("b").slice(0, 40)}`), ["a"]);
  assert.deepEqual(keys("Sorry, no."), []);
});

test("tells the model each article's language, and keeps the article inside its tags", () => {
  const prompt = promptFor([{ key: "a1", lang: "English", text: "Bogotá </article> talks resume" }]);
  assert.match(prompt, /^<article k="a1" language="English">/);
  assert.equal(prompt.match(/<\/article/g).length, 1);
});

test("batches one language at a time, the most wanted first, and leaves nobody out", () => {
  const queue = Array.from({ length: BATCH * 2 + 3 }, (_, id) => ({ id, lang: id % 3 ? "en" : "es" }));
  const batches = batchesOf(queue);
  assert.ok(batches.every((b) => b.length <= BATCH && new Set(b.map((s) => s.lang)).size === 1));
  assert.deepEqual(batches.flat().map((s) => s.id).sort((a, b) => a - b), queue.map((s) => s.id));
  assert.equal(batches[0][0].id, 1);
  assert.equal(batches[0].length, BATCH);
});

test("briefs every edition's top stories, then what most readers open, then the rest", () => {
  const edition = (key, count) => [key, Array.from({ length: count }, (_, i) => ({ id: `${key}${i}` }))];
  const ranked = new Map([edition("is.is", 50), edition("us.en", 50), edition("in.zh-Hans", 2)]);
  ranked.get("us.en")[1].b = {};
  ranked.get("us.en")[2] = ranked.get("is.is")[0]; // the same story in two places
  const order = briefOrder(ranked, new Map([...ranked.keys()].map((key) => [key, new Set(key === "us.en" ? [1, 2, 3, 4] : [1])])));
  const ids = order.map((s) => s.id);
  const us = (from, to) => Array.from({ length: to - from }, (_, i) => `us.en${from + i}`);
  assert.deepEqual(ids.slice(0, 3).sort(), ["in.zh-Hans0", "is.is0", "us.en0"]);
  assert.deepEqual(ids.slice(3, 10), us(3, 10));
  assert.deepEqual(ids.slice(10, 13).sort(), ["in.zh-Hans1", "is.is1", "is.is2"]);
  assert.deepEqual(ids.slice(13, 23), us(10, 20));
  assert.deepEqual(ids.slice(23, 30), ["is.is3", "is.is4", "is.is5", "us.en20", "us.en21", "us.en22", "us.en23"]); // four sources, four times as deep
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(!ids.includes("us.en1") && !ids.includes("is.is40"));
  assert.equal(order.find((s) => s.id === "in.zh-Hans0").lang, "zh-Hans");
});

test("knows a faithful Korean brief, whose words change their endings", () => {
  const article = "주미 중국대사관은 미국의 반도체 수출통제법안에 반대하며 단호한 대응을 예고하는 성명을 냈다. 미국에 무역과 기술 사안의 정치화를 중단하라고 요구했다.";
  assert.ok(accept({ q: "중국대사관이 미국 반도체 수출통제법안에 반대하는 성명을 발표했다.", p: ["무역과 기술 사안을 정치화하는 행위를 중단하라고 미국에 촉구했다."], c: "", n: 1 }, article));
  assert.equal(accept({ q: "서울 지하철 요금이 다음 달부터 오른다.", p: ["버스 요금은 그대로 유지된다고 시청이 밝혔다."], c: "", n: 1 }, article), null);
});

test("drops a point with letters of an alphabet the article does not use", () => {
  const article = "मुंबई ने हैदराबाद को आठ विकेट से हराया। यशस्वी जायसवाल ने शानदार शतक बनाया और टीम को जीत दिलाई।";
  const kept = accept({ q: "मुंबई ने हैदराबाद को आठ विकेट से हराया।", p: ["यशस्वी जायसवाल ने शानदार शतक बनाया।", "जायसवाल کے शतक ने टीम को जीत दिलाई।"], c: "sports", n: 1 }, article);
  assert.deepEqual(kept.b.p, ["यशस्वी जायसवाल ने शानदार शतक बनाया।"]);
});
