/** Phone or tablet. iPads say they are Macs, but Macs have no touch screen. */
export function isMobile(): boolean {
  const { userAgentData, userAgent, maxTouchPoints } = navigator as Navigator & {
    userAgentData?: { mobile: boolean }
  }
  return (
    userAgentData?.mobile === true ||
    /Android|iPhone|iPad|iPod|Mobile/.test(userAgent) ||
    (userAgent.includes('Macintosh') && maxTouchPoints > 1)
  )
}
