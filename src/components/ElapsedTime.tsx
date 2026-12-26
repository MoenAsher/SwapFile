import { useEffect, useState } from 'react'
import { formatElapsed } from './elapsed'

/** Time since `since`, ticking once a second. */
export function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  return <span>{formatElapsed(now - since)}</span>
}
