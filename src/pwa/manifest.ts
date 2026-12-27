import type { ManifestOptions } from 'vite-plugin-pwa'
import { APP_NAME } from '../config'
import { MAIN_TOOLS, TOOLS } from '../features/tools'

/** --desk in tokens.css; a unit test compares them. */
const DESK = '#0b0e14'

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
}
