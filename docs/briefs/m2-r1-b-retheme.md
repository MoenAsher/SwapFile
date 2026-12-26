# M2 round 1, implementer B: retheme

**Goal.** Give everything built in milestone 1 the dark retro look. No new conversion features.
**Read** `docs/design-xp-addendum.md` in full, then §5, §9 and §10 of the spec. The addendum wins. **Contract:** `src/components/contracts.ts`. **E2E_PORT=4373**

## Files you own
- `src/styles/`, `src/components/` (all except `contracts.ts`), `src/app/`, `src/pages/`, `src/features/`, `src/lib/useMediaQuery.ts`, `src/lib/messages.ts`
- `index.html`, `public/icons/`
- `tests/unit/contrast.test.ts`, `tests/unit/chrome-*.test.ts`, `tests/e2e/shell.spec.ts`

## Build
- Tokens from the addendum, dark-only. Darken any that fail 4.5:1 (white on `--start-a` does) and list the changes in your report.
- `src/styles/chrome.css`: global classes `.title-bar`, `.taskbar`, `.start-button`, `.window`. `scripts/check-design.mjs` allows gradients only in the first three and the hard shadow only on `.window`. Don't edit that script. Build progress blocks and bevels without gradients or shadows.
- `AppWindow`, `Taskbar` (replaces BottomBar), `SegmentedProgress`, `GroupBox`, `MessageDialog`, `toasts.ts` + `ToastHost`, `FileRow`, with exactly the contract's props.
- `AppWindow` title is the page's only `h1` and keeps the current focus-on-navigation behaviour. Phones: Close only. From 1024px: Minimise collapses the settings panel. A button that would do nothing is not rendered. Title bar buttons may look small but need a 48px hit area.
- Every tool page and the PDF hub sits in a window. Titles: "Video converter", "Picture converter", "PDF tools", "Audio converter"; PDF tools keep their names. Rename through `heading` in `features/tools.ts`.
- Home: heading "Pick a category", four rows or tiles, each with a 40px glyph we draw as inline SVG. The glyphs must not resemble any Microsoft icon or logo. Keep the drop zone below.
- Taskbar: start-style Convert button on the left (still disabled, still says converting isn't switched on yet), tray on the right. Pass no `status` yet, because there is no engine to describe.
- `ToastHost` is mounted in `Layout` and announces politely. `MessageDialog` uses native `<dialog>`; Escape means cancel.
- Focus: dotted inner line plus a 2px `--select` outer ring that stays visible on every background it lands on, including selected rows.

## Acceptance
- `contrast.test.ts` covers every text/background pair the new styles use, including both stops of each gradient, white on `--start-*`, `--close` and `--select`. Focus ring and progress blocks are at least 3:1.
- Unit tests for the elapsed-time format and the toast timing (info 4 s, errors stay).
- `shell.spec.ts` updated for the new wording and roles with no coverage lost: every existing scenario stays, including axe on every route, no sideways scroll, and 48px targets from 320px. Add: Close goes Home, Minimise collapses the panel on desktop, no progress animation under reduced motion.
- `npm run build`, `check:design`, `check:bundle` and the four non-engine e2e projects pass. Look at screenshots at 360 and 1280px before you report.
