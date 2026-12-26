import { useEffect, useRef } from 'react'
import { useNavigationType } from 'react-router-dom'
import { APP_NAME } from '../config'

/** Sets the tab title and, after in-app navigation, moves focus to the returned heading ref. */
export function usePage(title?: string) {
  const heading = useRef<HTMLHeadingElement>(null)
  const arrivedByLink = useNavigationType() !== 'POP'

  useEffect(() => {
    document.title = title ? `${title} | ${APP_NAME}` : `${APP_NAME}: convert files on your phone`
  }, [title])

  useEffect(() => {
    if (!arrivedByLink) return
    window.scrollTo(0, 0)
    heading.current?.focus({ preventScroll: true })
  }, [arrivedByLink])

  return heading
}
