<script setup lang="ts">
// 底栏：像本子的三个书签页签，不用 emoji 图标。
// 桌面（md 以上）由 AppShell 的左栏负责导航，这里隐藏。
import { useRoute, useRouter } from 'vue-router'
import { useApp } from '../stores/app'

const route = useRoute()
const router = useRouter()
const app = useApp()

const tabs = [
  { path: '/today', label: '今日学习' },
  { path: '/chat', label: '自由对话' },
  { path: '/plan', label: '学习计划' },
  { path: '/learn', label: '功能总览' },
  { path: '/stats', label: '学习复盘' },
]

function isActive(p: string) {
  if (p === '/learn')
    return [
      '/learn',
      '/words',
      '/dictation',
      '/shadow',
      '/cards',
      '/listening',
      '/vocab',
      '/scenario',
      '/memory',
      '/settings',
    ].includes(route.path)
  if (p === '/chat') return ['/chat', '/call'].includes(route.path)
  if (p === '/plan') return route.path === '/plan'
  return route.path === p
}
</script>

<template>
  <nav class="shrink-0 bar-paper border-t safe-b md:hidden">
    <div class="flex w-full max-w-md mx-auto">
      <button
        v-for="t in tabs"
        :key="t.path"
        @click="router.push(t.path)"
        class="flex-1 min-h-[56px] flex flex-col items-center justify-center gap-1 py-2 transition-colors relative"
        :class="isActive(t.path) ? 'text-ink' : 'text-faint hover:text-soft'"
      >
        <span
          v-if="isActive(t.path)"
          class="absolute top-0 w-9 h-[2px]"
          style="background: var(--ink)"
        ></span>
        <span class="text-[13px] leading-none">{{ t.label }}</span>
        <span
          v-if="t.path === '/learn' && app.cards.due"
          class="text-[8.5px] leading-none tnum text-accent"
        >{{ app.cards.due }}</span>
      </button>
    </div>
  </nav>
</template>
