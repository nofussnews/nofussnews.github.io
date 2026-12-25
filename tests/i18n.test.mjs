import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

const dir = new URL("../www/i18n/", import.meta.url);
const read = (f) => JSON.parse(readFileSync(new URL(f, dir), "utf8"));
const en = read("en.json");
const slots = (s) => (s.match(/\{\w+\}/g) || []).sort().join();

for (const file of readdirSync(dir)) {
  test(`${file} has every string, with the same placeholders`, () => {
    const strings = read(file);
    assert.deepEqual(Object.keys(strings).sort(), Object.keys(en).sort());
    for (const key of Object.keys(en)) {
      assert.ok(strings[key].trim(), key);
      assert.equal(slots(strings[key]), slots(en[key]), key);
    }
  });
}

test("every string the code asks for exists", () => {
  const js = new URL("../www/js/", import.meta.url);
  const code = readdirSync(js).map((f) => readFileSync(new URL(f, js), "utf8")).join("\n");
  const used = [...code.matchAll(/\bt\("(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(used.filter((k) => !(k in en)), []);
});

test("no string is left over", () => {
  const js = new URL("../www/js/", import.meta.url);
  const code = readdirSync(js).map((f) => readFileSync(new URL(f, js), "utf8")).join("\n");
  assert.deepEqual(Object.keys(en).filter((k) => !new RegExp(`["\\s:.]${k}["\\s,:)]`).test(code)), []);
});
