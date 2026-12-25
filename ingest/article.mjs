/* The opening of an article's text, for writing a brief from. Honours robots.txt and refusals. */
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { USER_AGENT, elements, plain, without } from "./feed.mjs";

const MAX_HTML = 1_500_000;
const MAX_TEXT = 3200;
const robots = new Map();

/* Links come from other people's feeds, and must not lead into the network this runs on. */
const inside = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]]) inside.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [["::", 96], ["64:ff9b::", 96], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8]]) inside.addSubnet(net, bits, "ipv6");

export async function isPublic(url) {
  const { protocol, hostname } = new URL(url);
  if (!/^https?:$/.test(protocol)) return false;
  const addresses = await lookup(hostname.replace(/^\[|\]$/g, ""), { all: true });
  return addresses.length > 0 && addresses.every(({ address }) => !inside.check(address, isIP(address) === 6 ? "ipv6" : "ipv4"));
}

/** Fetches a page, making sure of every address on the way to it. */
async function read(start, timeout, permitted = () => true) {
  const signal = AbortSignal.timeout(timeout);
  let url = start;
  let res;
  for (let hop = 0; ; hop++) {
    if (!(await isPublic(url)) || !(await permitted(url))) throw new Error("not allowed");
    res = await fetch(url, { headers: { "user-agent": USER_AGENT, accept: "text/html,*/*;q=0.5" }, signal, redirect: "manual" });
    const next = res.status >= 300 && res.status < 400 && res.headers.get("location");
    if (!next) break;
    await res.body?.cancel();
    if (hop === 5) throw new Error("too many redirects");
    url = new URL(next, url).href;
  }
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`HTTP ${res.status}`);
  }
  const decoder = new TextDecoder(/charset=["']?([\w-]+)/i.exec(res.headers.get("content-type") || "")?.[1] || "utf-8");
  let text = "";
  for await (const chunk of res.body) {
    text += decoder.decode(chunk, { stream: true });
    if (text.length > MAX_HTML) break;
  }
  return text;
}

/** Path rules a robots.txt sets for everyone ("User-agent: *"). */
export function parseRobots(text) {
  const rules = [];
  let agents = [];
  let inRules = false;
  for (const line of text.split(/\r?\n/)) {
    const [, field, value] = /^\s*([\w-]+)\s*:\s*([^#]*)/.exec(line) || [];
    if (!field) continue;
    const key = field.toLowerCase();
    if (key === "user-agent") {
      if (inRules) agents = [];
      inRules = false;
      agents.push(value.trim());
    } else if (key === "allow" || key === "disallow") {
      inRules = true;
      if (agents.includes("*") && value.trim()) rules.push({ allow: key === "allow", path: value.trim() });
    }
  }
  return rules;
}

/** Rule paths may hold * wildcards and end in $. Matched by hand: a regular expression could be made to run for hours. */
function matches(rule, path) {
  const whole = rule.endsWith("$");
  const [first, ...rest] = (whole ? rule.slice(0, -1) : rule).split("*");
  if (!path.startsWith(first)) return false;
  if (whole && rest.length && !path.endsWith(rest.at(-1))) return false;
  let at = first.length;
  for (const part of rest) {
    const found = path.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  return !whole || rest.length > 0 || path.length === at;
}

/** The longest matching rule wins, and allow wins a tie. */
export function allowedBy(rules, path) {
  let best = { allow: true, length: -1 };
  for (const { allow, path: rule } of rules) {
    if ((rule.length > best.length || (rule.length === best.length && allow)) && matches(rule, path)) best = { allow, length: rule.length };
  }
  return best.allow;
}

async function allowed(url) {
  const { origin, pathname, search } = new URL(url);
  if (!robots.has(origin)) robots.set(origin, read(`${origin}/robots.txt`, 6000).then(parseRobots, () => []));
  return allowedBy(await robots.get(origin), pathname + search);
}

export function extractText(html) {
  const bodies = [...html.matchAll(/"articleBody"\s*:\s*("(?:[^"\\]|\\.)*")/g)].map((m) => {
    try {
      return plain(JSON.parse(m[1]));
    } catch {
      return "";
    }
  });
  const longest = bodies.sort((a, b) => b.length - a.length)[0] || "";
  if (longest.length > 400) return longest.slice(0, MAX_TEXT);
  const clean = without(html, "script|style|nav|header|footer|aside|form|figure|noscript");
  const scope = elements(clean, "article").map((a) => a.inner).sort((a, b) => b.length - a.length)[0] || clean;
  const paragraphs = elements(scope, "p").map((p) => plain(p.inner)).filter((p) => p.length > 45);
  return [...new Set(paragraphs)].join("\n").slice(0, MAX_TEXT);
}

/** Best text available: the article if we may read it, else what the feed itself said. */
export async function textOf(story) {
  const feed = `${story.t}\n${story.d}`;
  try {
    const text = extractText(await read(story.u, 9000, allowed));
    return text.length > story.d.length ? `${story.t}\n${text}` : feed;
  } catch {
    return feed;
  }
}
