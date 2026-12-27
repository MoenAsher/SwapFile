import { CustomiseDialog } from '../../components/CustomiseDialog'
import { ToolPage } from '../../components/ToolPage'
import {
  audioSettings,
  batchAudio,
  setBatchAudio,
  useFormat,
  useSettings,
  type AudioChoices,
} from '../../queue/settings'
import type { Job } from '../../queue/types'
import type { SettingsFor } from '../media/contracts'
import { trayText, useMediaEngine } from '../media/engine'
import { mediaRunner } from '../media/runner'
import { withRecovery } from '../media/recovery'
import { useMemoryGuard } from '../media/useMemoryGuard'
import { EngineWindow } from '../video/EngineWindow'
import { AudioSettingsControls } from './AudioSettings'
import { lengthTag } from './length'

/** The batch as it is now, for every file without settings of its own. */
function readSettings(batch = batchAudio()): SettingsFor {
  return (job) => audioSettings((job.settings as AudioChoices | undefined) ?? batch)
}

function BatchSettings() {
  const format = useFormat('audio')!
  const audio = useSettings((s) => s.audio)
  return <AudioSettingsControls value={{ format, ...audio }} onChange={setBatchAudio} />
}

export default function AudioPage() {
  const status = useMediaEngine('audio')
  const guard = useMemoryGuard()

  async function createRunner(jobs: Job[]) {
    // Read before the question: what was asked about is what runs.
    const batch = batchAudio()
    const settingsFor = readSettings(batch)
    if (!(await guard.confirm(jobs, settingsFor))) return undefined
    return withRecovery(mediaRunner(settingsFor), { tool: 'audio', batch })
  }

  return (
    <>
      <ToolPage
        tool="audio"
        settings={<BatchSettings />}
        createRunner={createRunner}
        admit={(jobs) => guard.confirm(jobs, readSettings())}
        status={trayText(status)}
        tags={lengthTag}
        notices={<EngineWindow status={status} kind="audio" />}
        customise={(job, onClose) => (
          <CustomiseDialog
            job={job}
            batch={batchAudio()}
            Controls={AudioSettingsControls}
            onClose={onClose}
          />
        )}
      />
      {guard.dialog}
    </>
  )
}
