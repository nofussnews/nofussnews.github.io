/*
 * DOM helpers. Elements are built with createElement and text nodes only:
 * story text comes from third parties and must never be parsed as HTML.
 */
export function h(spec, props, ...children) {
  const [name, ...classes] = spec.split(".");
  const el = document.createElement(name || "div");
  if (classes.length) el.className = classes.join(" ");
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key in el && typeof value === "boolean") el[key] = value;
    else el.setAttribute(key, value === true ? "" : value);
  }
  el.append(...children.flat(3).filter((c) => c != null && c !== false));
  return el;
}

export function icon(name, extra = "") {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", `icon ${extra}`);
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(ns, "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
}

export const iconButton = (name, label, onclick, props = {}) =>
  h("button.icon-btn", { type: "button", "aria-label": label, title: label, onclick, ...props }, icon(name));

/** Only http(s) links from data ever reach an href or src. */
export const safeUrl = (url) => (/^https?:\/\//i.test(url || "") ? url : "");

let toastTimer;
export function toast(message) {
  const el = document.getElementById("toast");
  /* An open dialog covers everything outside it. */
  const top = document.querySelector("dialog[open]") || document.body;
  if (el.parentNode !== top) top.append(el);
  el.textContent = message;
  el.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("on"), 2600);
}

/**
 * Open a modal. The history entry makes the Android back button and the
 * browser's back gesture close it, rather than leave the app.
 */
export function openDialog(className, label, build) {
  const dialog = h(`dialog.${className.replaceAll(" ", ".")}`, { "aria-label": label });
  let closing = false;
  const close = () => {
    /* back() is asynchronous: a second tap must not go back twice and leave the app. */
    if (closing) return;
    closing = true;
    history.back();
  };
  const onPop = () => {
    window.removeEventListener("popstate", onPop);
    dialog.close();
    if (dialog.querySelector("#toast")) document.body.append(document.getElementById("toast"));
    dialog.remove();
  };
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    close();
  });
  dialog.addEventListener("click", (e) => e.target === dialog && close());
  dialog.append(...[build(close)].flat());
  document.body.append(dialog);
  history.pushState({ dialog: true }, "");
  window.addEventListener("popstate", onPop);
  dialog.showModal();
  return { dialog, close };
}
