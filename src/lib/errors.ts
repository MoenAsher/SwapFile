/** A failure the user can read: `message` is plain language, `log` is for the Details toggle. */
export class ConversionError extends Error {
  readonly log: string

  constructor(message: string, log = '') {
    super(message)
    this.name = 'ConversionError'
    this.log = log
  }
}

export const UNREADABLE =
  "This file couldn't be read. It may be damaged or in a format we don't support yet."
