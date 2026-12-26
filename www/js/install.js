/*
 * Getting the site as an app. Nothing here ever opens by itself: there is a
 * button in the header until it has been used, or passed over for some days,
 * and a row in Settings for as long as there is something to get.
 */
import { countEvent } from "./count.js";
import { installWay } from "./device.js";
import { h, icon, iconButton, openDialog, toast } from "./dom.js";
import { t } from "./i18n.js";
import { prefs, saved, setPref } from "./store.js";

const ENOUGH = 5; // days of reading without a tap before the button goes
/* What to tap, in pictures. No page can do this for the reader, or open the menu that does. */
const STEPS = {
  ios26: [["dots", "stepMore"], ["share", "share"], ["add", "stepHome"]],
  ios: [["share", "share"], ["add", "stepHome"]],
  safari: [["compass", "stepSafari"], ["share", "share"], ["add", "stepHome"]],
  menu: [["menu", "stepMenu"], ["add", "stepHome"]],
  dock: [["share", "share"], ["dock", "stepDock"]],
  taskbar: [["install", "stepBar"], ["dock", "stepTaskbar"]],
  "in-app": [["dots", "stepMore"], ["compass", "stepBrowser"]],
};
const asApp = navigator.standalone === true || matchMedia("(display-mode: standalone), (display-mode: minimal-ui)").matches;
const today = new Date().toDateString();
let prompt = null; // the browser's own offer: good for one use

const note = (change) => setPref("install", { ...prefs.install, ...change });
const way = () => installWay({ ua: navigator.userAgent, touch: navigator.maxTouchPoints, brave: Boolean(navigator.brave), asApp, prompt: Boolean(prompt), installed: prefs.install.installed });

if (prefs.install.last !== today) note({ last: today, days: (prefs.install.days || 0) + 1 });
if (asApp) countEvent("opened-as-app");

const button = h("button.offer", { type: "button", onclick: install }, h("span", null, icon("install"), h("b")));
const row = h("button.row", { type: "button", onclick: install }, h("span.label"), icon("install"));

function refresh() {
  const { days, used, installed } = prefs.install;
  const now = way();
  row.hidden = !now;
  /* Stays for the rest of the day it is used, for a second look at the steps. */
  button.hidden = !now || (installed && now !== "prompt") || (used ? used !== today : days > ENOUGH);
  row.firstChild.textContent = t("getApp");
  button.querySelector("b").textContent = t("app");
  button.classList.toggle("long", t("app").length > 6); // no room for it on the smallest phones
  button.title = t("getApp");
  button.setAttribute("aria-label", t("getApp"));
}

/** Both are always in place, and show themselves when they have something to offer. */
export const installButton = () => (refresh(), button);
export const installRow = () => (refresh(), row);

async function install() {
  const how = way();
  note({ used: today });
  if (how !== "prompt") return showSteps(how);
  const offer = prompt;
  prompt = null;
  try {
    offer.prompt();
    await offer.userChoice;
  } catch {
    /* Already used or withdrawn. */
  }
  refresh();
}

const own = () => new URL("./", location.href).href;
async function copy() {
  try {
    await navigator.clipboard.writeText(own());
    toast(t("copied"));
  } catch {
    toast(own());
  }
}

function showSteps(how) {
  const elsewhere = how === "safari" || how === "in-app";
  openDialog("sheet get", t("getApp"), (close) => [
    h("div.sheet-top", null,
      h("img", { src: "icons/icon-180.png", alt: "", width: 48, height: 48 }),
      h("h2.sheet-title", { tabindex: "-1", autofocus: true }, t("getApp")),
      iconButton("close", t("close"), close)
    ),
    h("div.sheet-in", null,
      h("ol.path", { role: "list" }, STEPS[how].map(([name, key]) => h("li", null, h("span.tile", null, icon(name)), h("span", null, t(key))))),
      /* Apple does not document this kind of link, so copying stays beside it. */
      how === "safari" && h("a.btn", { href: `x-safari-${own()}` }, t("stepSafari")),
      elsewhere && h(how === "safari" ? "button.quiet" : "button.btn", { type: "button", onclick: copy }, t("copyLink")),
      how.startsWith("ios") && h("p.fine", null, t("stepHidden")),
      saved.length > 0 && !elsewhere && how !== "menu" && h("p.fine", null, t("installSaved"))
    ),
  ]);
}

window.addEventListener("beforeinstallprompt", (e) => {
  /* Keeps the browser's own banner away. */
  e.preventDefault();
  prompt = e;
  refresh();
});
window.addEventListener("appinstalled", () => {
  prompt = null;
  note({ installed: true });
  countEvent("installed");
  refresh();
});
