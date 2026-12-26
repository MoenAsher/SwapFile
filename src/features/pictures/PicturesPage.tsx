import { CustomiseDialog } from '../../components/CustomiseDialog'
import { ToolPage } from '../../components/ToolPage'
import type { Runner } from '../../queue/contracts'
import { imageSettings, useFormat, useSettings } from '../../queue/settings'
import { useImageEngine } from './engine'
import { PictureSettings, type FileChoices } from './PictureSettings'
import { pictureRunner } from './runner'

const batchChoices = (): FileChoices => {
  const { formats, pictures } = useSettings.getState()
  return { format: formats.pictures ?? 'JPG', ...pictures }
}

/** Reads the batch's settings at the press, so it is converted one way. */
function createRunner(): Runner {
  const batch = batchChoices()
  return (job, context) => {
    const { format, ...choices } = (job.settings as FileChoices | undefined) ?? batch
    return pictureRunner(imageSettings(format, choices))(job, context)
  }
}

function BatchSettings() {
  const format = useFormat('pictures')!
  const pictures = useSettings((s) => s.pictures)
  return (
    <PictureSettings
      value={{ format, ...pictures }}
      onChange={({ format: next, ...choices }) => {
        useSettings.getState().setFormat('pictures', next)
        useSettings.getState().setPictures(choices)
      }}
    />
  )
}

export default function PicturesPage() {
  const concurrency = useImageEngine()
  return (
    <ToolPage
      tool="pictures"
      settings={<BatchSettings />}
      createRunner={createRunner}
      concurrency={concurrency}
      customise={(job, onClose) => (
        <CustomiseDialog
          job={job}
          batch={batchChoices()}
          Controls={PictureSettings}
          onClose={onClose}
        />
      )}
      preview={({ url, name }) => <img src={url} alt={`Preview of ${name}`} />}
    />
  )
}
