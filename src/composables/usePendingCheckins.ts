import { ref, computed, watch } from 'vue'
import {
  useAuth,
  uploadCheckinImage,
  postCheckinToBackend,
  syncCheckinToFirebase,
  isNetworkUnavailableError,
  isCurrentIdTokenExpired,
  getFirebaseIdToken,
  type CheckinResult,
} from '@/composables/useAuth'
import { isJwtExpired } from '@/services/firebase'
import { setCheckinVisibility, type CheckinVisibility } from '@/composables/useFriends'
import { usePrivateTurposter } from '@/composables/usePrivateTurposter'
import {
  getPendingCheckinStorage,
  requestPersistentStorage,
  MAX_PENDING_CHECKINS,
} from '@/services/pendingCheckins'
import type { PendingCheckin } from '@/types/pendingCheckin'
import type { TurpostItem } from '@/composables/useTurposter'

const DEDUPE_WINDOW_MS = 2 * 60_000
const BASE_BACKOFF_MS = 60_000
const MAX_BACKOFF_MS = 10 * 60_000
const PERIODIC_SYNC_MS = 60_000
const SYNC_LOCK_NAME = 'tortur-checkin-sync'

export interface EnqueueCheckinInput {
  userId: string
  userName: string
  userEmail?: string
  kind: 'public' | 'private'
  turpostId: string | number
  turpostName: string
  privatePost?: TurpostItem
  description: string
  visibility: CheckinVisibility
  trackId?: string
  imageFile?: File | null
  clientTimestamp?: string
}

type SyncedListener = (result: CheckinResult, entry: PendingCheckin) => void

// Singleton state på tvers av komponenter
const pending = ref<PendingCheckin[]>([])
const isSyncing = ref(false)
const requiresRelogin = ref(false)
const lastError = ref<string | null>(null)
const syncedListeners = new Set<SyncedListener>()

let isSyncRunning = false
let triggersStarted = false
let periodicTimer: ReturnType<typeof setInterval> | null = null
let onlineHandler: (() => void) | null = null
let visibilityHandler: (() => void) | null = null
let stopUserWatch: (() => void) | null = null

function generateLocalId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `pending_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

function generateClientCheckinId(): string {
  const rand = Math.random().toString(36).slice(2, 8)
  return `c_${Date.now()}_${rand}`
}

export function computeBackoffDelayMs(attempts: number): number {
  const safeAttempts = Math.max(1, attempts)
  return Math.min(BASE_BACKOFF_MS * Math.pow(2, safeAttempts - 1), MAX_BACKOFF_MS)
}

async function withSyncLock<T>(fn: () => Promise<T>): Promise<T | undefined> {
  if (isSyncRunning) return undefined

  const navLocks =
    typeof navigator !== 'undefined' && 'locks' in navigator ? navigator.locks : undefined

  if (navLocks && typeof navLocks.request === 'function') {
    return navLocks.request(SYNC_LOCK_NAME, { ifAvailable: true }, async (lock) => {
      if (!lock) return undefined
      isSyncRunning = true
      try {
        return await fn()
      } finally {
        isSyncRunning = false
      }
    })
  }

  isSyncRunning = true
  try {
    return await fn()
  } finally {
    isSyncRunning = false
  }
}

export async function loadPendingCheckins(userId?: string): Promise<PendingCheckin[]> {
  const storage = getPendingCheckinStorage()
  if (!userId || userId === 'guest') {
    pending.value = []
    return []
  }
  const items = await storage.getAll(userId)
  pending.value = items
  return items
}

export async function enqueuePendingCheckin(input: EnqueueCheckinInput): Promise<PendingCheckin> {
  const storage = getPendingCheckinStorage()
  const existing = await storage.getAll(input.userId)
  const turpostIdStr = String(input.turpostId)
  const nowMs = Date.now()

  // Unngå dobbeltrykk på samme turpost innenfor 2 minutter
  const duplicate = existing.find((item) => {
    if (item.turpostId !== turpostIdStr) return false
    const createdMs = new Date(item.createdAt).getTime()
    return !Number.isNaN(createdMs) && Math.abs(nowMs - createdMs) < DEDUPE_WINDOW_MS
  })
  if (duplicate) {
    pending.value = existing
    return duplicate
  }

  if (existing.length >= MAX_PENDING_CHECKINS) {
    throw new Error(
      `Køen for ventende innsjekkinger er full (maks ${MAX_PENDING_CHECKINS}). Send eller slett eksisterende innsjekkinger først.`,
    )
  }

  const nowIso = new Date(nowMs).toISOString()
  const entry: PendingCheckin = {
    localId: generateLocalId(),
    clientCheckinId: generateClientCheckinId(),
    userId: input.userId,
    userName: input.userName,
    userEmail: input.userEmail,
    kind: input.kind,
    turpostId: turpostIdStr,
    turpostName: input.turpostName,
    privatePost: input.privatePost ? { ...input.privatePost } : undefined,
    description: input.description,
    visibility: input.visibility,
    trackId: input.trackId,
    image: input.imageFile
      ? {
          blob: input.imageFile,
          mimeType: input.imageFile.type || 'image/jpeg',
          fileName: input.imageFile.name || `innsjekk_${nowMs}.jpg`,
        }
      : undefined,
    clientTimestamp: input.clientTimestamp || nowIso,
    progress: {},
    status: 'pending',
    attempts: 0,
    createdAt: nowIso,
  }

  await storage.put(entry)
  requestPersistentStorage().catch(() => {})
  pending.value = await storage.getAll(input.userId)
  return entry
}

export async function removePendingCheckin(localId: string, userId?: string): Promise<void> {
  const storage = getPendingCheckinStorage()
  await storage.delete(localId)
  if (userId) {
    pending.value = await storage.getAll(userId)
  } else {
    pending.value = pending.value.filter((item) => item.localId !== localId)
  }
}

async function hasValidAuthForSync(): Promise<boolean> {
  if (!isCurrentIdTokenExpired()) {
    return true
  }
  const fbToken = await getFirebaseIdToken().catch(() => null)
  if (fbToken && !isJwtExpired(fbToken)) {
    return true
  }
  return false
}

async function syncSinglePendingCheckin(entry: PendingCheckin): Promise<CheckinResult> {
  const storage = getPendingCheckinStorage()
  const { syncPrivateCheckinToFirebase } = usePrivateTurposter()

  const working: PendingCheckin = {
    ...entry,
    progress: { ...entry.progress },
    status: 'syncing',
    lastError: undefined,
  }
  await storage.put(working)

  const imageFile = working.image
    ? new File([working.image.blob], working.image.fileName, {
        type: working.image.mimeType,
      })
    : undefined

  // Steg 1: Bildeopplasting (hvis ikke allerede fullført)
  if (imageFile && !working.progress.imageUrl && !working.progress.backendResult) {
    try {
      const uploadedUrl = await uploadCheckinImage(imageFile, working.turpostId)
      if (uploadedUrl) {
        working.progress.imageUrl = uploadedUrl
        await storage.put(working)
      }
    } catch (uploadErr: unknown) {
      if (isNetworkUnavailableError(uploadErr)) {
        throw uploadErr
      }
      // Ikke-nettverksfeil mot Drive-funksjon: faller tilbake til base64 i steg 2
    }
  }

  // Steg 2: Send til backend (hvis ikke allerede fullført)
  if (!working.progress.backendResult) {
    const backendResult = await postCheckinToBackend(
      {
        turpostId: working.turpostId,
        turpostName: working.turpostName,
        description: working.description,
        imageFile: working.progress.imageUrl ? undefined : imageFile,
        preUploadedImageUrl: working.progress.imageUrl,
        trackId: working.trackId,
        visibility: working.kind === 'private' ? 'private' : working.visibility,
        skipFirebaseSync: true,
        clientTimestamp: working.clientTimestamp,
        clientCheckinId: working.clientCheckinId,
      },
      working.progress.imageUrl,
    )
    working.progress.backendResult = backendResult
    await storage.put(working)
  }

  const backendResult = working.progress.backendResult!

  // Steg 3: Synkroniser til Firebase RTDB (hvis ikke allerede fullført)
  let finalResult: CheckinResult = backendResult
  if (!working.progress.firebaseSynced) {
    if (working.kind === 'private' && working.privatePost) {
      finalResult = await syncPrivateCheckinToFirebase({
        userId: working.userId,
        userName: working.userName,
        post: working.privatePost,
        backendResult,
        description: working.description,
        visibility: working.visibility,
        trackId: working.trackId,
        clientTimestamp: working.clientTimestamp,
      })
    } else {
      await syncCheckinToFirebase(
        backendResult,
        {
          turpostId: working.turpostId,
          turpostName: working.turpostName,
          description: working.description,
          trackId: working.trackId,
          visibility: working.visibility,
          clientTimestamp: working.clientTimestamp,
        },
        { throwOnError: true },
      )
    }
    working.progress.firebaseSynced = true
    await storage.put(working)
  }

  // Steg 4: Sett synlighet for offentlige turposter
  if (working.kind === 'public' && !working.progress.visibilitySet && backendResult.id) {
    await setCheckinVisibility(backendResult.id, working.visibility, {
      turpostId: working.turpostId,
      userId: working.userId,
    })
    working.progress.visibilitySet = true
    await storage.put(working)
  }

  finalResult.visibility = working.visibility
  if (!finalResult.timestamp) {
    finalResult.timestamp = working.clientTimestamp
  }

  // Ferdig! Slett fra kø
  await storage.delete(working.localId)
  return finalResult
}

export async function syncPendingCheckins(options?: { force?: boolean }): Promise<number> {
  const { user } = useAuth()
  const activeUserId = user.value?.userId
  if (!activeUserId || activeUserId === 'guest') return 0

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 0
  }

  const syncedCount = await withSyncLock(async () => {
    const storage = getPendingCheckinStorage()
    const items = await storage.getAll(activeUserId)
    pending.value = items
    if (items.length === 0) {
      requiresRelogin.value = false
      return 0
    }

    const authOk = await hasValidAuthForSync()
    if (!authOk) {
      requiresRelogin.value = true
      return 0
    }
    requiresRelogin.value = false

    isSyncing.value = true
    lastError.value = null
    let count = 0
    const nowMs = Date.now()

    try {
      for (const item of items) {
        if (!options?.force) {
          if (item.status === 'failed') continue
          if (item.nextAttemptAt && item.nextAttemptAt > nowMs) continue
        }

        try {
          const result = await syncSinglePendingCheckin(item)
          count += 1
          pending.value = await storage.getAll(activeUserId)
          for (const listener of syncedListeners) {
            try {
              listener(result, item)
            } catch {
              // Ignorer lytterfeil
            }
          }
        } catch (err: unknown) {
          const current = (await storage.getById(item.localId)) ?? item
          const message = err instanceof Error ? err.message : 'Ukjent feil ved synkronisering'
          if (isNetworkUnavailableError(err)) {
            const nextAttempts = current.attempts + 1
            const updated: PendingCheckin = {
              ...current,
              status: 'pending',
              attempts: nextAttempts,
              lastError: message,
              nextAttemptAt: Date.now() + computeBackoffDelayMs(nextAttempts),
            }
            await storage.put(updated)
            lastError.value = message
            pending.value = await storage.getAll(activeUserId)
            // Stopp batchen – nettverket er nede
            break
          } else {
            const updated: PendingCheckin = {
              ...current,
              status: 'failed',
              attempts: current.attempts + 1,
              lastError: message,
              nextAttemptAt: undefined,
            }
            await storage.put(updated)
            lastError.value = message
            pending.value = await storage.getAll(activeUserId)
          }
        }
      }
    } finally {
      isSyncing.value = false
    }

    return count
  })

  return syncedCount ?? 0
}

export async function retryPendingCheckin(localId: string): Promise<void> {
  const storage = getPendingCheckinStorage()
  const item = await storage.getById(localId)
  if (!item) return
  await storage.put({
    ...item,
    status: 'pending',
    lastError: undefined,
    nextAttemptAt: undefined,
  })
  pending.value = await storage.getAll(item.userId)
  await syncPendingCheckins({ force: true })
}

export function onPendingCheckinSynced(listener: SyncedListener): () => void {
  syncedListeners.add(listener)
  return () => {
    syncedListeners.delete(listener)
  }
}

export function startPendingCheckinsSync(): () => void {
  if (triggersStarted) return () => {}
  triggersStarted = true

  const { user } = useAuth()

  stopUserWatch = watch(
    () => user.value?.userId,
    async (newUserId) => {
      if (newUserId && newUserId !== 'guest') {
        await loadPendingCheckins(newUserId)
        requiresRelogin.value = false
        await syncPendingCheckins({ force: true })
      } else {
        // Logout sletter IKKE køen i IndexedDB – tømmer kun visningen i minnet
        pending.value = []
        requiresRelogin.value = false
      }
    },
    { immediate: true },
  )

  if (typeof window !== 'undefined') {
    onlineHandler = () => {
      syncPendingCheckins({ force: true }).catch(() => {})
    }
    window.addEventListener('online', onlineHandler)

    periodicTimer = setInterval(() => {
      if (pending.value.length > 0 && !isSyncing.value) {
        syncPendingCheckins().catch(() => {})
      }
    }, PERIODIC_SYNC_MS)
  }

  if (typeof document !== 'undefined') {
    visibilityHandler = () => {
      if (document.visibilityState === 'visible' && pending.value.length > 0) {
        syncPendingCheckins().catch(() => {})
      }
    }
    document.addEventListener('visibilitychange', visibilityHandler)
  }

  return () => {
    stopPendingCheckinsSync()
  }
}

export function stopPendingCheckinsSync(): void {
  triggersStarted = false
  if (stopUserWatch) {
    stopUserWatch()
    stopUserWatch = null
  }
  if (periodicTimer !== null) {
    clearInterval(periodicTimer)
    periodicTimer = null
  }
  if (typeof window !== 'undefined' && onlineHandler) {
    window.removeEventListener('online', onlineHandler)
    onlineHandler = null
  }
  if (typeof document !== 'undefined' && visibilityHandler) {
    document.removeEventListener('visibilitychange', visibilityHandler)
    visibilityHandler = null
  }
}

export function resetPendingCheckinsStateForTest(): void {
  stopPendingCheckinsSync()
  pending.value = []
  isSyncing.value = false
  requiresRelogin.value = false
  lastError.value = null
  isSyncRunning = false
  syncedListeners.clear()
}

export function usePendingCheckins() {
  const pendingCount = computed(() => pending.value.length)
  const hasPending = computed(() => pending.value.length > 0)

  return {
    pending,
    pendingCount,
    hasPending,
    isSyncing,
    requiresRelogin,
    lastError,
    loadPendingCheckins,
    enqueue: enqueuePendingCheckin,
    syncNow: (force = true) => syncPendingCheckins({ force }),
    remove: removePendingCheckin,
    retry: retryPendingCheckin,
    onSynced: onPendingCheckinSynced,
    startSync: startPendingCheckinsSync,
  }
}
