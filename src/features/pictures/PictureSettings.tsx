import { useId } from 'react'
import { FormatPicker } from '../../components/FormatPicker'
import { GroupBox } from '../../components/GroupBox'
import { maxEdge, SIZES, type PictureChoices } from '../../queue/settings'
import { TOOLS } from '../tools'
import styles from './PictureSettings.module.css'

const SIZE_LABELS: Record<(typeof SIZES)[number], string> = {
  original: 'Original',
  '4096': '4096 px',
  '2048': '2048 px',
  '1080': '1080 px',
  custom: 'Custom',
}

export type FileChoices = PictureChoices & { format: string }

interface Props {
  value: FileChoices
  onChange: (next: FileChoices) => void
}

/** Every picture setting, for the batch or one file. Leaves out what would do nothing. */
export function PictureSettings({ value: choices, onChange }: Props) {
  const { format } = choices
  const set = (patch: Partial<FileChoices>) => onChange({ ...choices, ...patch })
  const id = useId()

  return (
    <>
      <GroupBox label="Output">
        <FormatPicker
          formats={TOOLS.pictures.outputs}
          slow={TOOLS.pictures.slow}
          value={format}
          onChange={(next) => set({ format: next })}
        />
      </GroupBox>
      {format !== 'PNG' && (
        <GroupBox label="Quality">
          <label className={styles.field}>
            <span>
              {/* Not an <output>: the label would name that instead of the slider. */}
              Quality{' '}
              <span className={styles.value} aria-hidden>
                {choices.quality}
              </span>
            </span>
            <input
              type="range"
              min={1}
              max={100}
              value={choices.quality}
              onChange={(e) => set({ quality: Number(e.target.value) })}
            />
          </label>
        </GroupBox>
      )}
      <GroupBox label="Size">
        <label className={styles.field}>
          <span>Longest side</span>
          <select
            value={choices.size}
            onChange={(e) => set({ size: e.target.value as (typeof SIZES)[number] })}
          >
            {SIZES.map((size) => (
              <option key={size} value={size}>
                {SIZE_LABELS[size]}
              </option>
            ))}
          </select>
        </label>
        {choices.size === 'custom' && (
          <label className={styles.field}>
            <span>Pixels</span>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              value={choices.customEdge}
              aria-describedby={`${id}-size`}
              onChange={(e) => set({ customEdge: e.target.value })}
            />
          </label>
        )}
        {choices.size === 'custom' && maxEdge(choices) === null && (
          <p id={`${id}-size`} className={styles.hint}>
            Enter a whole number, or the original size is kept.
          </p>
        )}
      </GroupBox>
      {format === 'JPG' && (
        <>
          <GroupBox label="Background">
            <label className={styles.inline}>
              <input
                type="color"
                value={choices.background}
                onChange={(e) => set({ background: e.target.value })}
              />
              <span>Colour behind see-through areas</span>
            </label>
          </GroupBox>
          <GroupBox label="Privacy">
            <label className={styles.inline}>
              <input
                type="checkbox"
                checked={choices.keepMetadata}
                aria-describedby={`${id}-location`}
                onChange={(e) => set({ keepMetadata: e.target.checked })}
              />
              <span>Keep date &amp; camera info</span>
            </label>
            <p id={`${id}-location`} className={styles.hint}>
              Location is never kept.
            </p>
          </GroupBox>
        </>
      )}
    </>
  )
}
