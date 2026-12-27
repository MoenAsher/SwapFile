import { GroupBox } from '../../../components/GroupBox'
import { ToolPage } from '../../../components/ToolPage'
import type { FromImagesSettings } from '../../../engines/pdf/types'
import { useQueue } from '../../../queue/store'
import { loadPdfEditor } from '../engine'
import { FileOrderList } from '../FileOrderList'
import { pdfName, useImageChoices } from '../forms/choices'
import { Choice } from '../forms/fields'
import styles from '../forms/forms.module.css'
import { clearTask, startTask, useTask } from '../task'
import { TaskResults } from '../TaskResults'

const TOOL = 'pdf/from-images'
const SIZES = [
  ['fit', 'Fit the picture'],
  ['a4', 'A4'],
  ['letter', 'Letter'],
] as const
const MARGINS = [
  ['none', 'None'],
  ['small', 'Small'],
] as const

function change(patch: Partial<FromImagesSettings>) {
  useImageChoices.setState(patch)
  clearTask(TOOL)
}

function Settings() {
  const { size, margin } = useImageChoices()
  const { running } = useTask(TOOL)
  return (
    <GroupBox label="Pages">
      <fieldset className={styles.fields} disabled={running}>
        <Choice
          label="Page size"
          options={SIZES}
          value={size}
          onChange={(size) => change({ size })}
        />
        <Choice
          label="Margin"
          options={MARGINS}
          value={margin}
          onChange={(margin) => change({ margin })}
        />
        <p className={styles.hint}>Each page turns to suit its picture.</p>
      </fieldset>
    </GroupBox>
  )
}

export default function FromImagesPage() {
  const task = useTask(TOOL)
  const settings = useImageChoices()
  const files = useQueue((s) => s.jobs)
    .filter((j) => j.tool === TOOL)
    .map((j) => j.file)

  return (
    <ToolPage
      tool={TOOL}
      settings={<Settings />}
      list={<FileOrderList tool={TOOL} running={task.running} onChange={task.clear} />}
      combine={{
        ...task,
        label: 'Make PDF',
        ready: files.length > 0,
        start: () =>
          void startTask(TOOL, async (options) => {
            const editor = await loadPdfEditor()
            const { blob, note } = await editor.fromImages(files, settings, options)
            return { outputs: [{ name: pdfName(files[0]!.name), blob }], note }
          }),
        results: <TaskResults tool={TOOL} />,
      }}
    />
  )
}
