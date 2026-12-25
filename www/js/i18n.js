/* Interface language, and locale-aware names, dates and flags. */
import { prefs, setPref } from "./store.js";

export const UI_LANGUAGES = ["en", "es", "pt", "fr", "de", "it", "tr", "id", "ru", "ar", "ur", "hi", "bn", "zh", "ja", "ko"];

let strings = {};
let english = {};
let names;
let relative;

const matchUi = (tag) => UI_LANGUAGES.find((l) => l === String(tag).toLowerCase().split("-")[0]);

const load = (lang) => fetch(`i18n/${lang}.json`).then((r) => (r.ok ? r.json() : {}));

export async function setLanguage(lang) {
  lang = matchUi(lang) || "en";
  [english, strings] = await Promise.all([load("en"), lang === "en" ? {} : load(lang).catch(() => ({}))]);
  setPref("lang", lang);
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" || lang === "ur" ? "rtl" : "ltr";
  names = new Intl.DisplayNames([lang, "en"], { type: "region" });
  relative = new Intl.RelativeTimeFormat(lang, { numeric: "auto", style: "short" });
}

export const initLanguage = () =>
  setLanguage(prefs.lang || (navigator.languages || []).map(matchUi).find(Boolean) || "en");

export function t(key, vars) {
  const text = strings[key] ?? english[key] ?? key;
  return vars ? text.replace(/\{(\w+)\}/g, (_, name) => vars[name] ?? "") : text;
}

export const placeName = (code) => (code === "world" ? t("worldEdition") : names.of(code.toUpperCase()));

export const flag = (code) =>
  code === "world" ? "🌍" : String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0)));

/** A language's own name for itself, which is what someone looking for it recognises. */
export function languageName(lang) {
  try {
    const name = new Intl.DisplayNames([lang], { type: "language" }).of(lang);
    if (name !== lang) return name.charAt(0).toLocaleUpperCase(lang) + name.slice(1);
    return new Intl.DisplayNames([prefs.lang, "en"], { type: "language" }).of(lang);
  } catch {
    return lang;
  }
}

export function timeAgo(time) {
  const minutes = Math.round((time - Date.now()) / 60_000);
  if (minutes > -60) return relative.format(Math.min(0, minutes), "minute");
  if (minutes > -60 * 24) return relative.format(Math.round(minutes / 60), "hour");
  return relative.format(Math.round(minutes / 1440), "day");
}

export const collator = () => new Intl.Collator(prefs.lang);
