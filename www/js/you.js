/* Where a reader shapes their news. */
import { languagesOf, outletsOf } from "./data.js";
import { h, icon, toast } from "./dom.js";
import { UI_LANGUAGES, languageName, placeName, setLanguage, t } from "./i18n.js";
import { installRow } from "./install.js";
import { languageFold, sortedPlaces } from "./places.js";
import { forgetTaste } from "./profile.js";
import { report, shareApp } from "./share.js";
import { clearHistory, prefs, setPref } from "./store.js";

const editionChanged = () => document.dispatchEvent(new CustomEvent("edition-change", { detail: { stay: true } }));

const row = (label, control, tag = "label.row") => h(tag, null, h("span.label", null, label), control);

const group = (name, ...rows) => h("section.group", { "aria-label": name || null }, rows);

const toggle = (checked, onchange, props = {}) => h("input.switch", { type: "checkbox", role: "switch", checked, onchange: (e) => onchange(e.target.checked, e.target), ...props });

function segmented(name, label, options, onpick) {
  return h(
    "div.segmented",
    { role: "radiogroup", "aria-label": label },
    options.map(([value, text]) =>
      h("label", null, h("input", { type: "radio", name, value, checked: prefs[name] === value, onchange: () => { setPref(name, value); onpick(value); } }), h("span", { dir: "ltr" }, text))
    )
  );
}

const languageSelect = (onchange) =>
  h("select.select", { onchange: (e) => onchange(e.target.value) }, UI_LANGUAGES.map((l) => h("option", { value: l, selected: l === prefs.lang }, languageName(l))));

function homeSelect(onchange) {
  return h(
    "select.select",
    {
      onchange: (e) => {
        setPref("home", e.target.value);
        setPref("place", e.target.value);
        onchange?.();
      },
    },
    [...new Set([...(prefs.home === "world" ? ["world"] : []), ...sortedPlaces()])].map((c) => h("option", { value: c, selected: c === prefs.home }, placeName(c)))
  );
}

export function applyAppearance() {
  const root = document.documentElement;
  if (prefs.theme === "auto") delete root.dataset.theme;
  else root.dataset.theme = prefs.theme;
  root.dataset.size = prefs.size;
  const dark = getComputedStyle(root).colorScheme === "dark";
  document.querySelector('meta[name="theme-color"]').content = dark ? "#111111" : "#ffffff";
}

export function mountYou(main) {
  const redraw = () => mountYou(main);
  const muted = new Set(prefs.muted);
  const outletList = h("div");
  outletsOf(prefs.home).then((names) =>
    outletList.append(
      ...names.map((name) =>
        h("label.row", null, h("span.label", { dir: "auto" }, name), toggle(!muted.has(name), (on) => {
          on ? muted.delete(name) : muted.add(name);
          setPref("muted", [...muted]);
        }))
      )
    )
  );

  main.replaceChildren(
    h(
      "div.scroller.view.settings",
      null,
      group(
        t("news"),
        row(t("myCountry"), homeSelect(() => { editionChanged(); redraw(); })),
        languagesOf(prefs.home).length > 1 && languageFold(h("span.label", null, t("storyLanguages")), prefs.home, editionChanged),
        h("details", null, h("summary.row", null, h("span.label", null, t("outlets")), icon("down")), outletList)
      ),
      group(
        t("reading"),
        row(t("appLanguage"), languageSelect(async (lang) => { await setLanguage(lang); document.dispatchEvent(new CustomEvent("language-change")); })),
        row(t("theme"), segmented("theme", t("theme"), [["auto", t("auto")], ["light", t("light")], ["dark", t("dark")]], applyAppearance), "div.row"),
        row(t("textSize"), segmented("size", t("textSize"), [["s", "A−"], ["m", "A"], ["l", "A+"], ["xl", "A++"]], applyAppearance), "div.row"),
        row(t("hidePictures"), toggle(prefs.lite, (on) => setPref("lite", on)))
      ),
      group(
        "",
        installRow(),
        h("button.row", { type: "button", onclick: shareApp }, h("span.label", null, t("shareApp")), icon("share")),
        h("button.row", { type: "button", onclick: async () => { await Promise.all([clearHistory(), forgetTaste()]); editionChanged(); toast(t("cleared")); } }, h("span.label", null, t("clearHistory")))
      ),
      h("div.fine", null, h("p", null, t("privacy")), h("p", null, t("about")), h("p", null, h("a", { href: report(), target: "_blank", rel: "noopener noreferrer" }, t("report"))))
    )
  );
}
