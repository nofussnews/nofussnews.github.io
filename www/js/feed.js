/*
 * Today. A phone shows one story at a time; anything wider shows rows of them.
 * Both draw from the same queue: what is new to this reader first, chosen as
 * they go, then what they have already seen, latest first.
 */
import { cachedStories, freshStories, languagesOf, storyIn, withoutMuted } from "./data.js";
import { h, icon, toast } from "./dom.js";
import { placeName, t, timeAgo } from "./i18n.js";
import { showPlace } from "./places.js";
import { TOPICS, learn, takeNext } from "./profile.js";
import { isSeen, markLeft, markSeen, prefs, setPref } from "./store.js";
import { briefOf, closeOpen, photoReady, storyCard, storyRow } from "./story.js";

const AHEAD = 3; // cards prepared beyond the one on screen
const ROWS = 4; // rows added at a time
const STALE_AFTER = 10 * 60_000;
const OLD = 2 * 3_600_000;
const AWAY = 30 * 60_000; // gone this long, a reader comes back to a new front page
const SKIPPED = 400; // a hard flick can pass a story by: that is not reading it
const GLANCE = 1200; // leaving sooner than this means "not for me"
const READY = 800; // how long a row waits for its photos
const THREE = matchMedia("(min-width: 1000px)");
const FOUR = matchMedia("(min-width: 1500px)");
export const oneAtATime = matchMedia("(max-width: 499px), (max-width: 699px) and (min-height: 480px)");

let all = [];
const MIN_TOPIC = 8; // fewer stories than this do not make a page
let topic = "";
let query = null; // null while search is closed
let asked = null; // the story a shared link names, until it is on screen
let checkedAt = 0;
let loadToken = 0;
let ui = null; // kept while other views are open, so coming back is seamless
let awaySince = 0; // when the front page was last covered or hidden
let touchedAt = Date.now();
let offline = false;
/*
 * What is on screen has gone old. AT_TOP: start again if the reader is at the
 * top and not in a story. ALWAYS: they were away, so start again regardless.
 */
const AT_TOP = 1;
const ALWAYS = 2;
let renew = 0;

const live = () => Boolean(ui?.bar.isConnected);
const columnsNow = () => (FOUR.matches ? 4 : THREE.matches ? 3 : 2);

/* The same shape as a story, so nothing moves when one takes its place. */
const ghost = () => h("div.ghost", null, h("div.pic"), h("i"), h("i"), h("i"));
const ghostRow = () => h("div.line", { style: `--across:${columnsNow()}`, "aria-hidden": "true" }, Array.from({ length: columnsNow() }, () => h("div.cell", null, ghost())));
const loading = () => h(oneAtATime.matches ? "div.scroller.deck" : "div.scroller", { "aria-busy": "true" }, oneAtATime.matches ? [h("div.slide", null, ghost()), h("div.slide", null, ghost())] : ghostRow());
/** The front page before anything is known, not even the country. */
export const waitingPage = () => [h("div.filters"), h("div.stage", null, loading())];

/*
 * The address names what is showing, unless it is the reader's own front page.
 * Filters replace the address, so Back still leaves the page it was opened from.
 */
export function address(hash = location.hash) {
  const query = prefs.place !== prefs.home || topic ? `?${new URLSearchParams({ place: prefs.place, ...(topic && { topic }) })}` : "";
  return location.pathname + query + hash;
}
const writeAddress = () => address() !== location.pathname + location.search + location.hash && history.replaceState(history.state, "", address());

/** Takes the place, the topic and a shared story from the address. True if that changes what is showing. */
export function readAddress({ place: fallback = prefs.home } = {}) {
  const query = new URLSearchParams(location.search);
  const code = query.get("place")?.toLowerCase();
  const place = code && languagesOf(code).length ? code : fallback;
  const about = TOPICS.includes(query.get("topic")) ? query.get("topic") : "";
  const id = query.get("story");
  if (!id && place === prefs.place && about === topic) return false;
  resetFeed();
  asked = id && { id, lang: query.get("lang") };
  setPref("place", place);
  topic = about;
  return true;
}

export function mountFeed(main) {
  if (ui) {
    main.replaceChildren(ui.bar, ui.body);
    ui.feed?.resume();
    return back();
  }
  ui = { bar: h("div.filters"), body: h("div.stage"), feed: null };
  main.replaceChildren(ui.bar, ui.body);
  drawBar();
  if (all.length) drawBody();
  else ui.body.replaceChildren(loading());
  load();
}

export function unmountFeed() {
  ui?.feed?.leave();
  ui?.feed?.pause();
  awaySince ||= Date.now();
}

/** The reader is looking at the front page again. */
function back() {
  if (awaySince && Date.now() - awaySince > AWAY) renew = ALWAYS;
  awaySince = 0;
  touchedAt = Date.now();
  return load();
}

/** Call after the place, languages or outlets change. */
export function resetFeed() {
  ui?.feed?.leave();
  ui?.feed?.end();
  ui = null;
  all = [];
  topic = "";
  query = null;
  asked = null;
  checkedAt = 0;
}

export async function load({ force = false } = {}) {
  if (!live() || (!force && !renew && Date.now() - checkedAt < STALE_AFTER)) return;
  const token = ++loadToken;
  const mine = ui;
  const current = () => ui === mine && token === loadToken;
  const place = prefs.place;
  ui.bar.classList.add("busy");
  const fresh = freshStories(place);
  let arrived = false;
  fresh.then(() => (arrived = true), () => {});
  if (!all.length) {
    const cached = await cachedStories(place);
    /* Yesterday's stories are a fallback, not a greeting: give new ones a moment. */
    if (asked && !find(cached, asked.id)) await fresh.catch(() => {});
    else if (Date.now() - cached.built > OLD) await Promise.race([fresh, new Promise((r) => setTimeout(r, 3000))]).catch(() => {});
    if (!current()) return;
    if (cached.length && !arrived) {
      all = cached;
      if (Date.now() - cached.built > OLD) renew ||= AT_TOP;
      drawBar();
      drawBody();
    }
  }
  try {
    const stories = await fresh;
    if (asked && !find(stories, asked.id)) {
      const story = await storyIn(place, asked.lang, asked.id).catch(() => {});
      if (story) stories.unshift(story);
    }
    if (!current()) return;
    checkedAt = Date.now();
    offline = false;
    all = stories;
    drawBar();
    if (query !== null) return;
    const again = renew;
    renew = 0;
    if (force || !ui.feed || again === ALWAYS || (ui.feed.atTop() && (again || ui.feed.behind(selection())))) {
      if (force) ui.feed?.leave();
      drawBody();
    } else ui.feed.refill(); // new stories join the ones still to come; what is on screen never moves
  } catch {
    if (!current()) return;
    if (all.length) {
      if (!offline) toast(t(navigator.onLine ? "loadError" : "offline"));
      offline = true;
    }
    else message(t("loadError"), t("retry"), () => load({ force: true }));
  } finally {
    if (current()) ui.bar.classList.remove("busy");
  }
}

/* --- One line of filters: where, then what about --- */

function drawBar() {
  const places = [...new Set([prefs.home, "world", prefs.place])];
  const available = TOPICS.filter((key) => all.filter((s) => s.c === key).length >= MIN_TOPIC);
  if (all.length && !available.includes(topic)) topic = "";
  writeAddress();
  const at = ui.bar.querySelector(".chips")?.scrollLeft || 0;
  const chips = h(
    "div.chips",
    { hidden: query !== null },
    h(
      "div.where",
      { role: "group", "aria-label": t("country") },
      places.map((code) => {
        const here = code === prefs.place;
        /* Under a topic, the place leads back to all its news. */
        return h("button", { type: "button", "aria-pressed": String(here), onclick: () => (!here ? showPlace(code) : topic ? setTopic("") : (location.hash = "world")) }, h("span.name", null, placeName(code)), here && icon("down", topic && "off"));
      })
    ),
    h(
      "div.topics",
      { role: "group", "aria-label": t("topics") },
      available.map((key) => h("button", { type: "button", "aria-pressed": String(key === topic), "data-topic": key, onclick: () => setTopic(key === topic ? "" : key) }, t(key)))
    )
  );
  ui.bar.replaceChildren(
    chips,
    query === null ? "" : h("input.field", { type: "search", placeholder: t("searchStories"), "aria-label": t("searchStories"), value: query, enterkeyhint: "search", oninput: (e) => { query = e.target.value; drawSearch(); } }),
    h("div.pull")
  );
  chips.scrollLeft = at;
  chips.querySelector('.topics [aria-pressed="true"]')?.scrollIntoView({ inline: "center", block: "nearest" });
}

function setTopic(key) {
  if (key === topic) return;
  topic = key;
  const focused = ui.bar.contains(document.activeElement);
  drawBar();
  drawBody();
  if (focused) ui.bar.querySelector(`[data-topic="${key}"], .where [aria-pressed="true"]`)?.focus({ preventScroll: true });
}

export const searching = () => query !== null;

export function toggleSearch() {
  if (!live()) return;
  query = query === null ? "" : null;
  document.dispatchEvent(new CustomEvent("search-change"));
  drawBar();
  if (query !== null) {
    ui.feed?.pause();
    drawSearch();
    ui.bar.querySelector("input").focus();
  } else if (ui.feed) {
    ui.body.replaceChildren(ui.feed.element);
    ui.feed.resume();
    ui.feed.refill();
  } else drawBody();
}

/* --- Body --- */

const fold = (s) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

function message(text, action, onclick) {
  ui.body.replaceChildren(h("div.done", null, h("p", null, text), action && h("button.btn", { type: "button", onclick }, action)));
}

/** What this view can show. */
function selection() {
  return withoutMuted(all).filter((s) => !topic || s.c === topic);
}

function drawBody() {
  ui.feed?.end();
  ui.feed = null;
  const first = asked && find(all, asked.id);
  asked = null;
  drawStories(selection(), first);
}

/* Matches from the start of a word, except in scripts that do not space words. */
const UNSPACED = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]/u;

function drawSearch() {
  const tests = fold(query).split(/\s+/).filter(Boolean).map((word) =>
    UNSPACED.test(word) ? (text) => text.includes(word) : ((re) => (text) => re.test(text))(new RegExp(`(^|[^\\p{L}\\p{N}])${word.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&")}`, "u"))
  );
  const hit = (parts) => {
    const text = fold(parts.filter(Boolean).join(" "));
    return tests.every((test) => test(text));
  };
  const stories = tests.length ? withoutMuted(all) : [];
  const inTake = stories.filter((s) => hit([s.b?.q, s.t]));
  const top = new Set(inTake);
  drawList([...inTake, ...stories.filter((s) => !top.has(s) && hit([s.b?.q, s.t, s.d, s.s, ...(s.b?.p || [])]))], tests.length > 0);
}

const drawList = (stories, searched) =>
  ui.body.replaceChildren(h("div.scroller.list", null, stories.length ? stories.slice(0, 60).map(storyRow) : searched && h("p.fine", null, t("noResults"))));

const idsOf = (story) => [story.id, ...(story.m || []).map((m) => m.id)];
/** A story, or the one that stands for it when several outlets carry it. */
const find = (stories, id) => stories.find((s) => s.id === id) || stories.find((s) => idsOf(s).includes(id));

/**
 * Draws a feed and leaves its handle in ui.feed:
 * pause/resume when another view covers it, refill when new stories arrive.
 * A story to show `first` comes open.
 */
function drawStories(list, first) {
  const shown = [];
  const queued = new Set(first ? idsOf(first) : []);
  let pool = [];
  let earlier = [];
  let reread = false;
  const fill = (stories) => {
    const waiting = stories.filter((story) => !idsOf(story).some((id) => queued.has(id)));
    pool = waiting.map((story, position) => ({ story, position, opens: briefOf(story).points.length > 0 || story.m?.length > 0 })).filter(({ story }) => !isSeen(story));
    earlier = waiting.filter(isSeen).sort((a, b) => b.p - a.p);
  };
  /** The next story, or undefined once there are none left. */
  const next = () => {
    let story = shown.length || !first ? takeNext(pool, shown) : first;
    while (!story && earlier.length) {
      reread = true;
      const old = earlier.shift();
      if (!idsOf(old).some((id) => queued.has(id))) story = old;
    }
    if (!story) return undefined;
    for (const id of idsOf(story)) queued.add(id);
    shown.push(story);
    return story;
  };

  fill(list);
  if (!list.length && !first) return message(t("noStories"));

  const deck = oneAtATime.matches;
  const scroller = h(deck ? "div.scroller.deck" : "div.scroller", { tabindex: "0", role: "region", "aria-label": t("today") });
  const stories = new WeakMap();
  const arrived = new Map(); // what is on screen, and since when
  let paused = false;
  /*
   * A story is seen once the reader moves past it, or leaves having had time
   * to read it. Until then it keeps its place.
   */
  const watcher = new IntersectionObserver(
    (entries) => {
      if (paused || !scroller.isConnected) return;
      for (const { target, isIntersecting, boundingClientRect, rootBounds } of entries) {
        const story = stories.get(target);
        if (isIntersecting) {
          if (!arrived.has(target)) arrived.set(target, Date.now());
          if (deck) {
            feed.at = target;
            more(Number(target.dataset.n));
          }
        } else if (arrived.has(target)) {
          const stayed = Date.now() - arrived.get(target);
          arrived.delete(target);
          if (deck) {
            if (stayed < SKIPPED) continue;
            if (stayed < GLANCE && !isSeen(story)) learn(story, -0.4);
            markSeen(story);
          } else if (stayed >= GLANCE && rootBounds && boundingClientRect.bottom <= rootBounds.top + 1) markSeen(story);
        }
      }
    },
    /* On its own, a story counts once it crosses a line near the top; the one peeking in below does not. */
    { root: scroller, rootMargin: deck ? "-4% 0px -95%" : "0px" }
  );
  const watch = (el, story) => {
    stories.set(el, story);
    watcher.observe(el);
  };

  let more;
  let stop = () => {};
  let trim = () => {};
  if (deck) {
    let count = 0;
    /* Short stories can fill a screen before the reader has reached the last few. */
    const tail = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting || paused) return;
      tail.disconnect();
      more(count - AHEAD);
    }, { root: scroller, rootMargin: "0px 0px 300px" });
    /* Chosen late, so each choice knows about everything read before it. */
    more = (at) => {
      while (count <= at + AHEAD) {
        const story = next();
        if (!story) return;
        const el = h("div.slide", { "data-n": count++ }, storyCard(story, { eager: shown.length < 3, opened: story === first }));
        scroller.append(el);
        watch(el, story);
      }
      tail.disconnect();
      tail.observe(scroller.lastElementChild);
    };
    /* Prepared stories nobody has reached give way to newer ones. */
    trim = () => {
      const keep = Number(feed.at?.dataset.n || 0) + 1;
      while (count - 1 > keep) {
        const el = scroller.lastElementChild;
        const story = stories.get(el);
        for (const id of idsOf(story)) queued.delete(id);
        shown.splice(shown.indexOf(story), 1);
        watcher.unobserve(el);
        el.remove();
        count--;
      }
    };
    const quiet = gestures(scroller);
    stop = () => {
      quiet();
      tail.disconnect();
    };
  } else {
    ({ more, stop } = rows(scroller, next, watch, { first }));
  }

  let top = 0;
  const leave = () => {
    markLeft([...arrived].filter(([, since]) => Date.now() - since >= GLANCE).map(([el]) => stories.get(el)));
  };
  /* The last few on a phone never cross the line: at the end, being on screen counts. */
  let resting = 0;
  const onscroll = () => {
    touchedAt = Date.now();
    clearTimeout(resting);
    if (!deck || scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 4) return;
    resting = setTimeout(() => {
      if (paused || !scroller.isConnected) return;
      const { top, bottom } = scroller.getBoundingClientRect();
      for (const el of scroller.children) {
        const box = el.getBoundingClientRect();
        if (box.bottom > top + 60 && box.top < bottom - 60) markSeen(stories.get(el));
      }
    }, GLANCE);
  };
  scroller.addEventListener("scroll", onscroll, { passive: true });
  const feed = {
    element: scroller,
    at: null,
    leave,
    atTop: () => scroller.scrollTop < 60 && !document.querySelector(".story.open, dialog[open]"),
    /** Something new has come in while only stories already seen are left to show. */
    behind: (list) => reread && list.some((story) => !isSeen(story) && !idsOf(story).some((id) => queued.has(id))),
    pause() {
      if (paused) return;
      paused = true;
      top = scroller.scrollTop;
      arrived.clear();
    },
    resume() {
      scroller.scrollTop = top;
      paused = false;
      /* Observing again reports everything afresh, which restarts the clocks. */
      for (const el of scroller.querySelectorAll(deck ? ".slide" : ".cell")) {
        if (!stories.has(el)) continue; // a grey one, still waiting for its story
        watcher.unobserve(el);
        watcher.observe(el);
      }
    },
    refill() {
      trim();
      fill(selection());
      more(Number(feed.at?.dataset.n || 0));
    },
    end() {
      watcher.disconnect();
      stop();
    },
  };
  ui.feed = feed;
  more(0);
  ui.body.replaceChildren(scroller);
}

/**
 * Straight rows. Stories with a photo and stories without go in rows of their
 * own, and a photo has to arrive before its story gets a place among them, so
 * no row has a hole in it. The last few stretch to fill their row, unless they
 * are to `keep` the size of the rest. A story to show `first` comes open, in
 * the first row.
 */
export function rows(scroller, next, watch, { keep = false, first } = {}) {
  const across = columnsNow();
  const sentinel = h("div.sentinel");
  const skeleton = ghostRow();
  scroller.append(skeleton, sentinel);
  const waiting = { photo: [], text: [] };
  let lead = ""; // the kind of row the first story goes in
  let drawn = 0;
  let busy = false;
  let stopped = false;
  const draw = (stories, kind) => {
    const columns = kind === "photo" && !keep ? stories.length : across;
    /* Points open towards the end of the row, except from its last column. */
    const cells = stories.map((story, i) => h(i && i === columns - 1 ? "div.cell.last" : "div.cell", null, storyCard(story, { eager: !drawn, opened: story === first, inRow: true, photo: kind === "photo" })));
    const line = h(`div.line.${kind}`, { style: `--across:${columns}` }, cells);
    if (skeleton.isConnected) skeleton.replaceWith(line);
    else sentinel.before(line);
    cells.forEach((cell, i) => watch(cell, stories[i]));
    drawn++;
  };
  const near = new IntersectionObserver(([e]) => e.isIntersecting && more(), { root: scroller, rootMargin: "0px 0px 1500px" });
  const place = (story, hasPhoto) => {
    const kind = hasPhoto ? "photo" : "text";
    waiting[kind].push(story);
    if (story === first) lead = kind;
    let made = 0;
    /* Until the first story has its row, the other kind waits. */
    for (const k of lead === "text" ? ["text", "photo"] : ["photo", "text"]) {
      for (; waiting[k].length >= across && (drawn || !lead || k === lead); made++) draw(waiting[k].splice(0, across), k);
    }
    return made;
  };
  const more = async () => {
    if (busy) return;
    busy = true;
    near.unobserve(sentinel);
    for (let made = 0; made < ROWS; ) {
      const batch = [];
      for (let story; batch.length < across * ROWS && (story = next()); ) batch.push([story, photoReady(story)]);
      /* A slow photo holds nobody up: its story joins a later row, or goes without. */
      const soon = new Promise((r) => setTimeout(r, READY, "late"));
      const late = [];
      for (const entry of batch) {
        const ready = await (entry[0] === first ? entry[1] : Promise.race([entry[1], soon]));
        if (stopped) return;
        if (ready === "late") late.push(entry);
        else made += place(entry[0], ready);
      }
      if (late.length) sentinel.before(skeleton);
      await Promise.all(late.map(async ([story, ready]) => {
        const hasPhoto = await ready;
        if (!stopped) made += place(story, hasPhoto);
      }));
      if (stopped) return;
      /* Too few of its kind: the first story shares a row with the others, without photos. */
      if (lead && !drawn) {
        const row = waiting[lead].splice(0);
        row.push(...waiting[lead === "photo" ? "text" : "photo"].splice(0, across - row.length));
        draw(row, "text");
      }
      if (drawn) skeleton.remove();
      if (batch.length === across * ROWS) continue;
      /* The last photos share the full width; one on its own joins the text. */
      const { photo, text } = waiting;
      if (photo.length === 1 && !keep) text.unshift(...photo.splice(0));
      if (photo.length) draw(photo.splice(0), "photo");
      while (text.length) draw(text.splice(0, across), "text");
      skeleton.remove();
      busy = false;
      return;
    }
    busy = false;
    /* Reports again even if still in view, for screens taller than one batch. */
    near.observe(sentinel);
  };
  return {
    /* New stories wait their turn: the sentinel asks for them when the reader gets there. */
    more: () => {
      if (!busy) near.observe(sentinel);
    },
    stop: () => {
      stopped = true;
      near.disconnect();
    },
  };
}

/* --- Touch: pull down to refresh, swipe sideways to change topic --- */

function gestures(scroller) {
  const stop = new AbortController();
  const on = (type, fn) => scroller.addEventListener(type, fn, { passive: true, signal: stop.signal });
  const line = ui.bar.querySelector(".pull");
  let start = null;
  let axis = "";
  const reset = () => {
    start = null;
    line.style.transform = "";
  };
  on("touchstart", (e) => {
    axis = "";
    start = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, top: scroller.scrollTop <= 1 } : null;
  });
  on("touchmove", (e) => {
    if (!start) return;
    const dx = e.touches[0].clientX - start.x;
    const dy = e.touches[0].clientY - start.y;
    if (!axis && Math.hypot(dx, dy) > 12) axis = Math.abs(dx) > Math.abs(dy) * 1.6 ? "x" : "y";
    if (axis === "y" && start.top && dy > 0) line.style.transform = `scaleX(${Math.min(1, dy / 110)})`;
  });
  on("touchcancel", reset);
  on("touchend", (e) => {
    if (!start) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    const pulled = axis === "y" && start.top && dy > 110;
    reset();
    if (pulled) {
      load({ force: true });
    } else if (axis === "x" && Math.abs(dx) > 60) {
      const keys = ["", ...[...ui.bar.querySelectorAll("[data-topic]")].map((b) => b.dataset.topic)];
      const forward = dx < 0 === (document.documentElement.dir !== "rtl");
      const target = keys[keys.indexOf(topic) + (forward ? 1 : -1)];
      if (target !== undefined) setTopic(target);
    }
  });
  return () => stop.abort();
}

/* --- Keyboard --- */

document.addEventListener("keydown", (e) => {
  if (!live() || e.metaKey || e.ctrlKey || e.altKey || document.querySelector("dialog[open]")) return;
  if (e.key === "Escape" && closeOpen()) return;
  if (e.key === "Escape" && query !== null) return toggleSearch();
  if (e.target.closest("input, select")) return;
  if (e.key === "/") {
    e.preventDefault();
    if (query === null) toggleSearch();
    return;
  }
  const deck = ui.body.querySelector(".deck");
  if (!deck || !ui.feed) return;
  const at = ui.feed.at?.isConnected ? ui.feed.at : deck.firstElementChild;
  const by = { ArrowDown: 1, j: 1, PageDown: 1, ArrowUp: -1, k: -1, PageUp: -1 }[e.key];
  if (by) {
    /* A story taller than the screen scrolls first. */
    const [box, view] = [at.getBoundingClientRect(), deck.getBoundingClientRect()];
    if (by > 0 ? box.bottom > view.bottom + 8 && box.top < view.bottom : box.top < view.top - 8 && box.bottom > view.top) return;
    e.preventDefault();
    const to = by > 0 ? at.nextElementSibling : at.previousElementSibling;
    to?.scrollIntoView({ behavior: "smooth" });
    to?.querySelector("button")?.focus({ preventScroll: true, focusVisible: false });
  } else if ((e.key === "Enter" || e.key === " ") && !e.target.closest("button, a")) {
    e.preventDefault();
    at.querySelector(".story")?.click();
  }
});

for (const width of [THREE, FOUR]) {
  width.addEventListener("change", () => {
    if (!ui?.feed || query !== null || oneAtATime.matches) return;
    if (live()) drawBody();
    else resetFeed();
  });
}
oneAtATime.addEventListener("change", () => {
  if (!ui?.feed || query !== null) return;
  if (live()) drawBody();
  else resetFeed();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    if (live() && query === null) ui.feed?.leave();
    awaySince ||= Date.now();
  } else if (live()) back();
});
window.addEventListener("online", () => load());
document.addEventListener("pointerdown", () => (touchedAt = Date.now()), { passive: true });
setInterval(() => {
  if (document.visibilityState !== "visible") return;
  for (const el of document.querySelectorAll("[data-time]")) el.textContent = timeAgo(Number(el.dataset.time));
  if (Date.now() - touchedAt > AWAY) renew ||= AT_TOP;
  load();
}, 5 * 60_000);
