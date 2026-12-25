/*
 * What this reader cares about, learned and kept on the device only.
 *
 * Opening the points, saving, and going on to the source all count for a
 * topic; flicking straight past counts slightly against it. The next card is
 * chosen with whatever is known at that moment, so the feed reacts while you
 * read instead of on the next visit.
 */
import { get, isFamiliar, isRepeat, isSeen, set } from "./store.js";

export const TOPICS = ["politics", "business", "technology", "sports", "entertainment", "health", "science", "environment"];

let taste = {};

export const loadProfile = async () => (taste = (await get("taste")) || {});

export function learn(story, amount) {
  if (!story.c) return;
  /* Old signals fade, so a week of cricket does not define anyone for good. */
  for (const key of Object.keys(taste)) taste[key] *= 0.985;
  taste[story.c] = Math.max(-3, Math.min(8, (taste[story.c] || 0) + amount));
  set("taste", taste);
}

export function forgetTaste() {
  taste = {};
  return set("taste", taste);
}

function appeal({ story, position, opens }) {
  let score = 1 / (1 + position * 0.06);
  score *= 1 + 0.12 * (taste[story.c] || 0);
  if (story.b) score *= 1.3;
  /* A headline with nothing behind it waits behind those that open. */
  if (opens) score *= 1.6;
  /* News of real consequence outranks taste. */
  if (story.b?.n >= 3) score *= 3;
  return score;
}

/**
 * Takes the best next story out of `pool`.
 *
 * Avoids three of a topic or two of an outlet in a row. Every fifth card
 * ignores taste, so there is always a way out of a bubble.
 */
export function takeNext(pool, shown) {
  const explore = shown.length % 5 === 4;
  const recent = shown.slice(-2);
  const around = shown.slice(-30);
  const familiar = new Set(pool.map((p) => p.story).filter((s) => isFamiliar(s, around)));
  while (pool.length) {
    let best = 0;
    let bestScore = -1;
    pool.forEach((entry, i) => {
      const { story, position } = entry;
      let score = explore ? 1 / (1 + position * 0.06) : appeal(entry);
      if (recent.length === 2 && story.c && recent.every((s) => s.c === story.c)) score *= 0.35;
      if (recent.at(-1)?.s === story.s) score *= 0.5;
      if (familiar.has(story)) score *= story.b?.n >= 3 ? 0.5 : 0.08;
      if (score > bestScore) [best, bestScore] = [i, score];
    });
    const [{ story }] = pool.splice(best, 1);
    /* Something since this pool was made may already have covered it. */
    if (!isSeen(story) && !isRepeat(story, around)) return story;
  }
  return undefined;
}
