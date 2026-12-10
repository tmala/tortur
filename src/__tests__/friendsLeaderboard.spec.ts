import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import {
  computeFriendsLeaderboard,
  extractCheckinYear,
  filterVisibleCheckinsForYear,
  getAvailableLeaderboardYears,
  type LeaderboardParticipant,
} from '@/composables/useFriendsLeaderboard'
import type { FirebaseCheckinItem, GoogleUser } from '@/composables/useAuth'
import type { FriendUser } from '@/composables/useFriends'
import * as friendsModule from '@/composables/useFriends'
import FriendsLeaderboard from '@/components/friends/FriendsLeaderboard.vue'

function makeCheckin(
  overrides: Partial<FirebaseCheckinItem> & { id: string; turpostId: string; timestamp: string },
): FirebaseCheckinItem {
  return {
    userId: 'u1',
    userName: 'Test',
    userAvatar: '',
    description: '',
    imageUrl: '',
    ...overrides,
  }
}

describe('useFriendsLeaderboard - pure calculations', () => {
  it('extractCheckinYear parses valid ISO timestamps and returns null for invalid values', () => {
    expect(extractCheckinYear('2026-06-15T12:00:00Z')).toBe(2026)
    expect(extractCheckinYear('2025-01-01T08:00:00Z')).toBe(2025)
    expect(extractCheckinYear('')).toBeNull()
    expect(extractCheckinYear('not-a-date')).toBeNull()
    expect(extractCheckinYear(undefined)).toBeNull()
  })

  it('filterVisibleCheckinsForYear excludes private checkins and other years', () => {
    const items: FirebaseCheckinItem[] = [
      makeCheckin({ id: '1', turpostId: '101', timestamp: '2026-05-01T10:00:00Z', visibility: 'all' }),
      makeCheckin({ id: '2', turpostId: '102', timestamp: '2026-06-01T10:00:00Z', visibility: 'friends' }),
      makeCheckin({ id: '3', turpostId: '103', timestamp: '2026-07-01T10:00:00Z', visibility: 'private' }),
      makeCheckin({ id: '4', turpostId: '104', timestamp: '2025-07-01T10:00:00Z', visibility: 'all' }),
      makeCheckin({ id: '5', turpostId: '105', timestamp: '2026-08-01T10:00:00Z' }),
    ]

    const filtered = filterVisibleCheckinsForYear(items, 2026)
    expect(filtered.map((c) => c.id)).toEqual(['1', '2', '5'])
  })

  it('getAvailableLeaderboardYears collects visible years descending and always includes currentYear', () => {
    const map = new Map<string, FirebaseCheckinItem[]>([
      [
        'me',
        [
          makeCheckin({ id: '1', turpostId: '10', timestamp: '2024-04-01T10:00:00Z', visibility: 'all' }),
          makeCheckin({ id: '2', turpostId: '11', timestamp: '2023-04-01T10:00:00Z', visibility: 'private' }),
        ],
      ],
      [
        'f1',
        [
          makeCheckin({ id: '3', turpostId: '12', timestamp: '2025-09-01T10:00:00Z', visibility: 'friends' }),
        ],
      ],
    ])

    expect(getAvailableLeaderboardYears(map, 2026)).toEqual([2026, 2025, 2024])
  })

  it('computeFriendsLeaderboard ranks total and unique checkins independently, excludes zero-score users, and handles ties', () => {
    const participants: LeaderboardParticipant[] = [
      { userId: 'me', userName: 'Meg', isCurrentUser: true },
      { userId: 'f1', userName: 'Kari', isCurrentUser: false },
      { userId: 'f2', userName: 'Ola', isCurrentUser: false },
      { userId: 'f3', userName: 'Per', isCurrentUser: false },
    ]

    const checkinsByUser = new Map<string, FirebaseCheckinItem[]>([
      [
        'me',
        [
          // 4 totalt, 1 unik i 2026 (samme turpost 4 ganger) + 1 privat som ignoreres
          makeCheckin({ id: 'm1', turpostId: '1', timestamp: '2026-01-10T10:00:00Z', visibility: 'all' }),
          makeCheckin({ id: 'm2', turpostId: '1', timestamp: '2026-02-10T10:00:00Z', visibility: 'friends' }),
          makeCheckin({ id: 'm3', turpostId: '1', timestamp: '2026-03-10T10:00:00Z', visibility: 'all' }),
          makeCheckin({ id: 'm4', turpostId: '1', timestamp: '2026-04-10T10:00:00Z', visibility: 'all' }),
          makeCheckin({ id: 'm5', turpostId: '99', timestamp: '2026-05-10T10:00:00Z', visibility: 'private' }),
        ],
      ],
      [
        'f1',
        [
          // 3 totalt, 3 unike i 2026
          makeCheckin({ id: 'k1', turpostId: '1', timestamp: '2026-01-15T10:00:00Z', visibility: 'all' }),
          makeCheckin({ id: 'k2', turpostId: '2', timestamp: '2026-02-15T10:00:00Z', visibility: 'friends' }),
          makeCheckin({ id: 'k3', turpostId: '3', timestamp: '2026-03-15T10:00:00Z', visibility: 'all' }),
        ],
      ],
      [
        'f2',
        [
          // 3 totalt, 2 unike i 2026 (delt 2. plass på totalt med Kari)
          makeCheckin({ id: 'o1', turpostId: '1', timestamp: '2026-01-20T10:00:00Z', visibility: 'all' }),
          makeCheckin({ id: 'o2', turpostId: '2', timestamp: '2026-02-20T10:00:00Z', visibility: 'all' }),
          makeCheckin({ id: 'o3', turpostId: '2', timestamp: '2026-03-20T10:00:00Z', visibility: 'all' }),
        ],
      ],
      [
        'f3',
        [
          // Kun 1 privat i 2026 -> 0 synlige -> skal ikke vises
          makeCheckin({ id: 'p1', turpostId: '5', timestamp: '2026-04-01T10:00:00Z', visibility: 'private' }),
        ],
      ],
    ])

    const { byTotal, byUnique } = computeFriendsLeaderboard(participants, checkinsByUser, 2026)

    // Totalt: Meg (4, #1), Kari (3, #2), Ola (3, #2)
    expect(byTotal.map((e) => ({ id: e.userId, total: e.totalCheckins, rank: e.rank }))).toEqual([
      { id: 'me', total: 4, rank: 1 },
      { id: 'f1', total: 3, rank: 2 },
      { id: 'f2', total: 3, rank: 2 },
    ])

    // Unike: Kari (3, #1), Ola (2, #2), Meg (1, #3)
    expect(byUnique.map((e) => ({ id: e.userId, unique: e.uniqueTurposts, rank: e.rank }))).toEqual([
      { id: 'f1', unique: 3, rank: 1 },
      { id: 'f2', unique: 2, rank: 2 },
      { id: 'me', unique: 1, rank: 3 },
    ])
  })
})

describe('FriendsLeaderboard.vue', () => {
  const currentUser: GoogleUser = {
    userId: 'user_me',
    userName: 'Martin',
    email: 'martin@example.com',
    avatarUrl: '',
    lastLogin: '2026-12-10T10:00:00Z',
  }

  const friendKari: FriendUser = {
    userId: 'friend_kari',
    userName: 'Kari Turgåer',
    avatarUrl: '',
  }

  beforeEach(() => {
    setActivePinia(createPinia())
    vi.restoreAllMocks()
  })

  it('renders both leaderboards, expands checkins/unique spots on row click, updates on year change, and toggles sections', async () => {
    const currentYear = new Date().getFullYear()
    const prevYear = currentYear - 1

    vi.spyOn(friendsModule, 'fetchFriendCheckins').mockImplementation(async (userId: string) => {
      if (userId === 'user_me') {
        return [
          makeCheckin({
            id: 'm1',
            turpostId: '10',
            turpostName: 'Fløyfjellet',
            timestamp: `${currentYear}-05-01T10:00:00Z`,
            visibility: 'all',
          }),
          makeCheckin({
            id: 'm2',
            turpostId: '10',
            turpostName: 'Fløyfjellet',
            timestamp: `${currentYear}-06-01T10:00:00Z`,
            visibility: 'friends',
          }),
          makeCheckin({
            id: 'm3',
            turpostId: '20',
            turpostName: 'Ulriken',
            timestamp: `${prevYear}-07-01T10:00:00Z`,
            visibility: 'all',
          }),
        ]
      }
      if (userId === 'friend_kari') {
        return [
          makeCheckin({
            id: 'k1',
            turpostId: '10',
            turpostName: 'Fløyfjellet',
            timestamp: `${currentYear}-05-02T10:00:00Z`,
            visibility: 'all',
          }),
          makeCheckin({
            id: 'k2',
            turpostId: '11',
            turpostName: 'Løvstakken',
            timestamp: `${currentYear}-05-03T10:00:00Z`,
            visibility: 'friends',
          }),
          makeCheckin({
            id: 'k3',
            turpostId: '12',
            turpostName: 'Sandviksfjellet',
            timestamp: `${currentYear}-05-04T10:00:00Z`,
            visibility: 'all',
          }),
        ]
      }
      return []
    })

    const wrapper = mount(FriendsLeaderboard, {
      props: {
        currentUser,
        friends: [friendKari],
      },
    })

    await flushPromises()

    expect(wrapper.text()).toContain(`Flest turposter blant mine venner (${currentYear})`)
    expect(wrapper.text()).toContain(`Flest unike turposter blant mine venner (${currentYear})`)
    expect(wrapper.text()).toContain('Deg')
    expect(wrapper.text()).toContain('3 turposter')
    expect(wrapper.text()).toContain('2 turposter')
    expect(wrapper.text()).toContain('3 unike')
    expect(wrapper.text()).toContain('1 unik')

    // Begge seksjoner starter minimert som standard
    const toggles = wrapper.findAll('button.leaderboard-toggle')
    expect(toggles.length).toBe(2)
    expect(toggles[0]!.attributes('aria-expanded')).toBe('false')
    expect(toggles[1]!.attributes('aria-expanded')).toBe('false')

    // Utvid begge seksjoner
    await toggles[0]!.trigger('click')
    await toggles[1]!.trigger('click')
    expect(toggles[0]!.attributes('aria-expanded')).toBe('true')
    expect(toggles[1]!.attributes('aria-expanded')).toBe('true')

    // Detaljer er skjult før klikk på rad
    expect(wrapper.findAll('.entry-details-list').length).toBe(0)

    // Klikk på Kari i "Flest turposter"-listen -> viser innsjekkingene hennes
    const cards = wrapper.findAll('.leaderboard-card')
    const totalKariBtn = cards[0]!.findAll('button.leaderboard-row')[0]!
    await totalKariBtn.trigger('click')
    expect(totalKariBtn.attributes('aria-expanded')).toBe('true')
    expect(cards[0]!.text()).toContain('Sandviksfjellet')
    expect(cards[0]!.text()).toContain('Løvstakken')
    expect(cards[0]!.text()).toContain('Fløyfjellet')

    // Klikk på Deg (Martin) i "Flest unike turposter"-listen -> viser unik turpost med 2× badge
    const uniqueMeBtn = cards[1]!.findAll('button.leaderboard-row')[1]!
    await uniqueMeBtn.trigger('click')
    expect(uniqueMeBtn.attributes('aria-expanded')).toBe('true')
    expect(cards[1]!.text()).toContain('Fløyfjellet')
    expect(cards[1]!.text()).toContain('2×')

    // Bytt til forrige år – Kari har 0 i forrige år og skal ikke vises, og utvidede rader nullstilles
    const select = wrapper.find('select')
    expect(select.findAll('option').map((o) => o.text())).toEqual([String(currentYear), String(prevYear)])
    await select.setValue(String(prevYear))
    await flushPromises()

    expect(wrapper.text()).toContain(`Flest turposter blant mine venner (${prevYear})`)
    expect(wrapper.text()).toContain('1 turpost')
    expect(wrapper.text()).not.toContain('Kari Turgåer')
    expect(wrapper.text()).not.toContain('0 turposter')
    expect(wrapper.findAll('.entry-details-list').length).toBe(0)

    // Minimer første seksjon igjen uavhengig av den andre
    await toggles[0]!.trigger('click')
    expect(toggles[0]!.attributes('aria-expanded')).toBe('false')
    expect(toggles[1]!.attributes('aria-expanded')).toBe('true')
  })
})
