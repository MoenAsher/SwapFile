import type { ManifestOptions } from 'vite-plugin-pwa'
import { APP_NAME } from '../config'
import { MAIN_TOOLS, TOOLS } from '../features/tools'
import { SHARE_FIELD, SHARE_PATH } from './messages'

/** --desk in tokens.css; a unit test compares them. */
const DESK = '#0b0e14'

/**
 * What Android offers to share with the app. It goes by MIME type, and video/* covers the types
 * it usually gives camera clips. The last two are for a .mts it types as something else: the old
 * table's model/vnd.mts, or no type at all. The app goes by content, and refuses the rest.
 */
const SHARED = [
  'video/*',
  'image/*',
  'application/pdf',
  'audio/*',
  '.mts',
  '.m2ts',
  'model/vnd.mts',
  'application/octet-stream',
]

const icon = (file: string, size: number, purpose: 'any' | 'maskable') => ({
  src: `/icons/${file}.png`,
  sizes: `${size}x${size}`,
  type: 'image/png',
  purpose,
})

export const manifest: Partial<ManifestOptions> = {
  id: '/',
  name: APP_NAME,
  short_name: APP_NAME,
  description:
    'Convert camera videos, pictures, PDFs and audio in your browser. Your files stay on this device. Nothing is uploaded.',
  lang: 'en',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  theme_color: DESK,
  background_color: DESK,
  icons: [
    icon('icon-192', 192, 'any'),
    icon('icon-512', 512, 'any'),
    icon('maskable-192', 192, 'maskable'),
    icon('maskable-512', 512, 'maskable'),
  ],
  shortcuts: MAIN_TOOLS.map((id) => ({
    name: TOOLS[id].label,
    url: TOOLS[id].path,
    icons: [icon('icon-192', 192, 'any')],
  })),
  share_target: {
    action: SHARE_PATH,
    method: 'POST',
    enctype: 'multipart/form-data',
    params: { files: [{ name: SHARE_FIELD, accept: SHARED }] },
  },
  // A share or a shortcut must not replace a window that is converting. Android ignores this for
  // now, which leaves the question the page asks before it is left.
  launch_handler: { client_mode: 'navigate-new' },
}
