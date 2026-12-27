import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { manifest } from '../../src/pwa/manifest'
import { SHARE_FIELD, SHARE_PATH } from '../../src/pwa/messages'

const desk = /--desk: (#[0-9a-f]{6});/.exec(readFileSync('src/styles/tokens.css', 'utf8'))?.[1]

/** Width, height and colour type, from the PNG's header. */
function png(path: string) {
  const data = readFileSync(`public${path}`)
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20), colour: data[25] }
}

describe('manifest', () => {
  it('takes its colours from the tokens, as index.html does', () => {
    expect(manifest.theme_color).toBe(desk)
    expect(manifest.background_color).toBe(desk)
    const html = readFileSync('index.html', 'utf8')
    expect(/name="theme-color" content="([^"]+)"/.exec(html)?.[1]?.toLowerCase()).toBe(desk)
  })

  it('can be installed as a standalone app at the root', () => {
    expect(manifest).toMatchObject({
      id: '/',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      lang: 'en',
    })
    expect(manifest.icons?.map((i) => `${i.sizes} ${i.purpose}`)).toEqual([
      '192x192 any',
      '512x512 any',
      '192x192 maskable',
      '512x512 maskable',
    ])
  })

  it('takes files shared from other apps, as a POST the worker answers', () => {
    expect(manifest.share_target).toEqual({
      action: SHARE_PATH,
      method: 'POST',
      enctype: 'multipart/form-data',
      params: { files: [{ name: SHARE_FIELD, accept: expect.any(Array) }] },
    })
    const files = manifest.share_target!.params.files
    expect([files].flat()[0]!.accept).toEqual(
      expect.arrayContaining(['video/*', 'image/*', 'application/pdf', 'audio/*', '.mts', '.m2ts']),
    )
  })

  it('asks not to replace an open window', () => {
    expect(manifest.launch_handler).toEqual({ client_mode: 'navigate-new' })
  })

  it('has every icon it names, at the stated size', () => {
    for (const { src, sizes } of manifest.icons ?? []) {
      expect(existsSync(`public${src}`), src).toBe(true)
      const { width, height } = png(src)
      expect(`${width}x${height}`, src).toBe(sizes)
    }
  })

  it('has an opaque 180px icon for Apple', () => {
    // Colour type 2 is colour with no transparency.
    expect(png('/icons/apple-touch-icon.png')).toEqual({ width: 180, height: 180, colour: 2 })
  })
})
