# M5 round 2, implementer B: Organize, PDF to images, Compress, and the hub

**Goal.** Three PDF pages that work end to end, and a clear way into all eight.
**Read** §4, §5, §6.3, §9 (copy) and §10 of the spec, and `docs/design-xp-addendum.md`. **Contract:** `src/engines/pdf/types.ts`, `src/features/pdf/engine.ts` and `task.ts`, `Combine` in `src/components/ToolPage.tsx`, `RunnerResult.base` in `src/queue/contracts.ts`, `PageGridProps`. **E2E_PORT=4373**

## Files you own
- `src/features/pdf/pages/`: `OrganizePage`, `ToImagesPage`, `CompressPage`; `PdfHub.tsx` and its CSS
- `src/components/PageGrid.tsx`, `PageThumb.tsx`, `useReorder.ts`, `FileThumb.tsx` and their CSS; `src/pages/Home.tsx`; `src/features/tools.ts`
- `tests/e2e/pdf-pages.spec.ts` (new), `tests/e2e/shell.spec.ts`, `tests/unit/contrast.test.ts`

Implementer A is building the other five pages in parallel. Don't touch those, `ToolPage`, the engines, or the contract. If `ToolPage` needs a change, report it.

## Build
- Organize: `ToolPage` with `combine` and `single`, and `PageGrid` below the file. The PDF is opened once and closed when the page, or the file, goes. The start button is off until something has changed, with a "Put pages back" button beside the grid. A change after a result drops the result. Output `<name>-organized.pdf`.
- PDF to images: `ToolPage` with `createRunner`, several PDFs each. JPG or PNG, and size 1x, 2x or 3x with a plain hint of what each is for. One zip per PDF, `<name>-images.zip`, holding `<name>-01.jpg` and so on; a one-page PDF gives the picture itself.
- Compress: `ToolPage` with `createRunner`. "Light" (default) and "Strong", with honest hints; Strong shows "Text will no longer be selectable" before converting, and its dpi choice (96, 150, 200). Each row says how much smaller the file became. Output `<name>-compressed.pdf`, except when the original came back.
- Hub: the eight tools, grouped as the reader thinks of them, each with its line of description. PDFs waiting from Home are named, can be cleared, and move into the tool that is picked; pictures-only tools say they don't take them. Several PDFs going into Organize: the first is opened, and the others are still in the hub, not lost.
- `src/features/tools.ts` descriptions and `README`-style claims must match what the tools do. The "isn't switched on in this build yet" text can no longer show for any tool.

## Acceptance
`tests/e2e/pdf-pages.spec.ts` on every project, reading saved files with pdf.js in Node (its legacy build):
1. Organize `beta.pdf`: move, turn and delete by touch or mouse, and again by keyboard alone; the output has the right pages in the right order and turned.
2. `alpha.pdf` to PNG at 2x: a zip with two pictures of 1191x1684.
3. Light on every PDF fixture that opens never grows it; Strong shrinks `scan.pdf`; `alpha.pdf` says "Already well compressed."
4. `encrypted.pdf` and `restricted.pdf` show the message in all three.
5. `fifty.pdf` in Organize at 360px: only thumbnails near the screen are drawn, the page answers a tap within 200 ms while they are, a page moves by dragging and by keyboard, and memory of far canvases is let go.
6. PDFs dropped on Home reach the tool picked in the hub.
7. Home asks for no PDF code. In the built app there are no CSP errors, and everything pdf.js fetches comes from our own origin.
- `shell.spec.ts` size and axe checks cover the hub with files waiting, and all three pages with files, results and an error.
- Look at every page yourself at 320, 390 and 1280px. `check:bundle` and `check:design` pass.
