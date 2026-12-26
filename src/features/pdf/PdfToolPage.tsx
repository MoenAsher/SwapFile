import { useEffect } from 'react'
import { ToolPage } from '../../components/ToolPage'
import { useQueue } from '../../queue/store'
import type { PdfToolId } from '../../queue/types'

export default function PdfToolPage({ tool }: { tool: PdfToolId }) {
  useEffect(() => useQueue.getState().claimFromHub(tool), [tool])
  return <ToolPage tool={tool} />
}
