# Lectern

A PDF textbook reader that reads aloud and highlights each word on the real page.

- Add PDFs from your computer. They stay in your browser and are never uploaded.
- Sections come from the PDF's bookmarks. If it has none, Lectern looks for numbered headings, then large headings, then splits every ten pages.
- Click any word to start there. Space plays and pauses, the arrow keys move by sentence, `[` and `]` move by section.
- Voices come from your browser. Microsoft Edge has the most natural ones.

There is no build step: `index.html` loads plain JavaScript modules from `js/`. To run it on your computer, serve the folder (for example `python3 -m http.server`) and open the address it prints.

PDFs are drawn with [PDF.js](https://mozilla.github.io/pdf.js/) (Apache 2.0, licence in `lib/`).
