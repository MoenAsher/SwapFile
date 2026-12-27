// From THIRD_PARTY_NOTICES.md: change both together.

interface Licensed {
  name: string
  licence: string
  /** Where the source code is. */
  source: string
}

const github = (repo: string) => `https://github.com/${repo}`
const item = (name: string, licence: string, source: string): Licensed => ({
  name,
  licence,
  source,
})

export const LICENCES: [group: string, items: Licensed[]][] = [
  [
    'Video and audio',
    [
      item('FFmpeg', 'LGPL-2.1-or-later', 'https://git.ffmpeg.org/ffmpeg.git'),
      item(
        '@ffmpeg/core and core-mt 0.13.0, the FFmpeg build',
        'GPL-2.0-or-later',
        github('ffmpegwasm/ffmpeg.wasm'),
      ),
      item('x264', 'GPL', 'https://code.videolan.org/videolan/x264'),
      item('x265', 'GPL', 'https://bitbucket.org/multicoreware/x265_git'),
      item('@ffmpeg/ffmpeg and @ffmpeg/util', 'MIT', github('ffmpegwasm/ffmpeg.wasm')),
    ],
  ],
  [
    'Pictures',
    [
      item('heic-to', 'LGPL-3.0-or-later', github('hoppergee/heic-to')),
      item('libheif, inside heic-to', 'LGPL-3.0', github('strukturag/libheif')),
      item('libde265, inside heic-to', 'LGPL-3.0', github('strukturag/libde265')),
      item('@jsquash/avif and @jsquash/webp', 'Apache-2.0', github('jamsinclair/jSquash')),
      item('wasm-feature-detect', 'Apache-2.0', github('GoogleChromeLabs/wasm-feature-detect')),
      item('piexifjs', 'MIT', github('hMatoba/piexifjs')),
    ],
  ],
  [
    'PDF tools',
    [
      item('pdf-lib', 'MIT', github('Hopding/pdf-lib')),
      item('pdfjs-dist', 'Apache-2.0', github('mozilla/pdf.js')),
    ],
  ],
  [
    'The app',
    [
      item('react, react-dom and scheduler', 'MIT', github('facebook/react')),
      item('react-router', 'MIT', github('remix-run/react-router')),
      item('zustand', 'MIT', github('pmndrs/zustand')),
      item('comlink', 'Apache-2.0', github('GoogleChromeLabs/comlink')),
      item('client-zip', 'MIT', github('Touffy/client-zip')),
      item('lucide-react', 'ISC', github('lucide-icons/lucide')),
    ],
  ],
  [
    'Fonts',
    [
      item('Archivo', 'SIL Open Font License 1.1', github('Omnibus-Type/Archivo')),
      item('Public Sans', 'SIL Open Font License 1.1', github('uswds/public-sans')),
      item('IBM Plex Mono', 'SIL Open Font License 1.1', github('IBM/plex')),
    ],
  ],
]
