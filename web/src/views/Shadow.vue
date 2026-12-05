<script setup lang="ts">
// 跟读：她念一句，你念一遍，看差在哪儿。
//
// 两种模式（同一个页面，不动路由，靠 ?mode= 区分）：
//   短句影子跟读 ?mode=sentence（默认）——句子短，逐句跟，适合开口入门
//   段落跟读     ?mode=paragraph       ——拿听力材料整段念，适合进阶
//
// 短句素材来源（按优先级）：
//   1. 你从对话里留下的句子（saves，未练过的优先）
//   2. 她在真实对话里说过的句子
//   3. 兜底的、有语气的好句子
//
// 版式：桌面两栏——左边念，右边是这一轮的成绩和「你留下的句子」队列。

import { ref, onMounted, computed, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useApp } from '../stores/app'
import { api } from '../lib/api'
import { speak, stopSpeaking, createRecognizer } from '../lib/speech'
import PageParts from '../components/PageParts.vue'

const router = useRouter()
const route = useRoute()
const app = useApp()

const mode = ref<'sentence' | 'paragraph'>(route.query.mode === 'paragraph' ? 'paragraph' : 'sentence')
// 段落模式用的听力材料
const clips = ref<any[]>([])
const clip = ref<any>(null)
const clipIdx = ref(0)

const loading = ref(true)
const sentences = ref<string[]>([])
const saveIds = ref<(string | null)[]>([])
const zh = ref<string[]>([])
const zhLoading = ref(false)
const showZh = ref(true)
const recent = ref<any[]>([])
const savedPool = ref<any[]>([])
const companion = ref<any>(null)
const idx = ref(0)
const heard = ref('')
const result = ref<any>(null)
const listening = ref(false)
const phrase = ref('')
let recognizer: any = null

const current = computed(() => sentences.value[idx.value] || '')
const currentZh = computed(() => zh.value[idx.value] || '')
const done = computed(() => idx.value >= sentences.value.length)
const progress = computed(() =>
  sentences.value.length
    ? Math.round(((idx.value + (result.value ? 1 : 0)) / sentences.value.length) * 100)
    : 0
)
const avgScore = computed(() => {
  if (!recent.value.length) return 0
  const s = recent.value.reduce((a: number, r: any) => a + (r.score || 0), 0)
  return Math.round(s / recent.value.length)
})

onMounted(load)

// 侧栏「段落跟读」和首页「短句影子跟读」进的是同一个页面，靠 query 切换
watch(
  () => route.query.mode,
  (m) => {
    const next = m === 'paragraph' ? 'paragraph' : 'sentence'
    if (next === mode.value) return
    mode.value = next
    load()
  }
)

function changeMode(m: 'sentence' | 'paragraph') {
  if (mode.value === m) return
  if (m === 'paragraph') router.replace({ path: '/shadow', query: { mode: 'paragraph' } })
  else router.replace({ path: '/shadow' })
}

async function load() {
  stopListen()
  if (mode.value === 'paragraph') return loadParagraph()

  loading.value = true
  idx.value = 0
  result.value = null
  heard.value = ''
  phrase.value = ''
  try {
    const r = await api.shadow()
    const saved = (r.saved || []) as any[]
    savedPool.value = saved
    // 留下的句子排前面：它们是「你自己想练的」
    const fromSaved = saved.map((s) => s.text)
    const rest = (r.sentences || []).filter((s: string) => !fromSaved.includes(s))
    sentences.value = [...fromSaved, ...rest].slice(0, 6)
    saveIds.value = sentences.value.map((s) => saved.find((x) => x.text === s)?.id || null)
    recent.value = r.recent || []
    companion.value = r.companion
  } catch {
    sentences.value = []
  }
  loading.value = false
  fetchZh()
}

/** 段落模式：拿一段听力材料的全文，一次念完整段 */
async function loadParagraph() {
  loading.value = true
  idx.value = 0
  result.value = null
  heard.value = ''
  phrase.value = ''
  try {
    if (!clips.value.length) {
      const r = await api.listening()
      clips.value = r.clips || []
    }
    if (!clips.value.length) {
      sentences.value = []
      saveIds.value = []
      zh.value = []
      clip.value = null
      loading.value = false
      return
    }
    const meta = clips.value[clipIdx.value % clips.value.length]
    const detail = await api.listeningOne(meta.id)
    clip.value = detail
    const text = (detail.sentences || []).join(' ')
    sentences.value = text ? [text] : []
    saveIds.value = [null]
    zh.value = ['']
    if (!companion.value) {
      try {
        const r = await api.shadow()
        companion.value = r.companion
        recent.value = r.recent || []
        savedPool.value = (r.saved || []) as any[]
      } catch {
        /* 忽略 */
      }
    }
  } catch {
    sentences.value = []
    clip.value = null
  }
  loading.value = false
}

/** 换一段材料（段落模式） */
function nextClip() {
  clipIdx.value++
  load()
}

/** 一次性把本批句子的中文意思取回来（服务端有翻译缓存） */
async function fetchZh() {
  if (!sentences.value.length) return
  zhLoading.value = true
  try {
    const r = await api.translate(sentences.value)
    zh.value = r.zh || []
  } catch {
    zh.value = []
  }
  zhLoading.value = false
}

function hearModel() {
  if (!current.value) return
  // 跟读示范用美式男声 Andrew（purpose=shadow，服务端固定），和听力页的女声区分开
  speak(current.value, { voice: app.voiceId || companion.value?.voice, ttsFetch: (t) => api.ttsPurpose(t, 'shadow'), force: true })
}

/** 用浏览器中文语音念释义：辅助理解，不参与打分 */
function speakZh() {
  if (!currentZh.value) return
  stopSpeaking()
  if ('speechSynthesis' in window) {
    const u = new SpeechSynthesisUtterance(currentZh.value)
    u.lang = 'zh-CN'
    u.rate = 1
    const v = window.speechSynthesis.getVoices().find((x) => x.lang.startsWith('zh'))
    if (v) u.voice = v
    window.speechSynthesis.speak(u)
  }
}

function startListen() {
  stopSpeaking()
  const rec = createRecognizer(
    (text, final) => {
      phrase.value = text
      if (final) {
        listening.value = false
        heard.value = text
        try {
          rec?.stop()
        } catch {
          /* noop */
        }
      }
    },
    () => (listening.value = false)
  )
  if (!rec) {
    alert('这个浏览器不支持语音识别，可以手动输入你念的内容')
    return
  }
  recognizer = rec
  listening.value = true
  rec.start()
}

function stopListen() {
  listening.value = false
  try {
    recognizer?.stop()
  } catch {
    /* noop */
  }
  recognizer = null
}

async function submit() {
  if (!current.value || !heard.value.trim()) return
  stopListen()
  const sid = saveIds.value[idx.value] || undefined
  const r = await api.submitShadow(current.value, heard.value.trim(), sid)
  result.value = r
  // 跟读评分也给她一次反馈机会（>85 算做得好）
  const sc = Number(r?.score) || 0
  try {
    window.dispatchEvent(
      new CustomEvent('echo:pet-say', { detail: sc >= 85 ? 'proud' : sc >= 60 ? 'right' : 'wrong' })
    )
  } catch {
    /* noop */
  }
}

async function next() {
  result.value = null
  heard.value = ''
  phrase.value = ''
  idx.value++
  if (idx.value >= sentences.value.length) {
    const r = await api.shadow()
    recent.value = r.recent || []
  }
}

function scoreColor(s: number) {
  if (s >= 80) return 'var(--moss)'
  if (s >= 55) return 'var(--ink)'
  if (s >= 30) return 'var(--mark)'
  return 'var(--accent)'
}

function scoreWord(s: number) {
  if (s >= 80) return '很像了'
  if (s >= 55) return '能听懂'
  if (s >= 30) return '有点偏'
  return '再听一遍'
}

function fmtDay(ts: number) {
  const d = new Date(ts)
  return `${d.getMonth() + 1}/${d.getDate()}`
}

const nextStops = [
  { to: '/listening', title: '听力练习', desc: '先听懂再念' },
  { to: '/words', title: '单词本', desc: '念过的词回去复习' },
  { to: '/cards', title: '句型卡', desc: '整句说得更自然' },
  { to: '/scenario', title: '情景对话', desc: '换个身份说一次' },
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
          <h1 class="text-[19px] text-ink leading-tight">
            {{ mode === 'paragraph' ? '段落跟读' : '短句影子跟读' }}
          </h1>
          <p class="text-[11.5px] text-soft mt-1">
            {{
              mode === 'paragraph'
                ? '整段材料一次念完，练连续语调。适合句子已经能开口之后。'
                : '她念一句，你念一遍。句子短，适合开口入门。'
            }}
          </p>
        </div>
        <button
          v-if="mode === 'sentence'"
          @click="showZh = !showZh"
          class="shrink-0 text-[11px] px-2.5 h-7 rounded-md border transition-colors"
          :class="showZh ? 'border-rule text-ink' : 'border-line text-faint'"
          title="显示/隐藏中文释义"
        >
          中文
        </button>
      </header>

      <!-- 两种跟读的分工，点一下就切 -->
      <div class="flex items-center gap-2 mb-4">
        <button
          @click="changeMode('sentence')"
          class="text-[11.5px] px-3 h-7 rounded-md border transition-colors"
          :class="mode === 'sentence' ? 'border-rule text-ink bg-[rgba(255,210,77,0.12)]' : 'border-line text-faint hover:text-soft'"
        >
          短句 · 入门
        </button>
        <button
          @click="changeMode('paragraph')"
          class="text-[11.5px] px-3 h-7 rounded-md border transition-colors"
          :class="mode === 'paragraph' ? 'border-rule text-ink bg-[rgba(255,210,77,0.12)]' : 'border-line text-faint hover:text-soft'"
        >
          段落 · 进阶
        </button>
        <span class="text-[10.5px] text-faint ml-1">
          {{ mode === 'paragraph' ? '长文本，一次念一段' : '短句逐句念，先敢开口' }}
        </span>
      </div>

      <div class="rule-dashed mb-5"></div>

      <div v-if="loading" class="py-20 text-center text-[12px] text-faint breathe">…</div>

      <div v-else-if="!sentences.length" class="py-10">
        <template v-if="mode === 'paragraph'">
          <p class="text-[14px] text-ink">暂时没有可念的段落。</p>
          <p class="text-[12px] text-soft mt-2 leading-relaxed max-w-md">
            段落跟读用的是听力材料里的原文。先去「听力练习」听一段，或者稍后再来。
          </p>
          <button @click="router.push('/listening')" class="btn-ink px-4 h-10 text-[12.5px] mt-4">去听力练习</button>
        </template>
        <template v-else>
          <p class="text-[14px] text-ink">还没有可以念的句子。</p>
          <p class="text-[12px] text-soft mt-2 leading-relaxed max-w-md">
            短句跟读的句子来自你们的对话。聊几句，她说过的话就会出现在这里；
            或者在她某句话下面点「留下这句」。
          </p>
          <div class="flex gap-2.5 mt-4">
            <button @click="router.push('/chat')" class="btn-ink px-4 h-10 text-[12.5px]">去自由对话</button>
            <button @click="changeMode('paragraph')" class="btn-line px-4 h-10 text-[12.5px]">先练段落</button>
          </div>
        </template>
      </div>

      <div v-else class="grid md:grid-cols-[1fr_260px] gap-8 md:gap-10 items-start">
        <!-- 左：念 -->
        <section class="min-w-0">
          <template v-if="!done">
            <div class="flex items-center gap-3 mb-4">
              <span class="text-[11px] text-faint tnum shrink-0">
                {{ mode === 'paragraph' ? '整段' : `${Math.min(idx + 1, sentences.length)} / ${sentences.length}` }}
              </span>
              <div class="flex-1 h-[3px] rounded-full overflow-hidden" style="background: var(--line)">
                <div
                  class="h-full rounded-full transition-[width] duration-500"
                  style="background: var(--accent)"
                  :style="{ width: progress + '%' }"
                ></div>
              </div>
            </div>

            <!-- 原句 -->
            <div class="sheet p-5 md:p-6">
              <div class="flex items-center justify-between mb-4">
                <span class="text-[10px] tracking-[0.18em] text-faint uppercase">
                  {{ mode === 'paragraph' ? (clip?.title_zh || '这段材料') : `${companion?.name || 'Nova'} 说` }}
                  <span v-if="saveIds[idx]" class="annot ml-1.5">· 你留下的</span>
                </span>
                <div class="flex items-center gap-2">
                  <button
                    v-if="mode === 'paragraph'"
                    @click="nextClip"
                    class="text-[10.5px] text-faint hover:text-ink transition-colors px-1"
                    title="换一段"
                  >
                    换一段
                  </button>
                  <button
                    @click="hearModel"
                    class="w-8 h-8 rounded-lg grid place-items-center text-[12px] border border-line text-soft hover:text-ink transition-colors"
                    aria-label="听她念"
                  >
                    🔊
                  </button>
                </div>
              </div>

              <p class="prose-en text-[19px] md:text-[21px] leading-[1.6] text-ink">{{ current }}</p>

              <transition name="fade">
                <div v-if="showZh && mode === 'sentence'" class="mt-4 pt-4 border-t border-line/70">
                  <div class="flex items-start gap-2.5">
                    <span class="shrink-0 mt-0.5 text-[9px] px-1.5 py-0.5 rounded-sm whitespace-nowrap text-faint" style="background: var(--line)">
                      释义
                    </span>
                    <div class="min-w-0 flex-1">
                      <p v-if="currentZh" class="text-[13px] leading-relaxed text-soft">{{ currentZh }}</p>
                      <p v-else-if="zhLoading" class="text-[12px] text-faint">正在翻译…</p>
                      <p v-else class="text-[12px] text-faint">暂时没有翻译，先听一遍感受语气</p>
                    </div>
                    <button
                      v-if="currentZh"
                      @click="speakZh"
                      class="shrink-0 w-7 h-7 rounded-md grid place-items-center text-[10.5px] border border-line text-faint hover:text-ink transition-colors"
                      title="用中文念一遍"
                    >
                      中
                    </button>
                  </div>
                </div>
              </transition>
            </div>

            <!-- 录音 -->
            <div class="mt-3 sheet p-4">
              <div class="flex items-center gap-3">
                <button
                  @click="listening ? stopListen() : startListen()"
                  class="shrink-0 w-12 h-12 rounded-xl grid place-items-center transition-all border"
                  :class="listening ? 'border-accent text-accent' : 'border-line text-soft hover:text-ink'"
                  style="background: var(--page)"
                >
                  <span v-if="listening" class="w-3.5 h-3.5 rounded-[3px] animate-pulse" style="background: var(--accent)"></span>
                  <span v-else class="text-[17px]">🎙</span>
                </button>

                <div class="flex-1 min-w-0">
                  <p v-if="listening" class="text-[13px] text-accent flex items-center gap-2">
                    <span class="eq" style="height:12px">
                      <i style="animation-delay:0ms"></i><i style="animation-delay:120ms"></i><i style="animation-delay:240ms"></i>
                    </span>
                    在听…念完停下来就行
                  </p>
                  <p v-else-if="phrase" class="text-[13px] text-ink prose-en truncate">{{ phrase }}</p>
                  <p v-else class="text-[12px] text-faint">点麦克风开始念</p>
                </div>
              </div>

              <div class="mt-3 flex gap-2">
                <input
                  v-model="heard"
                  placeholder="不支持语音？把念的打在这儿"
                  class="flex-1 h-10 px-3 rounded-lg outline-none text-[13px] prose-en"
                  @keydown.enter.prevent="submit"
                />
                <button
                  @click="submit"
                  :disabled="!heard.trim()"
                  class="shrink-0 btn-ink px-4 h-10 text-[12.5px] disabled:opacity-35"
                >
                  提交
                </button>
              </div>
            </div>

            <!-- 结果 -->
            <transition name="fade">
              <div v-if="result" class="mt-3 sheet p-5">
                <div class="flex items-center gap-4">
                  <div class="relative w-14 h-14 shrink-0">
                    <svg viewBox="0 0 36 36" class="w-14 h-14 -rotate-90">
                      <circle cx="18" cy="18" r="15.5" fill="none" stroke="var(--line)" stroke-width="3" />
                      <circle
                        cx="18" cy="18" r="15.5" fill="none"
                        :stroke="scoreColor(result.score)" stroke-width="3" stroke-linecap="round"
                        :stroke-dasharray="`${(result.score / 100) * 97.4} 97.4`"
                      />
                    </svg>
                    <div class="absolute inset-0 grid place-items-center">
                      <span class="text-[15px] tnum" :style="`color:${scoreColor(result.score)}`">{{ result.score }}</span>
                    </div>
                  </div>
                  <div class="min-w-0 flex-1">
                    <p class="text-[13px]" :style="`color:${scoreColor(result.score)}`">{{ scoreWord(result.score) }}</p>
                    <p class="text-[11.5px] text-soft mt-1 leading-relaxed">
                      识别出来的：<span class="prose-en">{{ result.heard || heard || '（空）' }}</span>
                    </p>
                    <div v-if="result.analysis?.missing?.length || result.analysis?.extra?.length" class="mt-2 space-y-1">
                      <p v-if="result.analysis?.missing?.length" class="text-[12px] text-soft leading-relaxed">
                        这段里漏掉/没识别出：
                        <span class="prose-en text-accent">{{ result.analysis.missing.join(' · ') }}</span>
                      </p>
                      <p v-if="result.analysis?.extra?.length" class="text-[12px] text-faint leading-relaxed">
                        多识别出来：
                        <span class="prose-en">{{ result.analysis.extra.join(' · ') }}</span>
                      </p>
                    </div>
                    <p v-if="result.note" class="mt-2 text-[10.5px] text-faint/80 leading-relaxed">{{ result.note }}</p>
                  </div>
                </div>
                <button @click="next" class="btn-ink w-full h-10 text-[13px] mt-4">下一句</button>
              </div>
            </transition>
          </template>

          <!-- 一轮念完 -->
          <div v-else class="sheet p-6">
            <p class="text-[15px] text-ink">{{ mode === 'paragraph' ? '这一段念完了。' : '这一轮念完了。' }}</p>
            <p class="text-[12.5px] text-soft mt-2 leading-relaxed">
              语气比发音更重要。念得像她，比念得对更像会说英语。
            </p>
            <div class="flex gap-2.5 mt-5">
              <button @click="mode === 'paragraph' ? nextClip() : load()" class="btn-line px-4 h-10 text-[12.5px]">
                {{ mode === 'paragraph' ? '换一段' : '再来三句' }}
              </button>
              <button @click="router.push('/chat')" class="btn-ink px-4 h-10 text-[12.5px]">回去聊</button>
            </div>
          </div>
        </section>

        <!-- 右：成绩与队列 -->
        <aside class="space-y-3">
          <div class="sheet p-4">
            <p class="text-[10px] tracking-[0.16em] text-faint uppercase mb-3">最近</p>
            <div v-if="recent.length" class="flex items-baseline gap-2 mb-2">
              <span class="text-[20px] tnum" :style="`color:${scoreColor(avgScore)}`">{{ avgScore }}</span>
              <span class="text-[10.5px] text-faint">平均分 · {{ recent.length }} 次</span>
            </div>
            <p v-else class="text-[11.5px] text-soft leading-relaxed">还没念过。念一句就有数了。</p>

            <ul v-if="recent.length" class="space-y-2 mt-3">
              <li v-for="r in recent.slice(0, 5)" :key="r.id" class="flex items-center gap-2">
                <span class="text-[11px] tnum shrink-0 w-6" :style="`color:${scoreColor(r.score)}`">{{ r.score }}</span>
                <span class="prose-en text-[11px] text-soft truncate flex-1">{{ r.target }}</span>
                <span class="text-[9.5px] text-faint shrink-0">{{ fmtDay(r.created_at) }}</span>
              </li>
            </ul>
          </div>

          <div v-if="savedPool.length" class="slip p-4">
            <p class="text-[10px] tracking-[0.16em] text-faint uppercase mb-2">你留下的 {{ savedPool.length }} 句</p>
            <p class="text-[11px] text-soft leading-relaxed">
              从对话里点「留下这句」攒的。练过的会往后排，下次不再先念同一句。
            </p>
          </div>

          <button @click="router.push('/chat')" class="text-[11.5px] text-soft hover:text-accent px-1">
            去对话里挑句子 →
          </button>
        </aside>
      </div>

      <PageParts :items="nextStops" title="念完了还能去哪儿" hint="不用今天做完" />
    </div>
  </div>
</template>
