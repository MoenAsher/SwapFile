import { useCallback, useRef } from 'react'

/**
 * A ref for two elements that replace each other. If the outgoing one had focus, the incoming
 * one gets it, so keyboard users keep their place.
 */
export function useFocusHandover() {
  const current = useRef<HTMLElement | null>(null)
  const hadFocus = useRef(false)

  return useCallback((el: HTMLElement | null) => {
    if (!el) {
      // React detaches refs before it removes the element, so focus is still there to see.
      hadFocus.current = document.activeElement === current.current
    } else if (hadFocus.current) {
      hadFocus.current = false
      el.focus()
    }
    current.current = el
  }, [])
}
