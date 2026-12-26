/* How this browser lets a site be kept as an app. No browser says so itself, so its name has to do. */

/* Links opened inside these apps show in a browser of their own, which cannot install anything. */
const IN_APP = /\bFBA[NV]\b|FB_IAB|Instagram|Barcelona|musical_ly|Bytedance|TikTok|Twitter|Snapchat|Pinterest|LinkedInApp|Reddit|WhatsApp|\bLine\/|MicroMessenger|; wv\)/i;
export const inApp = (ua) => IN_APP.test(ua);

/**
 * "prompt": the browser offers its own window. "ios26", "ios", "menu", "dock"
 * and "taskbar": only the reader can do it, and those are the ways. "safari"
 * and "in-app": not from here. "": there is no way, or it runs as an app already.
 */
export function installWay({ ua, touch = 0, brave = false, asApp = false, prompt = false, installed = false }) {
  if (asApp) return "";
  if (prompt) return "prompt";
  /* An iPad says it is a Mac, but no Mac has a touch screen. */
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1);
  if (IN_APP.test(ua) || (ios && !/Safari\//.test(ua))) return "in-app";
  /* Brave cannot do it on an iPhone, and older ones say they are Safari. */
  if (ios && (brave || /Brave/.test(ua))) return "safari";
  /* From 26 on, Safari on an iPhone keeps Share behind a menu. It no longer says which iOS it is on. */
  if (/iPhone|iPod/.test(ua) && !/CriOS|FxiOS|EdgiOS|DuckDuckGo|Ddg|OPT\/|OPiOS/.test(ua) && /Version\/(\d+)/.exec(ua)?.[1] >= 26) return "ios26";
  if (ios) return "ios";
  if (/Android/.test(ua)) return installed ? "" : "menu";
  if (/Macintosh/.test(ua) && !/Chrom|Firefox|Edg/.test(ua) && /Version\/(\d+)/.exec(ua)?.[1] >= 17) return "dock";
  if (/Windows/.test(ua) && /Firefox\/(\d+)/.exec(ua)?.[1] >= 143) return "taskbar";
  return "";
}
