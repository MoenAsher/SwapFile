// The balloon that offers a new version. Loaded only when there is one.
import { createRoot } from 'react-dom/client'
import { MessageDialog } from '../components/MessageDialog'
import { dismissToast, showToast, updateToast } from '../components/toasts'
import { useTasks } from '../features/pdf/task'
import { isConverting } from '../lib/unload'
import { useQueue } from '../queue/store'
import type { WorkerMessage } from './messages'

const BUSY = 'It can restart when the conversion has finished.'

let offered: ServiceWorker | null = null
/** The balloon on screen, which a still newer version replaces. */
let balloon = ''

/** Whether a restart would throw something away: files in a list, or finished results. */
const hasFiles = () => {
  const { jobs, held } = useQueue.getState()
  return (
    jobs.length > 0 ||
    Object.values(held).some((files) => files?.length) ||
    Object.values(useTasks.getState()).some((task) => task?.outputs.length)
  )
}

/** Hands over to the new version and reloads this tab, and only this one. */
function restart(registration: ServiceWorkerRegistration) {
  // None waiting: another tab already restarted into it.
  if (!registration.waiting) return location.reload()
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), {
    once: true,
  })
  const message: WorkerMessage = { type: 'activate' }
  registration.waiting.postMessage(message)
}

/** Asks before the files go. */
function confirmRestart(onConfirm: () => void) {
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const close = () => {
    // Closed before it goes, or the browser doesn't give the focus back.
    host.querySelector('dialog')?.close()
    root.unmount()
    host.remove()
  }
  root.render(
    <MessageDialog
      open
      title="Restart to update?"
      tone="warning"
      confirmLabel="Restart"
      onConfirm={() => {
        close()
        onConfirm()
      }}
      onCancel={close}
    >
      Restarting clears your files, finished ones too. Save what you need first.
    </MessageDialog>,
  )
}

export function offerUpdate(registration: ServiceWorkerRegistration): void {
  if (registration.waiting === offered) return
  offered = registration.waiting

  const unlessConverting = async (go: () => void) => {
    if (await isConverting()) updateToast(id, { body: BUSY })
    else go()
  }
  dismissToast(balloon)
  const id: string = showToast({
    tone: 'info',
    title: 'New version ready',
    body: 'Restart to update.',
    action: {
      label: 'Restart',
      onSelect: () =>
        void unlessConverting(() => {
          if (!hasFiles()) return restart(registration)
          // A conversion may have started while the question was open.
          confirmRestart(() => void unlessConverting(() => restart(registration)))
        }),
    },
  })
  balloon = id
}
