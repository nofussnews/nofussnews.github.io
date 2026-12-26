import assert from "node:assert/strict";
import { test } from "node:test";
import { installWay } from "../www/js/device.js";

const SAFARI = "AppleWebKit/605.1.15 (KHTML, like Gecko)";
const iphone = `Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) ${SAFARI}`;
const mac = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${SAFARI}`;
const android = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko)";
const windows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64";

const ways = [
  ["iPhone, Safari", { ua: `${iphone} Version/26.0 Mobile/15E148 Safari/604.1`, touch: 5 }, "ios26"],
  ["iPhone, Safari before 26", { ua: `${iphone} Version/18.6 Mobile/15E148 Safari/604.1`, touch: 5 }, "ios"],
  ["iPhone, Brave", { ua: `${iphone} Version/26.0 Mobile/15E148 Safari/604.1 Brave`, touch: 5 }, "safari"],
  ["iPhone, a Brave that says it is Safari", { ua: `${iphone} Version/26.0 Mobile/15E148 Safari/604.1`, touch: 5, brave: true }, "safari"],
  ["iPhone, DuckDuckGo", { ua: `${iphone} Version/26.0 Mobile/15E148 DuckDuckGo/7 Safari/605.1.15`, touch: 5 }, "ios"],
  ["iPhone, Chrome", { ua: `${iphone} CriOS/143.0.0.0 Mobile/15E148 Safari/604.1`, touch: 5 }, "ios"],
  ["iPad, Safari, which says it is a Mac", { ua: `${mac} Version/26.0 Safari/605.1.15`, touch: 5 }, "ios"],
  ["iPhone, Instagram", { ua: `${iphone} Mobile/15E148 Instagram 400.0.0.0`, touch: 5 }, "in-app"],
  ["iPhone, an app that does not give its name", { ua: `${iphone} Mobile/15E148`, touch: 5 }, "in-app"],
  ["iPhone, from the home screen", { ua: `${iphone} Mobile/15E148`, touch: 5, asApp: true }, ""],
  ["Mac, Safari", { ua: `${mac} Version/26.0 Safari/605.1.15` }, "dock"],
  ["Mac, a Safari without web apps", { ua: `${mac} Version/16.6 Safari/605.1.15` }, ""],
  ["Mac, Chrome before it makes its offer", { ua: `${mac} Chrome/143.0.0.0 Safari/537.36` }, ""],
  ["Mac, Chrome", { ua: `${mac} Chrome/143.0.0.0 Safari/537.36`, prompt: true }, "prompt"],
  ["Mac, Firefox", { ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0" }, ""],
  ["Android, Chrome", { ua: `${android} Chrome/143.0.0.0 Mobile Safari/537.36`, touch: 5, prompt: true }, "prompt"],
  ["Android, Samsung Internet without an offer", { ua: `${android} SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36`, touch: 5 }, "menu"],
  ["Android, Brave", { ua: `${android} Chrome/143.0.0.0 Mobile Safari/537.36`, touch: 5, brave: true, prompt: true }, "prompt"],
  ["Android, Firefox", { ua: "Mozilla/5.0 (Android 16; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0", touch: 5 }, "menu"],
  ["Android, already installed", { ua: `${android} Chrome/143.0.0.0 Mobile Safari/537.36`, touch: 5, installed: true }, ""],
  ["Android, removed again", { ua: `${android} Chrome/143.0.0.0 Mobile Safari/537.36`, touch: 5, installed: true, prompt: true }, "prompt"],
  ["Android, inside another app", { ua: "Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36", touch: 5 }, "in-app"],
  ["Windows, Firefox", { ua: `${windows}; rv:146.0) Gecko/20100101 Firefox/146.0` }, "taskbar"],
  ["Windows, an older Firefox", { ua: `${windows}; rv:140.0) Gecko/20100101 Firefox/140.0` }, ""],
  ["Linux, Firefox", { ua: "Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0" }, ""],
];
for (const [name, device, way] of ways) test(`keeping the site as an app: ${name}`, () => assert.equal(installWay(device), way));
