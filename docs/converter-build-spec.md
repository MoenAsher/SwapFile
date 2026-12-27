# Swapfile — build specification (v1)

> Name: **Swapfile**, one capital. Lowercase `swapfile` in identifiers. It appears only in `src/config.ts`, the manifest and the header.

A mobile-first web app that converts videos, pictures, PDFs and audio **entirely in the browser**. No server, no uploads, no accounts. It's hosted as a static site on Cloudflare Workers (static assets, and one tiny handler that turns away misdirected shares, §3).

The main job: getting AVCHD (`.MTS` / `.M2TS`) clips off a digicam and onto a phone as MP4/MOV quickly, with no computer.

---

## 1. Goals and non-goals

**Goals**
- Batch-convert AVCHD video to MP4/MOV on a phone in seconds by remuxing the video stream instead of re-encoding it.
- Picture conversion with HEIC → JPG/PNG/WebP/AVIF and the common reverse directions.
- iLovePDF-style PDF tools that run without a server.
- Audio conversion and extraction.
- A calm, hand-made-looking UI that works one-handed on a 320px phone.
- Files never leave the device. Safe for friends to use.

**Non-goals (v1)**
- Office documents (DOCX/XLSX/PPTX ↔ PDF). These need LibreOffice on a server, so they're planned for v2 (see §13).
- Encoding to HEIC (JPG → HEIC). Browsers can't encode HEIC, and it needs a libheif + x265 WASM build, so it's v2.
- Accounts, history synced across devices, cloud storage.
- Video editing beyond basic options (no timeline, no multi-clip joins in v1).

---

## 2. Tech stack

| Concern | Choice |
|---|---|
| Framework | React 18 + TypeScript (strict), Vite |
| Routing | React Router (browser history) + `_redirects` SPA fallback |
| State | Zustand (one store for the job queue, one for settings) |
| Workers | Web Workers via Comlink, one worker per engine |
| Video / audio engine | `@ffmpeg/ffmpeg` + `@ffmpeg/util`, `@ffmpeg/core-mt` with `@ffmpeg/core` single-thread fallback (pin exact versions) |
| HEIC decode | `heic-to` |
| Image encode | Canvas / `OffscreenCanvas` for JPG/PNG/WebP; `@jsquash/avif` for AVIF; `@jsquash/webp` optional for better WebP |
| PDF | `pdf-lib` (edit/assemble), `pdfjs-dist` (render thumbnails and PDF → image) |
| Zip | `client-zip` (streaming) or `fflate` |
| PWA | `vite-plugin-pwa` (Workbox) |
| Icons | Lucide (actions only, see §9) |
| Testing | Vitest (unit), Playwright (e2e, mobile viewports) |
| Lint/format | ESLint + Prettier |

No CSS framework. Use plain CSS modules or vanilla-extract with a token file. Tailwind is allowed only if its defaults are fully overridden by the tokens in §9. Don't use a component kit (MUI, shadcn defaults, etc.), because they carry the generic look.

---

## 3. Hosting constraints (Cloudflare Workers static assets)

1. **25 MiB per-file limit.** The ffmpeg core `.wasm` (~31 MB) cannot be bundled. Load it at runtime from a pinned jsDelivr URL with `toBlobURL()`. Option B: host it on Cloudflare R2 behind a custom domain with CORS and `Cross-Origin-Resource-Policy: cross-origin`. Keep the core URL in `src/config.ts` so it's a one-line switch.
2. **Cross-origin isolation** for the multi-threaded core. `public/_headers`:

```
/*
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Embedder-Policy: require-corp
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Content-Security-Policy: default-src 'self'; script-src 'self' 'wasm-unsafe-eval' blob:; worker-src 'self' blob:; connect-src 'self' https://cdn.jsdelivr.net; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'

/assets/*
  Cache-Control: public, max-age=31536000, immutable
```

3. `wrangler.jsonc` sets `not_found_handling` to `single-page-application`, so every route serves `index.html`. No `_redirects`: Workers rejects `/* /index.html 200` as an infinite loop.
4. Self-host the fonts (woff2 in `/public/fonts`). No Google Fonts requests, because they'd break COEP and leak visits.
5. **No backend.** The only code on the server is `worker/index.ts`, which runs for `/share` alone. A share from Android arrives there only if the site's data was cleared, so that no service worker could take it. It answers a POST at once with a 303 to `/share?reopen=1` and never reads, logs or stores the body. Observability is off in `wrangler.jsonc`.

---

## 4. Information architecture

```
/                 Home: "What do you want to convert?"
/video            Video converter
/pictures         Picture converter
/pdf              PDF tools hub
/pdf/merge        Merge PDFs
/pdf/split        Split PDF
/pdf/organize     Reorder / rotate / delete pages
/pdf/from-images  Images → PDF
/pdf/to-images    PDF → JPG/PNG
/pdf/compress     Compress PDF
/pdf/number       Add page numbers
/pdf/watermark    Text watermark
/audio            Audio converter / extractor
/about            Privacy, how it works, engine status, clear cache
```

**Home:** four large tiles in a 2×2 grid on phones and a row of 4 on desktop: **Videos, Pictures, PDFs, Audio**. Each tile shows its name and one plain line ("MTS, MOV, MP4 and more"). Below the tiles, a single drop zone ("Or drop any file here") detects the type and routes to the right tool with the files already loaded.

---

## 5. Shared tool flow (all converters)

Every tool uses the same three-step layout so users learn it once:

1. **Add files.** Drop zone + "Choose files" button (`<input type="file" multiple accept=…>`). On mobile, the button is the main control. Show the file list immediately with name, size, type and a thumbnail (video poster frame, image preview, PDF first page).
2. **Choose output.** A format selector (segmented control of 3–5 common targets) and a **preset** selector. An "Advanced" disclosure holds codec/quality/size options. Settings apply to the whole batch by default; any row can override with "Customise this file".
3. **Convert.** A sticky bottom action bar: "Convert 6 files", replaced by overall progress while running. Each row shows its own status: `Waiting → Preparing → Converting 43% → Done / Failed`, with elapsed time and an ETA once stable.

**Results:** each finished row offers **Save** (download), **Share** (`navigator.share({ files })`, shown only when `navigator.canShare` passes; on iOS this is the path to Photos) and **Preview**. A batch action, **Download all (.zip)**, appears when 2+ files are done. "Clear" empties the list and revokes object URLs.

**Rules**
- Output filename: `<original-base>.<new-ext>`. On collision, add ` (2)`.
- Cancel any job, or the whole batch. Cancelling ffmpeg = `ffmpeg.terminate()`, then reload the core lazily for the next job.
- One failure never stops the batch. Failed rows show a one-line human reason plus a "Details" toggle with the raw log tail.
- If the page reloads during a video or audio conversion, say which files weren't finished and offer to re-add them with the same settings. In Safari, also offer "safer mode": re-encodes on the single-threaded core, remembered per device, with a toggle on About.
- Keep the screen awake during long video jobs (`navigator.wakeLock.request('screen')`, released on finish). Warn on `beforeunload` while jobs run.
- Warn before starting if the total input is likely to exceed device memory (see §7.4).

---

## 6. Feature matrix

### 6.1 Video

**Input:** MTS, M2TS, MP4, MOV, MKV, AVI, WEBM, 3GP, M4V, MPG.
**Output:** MP4 (H.264/AAC), MOV (H.264/AAC), MKV, WEBM (VP9/Opus, marked "slow"), GIF, plus "Audio only" (the files stay on the Video page, which then shows the audio presets).

**Presets**
| Preset | Behaviour |
|---|---|
| **Fast — keep quality** (default) | Remux: copy video, convert audio to AAC only if needed. Seconds per clip. |
| Smaller file | Re-encode H.264 CRF 26, `-preset veryfast`, AAC 128k |
| 1080p / 720p / 480p | Re-encode with scale, keep aspect ratio. The number is the **short side** after rotation: 720p is 1280x720, or 720x1280 when upright (`scale=-2:720` or `scale=720:-2`) |
| GIF | 480px wide, 12 fps, palette pass |

**Advanced:** resolution, CRF (18–32 slider labelled "Better quality ↔ Smaller file"), frame rate (keep/30/25), **Deinterlace** toggle, mute audio, audio bitrate, trim start/end (simple time inputs; uses `-ss`/`-to` with stream copy when on the fast path).

**Smart path (required).** Before each job, read stream info by running `ffmpeg -i input` and parsing the log (or use `ffprobe` if the pinned version exposes it). Then:

- Video is H.264 or HEVC, target is MP4/MOV, and no scale/fps/deinterlace/CRF option is set → `-c:v copy`.
- Audio is AAC → `-c:a copy`. Otherwise (AC-3 is typical on AVCHD) → `-c:a aac -b:a 192k`.
- MP4/MOV outputs always get `-movflags +faststart`. HEVC copied into MP4/MOV gets `-tag:v hvc1` so iOS plays it.
- AVCHD 1080i is interlaced. The fast path keeps it as-is, which phones play fine. The Deinterlace toggle forces a re-encode with `-vf yadif`. Once the probe finds an MTS clip interlaced, show a hint below the file list: "Looks combed on motion? Turn on Deinterlace (slower)."
- Show which path a row will take: a small "Fast copy" or "Re-encode" label so the user knows why one file is slow.

All command building lives in one **pure function** `buildFfmpegArgs(probe, settings): string[]` with full unit tests (§12).

### 6.2 Pictures

**Input:** HEIC/HEIF, JPG, PNG, WebP, AVIF, GIF (first frame), BMP, SVG (rasterised).
**Output:** JPG, PNG, WebP, AVIF.

- HEIC detection by signature (`isHeic`), not by extension alone. iPhones sometimes send HEIC named `.jpg`.
- Multi-image HEIC (bursts/Live): convert the primary image only; note it in the row.
- Options: quality slider (JPG/WebP/AVIF, default 85), resize by max edge (Original / 4096 / 2048 / 1080 / custom), background colour when PNG transparency is flattened to JPG.
- **Metadata:** default **strip EXIF** (privacy: removes GPS) with a toggle "Keep date & camera info" (JPG only, using `piexifjs`). Explain this in one line in the UI.
- Respect EXIF orientation when drawing to canvas (`createImageBitmap(blob, { imageOrientation: 'from-image' })`).
- Run up to `min(4, navigator.hardwareConcurrency)` image jobs in parallel, in a worker with `OffscreenCanvas`. Fall back to the main thread where `OffscreenCanvas` is missing.

### 6.3 PDF tools

| Tool | Notes |
|---|---|
| Merge | Drag to reorder files; output one PDF |
| Split | By ranges (`1-3, 5, 8-10`), every N pages, or every page; multiple outputs → zip |
| Organize | Thumbnail grid of all pages: drag to reorder, rotate 90°, delete, select-many |
| Images → PDF | Page size: Fit image / A4 / Letter; margin: none/small; orientation auto; accepts HEIC (decoded first) |
| PDF → images | JPG or PNG, scale 1×/2×/3× via pdf.js; one zip per PDF |
| Compress | Two honest modes: **Light** (pdf-lib re-save with object streams; small gains) and **Strong** (re-render pages as JPEG at chosen DPI; warn: "Text will no longer be selectable") |
| Page numbers | Position (6 options), start number, font size |
| Watermark | Text, opacity, rotation, size, all pages or a range |

- Encrypted PDFs: detect and show "This PDF is password-protected. Unlocking is not supported." No bypassing.
- Thumbnails render lazily (IntersectionObserver) at low scale so 200-page PDFs stay responsive.
- PDFs that open without a password but restrict copying or printing are refused with the same message.
- Merge, Split and Organize turn form fields into plain text (a value the built-in font can't draw stays a field), and drop bookmarks and links within the document. Web links stay. A page left out must not leave its content in the file.
- Neither Compress mode returns a bigger file: the original comes back with "Already well compressed." Strong tries once more at a lower JPEG quality first.
- Watermarks take Western European letters only, because the built-in PDF fonts have no others.
- Location and other metadata are removed from pictures put into a PDF.
- pdf.js draws only while the tab is visible, so PDF → images and Strong pause in the background.

### 6.4 Audio

**Input:** MP3, WAV, M4A, AAC, OGG, OPUS, FLAC, AC3, AMR, WMA, plus any video (extract audio).
**Output:** MP3, M4A (AAC), WAV, FLAC, OGG (Opus).
**Tags:** title and artist are kept where the format has room for them, cover art in MP3 and M4A only.
**Options:** bitrate (96/128/192/256/320), mono/stereo, sample rate (keep/44.1k/48k), trim, normalise loudness (`loudnorm`, marked "slower").
Same ffmpeg worker and queue as video.

---

## 7. Engine architecture

```
src/
  app/            routes, layout, providers
  components/     DropZone, FileRow, FormatPicker, PresetPicker, BottomBar, Sheet, Toast…
  features/
    video/        VideoPage, settings, presets.ts
    pictures/
    pdf/          one folder per tool
    audio/
  engines/
    ffmpeg/       ffmpeg.worker.ts, loader.ts, buildArgs.ts, probe.ts, progress.ts
    image/        image.worker.ts, heic.ts, encode.ts
    pdf/          pdf.worker.ts, pdfjs.ts
  queue/          store.ts (Zustand), scheduler.ts, types.ts
  lib/            zip.ts, share.ts, filenames.ts, memory.ts, detect.ts, wakelock.ts
  styles/         tokens.css, base.css
  config.ts
public/
  _headers  fonts/  icons/  manifest overrides
tests/
  unit/  e2e/  fixtures/
```

### 7.1 Loading
- Each engine is **lazy-loaded** when its tool route mounts, never on Home.
- The ffmpeg loader picks `core-mt` when `self.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined'`. Otherwise it uses `core` (single thread). If `core-mt` fails to initialise or doesn't finish within 15 s, it falls back to single thread and remembers that in `localStorage` for the device.
- Show engine state in the tool header: "Loading video engine (31 MB, first time only)…" with a progress bar (stream the fetch to measure bytes). After the first load, Workbox serves it from Cache Storage.
- Show a quiet "Slow mode" chip with a tooltip when running single-threaded.

### 7.2 Queue and scheduler
- `Job { id, tool, file, settings, status, progress, startedAt, output?: { blob, name, url }, error?: { message, log } }`.
- ffmpeg jobs: **concurrency 1** (memory). Image jobs: up to 4. PDF jobs: 1.
- Progress: parse ffmpeg `progress`/`time=` events against the probed duration. Clamp to 0–99 until the output is read, then 100.

### 7.3 File I/O
- Mount inputs with **WORKERFS** (`ffmpeg.mount('WORKERFS', { files: [file] }, '/in')`) so large inputs aren't copied into MEMFS. Fall back to `writeFile` when unsupported.
- Read output, wrap it in a `Blob`, then delete it from the FS (`deleteFile`, `unmount`) right away.
- Revoke object URLs on row removal and on Clear.

### 7.4 Memory guard (`lib/memory.ts`)
- Estimate need ≈ input size (with WORKERFS) or 2× (without) plus the expected output.
- Soft limits: **1.2 GB on iOS/Android**, **2 GB desktop** per ffmpeg job (`navigator.deviceMemory` used when present).
- Above the limit: a warning before starting ("This 2.8 GB clip may be too large for your phone's browser. Try 'Fast — keep quality', or convert on a computer.") with "Try anyway".
- The warning says "clip" for a video and "file" for a sound.
- An ffmpeg job with no log line or progress for 3 minutes is stuck: stop the engine, mark the row failed with "This file stopped responding and was skipped.", load the engine again for the next file, and go on with the batch.
- On a crash / OOM (worker error or `RuntimeError: memory access out of bounds`), mark the row failed with that same plain message and reset the engine.

---

## 8. PWA and mobile specifics

- Installable (manifest name, short_name, theme colour from tokens, maskable icons).
- Precache the app shell. Runtime-cache the ffmpeg core and other WASM with `CacheFirst`, versioned by the pinned URL.
- **Android Share Target**: `share_target` in the manifest (POST, multipart, `files` accepting `video/*, image/*, application/pdf, audio/*`). The service worker stores the shared files in IndexedDB and routes to the right tool. Not supported on iOS; that's fine.
- `accept` attributes per tool. For video include `.mts,.m2ts,video/*`. On iPhone and iPad, tools that take video have no `accept` at all: Files greys out `.mts` even when it is listed. Other files are refused by signature with a plain message. iOS Files often reports MTS with an empty MIME type, so detect by extension + signature (`0x47` sync byte at offsets 4 and 196 for 192-byte M2TS packets).
- Short help line on the video page: "Camera files are in PRIVATE/AVCHD/BDMV/STREAM on the SD card. Use a USB-C card reader."
- Large tap targets, sticky bottom bar within thumb reach, bottom sheets for settings on phones and a side panel at ≥1024px.

---

## 9. Design direction (no AI look)

> **Read [`design-xp-addendum.md`](design-xp-addendum.md) first.** It replaces the **Feel**, **Colour tokens**, **Components** and **Avoid** parts of this section, and wins wherever the two disagree. The app is dark-only. The hard rules, type, motion and copy rules below still apply.

**Feel:** a well-made tool from a small independent workshop. Calm, plain, precise. Think of a good label printer or a train timetable, not a SaaS landing page.

### Hard rules
- Mobile first from 320px; no horizontal scroll; tap targets ≥ 48px; inputs ≥ 16px text.
- Fluid type and spacing with `clamp()`. Test at 320, 375, 768, 1024, 1280 and phone landscape.
- **Banned fonts:** Inter, Poppins, Figtree, DM Sans, Plus Jakarta Sans, Manrope, Outfit, Space Grotesk; no serif-italic two-colour headlines.
- Sentence-case headings. At most one emphasised word per page, by colour only.

### Type
- Headings: **Archivo** (600–700, slightly condensed widths available).
- Body / UI: **Public Sans** (400/500).
- Filenames, sizes, timings: **IBM Plex Mono** (400). Gives the queue a precise, tool-like texture.
- Scale: `--step-0: clamp(1rem, 0.96rem + 0.2vw, 1.0625rem)` up to `--step-4` for the home heading.

### Colour tokens (`styles/tokens.css`)
```css
:root {
  --paper: #F6F4EF;      /* page background, warm off-white */
  --surface: #FFFFFF;    /* tiles, rows, sheets */
  --ink: #1C1B19;        /* primary text */
  --ink-2: #5A574F;      /* secondary text (≥4.5:1 on paper) */
  --line: #DDD8CC;       /* hairlines */
  --accent: #C2410C;     /* burnt orange: primary buttons, focus, progress */
  --accent-ink: #FFFFFF;
  --ok: #2F6B3A;  --warn: #8A5A00;  --err: #A12A1F;
  --band: #23211D;       /* dark feature band (About, footer) */
  --radius: 4px;
}
@media (prefers-color-scheme: dark) {
  :root {
    --paper: #151412; --surface: #1E1D1A; --ink: #EEEAE1; --ink-2: #A8A397;
    --line: #34322D; --accent: #F07A3E; --accent-ink: #151412; --band: #0E0D0C;
  }
}
```
Verify every text/background pair is ≥ 4.5:1 and adjust values if any pair fails.

### Components
- **Tiles** (home): flat `--surface`, 1px `--line` border, 4px radius, no shadow. Large label bottom-left, one-line description, a small format list in mono. Hover/focus: border becomes `--ink`, nothing moves.
- **File rows:** a list, not cards. Thumbnail 48px square, name (mono, middle-ellipsis), size + type, status on the right. Progress is a 2px accent bar along the row's bottom edge.
- **Segmented control** for formats; **plain radio list** for presets with a one-line explanation each.
- **Buttons:** solid accent for the primary action, outlined ink for secondary, text links underlined. 4px radius.
- **Bottom sheet** (phones) for settings: plain surface, top hairline, grab handle; no blur.
- Icons (Lucide, 20px, 1.5 stroke) **only on actions**: add, download, share, trash, rotate, cancel, settings. No icons on headings or tiles.

### Avoid
Gradients, glows, blobs, glassmorphism, big soft shadows, hover lift, emoji, sparkles, confetti on completion, eyebrow labels over every heading, giant numbered steps, invented stats ("10M files converted"), scroll-triggered animation.

### Motion
150 ms colour/opacity transitions; sheet slide 200 ms ease-out; progress bars animate width only. Everything off under `prefers-reduced-motion`.

### Copy
Short, specific, friendly. Examples:
- Home heading: "What are you converting?"
- Drop zone: "Drop files here, or choose them from your phone."
- Privacy line (footer + About): "Your files stay on this device. Nothing is uploaded."
- Empty queue: "No files yet."
- Done: "6 files ready." (not "Success! 🎉")
- Errors: "This file couldn't be read. It may be damaged or in a format we don't support yet."
Avoid em dashes and the words seamless, elevate, journey, tailored, unlock, empower, effortless.

---

## 10. Accessibility

- Full keyboard use; visible 2px accent focus ring; logical tab order through the queue.
- Drop zone is a real `<button>` + hidden input. Drag-and-drop is an enhancement, not a requirement.
- `aria-live="polite"` region announces job completions and failures; progress bars use `role="progressbar"` with values.
- Reorder in Merge/Organize must work without dragging (move up/down buttons).
- Lighthouse accessibility 100.

---

## 11. Privacy and security

- No analytics in v1, or Cloudflare Web Analytics only (cookieless). No third-party scripts besides the pinned engine URL in CSP `connect-src`.
- Pin exact versions of every engine URL; consider Subresource-Integrity-style hash checks on the fetched core (compare SHA-256 after fetch before `toBlobURL`).
- Never log file contents; logs shown to the user are ffmpeg stderr only.
- About page: one plain-language paragraph on how it works, a "Clear cached engines" button (deletes Cache Storage + IndexedDB), and the open-source licences (ffmpeg.wasm is LGPL/GPL depending on build; include notices and a link to sources).

---

## 12. Testing and acceptance

### Unit (Vitest)
- `buildFfmpegArgs`: at least these cases: MTS H.264+AC-3 → MP4 fast (copy video, AAC audio, faststart); MP4 H.264+AAC → MOV (full copy); HEVC → MP4 copy (adds `hvc1`); deinterlace forces re-encode with `yadif`; 720p preset scales with `-2:720`; mute drops audio; trim on fast path; GIF palette pipeline; audio-only extraction per format.
- Probe-log parser against saved real logs (H.264, HEVC, AC-3, AAC, interlaced flags).
- Filename collision logic, page-range parser for Split (`"1-3, 5, 8-"`), memory estimator.

### Fixtures
Generate small fixtures with desktop ffmpeg and commit them (< 2 MB each):
```
ffmpeg -f lavfi -i testsrc2=size=1920x1080:rate=25 -f lavfi -i sine=frequency=440 -t 3 \
  -c:v libx264 -flags +ildct+ilme -c:a ac3 -f mpegts tests/fixtures/sample.mts
```
Plus an HEIC photo, a transparent PNG, a 3-page PDF, an encrypted PDF, an MP3 and an M4A.

### E2E (Playwright)
- Viewports: 360×780 (Android), 390×844 (iPhone), 1280×800.
- Flows: MTS → MP4 fast path produces a playable file whose video stream is unchanged; HEIC → JPG batch of 3 then zip download; Merge 2 PDFs → page count 2+3; Split by range; cancel mid-job; failure on a corrupt file doesn't stop the batch.
- Run the suite with COOP/COEP headers on (`vite preview` with headers configured) and once without, to prove the single-thread fallback.

### Manual device checks
iPhone Safari (latest iOS), Android Chrome, desktop Chrome/Firefox/Safari. Specifically confirm: Share → "Save Video" lands in iOS Photos; a real camera MTS of 1 GB+ converts on the phone via the fast path.

### Acceptance criteria (v1 is done when)
1. A real AVCHD clip converts to MP4 on an iPhone and an Android phone and plays in the native gallery with sound.
2. A batch of 10 clips runs unattended with per-file progress and no UI freezes.
3. HEIC → JPG works for 20 photos in one batch, orientation correct, GPS stripped by default.
4. All eight PDF tools work on a 50-page PDF on a phone.
5. Works with no network after first visit for any engine already loaded once.
6. Lighthouse mobile on Home: performance ≥ 90; accessibility, best practices, SEO = 100. Initial JS ≤ 150 KB gzipped.
7. No banned fonts, gradients or shadows in the shipped CSS (grep check in CI).

---

## 13. Milestones

1. **Scaffold:** Vite + React + TS, routing, tokens, fonts, `_headers`, layout, Home, shared DropZone/FileRow/BottomBar/Sheet, queue store. Deploy a preview.
2. **Pictures:** image worker, HEIC decode, encoders, metadata, zip, share.
3. **Video:** ffmpeg loader (mt/st), probe, `buildFfmpegArgs` + tests, smart path, progress, cancel, memory guard, wake lock.
4. **Audio:** presets on the same ffmpeg worker.
5. **PDF:** pdf worker, pdf.js thumbnails, the eight tools.
6. **PWA + polish:** service worker caching, share target, About page, accessibility pass, Lighthouse, device testing, production deploy.

## 14. v2 backlog (not now)
- Office ↔ PDF via a small Gotenberg (LibreOffice) container on a VPS or Cloudflare Containers, called from a Pages Function; files deleted after conversion.
- HEIC/AVIF encoding via a libheif + x265 WASM build.
- Video join/concat, rotate, crop; subtitle burn-in.
- PDF OCR (tesseract.js), PDF sign, PDF password protect.
- Optional per-device history in IndexedDB.
