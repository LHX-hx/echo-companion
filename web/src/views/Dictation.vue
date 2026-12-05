<script setup lang="ts">
// 拼写听写：给意思、字母数、读音，把词敲出来。
//
// 版式：桌面两栏——左边做题，右边是「这一把的账」和提示规则。

import { ref, onMounted, computed, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { useApp } from '../stores/app'
import { api } from '../lib/api'
import { speak } from '../lib/speech'
import PageParts from '../components/PageParts.vue'

const router = useRouter()
const app = useApp()

const loading = ref(true)
const items = ref<any[]>([])
const idx = ref(0)
const attempt = ref('')
const result = ref<any>(null)
const score = ref({ right: 0, close: 0, wrong: 0 })
const inputEl = ref<HTMLInputElement | null>(null)
const stats = ref({ total: 0, due: 0, known: 0, addedToday: 0 })

const current = computed(() => items.value[idx.value] || null)
const done = computed(() => idx.value >= items.value.length)
const pct = computed(() => (items.value.length ? (idx.value / items.value.length) * 100 : 0))

const nextStops = [
  { to: '/words', title: '单词本', desc: '错了的回本子再看' },
  { to: '/shadow?mode=sentence', title: '短句影子跟读', desc: '会写还要会念' },
  { to: '/cards', title: '句型卡', desc: '整句表达更自然' },
  { to: '/chat', title: '回去说话', desc: '用掉才记得住' },
]

onMounted(async () => {
  try {
    const r = await api.dictation(10)
    items.value = r.items || []
    stats.value = r.stats || stats.value
  } catch {
    items.value = []
  }
  loading.value = false
  await nextTick()
  inputEl.value?.focus()
})

function hear() {
  if (!current.value) return
  // 听写给的是「意思 + 长度 + 音标」，不念词本身——念出来就等于给答案了
  speak(current.value.hint || current.value.meaning, { voice: app.currentVoice(), ttsFetch: api.tts, force: true })
}

async function submit() {
  if (!current.value || !attempt.value.trim()) return
  const r = await api.checkSpelling(current.value.id, attempt.value.trim())
  result.value = r
  if (r.ok) score.value.right++
  else if (r.close) score.value.close++
  else score.value.wrong++
  if (r.stats) stats.value = r.stats
  // 她看着你做题：答错调侃一句，答对夸一句
  window.dispatchEvent(new CustomEvent('echo:pet-say', { detail: r.ok ? 'right' : 'wrong' }))
}

async function next() {
  result.value = null
  attempt.value = ''
  idx.value++
  await nextTick()
  inputEl.value?.focus()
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
          <h1 class="text-[19px] text-ink leading-tight">听写练习</h1>
          <p class="text-[11.5px] text-soft mt-1">听发音、看释义，把词一个字一个字敲出来。</p>
        </div>
      </header>

      <div class="rule-dashed mb-5"></div>

      <div v-if="loading" class="py-20 text-center text-[12px] text-faint breathe">…</div>

      <div v-else-if="!items.length" class="py-10">
        <p class="text-[14px] text-ink">还没有可以听写的词。</p>
        <p class="text-[12px] text-soft mt-2 leading-relaxed max-w-md">
          听写的词从你的单词本里抽。先去说两句把词攒起来，或者手动加几个。
        </p>
        <div class="flex gap-2.5 mt-4">
          <button @click="router.push('/words')" class="btn-ink px-4 h-10 text-[12.5px]">去单词本</button>
          <button @click="router.push('/chat')" class="btn-line px-4 h-10 text-[12.5px]">去聊天</button>
        </div>
      </div>

      <div v-else class="grid md:grid-cols-[1fr_248px] gap-8 md:gap-10 items-start">
        <!-- 左：题 -->
        <section class="min-w-0">
          <template v-if="!done">
            <div class="flex items-center gap-3 mb-4">
              <span class="text-[11px] text-faint tnum shrink-0">{{ idx + 1 }} / {{ items.length }}</span>
              <div class="flex-1 h-[3px] rounded-full overflow-hidden" style="background: var(--line)">
                <div class="h-full rounded-full transition-[width] duration-500" style="background: var(--accent)" :style="{ width: pct + '%' }"></div>
              </div>
            </div>

            <div class="sheet p-5 md:p-6">
              <div class="flex items-center justify-between mb-4">
                <span class="text-[10px] tracking-[0.18em] text-faint uppercase">提示</span>
                <div class="flex items-center gap-3">
                  <button
                    @click="hear"
                    class="w-8 h-8 rounded-lg grid place-items-center text-[12px] border border-line text-soft hover:text-ink transition-colors"
                    aria-label="听读音"
                  >
                    🔊
                  </button>
                  <span class="text-[10px] text-faint tnum">{{ current.length }} 个字母</span>
                </div>
              </div>

              <div class="flex items-baseline gap-2 flex-wrap">
                <span v-if="current.pos" class="italic text-[11px] text-faint">{{ current.pos }}</span>
                <span class="text-[18px] text-ink">{{ current.meaning || '（没有释义）' }}</span>
              </div>

              <p v-if="current.phonetic" class="prose-en text-[12px] text-faint mt-2">{{ current.phonetic }}</p>

              <p class="mt-4 prose-en text-[16px] tracking-[0.22em] text-faint font-mono">{{ current.letterMask }}</p>

              <div class="mt-5">
                <input
                  ref="inputEl"
                  v-model="attempt"
                  :disabled="!!result"
                  placeholder="把这个词敲出来"
                  autocomplete="off"
                  autocapitalize="off"
                  spellcheck="false"
                  class="w-full h-12 px-4 rounded-lg outline-none text-[18px] prose-en tracking-wide text-center input-paper"
                  @keydown.enter.prevent="result ? next() : submit()"
                />
              </div>

              <transition name="fade">
                <div
                  v-if="result"
                  class="mt-4 rounded-lg px-4 py-3 border"
                  :style="result.ok
                    ? 'background: rgba(255,210,77,.08); border-color: rgba(255,210,77,.28)'
                    : result.close
                      ? 'background: rgba(217,164,65,.08); border-color: rgba(217,164,65,.3)'
                      : 'background: rgba(168,68,44,.06); border-color: rgba(168,68,44,.28)'"
                >
                  <p
                    class="text-[11.5px]"
                    :style="{ color: result.ok ? 'var(--moss)' : result.close ? '#ffd24d' : 'var(--accent)' }"
                  >
                    {{ result.ok ? '拼对了' : result.close ? '差一点——字母顺序错了' : '拼错了' }}
                  </p>
                  <p class="prose-en text-[15px] text-ink mt-1">
                    {{ result.word }}
                    <span v-if="result.phonetic" class="text-[10.5px] text-faint ml-1.5">{{ result.phonetic }}</span>
                  </p>
                </div>
              </transition>

              <div class="mt-4">
                <button
                  v-if="!result"
                  @click="submit"
                  :disabled="!attempt.trim()"
                  class="btn-ink w-full h-11 text-[13.5px] disabled:opacity-35"
                >
                  确认
                </button>
                <button v-else @click="next" class="btn-ink w-full h-11 text-[13.5px]">
                  {{ idx + 1 >= items.length ? '看结果' : '下一个' }}
                </button>
              </div>
            </div>

            <p class="text-[10.5px] text-faint/80 mt-3 text-center">
              字母数已给出，先想意思再想拼写
            </p>
          </template>

          <!-- 完成 -->
          <div v-else class="sheet p-6">
            <p class="text-[17px] text-ink">
              {{ score.right }} / {{ items.length }}
              <span class="text-[12px] text-soft ml-1.5">拼对了</span>
            </p>
            <p class="text-[12px] text-soft mt-2">
              <span v-if="score.close" style="color: #9a7418">{{ score.close }} 个差一点</span>
              <span v-if="score.close && score.wrong" class="text-faint"> · </span>
              <span v-if="score.wrong" style="color: var(--accent)">{{ score.wrong }} 个没想起来</span>
              <span v-if="!score.close && !score.wrong" style="color: var(--moss)">一个没错</span>
            </p>
            <div class="flex gap-2.5 mt-5">
              <button @click="router.push('/words')" class="btn-line px-4 h-10 text-[12.5px]">看单词本</button>
              <button @click="router.push('/chat')" class="btn-ink px-4 h-10 text-[12.5px]">回去聊</button>
            </div>
          </div>
        </section>

        <!-- 右：这一把的账 -->
        <aside class="space-y-3">
          <div class="sheet p-4">
            <p class="text-[10px] tracking-[0.16em] text-faint uppercase mb-3">这一把</p>
            <div class="space-y-2">
              <div class="flex items-baseline justify-between">
                <span class="text-[11.5px]" style="color: var(--moss)">对</span>
                <span class="text-[14px] tnum" style="color: var(--moss)">{{ score.right }}</span>
              </div>
              <div class="flex items-baseline justify-between">
                <span class="text-[11.5px]" style="color: #9a7418">差一点</span>
                <span class="text-[14px] tnum" style="color: #9a7418">{{ score.close }}</span>
              </div>
              <div class="flex items-baseline justify-between">
                <span class="text-[11.5px]" style="color: var(--accent)">没想起来</span>
                <span class="text-[14px] tnum" style="color: var(--accent)">{{ score.wrong }}</span>
              </div>
            </div>
            <div class="rule-dashed my-3"></div>
            <div class="flex items-baseline justify-between">
              <span class="text-[11px] text-faint">本子里的词</span>
              <span class="text-[12px] tnum text-soft">{{ stats.total }}</span>
            </div>
          </div>

          <div class="slip p-4">
            <p class="text-[10px] tracking-[0.16em] text-faint uppercase mb-2">判定规则</p>
            <p class="text-[11px] text-soft leading-relaxed">
              差一两个字母算「差一点」，不算全错——这样你不会因为一个 e 就失去信心。
            </p>
          </div>
        </aside>
      </div>

      <PageParts :items="nextStops" title="写完之后" hint="不用今天做完" />
    </div>
  </div>
</template>
