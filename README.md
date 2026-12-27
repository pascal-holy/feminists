# Feminists — a timeline

A static website for browsing the 189 women and gender-equality pioneers in
`historic_feminists.xlsx` on an interactive timeline, with the milestones from
the workbook's Milestones sheet placed beside them.

**Live:** <https://pascal-holy.github.io/feminists/> — the repository is
published by GitHub Pages from the `main` branch.

## Open it

Open `index.html` in a browser. It is one self-contained file, with the styles,
fonts, data, portraits and script inlined, so it looks and works the same from
disk, from a web host, or in a preview that cannot load neighbouring files. It
needs no network connection: the portraits are stored with the site.

## What is on the page

- **Timeline.** One card per person along an axis of birth years. Scroll down the
  page to move through time, or drag the timeline, use the arrow keys, or jump
  with the bar at the bottom. Filter by era, region, category and status, or
  search. The strip above the cards carries **milestones** — dated turning points
  from the workbook's Milestones sheet — at their year; click one for what
  happened and a link to the article it was checked against. The **Milestones**
  button in the status bar hides or shows them. A card opens a panel with key
  works, the Wikipedia extract, the people who were alive at the same time, and
  the image credit.
- **Lifelines.** The same people as bars from birth to death, grouped by era.
  Dots on a bar mark the dated works and achievements found in the person's
  "Key works" cell; hover one for the year and titles. Milestones are flags in
  the chart's header, with a line down the chart at their year. Move across the
  chart to see who was alive in any year.
- Light and dark themes. On narrow screens and short windows the timeline
  becomes a vertical list, and the milestones are cards within it.

The "About this timeline" section on the page explains the axis and the caveats.

## Files

```
index.html               the site, one self-contained file   (generated)
src/index.html           page shell                           (source)
src/styles.css           all styling                          (source)
src/app.js               all behaviour, plain JavaScript     (source)
assets/fonts/            Fraunces and Inter (SIL Open Font License 1.1)
assets/portraits/        one portrait per person who has one  (stored locally)
data/feminists.json      the people from the workbook         (generated)
data/feminists.js        the same records, for src/index.html (generated)
data/milestones.json     the workbook's Milestones sheet      (generated)
data/milestones.js       the same records, for src/index.html (generated)
data/portraits.json      portrait file + author, licence, link (generated)
data/portraits.js        the same records, for src/index.html (generated)
scripts/build.py         builds index.html from the above
scripts/xlsx_to_json.py  converts the workbook into data/
scripts/fetch_portraits.py  downloads and credits the portraits (optional)
historic_feminists.xlsx  the source workbook
screenshots/             previews of the views
```

`src/index.html` opens straight from disk too, as long as the rest of the folder
is next to it. It is the convenient version to work on: edit, refresh, repeat.

## Updating

After editing the workbook or anything in `src/`, run:

```
python3 scripts/build.py
```

This re-reads the workbook, writes `data/` and rebuilds `index.html`. The script
uses only the Python standard library, and it does not need the network: it
reuses the portraits already in `assets/portraits/`. Do not edit `index.html`
itself: the build overwrites it.

When you add a person who has a Wikipedia article, fetch their portrait too:

```
python3 scripts/fetch_portraits.py            # only what is missing
python3 scripts/fetch_portraits.py --refresh  # fetch everything again
```

That script talks to en.wikipedia.org and commons.wikimedia.org. It stores the
lead image of each person's article (down to 320 px, as a JPEG if Pillow is
installed) and records the author, licence and file page it came from. People
who already have a portrait are skipped.

## Publishing

GitHub Pages serves the `main` branch of
<https://github.com/pascal-holy/feminists> as a static site, so the site goes
live whenever the built `index.html` is pushed:

```
python3 scripts/build.py
git add -A
git commit -m "..."
git push
```

The build output is what is published, so the rebuild has to happen before the
commit. Pages picks the commit up within a minute; `index.html` is a single
file of about 6.6 MB, because the portraits are inlined into it.

## Notes

- People whose birth year the source does not record are placed at an
  approximate position and marked with a hollow dot.
- Portraits are the lead images of the Wikipedia articles the workbook cites.
  They live in `assets/portraits/` and are credited beside each portrait in the
  panel; `scripts/fetch_portraits.py` records the credits. Nothing is fetched
  when the page loads.
- Milestones are a selection, not a full history: each one is dated and checked
  against the Wikipedia article named in its Source column. The same era and
  region filters apply to them as to the people; a search or the category and
  status filters hide them.
- The dots on the Lifelines bars are the years found in the "Key works /
  achievements" text — in brackets ("The Second Sex (1949)"), or bare ("executed
  1898"). A year that falls outside the person's recorded lifetime is left out.
- The page keeps its filters, view, milestones switch and open person or
  milestone in the URL, so a view can be bookmarked or shared.
