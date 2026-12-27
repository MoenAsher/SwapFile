import { useEffect, useState } from 'react'
import { ConversionError, UNREADABLE } from '../../../lib/errors'
import { loadPdfEditor } from '../engine'

interface Count {
  file: File
  pages?: number
  /** Why there is no count. */
  problem?: string
}

/** How many pages the file has, or nothing while that is being found out. */
export function usePageCount(file: File | undefined): Count | undefined {
  const [count, setCount] = useState<Count>()

  useEffect(() => {
    if (!file) return
    const controller = new AbortController()
    loadPdfEditor()
      .then((editor) => editor.pageCount(file, controller.signal))
      .then(
        (pages) => setCount({ file, pages }),
        (error: unknown) => {
          if (controller.signal.aborted) return
          const problem = error instanceof ConversionError ? error.message : UNREADABLE
          setCount({ file, problem })
        },
      )
    return () => controller.abort()
  }, [file])

  return count?.file === file ? count : undefined
}
