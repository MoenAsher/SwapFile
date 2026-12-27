import { ToolPage } from '../../../components/ToolPage'
import { countFiles } from '../../../lib/messages'
import { useQueue } from '../../../queue/store'
import { loadPdfEditor } from '../engine'
import { FileOrderList } from '../FileOrderList'
import styles from '../forms/forms.module.css'
import { startTask, useTask } from '../task'
import { TaskResults } from '../TaskResults'

const TOOL = 'pdf/merge'

export default function MergePage() {
  const task = useTask(TOOL)
  const files = useQueue((s) => s.jobs)
    .filter((j) => j.tool === TOOL)
    .map((j) => j.file)
  const enough = files.length >= 2

  return (
    <ToolPage
      tool={TOOL}
      list={<FileOrderList tool={TOOL} running={task.running} onChange={task.clear} />}
      notices={
        files.length === 1 && <p className={styles.hint}>Add at least one more PDF to merge.</p>
      }
      combine={{
        ...task,
        label: enough ? `Merge ${countFiles(files.length).replace('file', 'PDF')}` : 'Merge PDFs',
        ready: enough,
        start: () =>
          void startTask(TOOL, async (options) => {
            const editor = await loadPdfEditor()
            const { blob, note } = await editor.merge(files, options)
            return { outputs: [{ name: 'merged.pdf', blob }], note }
          }),
        results: <TaskResults tool={TOOL} />,
      }}
    />
  )
}
