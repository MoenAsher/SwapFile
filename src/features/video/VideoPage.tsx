import { useState } from 'react'
import { CustomiseDialog } from '../../components/CustomiseDialog'
import { ToolPage } from '../../components/ToolPage'
import { videoPathFor } from '../../engines/ffmpeg/buildFfmpegArgs'
import {
  batchVideo,
  setBatchVideo,
  useFormat,
  useSettings,
  videoSettings,
  type VideoChoices,
} from '../../queue/settings'
import { useQueue } from '../../queue/store'
import type { Job } from '../../queue/types'
import type { SettingsFor } from '../media/contracts'
import { trayText, useMediaEngine } from '../media/engine'
import { mediaRunner, useRanSettings } from '../media/runner'
import { useMemoryGuard } from '../media/useMemoryGuard'
import { EngineWindow } from './EngineWindow'
import styles from './VideoPage.module.css'
import { VideoSettingsControls } from './VideoSettings'

/** The batch as it is now, for every file without settings of its own. */
function readSettings(): SettingsFor {
  const batch = batchVideo()
  return (job) => videoSettings((job.settings as VideoChoices | undefined) ?? batch)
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
  const combed = useQueue((s) =>
    s.jobs.some(
      (j) =>
        j.tool === 'video' &&
        (j.format === 'mts' || j.format === 'm2ts') &&
        // Shown until the file turns out otherwise, so that the list doesn't move later.
        (!j.probe || j.probe.video?.interlaced),
    ),
  )

  // Only the first start is worth a window. One after a cancel would push the list about.
  const [started, setStarted] = useState(false)
  if (status.state === 'ready' && !started) setStarted(true)

  /** Which way a file will go, or went, once the engine has looked inside it. */
  function path(job: Job): string[] {
    // Holds the line's place, or every row would grow under the user's finger.
    if (!job.probe) return job.status === 'failed' ? [] : ['Not checked yet']
    if (!job.probe.video) return []
    const used = job.status === 'waiting' ? undefined : ran[job.id]
    const choices = (job.settings as VideoChoices | undefined) ?? { format, ...video }
    const settings = used?.kind === 'video' ? used : videoSettings(choices)
    const copies = videoPathFor(job.probe, settings) === 'copy'
    return [copies ? 'Fast copy' : 'Re-encode']
  }

  async function createRunner(jobs: Job[]) {
    const settingsFor = readSettings()
    if (!(await guard.confirm(jobs, settingsFor))) return undefined
    return mediaRunner(settingsFor)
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
        notices={
          <>
            {!(started && status.state === 'starting') && <EngineWindow status={status} />}
            {combed && (
              <p className={styles.hint}>Looks combed on motion? Turn on Deinterlace (slower).</p>
            )}
          </>
        }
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
