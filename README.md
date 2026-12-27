# Swapfile

Swapfile converts files in your phone's browser. It was made to get AVCHD (.MTS) clips from a
digital camera onto a phone as MP4 or MOV without a computer, and it converts pictures, sound and
PDFs too. The work runs on your own device. There is no account, and installing it is optional.

**Use it: https://swapfile.kanyattajunior.workers.dev**

<p>
  <img src="docs/screenshots/home.png" width="280" alt="Home page with tiles for videos, pictures, PDFs and audio">
  <img src="docs/screenshots/video.png" width="280" alt="Video page with two camera clips converted to MP4">
</p>

## Your files stay yours

Files are converted on your device. No server reads or stores them, and there is no tracking. The
site is a set of static files, with one small script for a share that arrives before the app is ready
(see Known limitations). The first time you convert a video or a sound, the browser downloads the
converter (about 10 MB) from the jsDelivr CDN and runs it on your device.

## What it does

- **Video:** MTS, M2TS, MP4, MOV, MKV, AVI, WebM, 3GP, M4V and MPG to MP4, MOV, MKV, WebM or GIF.
  Camera clips keep their original picture, and only the sound is converted, which takes seconds.
- **Video options:** smaller file, 1080p, 720p and 480p, deinterlace, trim, mute, frame rate and
  quality.
- **Audio:** MP3, WAV, M4A, AAC, OGG, Opus, FLAC, AC3, AMR and WMA, or the sound of any video above,
  to MP3, M4A, WAV, FLAC or OGG (Opus). Trim, mono or stereo, bitrate, sample rate and even loudness.
  Titles and artists are kept, and so is cover art in MP3 and M4A.
- **Pictures:** HEIC, JPG, PNG, WebP, AVIF, GIF, BMP and SVG to JPG, PNG, WebP or AVIF, with resize
  and quality.
- **PDF:** merge, split, reorder, turn and delete pages, pictures to PDF, PDF to JPG or PNG,
  compress, page numbers and watermark.
- **Privacy:** location is always removed from converted pictures and from the tags of videos
  and sounds.
- **Batches:** settings for the whole batch or for one file, and one zip with all the results.

## On your phone

- **Install:** on Android, open About in the app and press "Install app". On an iPhone or iPad, tap
  Share, then "Add to Home Screen". It then opens full screen from its own icon.
- **Offline:** after a first visit the app opens without a network. Video, sound, HEIC, AVIF and PDF
  work offline once each has been used online, because that is when its engine is downloaded. About
  lists what is on the device and can clear it.
- **Updates:** when a new version is ready, a balloon says so. Press "Restart" when it suits you.
  It waits for a running conversion, and asks before it clears your list.
- **Sharing from Android:** once installed, Swapfile is in the share menu of other apps. Shared
  videos, pictures, PDFs and sounds open in the right tool, as files dropped on the home page do.

The checklist for testing all of this on real phones is in [`docs/TESTING.md`](docs/TESTING.md).

## Known limitations

- Very large clips can run out of memory on a phone. The app warns before it tries one.
- Some browsers can't play FLAC or Opus, so the preview is missing. The saved file is fine.
- Safari, and every browser on an iPhone, sometimes reloads the page while a video is re-encoded.
  The app then lists the files that weren't finished. Safer mode avoids it but is several times
  slower. It is off unless you turn it on, on the About page or in that message. Fast copies are
  not re-encodes.
- Merge, split and organize lose bookmarks and links within a PDF. A filled-in form keeps its
  answers, but its fields become plain text.
- Watermarks take Western European letters only.
- In split and organize, a picture whose name inside the PDF uses lowercase `#xx` escapes can vanish
  from a page. This is a fault in pdf-lib.
- Password-protected PDFs aren't supported.
- iPhone and iPad can't share files into the app, because iOS has no share target for web apps.
- Sharing from Android works once the app is installed. After clearing the site's data, open
  Swapfile once before sharing to it again. A share sent before that goes to the web host, which
  answers by asking you to open the app. The files may briefly reach Cloudflare's edge in that case,
  but are never read or stored.
- The app may be offered for file types it can't use. It says so.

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
| `node scripts/lighthouse.mjs`                                  | Lighthouse on every page. Build first                |

Browser tests count one known Safari crash apart from real failures and log it to
`safari-crashes.log`.

## Built with

React, TypeScript and Vite, with ffmpeg.wasm for video and audio, heic-to and jSquash for pictures, Zustand for
state and Comlink for workers. It is hosted on Cloudflare Workers, nearly all of it as static files. The specification
is in [`docs/converter-build-spec.md`](docs/converter-build-spec.md).

## Licence

[MIT](LICENSE) for the code in this repository. ffmpeg (GPL) and the other libraries keep their own
licences, listed in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
