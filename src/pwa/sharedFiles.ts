// Files shared from another app wait in IndexedDB between the service worker, which receives them,
// and the /share page, which takes them out. Shared by both, so no DOM here.
const DATABASE = 'swapfile-shared'
const VERSION = 1
const STORE = 'files'
/** Shares nobody came for. */
const EXPIRY_MS = 24 * 60 * 60 * 1000

interface SharedFile {
  /** Set by the database, in the order received. */
  id?: number
  file: File
  receivedAt: number
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, VERSION)
    request.onupgradeneeded = () =>
      request.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true })
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB is blocked.'))
  })
}

/** Resolves once the transaction is on disk. */
async function transact<T>(work: (store: IDBObjectStore) => T): Promise<T> {
  const database = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, 'readwrite')
      const result = work(transaction.objectStore(STORE))
      transaction.oncomplete = () => resolve(result)
      transaction.onerror = transaction.onabort = () =>
        reject(transaction.error ?? new Error('IndexedDB failed.'))
    })
  } finally {
    database.close()
  }
}

/** All or none: a share that doesn't fit is an error. */
export async function putSharedFiles(files: File[], now = Date.now()): Promise<void> {
  await transact((store) => {
    for (const file of files) store.add({ file, receivedAt: now } satisfies SharedFile)
  })
}

/** Takes the waiting files out, oldest first, so that a reload doesn't add them again. */
export async function takeSharedFiles(now = Date.now()): Promise<File[]> {
  const request = await transact((store) => {
    const all = store.getAll() as IDBRequest<SharedFile[]>
    store.clear()
    return all
  })
  return request.result.filter((f) => now - f.receivedAt < EXPIRY_MS).map((f) => f.file)
}

export function clearSharedFiles(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DATABASE)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error ?? new Error('IndexedDB is blocked.'))
  })
}
