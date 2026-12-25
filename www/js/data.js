/*
 * Reading the published data: index.json plus one file per place and language.
 * Everything is served from the device first, then refreshed in the background.
 */
import { get, prefs, set } from "./store.js";

export let index = { places: {} };

async function fetchJson(name) {
  /* no-cache still uses the browser cache, after asking the server if it changed. */
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15000);
  const res = await fetch(`data/${name}`, { cache: "no-cache", signal: abort.signal }).finally(() => clearTimeout(timer));
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  const data = await res.json();
  set(name, data);
  return data;
}

export async function loadIndex() {
  const cached = await get("index.json");
  const fresh = fetchJson("index.json").then((data) => (index = data));
  if (!cached) return fresh;
  index = cached;
  fresh.catch(() => {});
  return index;
}

export const placeCodes = () => Object.keys(index.places);
/** Languages with stories for a place, largest edition first. */
export const languagesOf = (place) =>
  Object.entries(index.places[place] || {})
    .sort((a, b) => b[1] - a[1])
    .map(([lang]) => lang);

const base = (lang) => lang.split("-")[0];

const FEW = 20; // stories; fewer do not make a front page

/**
 * The reader's choice for this place, else their own language, else the largest
 * edition. A handful of stories in their language is joined by the largest.
 */
export function editionsFor(place) {
  const available = languagesOf(place);
  const chosen = (prefs.editions[place] || []).filter((l) => available.includes(l));
  if (chosen.length) return chosen;
  const own = available.find((l) => l === prefs.lang) || available.find((l) => base(l) === base(prefs.lang));
  if (!own) return available.slice(0, 1);
  return index.places[place][own] < FEW ? [...new Set([own, available[0]])] : [own];
}

/** Names of the outlets a place is read from. Fetched only when asked for. */
export async function outletsOf(place) {
  const all = await fetchJson("outlets.json").catch(() => get("outlets.json"));
  return [...(all?.[place] || [])].sort((a, b) => a.localeCompare(b));
}

/** Interleave editions so no language is buried under another. */
function combine(files, langs) {
  const lists = files.map((f, i) => (f?.stories || []).map((s) => ({ ...s, l: langs[i] })));
  const out = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (l[i]) out.push(l[i]);
  return out;
}

export async function cachedStories(place) {
  const langs = editionsFor(place);
  const files = await Promise.all(langs.map((l) => get(`${place}.${l}.json`)));
  return Object.assign(combine(files, langs), { built: Math.min(...files.map((f) => f?.built || 0)) });
}

export async function freshStories(place) {
  const langs = editionsFor(place);
  const results = await Promise.allSettled(langs.map((l) => fetchJson(`${place}.${l}.json`)));
  if (results.every((r) => r.status === "rejected")) throw results[0]?.reason || new Error("no editions");
  const files = await Promise.all(results.map((r, i) => r.value || get(`${place}.${langs[i]}.json`)));
  return combine(files, langs);
}

/** One story of one edition, which need not be among those the reader has chosen. */
export async function storyIn(place, lang, id) {
  if (!languagesOf(place).includes(lang)) return undefined;
  const story = (await fetchJson(`${place}.${lang}.json`)).stories.find((s) => s.id === id);
  return story && { ...story, l: lang };
}

/** Mute filter. A muted lead gives way to another outlet covering the same story. */
export function withoutMuted(stories) {
  if (!prefs.muted.length) return stories;
  const muted = new Set(prefs.muted);
  return stories.flatMap((story) => {
    const m = story.m?.filter((x) => !muted.has(x.s));
    if (!muted.has(story.s)) return [{ ...story, m }];
    if (!m?.length) return [];
    const [next, ...rest] = m;
    /* Nothing of the muted outlet may appear under another's name. */
    return [{ l: story.l, p: story.p, c: story.c, d: "", ...next, m: rest }];
  });
}

/* Zones that were renamed. Devices and browsers disagree on which name is current. */
const RENAMED = { "Asia/Calcutta": "Asia/Kolkata", "Asia/Katmandu": "Asia/Kathmandu", "Asia/Saigon": "Asia/Ho_Chi_Minh", "Asia/Rangoon": "Asia/Yangon", "Europe/Kiev": "Europe/Kyiv", "America/Buenos_Aires": "America/Argentina/Buenos_Aires", "Atlantic/Faeroe": "Atlantic/Faroe", "Africa/Asmera": "Africa/Asmara" };
const current = (zone) => RENAMED[zone] || zone;

/** Best guess at where the reader is, from their time zone and then their locale. */
export function detectPlace() {
  const codes = placeCodes().filter((c) => c !== "world");
  try {
    const zone = current(Intl.DateTimeFormat().resolvedOptions().timeZone);
    /* Reading every country's zones is slow on a phone: try the countries of the reader's languages first. */
    const likely = (navigator.languages || []).map((tag) => tag.split("-").pop().toLowerCase()).filter((code) => codes.includes(code));
    const find = (same) => [...likely, ...codes].find((code) => {
      const locale = new Intl.Locale(`und-${code}`);
      return (locale.getTimeZones?.() || locale.timeZones || []).some(same);
    });
    const region = find((z) => current(z) === zone) || find((z) => current(new Intl.DateTimeFormat("en", { timeZone: z }).resolvedOptions().timeZone) === zone);
    if (region) return region;
  } catch {
    /* Older engine: fall through to the locale. */
  }
  for (const tag of navigator.languages || []) {
    const region = tag.split("-").pop().toLowerCase();
    if (tag.includes("-") && codes.includes(region)) return region;
  }
  return "world";
}
