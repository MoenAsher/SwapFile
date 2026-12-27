import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { MessageDialog } from '../../components/MessageDialog'
import { showToast } from '../../components/toasts'
import { countFiles, notVideoMessage } from '../../lib/messages'
import { useQueue } from '../../queue/store'
import { TOOLS } from '../tools'
import styles from './RecoveryDialog.module.css'
import {
  clearUnfinished,
  convertingElsewhere,
  restoreCustomSettings,
  restoreSettings,
  type Unfinished,
} from './recovery'
import { SaferModeCheckbox } from './SaferModeCheckbox'
import { isWebKit } from './saferMode'

/** More names than this would push the buttons off a small screen. */
const NAMED = 5

/** Shown on load when the last conversion never got to its end. */
export default function RecoveryDialog({ unfinished }: { unfinished: Unfinished }) {
  const navigate = useNavigate()
  const picker = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const { files, done } = unfinished

  useEffect(() => {
    let left = false
    void convertingElsewhere().then((elsewhere) => !left && !elsewhere && setOpen(true))
    return () => void (left = true)
  }, [])

  function close() {
    clearUnfinished()
    setOpen(false)
  }

  async function onPick(e: ChangeEvent<HTMLInputElement>) {
    const picked = [...(e.target.files ?? [])]
    if (!picked.length) return
    restoreSettings(unfinished)
    const { added, rejected } = await useQueue.getState().addFiles('video', picked)
    restoreCustomSettings(unfinished, picked)
    close()
    navigate(TOOLS.video.path)
    const parts = []
    if (added) parts.push(`${countFiles(added)} added with the same settings.`)
    if (rejected.length) parts.push(notVideoMessage(rejected, picked.length === 1))
    showToast({ tone: 'info', title: 'Files added again', body: parts.join(' ') })
  }

  return (
    <MessageDialog
      open={open}
      title="Conversion interrupted"
      tone="warning"
      confirmLabel="Re-add files"
      cancelLabel="Close"
      onConfirm={() => picker.current?.click()}
      onCancel={close}
    >
      <div className={styles.body}>
        <p>The page reloaded during a conversion. These files weren't finished:</p>
        <ul className={styles.files}>
          {files.slice(0, NAMED).map((file, i) => (
            <li key={i}>{file.name}</li>
          ))}
          {files.length > NAMED && <li>and {files.length - NAMED} more</li>}
        </ul>
        {done > 0 && (
          <p>{countFiles(done)} had finished. Convert again any that you hadn't saved.</p>
        )}
        {isWebKit() && <SaferModeCheckbox />}
        {/* No type filter: some phones grey out camera files. */}
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          data-testid="re-add"
          onChange={(e) => void onPick(e)}
        />
      </div>
    </MessageDialog>
  )
}
