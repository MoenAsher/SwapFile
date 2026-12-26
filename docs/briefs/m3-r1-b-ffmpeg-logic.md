# M3 round 1, implementer B: ffmpeg arguments, presets, memory

**Goal.** Turn a probed file and the user's choices into the right ffmpeg command. The fast path is the most important behaviour in the app.
**Read** §6.1, §7.4 and §12 (Unit) only. **Contract:** `src/engines/ffmpeg/types.ts`, the signatures in `src/lib/memory.ts`. **E2E_PORT=4373**

## Files you own
- `src/engines/ffmpeg/buildFfmpegArgs.ts`, `src/engines/ffmpeg/presets.ts`, `src/lib/memory.ts` (fill it in, keep the signatures)
- `tests/unit/build-ffmpeg-args.test.ts`, `presets.test.ts`, `memory.test.ts`

Implementer A is building the engine in the same folder. Don't touch or import its files.

## Build
- `buildFfmpegArgs.ts` exports `buildFfmpegArgs`, `videoPathFor` and `outputDuration` with the contract's types. Pure: no DOM, no state, inputs never changed. `videoPathFor` and `buildFfmpegArgs` must share one decision, so the label can't disagree with the command.
- Every command starts `-hide_banner -nostdin -y`, reads `INPUT_PATH` and ends with `outputPath(format)`. Map streams by the probed `index` (`-map 0:<index>`); never subtitles or data.
- **Fast path** (MP4/MOV, H.264 or HEVC source, `fast` preset, no height, crf, fps or deinterlace): `-c:v copy`, `hvc1` tag for HEVC, AAC sound copied, other sound to AAC 192k, `+faststart`. An `audioBitrate` or mute changes the sound only; the picture is still copied. AAC sound with an `audioBitrate` set is re-encoded.
- Fast with a source MP4/MOV can't take as is (VP9, MPEG-2, ...): re-encode at CRF 20. MKV with `fast` copies any picture and any sound.
- **Re-encode**: H.264 `veryfast`, `yuv420p`, CRF from the setting, else the preset (Smaller 26; sizes 23). Sound: copied when it is AAC and no bitrate is wanted by the preset or the user, otherwise AAC. HEVC sources re-encode to H.264. Sizes use `scale=-2:H`; when the source is already that height or smaller, leave scaling out rather than enlarge. Order: yadif, then scale, then fps. `height` overrides the preset's size.
- WebM: always VP9 + Opus, with the fastest sensible realtime settings; phones are slow. GIF: 480px wide (never enlarged), 12 fps, single command with palettegen and paletteuse, no sound, trim respected.
- `format: 'gif'` and `preset: 'gif'` mean the same thing: either one gives a GIF, ending in `.gif`.
- Trim: `-ss`/`-to` before `-i`, so AVCHD start times don't matter. Ignore nonsense (end before start, start past the end, negatives). Trimming alone keeps the fast path.
- Audio settings: sound only (`-vn`), one encoder per format (`libmp3lame`, `aac`, `pcm_s16le`, `flac`, `libopus`). AAC to M4A copies unless a bitrate is set. Default bitrate 192.
- No sound in the source: a valid command with no audio options. Audio settings on a file with no sound, or video settings on a file with no picture: throw `ConversionError` with a plain sentence.
- `presets.ts` exports `PRESETS`: ordered list of `{ id, label, hint }` with the §6.1 names, plus whatever the builder needs from each. Hints are one short plain line. §9's banned words and dashes apply.
- `memory.ts`: the §7.4 formula and limits, exactly. When `deviceMemoryGB` is known and half of it is below the limit, use that half. `tooLargeMessage` gives the §7.4 text with a real size ("2.8 GB"); not on a phone, say "this browser"; when `fast` is already chosen, leave that advice out. Also export `expectedOutputBytes(inputBytes, probe, settings)`: a copy is about the input scaled by any trim; for a re-encode make a simple estimate that never exceeds twice the input.

## Acceptance
- Unit tests for every §12 case and every rule above, asserting whole argument arrays for the main cases: MTS H.264+AC-3 → MP4 and → MOV; MP4 H.264+AAC → MOV full copy; HEVC → MP4 copy with `hvc1`; deinterlace; 720p; mute; trim on the fast path; GIF; CRF; fps; sound only per format.
- Run your real commands against the fixtures with desktop ffmpeg (replace the two paths) and check the results with ffprobe: MTS → MP4 and MOV keep 75 frames at 1920x1080, sound AAC, `moov` before `mdat`; HEVC comes out `hvc1`; 720p is 1280x720; deinterlace is progressive; trim on both `.mts` files gives the expected length. Report the results; these runs are not part of the test suite.
