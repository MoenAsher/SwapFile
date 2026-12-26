/** WebKit may still be reading a file after the element that showed it has let go. */
const REVOKE_AFTER_MS = 3000

/** Releases an object URL once nothing can still be reading it. Returns the pending timer. */
export const revokeLater = (url: string) =>
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS)
