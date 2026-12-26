# M2 round 2, implementer A: queue scheduler and file helpers

**Goal.** Run a batch reliably, whatever engine is behind it, and hand the results to the user.
**Read** §5 and §7.2 only. **Contract:** `src/queue/contracts.ts`, `src/queue/types.ts`, and the signatures already in the stub files below: keep them exactly. **E2E_PORT=4273**

## Files you own
- `src/queue/scheduler.ts`, `src/queue/store.ts`
- `src/lib/zip.ts`, `share.ts`, `filenames.ts`, `wakelock.ts`, `unload.ts`
- `tests/unit/scheduler.test.ts`, `queue.test.ts`, `zip.test.ts`, `share.test.ts`, `filenames.test.ts`, `wakelock.test.ts`, `unload.test.ts`

## Build
- Concurrency per §7.2, by engine and not by page: video and audio share one ffmpeg slot; pictures up to 4; PDF tools 1. `startRun`'s `concurrency` can only lower the limit.
- A starting job becomes `converting` with `progress: null` and `startedAt`; `onProgress` clamps to 0-99; `done` sets 100. Late progress or results from a cancelled or removed job are ignored.
- One failure never stops the batch. `ConversionError` gives its message and log. Any other error gives the `UNREADABLE` message, with the error text as the log.
- Removing a running job, or clearing the tool, aborts it. A cancelled job frees its slot only once its runner has settled.
- Output names come from `outputName`, unique within the tool, and stay unique when jobs finish at the same moment.
- While anything runs: hold a wake lock (re-request it when the page becomes visible again; ignore refusal or lack of support) and warn on `beforeunload`. Release both when the last run ends, including after cancel.
- `zipFiles`: `client-zip`, loaded by dynamic import. `saveFile` must not release its URL before the browser has read it.
- Share: a file needs its correct MIME type for iOS to offer Photos, so set the type on the `File` you build.

## Acceptance
- Unit tests with fake runners for every rule above, including: 10 jobs with a limit of 4 never exceed 4 at once; video and audio never overlap; files added mid-run are converted; cancel one; cancel all; remove while running; failure in the middle; same output name twice; both locks released on every way out.
- `zip.test.ts` reads the zip back and checks names and bytes.
