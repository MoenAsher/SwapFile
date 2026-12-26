# M2 round 2, implementer B: Pictures page, end to end

**Goal.** Choose photos, convert them, and save, share or zip the results. First working converter.
**Read** §5, §6.2, §9 (copy) and §10 of the spec, and `docs/design-xp-addendum.md`. **Contract:** `src/queue/contracts.ts`, `src/engines/image/types.ts`, `src/components/contracts.ts`, and the signatures in `src/lib/zip.ts` and `src/lib/share.ts`. **E2E_PORT=4373**

Implementer A is building `scheduler.ts`, `zip.ts` and `share.ts` right now; you have throwing stubs. To try your page, fill them with simple stand-ins in your worktree, and **restore the stubs before committing**. If a contract doesn't fit, report it; don't change it.

## Files you own
- `src/components/` (all except `contracts.ts`), `src/features/`, `src/pages/`, `src/app/`, `src/styles/`, `src/queue/settings.ts`, `src/lib/messages.ts`
- `tests/e2e/`, `tests/unit/contrast.test.ts`, `tests/unit/chrome-*.test.ts`, `tests/unit/messages.test.ts`

## Build
- Extend `ToolPage` so a tool supplies its settings and its `Runner`. Tools with neither keep today's disabled button and note. Video, audio and PDF will reuse this.
- Pictures: `createImageEngine` loads by dynamic import when the route mounts, never from Home, and is disposed on leaving only if nothing is running. Finished files and a running batch survive going Home and back.
- Settings in group boxes. "Output": format. "Quality": slider 1-100, default 85, hidden for PNG. "Size": Original / 4096 / 2048 / 1080 / Custom. "Background": colour, JPG only. "Privacy": "Keep date & camera info", off by default, JPG only, with one line saying that location is always removed.
- Taskbar: "Convert 6 files" → while running, a Cancel button, overall segmented progress and the timer → when nothing is waiting, "Convert again" (`resetJobs`, then run). No `status` text on Pictures.
- Row: X cancels while converting and removes otherwise, with a label that says which. Finished rows offer Save, Share (only if `canShareFiles`) and Preview (a dialog showing the picture). Show the output name and size, and `note`.
- "Download all (.zip)" from 2 finished files. While zipping, show that and block a second press.
- Finish with a toast: "Conversion complete" / "6 files ready.", or an error toast that counts the failures. No toast after a cancel.
- "Show all files" link under the picker on every tool page: a second input with no `accept`. Files still go through `addFiles`, so detection decides. Not on Home, whose picker already has no filter.
- Toasts must sit clear of the taskbar at any taskbar height (they overlap it now).

## Acceptance
- New `tests/e2e/pictures.spec.ts`, using the real fixtures: 3 HEIC → JPG, then the zip downloads with 3 uniquely named JPGs (also at 1280px and without isolation); decoded output is upright (60x80, corner colours) and has no GPS; a corrupt file fails with the plain message and Details while the others finish; cancel mid-batch; Save downloads the right name; "Show all files" accepts a `.MTS` on Video and refuses a `.txt`; Home requests nothing from the image engine.
- `shell.spec.ts` keeps all its coverage, and its size and axe checks also cover a Pictures page with finished rows and every settings group open.
- Contrast pairs for anything new. `check:design` and `check:bundle` pass. Look at screenshots at 360, 390 and 1280px.
- The specs that need A's code will fail until the merge. Say which ones passed with your stand-ins.
