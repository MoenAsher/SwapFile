import { useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { APP_NAME } from '../config'
import { saveFile } from '../lib/share'
import { zipFiles, type NamedBlob } from '../lib/zip'
import type { ToolId } from '../queue/types'
import { showToast } from './toasts'

export function ZipButton({ tool, files }: { tool: ToolId; files: NamedBlob[] }) {
  const [zipping, setZipping] = useState(false)
  // State updates too late to stop a second press in the same frame.
  const busy = useRef(false)

  async function download() {
    if (busy.current) return
    busy.current = true
    setZipping(true)
    try {
      const blob = await zipFiles(files)
      saveFile({ name: `${APP_NAME.toLowerCase()}-${tool.replace('/', '-')}.zip`, blob })
    } catch {
      showToast({ tone: 'error', title: "Couldn't make the zip", body: 'Save files one by one.' })
    } finally {
      busy.current = false
      setZipping(false)
    }
  }

  // Not `disabled`, which would drop the keyboard's focus while the zip is made.
  return (
    <button
      type="button"
      className="button"
      aria-disabled={zipping}
      onClick={() => void download()}
    >
      <Download size={20} strokeWidth={1.5} aria-hidden />
      {zipping ? 'Making the zip…' : 'Download all (.zip)'}
    </button>
  )
}
