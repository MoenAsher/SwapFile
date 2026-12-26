import type { MediaRunner } from './contracts'

// Contract: a stand-in until milestone 3, round 2 fills it in.
export const mediaRunner: MediaRunner = () => () => Promise.reject(new Error('Not built yet'))
