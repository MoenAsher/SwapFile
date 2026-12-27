import { useId } from 'react'
import { create } from 'zustand'
import { FormatPicker } from '../../../components/FormatPicker'
import { GroupBox } from '../../../components/GroupBox'
import { ToolPage } from '../../../components/ToolPage'
import { DEFAULT_TO_IMAGES, type ToImagesSettings } from '../../../engines/pdf/types'
import { splitName } from '../../../lib/filenames'
import { zipFiles } from '../../../lib/zip'
import type { Runner } from '../../../queue/contracts'
import { TOOLS } from '../../tools'
import styles from '../../video/VideoSettings.module.css'
import { loadPdfViewer } from '../engine'

const SCALES = [
  [1, 'Small files, fine for a quick look on screen.'],
  [2, 'Sharp on phones and laptops.'],
  [3, 'For printing or zooming in. The biggest files.'],
] as const

const useChoices = create<ToImagesSettings>()(() => DEFAULT_TO_IMAGES)

/** Reads the settings at the press, so the whole batch is converted one way. */
function createRunner(): Runner {
  const settings = useChoices.getState()
  const { format } = settings
  return async (job, context) => {
    const viewer = await loadPdfViewer()
    const images = await viewer.toImages(job.file, settings, context)
    if (images.length === 1) return { blob: images[0]!.blob, ext: format }
    const { base } = splitName(job.file.name)
    const digits = Math.max(2, String(images.length).length)
    const blob = await zipFiles(
      images.map(({ page, blob }) => ({
        name: `${base}-${String(page).padStart(digits, '0')}.${format}`,
        blob,
      })),
    )
    return { blob, ext: 'zip', base: `${base}-images`, note: `${images.length} pictures` }
  }
}

function Settings() {
  const { format, scale } = useChoices()
  const id = useId()
  return (
    <GroupBox label="Output">
      <FormatPicker
        label="Picture format"
        formats={TOOLS['pdf/to-images'].outputs}
        value={format.toUpperCase()}
        onChange={(next) =>
          useChoices.setState({ format: next.toLowerCase() as ToImagesSettings['format'] })
        }
      />
      <fieldset className={styles.presets}>
        <legend>Size</legend>
        {SCALES.map(([value, hint]) => (
          <label key={value}>
            <input
              type="radio"
              name={`${id}-scale`}
              checked={scale === value}
              aria-labelledby={`${id}-${value}`}
              aria-describedby={`${id}-${value}-hint`}
              onChange={() => useChoices.setState({ scale: value })}
            />
            <span>
              <span id={`${id}-${value}`}>{value}x</span>
              <span id={`${id}-${value}-hint`} className={styles.hint}>
                {hint}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
    </GroupBox>
  )
}

export default function ToImagesPage() {
  return (
    <ToolPage
      tool="pdf/to-images"
      settings={<Settings />}
      createRunner={createRunner}
      hint="Keep this tab on screen while it works. Drawing pauses when the tab is hidden."
    />
  )
}
