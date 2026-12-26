import { Download, Eye, Share2 } from 'lucide-react'
import { canShareFiles, saveFile, shareFiles } from '../lib/share'
import type { Job } from '../queue/types'
import { showToast } from './toasts'

interface Props {
  output: NonNullable<Job['output']>
  onPreview?: () => void
}

/** Save, Share and Preview for one finished file. */
export function ResultActions({ output, onPreview }: Props) {
  const file = { name: output.name, blob: output.blob }

  async function share() {
    // Nothing may be awaited before this call, or the browser refuses the share sheet.
    if ((await shareFiles([file])) === 'failed')
      showToast({ tone: 'error', title: "Couldn't share", body: 'Use Save instead.' })
  }

  return (
    <>
      <button
        type="button"
        className="button"
        aria-label={`Save ${output.name}`}
        onClick={() => saveFile(file)}
      >
        <Download size={20} strokeWidth={1.5} aria-hidden />
        Save
      </button>
      {canShareFiles([file]) && (
        <button
          type="button"
          className="button"
          aria-label={`Share ${output.name}`}
          onClick={() => void share()}
        >
          <Share2 size={20} strokeWidth={1.5} aria-hidden />
          Share
        </button>
      )}
      {onPreview && (
        <button
          type="button"
          className="button"
          aria-label={`Preview ${output.name}`}
          onClick={onPreview}
        >
          <Eye size={20} strokeWidth={1.5} aria-hidden />
          Preview
        </button>
      )}
    </>
  )
}
