import { countEvent } from "./count.js";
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

/** Only the link: its preview has the headline, and any words beside it would say the same again. */
export async function share(url) {
  if (!navigator.share || mouse.matches) return copyLink(url);
  try {
    await navigator.share({ url });
    countEvent("shared");
  } catch (err) {
    if (!fine(err)) await copyLink(url);
  }
}

/* A story with a brief has a page of its own, kept for a week. */
const KEPT = 6 * 24 * 3_600_000;
const pageOf = (story) => (story.b && Date.now() - story.p < KEPT ? new URL(`s/${story.id}${story.o ? "-en" : ""}.html`, location.href).href : "");
const linkTo = (story) => pageOf(story) || story.u;

const RTL = /^(ar|ckb|dv|fa|he|ps|sd|ur)\b/;
const sendsFiles = () => Boolean(navigator.canShare?.({ files: [new File([""], "a.jpg", { type: "image/jpeg" })] }));

/** The story's photo, if its publisher allows other sites to draw it, and if it comes soon. */
const photoOf = (story) =>
  new Promise((resolve) => {
    if (!/^https:/.test(story.i) || prefs.lite) return resolve(null);
    const img = new Image();
    setTimeout(resolve, 1200, null);
    img.onload = () => resolve(img.naturalWidth >= 480 && img.naturalHeight >= 240 ? img : null);
    img.onerror = () => resolve(null);
    img.crossOrigin = "anonymous";
    img.referrerPolicy = "no-referrer";
    img.src = story.i;
  });

let ready = {}; // the last picture made, and the story it is of
function picture(story, outlet, { take, points }) {
  if (ready.story === story) return ready.file;
  const type = mouse.matches ? "image/png" : "image/jpeg"; // the only one a clipboard takes, and the light one
  const date = new Intl.DateTimeFormat(prefs.lang, { day: "numeric", month: "long" }).format(story.p);
  const file = Promise.all([import("./card.js"), photoOf(story)])
    .then(([{ drawCard }, photo]) =>
      drawCard({
        take,
        points,
        outlet,
        photo,
        credit: (name) => `${t("source", { source: name })} · ${date}`,
        lang: story.l,
        dir: RTL.test(story.l) ? "rtl" : "ltr",
        labels: { brand: "No Fuss News", site: location.host },
      })
    )
    .then((canvas) => new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(new File([blob], type === "image/png" ? "no-fuss-news.png" : "no-fuss-news.jpg", { type })) : reject(new Error())), type, 0.92)));
  ready = { story, file };
  file.catch(() => (ready = {}));
  return file;
}

/* Only a story with a brief gets a picture: the words of the rest are their publishers'. */
const picturable = (story) => Boolean(story.b && (mouse.matches ? window.ClipboardItem && navigator.clipboard?.write : sendsFiles()));

/** For when a finger lands on the button: browsers allow sharing only for a moment after a tap. */
export const prepareShare = (story, outlet, brief) => picturable(story) && picture(story, outlet, brief).catch(() => {});

/** The story as a picture together with its link, or the link alone where a picture cannot go. */
export async function shareStory(story, outlet, brief) {
  const url = linkTo(story);
  if (!picturable(story)) return share(url);
  const making = picture(story, outlet, brief);
  if (mouse.matches) {
    try {
      /* Given the promise, not the picture: Safari wants to be asked at once. */
      await navigator.clipboard.write([new ClipboardItem({ "image/png": making, "text/plain": new Blob([url], { type: "text/plain" }) })]);
    } catch {
      return copyLink(url);
    }
    toast(t("pictureCopied"));
    return countEvent("shared");
  }
  try {
    /* The link goes as text: with `url`, WhatsApp on an iPhone keeps the link and drops the picture. */
    await navigator.share({ files: [await making], text: url });
    countEvent("shared");
  } catch (err) {
    if (err.name === "NotAllowedError") toast(t("pictureReady"));
    else if (!fine(err)) await share(url);
  }
}

const ISSUES = "https://github.com/nofussnews/nofussnews.github.io/issues/new";
/** Where to report a mistake, in a story if one is given. */
export const report = (story, take) => (story ? `${ISSUES}?${new URLSearchParams({ title: take, body: story.u })}` : ISSUES);

export const shareApp = () => share(new URL("./", location.href).href);
