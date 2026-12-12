<script setup lang="ts">
import { ref } from 'vue'
import {
  CloudOff,
  RefreshCw,
  ChevronDown,
  Trash2,
  AlertTriangle,
  Image as ImageIcon,
  LogIn,
} from '@lucide/vue'
import { usePendingCheckins } from '@/composables/usePendingCheckins'
import { useAuth } from '@/composables/useAuth'

const {
  pending,
  pendingCount,
  hasPending,
  isSyncing,
  requiresRelogin,
  syncNow,
  remove,
  retry,
} = usePendingCheckins()

const { user, login } = useAuth()
const isExpanded = ref(false)

function formatTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('nb-NO', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

async function handleSyncClick() {
  if (requiresRelogin.value) {
    await login()
    return
  }
  await syncNow(true)
}

async function handleRemove(localId: string, turpostName: string) {
  if (!confirm(`Vil du slette den ventende innsjekkingen på ${turpostName}?`)) return
  await remove(localId, user.value?.userId)
}
</script>

<template>
  <aside
    v-if="hasPending"
    class="pending-banner-wrap"
    aria-label="Ventende innsjekkinger"
  >
    <div class="pending-banner" :class="{ 'needs-auth': requiresRelogin }">
      <div class="banner-main-row">
        <div class="banner-info">
          <AlertTriangle v-if="requiresRelogin" :size="16" class="banner-icon warn" aria-hidden="true" />
          <CloudOff v-else :size="16" class="banner-icon" aria-hidden="true" />
          <span class="banner-text">
            <template v-if="requiresRelogin">
              Logg inn på nytt for å sende {{ pendingCount }}
              {{ pendingCount === 1 ? 'ventende innsjekking' : 'ventende innsjekkinger' }}
            </template>
            <template v-else-if="isSyncing">
              Sender {{ pendingCount }}
              {{ pendingCount === 1 ? 'ventende innsjekking' : 'ventende innsjekkinger' }}...
            </template>
            <template v-else>
              {{ pendingCount }}
              {{ pendingCount === 1 ? 'innsjekking venter på dekning' : 'innsjekkinger venter på dekning' }}
            </template>
          </span>
        </div>

        <div class="banner-actions">
          <button
            type="button"
            class="btn-banner-sync"
            :disabled="isSyncing"
            @click="handleSyncClick"
          >
            <LogIn v-if="requiresRelogin" :size="13" aria-hidden="true" />
            <RefreshCw v-else :size="13" :class="{ spin: isSyncing }" aria-hidden="true" />
            <span>{{ requiresRelogin ? 'Logg inn' : 'Send nå' }}</span>
          </button>

          <button
            type="button"
            class="btn-banner-toggle"
            :aria-expanded="isExpanded"
            :aria-label="isExpanded ? 'Skjul ventende innsjekkinger' : 'Vis ventende innsjekkinger'"
            @click="isExpanded = !isExpanded"
          >
            <span>{{ isExpanded ? 'Skjul' : 'Vis' }}</span>
            <ChevronDown
              :size="14"
              class="chevron"
              :class="{ rotated: isExpanded }"
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      <div v-if="isExpanded" class="pending-details">
        <ul role="list" class="pending-list">
          <li v-for="item in pending" :key="item.localId" class="pending-item">
            <div class="item-info">
              <div class="item-title-row">
                <span class="item-name">{{ item.turpostName }}</span>
                <span v-if="item.image" class="item-photo-badge" title="Inkluderer bilde">
                  <ImageIcon :size="11" aria-hidden="true" />
                </span>
                <span v-if="item.status === 'failed'" class="item-status-failed">
                  Feilet
                </span>
              </div>
              <span class="item-time">{{ formatTime(item.clientTimestamp) }}</span>
              <span v-if="item.lastError" class="item-error">{{ item.lastError }}</span>
            </div>

            <div class="item-actions">
              <button
                v-if="item.status === 'failed'"
                type="button"
                class="btn-item-retry"
                :disabled="isSyncing"
                title="Prøv å sende igjen"
                @click="retry(item.localId)"
              >
                <RefreshCw :size="12" aria-hidden="true" />
                <span>Prøv igjen</span>
              </button>

              <button
                type="button"
                class="btn-item-delete"
                :disabled="isSyncing"
                :aria-label="`Slett ventende innsjekking på ${item.turpostName}`"
                title="Slett ventende innsjekking"
                @click="handleRemove(item.localId, item.turpostName)"
              >
                <Trash2 :size="13" aria-hidden="true" />
              </button>
            </div>
          </li>
        </ul>

        <p class="pending-hint">
          Sendes automatisk når appen er åpen og du får mobildekning.
        </p>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.pending-banner-wrap {
  position: fixed;
  top: calc(62px + env(safe-area-inset-top, 0px));
  left: 50%;
  transform: translateX(-50%);
  width: min(500px, calc(100vw - 24px));
  z-index: 1200;
  pointer-events: auto;
}

.pending-banner {
  background: rgba(15, 23, 42, 0.94);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  border: 1px solid rgba(245, 158, 11, 0.45);
  border-radius: 12px;
  padding: 9px 12px;
  color: #f3f4f6;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.pending-banner.needs-auth {
  border-color: rgba(239, 68, 68, 0.55);
}

.banner-main-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.banner-info {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
}

.banner-icon {
  color: #fbbf24;
  flex-shrink: 0;
}

.banner-icon.warn {
  color: #f87171;
}

.banner-text {
  font-size: 0.8rem;
  font-weight: 600;
  line-height: 1.3;
}

.banner-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.btn-banner-sync,
.btn-banner-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: 8px;
  font-size: 0.74rem;
  font-weight: 600;
  cursor: pointer;
  border: 1px solid transparent;
  transition: background 0.15s ease;
}

.btn-banner-sync {
  background: rgba(245, 158, 11, 0.2);
  border-color: rgba(245, 158, 11, 0.4);
  color: #fde68a;
}

.btn-banner-sync:hover:not(:disabled) {
  background: rgba(245, 158, 11, 0.32);
}

.btn-banner-sync:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.btn-banner-toggle {
  background: rgba(255, 255, 255, 0.08);
  color: #d1d5db;
}

.btn-banner-toggle:hover {
  background: rgba(255, 255, 255, 0.15);
}

.chevron {
  transition: transform 0.18s ease;
}

.chevron.rotated {
  transform: rotate(180deg);
}

.pending-details {
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  padding-top: 8px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.pending-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 220px;
  overflow-y: auto;
}

.pending-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 9px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(255, 255, 255, 0.06);
}

.item-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.item-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.item-name {
  font-size: 0.8rem;
  font-weight: 600;
  color: #f3f4f6;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.item-photo-badge {
  color: #38bdf8;
  display: inline-flex;
  align-items: center;
}

.item-status-failed {
  font-size: 0.66rem;
  font-weight: 700;
  color: #f87171;
  background: rgba(239, 68, 68, 0.16);
  padding: 1px 6px;
  border-radius: 999px;
}

.item-time {
  font-size: 0.7rem;
  color: #9ca3af;
}

.item-error {
  font-size: 0.7rem;
  color: #fca5a5;
}

.item-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.btn-item-retry {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border-radius: 6px;
  border: 1px solid rgba(56, 189, 248, 0.35);
  background: rgba(56, 189, 248, 0.14);
  color: #7dd3fc;
  font-size: 0.7rem;
  font-weight: 600;
  cursor: pointer;
}

.btn-item-delete {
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

.btn-item-delete:hover:not(:disabled) {
  background: rgba(239, 68, 68, 0.24);
}

.pending-hint {
  margin: 0;
  font-size: 0.7rem;
  color: #9ca3af;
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
</style>
