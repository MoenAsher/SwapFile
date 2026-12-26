/** Fits the longest side within `maxEdge`, keeping the shape. Never enlarges. */
export function fitWithin(
  width: number,
  height: number,
  maxEdge: number | null,
): { width: number; height: number } {
  const longest = Math.max(width, height)
  if (maxEdge === null || longest <= maxEdge) return { width, height }
  const scale = maxEdge / longest
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}
