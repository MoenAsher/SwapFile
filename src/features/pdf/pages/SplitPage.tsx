import { GroupBox } from '../../../components/GroupBox'
import { ToolPage } from '../../../components/ToolPage'
import { useQueue } from '../../../queue/store'
import { loadPdfEditor } from '../engine'
import { partNames, splitChoice, useSplitChoices, type SplitChoices } from '../forms/choices'
import { Choice, TextField } from '../forms/fields'
import styles from '../forms/forms.module.css'
import { usePageCount } from '../forms/usePageCount'
import { clearTask, startTask, useTask } from '../task'
import { TaskResults } from '../TaskResults'
import { StillWaiting } from '../waiting'

const TOOL = 'pdf/split'
const WAYS = [
  ['ranges', 'By ranges'],
  ['every', 'Every few pages'],
  ['each', 'Every page'],
] as const

function change(patch: Partial<SplitChoices>) {
  useSplitChoices.setState(patch)
  clearTask(TOOL)
}

function Settings({ pages }: { pages: number | undefined }) {
  const choices = useSplitChoices()
  const { running } = useTask(TOOL)
  const checked = pages === undefined ? undefined : splitChoice(choices, pages)
  const problem = checked && !checked.ok ? checked.problem : undefined

  return (
    <GroupBox label="Split">
      <fieldset className={styles.fields} disabled={running}>
        <Choice label="How" options={WAYS} value={choices.by} onChange={(by) => change({ by })} />
        {choices.by === 'ranges' && (
          <TextField
            label="Pages"
            value={choices.ranges}
            onChange={(ranges) => change({ ranges })}
            // Nothing typed yet is not a mistake.
            problem={choices.ranges.trim() ? problem : undefined}
            hint="One file per range, such as 1-3, 5, 8-10."
          />
        )}
        {choices.by === 'every' && (
          <TextField
            label="Pages in each file"
            numeric
            value={choices.every}
            onChange={(every) => change({ every })}
            problem={problem}
          />
        )}
      </fieldset>
    </GroupBox>
  )
}

export default function SplitPage() {
  const task = useTask(TOOL)
  const choices = useSplitChoices()
  const file = useQueue((s) => s.jobs).find((j) => j.tool === TOOL)?.file
  const count = usePageCount(file)
  const pages = count?.pages
  const checked = pages === undefined ? undefined : splitChoice(choices, pages)

  const needed =
    choices.by !== 'ranges'
      ? 'Check the number of pages in Settings.'
      : choices.ranges.trim()
        ? 'Check the pages to split in Settings.'
        : 'Type the pages to split in Settings.'

  return (
    <ToolPage
      tool={TOOL}
      single
      settings={<Settings pages={pages} />}
      notices={
        file && (
          <>
            <StillWaiting />
            {count?.problem ? (
              <p role="alert" className={styles.problem}>
                {file.name}: {count.problem}
              </p>
            ) : (
              <>
                <p className={styles.hint}>
                  {pages === undefined
                    ? 'Counting pages…'
                    : `This PDF has ${pages} ${pages === 1 ? 'page' : 'pages'}.`}
                </p>
                {checked && !checked.ok && <p className={styles.problem}>{needed}</p>}
              </>
            )}
          </>
        )
      }
      combine={{
        ...task,
        label: 'Split PDF',
        ready: checked?.ok === true,
        start: () => {
          if (!file || !checked?.ok) return
          void startTask(TOOL, async (options) => {
            const editor = await loadPdfEditor()
            const parts = await editor.split(file, checked.mode, options)
            const names = partNames(
              file.name,
              parts.map((part) => part.label),
            )
            return { outputs: parts.map(({ blob }, i) => ({ name: names[i]!, blob })) }
          })
        },
        results: <TaskResults tool={TOOL} />,
      }}
    />
  )
}
