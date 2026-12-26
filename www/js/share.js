import { countEvent } from "./count.js";
import { inApp } from "./device.js";
import { h, toast } from "./dom.js";
import { t } from "./i18n.js";
import { prefs } from "./store.js";

/* With a mouse, a link on the clipboard goes further than the system's own share menu. */
const mouse = matchMedia("(hover: hover) and (pointer: fine)");
/* Closing the share menu, or tapping twice, is no failure. */
const fine = (err) => err.name === "AbortError" || err.name === "InvalidStateError";

async function copyLink(url) {
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    /* Browsers inside other apps often only know the old way. */
    const field = h("textarea", { readonly: true, style: "position:fixed;opacity:0" });
    field.value = url;
    (document.querySelector("dialog[open]") || document.body).append(field);
    field.select();
    const copied = document.execCommand("copy");
    field.remove();
    if (!copied) return toast(t("shareFailed"));
  }
  toast(t("copied"));
  countEvent("shared");
}

export async function share({ title, text, url }) {
  if (!navigator.share || mouse.matches) return copyLink(url);
  try {
    await navigator.share({ title, ...(text && { text }), url });
    countEvent("shared");
  } catch (err) {
    if (!fine(err)) await copyLink(url);
  }
}

/* A story with a brief has a page of its own, kept for a week. */
const KEPT = 6 * 24 * 3_600_000;
const pageOf = (story) => (story.b && Date.now() - story.p < KEPT ? new URL(`s/${story.id}${story.o ? "-en" : ""}.html`, location.href).href : "");
export function shareStory(story, take) {
  const page = pageOf(story);
  return share({ title: take, ...(page && { text: take }), url: page || story.u });
}

/* --- As a picture --- */

const RTL = /^(ar|ckb|dv|fa|he|ps|sd|ur)\b/;
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const sendsFiles = () => Boolean(navigator.canShare?.({ files: [new File([""], "a.png", { type: "image/png" })] }));
/** Only our own words go in a picture. Browsers inside other apps can often neither send nor save one. */
export const hasShareImage = (story) => Boolean(story.b) && (sendsFiles() || !inApp(navigator.userAgent));

let ready = {}; // the last picture made, and whose it is
/** Starts on touch, not on release: browsers allow sharing only for a moment after a tap. */
export function prepareImage(story, outlet, { take, points }) {
  if (ready.id === story.id) return ready.file;
  const date = new Intl.DateTimeFormat(prefs.lang, { day: "numeric", month: "long" }).format(story.p);
  const file = import("./card.js")
    .then(({ drawCard }) =>
      drawCard({
        take,
        points,
        outlet,
        credit: (name) => `${t("source", { source: name })} · ${date}`,
        lang: story.l,
        dir: RTL.test(story.l) ? "rtl" : "ltr",
        labels: { brand: "No Fuss News", site: location.host, ai: t("aiSummary") },
      })
    )
    .then((canvas) => new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(new File([blob], "no-fuss-news.png", { type: "image/png" })) : reject(new Error())), "image/png")));
  ready = { id: story.id, file };
  file.catch(() => (ready = {}));
  return file;
}

function saveFile(file) {
  const url = URL.createObjectURL(file);
  h("a", { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  toast(t("pictureSaved"));
}

export async function shareImage(story, outlet, brief) {
  const making = prepareImage(story, outlet, brief);
  try {
    if (mouse.matches) {
      try {
        /* Given the promise, not the picture: Safari wants to be asked at once. */
        await navigator.clipboard.write([new ClipboardItem({ "image/png": making })]);
        toast(t("pictureCopied"));
      } catch {
        saveFile(await making);
      }
    } else if (sendsFiles()) {
      const file = await making;
      /* On an iPhone some apps drop the picture when words come with it. */
      await navigator.share({ files: [file], ...(!ios && { text: pageOf(story) || story.u }) });
    } else saveFile(await making);
    countEvent("shared-picture");
  } catch (err) {
    if (err.name === "NotAllowedError") toast(t("pictureReady"));
    else if (!fine(err)) toast(t("shareFailed"));
  }
}

const ISSUES = "https://github.com/nofussnews/nofussnews.github.io/issues/new";
/** Where to report a mistake, in a story if one is given. */
export const report = (story, take) => (story ? `${ISSUES}?${new URLSearchParams({ title: take, body: story.u })}` : ISSUES);

export const shareApp = () => share({ title: document.title, url: new URL("./", location.href).href });
