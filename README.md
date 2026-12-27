# Jersey Roster Studio

A browser app that puts every player's name and number on a jersey design from a roster, then exports print-ready files that CorelDRAW opens at true size.

## How it works
The page opens on three simple steps: upload the jersey design, type the players (one per line, like `Aarav Sharma, 7, M`), and download. On the preview you can tap the name or number to pick it, drag it, resize it with the corner dots, widen a name's space with the side bars, and double-tap or press Edit to change the text. Downloads: one full PDF, a ZIP with a PDF per player, a ZIP of JPG pictures (300 dpi, lower only for very large designs), or just the player on screen. Every other setting sits in **Add-ons (optional)** panels on the same page, with a switch to show sizes in mm or inches.

1. **Design**: load the jersey template. Best: CorelDRAW › File › Export › SVG with text left as text. Placeholder text like `YOUR NAME` and `08` is found automatically, removed from the design, and turned into live name and number spots in the same place and size. PNG/JPG works as a mock-up.
2. **Roster**: import CSV or Excel (`Name`, `Number`, `Size`, `Qty`; headers optional), paste rows, or type them in. Duplicate numbers, missing names, missing glyphs and squeezed names are flagged per row.
3. **Text**: per spot: font (9 built in, or upload TTF/OTF/WOFF), letter height in mm, max width, squeeze-then-shrink for long names, letter spacing, arch, up to any number of outlines, sharp or round corners, capitals. Drag on the preview or nudge with arrow keys.
4. **Size grading**: scale text per size (XS 88% … 4XL 116%, editable).
5. **Export**: one multi-page PDF (a page per player), a ZIP of per-player PDF or SVG files named `01_No7_AARAV-SHARMA_M`, gang sheets (names and numbers only, packed in roster order on a roll width, optional mirror), and a production CSV with size counts.

All text is converted to outlines, so the print shop never needs the fonts installed. Pages are sized in millimetres.

## Why PDF and SVG, not CDR
CDR is Corel's closed format; there is no reliable open writer for it. CorelDRAW imports PDF (multi-page, vectors kept, text as curves) and SVG natively, and Corel lists PDF among its recommended import formats. A multi-page PDF is the cleanest hand-off: one file, every player a page, opens in Corel, Illustrator, Inkscape and RIP software.

## Files
- `index.html`, `app.js` – interface. `core.js` – roster parsing, text layout, SVG composition, checks, gang packing (no DOM; runs in Node).
- `vendor/` – opentype.js 1.3.4, jsPDF 2.5.2, svg2pdf.js 2.2.4, JSZip 3.10.1, SheetJS 0.18.5.
- `fonts/` – built-in OFL fonts. `samples/` – sample jersey SVG (Corel-style export with placeholders) and a 14-player roster (CSV and XLSX).
- `test/phone.html` – shows the app in a 360 px wide frame for a phone-size check.
- `test/test-core.js` – unit tests: `NODE_PATH=<node_modules with opentype.js and xlsx> node test/test-core.js`.

Run locally: `python3 -m http.server` in this folder and open http://localhost:8000. Open with `#debug` to expose test hooks.

## Deploy on Render
It's a static site with no build step: on Render choose New › Static Site, connect this repo, leave the build command empty and set the publish directory to `.`.
