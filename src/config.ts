export const APP_NAME = 'Swapfile'

interface CoreFile {
  file: string
  sha256: string
  /** Size after decompression: the CDN's content-length is the compressed size. */
  bytes: number
}
interface Core {
  /** What the connection carries, for the loading text. */
  downloadMB: number
  js: CoreFile
  wasm: CoreFile
  /** Only 0.12.x ships its threads' script as a separate file. */
  worker?: CoreFile
}

/**
 * Pinned ffmpeg cores. The hashes are checked after download. To switch version,
 * change FFMPEG_CORE_VERSION.
 * 0.12.10 runs without threads (Slow mode), because @ffmpeg/ffmpeg 0.13 can't start its thread
 * script, and it can't make WebM: its VP9 encoder crashes.
 */
const FFMPEG_CORES = {
  '0.13.0': {
    mt: {
      downloadMB: 9,
      js: {
        file: 'ffmpeg-core.js',
        sha256: '10751a1a14f75f8d23fae4f2416f1e73c11ff7b196e6182c2bb038aa466d7f00',
        bytes: 105164,
      },
      wasm: {
        file: 'ffmpeg-core.wasm',
        sha256: '5e9cae09729465533753dda40d0868c205d547d811c54b5d6a3dee7f566ed8d1',
        bytes: 32917582,
      },
    },
    st: {
      downloadMB: 11,
      js: {
        file: 'ffmpeg-core.js',
        sha256: '3768cf6956aed622263e073851e8fbda70fc18edf6b4daa66d04ae55ed262b5f',
        bytes: 114239,
      },
      wasm: {
        file: 'ffmpeg-core.wasm',
        sha256: '835a6df221f059011db44c2d3a77bdfc3028518e505e9deb05c380ccc6fd5996',
        bytes: 34716119,
      },
    },
  },
  '0.12.10': {
    mt: {
      downloadMB: 7,
      js: {
        file: 'ffmpeg-core.js',
        sha256: '270a2e6ff945e173238610669a3f7132df5f9c52698a9bf708cf5c2ab6bda0de',
        bytes: 128947,
      },
      wasm: {
        file: 'ffmpeg-core.wasm',
        sha256: 'be2c97605366b78f3f13e21b52e81a55a79e1f29c133b03a68ec187b1a2ec41a',
        bytes: 32718323,
      },
      worker: {
        file: 'ffmpeg-core.worker.js',
        sha256: 'f77898d631dc010b45c29c23cb4379c611a7d7b131bf591d08a656bb729a4ca3',
        bytes: 2115,
      },
    },
    st: {
      downloadMB: 7,
      js: {
        file: 'ffmpeg-core.js',
        sha256: '67a48f11645f85439f3fde4f2119042c16b374b910206b7a7a24f342e28dcae3',
        bytes: 111804,
      },
      wasm: {
        file: 'ffmpeg-core.wasm',
        sha256: '9f57947a5bd530d8f00c5b3f2cb2a3492faa7e5d823315342d6a8656d0a6b7b7',
        bytes: 32232419,
      },
    },
  },
} satisfies Record<string, { mt: Core; st: Core }>

export const FFMPEG_CORE_VERSION: keyof typeof FFMPEG_CORES = '0.13.0'
/** Swap this for an R2 domain to self-host the cores. */
const FFMPEG_CORE_HOST = 'https://cdn.jsdelivr.net/npm/@ffmpeg'

export function ffmpegCore(threads: 'mt' | 'st'): Core & { baseUrl: string } {
  const pkg = threads === 'mt' ? 'core-mt' : 'core'
  return {
    ...FFMPEG_CORES[FFMPEG_CORE_VERSION][threads],
    baseUrl: `${FFMPEG_CORE_HOST}/${pkg}@${FFMPEG_CORE_VERSION}/dist/esm/`,
  }
}

/**
 * Where vite.config.ts puts the files pdf.js fetches for itself. The version is in the path because
 * they are cached for a year. It must match package.json; a unit test checks.
 */
export const PDFJS_ASSETS = '/assets/pdfjs-6.5.438/'
