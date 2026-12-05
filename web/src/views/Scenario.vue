<script setup lang="ts">
// 场景（简化版）：一张卡一场戏，点了直接进 Chat。
//
// 之前是左右两栏 + 选中 + 开始按钮。现在去掉右栏和选中状态——
// Nova 在 Chat 里会自己开场说目标和规则，不需要用户在这页先读完。

import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useApp } from '../stores/app'
import { api } from '../lib/api'
import PageParts from '../components/PageParts.vue'

const router = useRouter()
const app = useApp()

const loading = ref(true)
const scenarios = ref<any[]>([])
const starting = ref<string | null>(null)

onMounted(async () => {
  try {
    scenarios.value = await api.scenarios()
  } catch {
    /* noop */
  }
  loading.value = false
})

async function start(s: any) {
  if (starting.value) return
  starting.value = s.id
  try {
    await app.startSession(s.id)
    router.push('/chat')
  } finally {
    starting.value = null
  }
}

const levelZh = (l: string) =>
  l === 'beginner' ? '入门' : l === 'intermediate' ? '进阶' : '高阶'

const nextStops = [
  { to: '/cards', title: '句型卡', desc: '复盘会给你几句改写' },
  { to: '/words', title: '单词本', desc: '场景词进同一个本子' },
  { to: '/shadow?mode=paragraph', title: '段落跟读', desc: '把她演的那句念一遍' },
  { to: '/chat', title: '自由对话', desc: '不演了，说自己的事' },
]
</script>

<template>
  <div class="flex-1 flex flex-col overflow-y-auto no-scrollbar safe-t">
    <div class="w-full px-5 md:px-8 pb-24 md:pb-12">
      <header class="pt-6 md:pt-9 pb-4 flex items-start gap-3">
        <button
          @click="router.push('/today')"
          class="text-faint hover:text-ink text-lg leading-none transition-colors mt-0.5 md:hidden"
          aria-label="返回"
        >
          ←
        </button>
        <div class="flex-1 min-w-0">
          <h1 class="text-[19px] text-ink leading-tight">情景角色扮演</h1>
          <p class="text-[11.5px] text-soft mt-1">
            她演店员、面试官、房东。你去办一件真事。——练完才一起复盘，不会当场纠语法。
          </p>
        </div>
      </header>

      <div class="rule-dashed mb-5"></div>

      <div v-if="loading" class="py-20 text-center text-[12px] text-faint breathe">…</div>

      <!-- 场景卡片：一行一张，点了直接进 Chat -->
      <section v-else>
        <div class="flex items-baseline justify-between mb-3">
          <h2 class="text-[10px] tracking-[0.18em] text-faint uppercase">选一场</h2>
          <span class="text-[10.5px] text-faint">{{ scenarios.length }} 个</span>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            v-for="s in scenarios"
            :key="s.id"
            @click="start(s)"
            :disabled="!!starting"
            class="card-scene text-left group relative overflow-hidden"
          >
            <div class="flex items-start gap-3.5 p-4">
              <span class="text-[26px] leading-none shrink-0 pt-0.5">{{ s.emoji }}</span>
              <span class="min-w-0 flex-1">
                <span class="flex items-baseline gap-2 flex-wrap">
                  <span class="text-[14.5px] text-ink font-medium">{{ s.title }}</span>
                  <span class="prose-en text-[10.5px] text-faint">{{ s.titleEn }}</span>
                  <span
                    class="text-[9.5px] px-1.5 py-[1px] rounded-sm text-soft"
                    style="background: var(--line)"
                  >
                    {{ levelZh(s.level) }}
                  </span>
                </span>
                <span class="block text-[11.5px] text-soft mt-1.5 leading-relaxed">
                  {{ s.where }}
                </span>
              </span>
              <span
                class="shrink-0 text-[11px] text-faint/50 group-hover:text-accent transition"
              >
                {{ starting === s.id ? '…' : '开始' }}
              </span>
            </div>
          </button>
        </div>
      </section>

      <PageParts :items="nextStops" title="演完之后" hint="复盘才有用" />
    </div>
  </div>
</template>

<style scoped>
/* 场景卡片：赛璐璐风，比普通卡片多一点"按下去"的暗示 */
.card-scene {
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--page);
  transition: border-color 120ms, box-shadow 120ms, transform 120ms;
}
.card-scene:hover:not(:disabled) {
  border-color: var(--accent);
  box-shadow: 0 2px 0 rgba(0, 0, 0, 0.03);
}
.card-scene:active:not(:disabled) {
  transform: translateY(1px);
}
.card-scene:disabled {
  opacity: 0.6;
  cursor: default;
}
</style>
