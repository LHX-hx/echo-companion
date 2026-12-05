<script setup lang="ts">
// 表达卡：你当时那么说，其实可以这么说。
//
// 版式：一张卡摆在中间（桌面时旁边有「这一叠还剩几张」的侧栏），
// 复习完自动翻到全部卡片的列表——不让人对着一句「没有到期卡片」发呆。

import { ref, onMounted, computed } from 'vue'
import { useRouter } from 'vue-router'
import { useApp } from '../stores/app'
import { api } from '../lib/api'
import { speak, stopSpeaking } from '../lib/speech'
import PageParts from '../components/PageParts.vue'

const router = useRouter()
const app = useApp()

const loading = ref(true)
const due = ref<any[]>([])
const all = ref<any[]>([])
const stats = ref({ total: 0, due: 0, learned: 0 })
const idx = ref(0)
const flipped = ref(false)

const current = computed(() => due.value[idx.value] || null)
const done = computed(() => idx.value >= due.value.length)
const pct = computed(() => (due.value.length ? (idx.value / due.value.length) * 100 : 0))

const nextStops = [
  { to: '/chat', title: '回去说话', desc: '新的表达会自己冒出来' },
  { to: '/words', title: '单词本', desc: '和卡同一套复习节奏' },
  { to: '/shadow?mode=sentence', title: '短句影子跟读', desc: '念出声音才算会' },
  { to: '/stats', title: '学习复盘', desc: '看看攒了多少' },
]

onMounted(load)

async function load() {
  loading.value = true
  try {
    const r = await api.cards()
    due.value = r.due || []
    all.value = r.all || []
    stats.value = r.stats
  } catch {
    /* 忽略 */
  }
  idx.value = 0
  flipped.value = false
  loading.value = false
}

function hear(text: string) {
  speak(text, { voice: app.currentVoice(), ttsFetch: api.tts, force: true })
}

async function grade(g: number) {
  if (!current.value) return
  stopSpeaking()
  const r = await api.reviewCard(current.value.id, g)
  if (r?.stats) stats.value = r.stats
  // 记得 = 对，忘了 = 错，她看得到
  window.dispatchEvent(new CustomEvent('echo:pet-say', { detail: g >= 3 ? 'right' : 'wrong' }))
  flipped.value = false
  idx.value++
  if (idx.value >= due.value.length) {
    const res = await api.cards()
    stats.value = res.stats
    all.value = res.all || []
  }
}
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
          <h1 class="text-[19px] text-ink leading-tight">句型卡</h1>
          <p class="text-[11.5px] text-soft mt-1">你当时那么说，其实可以这么说。</p>
        </div>
        <div class="shrink-0 text-right">
          <div class="text-[15px] tnum text-ink leading-none">{{ stats.due }}</div>
          <div class="text-[10px] text-faint mt-1">到期</div>
        </div>
      </header>

      <div class="rule-dashed mb-6"></div>

      <div v-if="loading" class="py-20 text-center text-[12px] text-faint breathe">…</div>

      <template v-else>
        <div class="grid md:grid-cols-[1fr_248px] gap-8 md:gap-10 items-start">
          <!-- 卡片区 -->
          <section class="min-w-0">
            <!-- 有到期卡片：一张一张翻 -->
            <template v-if="!done && current">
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

              <div class="flip-wrap">
                <div class="flip-inner" :class="{ on: flipped }">
                  <!-- 正面 -->
                  <div class="flip-face sheet p-5 md:p-7 min-h-[220px] flex flex-col">
                    <div class="flex items-center justify-between mb-4">
                      <span class="text-[10px] tracking-[0.18em] text-faint uppercase">你当时说</span>
                      <span class="hand text-[11px] text-faint/60">翻过来看</span>
                    </div>
                    <p class="prose-en text-[17px] md:text-[19px] leading-relaxed text-ink">
                      {{ current.original }}
                    </p>
                    <div class="mt-auto pt-6">
                      <button @click="flipped = true" class="btn-line w-full h-11 text-[13px]">
                        想好了，看答案
                      </button>
                    </div>
                  </div>

                  <!-- 背面 -->
                  <div class="flip-face back sheet p-5 md:p-7 min-h-[220px] flex flex-col">
                    <div class="flex items-center justify-between mb-4">
                      <span class="text-[10px] tracking-[0.18em] uppercase" style="color: var(--moss)">更自然</span>
                      <button
                        @click="hear(current.better)"
                        class="w-8 h-8 rounded-lg grid place-items-center text-[12px] border border-line text-soft hover:text-ink transition-colors"
                        aria-label="听这句"
                      >
                        🔊
                      </button>
                    </div>
                    <p class="prose-en text-[18px] md:text-[20px] leading-relaxed text-ink">{{ current.better }}</p>
                    <p v-if="current.note" class="annot text-[12px] mt-3 leading-relaxed">{{ current.note }}</p>
                  </div>
                </div>
              </div>

              <div v-if="flipped" class="grid grid-cols-3 gap-2 mt-5">
                <button @click="grade(1)" class="btn-line h-11 text-[13px]">忘了</button>
                <button @click="grade(3)" class="btn-line h-11 text-[13px]">勉强</button>
                <button @click="grade(5)" class="btn-ink h-11 text-[13px]">轻松</button>
              </div>
            </template>

            <!-- 没有到期 -->
            <template v-else>
              <div class="sheet p-6 md:p-8">
                <p class="text-[15px] text-ink">
                  {{ due.length ? '这一叠翻完了。' : '今天没有到期的卡。' }}
                </p>
                <p class="text-[12.5px] text-soft mt-2 leading-relaxed max-w-md">
                  {{
                    due.length
                      ? '明天会再见。想早点练，可以往下翻全部卡片。'
                      : stats.total
                        ? '卡片按 1 / 3 / 7 / 15 天的节奏回来，现在还没到日子。'
                        : '还没有卡。她不会在聊天时打断你，等一段聊完，才回头帮你把说法改自然。'
                  }}
                </p>

                <!-- 一张卡都没有时，给一条最短的上手路径 -->
                <div v-if="!stats.total" class="mt-5 pt-4" style="border-top: 1px solid var(--line)">
                  <p class="text-[10px] tracking-[0.16em] text-faint uppercase mb-2.5">怎么开始</p>
                  <ol class="space-y-1.5 text-[12px] text-soft leading-relaxed list-decimal pl-4">
                    <li>去「自由对话」或「情景对话」，随便聊 3 到 5 句。</li>
                    <li>聊完点结束，她会从你的话里挑 3-5 句更自然的说法。</li>
                    <li>那些句子自动进到这里，按 1 / 3 / 7 / 15 天回来复习。</li>
                  </ol>
                </div>

                <div class="flex gap-2.5 mt-5">
                  <button @click="router.push(stats.total ? '/chat' : '/scenario')" class="btn-ink px-4 h-10 text-[12.5px]">
                    {{ stats.total ? '回对话' : '去挑个场景' }}
                  </button>
                  <button v-if="stats.total" @click="router.push('/words')" class="btn-line px-4 h-10 text-[12.5px]">
                    去看单词
                  </button>
                </div>
              </div>
            </template>
          </section>

          <!-- 右侧：这一叠的状态 + 全部卡片预览 -->
          <aside class="space-y-4">
            <div class="sheet p-4">
              <p class="text-[10px] tracking-[0.16em] text-faint uppercase mb-3">这一叠</p>
              <div class="space-y-2">
                <div class="flex items-baseline justify-between">
                  <span class="text-[11.5px] text-soft">攒下</span>
                  <span class="text-[14px] tnum text-ink">{{ stats.total }}</span>
                </div>
                <div class="flex items-baseline justify-between">
                  <span class="text-[11.5px] text-soft">今天到期</span>
                  <span class="text-[14px] tnum" :style="{ color: stats.due ? 'var(--accent)' : 'var(--ink)' }">{{ stats.due }}</span>
                </div>
                <div class="flex items-baseline justify-between">
                  <span class="text-[11.5px] text-soft">记牢了</span>
                  <span class="text-[14px] tnum" style="color: var(--moss)">{{ stats.learned }}</span>
                </div>
              </div>
              <p class="hand text-[10.5px] text-faint/80 mt-3.5 leading-relaxed">
                不是错题本。是你本来就会说，只是能说得更好。
              </p>
            </div>

            <div v-if="all.length" class="px-1">
              <p class="text-[10px] tracking-[0.16em] text-faint uppercase mb-2.5">最近攒的</p>
              <ul class="space-y-2.5">
                <li v-for="c in all.slice(0, 6)" :key="c.id" class="leading-snug">
                  <p class="prose-en text-[11.5px] text-faint strike">{{ c.original }}</p>
                  <p class="prose-en text-[12.5px] text-soft mt-0.5">{{ c.better }}</p>
                </li>
              </ul>
              <p v-if="all.length > 6" class="text-[10.5px] text-faint mt-2.5">还有 {{ all.length - 6 }} 张</p>
            </div>
          </aside>
        </div>

        <PageParts :items="nextStops" title="说完一句，还能去哪儿" hint="不用今天做完" />
      </template>
    </div>
  </div>
</template>

<style scoped>
/* 翻转卡：用 CSS 变量控制容器高度，正反两面重叠 */
.flip-wrap {
  perspective: 1400px;
}
.flip-inner {
  position: relative;
  transform-style: preserve-3d;
  transition: transform 0.5s cubic-bezier(0.3, 0.9, 0.3, 1);
}
.flip-inner.on {
  transform: rotateY(180deg);
}
.flip-face {
  backface-visibility: hidden;
  -webkit-backface-visibility: hidden;
}
.flip-face.back {
  position: absolute;
  inset: 0;
  transform: rotateY(180deg);
  background: var(--page);
}
@media (prefers-reduced-motion: reduce) {
  .flip-inner {
    transition: none;
  }
}
</style>
