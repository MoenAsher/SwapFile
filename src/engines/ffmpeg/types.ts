// Contract between the ffmpeg engine, the argument builder and the pages.

export type VideoFormat = 'mp4' | 'mov' | 'mkv' | 'webm' | 'gif'
export type AudioFormat = 'mp3' | 'm4a' | 'wav' | 'flac' | 'ogg'

export interface VideoStream {
  /** Position in the file, as in `-map 0:<index>`. Cover art is never reported as the video. */
  index: number
  /** ffmpeg's codec name, e.g. "h264" or "hevc". */
  codec: string
  /** As shown, once any rotation in the file is applied. ffmpeg's filters see it that way too. */
  width: number
  height: number
  fps: number | null
  interlaced: boolean
}

export interface AudioStream {
  index: number
  codec: string
  sampleRate: number | null
  channels: number | null
}

/** A picture attached to a song. */
export interface CoverArt {
  index: number
  /** Usually "mjpeg" or "png". */
  codec: string
}

export interface ProbeResult {
  /** ffmpeg's demuxer name, e.g. "mpegts" or "mov,mp4,m4a,3gp,3g2,mj2". */
  container: string
  /** Seconds, or null when the file doesn't say. */
  duration: number | null
  /** The first of each kind, or null when there is none. */
  video: VideoStream | null
  audio: AudioStream | null
  /** Left out when there is none. */
  cover?: CoverArt
}

export type VideoPreset = 'fast' | 'smaller' | '1080p' | '720p' | '480p' | 'gif'

/** Seconds from the start of the clip. Null leaves that end alone. */
export interface Trim {
  start: number | null
  end: number | null
}

/** Null always means "not set by the user": the preset, or the source, decides. */
export interface VideoSettings {
  kind: 'video'
  format: VideoFormat
  preset: VideoPreset
  /** Length of the output's short side: 720 is 1280x720, or 720x1280 when upright. */
  shortSide: number | null
  /** 18 to 32. */
  crf: number | null
  fps: 25 | 30 | null
  deinterlace: boolean
  mute: boolean
  /** kbit/s. */
  audioBitrate: number | null
  trim: Trim
}

export type AudioPreset = 'standard' | 'high' | 'smaller' | 'voice'

/**
 * Sound only, from an audio or a video file. Null means "not set by the user" here too. WAV and FLAC
 * ignore the preset and the bitrate, but not the other options.
 */
export interface AudioSettings {
  kind: 'audio'
  format: AudioFormat
  preset: AudioPreset
  /** kbit/s. */
  audioBitrate: 96 | 128 | 192 | 256 | 320 | null
  channels: 1 | 2 | null
  /** Ignored for OGG, whose Opus sound is always 48000. */
  sampleRate: 44100 | 48000 | null
  /** Evens out the loudness. Slow. */
  normalise: boolean
  trim: Trim
}

export type ConvertSettings = VideoSettings | AudioSettings

export const DEFAULT_VIDEO_SETTINGS: VideoSettings = {
  kind: 'video',
  format: 'mp4',
  preset: 'fast',
  shortSide: null,
  crf: null,
  fps: null,
  deinterlace: false,
  mute: false,
  audioBitrate: null,
  trim: { start: null, end: null },
}

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  kind: 'audio',
  format: 'mp3',
  preset: 'standard',
  audioBitrate: null,
  channels: null,
  sampleRate: null,
  normalise: false,
  trim: { start: null, end: null },
}

/** Whether the picture is copied untouched ("Fast copy") or made again ("Re-encode"). */
export type VideoPath = 'copy' | 'encode'

/** The engine mounts every input here, so odd file names never reach a command. */
export const INPUT_PATH = '/in/input'
export const outputPath = (format: VideoFormat | AudioFormat) => `/out/output.${format}`

export const OUTPUT_MIME: Record<VideoFormat | AudioFormat, string> = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
  webm: 'video/webm',
  gif: 'image/gif',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
}

/** `mt` is "Fast mode" in the taskbar, `st` is "Slow mode". */
export type EngineMode = 'mt' | 'st'

export type EngineStatus =
  | { state: 'idle' }
  /** Bytes after decompression. `downloadMB` is what the user's connection carries. */
  | { state: 'downloading'; loaded: number; total: number; downloadMB: number }
  | { state: 'starting' }
  | { state: 'ready'; mode: EngineMode }
  /** The next load(), probe() or run() tries again. */
  | { state: 'failed'; message: string; log: string }

export interface RunRequest {
  file: File
  /** From buildFfmpegArgs. The last one is the output path. */
  args: string[]
  /** Length of the output in seconds, for progress. Null reports no progress. */
  duration: number | null
  /**
   * True runs it on the single-threaded core, switching to that one first if need be. Otherwise it
   * runs on the best core this device has.
   */
  singleThread?: boolean
}

export interface RunOptions {
  signal: AbortSignal
  /** 0 to 99, and never goes back. */
  onProgress: (percent: number) => void
}

/**
 * Calls queue up and run one at a time. All of them load the engine when needed, and reject with
 * ConversionError, or with an AbortError DOMException when their `signal` aborts.
 */
export interface FfmpegEngine {
  load(): Promise<void>
  probe(file: File, signal?: AbortSignal): Promise<ProbeResult>
  /**
   * Aborting `signal` is how a run is cancelled: it terminates the core, which loads again for the
   * next call. Probes that were queued behind it still answer.
   */
  run(request: RunRequest, options: RunOptions): Promise<Blob>
  status(): EngineStatus
  /** Returns the function that stops the updates. */
  subscribe(listener: (status: EngineStatus) => void): () => void
  /** Whether inputs are mounted (true) or copied into memory. Null until a file has been opened. */
  mountsInputs(): boolean | null
  /** Stops everything. The engine can't be used afterwards. */
  dispose(): void
}

/** Exported from `engines/ffmpeg/client.ts`. */
export type CreateFfmpegEngine = () => FfmpegEngine

/** Exported from `engines/ffmpeg/buildFfmpegArgs.ts`. All pure. */
export type BuildFfmpegArgs = (probe: ProbeResult, settings: ConvertSettings) => string[]
export type VideoPathFor = (probe: ProbeResult, settings: VideoSettings) => VideoPath
/** Length of the output in seconds after trimming, or null when unknown. */
export type OutputDuration = (probe: ProbeResult, settings: ConvertSettings) => number | null
