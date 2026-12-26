# M2 round 1, implementer A: image engine

**Goal.** Convert one picture off the main thread, correctly oriented, with location data stripped.
**Read** §6.2 and §7.3 only. **Contract:** `src/engines/image/types.ts`, `src/lib/errors.ts`. **E2E_PORT=4273**

## Files you own
- `src/engines/image/` (all except `types.ts`): `client.ts`, `image.worker.ts`, `convert.ts`, `heic.ts`, `encode.ts`, `resize.ts`, `metadata.ts`, `piexifjs.d.ts`
- `src/lib/detect.ts`, `tests/unit/detect.test.ts` (only if §6.2 needs a fix there)
- `tests/unit/image-*.test.ts`, `tests/engine/*.spec.ts`

## Build
- `client.ts` exports `createImageEngine: CreateImageEngine`. Pool of `min(4, hardwareConcurrency)` workers, started on first use. Each worker runs one job at a time. Aborting terminates that job's worker and replaces it lazily.
- `convert.ts` holds the pipeline and takes its canvas as a dependency, so the worker (OffscreenCanvas) and the main-thread fallback share it. The fallback has concurrency 1.
- Errors crossing Comlink lose their class and fields. Return a plain result union from the worker and rebuild `ConversionError` in the client. Use `UNREADABLE` for undecodable input. A worker crash rejects its job; it must never hang.
- Decode: HEIC by signature (reuse `sniff` in `lib/detect.ts`) through `heicTo({ type: 'bitmap' })` from **`heic-to/csp`** (the default build breaks our CSP). Everything else through `createImageBitmap` with `imageOrientation: 'from-image'`. libheif already applies rotation: never rotate HEIC twice.
- SVG can't be decoded by `createImageBitmap(blob)`, and workers have no `Image`: rasterise it on the main thread, then use the same pipeline. Handle an SVG with only a `viewBox`.
- A HEIC with several top-level pictures: convert the primary one and set `note`. No note for a normal single photo; grid tiles and thumbnails don't count. If the library can't tell you, parse the HEIF boxes for this.
- Encode: JPG and PNG by canvas. WebP by canvas, but check the returned blob's type: Safari silently gives PNG, so use `@jsquash/webp` then. AVIF by `@jsquash/avif`; its multi-thread build starts nested workers, so confirm it works both with and without cross-origin isolation.
- JPG output paints `background` first. Other formats keep transparency.
- Metadata: every output is stripped. With `keepMetadata` and JPG output, copy only date and camera tags from JPG or HEIC input. Never copy GPS, MakerNote or the thumbnail. Set orientation to 1. In HEIC, the block is the `Exif\0\0` marker followed by a TIFF header; ignore the bare `Exif` item type.
- Close bitmaps and shrink canvases when done. `heic-to`, jSquash and piexif load by dynamic import, on first need.

## Fixtures (`tests/fixtures`, already committed)
Upright, `photo.jpg` and `photo.heic` are 60x80: red top-left, green top-right, blue bottom-left, white bottom-right. Both hold GPS, date and camera tags. `transparent.png` is 64x64, left half red, right half clear.

## Acceptance
- Unit (Node): resize maths, metadata keep and strip on both real fixtures, encoder choice, the client's abort, crash and error paths with a fake worker.
- `E2E_PORT=4273 npm run e2e:engine` on Chromium and WebKit. In `page.evaluate`, import `/src/engines/image/client.ts` from the dev server. Prove by decoding pixels: JPG and HEIC come out 60x80 with the right corner colours; resize to 40 gives 30x40; all four outputs have the right signature; transparent PNG to JPG uses the background and to WebP/AVIF keeps alpha; the output has no GPS with `keepMetadata` on and off; the fallback works with `OffscreenCanvas` deleted; a corrupt file rejects with `UNREADABLE` and the next one still converts.
