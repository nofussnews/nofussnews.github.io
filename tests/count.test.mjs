import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

let copy = 0;
/** Loads the counter as a page would, and keeps what it sends. */
async function open({ host = "nofussnews.github.io", search = "", referrer = "", stored = {}, nav = {} } = {}) {
  const sent = [];
  const page = {
    location: { hostname: host, origin: `https://${host}`, search },
    document: { referrer, visibilityState: "visible", addEventListener() {} },
    navigator: nav,
    localStorage: { getItem: (k) => stored[k] ?? null, setItem: (k, v) => (stored[k] = v) },
    fetch: async (url, options) => sent.push({ ...Object.fromEntries(new URL(url).searchParams), options }),
  };
  for (const [name, value] of Object.entries(page)) Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  return { ...(await import(`../www/js/count.js?${copy++}`)), sent, stored };
}
const original = Object.fromEntries(["location", "document", "navigator", "localStorage", "fetch"].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
afterEach(() => {
  for (const [name, was] of Object.entries(original)) was ? Object.defineProperty(globalThis, name, was) : delete globalThis[name];
});

test("a visit is new once, then returning on a later day", async () => {
  const first = await open();
  first.countVisits("/");
  assert.deepEqual(first.sent.map((s) => s.p), ["/", "new"]);
  assert.equal(first.sent[0].options.credentials, "omit");
  const again = await open({ stored: first.stored });
  again.countVisits("/");
  assert.deepEqual(again.sent.map((s) => s.p), ["/"]);
  const later = await open({ stored: { "nofuss-visit": "Mon Jan 01 2024" } });
  later.countVisits("/");
  assert.deepEqual(later.sent.map((s) => s.p), ["/", "returning"]);
});

test("only a site's name is sent, never the page or the story", async () => {
  const from = async (options) => {
    const page = await open(options);
    page.countVisits("/");
    return page.sent[0].r;
  };
  assert.equal(await from({ search: "?ref=reddit" }), "reddit");
  assert.equal(await from({ search: "?ref=someone@example.com" }), undefined);
  assert.equal(await from({ referrer: "https://www.example.com/private/page?q=1" }), "https://www.example.com");
  assert.equal(await from({ referrer: "https://nofussnews.github.io/taps/" }), "tap-test");
  assert.equal(await from({ search: "?place=in&story=5a8a00189c3c&lang=en" }), "shared-story");
});

test("nothing is sent from copies, robots or readers who opt out", async () => {
  for (const options of [{ host: "localhost" }, { nav: { webdriver: true } }, { nav: { globalPrivacyControl: true } }, { nav: { doNotTrack: "1" } }]) {
    const page = await open(options);
    page.countVisits("/");
    page.countEvent("shared");
    assert.deepEqual(page.sent, []);
    assert.deepEqual(page.stored, {});
  }
});

test("an action counts once per page", async () => {
  const page = await open();
  page.countEvent("story-opened");
  page.countEvent("story-opened");
  assert.equal(page.sent.length, 1);
});
