<script setup lang="ts">
// 听力：一句一句听，不是播放器。
//
// 三种练法：
//   盲听 → 精听（逐句听写）→ 看原文
// 核心是「一句听不清就拆开听」，而不是放着播客走神。

import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../lib/api'
import { speak, stopSpeak } from '../lib/speech'
import { useApp } from '../stores/app'

const router = useRouter()
const app = useApp()

const clips = ref<any[]>([])
const level = ref(0)
const loading = ref(true)

const current = ref<any>(null)
const idx = ref(0)
const showText = ref(false)
const attempt = ref('')
const result = ref<any>(null)
const checking = ref(false)
const playing = ref(false)

const levels = [
  { v: 0, label: '全部' },
  { v: 1, label: '简单' },
  { v: 2, label: '中等' },
  { v: 3, label: '偏难' },
]

const sentence = computed(() => current.value?.sentences?.[idx.value] || '')
const progress = computed(() =>
  current.value ? `${idx.value + 1} / ${current.value.sentences.length}` : ''
)

onMounted(load)

async function load() {
  loading.value = true
  try {
    const r = await api.listening(level.value || undefined)
    clips.value = r.clips || []
  } catch {
    clips.value = []
  }
  loading.value = false
}

async function open(id: string) {
  try {
    const r = await api.listeningOne(id)
    current.value = r
    idx.value = 0
    showText.value = false
    attempt.value = ''
    result.value = null
  } catch {
    /* noop */
  }
}

function close() {
  stopSpeak()
  playing.value = false
  current.value = null
}

/** 播这一句（慢速可选） */
async function play(rate = 1) {
  if (!sentence.value) return
  stopSpeak()
  playing.value = true
  try {
    await speak(sentence.value, {
      voice: app.currentVoice(),
      rate,
      ttsFetch: api.tts,
      force: true,
    })
  } finally {
    playing.value = false
  }
}

/** 把整段连起来听 */
async function playAll(rate = 1) {
  if (!current.value) return
  stopSpeak()
  playing.value = true
  try {
    await speak(current.value.sentences.join(' '), {
      voice: app.currentVoice(),
      rate,
      ttsFetch: api.tts,
      force: true,
    })
  } finally {
    playing.value = false
  }
}

async function check() {
  if (!attempt.value.trim() || checking.value) return
  checking.value = true
  try {
    result.value = await api.listeningDictation(current.value.id, idx.value, attempt.value)
    // 桌宠看着你练：85 分以上夸一句，否则委屈一下（连对时连击音自动叠加）
    if (result.value) {
      const sc = Number(result.value.score) || 0
      window.dispatchEvent(new CustomEvent('echo:pet-say', { detail: sc >= 85 ? 'right' : 'wrong' }))
    }
  } catch {
    /* noop */
  }
  checking.value = false
}

function next() {
  if (!current.value) return
  if (idx.value < current.value.sentences.length - 1) {
    idx.value++
    attempt.value = ''
    result.value = null
    if (current.value.progress) current.value.progress.dictation_hits ||= 0
  } else {
    showText.value = true
  }
}

function prev() {
  if (idx.value > 0) {
    idx.value--
    attempt.value = ''
    result.value = null
  }
}

/** 高亮 attempt 里对的词 */
function diffParts() {
  if (!result.value) return []
  const missing = new Set(result.value.missing || [])
  return sentence.value.split(/(\s+)/).map((w: string) => {
    const clean = w.toLowerCase().replace(/[^a-z0-9']/g, '')
    return { text: w, miss: clean && missing.has(clean) }
  })
}

onBeforeUnmount(() => stopSpeak())
</script>

<template>
  <div class="flex-1 flex flex-col overflow-y-auto no-scrollbar">
    <div class="max-w-4xl mx-auto w-full px-5 md:px-8 pb-28 md:pb-12">
      <!-- 列表 -->
      <template v-if="!current">
        <header class="pt-6 pb-5 flex items-center gap-3">
          <button @click="router.back()" class="text-soft hover:text-ink text-lg leading-none">←</button>
          <div class="flex-1">
            <h1 class="text-[21px] leading-none">听力练习</h1>
            <p class="text-[11.5px] text-soft mt-1.5">一段 20-30 秒。听不清就一句一句来。</p>
          </div>
        </header>

        <div class="flex gap-1.5 mb-5">
          <button
            v-for="l in levels"
            :key="l.v"
            @click="level = l.v; load()"
            class="px-3 h-8 rounded-full text-[11.5px] border transition-colors"
            :class="level === l.v
              ? 'bg-accent text-[#281a47] border-accent'
              : 'border-line text-soft hover:border-rule'"
          >{{ l.label }}</button>
        </div>

        <div v-if="loading" class="text-center py-16 text-[12px] text-faint breathe">…</div>

        <!-- 材料没加载出来：给下一步，而不是空白 -->
        <div v-else-if="!clips.length" class="sheet p-6">
          <p class="text-[14px] text-ink">这个难度暂时没有材料。</p>
          <p class="text-[12px] text-soft mt-2 leading-relaxed max-w-md">
            先切回「全部」看看；如果还是没有，多半是素材没加载成功，刷新一下页面再试。
          </p>
          <button @click="level = 0; load()" class="btn-ink px-4 h-10 text-[12.5px] mt-4">看全部难度</button>
        </div>

        <div v-else class="space-y-2.5">
          <button
            v-for="c in clips"
            :key="c.id"
            @click="open(c.id)"
            class="sheet w-full text-left p-4 hover:border-rule transition-colors group"
          >
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0 flex-1">
                <h3 class="text-[15px] leading-snug">{{ c.title_zh }}</h3>
                <p class="prose-en text-[12.5px] text-soft mt-1 truncate">{{ c.title }}</p>
                <div class="flex items-center gap-2.5 mt-2 text-[10.5px] text-faint">
                  <span>{{ c.duration_sec }}s</span>
                  <span>·</span>
                  <span>{{ c.sentences }} 句</span>
                  <span>·</span>
                  <span>{{ c.accent === 'en-GB' ? '英音' : '美音' }}</span>
                  <span>·</span>
                  <span>{{ ['', '简单', '中等', '偏难'][c.level] }}</span>
                </div>
              </div>
              <span class="text-faint/50 group-hover:text-accent group-hover:translate-x-0.5 transition-all pt-1">→</span>
            </div>
          </button>
        </div>
      </template>

      <!-- 练习 -->
      <template v-else>
        <header class="pt-6 pb-4 flex items-center gap-3">
          <button @click="close" class="text-soft hover:text-ink text-lg leading-none">←</button>
          <div class="flex-1 min-w-0">
            <h1 class="text-[17px] leading-none truncate">{{ current.title_zh }}</h1>
            <p class="text-[11px] text-faint mt-1">{{ progress }} · {{ current.accent === 'en-GB' ? '英音' : '美音' }}</p>
          </div>
          <button
            @click="showText = !showText"
            class="text-[11px] px-2.5 h-7 rounded-full border transition-colors shrink-0"
            :class="showText ? 'border-accent/60 text-accent' : 'border-line text-soft'"
          >{{ showText ? '藏起来' : '看原文' }}</button>
        </header>

        <!-- 播放区：像在听磁带 -->
        <div class="sheet p-5 mb-4">
          <div class="flex items-center justify-center gap-3 mb-4">
            <div class="eq" :class="{ 'opacity-30': !playing }">
              <i v-for="n in 7" :key="n" :style="{ animationDelay: n * 0.09 + 's' }"></i>
            </div>
          </div>

          <div class="flex items-center justify-center gap-2">
            <button
              @click="play(0.75)"
              class="btn-line h-9 px-3 text-[11.5px]"
            >慢放</button>
            <button
              @click="play(1)"
              class="btn-ink h-11 px-6 text-[12.5px] font-medium"
            >{{ playing ? '在放…' : '听这句' }}</button>
            <button
              @click="playAll(1)"
              class="btn-line h-9 px-3 text-[11.5px]"
            >整段</button>
          </div>

          <!-- 原文（可藏） -->
          <transition name="fade">
            <p
              v-if="showText"
              class="prose-en text-[15px] leading-relaxed mt-5 pt-4 border-t border-line text-center text-ink"
            >{{ sentence }}</p>
          </transition>
        </div>

        <!-- 听写 -->
        <div class="sheet p-4 mb-3">
          <label class="text-[10.5px] tracking-[0.16em] text-faint uppercase">写下你听到的</label>
          <textarea
            v-model="attempt"
            rows="2"
            placeholder="听不清就先写听清的部分…"
            class="prose-en w-full mt-2.5 p-3 rounded-lg text-[14px] leading-relaxed resize-none input-paper"
            @keydown.ctrl.enter="check"
          ></textarea>

          <div class="flex gap-2 mt-2.5">
            <button @click="check" :disabled="!attempt.trim() || checking" class="btn-ink h-9 px-4 text-[12px]">
              {{ checking ? '核对…' : '对一下' }}
            </button>
            <button @click="showText = !showText" class="btn-line h-9 px-3 text-[12px]">
              {{ showText ? '藏原文' : '直接看' }}
            </button>
          </div>
        </div>

        <!-- 结果 -->
        <transition name="fade">
          <div v-if="result" class="sheet p-4 mb-3">
            <div class="flex items-baseline gap-2 mb-2.5">
              <span class="text-[24px] tnum" :style="`color:${result.score >= 80 ? 'var(--moss)' : 'var(--accent)'}`">
                {{ result.score }}
              </span>
              <span class="text-[11.5px] text-soft">
                {{ result.score >= 95 ? '一字不差' : result.score >= 80 ? '基本对了' : result.score >= 50 ? '差一半' : '再多听两遍' }}
              </span>
              <span class="text-[10.5px] text-faint ml-auto tnum">{{ result.hits }}/{{ result.total }} 词</span>
            </div>

            <p class="prose-en text-[13.5px] leading-loose">
              <span
                v-for="(p, i) in diffParts()"
                :key="i"
                :class="p.miss ? 'text-accent underline decoration-accent/40 decoration-wavy underline-offset-2' : ''"
              >{{ p.text }}</span>
            </p>
            <p v-if="result.missing?.length" class="text-[11px] text-faint mt-2">
              漏掉/写错：{{ result.missing.join('、') }}
            </p>
          </div>
        </transition>

        <!-- 翻句 -->
        <div class="flex items-center justify-between">
          <button @click="prev" :disabled="idx === 0" class="btn-line h-9 px-4 text-[12px]">上一句</button>
          <span class="text-[11px] text-faint tnum">{{ progress }}</span>
          <button @click="next" class="btn-ink h-9 px-4 text-[12px]">
            {{ idx === current.sentences.length - 1 ? '听完' : '下一句' }}
          </button>
        </div>
      </template>
    </div>
  </div>
</template>
