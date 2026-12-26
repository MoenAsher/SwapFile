# M3 round 2, implementer B: Video page and "Customise this file"

**Goal.** Choose camera clips and get MP4s, with the fast path as the obvious default.
**Read** §5, §6.1, §8 (help line, accept), §9 (copy), §10 and §12 (E2E) of the spec, and `docs/design-xp-addendum.md`. **Contract:** `src/features/media/contracts.ts`, `src/engines/ffmpeg/types.ts`, `src/components/contracts.ts`. **E2E_PORT=4373**

Implementer A is filling in `src/features/media/` right now; you have harmless stand-ins. The engine itself is real. To try your page, write simple stand-ins in your worktree and **restore the originals before committing**. If a contract doesn't fit, report it; don't change it.

## Files you own
- `src/components/` (all except `contracts.ts`), `src/features/video/`, `src/features/pictures/`, `src/features/tools.ts`, `src/queue/settings.ts`, `src/lib/messages.ts`, `src/styles/`
- `tests/e2e/`, `tests/unit/contrast.test.ts`, `tests/unit/chrome-*.test.ts`, `tests/unit/messages.test.ts`

## Build
- Settings, in group boxes. "Output": format, then the preset radio list from `PRESETS`, each with its hint. GIF as a format and as a preset are one choice: picking either sets both, and picking anything else leaves it. "Advanced", closed at first: resolution (Keep, 1080p, 720p, 480p), quality slider 18-32 with the ends labelled "Better quality" and "Smaller file", frame rate (Keep, 30, 25), Deinterlace, Mute sound, audio bitrate, trim start and end. Hide what would do nothing. A slider that hasn't been touched must not count as a setting, or it would break the fast path; give a way back to the preset's choice.
- Trim fields take `75`, `1:15` or `0:01:15.5`, say plainly when they can't be read, and then trim nothing. On the fast path add: "The cut may move by up to a second."
- Each row shows "Fast copy" or "Re-encode" from `videoPathFor`, once `job.probe` is there, and it changes with the settings.
- Interlaced MTS files show, once above the list and not on every row: "Looks combed on motion? Turn on Deinterlace (slower)." Keep the SD card help line.
- While the engine loads, a small window in the page: "Loading video engine (about 9 MB, first time only)" with the real `downloadMB`, and byte progress; then "Starting". Gone when ready. When it fails, the message and a Details log. Files can be added and settings changed meanwhile.
- Taskbar: `trayText(status)`; "Slow mode" explains itself in a way that works by touch and keyboard, not just hover. `useMemoryGuard().confirm` runs before Convert.
- Thumbnails: first frame from a `<video>`, a glyph for formats the browser can't play, and the converted file once it is done (extend what `FileThumb` does for HEIC to anything the browser couldn't show). The preview dialog plays video with controls, and shows GIFs as pictures.
- "Customise this file" (§5): one shared component for Video and Pictures. A button on each row that isn't converting opens a dialog with the same settings controls, starting from the batch's settings. The row then says "Custom settings", and "Use batch settings" undoes it. Kept in `job.settings`. Changing batch settings doesn't touch customised files. Settings are read when Convert is pressed. A finished file that is customised goes back to waiting.
- Settings controls must work on either the batch or one file without being written twice.

## Acceptance
New `tests/e2e/video.spec.ts`, with `serveCore(context)` in every test that opens Video. Check outputs by saving the download and running desktop `ffprobe` on it; fail with a clear message if it is missing.
1. `sample.mts` → MP4 by default: H.264, 75 frames, 1920x1080, AAC, `moov` before `mdat`. Same for `sample-188.mts`, and both → MOV. The row said "Fast copy". On every project, WebKit included.
2. 720p gives 1280x720. Deinterlace gives a progressive file and the row says "Re-encode".
3. Cancel mid-job, then the next job converts. A corrupt file fails with the plain message and the batch continues.
4. Without isolation it converts single-threaded and the tray says "Slow mode"; with isolation, "Fast mode".
5. A 3 GB clip (fake the size of the `File`, don't make a real one) on a phone shows the warning; Cancel starts nothing, Try anyway starts.
6. Customise one of three files, in Video and in Pictures: only that one differs.
7. Home requests nothing from the engine or the CDN.
- `shell.spec.ts` keeps its coverage; its size and axe checks also cover Video with files, Advanced open, the Customise dialog and the memory warning.
- Contrast pairs for anything new. `check:design` and `check:bundle` pass. Look at screenshots at 320, 360, 390 and 1280px.
- Specs that need A's code will fail until the merge. Say which ones passed with your stand-ins.
