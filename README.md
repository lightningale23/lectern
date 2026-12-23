# Lectern

A PDF and EPUB textbook reader that reads aloud and highlights each word on the page.

- Add PDFs or EPUBs from your computer. They stay in your browser and are never uploaded.
- EPUBs show text that fits the screen. Exponents, subscripts, vectors and units are read out properly; equations that are pictures are read by their number. Tap a figure or equation mentioned in the text to see it without losing your place.
- Sections come from the PDF's bookmarks. If it has none, Lectern looks for numbered headings, then large headings, then splits every ten pages.
- Each chapter's multiple choice, questions, exercises and problems get their own entries in the section list.
- Highlight with the pencil (`H`) and add notes. `S` hides them.
- Scanned pages are sharpened, and the parts of a page that belong to other sections are faded. Both can be turned off under ⋯.
- On a phone, two-column pages are shown one column at a time so the print is readable. Pinch or double-tap to zoom.
- On iPhone, use Share, then Add to Home Screen, to open it full screen and offline.
- Click any word to start there. Space plays and pauses, the arrow keys move by sentence, `[` and `]` move by section.
- Voices come from your browser. Microsoft Edge has the most natural ones.

There is no build step: `index.html` loads plain JavaScript modules from `js/`. To run it on your computer, serve the folder (for example `python3 -m http.server`) and open the address it prints.

PDFs are drawn with [PDF.js](https://mozilla.github.io/pdf.js/) (Apache 2.0) and split for syncing with [pdf-lib](https://pdf-lib.js.org/) (MIT). Licences are in `lib/`. Syncing only runs in the private copy inside Claude.
