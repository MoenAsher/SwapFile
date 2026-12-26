# M3 round 2, implementer A: running video jobs

**Goal.** Connect the ffmpeg engine to the queue: one engine for the app, files looked into as they arrive, and an honest warning before a clip that may not fit in memory.
**Read** §5 (Rules), §7.1, §7.2, §7.4 only, and "Components" in `docs/design-xp-addendum.md`. **Contract:** `src/features/media/contracts.ts`, `src/engines/ffmpeg/types.ts`, `src/queue/contracts.ts`. **E2E_PORT=4273**

## Files you own
- `src/features/media/` (all except `contracts.ts`; keep the exported names in the stand-ins)
- `src/queue/scheduler.ts`, `src/lib/wakelock.ts`, `src/lib/unload.ts` (only if a rule below needs a fix)
- `src/engines/ffmpeg/` (all except `types.ts`), only for a defect you find
- `tests/unit/media-*.test.ts`, `tests/unit/scheduler.test.ts`, `tests/engine/media.spec.ts`

Implementer B is building the Video page, `ToolPage` and every other component in parallel. Don't touch those.

## Build
- `engine.ts`: follow `src/features/pictures/engine.ts`: dynamic import, one engine for the whole app, released when the page is closed and no video or audio run is using it. The status store must not import the engine, so nothing of it reaches Home. A failed download shows as `failed`, and the next visit or Convert tries again.
- Probing: one file at a time, as files arrive. A file that can't be read stays "Waiting" and fails with the usual message when converted. Removing a file drops its probe. Never probe a job that is already converting.
- `runner.ts`: probe if needed, `buildFfmpegArgs`, run, return the blob and its extension. Progress goes to `onProgress`. Map `OUT_OF_MEMORY` to `tooLargeMessage` with the file's real size, keeping the log.
- A fast-copy trim whose start isn't at a keyframe can lose the whole picture (it happens on `sample.mts`, which has one keyframe). After a copy run with a trim start, probe the result: if the source had a picture and the result has none, convert the file again with a re-encode and set the note "Re-encoded, because this clip can't be cut without it."
- `useMemoryGuard.tsx`: `MessageDialog`, tone "warning", one dialog for the whole batch, naming the largest file when several are too big. Text from `tooLargeMessage`, button "Try anyway". Skip files with no probe unless their size alone is over the limit. Say phone or tablet from `navigator.userAgentData?.mobile`, else the user agent, else a Mac with touch points (iPads say they are Macs).
- Confirm that a video run holds one slot, the wake lock and the unload warning, and that Video and Audio share that slot. Add only tests that are missing.

## Acceptance
- Unit tests for each rule, with a fake engine: engine shared and released, probe order and removal, retry after failure, out-of-memory text, the re-encode retry and its note, guard answers (fits, Try anyway, Cancel, Escape), tray text for every status.
- `tests/engine/media.spec.ts`, with `serveCore(context)`: through the real scheduler in the dev server, `sample.mts` converts, a cancelled clip is followed by one that converts, a corrupt file fails and the batch goes on, and a fast trim starting at 1 s still has a picture.
