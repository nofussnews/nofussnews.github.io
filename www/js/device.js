/* How this browser lets a site be kept as an app. No browser says so itself, so its name has to do. */

/* Links opened inside these apps show in a browser of their own, which cannot install anything. */
const IN_APP = /\bFBA[NV]\b|FB_IAB|Instagram|Barcelona|musical_ly|Bytedance|TikTok|Twitter|Snapchat|Pinterest|LinkedInApp|Reddit|WhatsApp|\bLine\/|MicroMessenger|; wv\)/i;
export const inApp = (ua) => IN_APP.test(ua);

/**
 * "prompt": the browser offers its own window. "ios", "menu", "dock" and
 * "taskbar": only the reader can do it, and those are the ways. "in-app": not
 * from here. "": there is no way, or it is running as an app already.
 */
export function installWay({ ua, touch = 0, asApp = false, prompt = false, installed = false }) {
  if (asApp) return "";
  if (prompt) return "prompt";
  /* An iPad says it is a Mac, but no Mac has a touch screen. */
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1);
  if (IN_APP.test(ua) || (ios && !/Safari\//.test(ua))) return "in-app";
  if (ios) return "ios";
  if (/Android/.test(ua)) return installed ? "" : "menu";
  if (/Macintosh/.test(ua) && !/Chrom|Firefox|Edg/.test(ua) && /Version\/(\d+)/.exec(ua)?.[1] >= 17) return "dock";
  if (/Windows/.test(ua) && /Firefox\/(\d+)/.exec(ua)?.[1] >= 143) return "taskbar";
  return "";
}
