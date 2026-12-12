<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import { RouterView } from 'vue-router'
import PendingCheckinsBanner from '@/components/PendingCheckinsBanner.vue'
import { usePendingCheckins } from '@/composables/usePendingCheckins'

const { startSync } = usePendingCheckins()
let stopSync: (() => void) | null = null

onMounted(() => {
  stopSync = startSync()
})

onUnmounted(() => {
  if (stopSync) {
    stopSync()
    stopSync = null
  }
})
</script>

<template>
  <PendingCheckinsBanner />
  <RouterView />
</template>

<style>
/* Global app styles if any */
</style>
