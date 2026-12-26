/* Entry point: start-up, navigation between views, and app-wide events. */
import { countVisits } from "./count.js";
import { detectPlace, languagesOf, loadIndex } from "./data.js";
import { h, icon, iconButton } from "./dom.js";
import { address, load, mountFeed, oneAtATime, readAddress, resetFeed, rows, searching, toggleSearch, unmountFeed, waitingPage } from "./feed.js";
import { initLanguage, t } from "./i18n.js";
import { installButton } from "./install.js";
import { mountPlaces } from "./places.js";
import { applyAppearance, mountYou } from "./you.js";
import { loadLibrary, prefs, saved, setPref } from "./store.js";
import { loadProfile } from "./profile.js";
import { storyRow } from "./story.js";

const NAME = "No Fuss News";
/* Countries is reached from the filters, so it has no button of its own. */
const VIEWS = ["today", "saved", "you", "world"];
const head = document.getElementById("head");
const main = document.getElementById("main");
let mounted = "";
const mark = h("img", { src: "icons/mark.svg", alt: "", width: 22, height: 22 }); // one image, so it never blinks

const route = () => (VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "today");

function drawHead() {
  const view = route();
  const link = (name) => h("a.icon-btn", { href: `#${name}`, "aria-label": t(name), title: t(name), "aria-current": name === view && "page" }, icon(name));
  const parts = [
    view === "today"
      ? h("a.brand", { href: "#today" }, mark, h("span.name", { role: "heading", "aria-level": 1, "aria-label": NAME, dir: "ltr" }, h("span", null, "No Fuss"), h("span", null, "News")))
      : h("a.brand.back", { href: "#today", "aria-label": t("today") }, icon("back", "flip"), h("span", { role: "heading", "aria-level": 1 }, t(view === "world" ? "country" : view))),
    view === "today" && !searching() && installButton(),
    view === "today" && (searching() ? iconButton("close", t("close"), toggleSearch) : iconButton("search", t("search"), toggleSearch)),
    link("saved"),
    link("you"),
  ];
  head.replaceChildren(...parts.filter(Boolean));
  document.title = view === "today" ? NAME : t(view === "world" ? "country" : view);
}

let savedRows = null;

/** A list on a phone, the same cards as the front page on anything wider. */
function mountSaved() {
  savedRows?.stop();
  savedRows = null;
  if (oneAtATime.matches || !saved.length) {
    main.replaceChildren(h("div.scroller.view.narrow", null, saved.length ? h("div.rows", null, saved.map(storyRow)) : h("p.fine", null, t("savedEmpty"))));
    return;
  }
  const scroller = h("div.scroller");
  const queue = [...saved];
  savedRows = rows(scroller, () => queue.shift(), () => {}, { keep: true });
  main.replaceChildren(scroller);
  savedRows.more();
}

function render({ focus = false } = {}) {
  const view = route();
  if (mounted === "today") unmountFeed();
  mounted = view;
  drawHead();
  ({ today: mountFeed, world: mountPlaces, saved: mountSaved, you: mountYou })[view](main);
  if (focus) main.focus();
}

/* Not hashchange: it stays silent when the filters differ as well. */
window.addEventListener("popstate", () => {
  if (!mounted) return;
  const changed = route() === "today" && readAddress();
  if (changed || route() !== mounted) render({ focus: route() !== mounted });
});
head.addEventListener("click", (e) => {
  /* The name takes you back to the top. */
  const link = e.target.closest("a");
  if (link?.hash.slice(1) === mounted) {
    e.preventDefault();
    main.querySelector(".scroller")?.scrollTo({ top: 0, behavior: "smooth" });
    /* Already at the top, it brings in the latest. */
    if (mounted === "today") load({ force: !main.querySelector(".scroller")?.scrollTop });
  }
});
document.addEventListener("edition-change", (e) => {
  resetFeed();
  if (e.detail?.stay) return history.replaceState(history.state, "", address());
  if (route() !== "today") history.pushState(null, "", address("#today"));
  render({ focus: true });
});
document.addEventListener("search-change", () => {
  drawHead();
  head.querySelector("button:not(.offer)").focus({ preventScroll: true, focusVisible: false });
});
/* Which stories suit the reader depends on their language too. */
document.addEventListener("language-change", () => {
  resetFeed();
  render({ focus: true });
});
/* A card stays until the reader leaves, so a slip can be undone. The list on a phone catches up once the story closes. */
window.addEventListener("popstate", () => setTimeout(() => {
  const list = main.querySelector(".rows");
  if (mounted !== "saved" || !list || list.children.length === saved.length) return;
  const top = main.firstElementChild.scrollTop;
  mountSaved();
  main.firstElementChild.scrollTop = top;
}));
oneAtATime.addEventListener("change", () => mounted === "saved" && mountSaved());
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyAppearance);

async function start() {
  countVisits("/");
  /* Asked for at once, so it arrives while the rest is read from the device. */
  const index = loadIndex();
  index.catch(() => {});
  await Promise.all([initLanguage(), loadLibrary(), loadProfile()]);
  applyAppearance();
  drawHead();
  if (route() === "today") main.replaceChildren(...waitingPage());
  try {
    await index;
  } catch {
    main.replaceChildren(h("div.done", null, h("p", null, t("loadError")), h("button.btn", { type: "button", onclick: () => location.reload() }, t("retry"))));
    return;
  }
  /* First visit: no questions, just the news from where the reader seems to be. */
  if (!prefs.home) setPref("home", detectPlace());
  if (!prefs.place) setPref("place", prefs.home);
  /* A country can be dropped when all its feeds stop. */
  if (!languagesOf(prefs.home).length) setPref("home", prefs.place);
  /* Links can name what to show: ?place=ke&topic=sports */
  readAddress(prefs);
  if (!languagesOf(prefs.place).length) setPref("place", "world");
  render();

  if ("serviceWorker" in navigator) {
    /* Keeping the app for next time waits until the stories are in. */
    setTimeout(() => navigator.serviceWorker.register("sw.js").catch(() => {}), 5000);
  }
}
start();
