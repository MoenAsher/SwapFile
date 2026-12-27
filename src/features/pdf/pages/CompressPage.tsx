import { useId } from 'react'
import { create } from 'zustand'
import { GroupBox } from '../../../components/GroupBox'
import { ToolPage } from '../../../components/ToolPage'
import {
  ALREADY_SMALL,
  DEFAULT_STRONG,
  TEXT_LOST,
  type StrongSettings,
} from '../../../engines/pdf/types'
import { splitName } from '../../../lib/filenames'
import type { Runner } from '../../../queue/contracts'
import styles from '../../video/VideoSettings.module.css'
import { loadPdfEditor, loadPdfViewer } from '../engine'

type Choices = StrongSettings & { mode: 'light' | 'strong' }

const MODES = [
  [
    'light',
    'Light',
    'Tidies the file and leaves the pages as they are. Often saves only a little.',
  ],
  ['strong', 'Strong', 'Turns every page into a picture. Helps most with scans.'],
] as const

const DETAIL = [
  [96, 'Smallest file. Small print may blur.'],
  [150, 'Fine for reading and everyday printing.'],
  [200, 'Sharper, and a bigger file.'],
] as const

const useChoices = create<Choices>()(() => ({ mode: 'light', ...DEFAULT_STRONG }))

/** How much smaller, never rounded up to more than it was. */
function saving(before: number, after: number): string {
  const percent = Math.floor((1 - after / before) * 100)
  return percent < 1 ? 'Less than 1% smaller.' : `${percent}% smaller.`
}

/** Reads the settings at the press, so the whole batch is compressed one way. */
function createRunner(): Runner {
  const { mode, dpi } = useChoices.getState()
  return async ({ file }, context) => {
    const { blob, note } =
      mode === 'light'
        ? await (await loadPdfEditor()).compressLight(file, context)
        : await (await loadPdfViewer()).compressStrong(file, { dpi }, context)
    // The original came back, so it keeps its name.
    if (note === ALREADY_SMALL) return { blob, ext: 'pdf', note }
    const smaller = saving(file.size, blob.size)
    return {
      blob,
      ext: 'pdf',
      base: `${splitName(file.name).base}-compressed`,
      note: note === TEXT_LOST ? `${smaller} Text is no longer selectable.` : smaller,
    }
  }
}

function Choice({
  name,
  checked,
  label,
  hint,
  onChange,
}: {
  name: string
  checked: boolean
  label: string
  hint: string
  onChange: () => void
}) {
  const id = useId()
  return (
    <label>
      <input
        type="radio"
        name={name}
        checked={checked}
        aria-labelledby={id}
        aria-describedby={`${id}-hint`}
        onChange={onChange}
      />
      <span>
        <span id={id}>{label}</span>
        <span id={`${id}-hint`} className={styles.hint}>
          {hint}
        </span>
      </span>
    </label>
  )
}

function Settings() {
  const { mode, dpi } = useChoices()
  const id = useId()
  return (
    <GroupBox label="Compression">
      <fieldset className={styles.presets}>
        <legend>Mode</legend>
        {MODES.map(([value, label, hint]) => (
          <Choice
            key={value}
            name={`${id}-mode`}
            checked={mode === value}
            label={label}
            hint={hint}
            onChange={() => useChoices.setState({ mode: value })}
          />
        ))}
      </fieldset>
      {mode === 'strong' && (
        <fieldset className={styles.presets}>
          <legend>Detail</legend>
          {DETAIL.map(([value, hint]) => (
            <Choice
              key={value}
              name={`${id}-dpi`}
              checked={dpi === value}
              label={`${value} dpi`}
              hint={hint}
              onChange={() => useChoices.setState({ dpi: value })}
            />
          ))}
        </fieldset>
      )}
    </GroupBox>
  )
}

export default function CompressPage() {
  const strong = useChoices((s) => s.mode === 'strong')
  return (
    <ToolPage
      tool="pdf/compress"
      settings={<Settings />}
      createRunner={createRunner}
      notices={strong && <p>Strong: {TEXT_LOST}.</p>}
      hint={
        strong
          ? 'Keep this tab on screen while it works. Drawing pauses when the tab is hidden.'
          : undefined
      }
    />
  )
}
