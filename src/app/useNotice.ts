import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'

/** What Home or a share had to say about the files it sent here, as the page opened. */
export function useNotice(): string {
  const location = useLocation()
  const [notice] = useState(() => (location.state as { notice?: string } | null)?.notice ?? '')
  // The browser keeps the state through a reload, which empties the lists the notice is about.
  useEffect(() => {
    if (notice) history.replaceState({ ...(history.state as object | null), usr: null }, '')
  }, [notice])
  return notice
}
