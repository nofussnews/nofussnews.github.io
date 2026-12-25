/* Classic script, loaded in <head>: applies saved appearance before first paint. */
(function () {
  var prefs = {};
  try {
    prefs = JSON.parse(localStorage.getItem("nofuss")) || {};
  } catch (e) {
    /* First run, or storage is blocked. */
  }
  var root = document.documentElement;
  if (prefs.theme === "light" || prefs.theme === "dark") root.dataset.theme = prefs.theme;
  if (prefs.size) root.dataset.size = prefs.size;
  if (prefs.lang) {
    root.lang = prefs.lang;
    root.dir = /^(ar|ur|fa|he)/.test(prefs.lang) ? "rtl" : "ltr";
  }

  /* If the app cannot start (a file lost on a bad line, a very old browser), say so rather than stay blank. */
  function stuck(event) {
    var head = document.getElementById("head");
    var main = document.getElementById("main");
    if (!main || head.firstChild || main.firstChild) return;
    if (event && event.type === "error" && event.target !== window && event.target.tagName !== "SCRIPT") return;
    var text = document.createElement("p");
    text.textContent = "The news couldn’t load. Try again, or update your browser.";
    var again = document.createElement("button");
    again.className = "btn";
    again.textContent = "Try again";
    again.onclick = function () { location.reload(); };
    var box = document.createElement("div");
    box.className = "done";
    box.appendChild(text);
    box.appendChild(again);
    main.appendChild(box);
  }
  window.addEventListener("error", stuck, true);
  window.addEventListener("unhandledrejection", stuck);
  setTimeout(stuck, 15000);
})();
