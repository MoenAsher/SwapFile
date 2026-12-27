import { CustomiseDialog } from '../../components/CustomiseDialog'
import { ToolPage } from '../../components/ToolPage'
import { videoPathFor } from '../../engines/ffmpeg/buildFfmpegArgs'
import {
  batchVideo,
  setBatchVideo,
  useFormat,
  useSettings,
  videoPageSettings,
  type VideoChoices,
} from '../../queue/settings'
import { useQueue } from '../../queue/store'
import type { Job } from '../../queue/types'
import { lengthTag } from '../audio/length'
import type { SettingsFor } from '../media/contracts'
import { trayText, useMediaEngine } from '../media/engine'
import { mediaRunner, useRanSettings } from '../media/runner'
import { withRecovery } from '../media/recovery'
import { useMemoryGuard } from '../media/useMemoryGuard'
import { AUDIO_ONLY } from '../tools'
import { EngineWindow } from './EngineWindow'
import styles from './VideoPage.module.css'
import { VideoSettingsControls } from './VideoSettings'

/** The batch as it is now, for every file without settings of its own. */
function readSettings(batch = batchVideo()): SettingsFor {
  return (job) => videoPageSettings((job.settings as VideoChoices | undefined) ?? batch)
}

function BatchSettings() {
  const format = useFormat('video')!
  const video = useSettings((s) => s.video)
  return <VideoSettingsControls value={{ format, ...video }} onChange={setBatchVideo} />
}

export default function VideoPage() {
  const status = useMediaEngine('video')
  const guard = useMemoryGuard()
  const format = useFormat('video')!
  const video = useSettings((s) => s.video)
  const ran = useRanSettings()
  const interlaced = useQueue((s) =>
    s.jobs.some(
      (j) =>
        j.tool === 'video' &&
        ((j.settings as VideoChoices | undefined)?.format ?? format) !== AUDIO_ONLY &&
        (j.format === 'mts' || j.format === 'm2ts') &&
        j.probe?.video?.interlaced,
    ),
  )

  /**
   * Which way a file will go, or went, once the engine has looked inside it. For one going to
   * sound alone, how long it is.
   */
  function path(job: Job): string[] {
    const used = job.status === 'waiting' ? undefined : ran[job.id]
    const choices = (job.settings as VideoChoices | undefined) ?? { format, ...video }
    const settings = used ?? videoPageSettings(choices)
    if (settings.kind === 'audio') return lengthTag(job)
    // Holds the line's place, or every row would grow under the user's finger.
    if (!job.probe) return job.status === 'failed' ? [] : ['Not checked yet']
    if (!job.probe.video) return []
    const copies = videoPathFor(job.probe, settings) === 'copy'
    return [copies ? 'Fast copy' : 'Re-encode']
  }

  async function createRunner(jobs: Job[]) {
    // Read before the question: what was asked about is what runs.
    const batch = batchVideo()
    const settingsFor = readSettings(batch)
    if (!(await guard.confirm(jobs, settingsFor))) return undefined
    return withRecovery(mediaRunner(settingsFor), { tool: 'video', batch })
  }

  return (
    <>
      <ToolPage
        tool="video"
        settings={<BatchSettings />}
        createRunner={createRunner}
        admit={(jobs) => guard.confirm(jobs, readSettings())}
        status={trayText(status)}
        tags={path}
        notices={<EngineWindow status={status} kind="video" />}
        hint={interlaced ? 'Looks combed on motion? Turn on Deinterlace (slower).' : undefined}
        customise={(job, onClose) => (
          <CustomiseDialog
            job={job}
            batch={batchVideo()}
            Controls={VideoSettingsControls}
            onClose={onClose}
          />
        )}
        preview={({ url, name, blob }) =>
          blob.type.startsWith('image/') ? (
            <img src={url} alt={`Preview of ${name}`} />
          ) : (
            <video
              className={styles.video}
              src={url}
              controls
              playsInline
              aria-label={`Preview of ${name}`}
            />
          )
        }
      />
      {guard.dialog}
    </>
  )
}
