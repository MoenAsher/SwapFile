import { describe, expect, it } from 'vitest'
import { DEFAULT_IMAGE_SETTINGS } from '../../src/engines/image/types'
import { imageSettings, maxEdge, useSettings, type PictureChoices } from '../../src/queue/settings'

const choices = useSettings.getState().pictures
const sized = (patch: Partial<PictureChoices>) => maxEdge({ ...choices, ...patch })

describe('picture settings', () => {
  it('start as the engine defaults', () => {
    expect(imageSettings('JPG', choices)).toEqual(DEFAULT_IMAGE_SETTINGS)
    expect(imageSettings('WebP', choices).format).toBe('webp')
  })

  it('turn the size choice into a longest side', () => {
    expect(sized({ size: '2048' })).toBe(2048)
    expect(sized({ size: 'custom', customEdge: '800' })).toBe(800)
  })

  it.each(['', '0', '-5', '12.5', 'wide'])('keep the original size for "%s"', (customEdge) => {
    expect(sized({ size: 'custom', customEdge })).toBeNull()
  })
})
