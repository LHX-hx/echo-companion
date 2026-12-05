<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../lib/api'
import { speak, stopSpeaking } from '../lib/speech'
import { useApp } from '../stores/app'

const router = useRouter()
const app = useApp()

const loading = ref(true)
const busy = ref(false)
const error = ref('')
const current = ref<any>(null)
const history = ref<any[]>([])
const savedParagraphs = ref<string[]>([])

const paragraphs = computed(() => {
  const body = String(current.value?.letter?.body || '')
  return body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
})

async function load() {
  loading.value = true
  error.value = ''
  try {
    const [cur, hist] = await Promise.all([api.currentLetter(), api.letters()])
    current.value = cur
    history.value = hist?.letters || []
    if (cur?.letter?.id && !cur.letter.read_at) {
      api.markLetterRead(cur.letter.id).catch(() => {})
    }
  } catch (e: any) {
    error.value = e?.message || '这封信暂时没取到'
  } finally {
    loading.value = false
  }
}

function readLetter() {
  const body = current.value?.letter?.body || ''
  if (!body) return
  stopSpeaking()
  speak(body, {
    voice: app.voiceId || current.value?.companion?.voice,
    ttsFetch: api.tts,
    force: true,
  })
}

async function regenerate() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const r = await api.regenerateLetter()
    current.value = { ...current.value, ...r }
    savedParagraphs.value = []
    await loadHistoryOnly()
  } catch (e: any) {
    error.value = e?.message || '重写失败'
  } finally {
    busy.value = false
  }
}

async function loadHistoryOnly() {
  try {
    const hist = await api.letters()
    history.value = hist?.letters || []
  } catch {
    /* 历史信件不影响当前阅读 */
  }
}

async function saveParagraph(p: string) {
  if (!p || savedParagraphs.value.includes(p)) return
  try {
    await api.addSave({ kind: 'shadow', text: p, note: '来自每周成长信' })
    savedParagraphs.value = [...savedParagraphs.value, p]
  } catch (e: any) {
    error.value = e?.message || '没留下这句'
  }
}

function openLetter(item: any) {
  current.value = { ...current.value, letter: item, week: item.week_start }
  savedParagraphs.value = []
  if (item.id && !item.read_at) api.markLetterRead(item.id).catch(() => {})
}

function fmtWeek(s: string) {
  return s ? s.replaceAll('-', '.') : ''
}

onMounted(load)
</script>

<template>
  <div class="flex-1 overflow-y-auto no-scrollbar">
    <div class="w-full max-w-4xl mx-auto px-5 md:px-8 pb-28 md:pb-12">
      <header class="pt-7 md:pt-10 pb-6 flex items-start justify-between gap-5">
        <div>
          <p class="text-[11px] tracking-[0.2em] text-accent uppercase">Weekly letter</p>
          <h1 class="text-[32px] leading-tight text-ink mt-2">每周一信</h1>
          <p class="text-[14px] text-soft mt-2">不是周报。是她这周真的注意到的一件事。</p>
        </div>
        <button
          @click="router.push('/today')"
          class="shrink-0 w-10 h-10 rounded-lg border border-line text-soft hover:text-ink"
          aria-label="返回今日学习"
        >←</button>
      </header>

      <div v-if="loading" class="py-24 text-center text-[13px] text-faint breathe">她正在写这周的信…</div>

      <template v-else-if="current?.letter">
        <article
          class="rounded-[22px] px-6 py-7 md:px-10 md:py-9 shadow-xl"
          style="background: #f4f1e7; color: #191525"
        >
          <div class="flex items-start justify-between gap-4 border-b border-[#d7d0be] pb-4">
            <div>
              <p class="text-[10px] tracking-[0.18em] uppercase text-[#7f7565]">{{ fmtWeek(current.week) }} · WEEKLY</p>
              <p class="text-[15px] text-[#4c4359] mt-1">给 {{ app.profile?.user_name || '你' }}</p>
            </div>
            <span class="text-[11px] text-[#7f7565]">{{ current.companion?.name || 'Nova' }}</span>
          </div>

          <div class="mt-6 space-y-5">
            <div
              v-for="(p, i) in paragraphs"
              :key="i"
              class="group relative"
            >
              <p class="prose-en text-[17px] md:text-[19px] leading-[1.85] whitespace-pre-wrap">{{ p }}</p>
              <button
                v-if="/[A-Za-z]{8,}/.test(p)"
                @click="saveParagraph(p)"
                :disabled="savedParagraphs.includes(p)"
                class="mt-2 text-[11px] text-[#7a6640] hover:text-[#382b17] disabled:opacity-50"
              >
                {{ savedParagraphs.includes(p) ? '✓ 已留下' : '留下这段，之后跟读' }}
              </button>
            </div>
          </div>

          <div class="mt-8 pt-4 border-t border-[#d7d0be] flex flex-wrap gap-2.5">
            <button class="btn-ink px-4 text-[13px] rounded-lg" @click="readLetter">听她读</button>
            <button
              class="min-h-11 px-4 rounded-lg border border-[#b8ac95] text-[13px] text-[#43384f] bg-[#f4f1e7] hover:bg-[#ece6d7] transition-colors"
              @click="router.push('/chat')"
            >回她一句</button>
            <button
              class="min-h-11 px-4 rounded-lg border border-[#b8ac95] text-[13px] text-[#43384f] bg-[#f4f1e7] hover:bg-[#ece6d7] transition-colors disabled:opacity-50"
              :disabled="busy"
              @click="regenerate"
            >{{ busy ? '重写中…' : '换个说法' }}</button>
          </div>
        </article>

        <p v-if="error" class="mt-3 text-[12px] text-red-300">{{ error }}</p>
      </template>

      <div v-else class="sheet p-6">
        <p class="text-[15px] text-ink">这周的信还没写出来。</p>
        <p class="text-[13px] text-soft mt-2">先聊两句，再回来看看。</p>
        <button class="btn-ink px-4 text-[13px] mt-4 rounded-lg" @click="router.push('/chat')">去找她说两句</button>
      </div>

      <section v-if="history.length > 1" class="mt-8">
        <div class="flex items-baseline justify-between">
          <h2 class="text-[15px] text-ink">以前的信</h2>
          <span class="text-[11.5px] text-faint">{{ history.length }} 封</span>
        </div>
        <div class="mt-3 grid sm:grid-cols-2 gap-2.5">
          <button
            v-for="l in history"
            :key="l.id"
            class="slip text-left p-4 hover:border-accent/40 transition-colors"
            @click="openLetter(l)"
          >
            <span class="text-[11px] text-faint">{{ fmtWeek(l.week_start) }}</span>
            <p class="prose-en text-[13px] text-soft mt-2 line-clamp-2">{{ l.body.split(/\n{2,}/)[0] }}</p>
          </button>
        </div>
      </section>
    </div>
  </div>
</template>
