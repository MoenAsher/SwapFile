/** What a page may post to the service worker. */
export type WorkerMessage =
  /** The user asked for the new version: take over now. */
  | { type: 'activate' }
  /** Engine files this page loaded before the worker was in charge, to be kept as well. */
  | { type: 'keep-engines'; urls: string[] }

/** Where the manifest sends shared files, and where the worker sends the browser afterwards. */
export const SHARE_PATH = '/share'
/** The form field the shared files are in. */
export const SHARE_FIELD = 'files'
