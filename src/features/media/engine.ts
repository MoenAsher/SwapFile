import type { MediaEngineHooks } from './contracts'

// Contract: stand-ins until milestone 3, round 2 fills them in.
export const useMediaEngine: MediaEngineHooks['useMediaEngine'] = () => ({ state: 'idle' })
export const trayText: MediaEngineHooks['trayText'] = () => undefined
