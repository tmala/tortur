<script setup lang="ts">
import { ref, toRef, useId, watch } from 'vue'
import { Trophy, Mountain, MapPin, Users, Calendar, ChevronDown } from '@lucide/vue'
import type { FriendUser } from '@/composables/useFriends'
import type { GoogleUser } from '@/composables/useAuth'
import { useFriendsLeaderboard } from '@/composables/useFriendsLeaderboard'
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'

const props = defineProps<{
  friends: FriendUser[]
  currentUser: GoogleUser | null
}>()

const yearSelectId = useId()
const totalListId = useId()
const uniqueListId = useId()
const isTotalExpanded = ref(false)
const isUniqueExpanded = ref(false)
const expandedTotalRows = ref<Set<string>>(new Set())
const expandedUniqueRows = ref<Set<string>>(new Set())

const currentUserRef = toRef(props, 'currentUser')
const friendsRef = toRef(props, 'friends')

const { selectedYear, availableYears, byTotal, byUnique, isLoading, error } =
  useFriendsLeaderboard(currentUserRef, friendsRef)

watch(selectedYear, () => {
  expandedTotalRows.value = new Set()
  expandedUniqueRows.value = new Set()
})

function toggleTotalRow(userId: string) {
  const next = new Set(expandedTotalRows.value)
  if (next.has(userId)) {
    next.delete(userId)
  } else {
    next.add(userId)
  }
  expandedTotalRows.value = next
}

function toggleUniqueRow(userId: string) {
  const next = new Set(expandedUniqueRows.value)
  if (next.has(userId)) {
    next.delete(userId)
  } else {
    next.add(userId)
  }
  expandedUniqueRows.value = next
}

function getRankClass(rank: number, score: number): string {
  if (score <= 0) return 'rank-zero'
  if (rank === 1) return 'rank-gold'
  if (rank === 2) return 'rank-silver'
  if (rank === 3) return 'rank-bronze'
  return 'rank-default'
}

function formatTotalLabel(count: number): string {
  return count === 1 ? '1 turpost' : `${count} turposter`
}

function formatUniqueLabel(count: number): string {
  return count === 1 ? '1 unik' : `${count} unike`
}

function formatCheckinDate(timestamp: string): string {
  if (!timestamp) return ''
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('nb-NO', {
    day: 'numeric',
    month: 'short',
  }).format(date)
}
</script>

<template>
  <section class="leaderboard-section">
    <div class="leaderboard-header">
      <div class="leaderboard-title-wrap">
        <div class="leaderboard-icon-badge" aria-hidden="true">
          <Trophy :size="16" />
        </div>
        <h4 class="leaderboard-heading">Toppscore</h4>
      </div>

      <div class="year-selector-wrap">
        <label :for="yearSelectId" class="year-label">
          <Calendar :size="13" aria-hidden="true" />
          <span>År</span>
        </label>
        <select
          :id="yearSelectId"
          v-model.number="selectedYear"
          class="year-select"
        >
          <option v-for="year in availableYears" :key="year" :value="year">
            {{ year }}
          </option>
        </select>
      </div>
    </div>

    <LoadingSpinner
      v-if="isLoading && byTotal.length === 0"
      label="Beregner toppscore..."
      color="#fbbf24"
    />

    <p v-else-if="error" class="leaderboard-error" role="alert">
      {{ error }}
    </p>

    <div v-else class="leaderboard-groups" :class="{ 'is-updating': isLoading }">
      <!-- Liste 1: Flest besøkte turposter -->
      <div class="leaderboard-card">
        <h5 class="leaderboard-subheading">
          <button
            type="button"
            class="leaderboard-toggle"
            :aria-expanded="isTotalExpanded"
            :aria-controls="totalListId"
            @click="isTotalExpanded = !isTotalExpanded"
          >
            <span class="leaderboard-toggle-label">
              <Mountain :size="14" aria-hidden="true" />
              <span>Flest turposter blant mine venner ({{ selectedYear }})</span>
            </span>
            <ChevronDown
              :size="15"
              class="toggle-chevron"
              :class="{ collapsed: !isTotalExpanded }"
              aria-hidden="true"
            />
          </button>
        </h5>

        <div v-show="isTotalExpanded" :id="totalListId">
          <p v-if="byTotal.length === 0" class="leaderboard-empty">
            Ingen registrerte turposter i {{ selectedYear }}.
          </p>

          <ol v-else role="list" class="leaderboard-list">
            <li
              v-for="entry in byTotal"
              :key="`total-${entry.userId}`"
              class="leaderboard-item"
            >
              <button
                type="button"
                class="leaderboard-row clickable"
                :class="{
                  'is-me': entry.isCurrentUser,
                  'is-expanded': expandedTotalRows.has(entry.userId),
                }"
                :aria-expanded="expandedTotalRows.has(entry.userId)"
                :aria-label="`#${entry.rank} ${entry.userName}, ${formatTotalLabel(entry.totalCheckins)} – vis innsjekkinger`"
                @click="toggleTotalRow(entry.userId)"
              >
                <span
                  class="rank-badge"
                  :class="getRankClass(entry.rank, entry.totalCheckins)"
                >
                  {{ entry.rank }}
                </span>
                <span class="mini-avatar-wrap" aria-hidden="true">
                  <img
                    v-if="entry.avatarUrl"
                    :src="entry.avatarUrl"
                    alt=""
                    class="mini-avatar-img"
                    referrerpolicy="no-referrer"
                  />
                  <Users v-else :size="14" />
                </span>
                <span class="entry-name">
                  {{ entry.userName }}
                  <span v-if="entry.isCurrentUser" class="me-badge">Deg</span>
                </span>
                <span class="entry-score">{{ formatTotalLabel(entry.totalCheckins) }}</span>
                <ChevronDown
                  :size="14"
                  class="row-chevron"
                  :class="{ expanded: expandedTotalRows.has(entry.userId) }"
                  aria-hidden="true"
                />
              </button>

              <ul
                v-if="expandedTotalRows.has(entry.userId)"
                role="list"
                class="entry-details-list"
              >
                <li
                  v-for="chk in entry.checkins"
                  :key="chk.id"
                  class="entry-detail-item"
                >
                  <span class="detail-name">{{ chk.turpostName }}</span>
                  <span v-if="formatCheckinDate(chk.timestamp)" class="detail-meta">
                    {{ formatCheckinDate(chk.timestamp) }}
                  </span>
                </li>
              </ul>
            </li>
          </ol>
        </div>
      </div>

      <!-- Liste 2: Flest unike besøkte turposter -->
      <div class="leaderboard-card">
        <h5 class="leaderboard-subheading">
          <button
            type="button"
            class="leaderboard-toggle"
            :aria-expanded="isUniqueExpanded"
            :aria-controls="uniqueListId"
            @click="isUniqueExpanded = !isUniqueExpanded"
          >
            <span class="leaderboard-toggle-label">
              <MapPin :size="14" aria-hidden="true" />
              <span>Flest unike turposter blant mine venner ({{ selectedYear }})</span>
            </span>
            <ChevronDown
              :size="15"
              class="toggle-chevron"
              :class="{ collapsed: !isUniqueExpanded }"
              aria-hidden="true"
            />
          </button>
        </h5>

        <div v-show="isUniqueExpanded" :id="uniqueListId">
          <p v-if="byUnique.length === 0" class="leaderboard-empty">
            Ingen unike turposter registrert i {{ selectedYear }}.
          </p>

          <ol v-else role="list" class="leaderboard-list">
            <li
              v-for="entry in byUnique"
              :key="`unique-${entry.userId}`"
              class="leaderboard-item"
            >
              <button
                type="button"
                class="leaderboard-row clickable"
                :class="{
                  'is-me': entry.isCurrentUser,
                  'is-expanded': expandedUniqueRows.has(entry.userId),
                }"
                :aria-expanded="expandedUniqueRows.has(entry.userId)"
                :aria-label="`#${entry.rank} ${entry.userName}, ${formatUniqueLabel(entry.uniqueTurposts)} – vis turposter`"
                @click="toggleUniqueRow(entry.userId)"
              >
                <span
                  class="rank-badge"
                  :class="getRankClass(entry.rank, entry.uniqueTurposts)"
                >
                  {{ entry.rank }}
                </span>
                <span class="mini-avatar-wrap" aria-hidden="true">
                  <img
                    v-if="entry.avatarUrl"
                    :src="entry.avatarUrl"
                    alt=""
                    class="mini-avatar-img"
                    referrerpolicy="no-referrer"
                  />
                  <Users v-else :size="14" />
                </span>
                <span class="entry-name">
                  {{ entry.userName }}
                  <span v-if="entry.isCurrentUser" class="me-badge">Deg</span>
                </span>
                <span class="entry-score unique-score">
                  {{ formatUniqueLabel(entry.uniqueTurposts) }}
                </span>
                <ChevronDown
                  :size="14"
                  class="row-chevron"
                  :class="{ expanded: expandedUniqueRows.has(entry.userId) }"
                  aria-hidden="true"
                />
              </button>

              <ul
                v-if="expandedUniqueRows.has(entry.userId)"
                role="list"
                class="entry-details-list"
              >
                <li
                  v-for="spot in entry.uniqueSpots"
                  :key="spot.turpostId"
                  class="entry-detail-item"
                >
                  <span class="detail-name">{{ spot.turpostName }}</span>
                  <span v-if="spot.count > 1" class="detail-count-badge">
                    {{ spot.count }}×
                  </span>
                </li>
              </ul>
            </li>
          </ol>
        </div>
      </div>

      <p class="leaderboard-footnote">
        Kun innsjekkinger på offentlige turposter som er synlige for alle eller venner teller med.
      </p>
    </div>
  </section>
</template>

<style scoped>
.leaderboard-section {
  margin-top: 16px;
  padding-top: 16px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.leaderboard-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.leaderboard-title-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
}

.leaderboard-icon-badge {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: rgba(251, 191, 36, 0.16);
  border: 1px solid rgba(251, 191, 36, 0.3);
  color: #fbbf24;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.leaderboard-heading {
  margin: 0;
  font-size: 0.92rem;
  font-weight: 700;
  color: #f3f4f6;
}

.year-selector-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
}

.year-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.76rem;
  font-weight: 600;
  color: #9ca3af;
}

.year-select {
  appearance: auto;
  background: rgba(15, 23, 42, 0.85);
  color: #f3f4f6;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 8px;
  padding: 5px 10px;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
}

.year-select:focus-visible {
  outline: 2px solid #38bdf8;
  outline-offset: 2px;
}

.leaderboard-error {
  margin: 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: rgba(239, 68, 68, 0.12);
  border: 1px solid rgba(239, 68, 68, 0.25);
  color: #f87171;
  font-size: 0.8rem;
}

.leaderboard-groups {
  display: flex;
  flex-direction: column;
  gap: 12px;
  transition: opacity 0.15s ease;
}

.leaderboard-groups.is-updating {
  opacity: 0.65;
}

.leaderboard-card {
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(255, 255, 255, 0.07);
  border-radius: 12px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.leaderboard-subheading {
  margin: 0;
  font-size: 0.8rem;
  font-weight: 700;
  color: #e5e7eb;
}

.leaderboard-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 2px 0;
  background: transparent;
  border: none;
  border-radius: 6px;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: color 0.15s ease;
}

.leaderboard-toggle:hover {
  color: #ffffff;
}

.leaderboard-toggle:focus-visible {
  outline: 2px solid #38bdf8;
  outline-offset: 2px;
}

.leaderboard-toggle-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.toggle-chevron {
  color: #9ca3af;
  flex-shrink: 0;
  transition: transform 0.18s ease;
}

.toggle-chevron.collapsed {
  transform: rotate(-90deg);
}

.leaderboard-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.leaderboard-item {
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
}

.leaderboard-row {
  width: 100%;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.025);
  border: 1px solid rgba(255, 255, 255, 0.05);
  color: #f3f4f6;
  text-align: left;
  font: inherit;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.leaderboard-row.clickable {
  cursor: pointer;
}

.leaderboard-row.clickable:hover {
  background: rgba(56, 189, 248, 0.08);
  border-color: rgba(56, 189, 248, 0.25);
}

.leaderboard-row.clickable:focus-visible {
  outline: 2px solid #38bdf8;
  outline-offset: 2px;
}

.leaderboard-row.is-me {
  background: rgba(16, 185, 129, 0.1);
  border-color: rgba(16, 185, 129, 0.3);
}

.leaderboard-row.is-expanded {
  border-bottom-left-radius: 4px;
  border-bottom-right-radius: 4px;
}

.rank-badge {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 0.72rem;
  font-weight: 700;
  flex-shrink: 0;
}

.rank-gold {
  background: rgba(251, 191, 36, 0.22);
  color: #fbbf24;
  border: 1px solid rgba(251, 191, 36, 0.45);
}

.rank-silver {
  background: rgba(203, 213, 225, 0.2);
  color: #e2e8f0;
  border: 1px solid rgba(203, 213, 225, 0.4);
}

.rank-bronze {
  background: rgba(217, 119, 6, 0.22);
  color: #fb923c;
  border: 1px solid rgba(217, 119, 6, 0.45);
}

.rank-default {
  background: rgba(255, 255, 255, 0.07);
  color: #cbd5e1;
}

.rank-zero {
  background: rgba(255, 255, 255, 0.04);
  color: #6b7280;
}

.mini-avatar-wrap {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.1);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #9ca3af;
  flex-shrink: 0;
}

.mini-avatar-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.entry-name {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.84rem;
  font-weight: 600;
  color: #f3f4f6;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.me-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(16, 185, 129, 0.22);
  color: #34d399;
  font-size: 0.68rem;
  font-weight: 700;
  flex-shrink: 0;
}

.entry-score {
  font-size: 0.78rem;
  font-weight: 700;
  color: #38bdf8;
  white-space: nowrap;
  flex-shrink: 0;
}

.entry-score.unique-score {
  color: #4ade80;
}

.row-chevron {
  color: #6b7280;
  flex-shrink: 0;
  transform: rotate(-90deg);
  transition: transform 0.18s ease, color 0.15s ease;
}

.row-chevron.expanded {
  transform: rotate(0deg);
  color: #e5e7eb;
}

.entry-details-list {
  list-style: none;
  margin: 0;
  padding: 6px 10px 8px 38px;
  background: rgba(15, 23, 42, 0.45);
  border: 1px solid rgba(255, 255, 255, 0.05);
  border-top: none;
  border-radius: 0 0 10px 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.entry-detail-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 0.76rem;
  color: #d1d5db;
  padding: 2px 0;
}

.detail-name {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.detail-meta {
  font-size: 0.7rem;
  color: #9ca3af;
  white-space: nowrap;
  flex-shrink: 0;
}

.detail-count-badge {
  font-size: 0.68rem;
  font-weight: 700;
  color: #4ade80;
  background: rgba(74, 222, 128, 0.14);
  padding: 1px 6px;
  border-radius: 999px;
  flex-shrink: 0;
}

.leaderboard-footnote {
  margin: 0;
  font-size: 0.72rem;
  color: #9ca3af;
  line-height: 1.4;
}

.leaderboard-empty {
  margin: 0;
  padding: 6px 2px;
  font-size: 0.78rem;
  color: #9ca3af;
}
</style>
