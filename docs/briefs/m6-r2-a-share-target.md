# M6 round 2, implementer A: Android share target

**Goal.** Sharing files to Swapfile from another Android app opens the right tool with the files in its list.
**Read** §5, §8 and §11 of the spec. **Contract:** `src/pwa/messages.ts` (`SHARE_PATH`, `SHARE_FIELD`), `src/pwa/sharedFiles.ts`, `takeIn` in `src/features/intake.ts` (the same rules as dropping on Home). **E2E_PORT=4273**

## Files you own
- `src/pwa/manifest.ts`, `src/pwa/sw.ts`, `src/pwa/sw-worker.ts`, `src/pwa/sharedFiles.ts`, new files in `src/pwa/` starting with `share`
- `src/app/routes.tsx`, `src/pages/Share.tsx` (new) and its CSS
- `tests/unit/sw-worker.test.ts`, `tests/unit/manifest.test.ts`, `tests/unit/share*.test.ts`, `tests/e2e/share.spec.ts` (new)

Implementer B is polishing every other page, the README and `docs/TESTING.md` in parallel. Tell the orchestrator if you need a change elsewhere.

## Build
- **Manifest:** `share_target` with POST, `multipart/form-data`, action `SHARE_PATH`, one files entry named `SHARE_FIELD` accepting `video/*`, `image/*`, `application/pdf`, `audio/*`, `.mts`, `.m2ts`. Android matches on MIME type and often gives `.mts` a type of its own or none: add the types it is known to use, and say in your report which you chose and why.
- **Worker:** a POST to `SHARE_PATH` stores the files and answers with a 303 to `SHARE_PATH`. Wait until they are on disk first. Nothing usable in the form, unreadable data or full storage still ends on `/share`, with a reason the page can show (for example in the query), never a browser error page. Only same-origin POSTs to that path are handled. Files are never sent to the network, whatever fails.
- **`/share`:** a lazy page that takes the files, passes them to `takeIn` and replaces itself in the history with the tool's page, so that Back and reload don't add them twice. While it reads: a short line of text. With no usable file, or nothing waiting: a plain sentence and a link to Home. Strict Mode mounts effects twice; the files must still arrive once.
- Files shared while a batch runs follow `takeIn`'s rules. A share must not silently end a conversion running in an open window: find out what Chrome does with an open app window, use what the manifest offers, and report what a phone has to prove.
- The page must not need the network, and opened by hand it must be a normal page (title, one h1, focus on it, axe clean).

## Acceptance
`tests/e2e/share.spec.ts`, with service workers allowed and a real form POST from a page of our origin:
1. Mixed files (two clips, one photo, one PDF) land in Videos, with the notice about the rest; the others are in their tools; IndexedDB is empty afterwards; a reload adds nothing.
2. One PDF opens the PDF hub with it waiting. One `.mts` with no MIME type opens Videos.
3. An unsupported file and an empty share give a sentence, not an error. The same when IndexedDB fails.
4. It works offline.
5. No request with file data reaches the host.
- Unit tests for the worker's POST handling and the manifest entry. The existing suites, `check:bundle` and `check:design` pass.
