# M5 round 1, implementer A: the PDF editor (pdf-lib)

**Goal.** Every operation that takes PDFs apart and builds them, in a worker, with honest failures.
**Read** §6.3 and "Unit" in §12 only. **Contract:** `PdfEditor` and its settings in `src/engines/pdf/types.ts`, and `src/lib/pageRanges.ts`. **E2E_PORT=4273**

## Files you own
- `src/engines/pdf/editor.ts` (now a stub), `pdf.worker.ts`, and new files under `src/engines/pdf/operations/`
- `tests/unit/pdf-editor*.test.ts`, `tests/unit/pdf-operations*.test.ts`, `tests/engine/pdf-editor.spec.ts`

Implementer B is building `viewer.ts` and the page grid in parallel. Don't touch those, or the contract. PDF fixtures are in `tests/fixtures/` (`generate-pdfs.mjs` says what each is for).

## Build
- `editor.ts` runs on the page and talks to `pdf.worker.ts` through Comlink; pdf-lib is imported only by the worker. Follow `src/engines/image/client.ts` for crashes, cancelling (stop the worker, start another for the next call) and never leaving the queue stuck. Operations are plain functions that unit tests can call without a worker.
- Files are read inside the worker, one at a time, and let go as soon as they are used. Progress moves per file or per page. Give the worker a chance to breathe on big documents; a 50-page PDF must not take noticeably longer for it.
- **Any encryption is refused** with `ENCRYPTED`, also when the file opens without a password (`restricted.pdf`). A damaged PDF gives `UNREADABLE`. For merge and images, the message must say which file: `beta.pdf: This PDF is ...`.
- **Merge** in the order given. A filled-in form (`form.pdf`) still shows its values after any operation.
- **Split**: one part per range or per N pages, labelled with `rangeLabel`.
- **Organize**: the plan's order and turns; a turn adds to the page's own. The same page twice is fine. An empty plan fails with "Keep at least one page."
- **Images to PDF**: `fit` uses 96 pixels to the inch with a small margin or none; A4 and Letter turn to suit each picture, which is centred and never enlarged past the page or distorted. Pictures must come out upright: pdf-lib ignores EXIF orientation. A JPG that is already upright goes in without being compressed again, but **its metadata, GPS included, must not end up in the PDF**. PNG keeps transparency. Everything else goes through the existing image engine (`src/engines/image/client.ts`, used from `editor.ts`) as JPG at quality 90, one picture at a time.
- **Page numbers and watermark** must sit right as the reader sees the page: on turned pages, on a crop box that doesn't start at 0,0, on wide pages (`awkward.pdf`). Text is upright, real and extractable. The watermark is centred on the visible page and shrinks to fit it. Helvetica only has Western European letters: export `unsupportedCharacters(text): string[]` from `src/engines/pdf/operations/text.ts` (without importing pdf-lib, since a page uses it), and fail with "These characters can't be used in a watermark: ..." instead of a crash.
- **Compress light**: re-save with object streams, and drop what nothing refers to. If the result isn't smaller, return the original file's bytes with `ALREADY_SMALL`.

## Acceptance
- Unit tests per operation, reading results back with pdf-lib and pdf.js (its legacy build runs in Node): page counts, order by extracted text, sizes, turns, positions on `awkward.pdf`, no `Exif` or GPS bytes in an images PDF, light never grows for any fixture, and each failure.
- `tests/engine/pdf-editor.spec.ts`, Chromium and WebKit: each operation once through the real worker; `photo.heic` on A4 comes out upright; a cancel in the middle of `fifty.pdf` followed by a call that works; `encrypted.pdf` and `restricted.pdf`.
- `npm run build`, then `check:bundle` and `check:design` pass.
