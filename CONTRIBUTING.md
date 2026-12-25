# Contributing

Setup is in the [README](README.md). The most useful contributions are news
sources for a country you know, and corrections to a translation in `www/i18n/`.

## Rules worth knowing

- **Never parse story text as HTML.** It comes from third parties. Build
  elements with `h()` from `www/js/dom.js`, and pass URLs through `safeUrl`.
- **Never put a scroll container inside a story.** Chrome on Android gives the
  whole swipe to the inner scroller, which traps the reader on that story.
- **No fuss.** One left edge, five type sizes, ink on paper. The photos are the
  only colour. If something can be left out, leave it out.
- **Use logical CSS properties** (`margin-inline-start`, not `margin-left`), so
  right-to-left languages work without extra rules.
- **Every interface string goes in every file in `www/i18n/`.** A test checks.

## Pull requests

Branch off `main`, run `npm test`, and include screenshots of anything visual at
a phone and a desktop width.
