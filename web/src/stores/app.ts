import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { api, clearToken, resetSession, verifySession } from '../lib/api'

export interface Msg {
  id: string
  role: 'user' | 'assistant'
  content: string
  streaming?: boolean
  correction?: { original: string; better: string; why: string } | null
  words?: { word: string; meaning: string; phonetic?: string }[]
}

export interface Level {
  level: number
  name: string
  title: string
  min: number
  xp: number
  next: { level: number; name: string; min: number } | null
}

export const useApp = defineStore('app', () => {
  const ready = ref(false)
  // 登录态以服务端会话为准。Cookie 可能有效但 localStorage 已被清空，
  // 不能再用本地 token 是否存在来决定是否挂载应用外壳。
  const authed = ref(false)
  const me = ref<any>(null)
  const level = ref<Level | null>(null)
  const companion = ref<any>(null)
  const profile = ref<any>(null)
  const cards = ref<{ total: number; due: number; learned: number }>({ total: 0, due: 0, learned: 0 })
  const runtime = ref<any>(null)
  /** 桌宠是否开启（服务端持久化，换设备也记得） */
  const petOn = ref(false)

  const sessionId = ref('')
  const messages = ref<Msg[]>([])
  const topics = ref<any[]>([])
  const scenario = ref<any>(null)
  const sending = ref(false)
  const speakingId = ref('')
  const opening = ref('')
  /** 用户挑的音色 id（空 = 跟角色走） */
  const voiceId = ref('')
  /** 声音是否可用（服务端 TTS 通了才为真） */
  const voiceReady = ref(false)
  /** 可选音色列表（来自 /api/pet/voices） */
  const gsvVoices = ref<any[]>([])

  const levelName = computed(() => level.value?.name || '陌生')
  const xpPct = computed(() => {
    const l = level.value
    if (!l) return 0
    if (!l.next) return 100
    return Math.round(((l.xp - l.min) / (l.next.min - l.min)) * 100)
  })

  async function boot() {
    try {
      runtime.value = await api.health()
      voiceReady.value = !!runtime.value?.ttsAvailable
    } catch {
      runtime.value = { llm: 'offline', mock: true }
      voiceReady.value = false
    }
    // 拉一次可选音色（失败不影响启动）
    try {
      const v = await api.petVoices()
      gsvVoices.value = v?.prompts || []
    } catch {
      gsvVoices.value = []
    }
    try {
      if (await verifySession()) {
        await loadMe()
        authed.value = true
        // Cookie 已足够维持会话，清掉兼容期遗留的明文 token。
        clearToken()
      }
    } catch {
      clearToken()
      authed.value = false
    }
    ready.value = true
  }

  async function loadMe() {
    const data = await api.me()
    me.value = data
    profile.value = data.profile
    companion.value = data.companion
    level.value = data.relation.level
    cards.value = data.cards
    voiceId.value = data.voiceId || ''
    petOn.value = !!data.petOn
    return data
  }

  async function login(email: string, password: string) {
    await api.login(email, password)
    authed.value = true
    await loadMe()
  }

  async function register(email: string, password: string) {
    await api.register(email, password)
    authed.value = true
    await loadMe()
  }

  function logout() {
    // 服务端清 httpOnly cookie；本地 token 与状态一并清掉。
    // 不 await：就算请求失败，本地也照常登出。
    api.logout().catch(() => {})
    clearToken()
    resetSession()
    authed.value = false
    me.value = null
    messages.value = []
    sessionId.value = ''
  }

  async function saveProfile(patch: Record<string, string>) {
    const r = await api.updateProfile(patch)
    profile.value = r.profile
    if (r.profile.companion_id || patch.voice_id !== undefined) {
      const data = await api.me()
      companion.value = data.companion
      voiceId.value = data.voiceId || ''
    }
    return r.profile
  }

  /** 单独换音色（不动角色） */
  async function setVoice(id: string) {
    voiceId.value = id
    await saveProfile({ voice_id: id })
    return id
  }

  /** 当前实际生效的音色 id（默认 GPT-SoVITS 本地音色，gsv: 前缀服务端识别） */
  function currentVoice(): string {
    return voiceId.value || 'gsv'
  }

  /** 切换音色（存服务端 profile，换设备也记得） */
  async function setGsvVoice(id: string) {
    voiceId.value = id ? `gsv:${id}` : ''
    try {
      await saveProfile({ voice_id: voiceId.value })
    } catch {
      /* 存不上也不影响本次使用 */
    }
    return voiceId.value
  }

  async function startSession(scenarioId?: string) {
    const r = await api.startSession(scenarioId)
    sessionId.value = r.sessionId
    opening.value = r.opening
    topics.value = r.topics || []
    scenario.value = r.scenario || null
    level.value = r.level
    if (r.companion) companion.value = r.companion
    messages.value = [{ id: 'open', role: 'assistant', content: r.opening }]
    return r
  }

  async function endSession() {
    if (!sessionId.value) return null
    const r = await api.endSession(sessionId.value)
    level.value = r.relation.level
    cards.value = r.cardStats
    sessionId.value = ''
    return r
  }

  async function refreshCards() {
    const r = await api.cards()
    cards.value = r.stats
    return r
  }

  return {
    ready, authed, me, level, companion, profile, cards, runtime,
    sessionId, messages, topics, scenario, sending, speakingId, opening,
    voiceId, voiceReady, petOn, gsvVoices,
    levelName, xpPct,
    boot, loadMe, login, register, logout, saveProfile, setVoice, setGsvVoice, currentVoice,
    startSession, endSession, refreshCards,
  }
})
