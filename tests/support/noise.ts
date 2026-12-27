/** What WebKit logs as errors by itself, with no effect on the page. Nothing else is ignored. */
const NOISE = [
  // Its own video controls, when they go before their icons have loaded.
  /^Button failed to load, iconName = /,
  // The page was left while it was reading Cache Storage. The next page reads it again.
  /^Cache API operation failed: Context is stopped$/,
]

export const isNoise = (text: string) => NOISE.some((pattern) => pattern.test(text))
