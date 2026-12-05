<script setup lang="ts">
// 学习页：本子的目录。
//
// 设计思路：不是「功能列表」，是这本本子的几章。
// 每一章都写着「你在这一章攒下了什么」，而不是「点这里开始」。

import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useApp } from '../stores/app'
import { api } from '../lib/api'

const router = useRouter()
const app = useApp()

const words = ref({ total: 0, due: 0, known: 0, addedToday: 0 })
const cards = ref({ total: 0, due: 0, learned: 0 })
const today = ref<any>(null)
const days = ref<any[]>([])
const shadowRecent = ref<any[]>([])
const loading = ref(true)

onMounted(async () => {
  try {
    const [s, sh] = await Promise.all([api.stats(), api.shadow()])
    words.value = s.words
    cards.value = s.cards
    today.value = s.today
    days.value = s.days
    shadowRecent.value = sh.recent || []
  } catch {
    /* 未登录或网络问题 */
  }
  loading.value = false
})

const chapters = [
  {
    no: '一',
    to: '/scenario',
    title: '情景角色扮演',
    desc: '她演面试官、店员、房东。你去办一件真事，也能自己加一个新身份。',
    meta: () => '内置 40+ 场景',
  },
  {
    no: '二',
    to: '/words?add=1',
    title: '快速加词',
    desc: '手动收一个词，一步到位。完整的本子在左侧「单词本」里。',
    meta: () => (words.value.due ? `${words.value.due} 个该复习` : `${words.value.total} 个`),
  },
  {
    no: '三',
    to: '/listening',
    title: '听力短句库',
    desc: '一句一句听，听不清就拆开再听。',
    meta: () => '按难度挑一段',
  },
  {
    no: '四',
    to: '/dictation',
    title: '听写练习',
    desc: '听发音、看释义，把词一个字一个字敲出来。',
    meta: () => (words.value.total ? '10 题' : '先去攒词'),
  },
  {
    no: '五',
    to: '/shadow?mode=sentence',
    title: '短句影子跟读',
    desc: '她念一句，你念一遍。句子短，适合开口入门。',
    meta: () => (shadowRecent.value.length ? `练过 ${shadowRecent.value.length} 句` : '点进去就能开始'),
  },
  {
    no: '六',
    to: '/cards',
    title: '常用口语句型',
    desc: '当场没打断你，回头改成更自然的说法，攒成句型卡。',
    meta: () => (cards.value.due ? `${cards.value.due} 张该看` : `${cards.value.total} 张`),
  },
  {
    no: '七',
    to: '/vocab',
    title: '词汇量测试',
    desc: '五分钟，量一下你现在大概在哪个位置。',
    meta: () => '测一次',
  },
  {
    no: '八',
    to: '/friends',
    title: '一起学习',
    desc: '和熟人比本周的开口时长、对话轮数、新词和连续天数，只比数据不看聊天。',
    meta: () => '加个好友一起练',
  },
]

function fmtMin(s: number) {
  return Math.max(0, Math.round((s / 60) * 10) / 10)
}

const maxTurns = () => Math.max(1, ...days.value.map((d: any) => d.turns || 0))
</script>

<template>
  <div class="flex-1 flex flex-col overflow-y-auto no-scrollbar">
    <div class="w-full px-5 md:px-8 pb-28 md:pb-12">
      <!-- 页眉：像本子的扉页 -->
      <header class="pt-7 pb-6">
        <div class="flex items-baseline justify-between">
          <h1 class="text-[32px] leading-none">这几页</h1>
          <span class="text-[12px] tracking-[0.16em] text-faint uppercase">contents</span>
        </div>
        <p class="text-[14px] text-soft mt-2.5 leading-relaxed">
          没有课程表。你翻到哪页就在哪页待着。
        </p>
      </header>

      <!-- 今天：一行小字，不铺统计卡 -->
      <div class="flex flex-wrap items-center gap-4 pb-5 text-[13px] text-soft">
        <span>
          今天开口
          <b class="text-ink tnum mx-0.5">{{ fmtMin(today?.speak_seconds || 0) }}</b>
          分钟
        </span>
        <span class="text-faint/35">·</span>
        <span>
          新词
          <b class="text-ink tnum mx-0.5">{{ today?.words_new || 0 }}</b>
        </span>
        <span class="text-faint/35">·</span>
        <span>
          跟读
          <b class="text-ink tnum mx-0.5">{{ today?.shadow_count || 0 }}</b>
          句
        </span>
      </div>

      <div class="rule-dashed mb-1"></div>

      <!-- 目录：8 个功能块，CSS Grid 卡片（不是列表） -->
      <nav class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        <button
          v-for="c in chapters"
          :key="c.to"
          @click="router.push(c.to)"
          class="group sheet text-left p-5 flex flex-col min-h-[166px]"
        >
          <div class="flex items-start justify-between">
            <span class="hand text-[14px] text-accent pt-0.5">{{ c.no }}</span>
            <span class="text-faint/70 text-[15px] shrink-0 group-hover:translate-x-0.5 transition-transform">→</span>
          </div>
          <div class="mt-3 flex-1">
            <span class="text-[18px] font-black text-ink group-hover:text-accent transition-colors">{{ c.title }}</span>
            <p class="text-[14px] text-soft mt-2 leading-relaxed">{{ c.desc }}</p>
          </div>
          <div class="mt-3 text-[12px] font-bold tracking-wide text-accent/85">{{ c.meta() }}</div>
        </button>
      </nav>

      <!-- 最近 14 天：像在页脚画的小竖线 -->
      <section v-if="days.length" class="mt-8">
        <div class="flex items-baseline justify-between mb-3">
          <span class="text-[12px] tracking-[0.14em] text-faint uppercase">这两周</span>
          <button @click="router.push('/stats')" class="text-[12px] text-soft hover:text-accent transition-colors">
            全部 →
          </button>
        </div>
        <div class="flex items-end gap-[3px] h-12">
          <div v-for="d in days" :key="d.day" class="flex-1 flex flex-col justify-end">
            <div
              class="w-full rounded-[1px] transition-all"
              :style="{
                height: Math.max(2, Math.min(44, ((d.turns || 0) / maxTurns()) * 44)) + 'px',
                background: d.turns ? 'var(--ink)' : 'var(--line)',
                opacity: d.turns ? 0.8 : 0.5,
              }"
            ></div>
          </div>
        </div>
        <div class="flex justify-between mt-2 text-[11px] text-faint/85">
          <span>14 天前</span>
          <span>今天</span>
        </div>
      </section>

      <!-- 底部：一句她的话 -->
      <p class="hand text-[13.5px] text-faint/90 mt-10 leading-relaxed">
        {{ app.companion?.name || 'Nova' }} 说：别一次翻完。翻一页算一页。
      </p>
    </div>
  </div>
</template>
