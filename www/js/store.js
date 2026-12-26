/* Preferences (localStorage, needed synchronously) and larger data (IndexedDB). */

const DEFAULTS = {
  home: "", // the reader's own country
  place: "", // what is showing now
  lang: "",
  editions: {}, // place -> chosen story languages
  recent: [],
  muted: [],
  theme: "auto",
  size: "m",
  lite: false,
  install: {}, // what the reader made of the offer to install
};

function load() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem("nofuss")) };
  } catch {
    return { ...DEFAULTS };
  }
}

export const prefs = load();

export function setPref(key, value) {
  prefs[key] = value;
  try {
    localStorage.setItem("nofuss", JSON.stringify(prefs));
  } catch {
    /* Storage blocked: the choice lasts for this visit only. */
  }
}

/* --- Key-value store over IndexedDB, falling back to memory --- */

const memory = new Map();
const database = new Promise((resolve) => {
  try {
    const request = indexedDB.open("nofuss", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("kv");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    setTimeout(resolve, 2000, null); // a browser that never answers must not keep the news waiting
  } catch {
    resolve(null);
  }
});

async function run(mode, action) {
  const db = await database;
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const request = action(db.transaction("kv", mode).objectStore("kv"));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

export async function get(key) {
  return (await run("readonly", (s) => s.get(key))) ?? memory.get(key);
}
export function set(key, value) {
  memory.set(key, value);
  return run("readwrite", (s) => s.put(value, key));
}

/** Changes a value in one step, so two open tabs do not undo each other's work. */
async function change(key, edit) {
  const db = await database;
  const value = db && await new Promise((resolve) => {
    try {
      const store = db.transaction("kv", "readwrite").objectStore("kv");
      const request = store.get(key);
      request.onsuccess = () => {
        const next = edit(request.result);
        store.put(next, key);
        resolve(next);
      };
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  const next = value || edit(memory.get(key));
  memory.set(key, next);
  return next;
}

/* --- Reading history and saved stories --- */

const DAY = 86_400_000;

let seen = new Map();
let seenTakes = []; // recent briefs, to recognise the same event told again
export let saved = [];

/** The words of a text, cut short so inflections match. */
export const wordsOf = (text) => {
  const s = text.toLowerCase().normalize("NFKC");
  const words = s.split(/[^\p{L}\p{N}\p{M}]+/u).filter((w) => w.length > 2);
  /* Scripts without spaces give one long run: compare pairs of characters instead. */
  if (words.length > 3) return new Set(words.map((w) => w.slice(0, 6)));
  const chars = [...s.replace(/[^\p{L}\p{N}\p{M}]+/gu, "")];
  return new Set(chars.slice(1).map((c, i) => chars[i] + c));
};
const idsOf = (story) => [story.id, ...(story.m || []).map((m) => m.id)].filter(Boolean);
const takeOf = (story) => story.b?.q || story.t;
const cache = new WeakMap();
const storyWords = (story) => {
  if (!cache.has(story)) cache.set(story, wordsOf(takeOf(story)));
  return cache.get(story);
};
const shared = (a, b) => {
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n;
};
/** Two takes that say much the same thing. */
const same = (a, b) => {
  const n = shared(a, b);
  return n >= 4 && n / (a.size + b.size - n) > 0.35;
};
const UNSPACED = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]/u;
const long = (words) => new Set([...words].filter((w) => w.length > 5 || UNSPACED.test(w)));
/** Both give figures, and none is the same: a toll has risen, a score has changed. */
const figures = (text) => new Set(text.match(/\p{Nd}+(?:[.,]\p{Nd}+)*/gu));
const movedOn = (a, b) => a.size > 0 && b.size > 0 && ![...a].some((n) => b.has(n));

export async function loadLibrary() {
  const [s, k, v] = await Promise.all([get("seen"), get("seenTakes"), get("saved")]);
  const cutoff = Date.now() - 10 * DAY;
  seen = new Map((s || []).filter(([, at]) => at > cutoff));
  seenTakes = (k || []).filter(Array.isArray).map(([text, at]) => ({ text, at, words: wordsOf(text) }));
  for (const story of leftBehind()) markSeen(story);
  saved = v || [];
}

/**
 * Seen means the event, not the article: any outlet's version, or a take that
 * says the same. Half a day on, a new report is a new development.
 */
const NEWS_AGAIN = 12 * 3_600_000;
export const isSeen = (story) =>
  seen.has(story.id) ||
  (story.m || []).some(({ id }) => story.p < seen.get(id) + NEWS_AGAIN) ||
  seenTakes.some((past) => story.p < past.at + NEWS_AGAIN && same(storyWords(story), past.words) && !movedOn(figures(takeOf(story)), figures(past.text)));

/** Whether a story repeats one of these, which are lined up but not seen yet. */
export const isRepeat = (story, others) => others.some((other) => same(storyWords(story), storyWords(other)));

/** Whether a story is about the same people and places as something recent. */
export function isFamiliar(story, others) {
  const words = long(storyWords(story));
  return others.some((other) => shared(words, storyWords(other)) >= 3) || seenTakes.slice(0, 40).some((past) => shared(words, past.words) >= 3);
}

/* A page being closed has no time for IndexedDB, so the last stories read go through localStorage. */
const LEFT = "nofuss-left";
function leftBehind() {
  try {
    return JSON.parse(localStorage.getItem(LEFT)) || [];
  } catch {
    return [];
  } finally {
    try {
      localStorage.removeItem(LEFT);
    } catch {
      /* Storage blocked. */
    }
  }
}
export function markLeft(stories) {
  for (const story of stories) markSeen(story);
  try {
    localStorage.setItem(LEFT, JSON.stringify(stories.map((s) => ({ id: s.id, m: s.m?.map(({ id }) => ({ id })), t: takeOf(s) }))));
  } catch {
    /* Storage blocked. */
  }
}

export function markSeen(story) {
  if (seen.has(story.id)) return;
  for (const id of idsOf(story)) seen.set(id, Date.now());
  const text = takeOf(story);
  const at = Date.now();
  seenTakes = [{ text, at, words: wordsOf(text) }, ...seenTakes].slice(0, 200);
  const ids = idsOf(story).map((id) => [id, at]);
  change("seen", (old = []) => [...new Map([...old.filter(([, then]) => then > at - 10 * DAY), ...ids])]);
  change("seenTakes", (old = []) => [[text, at], ...old.filter(Array.isArray)].slice(0, 200));
}

export async function clearHistory() {
  seen = new Map();
  seenTakes = [];
  await Promise.all([set("seen", []), set("seenTakes", [])]);
}

export const isSaved = (id) => saved.some((s) => s.id === id);

export function toggleSaved(story) {
  const had = isSaved(story.id);
  const edit = (list = []) => [...(had ? [] : [story]), ...list.filter((s) => s.id !== story.id)];
  saved = edit(saved);
  change("saved", edit).then((list) => (saved = list));
  return !had;
}
