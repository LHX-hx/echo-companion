<script setup lang="ts">
import { ref, onMounted, nextTick, watch, onBeforeUnmount, computed } from 'vue'
import { useRouter } from 'vue-router'
import { useApp } from '../stores/app'
import { streamChat, api } from '../lib/api'
import { speak, stopSpeaking, createRecognizer, startRecording, blobToBase64 } from '../lib/speech'
import { petLookOf } from '../lib/pet'
import MessageBubble from '../components/MessageBubble.vue'
import LevelBar from '../components/LevelBar.vue'
import ReportModal from '../components/ReportModal.vue'
import { useInstall } from '../lib/install'

const router = useRouter()
const app = useApp()
const petLook = computed(() => petLookOf(app.companion))

const input = ref('')
const scroller = ref<HTMLElement | null>(null)
const listening = ref(false)
/**
 * 自动朗读：**说话功能页默认开启**（用户 2026-11-04：这页叫「说话」，
 * 她的声音就是核心，「肯定要有声音的」）。
 * 其它页面（单词本/听写等练习页）仍然不自动出声，避免打扰做题。
 * 右上角「响/静」可以随时切，选择会记住。
 */
const autoSpeak = ref(localStorage.getItem('echo.chat.autoSpeak') !== '0')
const report = ref<any>(null)
const showReport = ref(false)
const ending = ref(false)
const recording = ref<{ stop: () => Promise<Blob> } | null>(null)
const recMode = ref<'browser' | 'server' | 'none'>('none')
const menu = ref(false)
const { canInstall, install } = useInstall()
let recognizer: any = null
let abortCtrl: AbortController | null = null

/** 已经留下的句子（按前 200 字比对，够用且不会误判） */
const savedTexts = ref(new Set<string>())
const justSaved = ref(false)
let savedTimer: any = null

onMounted(async () => {
  if (!app.sessionId) {
    await app.startSession()
  }
  recMode.value = createRecognizer(() => {}) ? 'browser' : 'server'
  await scrollToEnd()
  loadSaved()
  // 注意：开场不自动朗读——浏览器会拦截「无用户手势」的音频播放。
  // 用户点「听一遍」或发第一条消息后再朗读。
})

async function loadSaved() {
  try {
    const r = await api.saves()
    savedTexts.value = new Set((r.saves || []).map((s: any) => String(s.text || '').slice(0, 200)))
  } catch {
    /* 不影响聊天 */
  }
}

/** 把她说的一句话留下 → 进跟读池 */
async function onSave(text: string, msg: any) {
  const clean = stripMarkdown(String(text || '')).replace(/\s+/g, ' ').trim()
  if (!clean) return
  try {
    await api.addSave({ text: clean, kind: 'shadow', sessionId: app.sessionId })
    const next = new Set(savedTexts.value)
    next.add(clean.slice(0, 200))
    savedTexts.value = next
    justSaved.value = true
    clearTimeout(savedTimer)
    savedTimer = setTimeout(() => (justSaved.value = false), 2600)
    void msg
  } catch {
    /* 静默失败，不打断对话 */
  }
}
onBeforeUnmount(() => {
  stopSpeaking()
  abortCtrl?.abort()
})

watch(
  () => app.messages.length,
  () => scrollToEnd()
)

async function scrollToEnd() {
  await nextTick()
  const el = scroller.value
  if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
}

function stripMarkdown(s: string) {
  return s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/[*_`]/g, '')
}

/** 开/关自动朗读，并记住选择 */
function toggleAutoSpeak() {
  autoSpeak.value = !autoSpeak.value
  localStorage.setItem('echo.chat.autoSpeak', autoSpeak.value ? '1' : '0')
  // 关掉时把正在念的立刻停住
  if (!autoSpeak.value) {
    stopSpeaking()
    app.speakingId = ''
  }
}

function playLast() {
  const last = [...app.messages].reverse().find((m) => m.role === 'assistant' && !m.streaming)
  if (last) play(last.content, last.id)
}

async function play(text: string, id: string) {
  if (app.speakingId === id) {
    stopSpeaking()
    app.speakingId = ''
    return
  }
  app.speakingId = id
  await speak(stripMarkdown(text), {
    voice: app.currentVoice(),
    // 她念自己的英文回复：跟随声线配置（设置里挑的中文声线自动配同性别英文音色）
    ttsFetch: (t) => api.ttsPurpose(t, 'chat'),
    // 只有用户点了「听」才会走到这里，明确放行（TTS 请求耗时可能超过手势时间窗）
    force: true,
    onEnd: () => {
      if (app.speakingId === id) app.speakingId = ''
    },
  })
}

async function send(text?: string) {
  const content = (text ?? input.value).trim()
  if (!content || app.sending) return
  input.value = ''
  stopSpeaking()

  const userMsg = { id: 'u' + Date.now(), role: 'user' as const, content, correction: null }
  app.messages.push(userMsg)

  const botId = 'a' + Date.now()
  app.messages.push({ id: botId, role: 'assistant', content: '', streaming: true, correction: null })

  app.sending = true
  abortCtrl = new AbortController()
  let relationLeveledUp = false

  try {
    await streamChat(
      app.sessionId,
      content,
      (e) => {
        const bot = app.messages.find((m) => m.id === botId)
        if (!bot) return
        if (e.type === 'delta') {
          bot.content += e.text
          scrollToEnd()
        } else if (e.type === 'correction') {
          const u = app.messages.find((m) => m.id === userMsg.id)
          if (u) u.correction = e.correction
        } else if (e.type === 'words') {
          const u = app.messages.find((m) => m.id === userMsg.id)
          if (u) u.words = e.words
        } else if (e.type === 'relation') {
          app.level = e.relation.level
          if (e.relation.leveledUp) relationLeveledUp = true
        } else if (e.type === 'error') {
          bot.content = bot.content || `（连接出错：${e.message}）`
        }
      },
      abortCtrl.signal
    )
  } catch (e: any) {
    const bot = app.messages.find((m) => m.id === botId)
    if (bot && !bot.content) bot.content = `（出错了：${e.message}）`
  } finally {
    const bot = app.messages.find((m) => m.id === botId)
    if (bot) bot.streaming = false
    app.sending = false
    abortCtrl = null
    scrollToEnd()

    if (bot?.content) {
      /**
       * 说话页默认自动朗读（用户 2026-11-04：这页叫「说话」，声音是核心）。
       * 音色跟随「她的声音」配置：英文回复用配对的美式音色（晓晓→Aria，云希→Andrew），
       * 发音都是云端英文母语模型，保证准确。
       * 右上角「响/静」可随时关，选择会记住。
       */
      if (autoSpeak.value) play(bot.content, bot.id)
      // 升级提示：关系成长要可见
      if (relationLeveledUp) {
        const lv = app.level
        app.messages.push({
          id: 'sys' + Date.now(),
          role: 'assistant',
          content: `— ${app.companion?.name || 'Nova'} 和你更熟了一点（${lv?.name}）—`,
        })
        window.dispatchEvent(new CustomEvent('echo:pet-say', { detail: 'proud' }))
      }
      // 这一轮说得够多，她替你高兴
      const mine = app.messages.filter((m) => m.role === 'user').length
      if (!relationLeveledUp && mine > 0 && mine % 8 === 0) {
        window.dispatchEvent(new CustomEvent('echo:pet-say', { detail: 'proud' }))
      }
    }
  }
}

// ── 语音输入 ──
function toggleMic() {
  if (listening.value) {
    stopListening()
    return
  }
  if (recMode.value === 'browser') startBrowserSTT()
  else startServerSTT()
}

function startBrowserSTT() {
  const rec = createRecognizer(
    (text, final) => {
      input.value = text
      if (final) {
        stopListening()
        if (text.trim()) send(text.trim())
      }
    },
    () => (listening.value = false)
  )
  if (!rec) {
    recMode.value = 'server'
    return startServerSTT()
  }
  recognizer = rec
  listening.value = true
  rec.start()
}

function stopListening() {
  listening.value = false
  try {
    recognizer?.stop()
  } catch {
    /* noop */
  }
  recognizer = null
}

async function startServerSTT() {
  const r = await startRecording()
  if (!r) {
    input.value = ''
    alert('麦克风不可用，请手动输入')
    return
  }
  recording.value = r
  listening.value = true
}

async function finishServerSTT() {
  if (!recording.value) return
  listening.value = false
  const blob = await recording.value.stop()
  recording.value = null
  if (blob.size < 1200) return
  try {
    const b64 = await blobToBase64(blob)
    const res = await api.asr(b64, blob.type || 'audio/webm')
    if (res?.text) send(res.text)
    else alert('没听清，再说一次？')
  } catch (e: any) {
    alert('识别失败：' + e.message)
  }
}

function micDown() {
  if (recMode.value === 'server') {
    toggleMic()
  }
}

// ── 结束会话 ──
async function endAndReview() {
  if (ending.value) return
  ending.value = true
  stopSpeaking()
  try {
    report.value = await app.endSession()
    showReport.value = true
  } finally {
    ending.value = false
  }
}

function backToChat() {
  showReport.value = false
  app.messages = []
  app.topics = []
  app.sessionId = ''
  app.scenario = null
  router.push('/')
}

function toCards() {
  showReport.value = false
  router.push('/learn')
}
</script>

<template>
  <div class="flex-1 flex flex-col min-h-0 overflow-hidden">
    <!-- 顶栏：像本子的一页的页眉 -->
    <header class="shrink-0 px-4 pt-3.5 pb-2.5 safe-t bar-paper border-b">
      <div class="flex items-center gap-3 max-w-4xl mx-auto w-full">
        <button
          @click="router.push('/')"
          class="w-10 h-10 rounded-lg grid place-items-center text-soft hover:text-ink hover:bg-[rgba(245,242,255,0.08)] text-lg leading-none shrink-0 transition-colors"
          aria-label="返回今日学习"
        >←</button>

        <div class="relative shrink-0">
          <img
            :src="petLook.chibi"
            alt="Nova 头像"
            class="w-9 h-9 rounded-full object-cover object-top border border-line"
          />
        </div>

        <div class="min-w-0 flex-1">
          <div class="flex items-baseline gap-1.5">
            <span class="text-[16px]">{{ app.companion?.name || 'Nova' }}</span>
            <span class="text-[12px] text-faint">{{ app.levelName }}</span>
          </div>
          <div class="mt-1.5"><LevelBar :pct="app.xpPct" /></div>
        </div>

        <button
          @click="toggleAutoSpeak"
          class="shrink-0 w-10 h-10 rounded-lg grid place-items-center text-[13px] border transition-colors"
          :class="autoSpeak ? 'border-accent/60 text-accent bg-accent/10' : 'border-line text-faint'"
          :title="autoSpeak ? '自动朗读已开（点一下关掉）' : '自动朗读已关（点一下开启）'"
        >
          {{ autoSpeak ? '响' : '静' }}
        </button>
        <button
          @click="endAndReview"
          :disabled="ending || app.messages.length < 2"
          class="shrink-0 text-[13px] px-3 h-10 rounded-lg border border-line text-soft
                 disabled:opacity-35 hover:text-ink hover:border-rule transition-colors"
        >
          {{ ending ? '…' : '复盘' }}
        </button>
        <button @click="menu = true" class="shrink-0 w-10 h-10 rounded-lg text-soft hover:text-ink hover:bg-[rgba(245,242,255,0.08)] text-[19px] leading-none transition-colors">⋯</button>
      </div>
    </header>

    <!-- 场景模式：顶部目标条（像贴在页边的便签） -->
    <div v-if="app.scenario" class="shrink-0 px-4 pt-2.5 pb-1 max-w-4xl mx-auto w-full">
      <div class="slip rounded-lg px-3 py-2 flex items-center gap-2.5">
        <span class="text-[15px] shrink-0">{{ app.scenario.emoji }}</span>
        <div class="min-w-0 flex-1">
          <div class="flex items-baseline gap-1.5">
            <span class="text-[13px] text-ink">{{ app.scenario.title }}</span>
            <span class="text-[11px] text-faint">· {{ app.scenario.goals.length }} 个目标</span>
          </div>
          <p class="text-[12px] text-soft mt-0.5 truncate">{{ app.scenario.goals.join(' / ') }}</p>
        </div>
        <button @click="menu = true" class="shrink-0 text-[12px] px-2.5 py-1 rounded border border-line text-soft">
          提示
        </button>
      </div>
    </div>

    <!-- 消息区 -->
    <div ref="scroller" class="flex-1 overflow-y-auto no-scrollbar px-4 pt-6 pb-6 max-[900px]:pb-56">
      <!-- 窄屏(≤900px)时桌宠悬浮在右下,底部多留 224px 让最后几条消息能从她身下滚出来 -->
      <div class="max-w-4xl mx-auto space-y-5">
        <MessageBubble
          v-for="m in app.messages"
          :key="m.id"
          :msg="m"
          :speaking="app.speakingId === m.id"
          :saved="savedTexts.has((m.content || '').slice(0, 200))"
          @play="play"
          @save="onSave"
        />

        <!-- 刚收藏时的确认：不弹 toast，就在原地留一行手写 -->
        <div v-if="justSaved" class="hand text-[11.5px] text-moss pl-3.5 msg-in">
          留下了 · 去短句跟读里念它
        </div>

        <!-- 话题卡（只在刚开场显示）：像本子上的三个引子 -->
        <div v-if="app.topics.length && app.messages.length <= 1" class="pt-3">
          <div class="flex items-center gap-3 mb-3">
            <span class="text-[12px] text-faint">或者从这儿开始</span>
            <div class="rule-dashed flex-1"></div>
          </div>
          <div class="space-y-2">
            <button
              v-for="t in app.topics"
              :key="t.label"
              @click="send(t.prompt)"
              class="w-full text-left px-4 py-3 rounded-xl border border-line hover:border-accent/40
                     hover:bg-[rgba(138,86,230,0.14)] transition-colors group"
            >
              <div class="flex items-baseline gap-3">
                <div class="min-w-0 flex-1">
                  <div class="text-[14px] text-ink">{{ t.label }}</div>
                  <div class="text-[13px] text-soft mt-0.5 prose-en truncate">{{ t.prompt }}</div>
                </div>
                <span class="shrink-0 text-[11px] text-faint/60 group-hover:text-accent group-hover:translate-x-0.5 transition-all">→</span>
              </div>
            </button>
          </div>
        </div>

        <div v-if="app.sending && !app.messages.some((m) => m.streaming && m.content)" class="flex gap-1 pl-1 pt-1">
          <span class="w-1.5 h-1.5 rounded-full bg-soft/60 breathe" style="animation-delay: 0ms"></span>
          <span class="w-1.5 h-1.5 rounded-full bg-soft/60 breathe" style="animation-delay: 160ms"></span>
          <span class="w-1.5 h-1.5 rounded-full bg-soft/60 breathe" style="animation-delay: 320ms"></span>
        </div>
      </div>
    </div>

    <!-- 输入区：像在本子底部留的一行空白 -->
    <div class="shrink-0 bar-paper border-t px-4 pt-3 pb-3 safe-b">
      <div class="max-w-4xl mx-auto">
        <div class="flex items-end gap-2">
          <button
            @click="toggleMic"
            @mousedown="micDown"
            class="shrink-0 w-11 h-11 rounded-xl grid place-items-center transition-all border"
            :class="listening
              ? 'bg-accent/10 border-accent text-accent'
              : 'border-line text-soft hover:text-ink hover:border-rule'"
          >
            <span v-if="listening" class="w-3 h-3 rounded-[2px] bg-accent animate-pulse"></span>
            <span v-else class="text-[15px]">🎙</span>
          </button>

          <textarea
            v-model="input"
            rows="1"
            placeholder="用英语说点什么…"
            class="flex-1 resize-none max-h-32 px-4 py-3 rounded-xl text-[15px] leading-snug input-paper"
            @keydown.enter.exact.prevent="input.trim() && send()"
          ></textarea>

          <button
            v-if="listening && recMode === 'server'"
            @click="finishServerSTT"
            class="shrink-0 h-11 px-4 rounded-xl btn-ink text-[13px]"
          >
            说完了
          </button>
          <button
            v-else
            @click="send()"
            :disabled="!input.trim() || app.sending"
            class="shrink-0 w-11 h-11 rounded-xl grid place-items-center text-[15px] transition-all disabled:opacity-25"
            :class="input.trim() ? 'btn-ink' : 'border border-line text-faint'"
          >
            ↑
          </button>
        </div>

        <p class="mt-2 text-center text-[12px] text-faint/90 flex items-center justify-center gap-1.5">
          <template v-if="listening">
            <span class="eq" style="height:9px"><i style="animation-delay:0ms"></i><i style="animation-delay:120ms"></i><i style="animation-delay:240ms"></i></span>
            在听…
          </template>
          <template v-else-if="app.runtime?.mock">
            <span class="w-1 h-1 rounded-full bg-accent/70"></span>
            演示模式 · 还没接模型
          </template>
          <template v-else>不用说得对，说出来就行</template>
        </p>
      </div>
    </div>

    <ReportModal v-if="showReport" :report="report" @close="backToChat" @cards="toCards" />

    <!-- 更多：像翻到本子最后的索引 -->
    <div v-if="menu" class="fixed inset-0 z-40 bg-black/55 backdrop-blur-[2px]" @click.self="menu = false">
      <div class="absolute right-4 top-16 w-52 rounded-xl sheet overflow-hidden msg-in">
        <template v-if="app.scenario">
          <div class="px-4 py-3 border-b border-line">
            <p class="text-[9.5px] tracking-[0.16em] text-faint uppercase mb-2">可以这么说</p>
            <p v-for="(h, i) in app.scenario.hints" :key="i"
               class="text-[11.5px] text-soft prose-en py-0.5">· {{ h }}</p>
          </div>
          <button
            @click="menu = false; endAndReview()"
            class="w-full text-left px-4 py-3 text-[13px] text-accent hover:bg-[rgba(138,86,230,0.14)] transition-colors"
          >
            结束这局并复盘
          </button>
        </template>

        <template v-else>
          <button
            @click="menu = false; router.push('/learn')"
            class="w-full text-left px-4 py-3 text-[13px] border-b border-line hover:bg-[rgba(138,86,230,0.14)] transition-colors flex items-center justify-between"
          >
            学习中心
            <span v-if="app.cards.due" class="text-[10px] px-1.5 py-0.5 rounded-full border border-line text-soft">{{ app.cards.due }}</span>
          </button>
        </template>
        <button @click="menu = false; router.push('/memory')" class="w-full text-left px-4 py-3 text-[13px] border-b border-line hover:bg-[rgba(138,86,230,0.14)] transition-colors">
          她记得的
        </button>
        <button @click="menu = false; router.push('/settings?tab=me')" class="w-full text-left px-4 py-3 text-[13px] hover:bg-[rgba(138,86,230,0.14)] transition-colors" :class="canInstall ? 'border-b border-line' : ''">
          你的样子
        </button>
        <button v-if="canInstall" @click="menu = false; install()" class="w-full text-left px-4 py-3 text-[13px] text-accent hover:bg-[rgba(138,86,230,0.14)] transition-colors">
          装到桌面
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 聊天气泡：不用气泡框，用「谁说的话 + 内容」的排版区分 */
</style>
