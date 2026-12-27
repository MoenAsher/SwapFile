# M4, implementer A: audio logic

**Goal.** Every audio format and option in `buildFfmpegArgs`, proven by unit tests and by real conversions.
**Read** §6.4, §7.4 and "Unit" in §12 only. **Contract:** `AudioSettings`, `AudioPreset` and `CoverArt` in `src/engines/ffmpeg/types.ts`, and `AUDIO_PRESETS` in `presets.ts`. **E2E_PORT=4273**

## Files you own
- `src/engines/ffmpeg/` (all except `types.ts` and `presets.ts`), `src/lib/memory.ts`, `src/features/media/engine.ts`, `src/features/media/runner.ts`, `src/features/media/useMemoryGuard.tsx`
- `tests/unit/build-ffmpeg-args.test.ts`, `presets.test.ts`, `ffmpeg-*.test.ts`, `memory.test.ts`, `media-*.test.ts`, `tests/fixtures/probe-logs/`, new `tests/engine/audio.spec.ts`

Implementer B is building the Audio page and all other UI in parallel. Don't touch it. Fixtures `tagged.mp3` (tags and cover), `voice.m4a` and `tone.wav` are already there; `generate.sh` shows how they were made.

## Build
- `buildFfmpegArgs` stays pure. MP3 (libmp3lame), M4A (aac), WAV (pcm_s16le), FLAC, OGG (libopus); `-vn` when there is no cover to keep. Null means the preset decides, then the source. For WAV and FLAC the preset and bitrate count for nothing: the voice preset must not make them mono.
- M4A copies sound that is already AAC only when no option asks for a change: preset `standard`, and bitrate, channels, sample rate and normalise all unset. Trim alone still copies. M4A gets `+faststart`.
- `loudnorm`, single pass. It outputs 192 kHz unless told otherwise, so always follow it with a sample rate: the chosen one, else the source's where the format can hold it, else 48 kHz.
- Opus only runs at 48 kHz, so 44.1 is ignored there. It refuses more than 256 kbit/s per channel and some surround layouts. No combination of settings the types allow may fail, for mono, stereo, 5.1 or a 96 kHz source.
- WAV to FLAC and back must be bit-exact for 16-bit sources when nothing else is asked.
- Tags: title and artist survive wherever the target can hold them, in both directions (Ogg keeps them on the stream, not the file). Location tags are still stripped.
- Cover art: the probe reports it as `cover`, in both readers (ffprobe JSON and the log), and still never as the video. MP3 and M4A keep it, copied, marked as an attached picture, also when trimmed; drop it for the rest, and when the target can't hold its codec.
- `memory.ts`: sizes from the new settings. The words "video engine" in a message an audio user can see become "engine".

## Acceptance
- Unit tests: every format; every option for every format it applies to; MTS (AC-3) to each format; copy or not for M4A; loudnorm with each sample rate; the Opus limits; cover and tag arguments; a real saved log with a cover.
- `tests/engine/audio.spec.ts`, with `serveCore(context)`, passing in Chromium and WebKit: each format from `sample.mts` and `tagged.mp3`; loudnorm to each format; a 5.1 AC-3 source (make it in the test with the engine) to each format; tags and cover MP3 to M4A and back, with and without trim; tags to OGG, and OGG to MP3. Keep the whole file under two minutes per browser.
- Existing video tests pass unchanged.
