/* Choosing a country and the languages its stories come in. */
import { editionsFor, languagesOf, placeCodes } from "./data.js";
import { h, icon } from "./dom.js";
import { collator, flag, languageName, placeName, t } from "./i18n.js";
import { prefs, setPref } from "./store.js";

const changed = (detail) => document.dispatchEvent(new CustomEvent("edition-change", { detail }));

/** Switch between the places in the filters. */
export function showPlace(code) {
  setPref("place", code);
  changed();
}

function choosePlace(code) {
  if (code !== prefs.place) {
    setPref("recent", [prefs.place, ...prefs.recent.filter((c) => c !== prefs.place && c !== code)].filter(Boolean).slice(0, 6));
    setPref("place", code);
  }
  changed();
}

const placeButton = (code, onpick, languages) =>
  h(
    "button",
    { type: "button", onclick: () => onpick(code) },
    h("span.flag", { "aria-hidden": "true" }, flag(code)),
    h("span.name", null, placeName(code), languages && h("small", null, languagesOf(code).map(languageName).join(", ")))
  );

export function sortedPlaces() {
  const by = collator();
  return placeCodes().filter((c) => c !== "world").sort((a, b) => by.compare(placeName(a), placeName(b)));
}

const fold = (s) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

export function mountPlaces(main) {
  const all = sortedPlaces();
  const english = new Intl.DisplayNames(["en"], { type: "region" });
  const haystack = new Map(all.map((c) => [c, fold(`${placeName(c)} ${english.of(c.toUpperCase())} ${c} ${languagesOf(c).map(languageName).join(" ")}`)]));
  const results = h("div");
  const draw = (q) => {
    const words = fold(q.trim());
    if (words) {
      const hits = all.filter((c) => haystack.get(c).includes(words));
      results.replaceChildren(hits.length ? h("div.places", null, hits.map((c) => placeButton(c, choosePlace, true))) : h("p.fine", null, t("noResults")));
      return;
    }
    const here = h("span.label.here", null, h("span.flag", { "aria-hidden": "true" }, flag(prefs.place)), placeName(prefs.place));
    const quick = [...new Set([prefs.home, "world", ...prefs.recent])].filter((c) => c !== prefs.place && languagesOf(c).length);
    results.replaceChildren(
      h("div.group", null, languagesOf(prefs.place).length > 1 ? languageFold(here, prefs.place, () => changed({ stay: true })) : h("div.row", null, here)),
      h("div.places", null, quick.map((c) => placeButton(c, choosePlace))),
      h("h2.group-title", null, t("allCountries")),
      h("div.places", null, all.map((c) => placeButton(c, choosePlace)))
    );
  };
  draw("");
  main.replaceChildren(
    h("div.scroller.view", null, h("div", null, h("input.field", { type: "search", placeholder: t("searchCountries"), "aria-label": t("searchCountries"), oninput: (e) => draw(e.target.value) })), results)
  );
}

/** A place's story languages: which are on, and a switch for each. */
export function languageFold(label, place, onchange) {
  const names = () => editionsFor(place).map(languageName).join(", ");
  const value = h("span.value", null, names());
  return h("details", null, h("summary.row", null, label, value, icon("down")), languageRows(place, () => {
    value.textContent = names();
    onchange();
  }));
}

function languageRows(place, onchange) {
  const chosen = new Set(editionsFor(place));
  return languagesOf(place).map((lang) =>
    h(
      "label.row",
      null,
      h("span.label", { lang }, languageName(lang)),
      h("input.switch", {
        type: "checkbox",
        role: "switch",
        checked: chosen.has(lang),
        onchange: (e) => {
          e.target.checked ? chosen.add(lang) : chosen.delete(lang);
          /* There must always be something to read. */
          if (!chosen.size) {
            chosen.add(lang);
            e.target.checked = true;
            return;
          }
          setPref("editions", { ...prefs.editions, [place]: [...chosen] });
          onchange();
        },
      })
    )
  );
}
