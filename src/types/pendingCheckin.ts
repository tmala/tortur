import type { CheckinResult } from '@/composables/useAuth'
import type { CheckinVisibility } from '@/composables/useFriends'
import type { TurpostItem } from '@/composables/useTurposter'

export type PendingCheckinStatus = 'pending' | 'syncing' | 'failed'

export interface PendingCheckinImage {
  blob: Blob
  mimeType: string
  fileName: string
}

export interface PendingCheckinProgress {
  imageUrl?: string
  backendResult?: CheckinResult
  firebaseSynced?: boolean
  visibilitySet?: boolean
}

export interface PendingCheckin {
  localId: string
  clientCheckinId: string
  userId: string
  userName: string
  userEmail?: string
  kind: 'public' | 'private'
  turpostId: string
  turpostName: string
  privatePost?: TurpostItem
  description: string
  visibility: CheckinVisibility
  trackId?: string
  image?: PendingCheckinImage
  clientTimestamp: string
  progress: PendingCheckinProgress
  status: PendingCheckinStatus
  attempts: number
  lastError?: string
  nextAttemptAt?: number
  createdAt: string
}
