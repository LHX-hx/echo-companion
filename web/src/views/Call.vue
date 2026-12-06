<script setup lang="ts">
// 电话模式：全程中文闲聊，像给朋友打电话。
//
// 体验目标（对标豆包电话）：
//   - 她说话时自动监听，你一开口立刻掐掉她的声音 → 开始听你说
//   - 她的回复边合成边播，第一句先出声，不用等整段
//   - 也可以直接打字

import { ref, computed, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import { useApp } from '../stores/app'
import { api, streamCall } from '../lib/api'
import { startRecording, createRecognizer, blobToBase64 } from '../lib/speech'
import { createVoiceActivityDetector, type StreamHandle } from '../lib/stream-tts'
import { buildCallVoiceOptions, callServerVoice, type CallLang } from '../lib/call-voices'

// 电话声音优先浏览器在线神经语音；内置浏览器没有系统音色时，
// 用服务端音色目录兜底，保证设置里能选的声线在电话页也能选、能生效。
const NATURAL = /online|natural|neural/i
const ZH_VOICE_PREFER = [/xiaoxiao/i, /xiaoyi/i, /xiaobei/i, /yunxi/i, NATURAL]
const EN_VOICE_PREFER = [/aria/i, /jenny/i, /guy/i, /sonia/i, /emma/i, /libby/i, /serena/i, /ryan/i, NATURAL]

/**
 * 加载语音列表。Edge 的在线神经音色是异步填充的，第一次 getVoices()
 * 经常是空的，这里轮询最多 ~2.5 秒，确保拿到在线音色。
 */
async function loadVoices(timeout = 2500): Promise<SpeechSynthesisVoice[]> {
  if (!('speechSynthesis' in window)) return []
  const synth = window.speechSynthesis
  const deadline = Date.now() + timeout
  let voices = synth.getVoices()
  while (voices.length === 0 && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 250))
    voices = synth.getVoices()
  }
  return voices
}

/** 判定文本语言：含中文走中文，否则走英文 */
function detectLang(text: string): 'zh' | 'en' {
  return /[\u4e00-\u9fff]/.test(text) ? 'zh' : 'en'
}

async function pickNaturalVoice(text: string): Promise<SpeechSynthesisVoice | null> {
  const lang = detectLang(text)
  const preference = voicePrefs.value[lang]
  // 选了服务端音色就不要再被浏览器音色抢走，否则下拉框看似生效、实际没变。
  if (callServerVoice(preference)) return null
  const voices = await loadVoices()
  if (!voices.length) return null
  const pool = voices.filter((v) => v.lang.replace('_', '-').toLowerCase().startsWith(lang))
  if (!pool.length) return null
  // 用户在电话页挑过的音色优先（localStorage 记住）
  const saved = preference.startsWith('browser:') ? preference.slice(8) : preference
  if (saved) {
    const hit = pool.find((v) => v.name === saved)
    if (hit) return hit
  }
  // 跟随「她的声音」声线配置（设置页挑的中文声线 → 同款在线音色 + 配对英文音色）
  const pair = PROFILE_VOICE_MATCH[app.voiceId]
  if (pair) {
    const hit = pool.find((v) => pair[lang].test(v.name))
    if (hit) return hit
  }
  const prefer = lang === 'zh' ? ZH_VOICE_PREFER : EN_VOICE_PREFER
  for (const re of prefer) {
    const hit = pool.find((v) => re.test(v.name))
    if (hit) return hit
  }
  // 没命中偏好名，退而求其次：只要是自然/在线音色就行
  return pool.find((v) => NATURAL.test(v.name)) || null
}

/** 设置页「她的声音」→ 浏览器在线音色的对应（晓晓→Aria，云希→Andrew） */
const PROFILE_VOICE_MATCH: Record<string, { zh: RegExp; en: RegExp }> = {
  xiaoxiao: { zh: /xiaoxiao/i, en: /aria/i },
  yunxi: { zh: /yunxi/i, en: /andrew/i },
}

/** 音色偏好：她说中文/英文各用哪把声音。空 = 自动（推荐晓晓 / Aria） */
const voicePrefs = ref<{ zh: string; en: string }>({
  zh: readVoicePref('zh'),
  en: readVoicePref('en'),
})
const browserVoices = ref<SpeechSynthesisVoice[]>([])
const cloudVoices = ref<any[]>([])

const zhVoiceOptions = computed(() =>
  buildCallVoiceOptions(cloudVoices.value, browserVoices.value, 'zh')
)
const enVoiceOptions = computed(() =>
  buildCallVoiceOptions(cloudVoices.value, browserVoices.value, 'en')
)

function readVoicePref(lang: CallLang): string {
  try {
    const saved = localStorage.getItem('echo.call.voice.' + lang) || ''
    // 兼容旧版本存下来的裸浏览器音色名。
    return saved && !saved.startsWith('cloud:') && !saved.startsWith('browser:')
      ? `browser:${saved}`
      : saved
  } catch {
    return ''
  }
}

async function refreshVoices() {
  const [browser, catalog] = await Promise.all([
    loadVoices(),
    api.voices().catch(() => null),
  ])
  browserVoices.value = browser
  if (Array.isArray(catalog?.cloud)) cloudVoices.value = catalog.cloud
}
// Edge 的在线音色是异步填充的，挂载时先拉一次，展开下拉时再补一次
void refreshVoices()

function setVoicePref(lang: 'zh' | 'en', name: string) {
  voicePrefs.value[lang] = name
  try {
    localStorage.setItem('echo.call.voice.' + lang, name)
  } catch {
    /* 隐私模式忽略 */
  }
}

/**
 * 用浏览器自然语音朗读。
 * 2 秒内没真正出声就返回 null（在线音色首次出声可能稍慢，给足时间）。
 */
async function speakNatural(text: string, voice: SpeechSynthesisVoice): Promise<StreamHandle | null> {
  const synth = window.speechSynthesis
  synth.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.voice = voice
  u.lang = voice.lang
  u.rate = 1.05
  let finish!: () => void
  const done = new Promise<void>((r) => (finish = r))
  let stopped = false
  const handle: StreamHandle = {
    stop: () => {
      if (stopped) return
      stopped = true
      try {
        synth.cancel()
      } catch {
        /* noop */
      }
      finish()
    },
    progress: () => 0,
    done,
    speaking: () => !stopped,
  }
  const started = await new Promise<boolean>((resolve) => {
    let settled = false
    const settle = (ok: boolean) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(ok)
    }
    const timer = setTimeout(() => settle(false), 2000)
    u.onstart = () => {
      settle(true)
      if (bargeIn.value) armBargeIn()
    }
    u.onend = () => {
      settle(true)
      finish()
    }
    u.onerror = () => {
      settle(false)
      finish()
    }
    try {
      synth.speak(u)
    } catch {
      settle(false)
    }
  })
  if (!started) {
    handle.stop()
    return null
  }
  return handle
}

const router = useRouter()
const app = useApp()

const state = ref<'idle' | 'connecting' | 'talking' | 'listening' | 'thinking' | 'speaking'>('idle')
const callId = ref('')
const lines = ref<{ role: 'her' | 'me'; text: string; partial?: boolean; zh?: string }[]>([])
const draft = ref('')
const llmReady = ref(false)
const recording = ref<Awaited<ReturnType<typeof startRecording>>>(null)
const recognizer = ref<any>(null)
const recMode = ref<'browser' | 'server'>('browser')
const scroller = ref<HTMLElement | null>(null)
const bargeIn = ref(true)
const voiceHint = ref('')

let speech: StreamHandle | null = null
let vad: { stop: () => void } | null = null
let abortCtrl: AbortController | null = null

onMounted(async () => {
  recMode.value = createRecognizer(() => {}) ? 'browser' : 'server'
  // 提前加载语音列表，等方法第一次调用时能直接拿到 Edge 在线音色
  void loadVoices(800)
})

onBeforeUnmount(() => {
  cleanup()
  if (callId.value) api.callEnd(callId.value).catch(() => {})
})

function cleanup() {
  speech?.stop()
  speech = null
  // 浏览器语音不经过 speech 句柄时也要掐掉
  try {
    window.speechSynthesis?.cancel()
  } catch {
    /* noop */
  }
  vad?.stop()
  vad = null
  abortCtrl?.abort()
  abortCtrl = null
  stopRecording()
}

async function scrollDown() {
  await nextTick()
  scroller.value?.scrollTo({ top: scroller.value.scrollHeight, behavior: 'smooth' })
}

async function startCall() {
  state.value = 'connecting'
  try {
    const r = await api.callStart()
    callId.value = r.callId
    llmReady.value = r.llmReady
    const openingLine: { role: 'her'; text: string; partial?: boolean; zh?: string } = {
      role: 'her',
      text: r.opening,
    }
    lines.value = [openingLine]
    state.value = 'talking'
    await scrollDown()
    // 开场白也带中文翻译
    api
      .translate([r.opening])
      .then((tr: any) => {
        const zh = (Array.isArray(tr?.zh) ? tr.zh[0] : tr?.zh || '').trim()
        if (zh) openingLine.zh = zh
      })
      .catch(() => {})
    await sayIt(r.opening)
  } catch (e: any) {
    state.value = 'idle'
    alert('打不通：' + e.message)
  }
}

/**
 * 播一句她的发言。
 * 首选浏览器在线自然音色（Edge 里零延迟，中文=晓晓、英文=Aria）；
 * 浏览器没有自然音色（Chrome / 内置浏览器）时兜底走服务端同一批
 * 神经模型（purpose=call：中文晓晓、英文 Aria），不再静音。
 */
async function sayIt(text: string) {
  state.value = 'speaking'
  const lang = detectLang(text)
  const selectedServerVoice = callServerVoice(voicePrefs.value[lang])

  // ① 浏览器自然音色优先（零网络延迟）
  const voice = selectedServerVoice ? null : await pickNaturalVoice(text)
  if (voice) {
    voiceHint.value = ''
    const local = await speakNatural(text, voice)
    if (local) {
      speech = local
      await local.done
      if (state.value === 'speaking') state.value = 'talking'
      disarmVad()
      return
    }
    // 拿到了音色但浏览器没出声（极少数情况）→ 落到服务端兜底
  }

  // ② 服务端兜底：和 Edge 在线音色同一批神经模型，任何浏览器都有声
  const blob = await api.ttsPurpose(text, 'call', selectedServerVoice || undefined).catch(() => null)
  if (blob) {
    voiceHint.value = ''
    const remote = playBlobHandle(blob)
    speech = remote
    await remote.done
    if (state.value === 'speaking') state.value = 'talking'
    disarmVad()
    return
  }

  // ③ 两条路都不通才提示
  voiceHint.value =
    '没找到 Edge 在线自然音色，服务端语音也不可用，电话暂时没有声音。请用 Edge 浏览器打开，或在「设置 → 外观与动效」里检查语音配置。'
  if (state.value === 'speaking') state.value = 'talking'
  disarmVad()
}

/** 把服务端返回的音频包成 StreamHandle，接入现有的打断/状态机 */
function playBlobHandle(blob: Blob): StreamHandle {
  const url = URL.createObjectURL(blob)
  const audio = new Audio(url)
  let finish!: () => void
  const done = new Promise<void>((r) => (finish = r))
  let stopped = false
  const handle: StreamHandle = {
    stop: () => {
      if (stopped) return
      stopped = true
      try {
        audio.pause()
        audio.currentTime = 0
      } catch {
        /* noop */
      }
      finish()
      URL.revokeObjectURL(url)
    },
    progress: () => 0,
    done,
    speaking: () => !stopped,
  }
  audio.onended = () => {
    finish()
    URL.revokeObjectURL(url)
  }
  audio.onerror = () => finish()
  audio.play()
    .then(() => {
      if (bargeIn.value) armBargeIn()
    })
    .catch(() => finish())
  return handle
}

/** 她说话时监听：一检测到你开口就掐断她 */
async function armBargeIn() {
  if (vad) return
  vad = await createVoiceActivityDetector(async () => {
    speech?.stop()
    speech = null
    disarmVad()
    lines.value.push({ role: 'me', text: '（你开口了，她停下了）', partial: true })
    state.value = 'listening'
    await scrollDown()
    await listenOnce()
  })
}

function disarmVad() {
  vad?.stop()
  vad = null
}

/** 一次完整听写：说 → 停 → 识别 → 发给她 */
async function listenOnce() {
  if (recMode.value === 'browser') {
    const rec = createRecognizer(
      (text, final) => {
        draft.value = text
        if (final) {
          stopRecording()
          removePartial()
          if (text.trim()) send(text.trim())
          else state.value = 'talking'
        }
      },
      () => {
        if (state.value === 'listening') {
          state.value = 'talking'
          removePartial()
        }
      },
      'zh-CN'
    )
    if (rec) {
      recognizer.value = rec
      rec.start()
      return
    }
  }
  const r = await startRecording()
  if (!r) {
    state.value = 'talking'
    removePartial()
    return
  }
  recording.value = r
}

async function finishListening() {
  const rec = recording.value
  if (!rec) return
  recording.value = null
  const blob = await rec.stop()
  removePartial()
  if (blob.size < 1200) {
    state.value = 'talking'
    return
  }
  try {
    const b64 = await blobToBase64(blob)
    const res = await api.asr(b64, blob.type || 'audio/webm')
    if (res?.text?.trim()) send(res.text.trim())
    else {
      lines.value.push({ role: 'her', text: '（没听清，你再说一次？）' })
      state.value = 'talking'
    }
  } catch {
    state.value = 'talking'
  }
}

function removePartial() {
  const i = lines.value.findIndex((l) => l.partial)
  if (i >= 0) lines.value.splice(i, 1)
}

/** 发一句给她 */
async function send(text: string) {
  const t = text.trim()
  if (!t || !callId.value) return
  removePartial()
  lines.value.push({ role: 'me', text: t })
  draft.value = ''
  state.value = 'thinking'
  await scrollDown()

  abortCtrl = new AbortController()
  let reply = ''
  const herLine: { role: 'her'; text: string; partial?: boolean; zh?: string } = { role: 'her', text: '', partial: true }
  lines.value.push(herLine)

  try {
    await streamCall(
      callId.value,
      t,
      (e: any) => {
        if (e.type === 'delta') {
          reply += e.text
          herLine.text = reply
          scrollDown()
        } else if (e.type === 'error') {
          herLine.text = '（她那边断线了）'
          herLine.partial = false
          state.value = 'talking'
        }
      },
      abortCtrl.signal
    )
  } catch (e: any) {
    herLine.text = '（打不通：' + e.message + '）'
    herLine.partial = false
    state.value = 'talking'
    return
  } finally {
    abortCtrl = null
  }

  herLine.partial = false
  const clean = reply.replace(/\*\*(.+?)\*\*/g, '$1').replace(/[*_`#>]/g, '').trim()

  // 中文翻译：她说完后异步加载，字幕里多一行中文（不阻塞语音）
  if (clean) {
    api
      .translate([clean])
      .then((r: any) => {
        const zh = (Array.isArray(r?.zh) ? r.zh[0] : r?.zh || '').trim()
        if (zh) herLine.zh = zh
      })
      .catch(() => {})
    await sayIt(clean)
  } else {
    state.value = 'talking'
  }
}

// ── 手动按住说话 ──
async function micStart() {
  if (state.value === 'thinking') return
  speech?.stop()
  speech = null
  disarmVad()
  state.value = 'listening'
  lines.value.push({ role: 'me', text: '（说话中…）', partial: true })
  await listenOnce()
}

async function micStop() {
  if (state.value !== 'listening') return
  if (recMode.value === 'browser') {
    try { recognizer.value?.stop() } catch { /* noop */ }
    recognizer.value = null
    return
  }
  await finishListening()
}

function stopRecording() {
  try { recognizer.value?.stop() } catch { /* noop */ }
  recognizer.value = null
  recording.value = null
}

async function hangUp() {
  cleanup()
  if (callId.value) await api.callEnd(callId.value).catch(() => {})
  callId.value = ''
  state.value = 'idle'
  lines.value = []
  router.push('/chat')
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    if (draft.value.trim()) send(draft.value)
  }
}
</script>

<template>
  <div class="flex-1 flex flex-col overflow-hidden">
    <div class="flex-1 flex flex-col items-center px-5 pt-6 pb-4 max-w-md mx-auto w-full min-h-0">
      <!-- 顶部立绘：和首页同一只鲸鱼娘 -->
      <iframe
        src="/whale-musume.html?inline=1"
        title=""
        aria-hidden="true"
        scrolling="no"
        tabindex="-1"
        class="shrink-0 w-[124px] h-[154px] border-0 pointer-events-none -mt-2"
      ></iframe>

      <!-- 头部 -->
      <div class="flex items-center gap-3 w-full shrink-0">
        <button @click="hangUp" class="w-10 h-10 rounded-lg grid place-items-center text-soft hover:text-ink text-lg leading-none" aria-label="返回">←</button>
        <div class="flex-1 min-w-0">
          <div class="text-[15px] font-semibold">{{ app.companion?.name || 'Nova' }}</div>
          <div class="text-[10.5px] text-soft/70">
            {{ state === 'idle' ? '未接通'
              : state === 'connecting' ? '正在接通…'
              : state === 'speaking' ? '她说着呢（你开口就能插话）'
              : state === 'listening' ? '在听你说…'
              : state === 'thinking' ? '她在想…'
              : '通话中' }}
          </div>
        </div>
        <button v-if="state !== 'idle'" @click="hangUp"
                class="px-3 h-8 rounded-full text-[11.5px] text-accent border border-accent/35 hover:bg-accent/10 shrink-0">
          挂断
        </button>
      </div>

      <!-- 语音不可用时的提示：不放机械音，明确告诉用户怎么办 -->
      <div v-if="voiceHint" class="w-full mt-2 rounded-lg px-3 py-2 text-[10.5px] leading-relaxed text-amber-200/90 bg-amber-400/10 border border-amber-300/25 flex items-start gap-2">
        <span class="shrink-0">⚠️</span>
        <span class="flex-1">{{ voiceHint }}</span>
        <button @click="voiceHint = ''" class="shrink-0 text-amber-200/70 hover:text-amber-100 leading-none">×</button>
      </div>

      <!-- 音色偏好：服务端目录为主，浏览器有的在线音色作为补充 -->
      <div class="w-full mt-2 flex items-center gap-2 text-[10.5px] text-soft">
        <span class="shrink-0">她的声音</span>
        <select
          v-model="voicePrefs.zh"
          @change="setVoicePref('zh', voicePrefs.zh)"
          @focus="refreshVoices"
          class="flex-1 min-w-0 h-10 rounded-md bg-page border border-line px-2 text-[12px] text-ink"
          aria-label="中文音色"
        >
          <option value="">中文 · 自动（推荐晓晓）</option>
          <option v-for="v in zhVoiceOptions" :key="v.value" :value="v.value">{{ v.label }}</option>
        </select>
        <select
          v-model="voicePrefs.en"
          @change="setVoicePref('en', voicePrefs.en)"
          @focus="refreshVoices"
          class="flex-1 min-w-0 h-10 rounded-md bg-page border border-line px-2 text-[12px] text-ink"
          aria-label="英文音色"
        >
          <option value="">英文 · 自动（推荐 Aria）</option>
          <option v-for="v in enVoiceOptions" :key="v.value" :value="v.value">{{ v.label }}</option>
        </select>
      </div>

      <!-- 未接通 -->
      <div v-if="state === 'idle'" class="flex-1 flex flex-col items-center justify-center gap-5 w-full">
        <p class="text-[12.5px] text-soft text-center leading-relaxed max-w-[260px]">
          给她打个电话吧。随便聊，中文就行。她说话时你直接开口就能打断。
        </p>
        <button @click="startCall"
                class="h-12 px-8 rounded-full btn-ink text-[15px] font-semibold flex items-center gap-2">
          📞 打电话
        </button>
        <p v-if="app.runtime?.mock" class="text-[10px] text-accent/70 text-center leading-relaxed max-w-[280px]">
          当前为演示模式，尚未配置模型 key
        </p>
      </div>

      <!-- 通话中 -->
      <template v-else>
        <div ref="scroller" class="flex-1 min-h-0 overflow-y-auto no-scrollbar w-full space-y-2.5 pb-2">
          <div v-for="(l, i) in lines" :key="i"
               class="flex" :class="l.role === 'me' ? 'justify-end' : 'justify-start'">
            <div class="max-w-[82%] rounded-2xl px-3.5 py-2.5 text-[13.5px] leading-relaxed"
                 :class="[l.role === 'me' ? 'bg-accent/22 text-[#e6e2ff] rounded-br-sm' : 'text-[#e2e8f8] rounded-bl-sm',
                          l.partial ? 'opacity-70' : '']"
                 :style="l.role === 'her' ? 'background:rgba(255,255,255,.055); border:1px solid rgba(255,255,255,.08)' : ''">
              {{ l.text }}
              <!-- 她说的英文下面带中文翻译 -->
              <div v-if="l.role === 'her' && l.zh" class="mt-1 pt-1 border-t border-white/10 text-[11.5px] text-white/55">
                {{ l.zh }}
              </div>
            </div>
          </div>
          <div v-if="state === 'thinking'" class="text-[11px] text-soft/50 pl-1">对方正在输入…</div>
        </div>

        <div class="shrink-0 w-full pt-2 border-t border-white/8">
          <div class="flex items-end gap-2">
            <textarea v-model="draft" @keydown="onKey" rows="1"
                      class="flex-1 resize-none rounded-xl px-3 py-2.5 text-[13.5px] outline-none max-h-24"
                      placeholder="说点什么…（回车发送）"></textarea>
            <button v-if="draft.trim()" @click="send(draft)"
                    class="shrink-0 w-10 h-10 rounded-xl btn-ink grid place-items-center text-[15px]">↑</button>
            <button v-else
                    @mousedown="micStart" @mouseup="micStop" @mouseleave="state === 'listening' && micStop()"
                    @touchstart.prevent="micStart" @touchend.prevent="micStop"
                    class="shrink-0 w-10 h-10 rounded-xl grid place-items-center text-[17px] transition-colors"
                    :class="state === 'listening' ? 'bg-accent/25 text-accent animate-pulse' : 'border border-white/12 text-soft'">
              🎙️
            </button>
          </div>
          <div class="flex items-center justify-between mt-1.5 px-1">
            <p class="text-[9.5px] text-soft/40">按住麦克风说话 · 她说话时你开口就能插话</p>
            <label class="flex items-center gap-1 text-[9.5px] text-soft/50 cursor-pointer shrink-0">
              <input type="checkbox" v-model="bargeIn" class="accent-[#6E7FD6]" />
              可插话
            </label>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>
