export const APP_NAME = 'Recast'

interface CoreFile {
  file: string
  sha256: string
}
interface Core {
  js: CoreFile
  wasm: CoreFile
  /** Only 0.12.x ships its threads' script as a separate file. */
  worker?: CoreFile
}

/**
 * Pinned ffmpeg cores. The hashes are checked after download. To switch version,
 * change FFMPEG_CORE_VERSION.
 */
const FFMPEG_CORES = {
  '0.13.0': {
    mt: {
      js: {
        file: 'ffmpeg-core.js',
        sha256: '10751a1a14f75f8d23fae4f2416f1e73c11ff7b196e6182c2bb038aa466d7f00',
      },
      wasm: {
        file: 'ffmpeg-core.wasm',
        sha256: '5e9cae09729465533753dda40d0868c205d547d811c54b5d6a3dee7f566ed8d1',
      },
    },
    st: {
      js: {
        file: 'ffmpeg-core.js',
        sha256: '3768cf6956aed622263e073851e8fbda70fc18edf6b4daa66d04ae55ed262b5f',
      },
      wasm: {
        file: 'ffmpeg-core.wasm',
        sha256: '835a6df221f059011db44c2d3a77bdfc3028518e505e9deb05c380ccc6fd5996',
      },
    },
  },
  '0.12.10': {
    mt: {
      js: {
        file: 'ffmpeg-core.js',
        sha256: '270a2e6ff945e173238610669a3f7132df5f9c52698a9bf708cf5c2ab6bda0de',
      },
      wasm: {
        file: 'ffmpeg-core.wasm',
        sha256: 'be2c97605366b78f3f13e21b52e81a55a79e1f29c133b03a68ec187b1a2ec41a',
      },
      worker: {
        file: 'ffmpeg-core.worker.js',
        sha256: 'f77898d631dc010b45c29c23cb4379c611a7d7b131bf591d08a656bb729a4ca3',
      },
    },
    st: {
      js: {
        file: 'ffmpeg-core.js',
        sha256: '67a48f11645f85439f3fde4f2119042c16b374b910206b7a7a24f342e28dcae3',
      },
      wasm: {
        file: 'ffmpeg-core.wasm',
        sha256: '9f57947a5bd530d8f00c5b3f2cb2a3492faa7e5d823315342d6a8656d0a6b7b7',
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
