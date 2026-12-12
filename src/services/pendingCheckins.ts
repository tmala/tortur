import type { PendingCheckin } from '@/types/pendingCheckin'

export const PENDING_CHECKINS_DB_NAME = 'tortur_pending_checkins'
export const PENDING_CHECKINS_DB_VERSION = 1
export const PENDING_CHECKINS_STORE_NAME = 'checkins'
export const MAX_PENDING_CHECKINS = 20

export interface IPendingCheckinStorage {
  getAll(userId?: string): Promise<PendingCheckin[]>
  getById(localId: string): Promise<PendingCheckin | null>
  put(entry: PendingCheckin): Promise<void>
  delete(localId: string): Promise<void>
  clear(): Promise<void>
}

export class MemoryPendingCheckinStorage implements IPendingCheckinStorage {
  private map = new Map<string, PendingCheckin>()

  async getAll(userId?: string): Promise<PendingCheckin[]> {
    const items = Array.from(this.map.values())
    const filtered = userId ? items.filter((item) => item.userId === userId) : items
    return filtered.sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    )
  }

  async getById(localId: string): Promise<PendingCheckin | null> {
    return this.map.get(localId) ?? null
  }

  async put(entry: PendingCheckin): Promise<void> {
    this.map.set(entry.localId, entry)
  }

  async delete(localId: string): Promise<void> {
    this.map.delete(localId)
  }

  async clear(): Promise<void> {
    this.map.clear()
  }
}

export class IndexedDbPendingCheckinStorage implements IPendingCheckinStorage {
  private dbPromise: Promise<IDBDatabase | null> | null = null

  private openDb(): Promise<IDBDatabase | null> {
    if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
      return Promise.resolve(null)
    }
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve) => {
        try {
          const req = indexedDB.open(PENDING_CHECKINS_DB_NAME, PENDING_CHECKINS_DB_VERSION)
          req.onupgradeneeded = () => {
            const db = req.result
            if (!db.objectStoreNames.contains(PENDING_CHECKINS_STORE_NAME)) {
              const store = db.createObjectStore(PENDING_CHECKINS_STORE_NAME, {
                keyPath: 'localId',
              })
              store.createIndex('userId', 'userId', { unique: false })
            }
          }
          req.onsuccess = () => resolve(req.result)
          req.onerror = () => resolve(null)
        } catch {
          resolve(null)
        }
      })
    }
    return this.dbPromise
  }

  async getAll(userId?: string): Promise<PendingCheckin[]> {
    const db = await this.openDb()
    if (!db) return []
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(PENDING_CHECKINS_STORE_NAME, 'readonly')
        const store = tx.objectStore(PENDING_CHECKINS_STORE_NAME)
        const req = userId ? store.index('userId').getAll(userId) : store.getAll()
        req.onsuccess = () => {
          const items = Array.isArray(req.result) ? (req.result as PendingCheckin[]) : []
          items.sort(
            (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
          )
          resolve(items)
        }
        req.onerror = () => resolve([])
      } catch {
        resolve([])
      }
    })
  }

  async getById(localId: string): Promise<PendingCheckin | null> {
    const db = await this.openDb()
    if (!db) return null
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(PENDING_CHECKINS_STORE_NAME, 'readonly')
        const req = tx.objectStore(PENDING_CHECKINS_STORE_NAME).get(localId)
        req.onsuccess = () => resolve((req.result as PendingCheckin | undefined) ?? null)
        req.onerror = () => resolve(null)
      } catch {
        resolve(null)
      }
    })
  }

  async put(entry: PendingCheckin): Promise<void> {
    const db = await this.openDb()
    if (!db) {
      throw new Error('Lokal lagring (IndexedDB) er ikke tilgjengelig i denne nettleseren.')
    }
    return new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(PENDING_CHECKINS_STORE_NAME, 'readwrite')
        tx.objectStore(PENDING_CHECKINS_STORE_NAME).put(entry)
        tx.oncomplete = () => resolve()
        tx.onerror = () => {
          const err = tx.error
          if (err && err.name === 'QuotaExceededError') {
            reject(new Error('Lagringsplassen i nettleseren er full. Frigjør plass og prøv igjen.'))
            return
          }
          reject(err || new Error('Kunne ikke lagre ventende innsjekking lokalt.'))
        }
      } catch (err: unknown) {
        reject(err instanceof Error ? err : new Error('Kunne ikke lagre ventende innsjekking lokalt.'))
      }
    })
  }

  async delete(localId: string): Promise<void> {
    const db = await this.openDb()
    if (!db) return
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(PENDING_CHECKINS_STORE_NAME, 'readwrite')
        tx.objectStore(PENDING_CHECKINS_STORE_NAME).delete(localId)
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
      } catch {
        resolve()
      }
    })
  }

  async clear(): Promise<void> {
    const db = await this.openDb()
    if (!db) return
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(PENDING_CHECKINS_STORE_NAME, 'readwrite')
        tx.objectStore(PENDING_CHECKINS_STORE_NAME).clear()
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
      } catch {
        resolve()
      }
    })
  }
}

let activeStorage: IPendingCheckinStorage =
  typeof window !== 'undefined' && typeof indexedDB !== 'undefined'
    ? new IndexedDbPendingCheckinStorage()
    : new MemoryPendingCheckinStorage()

export function getPendingCheckinStorage(): IPendingCheckinStorage {
  return activeStorage
}

export function setPendingCheckinStorage(storage: IPendingCheckinStorage): void {
  activeStorage = storage
}

/**
 * Ber nettleseren om persistent lagring slik at iOS Safari/Chrome sjeldnere sletter køen.
 * Feiler stille dersom API-et ikke støttes.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.persist === 'function') {
      return await navigator.storage.persist()
    }
  } catch {
    // Ignorer
  }
  return false
}
