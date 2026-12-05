<script setup lang="ts">
// 进度：像手画的一小段墨线，不发光。
defineProps<{ pct: number }>()
</script>

<template>
  <div class="h-[2px] w-full rounded-full overflow-hidden" style="background: var(--line)">
    <div
      class="h-full rounded-full transition-[width] duration-700 ease-out"
      style="background: var(--ink); opacity: 0.72"
      :style="{ width: Math.max(2, Math.min(100, pct)) + '%' }"
    />
  </div>
</template>
