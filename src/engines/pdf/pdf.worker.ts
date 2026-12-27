import { expose } from 'comlink'
import { run, type Args, type Operation, type Tools } from './operations/run'

const api = {
  run: <K extends Operation>(
    operation: K,
    args: Args<K>,
    onProgress: Tools['onProgress'],
    convert: Tools['convert'],
  ) => run(operation, args, { onProgress, convert }),
}
export type PdfWorkerApi = typeof api

expose(api)
