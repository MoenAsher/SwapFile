# M3 round 1, implementer A: ffmpeg engine

**Goal.** Load ffmpeg reliably, look inside a file, and run one command at a time with honest progress, cancel and failures.
**Read** §6.1 (smart path), §7.1, §7.3 and §7.4 only. **Contract:** `src/engines/ffmpeg/types.ts`, `src/config.ts`, `src/lib/errors.ts`. **E2E_PORT=4273**

## Files you own
- `src/engines/ffmpeg/`: `client.ts`, `loader.ts`, `ffmpeg.worker.ts`, `probe.ts`, `progress.ts`, `files.ts` (mounting and reading output)
- `tests/unit/ffmpeg-*.test.ts`, `tests/engine/ffmpeg.spec.ts`, `tests/fixtures/probe-logs/`

Implementer B owns `buildFfmpegArgs.ts`, `presets.ts` and `lib/memory.ts` in parallel. Write literal args in your tests.

## Already tried with core 0.13.0, in Chromium and WebKit
Works: `FFmpeg` from `@ffmpeg/ffmpeg` on the main thread, `load({ coreURL, wasmURL })` with blob URLs, WORKERFS, `ffprobe -print_format json` (JSON arrives as `stdout` log lines), libx264, VP9, Opus, GIF. `ffmpeg -i` without an output returns 1 and still logs the streams.
Watch out: progress events can go backwards. One log message can hold several lines split by `\r`. In mt logs, lines from threads interleave. `content-length` is the compressed size, so use `bytes` from the config.

## Build
- `client.ts` exports `createFfmpegEngine: CreateFfmpegEngine`. `ffmpeg.worker.ts` is only the worker entry: it imports `@ffmpeg/ffmpeg/worker`, and you pass its URL as `classWorkerURL` so that Vite builds it. Don't write a second worker protocol.
- `loader.ts`: picks mt when `crossOriginIsolated` and `SharedArrayBuffer` exist, otherwise st. Downloads js and wasm (and `worker` when the config has one) with byte progress, checks each SHA-256, then makes blob URLs. Starting mt gets 15 s, counted after the download; on timeout or failure it terminates, uses st, and remembers that in `localStorage`, keyed by core version. A failed download, wrong hash or offline device is **not** remembered and never falls back: it is a `failed` status and a plain `ConversionError` ("The video engine couldn't be downloaded. Check your connection and try again."). `localStorage` may throw. Release the blob URLs when they are no longer needed; keep the downloaded bytes reusable so that a reload after cancel doesn't download again.
- `probe.ts`: built-in ffprobe first; if it fails, returns nonsense or isn't there, `ffmpeg -i` and the log parser. The parser is a pure exported function. `interlaced` comes from `field_order` or the "top first"/"bottom first" text. Skip attached pictures. No audio and no video means `UNREADABLE`.
- `files.ts`: mount with WORKERFS `blobs: [{ name: 'input', data: file }]` so the path is always `INPUT_PATH`; if mounting fails, `writeFile`. Read the output in chunks with `open`/`read` into a Blob of parts, so there is never one huge buffer; delete and unmount on every way out, including failure. Set the type from `OUTPUT_MIME`.
- `progress.ts`: percent from the progress event's `time` (microseconds) against `duration`, falling back to `time=` in the log. Clamped to 0-99, never goes back.
- Cancel terminates the core and rejects at once with AbortError; the next call reloads it. Queued probes survive this. An already aborted signal never starts work.
- Out of memory (`memory access out of bounds`, `Cannot enlarge memory`, `OOM`, `Array buffer allocation failed`, a worker crash and similar): reset the engine and reject with a `ConversionError` whose message is the exported `OUT_OF_MEMORY` constant. The page replaces it with the §7.4 text, because that needs the file size. Any other non-zero exit rejects with `UNREADABLE`. Every error's `log` is the last 40 or so log lines. Nothing may ever hang.
- The next job after any failure must work.

## Acceptance
- `tests/fixtures/probe-logs/`: real `ffmpeg -i` logs, saved from the wasm core or desktop ffmpeg, for H.264, HEVC, AC-3, AAC, interlaced (both field orders), a file with cover art, a file with no sound, and a rotated phone clip. Add a script or a README line saying how each was made. Unit tests parse every one.
- Unit tests with a fake `FFmpeg`: mt and st choice, timeout fallback and that it is remembered, download failure is not remembered, wrong hash, monotonic progress, abort during load, probe and run, out of memory, a probe queued behind a cancelled run, cleanup after failure.
- `tests/engine/ffmpeg.spec.ts` on both browsers, with `serveCore(context)` from `tests/support/ffmpeg-core.ts`: probe `sample.mts`, `sample-188.mts`, `clip.mp4`, `hevc.mp4`; the log-parser fallback gives the same answer as ffprobe on all four; a copy run gives a playable MP4; cancel mid-encode, then a second run works; a corrupt file rejects with `UNREADABLE` and the next one converts; both mt and st run.
- `npm run e2e:engine` passes, existing image tests included.
