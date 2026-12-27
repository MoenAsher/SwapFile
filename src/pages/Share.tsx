// Where files shared from another app arrive: it hands them to their tools and makes way.
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { usePage } from '../app/usePage'
import { takeIn } from '../features/intake'
import { SHARE_PROBLEM, type ShareProblem } from '../pwa/share-receive'
import { takeSharedFiles } from '../pwa/sharedFiles'
import styles from './Share.module.css'

const PROBLEMS: Record<ShareProblem, string> = {
  empty: 'No files arrived with that share.',
  unreadable: "The shared files couldn't be read. Try sharing them again.",
  storage: "The shared files couldn't be saved. Your device may be low on storage.",
}
/** From worker/index.ts, which gets the share when this device has no service worker to take it. */
const REOPEN =
  'Swapfile needs to be opened once before sharing to it. Open it, then share your files again.'
const NONE = 'There are no shared files waiting.'
const FAILED = "The shared files couldn't be opened. Add them from Home instead."

export default function Share() {
  const heading = usePage('Shared files')
  const navigate = useNavigate()
  const [query] = useSearchParams()
  const problem = query.has('reopen') ? 'reopen' : query.get(SHARE_PROBLEM)
  const [result, setResult] = useState('')
  const started = useRef(false)
  const open = useRef(false)

  // This page is always where the browser lands, so the focus moves here on a first load too.
  useEffect(() => heading.current?.focus({ preventScroll: true }), [heading])

  useEffect(() => {
    open.current = true
    // Strict Mode runs this twice, and the files must arrive once.
    if (!problem && !started.current) {
      started.current = true
      void takeSharedFiles()
        .then(async (files) => {
          const { path, notice } = await takeIn(files)
          if (!path) setResult(notice || NONE)
          // Someone who has moved on stays where they are: the files are in their lists.
          else if (open.current) void navigate(path, { replace: true, state: { notice } })
        })
        .catch(() => setResult(FAILED))
    }
    return () => {
      open.current = false
    }
  }, [problem, navigate])

  const message =
    problem === 'reopen'
      ? REOPEN
      : problem
        ? (PROBLEMS[problem as ShareProblem] ?? NONE)
        : result || 'Reading the shared files…'

  return (
    <div className={styles.page}>
      <h1 ref={heading} tabIndex={-1}>
        Shared files
      </h1>
      <p role="status">{message}</p>
      {(problem || result) && (
        <p>
          <Link to="/">Go to Home</Link>
        </p>
      )}
    </div>
  )
}
