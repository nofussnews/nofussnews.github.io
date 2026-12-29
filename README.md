# No Fuss News

The top stories in a line or two. Tap to see what happened. Swipe for the next one.

**[Open the app](https://nofussnews.github.io/)** · [Play the Tap Test](https://nofussnews.github.io/taps/)

[![No Fuss News on a phone: one line for each story, and its points after a tap](www/icons/preview.png)](https://nofussnews.github.io/)

217 places, on any screen, in the reader's language. Free to use and free to
run: no server, no database, no accounts, no ads, no personal
tracking. Visits are counted without cookies (`www/js/count.js`).
Sharing a story may fetch its photo through [wsrv.nl](https://wsrv.nl) (`www/js/share.js`).

## How it works

```
publishers' RSS feeds ──▶ ingest/ (GitHub Actions, every 30 min) ──▶ static JSON ──▶ www/ (GitHub Pages)
```

- **`ingest/`** reads every feed in `ingest/sources/`, cleans it, sorts it into
  topics, groups the same event reported by different outlets, ranks it, and
  writes one small JSON file per country and language. Node only, no packages.
- **`ingest/brief.mjs`** turns the top stories of each edition into the brief on
  the card: one or two lines, then two to four points. It sends 8 stories of
  one language per request to a free model tier, and no story is ever written
  twice. A brief with a figure that is not in the source article is thrown
  away. Stories in other languages get an English brief too.
- **`ingest/pages.mjs`** makes a small page for every story with a brief, at
  `s/<id>.html`. A shared story leads there: it carries the title and photo that
  chats and social networks show, reads without scripts, and opens the app.
  Pages are kept for a week, the newest 10,000 at most.
- **`www/`** is the whole app: plain HTML, CSS and ES modules with no build
  step. It shows what is stored on the device at once, then refreshes. What a
  reader likes is learned in `js/profile.js` and never leaves the device.
  It installs from the browser and opens offline; there are no store apps.

Every story names its outlet and links to the original. Articles are read only
where the publisher's `robots.txt` allows it.

## Run it

You need Node 22 or newer.

```bash
npm run data      # fetch today's stories into www/data (about a minute)
npm start         # http://localhost:8000
npm test
```

`node ingest/build.mjs --only in,ke` builds just the countries you name. Set
`BRIEF_API_KEY` to write briefs too; without it, cards show the publisher's own
headline and summary. Any OpenAI-compatible service works, see
`ingest/brief.mjs`.

## Add or fix a news source

Add a line to the right file in `ingest/sources/`, then check it:

```bash
node ingest/check.mjs https://example.com/rss.xml
```

A source has `id`, `name`, `url`, `lang` and, for a feed about one subject,
`topic`. If the name is not in Latin script, add `latin`, the outlet's own name
in it, for cards translated into English. Two optional fields handle awkward feeds: `skip`, a pattern for
addresses or headlines that are not news, and `ahead`, the hours by which the
feed's clock runs fast.

Prefer outlets with real editorial independence. Use only a publisher's own
feed, and if a publisher refuses automated readers, leave it out.

## Deploy

`.github/workflows/publish.yml` does everything. In the repository settings,
set **Pages → Source** to **GitHub Actions** and add a `BRIEF_API_KEY` secret (a
free key from [Google AI Studio](https://aistudio.google.com/apikey)) once. Every
path is relative, so the site works at any address; only `404.html`, `robots.txt`,
`sitemap.xml` and the link preview in `index.html` name this one.

Each run starts the next one half an hour later, for as long as the project
exists. The pause is an environment named `half-hour` with a 30-minute wait
timer (**Settings → Environments**); without it the workflow waits by itself.
`watch.yml` looks in every hour and restarts the chain if it ever breaks. To
stop updates, disable both workflows in the Actions tab.

## Licence

MIT, see [LICENSE](LICENSE). The typeface is Schibsted Grotesk, under the
[SIL Open Font License](www/fonts/LICENSE). The photos in `www/taps` are CC0, from Wikimedia
Commons.
