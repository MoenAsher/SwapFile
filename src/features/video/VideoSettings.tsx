import { useId, useRef } from 'react'
import { FormatPicker } from '../../components/FormatPicker'
import { GroupBox } from '../../components/GroupBox'
import { videoPathFor } from '../../engines/ffmpeg/buildFfmpegArgs'
import { presetFor, PRESETS } from '../../engines/ffmpeg/presets'
import type { ProbeResult, VideoSettings } from '../../engines/ffmpeg/types'
import {
  parseTime,
  readTrim,
  videoSettings,
  withFormat,
  withPreset,
  type VideoChoices,
} from '../../queue/settings'
import { TOOLS } from '../tools'
import styles from './VideoSettings.module.css'

/** A typical camera clip, to ask whether these settings would copy its picture. */
const CAMERA_CLIP: ProbeResult = {
  container: 'mpegts',
  duration: null,
  video: { index: 0, codec: 'h264', width: 1920, height: 1080, fps: 25, interlaced: true },
  audio: null,
}

const SHORT_SIDES = [1080, 720, 480]
const FRAME_RATES = [30, 25] as const
const BITRATES = [96, 128, 192, 256]

interface Props {
  value: VideoChoices
  onChange: (next: VideoChoices) => void
}

/** Every video setting, for the whole batch or for one file. */
export function VideoSettingsControls({ value, onChange }: Props) {
  const id = useId()
  const quality = useRef<HTMLInputElement>(null)
  const set = (patch: Partial<VideoChoices>) => onChange({ ...value, ...patch })
  const settings: VideoSettings = videoSettings(value)
  const preset = presetFor(value.preset)
  const gif = value.format === 'GIF'
  const fast = videoPathFor(CAMERA_CLIP, settings) === 'copy'
  const crf = value.crf ?? preset.crf ?? 0
  const { start, end } = readTrim(value)
  const unreadable =
    parseTime(value.trimStart) === undefined || parseTime(value.trimEnd) === undefined
  const backwards = !unreadable && start === null && end === null && Boolean(value.trimEnd.trim())

  return (
    <>
      <GroupBox label="Output">
        <FormatPicker
          formats={TOOLS.video.outputs}
          slow={TOOLS.video.slow}
          value={value.format}
          onChange={(format) => onChange(withFormat(value, format))}
        />
        <fieldset className={styles.presets}>
          <legend>Preset</legend>
          {PRESETS.map((p) => (
            <label key={p.id}>
              <input
                type="radio"
                name={`${id}-preset`}
                checked={value.preset === p.id}
                aria-labelledby={`${id}-${p.id}`}
                aria-describedby={`${id}-${p.id}-hint`}
                onChange={() => onChange(withPreset(value, p.id))}
              />
              <span>
                <span id={`${id}-${p.id}`}>{p.label}</span>
                <span id={`${id}-${p.id}-hint`} className={styles.hint}>
                  {p.hint}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
      </GroupBox>
      <details className={styles.advanced}>
        <summary>Advanced</summary>
        <div className={styles.fields}>
          <label className={styles.field}>
            <span>Resolution</span>
            <select
              value={value.shortSide ?? ''}
              onChange={(e) => set({ shortSide: e.target.value ? Number(e.target.value) : null })}
            >
              {/* With nothing chosen, a preset with a size of its own decides. */}
              <option value="">
                {preset.shortSide === null ? 'Keep' : `From preset (${preset.shortSide}p)`}
              </option>
              {SHORT_SIDES.map((side) => (
                <option key={side} value={side}>
                  {side}p
                </option>
              ))}
            </select>
          </label>
          {!gif && (
            <div className={styles.field}>
              <label className={styles.field}>
                <span>
                  Quality{' '}
                  <span className={styles.mono} aria-hidden>
                    {crf}
                  </span>
                </span>
                <input
                  ref={quality}
                  type="range"
                  min={18}
                  max={32}
                  aria-label="Quality"
                  value={crf}
                  onChange={(e) => set({ crf: Number(e.target.value) })}
                />
              </label>
              <p className={styles.ends}>
                <span>Better quality</span>
                <span>Smaller file</span>
              </p>
              {value.crf !== null && (
                <button
                  type="button"
                  className="textButton"
                  onClick={() => {
                    // This button goes away, so focus moves to the slider it reset.
                    quality.current?.focus()
                    set({ crf: null })
                  }}
                >
                  Use the preset's quality
                </button>
              )}
            </div>
          )}
          <label className={styles.field}>
            <span>Frame rate</span>
            <select
              value={value.fps ?? ''}
              onChange={(e) =>
                set({ fps: FRAME_RATES.find((fps) => String(fps) === e.target.value) ?? null })
              }
            >
              <option value="">Keep</option>
              {FRAME_RATES.map((fps) => (
                <option key={fps} value={fps}>
                  {fps}
                </option>
              ))}
            </select>
          </label>
          <label className={styles.inline}>
            <input
              type="checkbox"
              checked={value.deinterlace}
              onChange={(e) => set({ deinterlace: e.target.checked })}
            />
            <span>Deinterlace</span>
          </label>
          {!gif && (
            <label className={styles.inline}>
              <input
                type="checkbox"
                checked={value.mute}
                onChange={(e) => set({ mute: e.target.checked })}
              />
              <span>Mute sound</span>
            </label>
          )}
          {!gif && !value.mute && (
            <label className={styles.field}>
              <span>Audio bitrate</span>
              <select
                value={value.audioBitrate ?? ''}
                onChange={(e) =>
                  set({ audioBitrate: e.target.value ? Number(e.target.value) : null })
                }
              >
                <option value="">Automatic</option>
                {BITRATES.map((kbps) => (
                  <option key={kbps} value={kbps}>
                    {kbps} kbit/s
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className={styles.trim}>
            {(['trimStart', 'trimEnd'] as const).map((key) => (
              <label key={key} className={styles.field}>
                <span>{key === 'trimStart' ? 'Trim start' : 'Trim end'}</span>
                <input
                  type="text"
                  autoComplete="off"
                  placeholder="0:00"
                  value={value[key]}
                  aria-invalid={parseTime(value[key]) === undefined}
                  aria-describedby={`${id}-trim`}
                  onChange={(e) => set({ [key]: e.target.value })}
                />
              </label>
            ))}
          </div>
          <div id={`${id}-trim`}>
            {unreadable && (
              <p className={styles.problem}>
                Can't read that time. Use 75, 1:15 or 0:01:15.5. Nothing is trimmed.
              </p>
            )}
            {backwards && (
              <p className={styles.problem}>The end must be after the start. Nothing is trimmed.</p>
            )}
            {fast && <p className={styles.hint}>The cut may move by up to a second.</p>}
          </div>
        </div>
      </details>
    </>
  )
}
