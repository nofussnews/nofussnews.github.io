/*
 * The Tap Test: try to read one story in an imaginary news app that has every
 * habit of the real ones. Taps and time stay in this page; only that somebody
 * started, finished or shared is counted.
 */
import { countEvent, countVisits } from "../js/count.js";
import { h } from "../js/dom.js";

const game = document.getElementById("game");
const PAPER = "The Daily Fuss";
const URL_HERE = new URL("./", location).href;
let taps = 0;
let started = 0;

const button = (text, spec = "button", props = {}) => h(spec, { type: "button", ...props }, text);
/* The one way out of each pop-up. Everything else only costs a tap. */
const out = (text, spec = "button", props = {}) => button(text, spec, { "data-out": "", ...props });
const image = (src) => h("img", { src, alt: "" });

const alertBox = (title, text, ...buttons) => h("div.alert", null, h("h2", null, title), text && h("p", null, text), h("div.pair", null, buttons));
const sheet = (title, text, ...rest) => h("div.sheet", null, h("h2", null, title), h("p", null, text), rest);

const POPUPS = [
  () => alertBox(`“${PAPER}” would like to send you notifications`, "Notifications may include alerts, sounds and icon badges.", out("Don’t allow"), button("Allow")),
  () =>
    sheet(
      "We value your privacy",
      "We and our 1,247 partners store and access information on your device, such as cookies, precise location and browsing data, to show you personalised ads.",
      button("Accept all", "button.big"),
      button("Manage 1,247 partners", "button.big.line"),
      out("Continue without accepting", "button.tiny")
    ),
  () => alertBox(`Allow “${PAPER}” to track you across other companies’ apps and websites?`, "This keeps our app “free”.", out("Ask app not to track"), button("Allow")),
  () => {
    const skip = button("Skip in 3", "button.skip", { disabled: true });
    let left = 3;
    const timer = setInterval(() => {
      left--;
      skip.textContent = left ? `Skip in ${left}` : "Skip ad";
      if (left) return;
      clearInterval(timer);
      skip.disabled = false;
      skip.dataset.out = "";
    }, 700);
    return h("div.full.promo", null, skip, h("div", null, h("h2", null, "Mega sofa sale"), h("p", null, "Up to 70% off. Ends tonight. Again.")), button("Shop now", "button.big"));
  },
  () =>
    h(
      "div.full.sign",
      null,
      out("×", "button.close", { "aria-label": "Close" }),
      h("h2", null, "Create a free account to keep reading"),
      h("p", null, "It only takes a minute."),
      ["Email address", "Password (12+ characters)", "Date of birth"].map((label) => h("div.field", null, label)),
      button("Create account", "button.big.red"),
      button("Continue with social", "button.big.line")
    ),
  () => sheet("Get 9 newsletters a day", "Join readers who love a full inbox.", h("div.field", null, "Your email"), button("Sign me up", "button.big"), out("No thanks, I hate being informed", "button.tiny")),
  () => h("div.video", null, image("window.jpg"), h("small", null, "Ad · 0:28"), out("×", "button.close", { "aria-label": "Close video" })),
  () => alertBox(`Enjoying ${PAPER}?`, "☆☆☆☆☆", out("Not now"), button("Rate")),
  () =>
    sheet(
      "Don’t miss out!",
      "Unlimited access to everything you just scrolled past.",
      out("×", "button.close", { "aria-label": "Close" }),
      h("div.price", null, h("b", null, "$1 a week"), h("small", null, "for 4 weeks, then $24.99 every 4 weeks until you call us")),
      button("Subscribe now", "button.big.red")
    ),
];

const masthead = () => h("div.mast", null, h("b", null, PAPER), button("Subscribe", "button.sub"));
const HEADLINE = "Airlines just changed one rule, and passengers are furious";

const front = (read) =>
  h(
    "div.paper",
    null,
    masthead(),
    h("div.breaking", null, "Breaking: Is your sofa making you tired?"),
    image("cabin.jpg"),
    h("button.headline", { type: "button", onclick: read }, HEADLINE),
    h("p.by", null, "14 min read · 3 videos · 218 comments"),
    h("div.ad", null, h("small", null, "Advertisement"), h("b", null, "Mega sofa sale")),
    h("div.more", null, h("b", null, "12 signs you are peeling eggs wrong (No. 7 shocked us)"), image("city.jpg"))
  );

const article = () =>
  h(
    "div.paper",
    null,
    masthead(),
    image("cabin.jpg"),
    h("h2.headline", null, HEADLINE),
    h("p.story", null, "It was a quiet morning at the gate when one traveller first noticed that something was different. She had flown this route many times before, always with the same small bag"),
    h("div.wall", null, h("h2", null, "You have read 0 of your 0 free articles"), h("p", null, "Subscribe to find out what happened."), button("Subscribe", "button.big.red"))
  );

function play() {
  taps = 0;
  started = performance.now();
  countEvent("taps-started");
  const counter = h("div.count", { role: "status" }, "0 taps");
  const layer = h("div.layer");
  let next = 0;
  let over = false;
  const show = () => {
    const popup = POPUPS[next++]?.();
    /* Without a pop-up in the way, the page itself can be used. */
    page.inert = Boolean(popup) && !popup.matches(".video");
    layer.className = popup ? (popup.matches(".video") ? "layer clear" : "layer") : "layer none";
    layer.replaceChildren(...(popup ? [popup] : []));
    layer.querySelector("[data-out], button")?.focus({ preventScroll: true });
  };
  const read = () => {
    if (over || next <= POPUPS.length) return;
    over = true;
    const seconds = Math.max(1, Math.round((performance.now() - started) / 1000));
    page.replaceChildren(article());
    setTimeout(() => result(seconds), 2200);
  };
  const page = h("div.page", null, front(read));
  const phone = h("div.phone", null, page, layer, counter);
  phone.addEventListener("click", (e) => {
    if (over && !e.target.closest(".headline")) return;
    if (!e.target.closest("button")) return;
    taps++;
    counter.textContent = `${taps} ${taps === 1 ? "tap" : "taps"}`;
    const popup = layer.firstElementChild;
    if (e.target.closest("[data-out]")) {
      popup.classList.add("gone");
      layer.classList.add("leaving");
      setTimeout(show, 260);
    } else if (popup) {
      popup.classList.remove("no");
      void popup.offsetWidth; // starts the shake again
      popup.classList.add("no");
    }
  }, true);
  game.className = "playing";
  game.replaceChildren(phone);
  setTimeout(show, 700);
}

async function share(text, shareButton) {
  try {
    if (navigator.share) await navigator.share({ text, url: URL_HERE });
    else {
      await navigator.clipboard.writeText(`${text} ${URL_HERE}`);
      shareButton.textContent = "Copied";
    }
    countEvent("taps-shared");
  } catch {
    /* Closed without sharing. */
  }
}

function result(seconds) {
  countEvent("taps-finished");
  const text = `The Tap Test: ${taps} taps, ${seconds} seconds, 0 news. How many taps is your news app?`;
  const shareButton = button("Share my result", "button.big.line");
  shareButton.addEventListener("click", () => share(text, shareButton));
  game.className = "result";
  game.replaceChildren(
    h("h1", null, `${taps} taps.`, h("br"), `${seconds} seconds.`, h("br"), "0 news."),
    h("p", null, "Now count the taps in the news app you use."),
    h("a.big", { href: "../" }, "Read the news in 0 taps"),
    shareButton,
    button("Try again", "button.tiny", { onclick: play })
  );
  game.querySelector("a").focus({ preventScroll: true });
}

countVisits("/taps/");
game.className = "start";
game.replaceChildren(
  h("h1", null, "The Tap Test"),
  h("p", null, "Try to read one news story."),
  button("Start", "button.big", { onclick: play }),
  h("p.note", null, "Imaginary app. Real annoyances. Made by ", h("a", { href: "../" }, "No Fuss News"), ".")
);
for (const src of ["cabin.jpg", "window.jpg", "city.jpg"]) new Image().src = src;
