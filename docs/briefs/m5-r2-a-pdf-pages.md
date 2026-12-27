# M5 round 2, implementer A: Merge, Split, Images to PDF, Page numbers, Watermark

**Goal.** Five PDF pages that work end to end.
**Read** §5, §6.3, §9 (copy) and §10 of the spec, and `docs/design-xp-addendum.md`. **Contract:** `src/engines/pdf/types.ts`, `src/features/pdf/engine.ts` and `task.ts`, `Combine` in `src/components/ToolPage.tsx`, `RunnerResult.base` in `src/queue/contracts.ts`, `reorderJobs` in `src/queue/store.ts`, `src/lib/pageRanges.ts`. **E2E_PORT=4273**

## Files you own
- `src/features/pdf/pages/`: `MergePage`, `SplitPage`, `FromImagesPage`, `PageNumbersPage`, `WatermarkPage`; new files in `src/features/pdf/forms/`; `FileOrderList.tsx` and its CSS in `src/features/pdf/`
- `src/components/ToolPage.tsx` and its CSS, only for a defect you find
- `tests/e2e/pdf-build.spec.ts` (new), `tests/unit/pdf-forms.test.ts` (new)

Implementer B is building Organize, PDF to images, Compress and the hub in parallel. Don't touch those, `PageGrid`, the engines, or the contract.

## Build
- Merge and Images to PDF: `ToolPage` with `combine` and `list={<FileOrderList/>}`: thumbnail (`FileThumb`), name, size, Move up, Move down, Remove, and dragging with `useReorder`, as `PageGrid` does it, live region and focus included. Merge needs two PDFs, and says so when there is one. Output `merged.pdf`, or `<first picture>.pdf`.
- Split: `ToolPage` with `combine` and `single`. "By ranges", "Every few pages" or "Every page"; the page count is shown once known, and mistakes in the ranges are explained as they are typed by the text from `parsePageRanges`, tied to the field. Outputs `<name>-1-3.pdf`.
- Page numbers and Watermark: `ToolPage` with `createRunner`, several files each. Page numbers: position as a 3 by 2 choice drawn as a small page, start number, size. Watermark: text, opacity, rotation, size, all pages or a range (a range past a file's end marks the pages it has). Nothing starts without text, or with characters from `unsupportedCharacters`, and the page says why. Results are named `<name>-numbered.pdf` and `<name>-watermarked.pdf`.
- Settings go in `GroupBox`es, passed as `settings`. Changing one drops a finished combine result. Typed numbers that make no sense are explained, not silently replaced.
- Failures show the engine's message: which file, and the password text.

## Acceptance
`tests/e2e/pdf-build.spec.ts` on every project, reading saved files with pdf.js in Node (its legacy build):
1. Merge `alpha.pdf` and `beta.pdf`: 5 pages, right order; then moved by keyboard alone: the other order.
2. Split `beta.pdf` by "1-2, 3": two files with 2 and 1 pages, and a zip with both. A bad range is explained and can't start.
3. `photo.heic` and `transparent.png` on A4: two pages, 595 by 842 or turned.
4. Page numbers and watermark text are found on each page they should be on, and on no other.
5. `encrypted.pdf` shows the message in all four tools that take PDFs, and in page numbers the other file still finishes.
6. Leaving the page during a merge and coming back finds the result. Cancel works, and so does the next start.
7. Axe finds nothing, nothing scrolls sideways and every target is 48px, at 320, 360, 390 and 1280px, with files, results and an error showing.
- Look at every page yourself at 320, 390 and 1280px. `check:bundle` and `check:design` pass.
