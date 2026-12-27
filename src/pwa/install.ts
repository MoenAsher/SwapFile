import { create } from 'zustand'
import { useToasts } from '../components/toasts'
import { isIOS } from '../features/media/device'
import { useQueue } from '../queue/store'

/** Chrome's offer to install. It isn't in the DOM's own types. */
interface InstallPrompt extends Event {
  prompt: () => Promise<unknown>
}

/** In sessionStorage once this visit is counted, so that a reload isn't a second one. */
const VISIT_KEY = 'visit'
/** In localStorage after the first visit. */
const VISITED_KEY = 'visited'
/** In localStorage once the hint has been up, which it is only once. */
const HINT_KEY = 'install-hint'

export const useInstall = create<{
  prompt: InstallPrompt | null
  installed: boolean
  hint: boolean
}>()(() => ({ prompt: null, installed: false, hint: false }))

/** Whether this is the installed app and not a browser tab. */
export const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true

/** Without storage the hint couldn't stay dismissed, so then there is none. */
function offerHint() {
  try {
    if (localStorage.getItem(HINT_KEY) !== null) return
    localStorage.setItem(HINT_KEY, '1')
  } catch {
    return
  }
  useInstall.setState({ hint: true })
}

function isReturnVisit(): boolean {
  try {
    if (sessionStorage.getItem(VISIT_KEY) !== null) return false
    sessionStorage.setItem(VISIT_KEY, '1')
    const before = localStorage.getItem(VISITED_KEY) !== null
    localStorage.setItem(VISITED_KEY, '1')
    return before
  } catch {
    return false
  }
}

/** iPhone and iPad have no install prompt, so they get the hint. */
function watchForHint() {
  if (!isIOS() || isStandalone()) return
  if (isReturnVisit()) offerHint()
  useQueue.subscribe(({ jobs }) => {
    if (jobs.some((job) => job.status === 'done')) offerHint()
  })
  // The PDF tools that make one file from many only show here: their code stays out of Home.
  useToasts.subscribe(({ toasts }) => {
    if (toasts.some((toast) => toast.title === 'Conversion complete')) offerHint()
  })
}

/** Catches the browser's offer to install, which comes once and early. */
export function watchInstall(): void {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    useInstall.setState({ prompt: event as InstallPrompt })
  })
  window.addEventListener('appinstalled', () =>
    useInstall.setState({ prompt: null, installed: true }),
  )
  watchForHint()
}

/** Shows the browser's own dialog. Each offer can only be used once. */
export async function install(): Promise<void> {
  const { prompt } = useInstall.getState()
  useInstall.setState({ prompt: null })
  await prompt?.prompt()
}

export const dismissHint = () => useInstall.setState({ hint: false })
