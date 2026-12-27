/** Every browser on an iPhone or iPad, whose file picker greys out types it has no name for. */
export function isIOS({ userAgent, maxTouchPoints } = navigator): boolean {
  return (
    /iPhone|iPad|iPod/.test(userAgent) || (userAgent.includes('Macintosh') && maxTouchPoints > 1)
  )
}

/** Phone or tablet. iPads say they are Macs, but Macs have no touch screen. */
export function isMobile(): boolean {
  const { userAgentData, userAgent } = navigator as Navigator & {
    userAgentData?: { mobile: boolean }
  }
  return userAgentData?.mobile === true || /Android|Mobile/.test(userAgent) || isIOS()
}
