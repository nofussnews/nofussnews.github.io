/*
 * Keeping the site as an app, for quick opening. Nothing here ever opens by
 * itself: there is a row in Settings, and a button in the header for readers
 * who have shown some interest, until they have tapped it once.
 */
import { countEvent } from "./count.js";
import { installWay } from "./device.js";
import { h, icon, iconButton, openDialog, toast } from "./dom.js";
import { t } from "./i18n.js";
import { prefs, saved, setPref } from "./store.js";

const ENOUGH = 3; // stories opened on a first visit before the button shows
const asApp = navigator.standalone === true || matchMedia("(display-mode: standalone), (display-mode: minimal-ui)").matches;
const phone = /Android|iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent);
const today = new Date().toDateString();
let prompt = null; // the browser's own offer: good for one use

const note = (change) => setPref("install", { ...prefs.install, ...change });
const way = () => installWay({ ua: navigator.userAgent, touch: navigator.maxTouchPoints, asApp, prompt: Boolean(prompt), installed: prefs.install.installed });
const label = () => t(phone ? "addToHome" : "installHere");

if (!prefs.install.since) note({ since: today });
if (asApp) countEvent("opened-as-app");

const button = iconButton("install", "", install, { class: "icon-btn offer" });
const row = h("button.row", { type: "button", onclick: install }, h("span.label"), icon("install"));

function refresh() {
  const { since, opened = 0, tapped } = prefs.install;
  const now = way();
  row.hidden = !now;
  button.hidden = !now || now === "in-app" || tapped || (since === today && opened < ENOUGH);
  row.firstChild.textContent = label();
  button.title = label();
  button.setAttribute("aria-label", label());
}

/** Both are always in place, and show themselves when they have something to offer. */
export const installButton = () => (refresh(), button);
export const installRow = () => (refresh(), row);

/** The reader opened a story. */
export function interested() {
  const { opened = 0, tapped } = prefs.install;
  if (asApp || tapped || opened >= ENOUGH) return;
  note({ opened: opened + 1 });
  refresh();
}

async function install() {
  const how = way();
  if (how !== "prompt") {
    /* The button goes when the header is next drawn, so the keyboard has somewhere to come back to. */
    note({ tapped: true });
    return openDialog("sheet", label(), (close) => [
      h("div.sheet-top", null, h("h2.sheet-title", null, label()), iconButton("close", t("close"), close)),
      h("div.sheet-in", null, steps(how)),
    ]);
  }
  const offer = prompt;
  prompt = null;
  try {
    offer.prompt();
    await offer.userChoice;
  } catch {
    /* Already used or withdrawn. */
  }
  note({ tapped: true });
  refresh();
}

const own = () => new URL("./", location.href).href;
async function copy() {
  try {
    await navigator.clipboard.writeText(own());
    toast(t("copied"));
  } catch {
    /* Not allowed here: the address is on the screen. */
  }
}

function steps(how) {
  if (how === "in-app") return [h("p", null, t("installInApp")), h("p", { dir: "ltr" }, h("b", null, own())), h("button.btn", { type: "button", onclick: copy }, t("copyLink"))];
  if (how === "ios") {
    return [
      h("ol.steps", null, h("li", null, icon("share"), " ", t("installShare")), h("li", null, t("installAdd"))),
      h("p.fine", null, t("installSafari")),
      saved.length > 0 && h("p.fine", null, t("installSaved")),
    ];
  }
  return h("p", null, t({ menu: "installMenu", dock: "installDock", taskbar: "installTaskbar" }[how]));
}

window.addEventListener("beforeinstallprompt", (e) => {
  /* Keeps the browser's own banner away. */
  e.preventDefault();
  prompt = e;
  refresh();
});
window.addEventListener("appinstalled", () => {
  prompt = null;
  note({ installed: true, tapped: true });
  countEvent("installed");
  refresh();
});
