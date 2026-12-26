import { expose } from 'comlink'
import { runConversion, type CreateSurface, type ImageSource } from './convert'
import type { ImageSettings } from './types'

const createSurface: CreateSurface = (width, height) => {
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('No 2D canvas context.')
  return {
    context,
    toBlob: (type, quality) => canvas.convertToBlob({ type, quality }),
    release() {
      canvas.width = canvas.height = 0
    },
  }
}

const api = {
  convert: (source: ImageSource, settings: ImageSettings) =>
    runConversion(source, settings, createSurface),
}
export type ImageWorkerApi = typeof api

expose(api)
