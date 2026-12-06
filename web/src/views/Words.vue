<script setup lang="ts">
// 单词本：词是从你说过的话里长出来的，不是背别人的词表。
//
// 版式：桌面两栏——左边复习/全部，右边常驻「这本子现在的样子」：
// 待复习几个、哪几个快到日子了、今天新收了什么。
// 这样即使一张词都没有，右边也不是空的。

import { ref, onMounted, computed } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useApp } from '../stores/app'
import { api } from '../lib/api'
import { speakWord, stopSpeaking } from '../lib/speech'
import PageParts from '../components/PageParts.vue'

const router = useRouter()
const route = useRoute()
const app = useApp()

const loading = ref(true)
const due = ref<any[]>([])
const all = ref<any[]>([])
const stats = ref({ total: 0, due: 0, known: 0, addedToday: 0 })
// 你这个目标下「该会的词」学到哪了（后端按 profile.goals 算好）
const domain = ref<any>(null)
// 这些词分别在几种场合用过：一种算碰过，三种以上才算真会
const contexts = ref<any>(null)
const idx = ref(0)
const flipped = ref(false)
const adding = ref(false)
const form = ref({ word: '', meaning: '' })
const tab = ref<'review' | 'all'>('review')
const q = ref('')

const current = computed(() => due.value[idx.value] || null)
const done = computed(() => idx.value >= due.value.length)
const pct = computed(() => (due.value.length ? (idx.value / due.value.length) * 100 : 0))

const filtered = computed(() => {
  const s = q.value.trim().toLowerCase()
  if (!s) return all.value
  return all.value.filter(
    (w: any) =>
      String(w.word).toLowerCase().includes(s) ||
      String(w.meaning || '').toLowerCase().includes(s)
  )
})

/** 快到日子的：不一定是今天到期，让人看见「再过两天有 5 个」 */
const upcoming = computed(() => {
  const now = Date.now()
  const DAY = 86400000
  const in3 = all.value.filter((w: any) => w.due_at > now && w.due_at <= now + 3 * DAY)
  return in3.slice(0, 5)
})

/** 三档语境：只在一种场合碰过 / 换过场合 / 三种以上都用过 */
const contextBars = computed(() => {
  const c = contexts.value
  if (!c) return []
  return [
    { key: 'one', label: '只在一个场合用过', n: c.one || 0, color: 'var(--faint)' },
    { key: 'two', label: '换过两个场合', n: c.two || 0, color: 'var(--accent)' },
    { key: 'three', label: '三个以上都能用', n: c.three || 0, color: 'var(--moss)' },
  ]
})

// 首页「快速加词」会带着 ?add=1 进来，直接展开加词框
onMounted(() => {
  if (route.query.add === '1') adding.value = true
  load()
})

async function load() {
  loading.value = true
  try {
    const r = await api.words()
    due.value = r.due || []
    all.value = r.all || []
    stats.value = r.stats
    domain.value = r.domain || null
    contexts.value = r.contexts || null
  } catch {
    /* 忽略 */
  }
  idx.value = 0
  flipped.value = false
  loading.value = false
}

function hear(text: string) {
  if (!text) return
  speakWord(text, { ttsFetch: api.ttsWord, force: true })
}

async function grade(g: number) {
  if (!current.value) return
  stopSpeaking()
  const r = await api.reviewWord(current.value.id, g)
  if (r?.stats) stats.value = r.stats
  // 记得 = 对，不记得 = 错，她看得到
  window.dispatchEvent(new CustomEvent('echo:pet-say', { detail: g >= 3 ? 'right' : 'wrong' }))
  flipped.value = false
  idx.value++
  if (idx.value >= due.value.length) {
    const res = await api.words()
    stats.value = res.stats
    all.value = res.all || []
  }
}

async function add() {
  if (!form.value.word.trim()) return
  await api.addWord(form.value)
  form.value = { word: '', meaning: '' }
  adding.value = false
  await load()
}

async function remove(id: string) {
  await api.deleteWord(id)
  await load()
}

function dueText(w: any) {
  const d = Math.round((w.due_at - Date.now()) / 86400000)
  if (d <= 0) return '到期'
  if (d === 1) return '明天'
  return `${d} 天后`
}

/** 空状态下说明词是怎么来的 */
const howTo = [
  { t: '说一件事', d: '聊你真正在意的事，别念课本句子。' },
  { t: '她替你挑词', d: '说得不基础、但值得记的词，会被留下。' },
  { t: '带着原句回来', d: '复习时能看到你当时是怎么用它说出来的。' },
]

/** 空状态下最快攒到词的几个场景 */
const quickScenes = [
  { id: 'interview', title: '工作面试', emoji: '💼' },
  { id: 'cafe', title: '点咖啡', emoji: '☕' },
  { id: 'rent', title: '租房看房', emoji: '🏠' },
]

async function pickScene(id: string) {
  router.push({ path: '/scenario', query: { pick: id } })
}

const nextStops = [
  { to: '/dictation', title: '单词拼写', desc: '听发音把词敲出来' },
  { to: '/cards', title: '句型卡', desc: '把句子说得更自然' },
  { to: '/shadow?mode=sentence', title: '短句影子跟读', desc: '把这些词念出声音' },
  { to: '/chat', title: '回去说话', desc: '用掉才记得住' },
]
</script>

<template>
  <div class="flex-1 flex flex-col overflow-y-auto no-scrollbar safe-t">
    <div class="w-full px-5 md:px-8 pb-24 md:pb-12">
      <header class="pt-6 md:pt-9 pb-5 flex items-start gap-3">
        <button
          @click="router.push('/today')"
          class="text-faint hover:text-ink text-lg leading-none transition-colors mt-0.5 md:hidden"
          aria-label="返回"
        >
          ←
        </button>
        <div class="flex-1 min-w-0">
          <h1 class="text-[19px] text-ink leading-tight">单词本</h1>
          <p class="text-[11.5px] text-soft mt-1">完整的生词本都在这里，从你说过的话里挑出来，带原句。</p>
        </div>
        <button @click="adding = !adding" class="shrink-0 text-[11.5px] px-3 h-8 rounded-lg btn-line">
          {{ adding ? '取消' : '+ 加一个' }}
        </button>
      </header>

      <div v-if="adding" class="sheet p-4 mb-5 max-w-lg space-y-2.5">
        <input
          v-model="form.word"
          placeholder="单词，比如 colleague"
          class="w-full h-10 px-3 rounded-lg outline-none text-[13.5px] prose-en"
        />
        <input
          v-model="form.meaning"
          placeholder="中文意思（可留空）"
          class="w-full h-10 px-3 rounded-lg outline-none text-[13.5px]"
        />
        <button @click="add" class="btn-ink w-full h-9 text-[12.5px]">收进来</button>
      </div>

      <div class="rule-dashed mb-5"></div>

      <div v-if="loading" class="py-20 text-center text-[12px] text-faint breathe">…</div>

      <!-- 一个词都没有：给一条清楚的路，不留空白 -->
      <div v-else-if="!stats.total" class="grid md:grid-cols-[1fr_320px] gap-8 md:gap-10 items-start">
        <div>
          <p class="text-[15px] text-ink">单词本还是空的。</p>
          <p class="text-[12.5px] text-soft mt-2 leading-relaxed max-w-md">
            这里不提供别人的词表。你跟她聊天时说到「值得记但不太基础」的词，
            会被自动挑进来，带着当时那句话。
          </p>

          <div class="flex gap-2.5 mt-4">
            <button @click="router.push('/chat')" class="btn-ink px-4 h-10 text-[12.5px]">去聊几句</button>
            <button @click="adding = true" class="btn-line px-4 h-10 text-[12.5px]">自己加一个</button>
          </div>

          <!-- 怎么攒词：一条具体的路，不是一句「去聊天」 -->
          <div class="mt-8">
            <p class="text-[10px] tracking-[0.18em] text-faint uppercase mb-3">词是这么来的</p>
            <ol class="space-y-3">
              <li v-for="(s, i) in howTo" :key="i" class="flex gap-3">
                <span class="hand text-[11px] text-faint shrink-0 pt-0.5 w-4">{{ '一二三'[i] }}</span>
                <span class="text-[12px] text-soft leading-relaxed">
                  <b class="text-ink font-normal">{{ s.t }}</b>
                  <span class="block mt-0.5">{{ s.d }}</span>
                </span>
              </li>
            </ol>
          </div>
        </div>

        <!-- 最容易攒到词的几个场景 -->
        <aside class="space-y-3">
          <!-- 空本子时更要让他看见：你这个目标下有多少词在等着 -->
          <div v-if="domain" class="sheet p-4">
            <div class="flex items-baseline justify-between mb-2.5">
              <p class="text-[10px] tracking-[0.16em] text-faint uppercase">你这个目标</p>
              <button
                @click="router.push('/settings?tab=me')"
                class="text-[10px] text-faint hover:text-accent transition-colors"
              >改</button>
            </div>
            <div class="flex items-baseline gap-1.5">
              <span class="text-[20px] tnum" style="color: var(--accent)">{{ domain.learned }}</span>
              <span class="text-[12px] text-faint">/ {{ domain.total }} 个场景词</span>
            </div>
            <div class="mt-2 h-1 rounded-full overflow-hidden" style="background: var(--line)">
              <div
                class="h-full rounded-full transition-all"
                :style="{ width: Math.max(domain.percent, 2) + '%', background: 'var(--moss)' }"
              ></div>
            </div>
            <p class="text-[10.5px] text-faint mt-2 leading-relaxed">
              这些词只在对话里真用到才算进来，不硬背。
            </p>
            <button
              @click="router.push('/plan')"
              class="btn-line w-full mt-3 px-3 py-1.5 text-[11px]"
            >我替你排的方案 →</button>
            <div v-if="domain.remaining?.length" class="mt-3">
              <p class="text-[9.5px] text-faint mb-1.5">还没碰过的</p>
              <div class="flex flex-wrap gap-1">
                <span
                  v-for="d in domain.remaining.slice(0, 6)"
                  :key="d.w"
                  class="prose-en text-[10px] px-1.5 py-0.5 rounded border border-line/60 text-soft"
                >{{ d.w }}</span>
              </div>
            </div>
          </div>

          <!-- 词在不同场合用过几次：先讲清楚这张卡在说什么，再给数字 -->
          <div v-if="contexts && contexts.total > 0" class="sheet p-4">
            <p class="text-[13px] font-black text-ink leading-snug">这些词，你换过几个场合用</p>
            <p class="text-[10.5px] text-faint mt-1 leading-relaxed">
              同一个词在咖啡馆、面试、电话里都用过，才算真会。
            </p>

            <div class="space-y-2.5 mt-3.5">
              <div v-for="b in contextBars" :key="b.key">
                <div class="flex items-baseline justify-between mb-1">
                  <span class="text-[11px] text-soft">{{ b.label }}</span>
                  <span class="text-[11px] tnum shrink-0" :style="{ color: b.n ? b.color : 'var(--faint)' }">
                    {{ b.n }} 个
                  </span>
                </div>
                <div class="h-[7px] rounded-[2px] border border-line/70 overflow-hidden" style="background: var(--abyss)">
                  <div
                    class="h-full transition-all"
                    :style="{ width: Math.max((b.n / contexts.total) * 100, b.n ? 3 : 0) + '%', background: b.color }"
                  ></div>
                </div>
              </div>
            </div>

            <div v-if="contexts.sampleThree?.length" class="mt-3.5 pt-3 border-t border-line/40">
              <p class="text-[10px] text-faint mb-1.5">这几个是真的会用</p>
              <div class="flex flex-wrap gap-1">
                <span
                  v-for="w in contexts.sampleThree"
                  :key="w"
                  class="prose-en text-[10px] px-1.5 py-0.5 rounded border"
                  style="border-color: var(--moss); color: var(--moss)"
                >{{ w }}</span>
              </div>
            </div>

            <p class="text-[10.5px] text-faint/85 mt-3 leading-relaxed">
              只在一种场合碰过的词，可能只是记住了那个场合，换个地方就想不起来了。
            </p>
          </div>

          <div class="sheet p-4">
            <p class="text-[10px] tracking-[0.16em] text-faint uppercase mb-2.5">这些场合最容易攒到词</p>
            <p class="text-[11.5px] text-soft leading-relaxed mb-3">
              要办真事的时候，词才记得住——因为你是真的想把它说出来。
            </p>
            <div class="space-y-0.5">
              <button
                v-for="s in quickScenes"
                :key="s.id"
                @click="pickScene(s.id)"
                class="w-full text-left py-2 flex items-center gap-2.5 group border-b border-line/40 last:border-0"
              >
                <span class="text-[13px] w-5 text-center">{{ s.emoji }}</span>
                <span class="text-[12px] text-soft group-hover:text-ink transition-colors flex-1">{{ s.title }}</span>
                <span class="text-[10px] text-faint/50">→</span>
              </button>
            </div>
          </div>
        </aside>
      </div>

      <div v-else class="grid md:grid-cols-[1fr_268px] gap-8 md:gap-10 items-start">
        <!-- 左：复习 / 全部 -->
        <section class="min-w-0">
          <div class="flex items-center gap-2 mb-4">
            <button
              @click="tab = 'review'"
              class="px-3 h-8 rounded-lg text-[12px] transition-colors"
              :class="tab === 'review' ? 'btn-ink' : 'btn-line'"
            >
              复习<span v-if="stats.due" class="tnum"> {{ stats.due }}</span>
            </button>
            <button
              @click="tab = 'all'"
              class="px-3 h-8 rounded-lg text-[12px] transition-colors"
              :class="tab === 'all' ? 'btn-ink' : 'btn-line'"
            >
              全部 <span class="tnum">{{ stats.total }}</span>
            </button>
          </div>

          <!-- 复习 -->
          <template v-if="tab === 'review'">
            <div v-if="done || !current" class="sheet p-6">
              <p class="text-[14px] text-ink">{{ stats.due ? '今天的词过完了。' : '现在没有到期的词。' }}</p>
              <p class="text-[12px] text-soft mt-2 leading-relaxed">
                按 1 / 3 / 7 / 15 天的节奏回来。不想等就翻「全部」自己看一遍。
              </p>
              <div class="flex gap-2.5 mt-4">
                <button @click="tab = 'all'" class="btn-line px-4 h-9 text-[12px]">翻全部</button>
                <button @click="router.push('/chat')" class="btn-ink px-4 h-9 text-[12px]">去说话</button>
              </div>
            </div>

            <template v-else>
              <div class="flex items-center gap-3 mb-4">
                <span class="text-[11px] text-faint tnum shrink-0">{{ idx + 1 }} / {{ due.length }}</span>
                <div class="flex-1 h-[3px] rounded-full overflow-hidden" style="background: var(--line)">
                  <div
                    class="h-full rounded-full transition-[width] duration-500"
                    style="background: var(--accent)"
                    :style="{ width: pct + '%' }"
                  ></div>
                </div>
              </div>

              <div class="sheet p-5 md:p-6 min-h-[210px] flex flex-col">
                <div class="flex items-center justify-between mb-3">
                  <span class="text-[10px] tracking-[0.18em] text-faint uppercase">这个词</span>
                  <button
                    @click="hear(current.word)"
                    class="w-8 h-8 rounded-lg grid place-items-center text-[12px] border border-line text-soft hover:text-ink transition-colors"
                    aria-label="听发音"
                  >
                    🔊
                  </button>
                </div>

                <p class="prose-en text-[26px] tracking-tight text-ink leading-none">{{ current.word }}</p>
                <p v-if="current.phonetic" class="prose-en text-[12.5px] text-faint mt-2">{{ current.phonetic }}</p>

                <transition name="fade">
                  <div v-if="flipped" class="mt-5 pt-4 border-t border-line/70">
                    <div class="flex items-baseline gap-2">
                      <span v-if="current.pos" class="italic text-[11px] text-faint">{{ current.pos }}</span>
                      <span class="text-[15px] text-ink">{{ current.meaning || '（还没有释义）' }}</span>
                    </div>
                    <p v-if="current.example" class="prose-en text-[12.5px] text-soft mt-2.5 leading-relaxed">
                      {{ current.example }}
                    </p>
                    <p class="text-[10px] text-faint/80 mt-3">
                      来自{{ current.source === 'chat' ? '你们那天的对话' : current.source === 'save' ? '你留下的一句' : '你自己加的' }}
                    </p>
                  </div>
                </transition>

                <div class="mt-auto pt-5">
                  <button v-if="!flipped" @click="flipped = true" class="btn-line w-full h-11 text-[13px]">
                    想好了，看意思
                  </button>
                </div>
              </div>

              <div v-if="flipped" class="grid grid-cols-3 gap-2 mt-3">
                <button @click="grade(1)" class="btn-line h-11 text-[12.5px]">不记得</button>
                <button @click="grade(3)" class="btn-line h-11 text-[12.5px]">有点印象</button>
                <button @click="grade(5)" class="btn-ink h-11 text-[12.5px]">很熟</button>
              </div>
            </template>
          </template>

          <!-- 全部 -->
          <template v-else>
            <input
              v-model="q"
              placeholder="找词或意思…"
              class="w-full h-9 px-3 mb-3 rounded-lg outline-none text-[12.5px] input-paper"
            />

            <div v-if="!filtered.length" class="py-12 text-center text-[12px] text-faint">
              没找到「{{ q }}」
            </div>

            <ul v-else class="divide-y divide-line/50">
              <li v-for="w in filtered" :key="w.id" class="flex items-center gap-3 py-2.5">
                <button
                  @click="hear(w.word)"
                  class="shrink-0 w-7 h-7 rounded-md grid place-items-center text-[10.5px] border border-line text-faint hover:text-ink transition-colors"
                  aria-label="听发音"
                >
                  🔊
                </button>
                <div class="min-w-0 flex-1">
                  <div class="flex items-baseline gap-2 flex-wrap">
                    <span class="prose-en text-[14px] text-ink">{{ w.word }}</span>
                    <span v-if="w.phonetic" class="prose-en text-[10px] text-faint">{{ w.phonetic }}</span>
                    <span
                      v-if="w.status === 'known'"
                      class="text-[9px] px-1.5 py-[1px] rounded-sm"
                      style="color: var(--moss); background: rgba(255,210,77,.12)"
                    >
                      记牢了
                    </span>
                  </div>
                  <p class="text-[11.5px] text-soft mt-0.5 truncate">{{ w.meaning || '（还没有释义）' }}</p>
                </div>
                <span class="shrink-0 text-[10px] text-faint/70 tnum hidden sm:block">{{ dueText(w) }}</span>
                <button
                  @click="remove(w.id)"
                  class="shrink-0 text-[10px] text-faint/50 hover:text-accent transition-colors"
                >
                  删
                </button>
              </li>
            </ul>
          </template>
        </section>

        <!-- 右：这本子的状态 -->
        <aside class="space-y-3">
          <div class="sheet p-4">
            <p class="text-[10px] tracking-[0.16em] text-faint uppercase mb-3">这本子</p>
            <div class="space-y-2">
              <div class="flex items-baseline justify-between">
                <span class="text-[11.5px] text-soft">收了</span>
                <span class="text-[14px] tnum text-ink">{{ stats.total }}</span>
              </div>
              <div class="flex items-baseline justify-between">
                <span class="text-[11.5px] text-soft">今天到期</span>
                <span class="text-[14px] tnum" :style="{ color: stats.due ? 'var(--accent)' : 'var(--ink)' }">
                  {{ stats.due }}
                </span>
              </div>
              <div class="flex items-baseline justify-between">
                <span class="text-[11.5px] text-soft">记牢了</span>
                <span class="text-[14px] tnum" style="color: var(--moss)">{{ stats.known }}</span>
              </div>
              <div class="flex items-baseline justify-between">
                <span class="text-[11.5px] text-soft">今天新收</span>
                <span class="text-[14px] tnum text-ink">{{ stats.addedToday }}</span>
              </div>
            </div>
          </div>

          <!-- 你这个目标下的词域进度 -->
          <div v-if="domain" class="sheet p-4">
            <div class="flex items-baseline justify-between mb-2.5">
              <p class="text-[10px] tracking-[0.16em] text-faint uppercase">你这个目标</p>
              <button
                @click="router.push('/settings?tab=me')"
                class="text-[10px] text-faint hover:text-accent transition-colors"
              >改</button>
            </div>
            <div class="flex items-baseline gap-1.5">
              <span class="text-[20px] tnum" style="color: var(--accent)">{{ domain.learned }}</span>
              <span class="text-[12px] text-faint">/ {{ domain.total }} 个场景词</span>
            </div>
            <!-- 进度条 -->
            <div class="mt-2 h-1 rounded-full overflow-hidden" style="background: var(--line)">
              <div
                class="h-full rounded-full transition-all"
                :style="{ width: Math.max(domain.percent, 2) + '%', background: 'var(--moss)' }"
              ></div>
            </div>
            <p class="text-[10.5px] text-faint mt-2 leading-relaxed">
              这些词只在对话里真用到才算进来，不硬背。
            </p>
            <button
              @click="router.push('/plan')"
              class="btn-line w-full mt-3 px-3 py-1.5 text-[11px]"
            >我替你排的方案 →</button>
            <div v-if="domain.remaining?.length" class="mt-3">
              <p class="text-[9.5px] text-faint mb-1.5">还没碰过的</p>
              <div class="flex flex-wrap gap-1">
                <span
                  v-for="d in domain.remaining.slice(0, 6)"
                  :key="d.w"
                  class="prose-en text-[10px] px-1.5 py-0.5 rounded border border-line/60 text-soft"
                >{{ d.w }}</span>
              </div>
            </div>
          </div>

          <!-- 词在不同场合用过几次：先讲清楚这张卡在说什么，再给数字 -->
          <div v-if="contexts && contexts.total > 0" class="sheet p-4">
            <p class="text-[13px] font-black text-ink leading-snug">这些词，你换过几个场合用</p>
            <p class="text-[10.5px] text-faint mt-1 leading-relaxed">
              同一个词在咖啡馆、面试、电话里都用过，才算真会。
            </p>

            <div class="space-y-2.5 mt-3.5">
              <div v-for="b in contextBars" :key="b.key">
                <div class="flex items-baseline justify-between mb-1">
                  <span class="text-[11px] text-soft">{{ b.label }}</span>
                  <span class="text-[11px] tnum shrink-0" :style="{ color: b.n ? b.color : 'var(--faint)' }">
                    {{ b.n }} 个
                  </span>
                </div>
                <div class="h-[7px] rounded-[2px] border border-line/70 overflow-hidden" style="background: var(--abyss)">
                  <div
                    class="h-full transition-all"
                    :style="{ width: Math.max((b.n / contexts.total) * 100, b.n ? 3 : 0) + '%', background: b.color }"
                  ></div>
                </div>
              </div>
            </div>

            <div v-if="contexts.sampleThree?.length" class="mt-3.5 pt-3 border-t border-line/40">
              <p class="text-[10px] text-faint mb-1.5">这几个是真的会用</p>
              <div class="flex flex-wrap gap-1">
                <span
                  v-for="w in contexts.sampleThree"
                  :key="w"
                  class="prose-en text-[10px] px-1.5 py-0.5 rounded border"
                  style="border-color: var(--moss); color: var(--moss)"
                >{{ w }}</span>
              </div>
            </div>

            <p class="text-[10.5px] text-faint/85 mt-3 leading-relaxed">
              只在一种场合碰过的词，可能只是记住了那个场合，换个地方就想不起来了。
            </p>
          </div>

          <div v-if="upcoming.length" class="slip p-4">
            <p class="text-[10px] tracking-[0.16em] text-faint uppercase mb-2">过几天要见的</p>
            <ul class="space-y-1.5">
              <li v-for="w in upcoming" :key="w.id" class="flex items-baseline gap-2">
                <span class="prose-en text-[12px] text-soft truncate">{{ w.word }}</span>
                <span class="text-[10px] text-faint shrink-0">{{ dueText(w) }}</span>
              </li>
            </ul>
          </div>

          <div class="px-1">
            <button @click="router.push('/dictation')" class="text-[11.5px] text-soft hover:text-accent transition-colors">
              单词拼写 →
            </button>
          </div>
        </aside>
      </div>

      <PageParts :items="nextStops" title="这些词还能这么用" hint="不用今天做完" />
    </div>
  </div>
</template>
