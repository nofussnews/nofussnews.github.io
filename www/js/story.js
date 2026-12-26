/*
 * A story: one or two lines that tell you the news, which open in place into
 * the points of what happened. The same card is used everywhere.
 */
import { countEvent } from "./count.js";
import { h, icon, iconButton, openDialog, safeUrl } from "./dom.js";
import { languageName, t, timeAgo } from "./i18n.js";
import { interested } from "./install.js";
import { learn } from "./profile.js";
import { hasShareImage, prepareImage, report, shareImage, shareStory } from "./share.js";
import { isSaved, markSeen, prefs, toggleSaved, wordsOf } from "./store.js";

/** Splits text into sentences in any script. */
function sentences(text, lang) {
  try {
    return [...new Intl.Segmenter(lang, { granularity: "sentence" }).segment(text)].map((s) => s.segment.trim());
  } catch {
    /* No lookbehind: Safari before 16.4 cannot even load a file that has one. */
    return (text.match(/[^.!?。！？।؟۔]+[.!?。！？।؟۔]*/g) || []).map((s) => s.trim());
  }
}

/**
 * A story without a written brief falls back to the publisher's own words,
 * less any sentence that only says the headline again.
 */
export function briefOf(story) {
  /* A headline has no full stop, unless it ends in initials. */
  if (story.b) return { take: story.b.q.replace(/([^.\p{Lu}])[.。।]$/u, "$1"), points: story.b.p };
  const title = wordsOf(story.t);
  const adds = (sentence) => {
    const words = wordsOf(sentence);
    return [...title].filter((w) => words.has(w)).length < title.size * 0.5;
  };
  return { take: story.t, points: sentences(story.d || "", story.l).filter((s) => s.length > 20 && !s.endsWith("…") && adds(s)).slice(0, 4) };
}

/*
 * Some publishers do not let other sites show their photos. After two misses
 * and no hit, their stories go without one for a day, unless it is the
 * connection that is down.
 */
const NO_PHOTOS = "nofuss-nophotos";
const DAY = 24 * 3.6e6;
const misses = new Map();
const shown = new Set();
let refusing = {};
try {
  refusing = JSON.parse(localStorage.getItem(NO_PHOTOS)) || {};
} catch {
  /* Storage is off or damaged: learn again. */
}
const refuses = (host) => Date.now() - (refusing[host] || 0) < DAY;
async function missed(host) {
  misses.set(host, (misses.get(host) || 0) + 1);
  if (misses.get(host) !== 2 || shown.has(host)) return;
  try {
    /* Story data is never answered from the offline copy, so this asks the network. */
    const res = await fetch("data/index.json", { method: "HEAD", cache: "no-store" });
    if (!res.ok) throw new Error();
  } catch {
    return misses.delete(host);
  }
  refusing[host] = Date.now();
  try {
    localStorage.setItem(NO_PHOTOS, JSON.stringify(refusing));
  } catch {
    /* Remembered until the page closes. */
  }
}

/* A picture that has not arrived after a few seconds on screen gives way to text. */
const PATIENCE = 6000;
const waiting = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) continue;
    waiting.unobserve(target);
    setTimeout(() => !target.complete && target.dispatchEvent(new Event("error")), PATIENCE);
  }
});

/** If the photo fails, a row of stories keeps its place, to stay straight; on its own, the story closes up. */
function picture(story, eager, inRow) {
  if (!hasPicture(story)) return null;
  const host = new URL(story.i).host;
  const drop = () => (inRow ? photo.remove() : box.remove());
  const photo = h("img", {
    alt: "",
    decoding: "async",
    referrerpolicy: "no-referrer",
    loading: eager ? "eager" : "lazy",
    onload: () => {
      shown.add(host);
      photo.naturalWidth < 240 ? drop() : photo.classList.add("on");
    },
    onerror: (e) => {
      /* Our own time limit is not a refusal, and neither is being offline. */
      if (e.isTrusted && navigator.onLine) missed(host);
      drop();
    },
  });
  const box = h("div.pic", null, photo);
  photo.src = story.i;
  waiting.observe(photo);
  return box;
}
/** Whether a story's photo arrives, and is large enough to show. */
const GIVE_UP = 4000;
export function photoReady(story) {
  if (!hasPicture(story)) return Promise.resolve(false);
  const host = new URL(story.i).host;
  return new Promise((resolve) => {
    const photo = new Image();
    photo.referrerPolicy = "no-referrer";
    photo.onload = () => {
      shown.add(host);
      resolve(photo.naturalWidth >= 240);
    };
    photo.onerror = () => {
      if (navigator.onLine) missed(host);
      resolve(false);
    };
    photo.src = story.i;
    setTimeout(resolve, GIVE_UP, false);
  });
}
export const hasPicture = (story) => Boolean(safeUrl(story.i)) && !prefs.lite && !refuses(new URL(story.i).host);

function saveButton(story) {
  return iconButton("saved", t("save"), () => {
    const on = toggleSaved(story);
    if (on) learn(story, 2);
    for (const other of document.querySelectorAll(`[data-save="${story.id}"]`)) other.setAttribute("aria-pressed", on);
  }, { "data-save": story.id, "aria-pressed": String(isSaved(story.id)) });
}

const glide = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
const outside = { target: "_blank", rel: "noopener noreferrer" };

const UNSPACED = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]/u;

/** Text followed by a small icon that never wraps onto a line of its own. */
function withIcon(text, name) {
  const space = text.lastIndexOf(" ");
  const at = space > 0 && text.length - space < 20 && !UNSPACED.test(text.slice(space)) ? space + 1 : Math.max(0, text.length - 2);
  return [text.slice(0, at), h("span.end", null, text.slice(at), icon(name, name === "out" ? "flip" : ""))];
}

/** A translated story gives its outlet's name in Latin script, if it has one. */
const outletOf = (story) => story.a || story.s;
const byline = (story) => [h("bdi", null, outletOf(story)), h("span", { "data-time": story.p }, timeAgo(story.p))];

/**
 * Closed, a card is a photo and a take. The mark after it says what a tap does:
 * a plus opens the points, an arrow goes to the source when there are none.
 * `open` keeps it open for good; `opened` only starts it that way.
 */
export function storyCard(story, { eager = false, open = false, opened = false, inRow = false, photo = true } = {}) {
  const { take, points } = briefOf(story);
  const text = { lang: story.l, dir: "auto" };
  const foreign = (story.o || story.l || "").split("-")[0] !== prefs.lang;
  const source = { href: safeUrl(story.u), ...outside, onclick: () => (markSeen(story), learn(story, 2)) };

  const details = (points.length > 0 || open) && h(
    "div.points",
    { id: `p-${story.id}` },
    h(
      "div.points-in",
      null,
      points.length > 0 && h("ul", text, points.map((p) => h("li", null, p))),
      h(
        "div.foot",
        null,
        h("a", source, withIcon(t("readAt", { source: outletOf(story) }), "out")),
        hasShareImage(story) &&
          iconButton("picture", t("sharePicture"), () => shareImage(story, outletOf(story), { take, points }), {
            onpointerdown: () => prepareImage(story, outletOf(story), { take, points }).catch(() => {}),
          })
      ),
      foreign &&
        h("p.also", null, h("a", { href: `https://translate.google.com/translate?sl=auto&tl=${prefs.lang === "zh" ? "zh-CN" : prefs.lang}&u=${encodeURIComponent(story.u)}`, ...outside }, t("translate", { language: languageName(prefs.lang) }))),
      story.m?.length > 0 &&
        h("p.also", null, `${t("alsoCovered")} `, story.m.slice(0, 3).flatMap((m, i) => [i ? ", " : "", h("a", { href: safeUrl(m.u), ...outside, dir: "auto" }, outletOf(m))])),
      h("p.also", null, story.b && `${t("aiSummary")} · `, h("a", { href: report(story, take), ...outside }, t("reportMistake")))
    )
  );
  const toggle = details
    ? h("button.take-btn", { type: "button", "aria-controls": details.id, "aria-expanded": "false" }, withIcon(take, "more"))
    : h("a.take-btn", source, withIcon(take, "out"));

  const card = h(
    "article.story",
    null,
    photo && picture(story, eager, inRow),
    h("p.meta", null, byline(story), iconButton("share", t("share"), () => shareStory(story, take), { class: "icon-btn send" }), saveButton(story)),
    h("h2.take", text, toggle),
    details
  );
  const set = (on) => {
    card.classList.toggle("open", on);
    toggle.setAttribute("aria-expanded", on);
    /* Closing must not leave the keyboard nowhere. */
    if (!on && details.contains(document.activeElement)) toggle.focus({ preventScroll: true });
    details.inert = !on;
  };
  /** Closing shortens the page, which can leave the reader in a later story: stay with this one. */
  const close = () => {
    set(false);
    const slide = card.closest(".slide");
    if (!slide) return;
    const stay = () => slide.scrollIntoView({ behavior: glide() });
    /* Without motion the page has to settle first. */
    glide() === "smooth" ? stay() : requestAnimationFrame(() => requestAnimationFrame(stay));
  };
  const show = () => {
    set(true);
    markSeen(story);
    learn(story, 1);
  };
  if (details) {
    if (open) set(true);
    else if (opened) show();
    else details.inert = true;
    card.addEventListener("story-close", () => set(false));
    /* Tabbing on to the next story uncovers it. */
    if (inRow) card.addEventListener("focusout", (e) => {
      const to = e.relatedTarget?.closest(".story");
      if (to && to !== card) set(false);
    });
  }

  /*
   * The whole card is the target, open or closed, but for its links and the
   * space around them. A drag that scrolls never arrives as a click; the second
   * half of a double tap does, and so does a tap that only lets go of a selection.
   */
  let selecting = false;
  card.addEventListener("pointerdown", () => (selecting = Boolean(String(getSelection()))), { passive: true });
  card.addEventListener("click", (e) => {
    const letGo = selecting && e.detail > 0;
    selecting = false;
    if (e.target.closest("a, .icon-btn, .foot, .also") || e.detail > 1 || letGo || String(getSelection())) return;
    if (!details) return toggle.click();
    if (open) return;
    if (inRow) closeOpen(card);
    if (card.classList.contains("open")) return close();
    show();
    countEvent("story-opened");
    interested();
    if (inRow) details.scrollIntoView({ block: "nearest", behavior: glide() });
    /* The story peeking in from below comes up to where it can be read. */
    else card.closest(".slide")?.scrollIntoView({ behavior: glide() });
  });
  return card;
}

/** Closes the story open in a row, if any. */
export function closeOpen(except) {
  const open = [...document.querySelectorAll(".cell .story.open")].filter((c) => c !== except);
  for (const card of open) card.dispatchEvent(new Event("story-close"));
  return open.length > 0;
}
document.addEventListener("click", (e) => !e.target.closest(".story.open, dialog") && closeOpen(e.target.closest(".story")));

/** One story on its own, already open: from Saved and from search. */
function openStory(story) {
  markSeen(story);
  countEvent("story-opened");
  openDialog("sheet", briefOf(story).take, (close) => [
    h("div.sheet-top", null, iconButton("close", t("close"), close)),
    h("div.sheet-in", null, storyCard(story, { eager: true, open: true })),
  ]);
}

/** Compact row used in lists. */
export const storyRow = (story) =>
  h(
    "button.story-row",
    { type: "button", onclick: () => openStory(story) },
    h("span.row-text", null, h("span.meta", null, byline(story)), h("b", { lang: story.l, dir: "auto" }, withIcon(briefOf(story).take, "more"))),
    safeUrl(story.i) && !prefs.lite && h("img", { src: story.i, alt: "", loading: "lazy", decoding: "async", referrerpolicy: "no-referrer", onerror: (e) => e.target.remove() })
  );
