// The only code that runs on Cloudflare. Everything else is answered with static files.
import { SHARE_PATH } from '../src/pwa/messages'

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> }
}

/** /share, saying that the app has to be opened first. */
const REOPEN = `${SHARE_PATH}?reopen=1`

export default {
  /**
   * Files shared from Android normally never leave the phone: the service worker takes them. If the
   * site's data was cleared there is none, and the share arrives here. It is turned away at once.
   * Its body holds someone's files: never read, log or store it.
   */
  fetch(request: Request, env: Env): Response | Promise<Response> {
    if (request.method === 'POST' && new URL(request.url).pathname === SHARE_PATH)
      return new Response(null, { status: 303, headers: { Location: REOPEN } })
    return env.ASSETS.fetch(request)
  },
}
