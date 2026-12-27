# M6 round 2, implementer B: final polish, README and the phone checklist

**Goal.** Every page is accessible, fast and keyboard-friendly, and the owner can test the whole app on real phones from one list.
**Read** §9 to §12 of the spec and `docs/design-xp-addendum.md`. **E2E_PORT=4373**

## Files you own
- `README.md`, `docs/TESTING.md` (new), `docs/screenshots/`, `tests/e2e/polish.spec.ts` (new), `scripts/lighthouse.mjs` (new)
- Any file in `src/` or `index.html` where an accessibility, keyboard or Lighthouse fault needs a fix, **except** `src/pwa/manifest.ts`, `sw*.ts`, `share*`, `sharedFiles.ts`, `src/app/routes.tsx` and `src/pages/Share.tsx`, which implementer A is changing now. Keep fixes small and list each one with its reason.

## Build
- **Accessibility and keyboard, every route** (Home, Video, Pictures, Audio, PDF, the eight PDF tools, About, Not found): axe with no violations, empty and with files, with settings open, with finished rows, and with each dialog open; 320, 360 and 1280px. By keyboard alone: visible focus everywhere, sensible order, nothing trapped, dialogs and sheets give focus back. Reuse the existing helpers and don't repeat what other specs already prove.
- **Lighthouse mobile, every route**, with a script (no new dependency: `npx --yes lighthouse`, Playwright's Chromium). Performance at least 90; accessibility, best practices and SEO 100. Run it one page at a time on a quiet machine. Report the numbers.
- **README:** features as they are now, including installing, offline use, updates and sharing from Android; new screenshots of Home and Video at phone size; a "Known limitations" section: big files and phone memory, FLAC and Opus previews in some browsers, the Safari re-encode crash and safer mode, bookmarks and links inside PDFs lost and forms flattened in merge, split and organize, watermarks in Western European letters only, a picture in a PDF whose internal name uses lowercase `#xx` escapes can vanish (a pdf-lib fault), no password-protected PDFs, no share target on iPhone. Plain and short, no badges, no emoji. Check each claim against the code.
- **`docs/TESTING.md`:** one checklist for the whole app on real phones, about an hour's work, for someone who doesn't read code. Grouped: Before you start, Install and offline, Pictures, Video, Audio, PDF, Share target, Recovery and errors. Each item has a box to tick, what to do, and what should happen, with the exact words on the buttons. Mark items **iPhone only** or **Android only**. End with a short form for sending the results back. It must cover:
  - Home Screen install (Safari and Chrome on iPhone, "Install app" on Android), icon, name, full screen, status bar, landscape with a notch, the one-time iPhone hint, long-press shortcuts and the masked icon on Android.
  - A cold start in airplane mode, then a picture, HEIC, a video and a PDF; the same a few days later. The update balloon and Restart after a new deploy. "Clear cached engines", then a new download.
  - Pictures: Share then Save Image into Photos, 20 real photos in one batch, a 48 MP photo, AVIF time, orientation, location removed.
  - Video: `.MTS` can be picked, Fast copy, Save Video into Photos with sound, 720p five times, Deinterlace, a batch of 10 clips, Audio only, and the 1.2 GB clip (`~/Desktop/swapfile-big-test.mts`, by AirDrop or iCloud Drive; expect the memory warning, "Try anyway").
  - Audio: MP3 from a clip, FLAC and OGG previews, cover art and title in M4A, Save to Files.
  - All eight PDF tools, one item each, including HEIC photos to A4 and dragging pages in a long PDF.
  - Share target from Photos or Gallery and from a file manager with an `.MTS`, mixed files, and sharing while a conversion runs.
  - Reload during a conversion ("Conversion interrupted", "Re-add files"), a photo picked on the Video page, a damaged file in a batch, a password-protected PDF, cancelling.
  Already checked on the owner's iPhone in Chrome, so mark them as repeats: `.MTS` fast copy with sound into Photos, 720p five times with safer mode off and on, the recovery dialog.

## Acceptance
- `polish.spec.ts` passes on all four page projects and proves the accessibility and keyboard points above.
- Lighthouse targets met on every route. The existing suites, `check:bundle` and `check:design` pass.
- Every button name and message quoted in `docs/TESTING.md` exists in the app, word for word.
