<script setup lang="ts">
// 学习复盘：不做排行榜，不给分数。只是让你看见自己在往前走。
//
// 版式：桌面两栏。左边是时间（柱状 + 关系），右边是「攒下了什么」。
// 原来是一列卡片竖着排，桌面上会只剩中间一条 —— 那是「空」的来源。

import { ref, onMounted, computed } from 'vue'
import { useRouter } from 'vue-router'
import { useApp } from '../stores/app'
import { api } from '../lib/api'

const router = useRouter()
const app = useApp()
const loading = ref(true)
const data = ref<any>(null)

onMounted(async () => {
  try {
    data.value = await api.stats()
  } catch {
    /* noop */
  }
  loading.value = false
})

const maxTurns = computed(() => Math.max(1, ...(data.value?.days || []).map((d: any) => d.turns || 0)))
const totalMin = computed(
  () => Math.round((data.value?.days || []).reduce((a: number, d: any) => a + (d.minutes || 0), 0) * 10) / 10
)
const activeDays = computed(() => (data.value?.days || []).filter((d: any) => d.turns > 0).length)
const totalTurns = computed(() => (data.value?.days || []).reduce((a: number, d: any) => a + (d.turns || 0), 0))
const totalWords = computed(() => (data.value?.days || []).reduce((a: number, d: any) => a + (d.words || 0), 0))
const totalShadow = computed(() => (data.value?.days || []).reduce((a: number, d: any) => a + (d.shadow || 0), 0))

const level = computed(() => data.value?.relation?.level)
const toNext = computed(() => {
  const l = level.value
  if (!l?.next) return 0
  return Math.max(0, l.next.min - (data.value?.relation?.xp || 0))
})

/** 最有劲的一天：给一个具体的参照，而不是一串数字 */
const bestDay = computed(() => {
  const days = data.value?.days || []
  if (!days.length) return null
  return days.reduce((a: any, b: any) => ((b.turns || 0) > (a.turns || 0) ? b : a), days[0])
})

function weekday(day: string) {
  const w = '日一二三四五六'
  return w[new Date(day + 'T00:00:00').getDay()]
}
</script>

<template>
  <div class="flex-1 flex flex-col overflow-y-auto no-scrollbar safe-t">
    <div class="w-full px-5 md:px-8 pb-24 md:pb-12">
      <header class="pt-6 md:pt-9 pb-5">
        <h1 class="text-[19px] md:text-[22px] text-ink leading-tight">学习复盘</h1>
        <p class="text-[11.5px] text-soft mt-1.5">
          不打卡，不排名。只是让你看见自己在往前走。
        </p>
      </header>

      <div class="rule-dashed mb-6"></div>

      <div v-if="loading" class="py-20 text-center text-[12px] text-faint breathe">…</div>

      <template v-else-if="data">
        <div class="grid md:grid-cols-[1.1fr_0.9fr] gap-8 md:gap-10 items-start">
          <!-- 左：时间 -->
          <section>
            <!-- 关系 -->
            <div class="sheet p-5">
              <div class="flex items-baseline justify-between mb-3">
                <span class="text-[10px] tracking-[0.18em] text-faint uppercase">
                  你和 {{ app.companion?.name || 'Nova' }}
                </span>
                <span class="text-[11px] px-2 py-0.5 rounded-md annot" style="background: rgba(168,68,44,.08)">
                  {{ level?.name }}
                </span>
              </div>

              <div class="flex items-baseline gap-1.5">
                <span class="text-[26px] tnum text-ink leading-none">{{ data.relation.xp }}</span>
                <span class="text-[11px] text-faint">点关系值</span>
              </div>

              <div class="mt-3 h-[4px] rounded-full overflow-hidden" style="background: var(--line)">
                <div
                  class="h-full rounded-full transition-[width] duration-700"
                  style="background: var(--accent)"
                  :style="{ width: app.xpPct + '%' }"
                ></div>
              </div>

              <div class="flex items-center justify-between mt-2.5 text-[10.5px] text-faint">
                <span>连续 {{ data.relation.streak || 0 }} 天</span>
                <span v-if="level?.next" class="tnum">还差 {{ toNext }} 到「{{ level.next.name }}」</span>
                <span v-else class="annot">已经到顶了</span>
              </div>
            </div>

            <!-- 14 天柱状 -->
            <div class="mt-4">
              <div class="flex items-baseline justify-between mb-3">
                <span class="text-[10px] tracking-[0.18em] text-faint uppercase">每天说了几轮</span>
                <span class="text-[10.5px] text-faint tnum">最高 {{ maxTurns }}</span>
              </div>

              <div class="flex items-end gap-[3px] h-28">
                <div
                  v-for="d in data.days"
                  :key="d.day"
                  class="flex-1 flex flex-col justify-end items-center group relative"
                >
                  <span class="absolute -top-4 text-[8.5px] text-faint opacity-0 group-hover:opacity-100 transition-opacity tnum">
                    {{ d.turns || '' }}
                  </span>
                  <div
                    class="w-full rounded-[1px] transition-all"
                    :style="{
                      height: Math.max(2, ((d.turns || 0) / maxTurns) * 104) + 'px',
                      background: d.turns ? 'var(--ink)' : 'var(--line)',
                      opacity: d.turns ? 0.78 : 0.5,
                    }"
                  ></div>
                  <span class="text-[8.5px] text-faint/70 mt-1.5 tnum">{{ weekday(d.day) }}</span>
                </div>
              </div>

              <div class="flex justify-between mt-1 text-[9.5px] text-faint/60">
                <span>{{ data.days[0]?.day.slice(5) }}</span>
                <span>今天</span>
              </div>
            </div>

            <!-- 一句人话 -->
            <p v-if="bestDay && bestDay.turns" class="hand text-[11.5px] text-faint/80 mt-5 leading-relaxed">
              说得最多的是 {{ bestDay.day.slice(5) }}，{{ bestDay.turns }} 轮。
              这 14 天里有 {{ activeDays }} 天你开口了。
            </p>
            <p v-else class="text-[12px] text-soft mt-5 leading-relaxed">
              这两周还没什么记录。开口一次，这里就有东西了。
            </p>
            <button
              v-if="!bestDay || !bestDay.turns"
              @click="router.push('/chat')"
              class="btn-line px-4 h-9 text-[12px] mt-3"
            >
              去自由对话开口
            </button>
          </section>

          <!-- 右：攒下的东西 -->
          <aside class="space-y-3">
            <div class="grid grid-cols-3 gap-2">
              <div class="sheet px-2 py-3 text-center">
                <div class="text-[16px] tnum text-ink leading-none">{{ totalMin }}</div>
                <div class="text-[9.5px] text-faint mt-1.5">分钟</div>
              </div>
              <div class="sheet px-2 py-3 text-center">
                <div class="text-[16px] tnum text-ink leading-none">{{ totalTurns }}</div>
                <div class="text-[9.5px] text-faint mt-1.5">轮</div>
              </div>
              <div class="sheet px-2 py-3 text-center">
                <div class="text-[16px] tnum text-ink leading-none">{{ totalShadow }}</div>
                <div class="text-[9.5px] text-faint mt-1.5">句跟读</div>
              </div>
            </div>

            <button
              @click="router.push('/words')"
              class="sheet w-full p-4 text-left hover:border-rule transition-colors"
            >
              <div class="flex items-baseline justify-between">
                <span class="text-[13px] text-ink">单词本</span>
                <span class="text-[10.5px] text-faint">→</span>
              </div>
              <p class="text-[10.5px] text-faint mt-1">
                待复习 {{ data.words.due }} · 记牢 {{ data.words.known }}
              </p>
              <div class="mt-2 h-[3px] rounded-full overflow-hidden" style="background: var(--line)">
                <div
                  class="h-full rounded-full"
                  style="background: var(--moss)"
                  :style="{ width: (data.words.total ? (data.words.known / data.words.total) * 100 : 0) + '%' }"
                ></div>
              </div>
              <p class="text-[10px] text-faint/70 mt-1.5 tnum">
                共 {{ data.words.total }} 个，今天新收 {{ data.words.addedToday }}
              </p>
            </button>

            <button
              @click="router.push('/cards')"
              class="sheet w-full p-4 text-left hover:border-rule transition-colors"
            >
              <div class="flex items-baseline justify-between">
                <span class="text-[13px] text-ink">句型卡</span>
                <span class="text-[10.5px] text-faint">→</span>
              </div>
              <p class="text-[10.5px] text-faint mt-1">到期 {{ data.cards.due }} · 记牢 {{ data.cards.learned }}</p>
              <div class="mt-2 h-[3px] rounded-full overflow-hidden" style="background: var(--line)">
                <div
                  class="h-full rounded-full"
                  style="background: var(--accent)"
                  :style="{ width: (data.cards.total ? (data.cards.learned / data.cards.total) * 100 : 0) + '%' }"
                ></div>
              </div>
              <p class="text-[10px] text-faint/70 mt-1.5 tnum">共 {{ data.cards.total }} 张</p>
            </button>

            <div class="slip p-4">
              <p class="text-[10px] tracking-[0.16em] text-faint uppercase mb-1.5">今天</p>
              <p class="text-[11.5px] text-soft leading-relaxed">
                开口 <b class="text-ink tnum font-normal">{{ Math.round(((data.today.speak_seconds || 0) / 60) * 10) / 10 }}</b> 分钟 ·
                说 <b class="text-ink tnum font-normal">{{ data.today.turns || 0 }}</b> 轮 ·
                新词 <b class="text-ink tnum font-normal">{{ data.today.words_new || 0 }}</b> 个
              </p>
              <p v-if="!data.today.turns" class="text-[11px] text-faint mt-2 leading-relaxed">
                今天还没开口。不用赶，等你有话想说。
              </p>
            </div>

            <button @click="router.push('/today')" class="btn-line w-full h-9 text-[11.5px]">
              回到今天
            </button>
          </aside>
        </div>
      </template>
    </div>
  </div>
</template>
