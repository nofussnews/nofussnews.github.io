/*
 * Counts visits, not people. Sends that a page was visited, or that something
 * was done once, to GoatCounter: never which story, no cookie, no identifier.
 * Whether somebody was here before is worked out on their own device.
 */
const COUNTER = "https://nofussnews.goatcounter.com/count";
const LAST = "nofuss-visit";
/* The links in our own posts end in ?ref= and one of these. */
const POSTS = ["reddit", "x", "instagram", "tiktok", "youtube", "whatsapp"];

/* Not in development or a copy of the site, nor for those who ask not to be. */
const counts = location.hostname === "nofussnews.github.io" && !navigator.webdriver && !navigator.globalPrivacyControl && navigator.doNotTrack !== "1";

/** Where this visit came from: a site's name at most, never a page. */
function source() {
  const query = new URLSearchParams(location.search);
  const post = query.get("ref")?.toLowerCase();
  if (POSTS.includes(post)) return post;
  if (query.has("story")) return "shared-story";
  try {
    const from = new URL(document.referrer);
    if (from.origin !== location.origin) return from.origin;
    return from.pathname.startsWith("/taps/") ? "tap-test" : "";
  } catch {
    return "";
  }
}
/* Read at once: the app tidies its address as it starts. */
const from = source();

function send(values) {
  if (!counts) return;
  const query = new URLSearchParams({ ...values, rnd: Math.random().toString(36).slice(2, 7) });
  fetch(`${COUNTER}?${query}`, { method: "POST", mode: "no-cors", credentials: "omit", keepalive: true }).catch(() => {});
}

const done = new Set();
/** Something the reader did, once per page load. */
export function countEvent(name) {
  if (done.has(name)) return;
  done.add(name);
  send({ p: name, t: name, e: true });
}

const today = () => new Date().toDateString();
let day = "";
function visit(path) {
  day = today();
  send({ p: path, t: path, ...(from && { r: from }) });
  if (!counts) return;
  try {
    const last = localStorage.getItem(LAST);
    if (last === day) return;
    localStorage.setItem(LAST, day);
    send({ p: last ? "returning" : "new", t: last ? "returning" : "new", e: true });
  } catch {
    /* Storage is off: neither new nor returning. */
  }
}

/** Counts this visit, and another when the page is still open on a later day. */
export function countVisits(path) {
  visit(path);
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && day !== today() && visit(path));
}
