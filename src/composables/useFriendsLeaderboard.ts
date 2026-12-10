import { ref, computed, watch, type Ref } from 'vue'
import { fetchFriendCheckins, type FriendUser } from '@/composables/useFriends'
import { lookupTurpost } from '@/composables/useTurposter'
import type { FirebaseCheckinItem, GoogleUser } from '@/composables/useAuth'

export interface LeaderboardParticipant {
  userId: string
  userName: string
  avatarUrl?: string
  isCurrentUser: boolean
  friend?: FriendUser
}

export interface LeaderboardCheckinDetail {
  id: string
  turpostId: string
  turpostName: string
  timestamp: string
}

export interface LeaderboardUniqueSpot {
  turpostId: string
  turpostName: string
  count: number
  latestTimestamp: string
}

export interface LeaderboardEntry extends LeaderboardParticipant {
  totalCheckins: number
  uniqueTurposts: number
  checkins: LeaderboardCheckinDetail[]
  uniqueSpots: LeaderboardUniqueSpot[]
  rank: number
}

export interface FriendsLeaderboardResult {
  byTotal: LeaderboardEntry[]
  byUnique: LeaderboardEntry[]
}

/**
 * Henter ut årstall fra en innsjekkings timestamp.
 */
export function extractCheckinYear(timestamp?: string): number | null {
  if (!timestamp) return null
  const date = new Date(timestamp)
  const year = date.getFullYear()
  return Number.isNaN(year) ? null : year
}

/**
 * Filtrerer ut innsjekkinger som er synlige (ikke 'private') for et gitt årstall.
 */
export function filterVisibleCheckinsForYear(
  checkins: FirebaseCheckinItem[],
  year: number,
): FirebaseCheckinItem[] {
  return checkins.filter((checkin) => {
    if (checkin.visibility === 'private') return false
    if (checkin.turpostId == null) return false
    return extractCheckinYear(checkin.timestamp) === year
  })
}

/**
 * Returnerer tilgjengelige årstall (synkende) basert på alle synlige innsjekkinger,
 * alltid inkludert inneværende år.
 */
export function getAvailableLeaderboardYears(
  checkinsByUser: Map<string, FirebaseCheckinItem[]>,
  currentYear = new Date().getFullYear(),
): number[] {
  const years = new Set<number>([currentYear])
  for (const checkins of checkinsByUser.values()) {
    for (const checkin of checkins) {
      if (checkin.visibility === 'private') continue
      if (checkin.turpostId == null) continue
      const year = extractCheckinYear(checkin.timestamp)
      if (year !== null) {
        years.add(year)
      }
    }
  }
  return Array.from(years).sort((a, b) => b - a)
}

function assignRanks(
  entries: Omit<LeaderboardEntry, 'rank'>[],
  metric: 'totalCheckins' | 'uniqueTurposts',
): LeaderboardEntry[] {
  let currentRank = 1
  return entries.map((entry, index) => {
    if (index > 0 && entry[metric] < entries[index - 1]![metric]) {
      currentRank = index + 1
    }
    return {
      ...entry,
      rank: currentRank,
    }
  })
}

/**
 * Beregner toppscore-listene (flest totalt og flest unike turposter) for et gitt år.
 */
export function computeFriendsLeaderboard(
  participants: LeaderboardParticipant[],
  checkinsByUser: Map<string, FirebaseCheckinItem[]>,
  year: number,
  turpostNames: Map<string, string> = new Map(),
): FriendsLeaderboardResult {
  const stats = participants.map((participant) => {
    const raw = checkinsByUser.get(participant.userId) ?? []
    const visibleForYear = filterVisibleCheckinsForYear(raw, year)

    const checkins: LeaderboardCheckinDetail[] = [...visibleForYear]
      .sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime())
      .map((c) => {
        const tpId = String(c.turpostId)
        const resolvedName = c.turpostName?.trim() || turpostNames.get(tpId) || `Turpost #${tpId}`
        return {
          id: c.id,
          turpostId: tpId,
          turpostName: resolvedName,
          timestamp: c.timestamp,
        }
      })

    const uniqueMap = new Map<string, LeaderboardUniqueSpot>()
    for (const chk of checkins) {
      const existing = uniqueMap.get(chk.turpostId)
      if (existing) {
        existing.count += 1
        if (new Date(chk.timestamp || 0).getTime() > new Date(existing.latestTimestamp || 0).getTime()) {
          existing.latestTimestamp = chk.timestamp
        }
      } else {
        uniqueMap.set(chk.turpostId, {
          turpostId: chk.turpostId,
          turpostName: chk.turpostName,
          count: 1,
          latestTimestamp: chk.timestamp,
        })
      }
    }

    const uniqueSpots = Array.from(uniqueMap.values()).sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count
      return a.turpostName.localeCompare(b.turpostName, 'nb')
    })

    return {
      ...participant,
      totalCheckins: checkins.length,
      uniqueTurposts: uniqueSpots.length,
      checkins,
      uniqueSpots,
    }
  })

  const sortedByTotal = stats
    .filter((entry) => entry.totalCheckins > 0)
    .sort((a, b) => {
      if (b.totalCheckins !== a.totalCheckins) return b.totalCheckins - a.totalCheckins
      if (b.uniqueTurposts !== a.uniqueTurposts) return b.uniqueTurposts - a.uniqueTurposts
      return a.userName.localeCompare(b.userName, 'nb')
    })

  const sortedByUnique = stats
    .filter((entry) => entry.uniqueTurposts > 0)
    .sort((a, b) => {
      if (b.uniqueTurposts !== a.uniqueTurposts) return b.uniqueTurposts - a.uniqueTurposts
      if (b.totalCheckins !== a.totalCheckins) return b.totalCheckins - a.totalCheckins
      return a.userName.localeCompare(b.userName, 'nb')
    })

  return {
    byTotal: assignRanks(sortedByTotal, 'totalCheckins'),
    byUnique: assignRanks(sortedByUnique, 'uniqueTurposts'),
  }
}

export function useFriendsLeaderboard(
  currentUser: Ref<GoogleUser | null | undefined>,
  friends: Ref<FriendUser[]>,
) {
  const currentYear = new Date().getFullYear()
  const selectedYear = ref<number>(currentYear)
  const checkinsByUser = ref<Map<string, FirebaseCheckinItem[]>>(new Map())
  const turpostNames = ref<Map<string, string>>(new Map())
  const isLoading = ref(false)
  const error = ref<string | null>(null)

  const participants = computed<LeaderboardParticipant[]>(() => {
    const list: LeaderboardParticipant[] = []
    const seen = new Set<string>()

    if (currentUser.value?.userId && currentUser.value.userId !== 'guest') {
      seen.add(currentUser.value.userId)
      list.push({
        userId: currentUser.value.userId,
        userName: currentUser.value.userName || 'Deg',
        avatarUrl: currentUser.value.avatarUrl,
        isCurrentUser: true,
      })
    }

    for (const friend of friends.value) {
      if (!friend.userId || seen.has(friend.userId)) continue
      seen.add(friend.userId)
      list.push({
        userId: friend.userId,
        userName: friend.userName || 'Venn',
        avatarUrl: friend.avatarUrl,
        isCurrentUser: false,
        friend,
      })
    }

    return list
  })

  const participantKey = computed(() =>
    participants.value
      .map((p) => p.userId)
      .sort()
      .join(','),
  )

  let loadToken = 0

  async function loadLeaderboardData() {
    const currentParticipants = participants.value
    if (currentParticipants.length === 0 || friends.value.length === 0) {
      checkinsByUser.value = new Map()
      isLoading.value = false
      return
    }

    const token = ++loadToken
    isLoading.value = true
    error.value = null

    try {
      const results = await Promise.all(
        currentParticipants.map(async (participant) => {
          const checkins = await fetchFriendCheckins(participant.userId, {
            enrichTurposts: false,
          })
          return [participant.userId, checkins] as const
        }),
      )

      if (token !== loadToken) return

      const nextMap = new Map<string, FirebaseCheckinItem[]>()
      const missingNameIds = new Set<string>()
      for (const [userId, checkins] of results) {
        nextMap.set(userId, checkins)
        for (const c of checkins) {
          if (c.turpostId != null && !c.turpostName?.trim()) {
            missingNameIds.add(String(c.turpostId))
          }
        }
      }

      if (missingNameIds.size > 0) {
        const nextNames = new Map<string, string>(turpostNames.value)
        await Promise.all(
          Array.from(missingNameIds).map(async (tpId) => {
            if (nextNames.has(tpId)) return
            const spot = await lookupTurpost(tpId).catch(() => null)
            if (spot?.name) {
              nextNames.set(tpId, spot.name)
            }
          }),
        )
        if (token !== loadToken) return
        turpostNames.value = nextNames
      }

      checkinsByUser.value = nextMap

      const years = getAvailableLeaderboardYears(nextMap, currentYear)
      if (!years.includes(selectedYear.value)) {
        selectedYear.value = years[0] ?? currentYear
      }
    } catch (err: unknown) {
      if (token !== loadToken) return
      error.value = err instanceof Error ? err.message : 'Kunne ikke hente toppscore'
    } finally {
      if (token === loadToken) {
        isLoading.value = false
      }
    }
  }

  watch(
    participantKey,
    () => {
      loadLeaderboardData()
    },
    { immediate: true },
  )

  const availableYears = computed(() =>
    getAvailableLeaderboardYears(checkinsByUser.value, currentYear),
  )

  const leaderboard = computed(() =>
    computeFriendsLeaderboard(
      participants.value,
      checkinsByUser.value,
      selectedYear.value,
      turpostNames.value,
    ),
  )

  const byTotal = computed(() => leaderboard.value.byTotal)
  const byUnique = computed(() => leaderboard.value.byUnique)

  return {
    selectedYear,
    availableYears,
    byTotal,
    byUnique,
    isLoading,
    error,
    reload: loadLeaderboardData,
  }
}
