// Contract: signatures only until milestone 3, round 1 fills them in.

export interface MemoryCheck {
  inputBytes: number
  /** Expected size of the result. */
  outputBytes: number
  /** False when the engine has to copy the input into memory. */
  mounted: boolean
  /** Phone or tablet. */
  mobile: boolean
  /** navigator.deviceMemory, where the browser has it. */
  deviceMemoryGB?: number
}

export interface MemoryVerdict {
  needBytes: number
  limitBytes: number
  tooLarge: boolean
}

export function checkMemory(_check: MemoryCheck): MemoryVerdict {
  throw new Error('Not built yet')
}

/** The §7.4 warning. Leaves out the "Fast" advice when that is already the choice. */
export function tooLargeMessage(
  _inputBytes: number,
  _options: { mobile: boolean; fast: boolean },
): string {
  throw new Error('Not built yet')
}
