# M6 round 1, implementer A: service worker and updates

**Goal.** After one visit the app opens and works without a network, and new versions are offered, never forced.
**Read** §3, §7.1, §8 and §10 of the spec, and the balloon part of `docs/design-xp-addendum.md`. **Contract:** `src/pwa/caches.ts`, `messages.ts`, `engines.ts`, `sharedFiles.ts`, the `pwa` block in `vite.config.ts`, `Toast.action` in `src/components/contracts.ts`, `isConverting` in `src/lib/unload.ts`. **E2E_PORT=4273**

## Files you own
- `src/pwa/sw.ts`, `src/pwa/register.ts`, new files in `src/pwa/` starting with `sw-` or `update-`; `vite.config.ts`
- `src/engines/ffmpeg/loader.ts` and `src/engines/ffmpeg/client.ts` (for the engine cache only)
- `src/components/toasts.ts`, `ToastHost.tsx` and its CSS
- `tests/unit/sw-*.test.ts`, `tests/unit/ffmpeg-loader*.test.ts`, `tests/e2e/offline.spec.ts` (new)

Implementer B is building the icon, manifest, install help and About in parallel. Don't touch those or the contract. Workbox's runtime isn't a dependency of ours: write the worker by hand.

## Build
- **Install:** download every listed file except those `isEngineAsset` names, into `SHELL_PREFIX` + a version made from the list. One failure fails the install. Fetch past the HTTP cache where an address has a revision. Cloudflare redirects `/index.html` to `/`, and a redirected response can't answer a navigation: the list already says `/`.
- **First install takes charge of open pages at once** (`clients.claim`), an update waits. On taking over, delete shells older than the one before (another tab may still need its files), and engine entries that are neither in the new list, under `PDFJS_ASSETS`, nor in `CORE_URLS`.
- **Fetch:** same-origin navigations get the cached `/`, with the headers it was stored with, so `crossOriginIsolated` stays true. Built files come from the cache, any shell's. Engine files: cache first, stored on first use. Never store an error, a redirect, or HTML that answered for a missing `/assets/` file (the host sends `index.html` for unknown paths); give the page a network error for that one. Everything else goes to the network untouched. Leave a POST alone: round 2 handles it.
- **ffmpeg core:** the loader looks in `ENGINE_CACHE` before the network and stores what passed its SHA-256 check. A cached file that fails the check is removed and downloaded again. Blocked or full storage never stops a conversion.
- **Register** in builds only, after `load`, so that it doesn't compete with the page. Once the worker is in charge, send it the engine files this page already loaded (`keep-engines`).
- **Update:** an info balloon "New version ready", "Restart to update.", with a "Restart" button. While `isConverting()`, pressing it changes the text to say it can restart when the conversion has finished, and does nothing else. With files in the list or finished results, ask first with `MessageDialog`, since they go. Only the tab where it was pressed reloads. Look for updates when the page becomes visible again, at most once an hour.

## Acceptance
`tests/e2e/offline.spec.ts`, with `test.use({ serviceWorkers: 'allow' })`, on the projects where Playwright allows it (say which, and why not the others). Go offline by stopping a server of your own as well as with `setOffline`.
1. After one visit to Home, offline: Home, every tool page, About and a deep link load; `crossOriginIsolated` is true; PNG to JPG converts; no console errors.
2. A camera clip converted online converts again offline after a reload; so does HEIC, and Merge with thumbnails.
3. A new version (serve a changed build) shows the balloon, a running conversion finishes, nothing reloads by itself, Restart gives the new version, and another open tab keeps working.
4. After `clearEngines()` the next conversion downloads the core again and it is cached again. A damaged cached core is replaced.
5. A missing `/assets/` file isn't stored as HTML.
- Unit tests for the worker's decisions (what is stored, what is deleted, what is served), with fakes for caches and fetch.
- The existing suites still pass; `check:bundle` and `check:design` pass; Home still requests no engine code before `load`.
