import type { ManifestOptions } from 'vite-plugin-pwa'
import { APP_NAME } from '../config'

export const manifest: Partial<ManifestOptions> = {
  name: APP_NAME,
  short_name: APP_NAME,
}
