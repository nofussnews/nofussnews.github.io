import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

const www = new URL("../www/", import.meta.url);

test("the service worker lists every file the app needs", () => {
  const source = readFileSync(new URL("sw.js", www), "utf8");
  const files = new Function(`${source.match(/const FILES = \[[\s\S]*?\n\];/)[0]} return FILES;`)();
  const on = (dir) => readdirSync(new URL(dir, www)).filter((f) => /\.(js|json|woff2)$/.test(f)).map((f) => dir + f);
  for (const file of [...on("js/"), ...on("i18n/"), ...on("fonts/")]) assert.ok(files.includes(file), `${file} is not cached`);
  for (const file of files) assert.ok(readFileSync(new URL(file === "./" ? "index.html" : file, www)));
});

test("the page uses only icons that exist, and defines none it does not use", () => {
  const html = readFileSync(new URL("index.html", www), "utf8");
  const js = readdirSync(new URL("js/", www)).map((f) => readFileSync(new URL(`js/${f}`, www), "utf8")).join("\n");
  const used = new Set([...js.matchAll(/(?:\b(?:icon|iconButton|link|withIcon)\((?:take, )?|\[(?="[a-z]+", "(?:step|share)))"([a-z]+)"/g)].map((m) => m[1]));
  assert.deepEqual([...html.matchAll(/id="i-([a-z]+)"/g)].map((m) => m[1]).sort(), [...used].sort());
});
