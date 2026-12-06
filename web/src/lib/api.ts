/**
 * 登录凭证：现在主要靠 httpOnly cookie（服务端 Set-Cookie）。
 * localStorage 里的 token 只是兼容期遗留——老标签页/未刷新页面还在用它，
 * 服务端两种都认。新代码不要再依赖它判断登录态。
 */
const TOKEN_KEY = 'echo.token'

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || ''
}
export function setToken(t: string) {
  localStorage.setItem(TOKEN_KEY, t)
}
export function clearToken() {
  localStorage.removeItem(TOKEN_KEY)
}

/**
 * 登录态以服务器为准：本地 token 只是附带凭证，可能已经过期。
 * 命中过 401 之后仍会重新问（不缓存失败），避免刚注册完被误拦。
 */
let sessionVerified = false

export async function verifySession(): Promise<boolean> {
  if (sessionVerified) return true
  try {
    const token = getToken()
    const res = await fetch('/api/me', {
      credentials: 'include',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    sessionVerified = res.ok
    return sessionVerified
  } catch {
    return false
  }
}

export function resetSession() {
  sessionVerified = false
}

/**
 * 统一的请求封装。
 *
 * 凭证走 cookie：`credentials: 'include'` 让浏览器自动带上 httpOnly 的
 * 会话 cookie，JS 读不到 → XSS 偷不走；SameSite=Lax → 跨站 POST 不带。
 * 兼容期仍然附带 Authorization 头（服务端两种都认）。
 */
async function req<T = any>(path: string, opts: RequestInit = {}): Promise<T> {
  const token = getToken()
  const res = await fetch(path, {
    ...opts,
    credentials: 'include',
    headers: {
      // 有 body 且不是 FormData 时按 JSON 发；FormData 让浏览器自己定 boundary
      ...(opts.body && !(opts.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.headers || {}),
    },
  })
  if (!res.ok) {
    // 登录态失效：清掉本地遗留 token 并回登录页，记录原地址方便跳回
    if (res.status === 401) {
      clearToken()
      const next = location.pathname + location.search
      if (!location.pathname.startsWith('/auth')) {
        location.replace(`/auth?next=${encodeURIComponent(next)}`)
      }
      throw new Error('登录已过期，请重新登录')
    }
    let msg = `请求失败 ${res.status}`
    try {
      const j = await res.json()
      msg = j.error || msg
    } catch {
      /* ignore */
    }
    throw new Error(msg)
  }
  if (res.status === 204) return undefined as T
  return res.json()
}

/** 朗读音频：purpose 决定音色——en-practice/听写=女声 Aria，shadow=男声 Andrew（服务端固定，见 /api/tts） */
async function ttsPurposeFetch(text: string, purpose: string, voice?: string): Promise<Blob | null> {
  const res = await fetch('/api/tts', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    // 只有电话页会显式传云端 voice；练习朗读仍由服务端固定音色。
    body: JSON.stringify({ text, purpose, ...(voice ? { voice } : {}) }),
  })
  if (!res.ok) return null
  return res.blob()
}

export const api = {
  health: () => req('/api/health'),
  voices: () => req('/api/voices'),
  companions: () => req('/api/companions'),

  register: (email: string, password: string) =>
    req('/api/auth/register', { method: 'POST', body: JSON.stringify({ email, password }) }),
  login: (email: string, password: string) =>
    req('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  logout: () => req('/api/auth/logout', { method: 'POST' }),
  me: () => req('/api/me'),
  updateProfile: (patch: Record<string, string>) =>
    req('/api/profile', { method: 'PUT', body: JSON.stringify(patch) }),

  // 每日签到：GET 查状态，POST 领取
  checkin: () => req('/api/checkin'),
  claimCheckin: () => req('/api/checkin', { method: 'POST' }),
  setUsername: (username: string) =>
    req('/api/profile/username', { method: 'PUT', body: JSON.stringify({ username }) }),

  /** 学习同伴近况：只交换聚合学习数据，不排名 */
  friends: () => req('/api/friends'),
  addFriend: (username: string) =>
    req('/api/friends', { method: 'POST', body: JSON.stringify({ username }) }),
  removeFriend: (id: string) => req(`/api/friends/${id}`, { method: 'DELETE' }),

  // 改密码：凭旧密码换新密码
  setPassword: (oldPassword: string, newPassword: string) =>
    req('/api/auth/password', {
      method: 'PUT',
      body: JSON.stringify({ oldPassword, newPassword }),
    }),

  startSession: (scenarioId?: string) =>
    req('/api/session/start', {
      method: 'POST',
      ...(scenarioId ? { body: JSON.stringify({ scenarioId }) } : {}),
    }),
  endSession: (sessionId: string) =>
    req('/api/session/end', { method: 'POST', body: JSON.stringify({ sessionId }) }),

  scenarios: () => req('/api/scenarios'),
  goals: () => req('/api/goals'),
  /** 目标专属方案（含该目标词域进度） */
  plan: () => req('/api/plan'),

  cards: () => req('/api/cards'),
  reviewCard: (cardId: string, grade: number) =>
    req('/api/cards/review', { method: 'POST', body: JSON.stringify({ cardId, grade }) }),

  words: () => req('/api/words'),
  addWord: (payload: Record<string, string>) =>
    req('/api/words', { method: 'POST', body: JSON.stringify(payload) }),
  reviewWord: (wordId: string, grade: number) =>
    req('/api/words/review', { method: 'POST', body: JSON.stringify({ wordId, grade }) }),
  deleteWord: (id: string) => req(`/api/words/${id}`, { method: 'DELETE' }),
  dictation: (size = 10) => req(`/api/words/dictation?size=${size}`),
  checkSpelling: (wordId: string, attempt: string) =>
    req('/api/words/dictation', { method: 'POST', body: JSON.stringify({ wordId, attempt }) }),

  shadow: () => req('/api/shadow'),
  submitShadow: (target: string, heard: string, saveId?: string) =>
    req('/api/shadow', { method: 'POST', body: JSON.stringify({ target, heard, ...(saveId ? { saveId } : {}) }) }),

  translate: (texts: string[]) =>
    req('/api/translate', { method: 'POST', body: JSON.stringify({ texts }) }),

  /** 让桌宠说一句；audio=1 时返回 base64 音频 */
  petSay: (payload: Record<string, any>) =>
    req('/api/pet/say', { method: 'POST', body: JSON.stringify(payload) }),
  petLines: () => req('/api/pet/lines'),
  /** 桌宠小脾气台词（做题/浏览时点她） */
  petSassy: (scene: string) => req(`/api/pet/sassy?scene=${encodeURIComponent(scene)}`),
  /** 可选音色列表 */
  petVoices: () => req('/api/pet/voices'),

  /** 电话模式 */
  callStart: () => req('/api/call/start', { method: 'POST', body: '{}' }),
  callEnd: (callId: string) =>
    req('/api/call/end', { method: 'POST', body: JSON.stringify({ callId }) }),

  /** 每日学习提醒状态 */
  reminder: () => req('/api/reminder'),
  saveReminder: (patch: { on?: boolean; time?: string }) =>
    req('/api/reminder', { method: 'PUT', body: JSON.stringify(patch) }),

  /** 每周成长信 */
  currentLetter: () => req('/api/letters/current'),
  letters: () => req('/api/letters'),
  markLetterRead: (id: string) =>
    req(`/api/letters/${id}/read`, { method: 'POST', body: '{}' }),
  regenerateLetter: () =>
    req('/api/letters/regenerate', { method: 'POST', body: '{}' }),

  /** 数据管理：导出与分类清空 */
  dataSummary: () => req('/api/data/summary'),
  dataExport: () => req('/api/data/export'),
  dataPurge: (scope: string, confirm: string) =>
    req('/api/data/purge', { method: 'POST', body: JSON.stringify({ scope, confirm }) }),

  /** 第三方 API 接入 */
  providerPresets: () => req('/api/providers/presets'),
  providerSettings: () => req('/api/providers'),
  saveProvider: (capability: string, payload: Record<string, any>) =>
    req(`/api/providers/${capability}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteProvider: (capability: string) => req(`/api/providers/${capability}`, { method: 'DELETE' }),
  testProvider: (payload: Record<string, any>) =>
    req('/api/providers/test', { method: 'POST', body: JSON.stringify(payload) }),

  /** 听力 */
  listening: (level?: number) => req(`/api/listening${level ? `?level=${level}` : ''}`),
  listeningOne: (id: string) => req(`/api/listening/${id}`),
  listeningDictation: (id: string, index: number, attempt: string) =>
    req(`/api/listening/${id}/dictation`, {
      method: 'POST',
      body: JSON.stringify({ index, attempt }),
    }),
  listeningProgress: () => req('/api/listening/progress/all'),

  /** 词汇量测试 */
  vocabStart: () => req('/api/vocab/start', { method: 'POST' }),
  vocabSubmit: (testId: string, answers: Record<string, string>) =>
    req('/api/vocab/submit', { method: 'POST', body: JSON.stringify({ testId, answers }) }),
  vocabHistory: () => req('/api/vocab/history'),

  /** 今日：一页决定现在做什么 */
  today: () => req('/api/today'),

  /** 收藏（对话里捡回来的句子） */
  saves: (kind = '') => req(`/api/saves${kind ? `?kind=${kind}` : ''}`),
  addSave: (payload: { text: string; kind?: string; note?: string; sessionId?: string; asWord?: boolean }) =>
    req('/api/saves', { method: 'POST', body: JSON.stringify(payload) }),
  deleteSave: (id: string) => req(`/api/saves/${id}`, { method: 'DELETE' }),

  /** 通知 */
  notifyPending: () => req('/api/notify/pending'),
  notifyList: () => req('/api/notify'),
  notifyRead: (id?: string) =>
    req('/api/notify/read', { method: 'POST', body: JSON.stringify(id ? { id } : {}) }),
  notifyAck: (payload: Record<string, any>) =>
    req('/api/notify/ack', { method: 'POST', body: JSON.stringify(payload) }),

  stats: () => req('/api/stats'),

  memory: () => req('/api/memory'),
  addMemory: (event: string, followup = '') =>
    req('/api/memory', { method: 'POST', body: JSON.stringify({ event, followup }) }),
  updateMemory: (id: string, payload: { event: string; followup?: string; emotion?: string }) =>
    req(`/api/memory/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  pinMemory: (id: string, pinned: boolean) =>
    req(`/api/memory/${id}/pin`, { method: 'PUT', body: JSON.stringify({ pinned }) }),
  deleteMemory: (id: string) => req(`/api/memory/${id}`, { method: 'DELETE' }),

  /**
   * 朗读一段英文。
   *
   * 音色**永远**用服务端的朗读音色（云端英文母语模型），不传用户的 voice_id。
   * 这是刻意的：用户在设置里挑的可能是本地中文音色（流萤/三月七），
   * 那个读英文会走音、吞词。练口语的发音必须准，所以这里不接受自定义音色。
   */
  async tts(text: string, _voice?: string): Promise<Blob | null> {
    return ttsPurposeFetch(text, 'en-practice')
  },

  /** 单词卡专用：服务端会拒绝整句，并跳过会窜句的 iSpeech 演示通道。 */
  async ttsWord(text: string): Promise<Blob | null> {
    return ttsPurposeFetch(text, 'word')
  },

  /** 指定用途的朗读；电话页可显式指定云端音色。 */
  async ttsPurpose(text: string, purpose: string, voice?: string): Promise<Blob | null> {
    return ttsPurposeFetch(text, purpose, voice)
  },

  /** 桌宠专用的 TTS：这里才允许用用户挑的音色 */
  async petTts(text: string, voice?: string): Promise<Blob | null> {
    const res = await fetch('/api/tts', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voice, purpose: 'pet' }),
    })
    if (!res.ok) return null
    return res.blob()
  },

  asr: (audioBase64: string, mime: string) =>
    req('/api/asr', { method: 'POST', body: JSON.stringify({ audioBase64, mime }) }),
}

/** SSE 流式对话 */
export async function streamChat(
  sessionId: string,
  text: string,
  onEvent: (e: any) => void,
  signal?: AbortSignal
) {
  const res = await fetch('/api/chat', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, text }),
    signal,
  })
  if (!res.ok || !res.body) {
    let msg = '对话请求失败'
    try {
      msg = (await res.json()).error || msg
    } catch {
      /* ignore */
    }
    throw new Error(msg)
  }
  await readSSE(res, onEvent)
}

/** 电话模式：发一句，流式收回复 */
export async function streamCall(
  callId: string,
  text: string,
  onEvent: (e: any) => void,
  signal?: AbortSignal
) {
  const res = await fetch('/api/call/say', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ callId, text }),
    signal,
  })
  if (!res.ok || !res.body) {
    let msg = '通话请求失败'
    try {
      msg = (await res.json()).error || msg
    } catch {
      /* ignore */
    }
    throw new Error(msg)
  }
  await readSSE(res, onEvent)
}

async function readSSE(res: Response, onEvent: (e: any) => void) {
  const reader = res.body!.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    const parts = buf.split('\n\n')
    buf = parts.pop() || ''
    for (const p of parts) {
      const line = p.trim()
      if (!line.startsWith('data:')) continue
      try {
        onEvent(JSON.parse(line.slice(5).trim()))
      } catch {
        /* ignore */
      }
    }
  }
}
