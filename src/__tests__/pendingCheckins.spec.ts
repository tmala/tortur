import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import {
  MemoryPendingCheckinStorage,
  setPendingCheckinStorage,
} from '@/services/pendingCheckins'
import {
  usePendingCheckins,
  computeBackoffDelayMs,
  resetPendingCheckinsStateForTest,
} from '@/composables/usePendingCheckins'
import * as authModule from '@/composables/useAuth'
import {
  useAuth,
  postCheckinToBackend,
  NetworkUnavailableError,
  type GoogleUser,
  type CheckinResult,
} from '@/composables/useAuth'
import * as friendsModule from '@/composables/useFriends'
import CheckinModal from '@/components/CheckinModal.vue'
import PendingCheckinsBanner from '@/components/PendingCheckinsBanner.vue'
import type { TurpostItem } from '@/composables/useTurposter'
import type { PendingCheckin } from '@/types/pendingCheckin'

function makeFutureJwt(): string {
  const header = btoa(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const payload = btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }))
  return `${header}.${payload}.sig`
}

const testUser: GoogleUser = {
  userId: '1001',
  userName: 'Martin Turgåer',
  email: 'martin@example.com',
  avatarUrl: '',
  lastLogin: '2026-12-12T10:00:00Z',
}

const testTurpost: TurpostItem = {
  id: '42',
  name: 'Fløyfjellet',
  lat: 60.3944,
  lng: 5.3432,
  alt: 320,
}

describe('Offline check-ins – storage, sync, modal and banner', () => {
  let storage: MemoryPendingCheckinStorage

  beforeEach(() => {
    setActivePinia(createPinia())
    vi.restoreAllMocks()
    localStorage.clear()
    sessionStorage.clear()
    resetPendingCheckinsStateForTest()
    storage = new MemoryPendingCheckinStorage()
    setPendingCheckinStorage(storage)

    const { user, systemConfig } = useAuth()
    user.value = { ...testUser }
    systemConfig.value = {
      FIREBASE_DB_URL: 'https://test-db.firebaseio.com',
      FIREBASE_SECRET_PREFIX: 'test_prefix',
    }
    sessionStorage.setItem('tortur_firebase_token', makeFutureJwt())
    vi.spyOn(authModule, 'isCurrentIdTokenExpired').mockReturnValue(false)
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
  })

  afterEach(() => {
    resetPendingCheckinsStateForTest()
  })

  it('MemoryPendingCheckinStorage stores, filters by userId, preserves Blob, and deletes', async () => {
    const blob = new Blob(['fake-jpg'], { type: 'image/jpeg' })
    const entryA: PendingCheckin = {
      localId: 'loc-1',
      clientCheckinId: 'c_1',
      userId: '1001',
      userName: 'Martin',
      kind: 'public',
      turpostId: '42',
      turpostName: 'Fløyfjellet',
      description: 'Fin tur',
      visibility: 'all',
      image: { blob, mimeType: 'image/jpeg', fileName: 'tur.jpg' },
      clientTimestamp: '2026-12-12T10:00:00Z',
      progress: {},
      status: 'pending',
      attempts: 0,
      createdAt: '2026-12-12T10:00:00Z',
    }
    const entryB: PendingCheckin = {
      ...entryA,
      localId: 'loc-2',
      clientCheckinId: 'c_2',
      userId: '2002',
    }

    await storage.put(entryA)
    await storage.put(entryB)

    const onlyUserA = await storage.getAll('1001')
    expect(onlyUserA).toHaveLength(1)
    expect(onlyUserA[0]!.localId).toBe('loc-1')
    expect(onlyUserA[0]!.image?.blob).toBe(blob)

    await storage.delete('loc-1')
    expect(await storage.getById('loc-1')).toBeNull()
    expect(await storage.getAll('2002')).toHaveLength(1)
  })

  it('postCheckinToBackend throws NetworkUnavailableError for TypeError, AbortError, and 503, but regular Error for success:false', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(
      postCheckinToBackend({ turpostId: '42', description: 'test' }),
    ).rejects.toBeInstanceOf(NetworkUnavailableError)

    const abortErr = new Error('aborted')
    abortErr.name = 'AbortError'
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(abortErr)
    await expect(
      postCheckinToBackend({ turpostId: '42', description: 'test' }),
    ).rejects.toBeInstanceOf(NetworkUnavailableError)

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 503,
      text: async () => 'Service Unavailable',
    } as unknown as Response)
    await expect(
      postCheckinToBackend({ turpostId: '42', description: 'test' }),
    ).rejects.toBeInstanceOf(NetworkUnavailableError)

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ success: false, error: 'Ugyldig bruker' }),
    } as unknown as Response)
    try {
      await postCheckinToBackend({ turpostId: '42', description: 'test' })
      expect.unreachable('Skulle kastet vanlig feil')
    } catch (err: unknown) {
      expect(err).toBeInstanceOf(Error)
      expect(err).not.toBeInstanceOf(NetworkUnavailableError)
      expect((err as Error).message).toContain('Ugyldig bruker')
    }
  })

  it('usePendingCheckins deduplicates within 2 minutes and computes exponential backoff', async () => {
    const { enqueue } = usePendingCheckins()

    const first = await enqueue({
      userId: '1001',
      userName: 'Martin',
      kind: 'public',
      turpostId: '42',
      turpostName: 'Fløyfjellet',
      description: 'Tur 1',
      visibility: 'all',
    })
    const dup = await enqueue({
      userId: '1001',
      userName: 'Martin',
      kind: 'public',
      turpostId: '42',
      turpostName: 'Fløyfjellet',
      description: 'Tur 1 igjen',
      visibility: 'all',
    })

    expect(dup.localId).toBe(first.localId)
    expect((await storage.getAll('1001')).length).toBe(1)

    expect(computeBackoffDelayMs(1)).toBe(60_000)
    expect(computeBackoffDelayMs(2)).toBe(120_000)
    expect(computeBackoffDelayMs(10)).toBe(600_000)
  })

  it('syncNow resumes from backendResult without re-posting to backend', async () => {
    const existingResult: CheckinResult = {
      id: 'c_already_posted',
      userId: '1001',
      turpostId: '42',
      turpostName: 'Fløyfjellet',
      timestamp: '2026-12-12T10:00:00Z',
      description: 'Sol',
      imageUrl: '',
    }

    await storage.put({
      localId: 'resume-1',
      clientCheckinId: 'c_already_posted',
      userId: '1001',
      userName: 'Martin',
      kind: 'public',
      turpostId: '42',
      turpostName: 'Fløyfjellet',
      description: 'Sol',
      visibility: 'friends',
      clientTimestamp: '2026-12-12T10:00:00Z',
      progress: {
        backendResult: existingResult,
      },
      status: 'pending',
      attempts: 1,
      createdAt: '2026-12-12T10:00:00Z',
    })

    const postSpy = vi.spyOn(authModule, 'postCheckinToBackend')
    const fbSpy = vi.spyOn(authModule, 'syncCheckinToFirebase').mockResolvedValue()
    const visSpy = vi.spyOn(friendsModule, 'setCheckinVisibility').mockResolvedValue()

    const { syncNow, pending } = usePendingCheckins()
    const synced = await syncNow(true)

    expect(synced).toBe(1)
    expect(postSpy).not.toHaveBeenCalled()
    expect(fbSpy).toHaveBeenCalledTimes(1)
    expect(visSpy).toHaveBeenCalledWith('c_already_posted', 'friends', {
      turpostId: '42',
      userId: '1001',
    })
    expect(pending.value).toHaveLength(0)
  })

  it('automatically syncs queued check-in when browser fires online event', async () => {
    const mockResult: CheckinResult = {
      id: 'c_online_1',
      userId: '1001',
      turpostId: '42',
      turpostName: 'Fløyfjellet',
      timestamp: '2026-12-12T10:00:00Z',
      description: 'Online igjen',
      imageUrl: '',
    }
    vi.spyOn(authModule, 'postCheckinToBackend').mockResolvedValue(mockResult)
    vi.spyOn(authModule, 'syncCheckinToFirebase').mockResolvedValue()
    vi.spyOn(friendsModule, 'setCheckinVisibility').mockResolvedValue()

    const { enqueue, startSync, pending } = usePendingCheckins()
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await enqueue({
      userId: '1001',
      userName: 'Martin',
      kind: 'public',
      turpostId: '42',
      turpostName: 'Fløyfjellet',
      description: 'Online igjen',
      visibility: 'all',
    })
    expect(pending.value).toHaveLength(1)

    const stop = startSync()
    await flushPromises()
    expect(pending.value).toHaveLength(1)

    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    window.dispatchEvent(new Event('online'))
    await flushPromises()

    expect(pending.value).toHaveLength(0)
    stop()
  })

  it('sets requiresRelogin when auth token is expired instead of marking failed', async () => {
    sessionStorage.removeItem('tortur_firebase_token')
    vi.spyOn(authModule, 'isCurrentIdTokenExpired').mockReturnValue(true)
    vi.spyOn(authModule, 'getFirebaseIdToken').mockResolvedValue(null)

    const { enqueue, syncNow, requiresRelogin, pending } = usePendingCheckins()
    await enqueue({
      userId: '1001',
      userName: 'Martin',
      kind: 'public',
      turpostId: '42',
      turpostName: 'Fløyfjellet',
      description: 'Tåke',
      visibility: 'all',
    })

    const count = await syncNow(true)
    expect(count).toBe(0)
    expect(requiresRelogin.value).toBe(true)
    expect(pending.value[0]!.status).toBe('pending')
  })

  it('CheckinModal queues offline check-in, emits queued (not submitted), and shows offline confirmation', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)

    const wrapper = mount(CheckinModal, {
      props: {
        isOpen: true,
        turpost: testTurpost,
        user: testUser,
        userLocation: {
          lat: 60.3944,
          lng: 5.3432,
          accuracy: 5,
          heading: null,
          speed: null,
          altitude: null,
          timestamp: Date.now(),
        },
      },
      global: {
        stubs: {
          Teleport: true,
          WebcamCapture: true,
          TrackPickerModal: true,
        },
      },
    })

    await flushPromises()
    await wrapper.find('form').trigger('submit.prevent')
    await flushPromises()

    expect(wrapper.text()).toContain('Lagret på enheten')
    expect(wrapper.emitted('queued')).toBeTruthy()
    expect(wrapper.emitted('submitted')).toBeFalsy()
    expect((await storage.getAll('1001')).length).toBe(1)
  })

  it('PendingCheckinsBanner displays count, expands details, and allows deleting a queued item', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const { enqueue } = usePendingCheckins()
    await enqueue({
      userId: '1001',
      userName: 'Martin',
      kind: 'public',
      turpostId: '42',
      turpostName: 'Fløyfjellet',
      description: 'Fin utsikt',
      visibility: 'all',
    })

    const wrapper = mount(PendingCheckinsBanner)
    await flushPromises()

    expect(wrapper.text()).toContain('1 innsjekking venter på dekning')

    await wrapper.find('button.btn-banner-toggle').trigger('click')
    expect(wrapper.text()).toContain('Fløyfjellet')

    await wrapper.find('button.btn-item-delete').trigger('click')
    await flushPromises()

    expect(wrapper.find('.pending-banner').exists()).toBe(false)
  })
})
