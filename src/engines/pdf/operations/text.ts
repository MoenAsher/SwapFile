// No pdf-lib here: a page uses this to check what was typed.

/** What Helvetica can draw: the WinAnsi letters, for English and the other Western languages. */
const DRAWABLE =
  /^[ -~\u00a0-\u00ff\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u0192\u02c6\u02dc\u2013\u2014\u2018-\u201a\u201c-\u201e\u2020-\u2022\u2026\u2030\u2039\u203a\u20ac\u2122]$/

/** The text as it is drawn: accents joined to their letters, and on one line. */
export const oneLine = (text: string) => text.normalize('NFC').replace(/[\t\n\r]+/g, ' ')

/** The characters a watermark can't hold, each once. */
export function unsupportedCharacters(text: string): string[] {
  return [...new Set(oneLine(text))].filter((character) => !DRAWABLE.test(character))
}
