import { ToolPage } from '../../components/ToolPage'
import { imageSettings, useSettings } from '../../queue/settings'
import { useImageEngine } from './engine'
import { PictureSettings } from './PictureSettings'
import { pictureRunner } from './runner'

/** Reads the settings at the press, so one batch is converted one way. */
function createRunner() {
  const { formats, pictures } = useSettings.getState()
  return pictureRunner(imageSettings(formats.pictures ?? 'JPG', pictures))
}

export default function PicturesPage() {
  const concurrency = useImageEngine()
  return (
    <ToolPage
      tool="pictures"
      settings={<PictureSettings />}
      createRunner={createRunner}
      concurrency={concurrency}
      preview={({ url, name }) => <img src={url} alt={`Preview of ${name}`} />}
    />
  )
}
