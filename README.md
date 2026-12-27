# Swapfile

Swapfile converts files in your phone's browser. It was made to get AVCHD (.MTS) clips from a
digital camera onto a phone as MP4 or MOV without a computer, and it converts pictures and audio too. The
conversion runs on your own device, so there is nothing to install and no account.

**Use it: https://swapfile.kanyattajunior.workers.dev**

<p>
  <img src="docs/screenshots/home.png" width="280" alt="Home page with tiles for videos, pictures, PDFs and audio">
  <img src="docs/screenshots/video.png" width="280" alt="Video page with two camera clips converted to MP4">
</p>

## Your files never leave your device

There is no server that receives files and no tracking. The site is a set of static files. The first
time you convert a video or a sound, the browser downloads the converter (about 10 MB) from the jsDelivr CDN and
runs it on your device.

## What it does

- **Video:** MTS, M2TS, MP4, MOV, MKV, AVI, WebM, 3GP, M4V and MPG to MP4, MOV, MKV, WebM or GIF.
  Camera clips keep their original picture, and only the sound is converted, which takes seconds.
- **Video options:** 1080p, 720p and 480p, deinterlace, trim, mute, frame rate and quality.
- **Audio:** MP3, WAV, M4A, AAC, OGG, OPUS, FLAC, AC3, AMR and WMA, or the sound of any video above,
  to MP3, M4A, WAV, FLAC or OGG (Opus). Trim, mono or stereo, bitrate, sample rate and even loudness.
  Titles and artists are kept, and so is cover art in MP3 and M4A.
- **Pictures:** HEIC, JPG, PNG, WebP, AVIF, GIF, BMP and SVG to JPG, PNG, WebP or AVIF, with resize
  and quality.
- **PDF:** merge, split, reorder, turn and delete pages, pictures to PDF, PDF to JPG or PNG,
  compress, page numbers and watermark. Password-protected PDFs aren't supported. A filled-in form
  keeps its answers when merged, split or reordered, but its fields become plain text.
- **Privacy:** location is always removed from converted pictures and from the tags of videos
  and sounds.
- **Batches:** settings for the whole batch or for one file, and one zip with all the results.

Very large clips can run out of memory on a phone, and the app warns before it tries one.

## Run it locally

You need Node 22.13 or later.

```sh
npm ci
npm run dev
```

| Command                                                        | What it does                                         |
| -------------------------------------------------------------- | ---------------------------------------------------- |
| `npm run build`                                                | Builds the site into `dist/`                         |
| `npm run preview`                                              | Serves the build with the live site's headers        |
| `npm test`                                                     | Unit tests                                           |
| `npx playwright install chromium webkit`                       | Browsers for the next command, once                  |
| `npm run e2e`                                                  | Browser tests. Build first. Needs `ffmpeg` installed |
| `npm run lint`, `npm run check:design`, `npm run check:bundle` | Style, design rules and size limit                   |

Browser tests count one known Safari crash apart from real failures and log it to
`safari-crashes.log`.

## Built with

React, TypeScript and Vite, with ffmpeg.wasm for video and audio, heic-to and jSquash for pictures, Zustand for
state and Comlink for workers. It is hosted on Cloudflare Workers as static files. The specification
is in [`docs/converter-build-spec.md`](docs/converter-build-spec.md).

## Licence

[MIT](LICENSE) for the code in this repository. ffmpeg (GPL) and the other libraries keep their own
licences, listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
