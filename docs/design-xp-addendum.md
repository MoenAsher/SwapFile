# Design addendum: dark retro XP ("Royale Noir")

This replaces the **Feel**, **Colour tokens**, **Components** and **Avoid** parts of §9 in `converter-build-spec.md`. All other §9 rules still apply: mobile first from 320px, 48px tap targets, 16px inputs, fluid type, contrast ≥ 4.5:1, sentence case, reduced motion and the copy rules. Where this file and §9 disagree, this file wins.

## Feel

A dark Windows XP desktop, as if the old "Royale Noir" theme ran a modern tool. The base is still the calm dark UI that's already built. XP shows up in the **chrome**: window frames, title bars, buttons, progress bars, the taskbar and dialogs. Content areas (file lists, settings) stay plain and readable. Aim for "retro touches here and there", not a full OS replica.

## Hard limits (legal and practical)

- No Microsoft or Windows logos, the Windows flag, the word "Windows" or "XP" in the UI, the Bliss wallpaper, the XP startup sound, or copied XP icons. Draw our own glyphs or use Lucide icons styled to fit.
- Tahoma, Trebuchet MS and Segoe are Microsoft fonts and can't be self-hosted. Keep the self-hosted fonts from §9. Title bars use **Archivo 700**. An optional font stack may put `Tahoma` first for Windows visitors, but the layout must look right without it.
- No dependency on XP.css or 98.css. Build the styles ourselves so they fit the dark theme and our tokens.

## Tokens (add to / replace in `styles/tokens.css`)

```css
:root {
  /* desktop + content */
  --desk: #0B0E14;          /* page background */
  --window: #151922;        /* window body */
  --window-2: #1C2130;      /* inset panels, list rows hover */
  --ink: #E9ECF2;
  --ink-2: #A3ABBD;
  --line: #2C3345;
  --bevel-hi: #3A4258;      /* top/left bevel edge */
  --bevel-lo: #07090D;      /* bottom/right bevel edge */

  /* XP chrome */
  --title-a: #1B2B4F;       /* title bar gradient top */
  --title-b: #0D1528;       /* title bar gradient bottom */
  --title-ink: #FFFFFF;
  --select: #316AC5;        /* XP selection blue: focus, selected rows */
  --start-a: #3E9C3E;       /* Start-style green button */
  --start-b: #2A7A2A;
  --progress: #3FAE3F;      /* segmented progress blocks */
  --close: #C8402B;         /* close/cancel button */

  --ok: #6CCB6C;  --warn: #E2B44C;  --err: #F07A6A;
  --radius-window: 8px 8px 0 0;
  --radius: 3px;
}
```

Check every text/background pair (including white text on `--start-b` and `--close`) for ≥ 4.5:1 and darken where needed. There is no light theme: the app is dark-only. Set `color-scheme: dark`.

## Where gradients are allowed

The general "no gradients" rule is lifted **only** for XP chrome, because period-accurate gradients are part of the look:
- title bars (vertical `--title-a` → `--title-b`, plus a 1px lighter top highlight),
- the Start-style green primary button,
- the taskbar (bottom action bar).

Content backgrounds, tiles, rows and text stay flat. Still no glows, blobs, blur, glassmorphism or big soft shadows. Windows get a single small hard shadow (`2px 2px 0 rgba(0,0,0,.5)`) at most.

## Components

- **Windows.** Each tool page sits in one window frame: title bar with the tool name ("Video converter") and our own small square glyph buttons on the right. Only buttons that do something: on phones just **Close** (back to Home); on desktop **Minimise** collapses the settings panel and **Close** goes Home. Rounded top corners only (`--radius-window`), 1px `--line` border.
- **Home = Control Panel category view.** Heading "Pick a category". Four category rows/tiles (Videos, Pictures, PDFs, Audio), each a 40px glyph we draw, a bold link-style label and one plain line of formats. Hover/focus: label underline + `--select` outline. No lift.
- **Taskbar.** The sticky bottom action bar becomes a taskbar: gradient strip, the primary **Convert** button on the left styled like the green Start button ("Convert 6 files"), and a system-tray area on the right showing engine status ("Fast mode" / "Slow mode") and a clock-style elapsed timer while jobs run. Height ≥ 56px; the button ≥ 48px tall.
- **Buttons.** Secondary buttons get a classic bevel (light top-left edge, dark bottom-right) and invert the bevel on `:active`. Text links stay underlined.
- **Progress bars.** XP segmented blocks: green squares with 2px gaps inside an inset track. Per-row and overall. Indeterminate state: three blocks sliding left to right (static under reduced motion).
- **File rows.** Plain list in a sunken inset panel (inverted bevel). Selected row = `--select` background with white text, like an XP list view. Filenames stay in IBM Plex Mono.
- **Settings sheet / side panel.** Styled as an XP group box: a thin etched border with the label sitting on the border line ("Output", "Advanced").
- **Toasts.** XP balloon tips rising from the taskbar tray: rounded rectangle with a small tail, bold title, one line, close glyph. 4s, or until dismissed for errors.
- **Error and confirm dialogs.** Small modal window with a title bar, our own warning/info glyph, the message and bevelled OK/Cancel buttons. Used for the memory warning and failures.
- **Focus.** 1px dotted outline inside buttons (XP style) **plus** a 2px `--select` outer ring, so it stays visible.

## Motion

150ms colour changes, 200ms sheet slide, balloon fade-in. Nothing else. All off under `prefers-reduced-motion`.

## Copy

Keep §9's voice. A little period flavour is fine in a few places, never in errors: the Home heading "Pick a category", the done toast "Conversion complete. 6 files ready." No fake system jargon, no jokes in failure messages.
