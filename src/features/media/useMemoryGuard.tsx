import type { UseMemoryGuard } from './contracts'

// Contract: a stand-in until milestone 3, round 2 fills it in.
export const useMemoryGuard: UseMemoryGuard = () => ({
  dialog: null,
  confirm: () => Promise.resolve(true),
})
