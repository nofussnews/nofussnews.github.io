import { countEvent } from "./count.js";
import { toast } from "./dom.js";
import { t } from "./i18n.js";

export async function share({ title, text, url }) {
  try {
    if (navigator.share) await navigator.share({ title, ...(text && { text }), url });
    else {
      await navigator.clipboard.writeText(url);
      toast(t("copied"));
    }
    countEvent("shared");
  } catch {
    /* Dismissing the share sheet rejects too; there is nothing to report. */
  }
}

/* A story with a brief has a page of its own, kept for a week. */
const KEPT = 6 * 24 * 3_600_000;
export const shareStory = (story, take) =>
  story.b && Date.now() - story.p < KEPT
    ? share({ title: take, text: take, url: new URL(`s/${story.id}${story.o ? "-en" : ""}.html`, location.href).href })
    : share({ title: take, url: story.u });

const ISSUES = "https://github.com/nofussnews/nofussnews.github.io/issues/new";
/** Where to report a mistake, in a story if one is given. */
export const report = (story, take) => (story ? `${ISSUES}?${new URLSearchParams({ title: take, body: story.u })}` : ISSUES);

export const shareApp = () => share({ title: document.title, url: new URL("./", location.href).href });
