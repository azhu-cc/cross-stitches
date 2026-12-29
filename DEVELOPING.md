# Working on panana x bread

This is for changing the code. To use the app, see [README.md](README.md).

It is plain HTML, CSS and JavaScript. The website has nothing to install or build.

## Run it on your computer

The page uses JavaScript modules, so it needs a small web server. Opening `index.html` by double-clicking will not work.

```sh
npm start          # needs Python 3, then open http://localhost:8000
npx wrangler dev   # needs Node.js 22.19 or newer, then open http://localhost:8787
```

Use the second one if `npm start` can't find `python3`, which is common on Windows. It runs the site the way Cloudflare does.

## Put it online

The website runs on Cloudflare Workers, and every push to `main` updates it. The steps are in [CLOUDFLARE.md](CLOUDFLARE.md).

The Windows and Mac apps are built on GitHub when you publish a release. The steps are in [desktop/README.md](desktop/README.md).

Only `index.html`, `css`, `fonts`, `img` and `js` belong to the site. If you add another folder to it, list it in both `.assetsignore` (website) and `"only"` in `desktop/app.json` (app), or it will be missing there.

## Change things

| To change | Edit |
| --- | --- |
| Notebook sizes, cover and thread colors, limits | `js/config.js` |
| Built-in designs | `js/data/designs.js` (rows of `#` and `.`) |
| Letter styles | `js/data/fonts.js` |
| Colors and layout | `css/style.css` |
| The stitched flowers on the page | `img/` (small SVG files) |
| The desktop app's name, icon and window | `desktop/` (see [desktop/README.md](desktop/README.md)) |
| Website name and domain | `wrangler.jsonc` (see [CLOUDFLARE.md](CLOUDFLARE.md)) |

If you add a lot of new designs, set `ASK_TO_CHOOSE` to `true` in `js/config.js`. Visitors are then asked to check the ones they want to keep.

## How the code is laid out

| File | What it does |
| --- | --- |
| `js/main.js` | Opens saved work, switches sections, backups |
| `js/journals.js` | The cover, the pieces on it, and the panel beside it |
| `js/library.js` | Letters, Designs, and choosing which designs to keep |
| `js/draw.js` | The drawing grid |
| `js/core.js` | Sizes, text layout and placement, with no page code |
| `js/charts.js` | Turns the data files into charts |
| `js/paint.js` | Charts, thread crosses and mockups on canvas |
| `js/pdf.js` | A small PDF writer for charts and templates |
| `js/storage.js`, `js/download.js` | Saving work and files |
| `js/state.js`, `js/ui.js` | What is open right now, and small helpers for the page |

`storage.js` and `download.js` also work when the page runs as a Claude artifact. On an ordinary website that code does nothing.

## Where work is saved

In the visitor's own browser (`localStorage`). There are no accounts, no trackers and no outside files: even the font is in this folder. The desktop app keeps its own copy, separate from any browser.

## Tests

```sh
npm test           # Node.js 22 or newer, no packages needed
```
