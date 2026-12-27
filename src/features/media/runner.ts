import { create } from 'zustand'
import { buildFfmpegArgs, outputDuration, videoPathFor } from '../../engines/ffmpeg/buildFfmpegArgs'
import { presetFor } from '../../engines/ffmpeg/presets'
import {
  INPUT_PATH,
  outputPath,
  type ConvertSettings,
  type FfmpegEngine,
} from '../../engines/ffmpeg/types'
import { ConversionError, UNREADABLE } from '../../lib/errors'
import { tooLargeMessage } from '../../lib/memory'
import type { MediaRunner } from './contracts'
import { isMobile } from './device'
import { abortable, loadEngine, probeFor } from './engine'
import { saferMode } from './saferMode'

const RE_ENCODED = "Re-encoded, because this clip can't be cut without it."

/** Fails unless a frame of the picture can be decoded. */
const ONE_FRAME = [
  ...['-i', INPUT_PATH, '-map', '0:v:0', '-frames:v', '1', '-vf', 'scale=16:16'],
  outputPath('gif'),
]

async function lostPicture(engine: FfmpegEngine, output: File, signal: AbortSignal) {
  try {
    if (!(await engine.probe(output, signal)).video) return true
    // MKV keeps a picture track with nothing in it, which a probe can't tell apart.
    await engine.run(
      { file: output, args: ONE_FRAME, duration: null },
      { signal, onProgress: () => {} },
    )
    return false
  } catch (error) {
    if (error instanceof ConversionError && error.message === UNREADABLE) return true
    throw error
  }
}

/**
 * By job id, the settings its latest run is using. They differ from the job's own when the batch
 * has changed since, or when a cut had to be re-encoded, so a row can say what really ran.
 */
export const useRanSettings = create<Record<string, ConvertSettings>>()(() => ({}))

export const mediaRunner: MediaRunner =
  (settingsFor) =>
  async (job, { signal, onProgress }) => {
    const settings = settingsFor(job)
    useRanSettings.setState({ [job.id]: settings })
    const engine = await abortable(loadEngine(), signal)
    try {
      const probe = await probeFor(engine, job, signal)

      const convert = async (using: ConvertSettings, report: (percent: number) => void) => {
        useRanSettings.setState({ [job.id]: using })
        const args = buildFfmpegArgs(probe, using)
        const path = args.at(-1) ?? ''
        const encodes = using.kind === 'video' && videoPathFor(probe, using) === 'encode'
        const blob = await engine.run(
          {
            file: job.file,
            args,
            duration: outputDuration(probe, using),
            singleThread: encodes && saferMode(),
          },
          { signal, onProgress: report },
        )
        return { blob, ext: path.slice(path.lastIndexOf('.') + 1) }
      }

      const cutCopy =
        settings.kind === 'video' &&
        videoPathFor(probe, settings) === 'copy' &&
        buildFfmpegArgs(probe, settings).includes('-ss')
      if (!cutCopy) return await convert(settings, onProgress)

      // A copy takes seconds and may be thrown away, so it reports no progress to go back on.
      const copy = await convert(settings, () => {})
      const output = new File([copy.blob], `output.${copy.ext}`)
      if (!probe.video || !(await lostPicture(engine, output, signal))) return copy
      // Naming the quality rules out copying.
      const again = await convert({ ...settings, crf: presetFor(settings.preset).crf }, onProgress)
      return { ...again, note: RE_ENCODED }
    } catch (error) {
      if (!(error instanceof ConversionError)) throw error
      const { OUT_OF_MEMORY } = await import('../../engines/ffmpeg/client')
      if (error.message !== OUT_OF_MEMORY) throw error
      const fast = settings.kind !== 'video' || settings.preset === 'fast'
      throw new ConversionError(
        tooLargeMessage(job.file.size, { mobile: isMobile(), fast, kind: job.kind }),
        error.log,
      )
    }
  }
