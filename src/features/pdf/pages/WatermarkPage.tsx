import { useRef } from 'react'
import { GroupBox } from '../../../components/GroupBox'
import { ToolPage } from '../../../components/ToolPage'
import { splitName } from '../../../lib/filenames'
import type { Runner } from '../../../queue/contracts'
import { useQueue } from '../../../queue/store'
import { loadPdfEditor } from '../engine'
import { checkWatermark, useWatermarkChoices } from '../forms/choices'
import { Choice, Slider, TextField } from '../forms/fields'
import styles from '../forms/forms.module.css'

const TOOL = 'pdf/watermark'
const PAGES = [
  ['all', 'All pages'],
  ['range', 'A range of pages'],
] as const
const set = useWatermarkChoices.setState

function Settings() {
  const choices = useWatermarkChoices()
  const { problems } = checkWatermark(choices)
  return (
    <>
      <GroupBox label="Watermark">
        <div className={styles.fields}>
          <TextField
            label="Text"
            value={choices.text}
            onChange={(text) => set({ text })}
            // Nothing typed yet is not a mistake.
            problem={choices.text.trim() ? problems.text : undefined}
            hint="Such as Draft or Copy."
          />
          <Slider
            label="Opacity"
            min={5}
            max={100}
            value={choices.opacity}
            text={`${choices.opacity}%`}
            onChange={(opacity) => set({ opacity })}
          />
          <Slider
            label="Rotation"
            min={-90}
            max={90}
            value={choices.rotation}
            text={`${choices.rotation} degrees`}
            onChange={(rotation) => set({ rotation })}
          />
          <TextField
            label="Size in points"
            numeric
            value={choices.size}
            onChange={(size) => set({ size })}
            problem={problems.size}
            hint="Made smaller where a page is too small for it."
          />
        </div>
      </GroupBox>
      <GroupBox label="Pages">
        <div className={styles.fields}>
          <Choice
            label="Mark"
            options={PAGES}
            value={choices.pages}
            onChange={(pages) => set({ pages })}
          />
          {choices.pages === 'range' && (
            <TextField
              label="Page range"
              value={choices.range}
              onChange={(range) => set({ range })}
              problem={choices.range.trim() ? problems.range : undefined}
              hint="Such as 1-3, 5, 8-10."
            />
          )}
        </div>
      </GroupBox>
    </>
  )
}

export default function WatermarkPage() {
  const choices = useWatermarkChoices()
  const { problems, settings } = checkWatermark(choices)
  const hasFiles = useQueue((s) => s.jobs.some((j) => j.tool === TOOL))
  const notice = useRef<HTMLParagraphElement>(null)

  async function createRunner(): Promise<Runner | undefined> {
    if (!settings) {
      // The button did nothing, so go to the line that says why.
      notice.current?.focus()
      return undefined
    }
    return async (job, options) => {
      const editor = await loadPdfEditor()
      const { blob, note } = await editor.watermark(job.file, settings, options)
      const { base } = splitName(job.file.name)
      // A note says that nothing was marked.
      return { blob, note, ext: 'pdf', base: note ? base : `${base}-watermarked` }
    }
  }

  const reason = !choices.text.trim()
    ? 'Type the watermark text in Settings.'
    : problems.text
      ? `${problems.text}. Change the text in Settings.`
      : problems.size
        ? 'Check the size in Settings.'
        : 'Check the page range in Settings.'

  return (
    <ToolPage
      tool={TOOL}
      settings={<Settings />}
      createRunner={createRunner}
      notices={
        hasFiles &&
        !settings && (
          <p ref={notice} tabIndex={-1} className={styles.problem}>
            {reason}
          </p>
        )
      }
    />
  )
}
