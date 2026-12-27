# M4, implementer B: Audio page and "Audio only"

**Goal.** Choose sounds or videos, get audio files, and hear them on the page.
**Read** §5, §6.4, §9 (copy), §10 and "E2E" in §12 of the spec, and `docs/design-xp-addendum.md`. **Contract:** `AudioSettings`, `AudioPreset` in `src/engines/ffmpeg/types.ts`, `AUDIO_PRESETS` in `presets.ts`, `src/features/media/contracts.ts`. **E2E_PORT=4373**

Implementer A is extending `buildFfmpegArgs` right now. Your copy already converts to all five formats with bitrate and trim; mono, sample rate, normalise and cover art arrive at the merge. If a contract doesn't fit, report it; don't change it.

## Files you own
- `src/components/`, `src/pages/`, `src/features/audio/`, `src/features/video/`, `src/features/tools.ts`, `src/queue/settings.ts`, `src/lib/messages.ts`, `src/styles/`
- `src/features/media/recovery.ts`, `RecoveryDialog.tsx` and its CSS (nothing else in `media/`)
- `tests/e2e/`, `tests/unit/contrast.test.ts`, `chrome-*.test.ts`, `messages.test.ts`, `recovery.test.ts`, new `audio-settings.test.ts`

## Build
- Audio page: the shared flow, wired as `VideoPage` is (engine, memory guard, admit, recovery, customise). The engine window says "Loading audio engine" there.
- One audio settings component, on `AudioChoices` in `settings.ts`, for the batch, one file, and "Audio only". "Output": format, then presets from `AUDIO_PRESETS` with their hints. "Advanced", closed at first: bitrate (From preset, 96, 128, 192, 256, 320), channels (From preset or Keep, Mono, Stereo), sample rate (Keep, 44.1 kHz, 48 kHz), "Normalise loudness" labelled "Slow", trim start and end. Hide what would do nothing: presets and bitrate for WAV and FLAC, 44.1 kHz for OGG. A hidden choice must never reach the settings. Share the trim fields with Video instead of copying them.
- "Audio only" is a sixth choice in the Video page's format picker. Files stay on the Video page: the video presets and Advanced give way to the audio settings, kept in `VideoChoices.audio`, and the job runs with `AudioSettings`. Works for one customised file too. No "Fast copy" or "Re-encode" line, and no deinterlace hint, for files going to audio.
- Each row shows the length from `job.probe`, such as "3:07" or "1:02:45", on the Audio page and for "Audio only".
- A finished audio file has a player in its row, on both pages: `<audio controls preload="metadata">`, named after the file. When the browser can't play it (`canPlayType` says no, or it errors), show "Preview not supported in this browser" instead. It must hold no URL after the row goes. No Preview button for audio. Its thumbnail stays as it was before converting.
- Recovery covers audio runs: the entry says which tool it was, the dialog reopens that page, and an entry from the live version (`unfinished-video-1`) is dropped without an error. A video run and an audio run can overlap, and neither may wipe out the other's entry.
- Home holds back files for Audio in the middle of an audio run, as it does for Video.
- Files the Audio page can't use: "This isn't an audio or video file. Try the Pictures or PDF tool.", in the manner of `notVideoMessage`.

## Acceptance
New `tests/e2e/audio.spec.ts`, with `serveCore(context)`, checking saved files with desktop `ffprobe`/`ffmpeg`, on every project, WebKit included:
1. `sample.mts` to MP3 on the Audio page, and by "Audio only" on the Video page: MP3, no picture, 3 s (within 0.1).
2. `voice.m4a` to MP3. `tagged.mp3` to OGG (Opus). `tone.wav` to FLAC: the MD5 of the decoded 16-bit samples is the same.
3. Trim 1 to 2 gives 1 s (within 0.1).
4. `tagged.mp3` to M4A keeps title, artist and cover (fails until the merge; say so).
5. The player plays, or the message shows. Attach which formats each browser plays to the report. Force the message once by stubbing `canPlayType`.
6. Customise one of two files. A corrupt file fails and the other converts. A reload during an audio run offers the files again.
7. Home requests nothing from the engine or the CDN.
- `shell.spec.ts` size and axe checks also cover Audio with a finished file, its Advanced open, and "Audio only".
- `check:design` and `check:bundle` pass. Look at screenshots at 320, 360, 390 and 1280px.
