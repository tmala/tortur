<script setup lang="ts">
import { ref, computed } from 'vue'
import { Mountain, X, CloudOff, RefreshCw, Trash2, Image as ImageIcon } from '@lucide/vue'
import type { FirebaseCheckinItem } from '@/composables/useAuth'
import { usePendingCheckins } from '@/composables/usePendingCheckins'
import EditCheckinModal from '../EditCheckinModal.vue'
import UserCheckinCard from './UserCheckinCard.vue'
import MonthGroupHeader from '../MonthGroupHeader.vue'
import { useMonthGroups } from '@/composables/useMonthGroups'
import LoadingSpinner from '@/components/common/LoadingSpinner.vue'
import ZoomableImage from '@/components/ZoomableImage.vue'

const props = withDefaults(
  defineProps<{
    checkins: FirebaseCheckinItem[]
    isLoading?: boolean
    currentUserId?: string
  }>(),
  {
    isLoading: false,
    currentUserId: undefined,
  },
)

const emit = defineEmits<{
  (e: 'view-turpost-on-map', checkin: FirebaseCheckinItem): void
  (e: 'view-track', checkin: FirebaseCheckinItem): void
  (e: 'checkin-updated'): void
  (e: 'checkin-deleted', checkinId: string): void
}>()

const editingCheckin = ref<FirebaseCheckinItem | null>(null)
const lightboxImage = ref<string | null>(null)
const expandedCheckinIds = ref<Set<string>>(new Set())

const {
  pending: pendingCheckins,
  isSyncing: isSyncingPending,
  syncNow: syncPendingNow,
  remove: removePending,
  retry: retryPending,
} = usePendingCheckins()

function formatPendingDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('nb-NO', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

async function handleDeletePending(localId: string, turpostName: string) {
  if (!confirm(`Vil du slette den ventende innsjekkingen på ${turpostName}?`)) return
  await removePending(localId, props.currentUserId)
}

const isExpanded = (id: string | number): boolean => {
  return expandedCheckinIds.value.has(String(id))
}

const toggleExpand = (id: string | number) => {
  const key = String(id)
  const next = new Set(expandedCheckinIds.value)
  if (next.has(key)) {
    next.delete(key)
  } else {
    next.add(key)
  }
  expandedCheckinIds.value = next
}

// Sortert kronologisk – nyeste innsjekking øverst, deduplisert
const sortedCheckins = computed(() => {
  const map = new Map<string, FirebaseCheckinItem>()
  for (const c of props.checkins) {
    const key = c.id || `${c.turpostId}_${c.timestamp}`
    const existing = map.get(key)
    if (!existing || (!existing.isPrivate && c.isPrivate)) {
      map.set(key, c)
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    const timeA = new Date(a.timestamp).getTime() || 0
    const timeB = new Date(b.timestamp).getTime() || 0
    return timeB - timeA
  })
})

const {
  monthGroups,
  isMonthExpanded,
  toggleMonth,
} = useMonthGroups(sortedCheckins, {
  getDate: (item) => item.timestamp,
})

function handleViewOnMap(item: FirebaseCheckinItem) {
  emit('view-turpost-on-map', item)
}

function handleViewTrack(item: FirebaseCheckinItem) {
  emit('view-track', item)
}

function handleCheckinEdited() {
  emit('checkin-updated')
  editingCheckin.value = null
}

function handleSocialUpdated() {
  emit('checkin-updated')
}

function handleCheckinDeleted(deletedId: string) {
  emit('checkin-deleted', deletedId)
  editingCheckin.value = null
}
</script>

<template>
  <div class="profile-checkins-tab">
    <!-- Seksjonstittel -->
    <div class="section-divider">
      <span class="section-title">Mine besøkte turposter (nyeste øverst)</span>
      <span class="section-count">{{ sortedCheckins.length }} registrert</span>
    </div>

    <!-- Scroll-område for innsjekkinger -->
    <div class="checkins-scroll-area">
      <!-- Ventende innsjekkinger (lagret lokalt uten dekning) -->
      <section
        v-if="pendingCheckins.length > 0"
        class="pending-checkins-section"
        aria-label="Ventende innsjekkinger"
      >
        <div class="pending-section-header">
          <div class="pending-section-title">
            <CloudOff :size="14" aria-hidden="true" />
            <span>Venter på dekning ({{ pendingCheckins.length }})</span>
          </div>
          <button
            type="button"
            class="btn-pending-sync-all"
            :disabled="isSyncingPending"
            @click="syncPendingNow(true)"
          >
            <RefreshCw :size="12" :class="{ spin: isSyncingPending }" aria-hidden="true" />
            <span>{{ isSyncingPending ? 'Sender...' : 'Send nå' }}</span>
          </button>
        </div>

        <ul role="list" class="pending-cards-list">
          <li v-for="item in pendingCheckins" :key="item.localId" class="pending-card">
            <div class="pending-card-main">
              <div class="pending-card-title-row">
                <span class="pending-card-name">{{ item.turpostName }}</span>
                <span v-if="item.image" class="pending-photo-tag" title="Bilde lagret lokalt">
                  <ImageIcon :size="11" aria-hidden="true" />
                  <span>Bilde</span>
                </span>
                <span
                  class="pending-status-pill"
                  :class="item.status === 'failed' ? 'status-failed' : 'status-waiting'"
                >
                  {{ item.status === 'failed' ? 'Feilet' : 'Venter på sending' }}
                </span>
              </div>
              <span class="pending-card-date">{{ formatPendingDate(item.clientTimestamp) }}</span>
              <p v-if="item.description" class="pending-card-desc">{{ item.description }}</p>
              <p v-if="item.lastError" class="pending-card-error">{{ item.lastError }}</p>
            </div>

            <div class="pending-card-actions">
              <button
                v-if="item.status === 'failed'"
                type="button"
                class="btn-pending-retry"
                :disabled="isSyncingPending"
                @click="retryPending(item.localId)"
              >
                Prøv igjen
              </button>
              <button
                type="button"
                class="btn-pending-delete"
                :disabled="isSyncingPending"
                :aria-label="`Slett ventende innsjekking på ${item.turpostName}`"
                title="Slett ventende innsjekking"
                @click="handleDeletePending(item.localId, item.turpostName)"
              >
                <Trash2 :size="13" aria-hidden="true" />
              </button>
            </div>
          </li>
        </ul>
      </section>

      <!-- Laster -->
      <LoadingSpinner
        v-if="isLoading"
        label="Henter dine innsjekkinger..."
      />

      <!-- Tom tilstand -->
      <div v-else-if="sortedCheckins.length === 0 && pendingCheckins.length === 0" class="empty-state">
        <div class="empty-icon-wrap">
          <Mountain :size="32" />
        </div>
        <h4>Ingen innsjekkinger enda</h4>
        <p>
          Trykk på en turpost i kartet og velg «Sjekk inn her» for å registrere din første tur!
        </p>
      </div>

      <!-- Innsjekkingsliste (månedsgruppert) -->
      <div v-else class="checkins-month-groups">
        <div
          v-for="group in monthGroups"
          :key="group.key"
          class="month-group"
        >
          <MonthGroupHeader
            :label="group.label"
            :count="group.items.length"
            :is-expanded="isMonthExpanded(group.key)"
            accent-color="#38bdf8"
            @toggle="toggleMonth(group.key)"
          />

          <div v-if="isMonthExpanded(group.key)" class="month-items-list checkin-cards-list">
            <UserCheckinCard
              v-for="(item, idx) in group.items"
              :key="item.id || `${group.key}-${idx}`"
              :item="item"
              :is-expanded="isExpanded(item.id || `${group.key}-${idx}`)"
              :current-user-id="props.currentUserId"
              @toggle-expand="toggleExpand(item.id || `${group.key}-${idx}`)"
              @view-on-map="handleViewOnMap"
              @view-track="handleViewTrack"
              @edit="editingCheckin = $event"
              @view-photo="lightboxImage = $event"
              @social-updated="handleSocialUpdated"
            />
          </div>
        </div>
      </div>
    </div>

    <!-- Redigeringsmodal for innsjekking -->
    <EditCheckinModal
      :is-open="!!editingCheckin"
      :checkin="editingCheckin"
      :turpost-name="editingCheckin?.turpostName"
      :is-private="editingCheckin?.isPrivate"
      @close="editingCheckin = null"
      @saved="handleCheckinEdited"
      @deleted="handleCheckinDeleted"
    />

    <!-- Lightbox for fullskjermvisning av turbilder -->
    <transition name="lightbox-fade">
      <div v-if="lightboxImage" class="lightbox-backdrop" @click="lightboxImage = null">
        <button
          class="btn-lightbox-close"
          @click.stop="lightboxImage = null"
          title="Lukk (Esc)"
          aria-label="Lukk bildevisning"
        >
          <X :size="24" />
        </button>
        <div class="lightbox-content" @click.stop>
          <ZoomableImage
            :src="lightboxImage"
            alt="Turbilde fullskjerm"
            fullscreen
          />
        </div>
        <button
          class="btn-lightbox-bottom-close"
          @click.stop="lightboxImage = null"
          title="Lukk bilde"
          aria-label="Lukk bildevisning"
        >
          <X :size="16" />
          <span>Lukk</span>
        </button>
      </div>
    </transition>
  </div>
</template>

<style scoped>
.profile-checkins-tab {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

/* Seksjonslinje */
.section-divider {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 16px 6px;
  font-size: 12px;
  flex-shrink: 0;
}

.section-title {
  color: #cbd5e1;
  font-weight: 600;
}

.section-count {
  color: #64748b;
  font-size: 11px;
}

/* Scroll-område */
.checkins-scroll-area {
  flex: 1;
  overflow-y: auto;
  padding: 6px 16px calc(24px + env(safe-area-inset-bottom, 0px));
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.loading-state,
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 40px 20px;
  text-align: center;
  color: #94a3b8;
}

.empty-icon-wrap {
  width: 60px;
  height: 60px;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.04);
  display: flex;
  align-items: center;
  justify-content: center;
  color: #64748b;
  margin-bottom: 12px;
}

.empty-state h4 {
  margin: 0 0 6px;
  font-size: 15px;
  color: #e2e8f0;
}

.empty-state p {
  margin: 0;
  font-size: 12px;
  max-width: 320px;
  line-height: 1.5;
}

.checkins-month-groups {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pending-checkins-section {
  margin-bottom: 14px;
  padding: 12px;
  border-radius: 12px;
  background: rgba(245, 158, 11, 0.08);
  border: 1px solid rgba(245, 158, 11, 0.3);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.pending-section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.pending-section-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.8rem;
  font-weight: 700;
  color: #fbbf24;
}

.btn-pending-sync-all {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 8px;
  border: 1px solid rgba(245, 158, 11, 0.4);
  background: rgba(245, 158, 11, 0.18);
  color: #fde68a;
  font-size: 0.72rem;
  font-weight: 600;
  cursor: pointer;
}

.btn-pending-sync-all:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.pending-cards-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pending-card {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 10px;
  background: rgba(15, 23, 42, 0.55);
  border: 1px solid rgba(255, 255, 255, 0.08);
}

.pending-card-main {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  flex: 1;
}

.pending-card-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.pending-card-name {
  font-size: 0.84rem;
  font-weight: 600;
  color: #f3f4f6;
}

.pending-photo-tag {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 0.68rem;
  color: #7dd3fc;
  background: rgba(56, 189, 248, 0.14);
  padding: 1px 6px;
  border-radius: 999px;
}

.pending-status-pill {
  font-size: 0.66rem;
  font-weight: 700;
  padding: 1px 7px;
  border-radius: 999px;
}

.pending-status-pill.status-waiting {
  color: #fde68a;
  background: rgba(245, 158, 11, 0.18);
}

.pending-status-pill.status-failed {
  color: #fca5a5;
  background: rgba(239, 68, 68, 0.18);
}

.pending-card-date {
  font-size: 0.7rem;
  color: #9ca3af;
}

.pending-card-desc {
  margin: 2px 0 0;
  font-size: 0.76rem;
  color: #d1d5db;
  line-height: 1.35;
}

.pending-card-error {
  margin: 2px 0 0;
  font-size: 0.72rem;
  color: #fca5a5;
}

.pending-card-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.btn-pending-retry {
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid rgba(56, 189, 248, 0.35);
  background: rgba(56, 189, 248, 0.14);
  color: #7dd3fc;
  font-size: 0.7rem;
  font-weight: 600;
  cursor: pointer;
}

.btn-pending-delete {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 6px;
  border: 1px solid rgba(239, 68, 68, 0.25);
  background: rgba(239, 68, 68, 0.12);
  color: #f87171;
  cursor: pointer;
}

.spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

.month-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.month-items-list {
  animation: expand-fade 0.2s ease-out;
}

@keyframes expand-fade {
  from {
    opacity: 0;
    transform: translateY(-4px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

.checkin-cards-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

/* Lightbox */
.lightbox-backdrop {
  position: fixed;
  inset: 0;
  z-index: 10001;
  background: rgba(0, 0, 0, 0.94);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: calc(max(16px, env(safe-area-inset-top, 0px)) + 64px) 16px
    calc(max(16px, env(safe-area-inset-bottom, 0px)) + 64px);
  box-sizing: border-box;
  touch-action: manipulation;
  cursor: pointer;
}

.lightbox-content {
  display: flex;
  align-items: center;
  justify-content: center;
  max-width: 100%;
  max-height: 100%;
}

.lightbox-img {
  max-width: 95vw;
  max-height: calc(
    100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 150px
  );
  object-fit: contain;
  border-radius: 12px;
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.85);
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
}

.btn-lightbox-close {
  position: absolute;
  top: calc(max(16px, env(safe-area-inset-top, 0px)) + 12px);
  right: calc(max(16px, env(safe-area-inset-right, 0px)) + 12px);
  z-index: 20;
  background: rgba(15, 23, 42, 0.85);
  border: 1px solid rgba(255, 255, 255, 0.15);
  color: #ffffff;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.15s ease;
}

.btn-lightbox-close:hover {
  background: rgba(30, 41, 59, 0.95);
  transform: scale(1.05);
}

.btn-lightbox-bottom-close {
  position: absolute;
  bottom: calc(max(16px, env(safe-area-inset-bottom, 0px)) + 16px);
  background: rgba(15, 23, 42, 0.85);
  border: 1px solid rgba(255, 255, 255, 0.15);
  color: #ffffff;
  padding: 8px 18px;
  border-radius: 20px;
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s ease;
}

.btn-lightbox-bottom-close:hover {
  background: rgba(30, 41, 59, 0.95);
  transform: scale(1.03);
}

.lightbox-fade-enter-active,
.lightbox-fade-leave-active {
  transition: opacity 0.2s ease;
}

.lightbox-fade-enter-from,
.lightbox-fade-leave-to {
  opacity: 0;
}

@media (max-width: 480px) {
  .section-divider {
    padding: 8px 14px 4px;
  }

  .checkins-scroll-area {
    padding: 4px 12px calc(20px + env(safe-area-inset-bottom, 0px));
  }
}
</style>
