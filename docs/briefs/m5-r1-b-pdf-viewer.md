# M5 round 1, implementer B: the PDF viewer (pdf.js) and the page grid

**Goal.** Draw pages: small and lazily for the grid, large for PDF to images and strong compression.
**Read** §5, §6.3, §10 of the spec, and `docs/design-xp-addendum.md`. **Contract:** `PdfViewer` and `PdfView` in `src/engines/pdf/types.ts`, `PageGridProps` and `GridPage` in `src/components/contracts.ts`, `src/features/pdf/engine.ts`, `PDFJS_ASSETS` in `src/config.ts`. **E2E_PORT=4373**

## Files you own
- `src/engines/pdf/viewer.ts` (now a stub), `pdfjs.ts`, `strong.ts`
- `src/components/PageGrid.tsx`, `PageThumb.tsx`, `useReorder.ts`, `FileThumb.tsx` and their CSS
- `tests/unit/pdf-viewer*.test.ts`, `tests/unit/page-grid*.test.ts`, `tests/unit/contrast.test.ts`, `tests/engine/pdf-viewer.spec.ts`

Implementer A is building `editor.ts` in parallel. Don't touch it, or the contract. PDF fixtures are in `tests/fixtures/` (`generate-pdfs.mjs` says what each is for).

## Build
- pdf.js 6.5 **legacy** build. Read its own types in `node_modules/pdfjs-dist/types` rather than going from memory: this version is newer than most examples. Its worker is loaded from our origin, not a CDN or a blob. Pass `cMapUrl`, `standardFontDataUrl`, `wasmUrl` and `iccUrl` under `PDFJS_ASSETS`, already served in dev and in the build. The page's CSP has no `unsafe-eval`. pdf.js must never run a PDF's scripts.
- Pages are drawn one at a time per engine, thumbnails before nothing else and never in the way of a cancel. After each page, free the canvas (size 0), call the page's `cleanup()`, and drop bitmaps. Closing or disposing leaves no worker.
- **Any encryption is refused** with `ENCRYPTED`, also when the file opens without a password (`restricted.pdf`), so that every PDF tool gives the same answer. Damaged: `UNREADABLE`.
- `toImages`: white background, exact size (`round(points x scale)`). A page over the browser's canvas limit (iPhones: about 16.7 million pixels) is drawn as large as fits rather than coming out blank.
- `compressStrong`: each page as a JPG (quality about 0.75) at the chosen dpi, rebuilt with pdf-lib (imported on demand) at the page's visible size. If that isn't smaller, return the original with `ALREADY_SMALL`; otherwise the note is `TEXT_LOST`.
- `PageGrid`: a list of pages with thumbnails drawn only near the screen (IntersectionObserver) and freed when far from it, so 200 pages stay light. A page's own shape shows before it is drawn, so nothing jumps. Turning a page turns its thumbnail without drawing it again.
  - Select one or many, with a visible count, Select all and Clear. Turn or delete the selection, or one page. Delete can't remove the last page.
  - Reorder by dragging (pointer events, touch included, without stopping normal scrolling: drag from a handle), and by "Move up" and "Move down" buttons for the keyboard. Focus stays with the page that moved. A polite live region says "Page 3 moved to position 2."
  - Selected looks as the addendum says for selected rows. 48px targets at 320px wide. No sideways scrolling.
- `useReorder.ts`: the dragging, reusable in round 2 for a plain list of files (Merge). Document its use in a short comment.
- `FileThumb`: a PDF's first page, drawn through `loadPdfViewer` only when the row is near the screen, one after another, and closed right after. The format name until then, and for a PDF that can't be drawn.

## Acceptance
- `tests/engine/pdf-viewer.spec.ts`, Chromium and WebKit: thumbnail and `toImages` sizes (`alpha.pdf` to PNG at 2 is 1191x1684), `awkward.pdf` as seen, `alpha.pdf` text really drawn (Helvetica isn't embedded) and `chinese.pdf` without a failed request, `scan.pdf` shrinks and `alpha.pdf` comes back unchanged, encrypted files, a cancel followed by a call that works. Mount `PageGrid` in a page with `fifty.pdf` at 360px: only pages near the screen are drawn, reorder by drag and by keyboard alone, turn, delete, axe finds nothing.
- Look at the grid yourself at 320, 390 and 1280px, with a few pages selected.
- `npm run build`, then `check:bundle` and `check:design` pass.
