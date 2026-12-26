import { describe, expect, it, vi } from 'vitest'
import { encode, type Surface, type WasmEncoders } from '../../src/engines/image/encode'

function setup(canWriteWebp: boolean) {
  const toBlob = vi.fn<Surface['toBlob']>(async (type) => {
    const written = type === 'image/webp' && !canWriteWebp ? 'image/png' : type
    return new Blob(['canvas'], { type: written })
  })
  const context = { canvas: { width: 2, height: 1 }, getImageData: () => ({}) as ImageData }
  const surface = { context, toBlob, release() {} } as unknown as Surface
  const wasm = {
    webp: vi.fn<WasmEncoders['webp']>(async () => new ArrayBuffer(3)),
    avif: vi.fn<WasmEncoders['avif']>(async () => new ArrayBuffer(4)),
  }
  return { surface, toBlob, wasm }
}

describe('encoder choice', () => {
  it.each([
    ['jpg', 'image/jpeg', 0.7],
    ['png', 'image/png', undefined],
    ['webp', 'image/webp', 0.7],
  ] as const)('writes %s with the canvas', async (format, type, quality) => {
    const { surface, toBlob, wasm } = setup(true)
    expect((await encode(surface, format, 70, wasm)).type).toBe(type)
    expect(toBlob.mock.calls[0]?.[1]).toBe(quality)
    expect(wasm.webp).not.toHaveBeenCalled()
    expect(wasm.avif).not.toHaveBeenCalled()
  })

  it('uses jSquash for WebP when the canvas hands back a PNG', async () => {
    const { surface, wasm } = setup(false)
    const blob = await encode(surface, 'webp', 70, wasm)
    expect([blob.type, blob.size]).toEqual(['image/webp', 3])
    expect(wasm.webp).toHaveBeenCalledWith(expect.anything(), 70)
  })

  it('always uses jSquash for AVIF', async () => {
    const { surface, toBlob, wasm } = setup(true)
    const blob = await encode(surface, 'avif', 55, wasm)
    expect([blob.type, blob.size]).toEqual(['image/avif', 4])
    expect(wasm.avif).toHaveBeenCalledWith(expect.anything(), 55)
    expect(toBlob).not.toHaveBeenCalled()
  })
})
