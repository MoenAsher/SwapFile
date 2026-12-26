import { describe, expect, it } from 'vitest'
import { PRESETS } from '../../src/engines/ffmpeg/presets'

describe('presets', () => {
  it('lists them in order under the spec names', () => {
    expect(PRESETS.map((p) => [p.id, p.label])).toEqual([
      ['fast', 'Fast, keep quality'],
      ['smaller', 'Smaller file'],
      ['1080p', '1080p'],
      ['720p', '720p'],
      ['480p', '480p'],
      ['gif', 'GIF'],
    ])
  })

  it('has plain hints without dashes or banned words', () => {
    for (const { label, hint } of PRESETS) {
      expect(hint).toBeTruthy()
      expect(`${label} ${hint}`).not.toMatch(
        /[—–]|seamless|elevate|journey|tailored|unlock|empower|effortless/i,
      )
    }
  })
})
