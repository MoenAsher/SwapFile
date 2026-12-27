import { lazy, useEffect, type ComponentType } from 'react'
import { useQueue } from '../../queue/store'
import type { PdfToolId } from '../../queue/types'
import { usePdfEngines } from './engine'

const PAGES: Record<PdfToolId, ComponentType> = {
  'pdf/merge': lazy(() => import('./pages/MergePage')),
  'pdf/split': lazy(() => import('./pages/SplitPage')),
  'pdf/organize': lazy(() => import('./pages/OrganizePage')),
  'pdf/from-images': lazy(() => import('./pages/FromImagesPage')),
  'pdf/to-images': lazy(() => import('./pages/ToImagesPage')),
  'pdf/compress': lazy(() => import('./pages/CompressPage')),
  'pdf/number': lazy(() => import('./pages/PageNumbersPage')),
  'pdf/watermark': lazy(() => import('./pages/WatermarkPage')),
}

export default function PdfToolPage({ tool }: { tool: PdfToolId }) {
  usePdfEngines()
  useEffect(() => useQueue.getState().claimFromHub(tool), [tool])
  const Page = PAGES[tool]
  return <Page />
}
