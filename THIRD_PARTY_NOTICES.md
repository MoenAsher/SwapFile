# Third-party notices

The MIT licence in `LICENSE` covers this project's own code. The software below keeps its own
licences. Full texts are in each package's `LICENSE` file under `node_modules`, and beside the fonts
in `public/fonts`.

## ffmpeg (GPL)

Video and audio are converted by [ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm), a
WebAssembly build of [FFmpeg](https://ffmpeg.org).

- **`@ffmpeg/core` and `@ffmpeg/core-mt` 0.13.0: GPL-2.0-or-later.** FFmpeg itself is
  LGPL-2.1-or-later, but this build includes x264 and x265, which are GPL, so the GPL applies to the
  whole of it. It also includes libvpx, LAME, Opus, Vorbis, Ogg, Theora, dav1d, libwebp, zimg, libass,
  FreeType, FriBidi, HarfBuzz and zlib, each under its own licence.
- These files are not in this repository or its build. The browser downloads them, unmodified, from
  the jsDelivr CDN (see `src/config.ts`) and runs them in a worker.
- Source code and build scripts: https://github.com/ffmpegwasm/ffmpeg.wasm (version 0.13.0),
  https://git.ffmpeg.org/ffmpeg.git, https://code.videolan.org/videolan/x264 and
  https://bitbucket.org/multicoreware/x265_git.
- `@ffmpeg/ffmpeg` and `@ffmpeg/util` 0.13.0, the JavaScript around it: MIT, Copyright (c) 2019
  Jerome Wu.

This software uses code of FFmpeg licensed under the LGPL-2.1 and GPL-2.0. FFmpeg is a trademark of
Fabrice Bellard.

## HEIC (LGPL)

- **`heic-to` 1.6.7: LGPL-3.0-or-later.** Contains libheif (LGPL-3.0) and libde265 (LGPL-3.0), by
  struktur AG and contributors. It is used unmodified and built into a file of its own, so it can be
  replaced. Source code: https://github.com/hoppergee/heic-to, https://github.com/strukturag/libheif
  and https://github.com/strukturag/libde265.

## Other packages in the build

| Package                                                                  | Licence    | Copyright                                                         |
| ------------------------------------------------------------------------ | ---------- | ----------------------------------------------------------------- |
| `@jsquash/avif` 2.1.1 (contains libavif and libaom, BSD-2-Clause)        | Apache-2.0 | 2023 jamsinclair                                                  |
| `@jsquash/webp` 1.5.0 (contains libwebp, BSD-3-Clause, 2010 Google Inc.) | Apache-2.0 | 2023 jamsinclair                                                  |
| `wasm-feature-detect` 1.10.1                                             | Apache-2.0 | 2017 Google Inc.                                                  |
| `comlink` 4.4.2                                                          | Apache-2.0 | 2017 Google Inc.                                                  |
| `client-zip` 2.6.0                                                       | MIT        | 2020 David Junger                                                 |
| `piexifjs` 1.0.6                                                         | MIT        | 2014 Hiroaki Matoba                                               |
| `react`, `react-dom` 18.3.1, `scheduler` 0.23.2                          | MIT        | Facebook, Inc. and its affiliates                                 |
| `react-router`, `react-router-dom` 7.18.8                                | MIT        | 2015-2019 React Training LLC, 2020-2021 Remix Software Inc.       |
| `zustand` 5.1.1                                                          | MIT        | 2019 Paul Henschel                                                |
| `lucide-react` 1.96.0                                                    | ISC        | 2026 Lucide Icons and Contributors, 2013-present Cole Bemis (MIT) |

## PDF tools

- **`pdf-lib` 1.17.1:** MIT, Copyright (c) 2019 Andrew Dillon. It contains `@pdf-lib/standard-fonts`,
  `@pdf-lib/upng` (MIT), `pako` (MIT and Zlib) and `tslib` (0BSD).
- **`pdfjs-dist` 6.5.438:** Apache-2.0, Mozilla Foundation. Its data files are served from
  `assets/pdfjs-6.5.438/`, with their licences beside them:
  - character maps: BSD-3-Clause, Adobe Systems Incorporated
  - standard fonts: Foxit (BSD-3-Clause, PDFium Authors) and Liberation
    (GPL-2.0 with Red Hat's font exceptions, Red Hat, Inc.)
  - image decoders: OpenJPEG (BSD-2-Clause), JBIG2 from PDFium (BSD-3-Clause) and QCMS (MIT)
  - colour profile: CC0 1.0

## Fonts

All under the SIL Open Font License 1.1.

- Archivo: Copyright 2020 The Archivo Project Authors
- Public Sans: Copyright 2015 The Public Sans Project Authors
- IBM Plex Mono: Copyright 2017 IBM Corp. with Reserved Font Name "Plex"
