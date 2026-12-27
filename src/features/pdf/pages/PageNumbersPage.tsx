import { useRef } from 'react'
import { GroupBox } from '../../../components/GroupBox'
import { ToolPage } from '../../../components/ToolPage'
import { splitName } from '../../../lib/filenames'
import type { Runner } from '../../../queue/contracts'
import { useQueue } from '../../../queue/store'
import { loadPdfEditor } from '../engine'
import { checkNumbers, useNumberChoices } from '../forms/choices'
import { TextField } from '../forms/fields'
import styles from '../forms/forms.module.css'
import { PositionPicker } from '../forms/PositionPicker'

const TOOL = 'pdf/number'
const set = useNumberChoices.setState

function Settings() {
  const choices = useNumberChoices()
  const { problems } = checkNumbers(choices)
  return (
    <GroupBox label="Page numbers">
      <div className={styles.fields}>
        <PositionPicker value={choices.position} onChange={(position) => set({ position })} />
        <TextField
          label="First number"
          numeric
          value={choices.start}
          onChange={(start) => set({ start })}
          problem={problems.start}
        />
        <TextField
          label="Size in points"
          numeric
          value={choices.size}
          onChange={(size) => set({ size })}
          problem={problems.size}
        />
      </div>
    </GroupBox>
  )
}

export default function PageNumbersPage() {
  const { problems, settings } = checkNumbers(useNumberChoices())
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
      const { blob, note } = await editor.addPageNumbers(job.file, settings, options)
      return { blob, note, ext: 'pdf', base: `${splitName(job.file.name).base}-numbered` }
    }
  }

  return (
    <ToolPage
      tool={TOOL}
      settings={<Settings />}
      createRunner={createRunner}
      notices={
        hasFiles &&
        !settings && (
          <p ref={notice} tabIndex={-1} className={styles.problem}>
            {problems.start ? 'Check the first number in Settings.' : 'Check the size in Settings.'}
          </p>
        )
      }
    />
  )
}
