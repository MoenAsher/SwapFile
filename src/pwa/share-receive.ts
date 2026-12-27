// Android posts shared files to the app. The service worker keeps them for the /share page and
// sends the browser there. Nothing here touches the network.
import { SHARE_FIELD, SHARE_PATH } from './messages'

/** The query parameter that says why no files are waiting. */
export const SHARE_PROBLEM = 'problem'
export type ShareProblem = 'empty' | 'unreadable' | 'storage'

/** A form with nothing chosen still holds one entry, with no name and no bytes. */
const isFile = (value: FormDataEntryValue): value is File =>
  typeof value !== 'string' && (value.name !== '' || value.size > 0)

async function keepFiles(
  request: Request,
  store: (files: File[]) => Promise<void>,
): Promise<ShareProblem | undefined> {
  let files: File[]
  try {
    files = (await request.formData()).getAll(SHARE_FIELD).filter(isFile)
  } catch {
    return 'unreadable'
  }
  if (!files.length) return 'empty'
  try {
    await store(files)
  } catch {
    return 'storage'
  }
  return undefined
}

/** Always a redirect, so that no failure leaves the browser on an error page. */
export async function receiveShare(
  request: Request,
  origin: string,
  store: (files: File[]) => Promise<void>,
): Promise<Response> {
  const to = new URL(SHARE_PATH, origin)
  const problem = await keepFiles(request, store)
  if (problem) to.searchParams.set(SHARE_PROBLEM, problem)
  return Response.redirect(to.href, 303)
}
