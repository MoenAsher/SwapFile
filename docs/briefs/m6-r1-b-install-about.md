# M6 round 1, implementer B: icon, install and About

**Goal.** The app can be installed with its own icon, and About says honestly what it is and what it keeps.
**Read** §8, §9, §10 and §11 of the spec, and `docs/design-xp-addendum.md`. **Contract:** `src/pwa/engines.ts`, `EngineId` in `src/pwa/caches.ts`, `expectedMode` in `src/engines/ffmpeg/mode.ts`, `__APP_VERSION__` and `__APP_COMMIT__` in `src/globals.d.ts`, `MessageDialog`. **E2E_PORT=4373**

## Files you own
- `src/pwa/manifest.ts`, `install.ts`, `InstallHint.tsx` and its CSS; `index.html`; `public/icons/`; `scripts/make-icons.mjs` (new)
- `src/pages/About.tsx`, its CSS, and new files in `src/pages/about/`
- `tests/e2e/about.spec.ts` (new), `tests/unit/install.test.ts` (new), `tests/unit/manifest.test.ts` (new), `tests/unit/contrast.test.ts`

Implementer A is writing the service worker, `vite.config.ts`, the toasts and the ffmpeg loader in parallel. Don't touch those or the contract.

## Build
- **Icon:** drawn by us as SVG, in the style of `public/icons/favicon.svg` and its "S": flat, no gradient, nothing that recalls another company's logo. `scripts/make-icons.mjs` renders PNGs with the Playwright we have: 192 and 512, maskable 192 and 512 (the mark inside the safe 80%, colour to the edges), and an opaque 180 for `apple-touch-icon`. Commit the PNGs.
- **Manifest:** id, name, short_name, description, start_url and scope `/`, display standalone, colours from `tokens.css` (a unit test compares them), the icons, lang, and shortcuts to the four main tools if they are cheap. No `share_target` yet.
- **index.html:** the apple-touch-icon and what iOS needs to open full screen with a readable status bar. Check the layout in standalone mode with a notch (`env(safe-area-inset-*)`).
- **Install on Android and desktop Chrome:** keep the `beforeinstallprompt` event; About shows "Install app" only while there is one. After installing, or when already running installed, it says so instead.
- **iPhone and iPad:** one hint, "Tap Share, then Add to Home Screen", shown once after the first finished conversion or on the second visit, never in the installed app, and gone for good when dismissed. It must not cover the taskbar or take the focus. About always has the same instruction there. In Chrome on iPhone the Share button is in the address bar; the words must be true there too.
- **About:** how it works; privacy (say that engines come from jsDelivr, which sees an IP address as any site does, and never a file); engines on this device, with a line each for the ones in `EngineId` in plain words (cached or not yet), and Fast or Slow mode with the reason for Slow; safer mode, as now; "Clear cached engines" with a confirm dialog that says what goes and that they download again, then the list updates; open-source licences by group with links to source, from `THIRD_PARTY_NOTICES.md`; version and commit, linked to GitHub. Until the worker lands, test the list by filling `ENGINE_CACHE` in the test.

## Acceptance
`tests/e2e/about.spec.ts` on every project:
1. The engine list is right with nothing cached, some cached, and after clearing; cancelling the dialog clears nothing; the focus comes back to the button.
2. Fast mode is shown with COOP/COEP on, Slow mode with its reason when off.
3. "Install app" appears for a faked `beforeinstallprompt`, calls `prompt()` once, and goes away.
4. The iPhone hint shows once, dismisses for good, and never shows on Android, on desktop or in standalone mode.
5. Every manifest icon exists with its stated size, and the maskable mark is inside the safe zone.
6. Axe finds nothing, nothing scrolls sideways and every target is 48px, at 320, 360, 390 and 1280px.
- Look at the icon at 48px and in a round mask, and at About at 320, 390 and 1280px.
- `check:bundle`, `check:design` and the existing suites pass. About's code stays out of Home's bundle.
