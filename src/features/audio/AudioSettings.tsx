import { useId } from 'react'
import { FormatPicker } from '../../components/FormatPicker'
import { GroupBox } from '../../components/GroupBox'
import { TrimFields } from '../../components/TrimFields'
import { AUDIO_PRESETS, audioPresetFor } from '../../engines/ffmpeg/presets'
import type { AudioSettings } from '../../engines/ffmpeg/types'
import { isLossless, type AudioChoices } from '../../queue/settings'
import { TOOLS } from '../tools'
import styles from '../video/VideoSettings.module.css'

const BITRATES = [96, 128, 192, 256, 320] as const satisfies AudioSettings['audioBitrate'][]
const CHANNELS = [
  [1, 'Mono'],
  [2, 'Stereo'],
] as const
const SAMPLE_RATES = [
  [44100, '44.1 kHz'],
  [48000, '48 kHz'],
] as const

interface Props {
  value: AudioChoices
  onChange: (next: AudioChoices) => void
}

/** The sound's format and preset, for inside an "Output" box. */
export function AudioOutput({ value, onChange, label }: Props & { label?: string }) {
  const id = useId()
  return (
    <>
      <FormatPicker
        label={label ?? 'Sound format'}
        formats={TOOLS.audio.outputs}
        value={value.format}
        onChange={(format) => onChange({ ...value, format })}
      />
      {!isLossless(value.format) && (
        <fieldset className={styles.presets}>
          <legend>Preset</legend>
          {AUDIO_PRESETS.map((p) => (
            <label key={p.id}>
              <input
                type="radio"
                name={`${id}-preset`}
                checked={value.preset === p.id}
                aria-labelledby={`${id}-${p.id}`}
                aria-describedby={`${id}-${p.id}-hint`}
                onChange={() => onChange({ ...value, preset: p.id })}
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
      )}
    </>
  )
}

export function AudioAdvanced({ value, onChange }: Props) {
  const set = (patch: Partial<AudioChoices>) => onChange({ ...value, ...patch })
  const lossless = isLossless(value.format)
  const presetChannels = !lossless && audioPresetFor(value.preset).channels !== null
  const rates = SAMPLE_RATES.filter(([rate]) => value.format !== 'OGG' || rate !== 44100)

  return (
    <details className={styles.advanced}>
      <summary>Advanced</summary>
      <div className={styles.fields}>
        {!lossless && (
          <label className={styles.field}>
            <span>Bitrate</span>
            <select
              value={value.audioBitrate ?? ''}
              onChange={(e) =>
                set({ audioBitrate: BITRATES.find((b) => String(b) === e.target.value) ?? null })
              }
            >
              <option value="">From preset</option>
              {BITRATES.map((kbps) => (
                <option key={kbps} value={kbps}>
                  {kbps} kbit/s
                </option>
              ))}
            </select>
          </label>
        )}
        <label className={styles.field}>
          <span>Channels</span>
          <select
            value={value.channels ?? ''}
            onChange={(e) =>
              set({ channels: CHANNELS.find(([n]) => String(n) === e.target.value)?.[0] ?? null })
            }
          >
            <option value="">{presetChannels ? 'From preset' : 'Keep'}</option>
            {CHANNELS.map(([n, name]) => (
              <option key={n} value={n}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span>Sample rate</span>
          <select
            value={rates.some(([rate]) => rate === value.sampleRate) ? value.sampleRate! : ''}
            onChange={(e) =>
              set({ sampleRate: rates.find(([r]) => String(r) === e.target.value)?.[0] ?? null })
            }
          >
            <option value="">Keep</option>
            {rates.map(([rate, name]) => (
              <option key={rate} value={rate}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.inline}>
          <input
            type="checkbox"
            checked={value.normalise}
            onChange={(e) => set({ normalise: e.target.checked })}
          />
          <span>
            Normalise loudness <small>Slow</small>
          </span>
        </label>
        <TrimFields start={value.trimStart} end={value.trimEnd} onChange={set} />
      </div>
    </details>
  )
}

/** Every audio setting, for the whole batch or for one file. */
export function AudioSettingsControls({ value, onChange }: Props) {
  return (
    <>
      <GroupBox label="Output">
        <AudioOutput value={value} onChange={onChange} label="Convert to" />
      </GroupBox>
      <AudioAdvanced value={value} onChange={onChange} />
    </>
  )
}
