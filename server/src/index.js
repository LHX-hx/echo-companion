import './config.js'
import Fastify from 'fastify'
import cors from '@fastify/cors'
import staticPlugin from '@fastify/static'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'

import { db, one, all, run, uid, now } from './db.js'
import { createUser, loginUser, issueToken, userFromRequest, checkLoginRate, recordLoginFail, recordLoginOk, buildSessionCookie, clearSessionCookie, verifyOrigin, changePassword } from './auth.js'
import { COMPANIONS, DEFAULT_COMPANION, buildSystemPrompt, correctionPrompt, levelOf, publicCompanions } from './personas.js'
import { streamChat, complete, providerName, isMock } from './llm.js'
import { synthesize, listVoices, ttsAvailable, ttsProviderName, DEFAULT_VOICE, speechFromProvider, warmEdgeTts, isLikelyWordSpeech } from './tts.js'
import { gsvSynthesize, gsvPrompts, gsvAvailable } from './gsv.js'
import { streamSpeech } from './tts-stream.js'
import { buildCallPrompt } from './call.js'
import { listClips, getClip, sentencesOf, scoreDictation, CLIPS } from './listening.js'
import { buildTest, estimateVocab, BAND_META, totalQuestions } from './vocab.js'
import { translateBatch, translateOne } from './translate.js'
import { transcribe, asrProviderName, asrAvailable } from './asr.js'
import {
  ensureProfile,
  updateProfile,
  getProfile,
  recentMessages,
  saveMessage,
  recentEpisodes,
  extractEpisodes,
  extractMemories,
  addEpisode,
  getTags,
  getTopics,
  getDiary,
  buildMemoryContext,
  generateWeeklyDiary,
  setUsername,
} from './memory.js'
import { myUsername, addFriend, removeFriend, listFriends, leaderboard } from './friends.js'
import { award, getRelation, daysSinceLastVisit, checkinStatus, claimDaily } from './relation.js'
import { addCard, dueCards, allCards, reviewCard, cardStats } from './cards.js'
import {
  addWord,
  dueWords,
  allWords,
  reviewWord,
  deleteWord,
  wordStats,
  contextBreakdown,
  extractWords,
  dictationSet,
  checkSpelling,
  findByWord,
  domainProgress,
} from './words.js'
import { domainOf, goalDomainSize } from './vocab-domains.js'
import { PLANS, planOf, PLAN_VERSION } from './plans.js'
import {
  bump,
  todayStats,
  recentDays,
  addShadowing,
  recentShadowing,
  analyzeShadowing,
} from './stats.js'
import { SCENARIOS, getScenario, buildScenarioPrompt, scenarioReviewPrompt, orderScenariosByGoal, GOAL_META, goalKeyOf } from './scenarios.js'
import { buildToday } from './today.js'
import {
  addSave,
  listSaves,
  savedForShadow,
  markSavePracticed,
  deleteSave,
  saveStats,
} from './saves.js'
import { pendingNudges, listNudges, unreadCount, markNudgeRead, markAllRead, pushNudge } from './notify.js'
import { pickLine, allLines } from './petlines.js'
import { settleMood, peekMood } from './mood.js'
import { openSecret } from './secrets.js'
import {
  CAPABILITIES,
  PRESETS,
  maskKey,
  getUserSetting,
  listUserSettings,
  saveUserSetting,
  deleteUserSetting,
  markVerified,
  resolveConfig,
  testConnection,
} from './providers.js'
import {
  weekStart,
  getLetter,
  latestLetter,
  listLetters,
  saveLetter,
  markRead,
  weeklyFacts,
  letterPrompt,
  mockLetter,
} from './letters.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT || 8787)

/**
 * 自由聊天时，这次该记成什么语境。
 *
 * 场景对话有 scenario_id 当语境，自由聊天没有。直接记成 'chat' 太粗——
 * 聊一百次都算同一个语境，「多语境」就没意义了。
 *
 * 所以用「最近在聊什么」当语境：刚聊过面试，这次学的词就归到 interview 类情境里。
 * 取最近 24 小时内提到的主题；没有就记 chat:general。
 * 加 chat: 前缀是为了和场景 id 区分开，界面上也好分辨。
 */
function chatContextOf(userId) {
  const DAY = 86400000
  const recent = all(
    'SELECT topic, last_at FROM mem_topics WHERE user_id = ? AND last_at >= ? ORDER BY last_at DESC LIMIT 1',
    userId, now() - DAY
  )
  if (recent?.length) {
    // 主题名转成短 slug，避免中文或空格混进逗号分隔的 contexts 串
    const slug = recent[0].topic.replace(/[^\w\u4e00-\u9fa5]/g, '').slice(0, 12)
    if (slug) return `chat:${slug}`
  }
  return 'chat:general'
}

const app = Fastify({ logger: false, bodyLimit: 25 * 1024 * 1024 })

// CORS：默认只放行同源和本机开发端口。
// 需要别的域名时用 CORS_ORIGINS 逗号分隔显式声明，不要无脑 origin:true
// （那等于任何网站都能带着用户的 token 打我们的接口）。
const allowedOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

await app.register(cors, {
  origin: (origin, cb) => {
    // 同源请求（curl、服务端渲染、同端口）没有 Origin 头，直接放行
    if (!origin) return cb(null, true)
    if (allowedOrigins.length) return cb(null, allowedOrigins.includes(origin))
    // 未配置时只允许本机开发地址
    try {
      const { hostname } = new URL(origin)
      return cb(null, hostname === 'localhost' || hostname === '127.0.0.1')
    } catch {
      return cb(null, false)
    }
  },
})

// CSRF 防线：所有「会改数据」的请求（POST/PUT/DELETE），只要带了 Origin 头，
// 必须来自允许的来源。SameSite=Lax cookie 是另一层（跨站 POST 自动不带），
// 这里再拦一道，防子域被攻破时 Lax 拦不住的情况。GET 不校验（只读、无副作用）。
const CSRF_METHODS = new Set(['POST', 'PUT', 'DELETE', 'PATCH'])
app.addHook('onRequest', async (req, reply) => {
  if (!CSRF_METHODS.has(req.method)) return
  if (!req.url.startsWith('/api/')) return
  if (!verifyOrigin(req, allowedOrigins)) {
    return reply.code(403).send({ error: '来源不被允许（CSRF 校验失败）' })
  }
})

// 登出：清 cookie（前端也一并清本地状态）
app.post('/api/auth/logout', async (req, reply) => {
  reply.header('Set-Cookie', clearSessionCookie())
  return { ok: true }
})

// ─────────────────────── 改密码 ───────────────────────
// 凭旧密码换新密码。失败按用户维度限流，防止拿到 cookie 后暴力猜旧密码。

app.put('/api/auth/password', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })

  const rateKey = `pwd:${user.id}`
  const rate = checkLoginRate(rateKey)
  if (!rate.ok) return reply.code(429).send({ error: rate.message })

  const { oldPassword, newPassword } = req.body || {}
  const r = changePassword(user.id, oldPassword, newPassword)
  if (!r.ok) {
    recordLoginFail(rateKey)
    return reply.code(400).send({ error: r.error })
  }
  recordLoginOk(rateKey)
  return { ok: true }
})

// ─────────────────────── 健康检查 / 运行时信息 ───────────────────────

app.get('/api/health', async () => ({
  ok: true,
  llm: providerName,
  asr: asrProviderName,
  asrAvailable: asrAvailable(),
  tts: ttsProviderName,
  ttsAvailable: ttsAvailable(),
  mock: isMock,
  time: now(),
}))

/**
 * 音色总表：云端英文音色 + 本地 GPT-SoVITS 色。
 *
 * 分两组返回，前端按「本地 / 云端」和「男 / 女」双维度分组：
 *   local  —— 情感更好，但读英文不准（中文模型），适合说中文、当陪伴
 *   cloud  —— 英文母语发音准，适合练口语、跟读、听写
 *
 * 本地音色的 id 带 gsv: 前缀，/api/tts 见到这个前缀就走 GPT-SoVITS 通道。
 */
app.get('/api/voices', async () => {
  const cloud = listVoices()
  const local = gsvPrompts().map((v) => ({
    id: `gsv:${v.id}`,
    label: v.name,
    accent: 'zh',
    accentName: '中文模型',
    gender: 'female',
    desc: v.desc,
    local: true,
    enQuality: 'poor',
  }))
  const readingVoice = cloud.find((v) => v.id === 'aria') || cloud.find((v) => v.id === DEFAULT_VOICE) || cloud[0]
  const shadowVoice = cloud.find((v) => v.id === 'andrew') || cloud.find((v) => v.id === DEFAULT_VOICE) || cloud[0]
  return {
    local,
    cloud: cloud.map((v) => ({ ...v, local: false, enQuality: 'good' })),
    all: [...local, ...cloud],
    /**
     * 朗读音色：念英文单词/例句/跟读/听力时**固定**用它，不受用户偏好影响。
     * 前端不要拿用户选的 voice_id 去念英文，永远读这个。
     */
    readingVoice,
    shadowVoice,
  }
})

app.get('/api/companions', async () => publicCompanions())

// 场景列表：给「练个场景」用
app.get('/api/scenarios', async (req) => {
  const user = userFromRequest(req)
  if (!user) return SCENARIOS
  const profile = ensureProfile(user.id)
  // 登录用户：按「你学英语是为了什么」排序，专属场景排前面
  return orderScenariosByGoal(SCENARIOS, profile?.goals || '')
})

/** 学习目标选项：进门引导页用 */
app.get('/api/goals', async () => ({ goals: GOAL_META }))

/**
 * 当前用户的目标专属方案。
 * 用 profile.goals 反解 goalKey，取静态课程骨架；顺带把该目标的词域进度、
 * 词量一起带上，前端一页就能画完，不用再拼多次请求。
 */
app.get('/api/plan', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const profile = ensureProfile(user.id)
  const gk = goalKeyOf(profile?.goals || '')
  const plan = gk ? planOf(gk) : null
  const domain = gk ? domainProgress(user.id, gk, domainOf(gk)) : null
  return {
    version: PLAN_VERSION,
    goalKey: gk,                 // 认不出目标时为 null → 前端引导去设置
    goalLabel: plan?.label || '',
    plan,
    domain,                      // { total, learned, percent, remaining } 或 null
    hasPlans: Object.keys(PLANS),
  }
})

// ─────────────────────── 桌宠 ───────────────────────

/**
 * 让桌宠说一句（返回台词 + 可选音频）。
 *
 * 参数：
 *   event     — greeting | idle | after_session | level_up | encourage
 *   audio     — 传 1 则同时合成语音（base64 mp3），否则只返回文本
 *   voice     — 指定音色，缺省用用户偏好
 *   hour      — 客户端本地小时，避免服务器时区偏差
 */
app.post('/api/pet/say', async (req, reply) => {
  const { event = 'idle', audio = 0, voice, hour, daysSince, streak, dueCards, dueWords, todayTurns, attitude, tapCount, tapScene } = req.body || {}

  let level = 1
  let user = null
  let useVoice = voice
  let realTurns = Number(todayTurns) || 0
  let realAttitude = attitude === 'cold' || attitude === 'warm' ? attitude : ''

  user = userFromRequest(req)
  if (user) {
    const profile = ensureProfile(user.id)
    const companion = COMPANIONS[profile.companion_id] || COMPANIONS[DEFAULT_COMPANION]
    level = levelOf(getRelation(user.id).xp).level
    if (!useVoice) useVoice = voiceFor(profile, companion)
    // 前端没传就自己查：今天到底开口了几句
    if (!realTurns) {
      try {
        const d = new Date()
        d.setHours(0, 0, 0, 0)
        const row = one(
          `SELECT COUNT(*) AS n FROM messages
           WHERE user_id = ? AND role = 'user' AND created_at >= ?`,
          user.id, d.getTime()
        )
        realTurns = row?.n || 0
      } catch {
        realTurns = 0
      }
    }
    // 她的脾气按天累积：连续偷懒会攒怒气，得好好学几天才哄得回来。
    // settleMood 一天只结算一次，刷新页面不会反复扣。
    if (!realAttitude) {
      try {
        const m = settleMood(user.id, realTurns)
        realAttitude = m.level === 'warm' ? 'warm' : m.level === 'angry' ? 'angry' : 'cold'
      } catch {
        realAttitude = 'warm'
      }
    }
  }

  const line = pickLine({
    hour: typeof hour === 'number' ? hour : new Date().getHours(),
    daysSince: Number(daysSince) || 0,
    level,
    streak: Number(streak) || 0,
    dueCards: Number(dueCards) || 0,
    dueWords: Number(dueWords) || 0,
    todayTurns: realTurns,
    attitude: realAttitude || 'warm',
    event,
    tapCount: Number(tapCount) || 1,
    tapScene: String(tapScene || 'idle'),
  })

  const out = { ...line, voice: useVoice || DEFAULT_VOICE, grump: user ? peekMood(user.id).grump : 0 }

  if (audio) {
    // 说中文（气泡里那句 zh），贴合当下情境
    const speakText = line.zh || line.en || ''

    /**
     * 桌宠台词：这里**才**用用户挑的音色（流萤/三月七…）。
     * 本地音色只适合中文，所以只在文本以中文为主时才用；
     * 英文句子走云端，保证发音准确。
     */
    const wantLocal = useVoice === 'gsv' || useVoice?.startsWith('gsv:')
    const localPrompt = wantLocal && useVoice.startsWith('gsv:') ? useVoice.slice(4) : undefined
    const isMostlyChinese = (speakText.match(/[\u4e00-\u9fa5]/g) || []).length >= speakText.length * 0.3

    if (wantLocal && isMostlyChinese && gsvAvailable()) {
      const g = await gsvSynthesize(speakText, localPrompt)
      if (g) {
        out.audio = `data:${g.mime};base64,${g.buffer.toString('base64')}`
        out.provider = 'gpt-sovits'
        return out
      }
    }

    // 云端：和电话共用同一套声线配置——中文台词用配置的中文声线，
    // 英文台词自动配同性别美式音色；英文音色念中文必然怪腔怪调
    const cloudVoice = wantLocal ? DEFAULT_VOICE : isMostlyChinese ? companionZhVoice(profile) : companionEnVoice(profile)

    // 用户自带 TTS 优先：设置 → 模型与密钥 → 语音合成配了 key，
    // 桌宠台词就用用户自己的音色（CosyVoice 等，中英都行），不满意内置声线时的出路
    if (user) {
      const own = resolveConfig(user.id, 'tts')
      if (own?.source === 'user') {
        const buf = await speechFromProvider(speakText.slice(0, 1600), own)
        if (buf) {
          out.audio = `data:audio/mpeg;base64,${buf.toString('base64')}`
          out.provider = 'user-tts'
          return out
        }
      }
    }

    const speech = await synthesize(speakText, { voice: cloudVoice })
    if (speech) {
      out.audio = `data:${speech.mime};base64,${speech.buffer.toString('base64')}`
      out.provider = speech.provider
    }
  }

  return out
})

/** 全部台词（给设置页做预览） */
app.get('/api/pet/lines', async () => ({ lines: allLines() }))

/** GPT-SoVITS 音色清单（给前端桌宠设置用） */
app.get('/api/pet/voices', async () => ({
  available: gsvAvailable(),
  prompts: gsvPrompts(),
}))

// ─────────────────────── 第三方 API 接入 ───────────────────────
// 让用户带自己的 key。所有读接口只回传脱敏后的 key。

/** 可选的预设服务商 */
app.get('/api/providers/presets', async () => ({
  presets: Object.entries(PRESETS).map(([id, p]) => ({
    id,
    label: p.label,
    caps: Object.keys(p.caps || {}),
    keyHint: p.keyHint || '',
    docs: p.docs || '',
    defaults: p.caps || {},
  })),
  capabilities: CAPABILITIES,
}))

/** 当前用户的配置（key 已脱敏） */
app.get('/api/providers', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  return {
    settings: listUserSettings(user.id),
    effective: Object.fromEntries(
      CAPABILITIES.map((c) => {
        const r = resolveConfig(user.id, c)
        return [
          c,
          {
            source: r.source, // user / platform / none
            provider: r.provider,
            model: r.model,
            baseUrl: r.baseUrl,
          },
        ]
      })
    ),
  }
})

/** 保存某个能力的配置 */
app.put('/api/providers/:capability', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const { capability } = req.params
  const { provider, apiKey, model, baseUrl } = req.body || {}
  if (!provider) return reply.code(400).send({ error: '缺少 provider' })
  try {
    saveUserSetting(user.id, { capability, provider, apiKey, model, baseUrl })
    return { ok: true, settings: listUserSettings(user.id) }
  } catch (e) {
    return reply.code(400).send({ error: e.message })
  }
})

app.delete('/api/providers/:capability', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  deleteUserSetting(user.id, req.params.capability)
  return { ok: true, settings: listUserSettings(user.id) }
})

/** 测连通性：不落库，只验证 */
app.post('/api/providers/test', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const { capability, provider, apiKey, model, baseUrl } = req.body || {}
  if (!capability || !provider) return reply.code(400).send({ error: '缺少 capability 或 provider' })

  // 没传 key 就用已存的
  let key = apiKey
  if (!key) {
    const existing = getUserSetting(user.id, capability)
    key = openSecret(existing?.api_key)
  }

  const result = await testConnection({ capability, provider, apiKey: key, model, baseUrl })

  // 测通了就标记一下
  if (result.ok) {
    const existing = getUserSetting(user.id, capability)
    if (existing?.provider === provider) markVerified(user.id, capability, true)
  }

  return result
})

// ─────────────────────── 数据管理（导出 / 分类清空） ───────────────────────

const DATA_SCOPES = {
  chats: { label: '对话记录', tables: ['messages', 'episodes'] },
  words: { label: '词卡', tables: ['words', 'cards'] },
  shadow: { label: '跟读记录', tables: ['shadowing'] },
  memory: { label: '记忆', tables: ['mem_tags', 'mem_topics', 'mem_diary', 'mem_changes'] },
  listening: { label: '听力与测试', tables: ['listening_progress', 'vocab_tests'] },
  stats: { label: '每日统计', tables: ['daily_stats'] },
}

const EXPORT_TABLES = [
  'messages',
  'episodes',
  'words',
  'cards',
  'shadowing',
  'listening_progress',
  'vocab_tests',
  'daily_stats',
  'mem_tags',
  'mem_topics',
  'mem_diary',
  'mem_changes',
  'letters',
]

/** 每个类别当前的条数 */
function dataCounts(userId) {
  return Object.fromEntries(
    Object.entries(DATA_SCOPES).map(([key, scope]) => [
      key,
      scope.tables.reduce((n, t) => n + (one(`SELECT COUNT(*) AS n FROM ${t} WHERE user_id = ?`, userId)?.n || 0), 0),
    ])
  )
}

app.get('/api/data/summary', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  return {
    counts: dataCounts(user.id),
    scopes: Object.fromEntries(Object.entries(DATA_SCOPES).map(([k, v]) => [k, v.label])),
  }
})

app.get('/api/data/export', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })

  const data = {}
  for (const t of EXPORT_TABLES) data[t] = all(`SELECT * FROM ${t} WHERE user_id = ?`, user.id)
  data.profile = one('SELECT * FROM profiles WHERE user_id = ?', user.id) || null
  data.relation = one('SELECT * FROM relation WHERE user_id = ?', user.id) || null

  return {
    exportedAt: new Date().toISOString(),
    user: { email: user.email },
    data,
  }
})

app.post('/api/data/purge', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })

  const { scope, confirm } = req.body || {}
  const target = DATA_SCOPES[scope]
  if (!target) return reply.code(400).send({ error: '未知的数据类别' })
  if (confirm !== '清空') return reply.code(400).send({ error: '请输入「清空」两个字确认' })

  let removed = 0
  for (const t of target.tables) {
    removed += one(`SELECT COUNT(*) AS n FROM ${t} WHERE user_id = ?`, user.id)?.n || 0
    run(`DELETE FROM ${t} WHERE user_id = ?`, user.id)
  }
  return { ok: true, removed, counts: dataCounts(user.id) }
})

// ─────────────────────── 电话模式（全程中文闲聊） ───────────────────────

/** 电话会话：独立存在内存里，不落 sessions 表（闲聊不该污染学习数据） */
const callSessions = new Map()

app.post('/api/call/start', async (req) => {
  const user = userFromRequest(req)
  const profile = user ? ensureProfile(user.id) : {}
  const companion = COMPANIONS[profile?.companion_id] || COMPANIONS[DEFAULT_COMPANION]
  const level = user ? levelOf(getRelation(user.id).xp) : levelOf(0)
  const episodes = user ? recentEpisodes(user.id, 5) : []

  const id = 'call_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8)
  const recent = []
  callSessions.set(id, { userId: user?.id || '', recent, createdAt: Date.now() })

  // 开场白：按时间和关系状态选，带点小脾气
  const hour = new Date().getHours()
  const openers =
    hour >= 23 || hour < 6
      ? ['这么晚了还不睡？', '喂，你还没睡啊。', '大半夜的，有什么事？']
      : hour < 11
        ? ['早啊，今天起得挺早。', '喂？我在呢。']
        : hour < 18
          ? ['喂，怎么想起给我打电话了？', '在呢，说吧。']
          : ['喂？忙完了？', '哟，这个点打电话。']
  const opening = openers[Math.floor(Math.random() * openers.length)]

  callSessions.get(id).recent.push({ role: 'assistant', content: opening })

  return {
    callId: id,
    opening,
    companion: { name: companion.name, emoji: companion.emoji, pet: companion.pet },
    level,
    llmReady: !isMock,
  }
})

app.post('/api/call/say', async (req, reply) => {
  const user = userFromRequest(req)
  const { callId, text } = req.body || {}
  if (!callId || !text?.trim()) return reply.code(400).send({ error: '缺少 callId 或 text' })

  const sess = callSessions.get(callId)
  if (!sess) return reply.code(404).send({ error: '通话已结束' })

  const profile = user ? ensureProfile(user.id) : {}
  const companion = COMPANIONS[profile?.companion_id] || COMPANIONS[DEFAULT_COMPANION]
  const level = user ? levelOf(getRelation(user.id).xp) : levelOf(0)
  const episodes = user ? recentEpisodes(user.id, 5) : []
  const hour = new Date().getHours()
  const mood = hour >= 23 || hour < 6 ? 'sleepy' : hour >= 9 && hour <= 18 ? 'playful' : 'neutral'

  sess.recent.push({ role: 'user', content: text.trim() })
  const recent = sess.recent.slice(-14)

  const system = buildCallPrompt({ companion, profile, level, episodes, recent, mood })
  const messages = [
    { role: 'system', content: system },
    ...recent.map((m) => ({ role: m.role, content: m.content })),
  ]

  reply.raw.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  })
  const send = (obj) => reply.raw.write(`data: ${JSON.stringify(obj)}\n\n`)

  let full = ''
  try {
    for await (const delta of streamChat(messages, { temperature: 0.95, maxTokens: 200, userId: user?.id })) {
      full += delta
      send({ type: 'delta', text: delta })
    }
  } catch (e) {
    send({ type: 'error', message: String(e.message || e) })
  }

  if (full.trim()) {
    sess.recent.push({ role: 'assistant', content: full.trim() })
    if (sess.recent.length > 30) sess.recent = sess.recent.slice(-20)
  }
  send({ type: 'done' })
  reply.raw.end()
})

app.post('/api/call/end', async (req) => {
  const { callId } = req.body || {}
  if (callId) callSessions.delete(callId)
  return { ok: true }
})

// ─────────────────────── 学习提醒 ───────────────────────

/**
 * 每日提醒：客户端定时轮询，到点返回一句提醒文案。
 * 用 profile 的 remind_time / remind_on 控制。
 */
app.get('/api/reminder', async (req) => {
  const user = userFromRequest(req)
  if (!user) return { enabled: false }

  const profile = ensureProfile(user.id)
  const on = String(profile.remind_on || '1') === '1'
  const time = profile.remind_time || '20:00'
  const now = new Date()
  const hh = String(now.getHours()).padStart(2, '0')
  const mm = String(now.getMinutes()).padStart(2, '0')
  const nowStr = `${hh}:${mm}`

  // 今天是否已提醒过
  const today = now.toISOString().slice(0, 10)
  const lastNotified = profile.remind_last || ''

  // 她不是只在固定一个点提醒一次，而是「随时叫你学习」：
  //   · 今天学够了（>=5 句）→ 不再催
  //   · 每 REMIND_GAP_MS 最多催一次，避免变成骚扰
  //   · 晚上 22 点后只轻轻提一句，不重复轰炸
  const dayStart = new Date()
  dayStart.setHours(0, 0, 0, 0)
  let todayTurns = 0
  try {
    const row = one(
      `SELECT COUNT(*) AS n FROM messages
       WHERE user_id = ? AND role = 'user' AND created_at >= ?`,
      user.id, dayStart.getTime()
    )
    todayTurns = row?.n || 0
  } catch {
    todayTurns = 0
  }

  const REMIND_GAP_MS = 40 * 60 * 1000
  const lastAt = Number(String(lastNotified).split(' ')[1]?.replace(/:/g, '')) || 0
  const lastMs = lastNotified ? Date.parse(String(lastNotified).replace(' ', 'T') + ':00') || 0 : 0
  const cooled = !lastMs || Date.now() - lastMs >= REMIND_GAP_MS

  // 学够了就别催了；没开提醒也不催
  const enough = todayTurns >= 5
  const due = on && !enough && cooled && (nowStr >= time || todayTurns === 0)

  if (due) {
    updateProfile(user.id, { remind_last: `${today} ${nowStr}` })
  }

  return {
    enabled: on,
    time,
    due,
    todayTurns,
    enough,
    streak: getRelation(user.id).streak || 0,
    lines: due ? reminderLines(now.getHours(), todayTurns) : [],
  }
})

/**
 * 保存提醒设置：只允许开关和时间，别的一概不收（白名单）。
 * 时间必须是 24 小时制 HH:mm。
 */
app.put('/api/reminder', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })

  const body = req.body || {}
  const patch = {}
  if (body.on !== undefined) patch.remind_on = body.on ? '1' : '0'
  if (body.time !== undefined) {
    const t = String(body.time)
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) {
      return reply.code(400).send({ error: '时间格式要是 HH:mm，例如 20:00' })
    }
    patch.remind_time = t
  }
  updateProfile(user.id, patch)

  const profile = ensureProfile(user.id)
  return {
    ok: true,
    on: String(profile.remind_on ?? '1') === '1',
    time: profile.remind_time || '20:00',
  }
})

/** 提醒台词：催学习但不招人烦。按今天学了多少分档。 */
function reminderLines(hour, todayTurns = 0) {
  const night = hour >= 22 || hour < 2

  // 一句没学：她说得直接一点
  if (todayTurns === 0) {
    return night
      ? [
          '喂，今天还没碰英语呢。就说五分钟，说完睡。',
          '单词本在等你。就十个词，不骗你。',
          '我知道你困，但今天一个字都没说。就一句。',
        ]
      : [
          '你个小懒蛋，今天还没开口呢。',
          '今天英语还没开口。来一句就够。',
          '我在等你呢。今天想练点什么？',
          '别刷手机了，说两句英语。',
        ]
  }

  // 学了一点：推一把，别说重话
  return night
    ? ['今天开了个头，够了。明天继续。', '说了几句，比零好。去睡吧。']
    : ['今天已经开口了，再补两句就更稳。', '不错，别在这儿断。再来一轮？', '单词该复习了，顺手过一遍？']
}

// ─────────────────────── 桌宠「小脾气」台词 ───────────────────────

/**
 * 做题/写字时点她 → 调侃或鼓励。
 * 客户端在用单词本/听写/跟读/场景页时调用，让她抖机灵。
 */
const SASSY = {
  words: [
    ['又在背单词？这个词你上次也背了。', 'Stuck on the same word again, huh?'],
    ['背再多不开口也白搭。', 'Memorising without speaking? Bold strategy.'],
    ['这个词我也老记不住，不怪你。', 'I keep forgetting that one too.'],
  ],
  dictation: [
    ['听写呢？我念得清楚吧。', 'Dictation. My voice clear enough?'],
    ['错一个字母也算错哦。', 'One wrong letter still counts as wrong.'],
    ['手别抖，慢慢敲。', 'Steady hands. Take your time.'],
  ],
  shadow: [
    ['跟着我念，别偷懒。', 'Repeat after me. No shortcuts.'],
    ['口型比速度重要。', 'Mouth shape matters more than speed.'],
    ['念得不错嘛，有点样子了。', 'Not bad. You actually sound alive.'],
  ],
  scenario: [
    ['这局别怂，就当真的。', 'Don\'t chicken out. Play it straight.'],
    ['我在演别人，别出戏。', 'I\'m someone else right now. Stay in it.'],
  ],
  cards: [
    ['复习卡片，这个最省事。', 'Cards. The easy way out.'],
    ['这张你错了三次了。', 'Third time on this card.'],
  ],
  letter: [
    ['这封信我写了挺久，认真看。', 'Took me a while to write that.'],
    ['别只看不感动。', 'Don\'t just read it. Feel it.'],
  ],
  idle: [
    ['发什么呆呢。', 'Spacing out again?'],
    ['点我干嘛，有事说事。', 'You poked me. Say something.'],
    ['今天状态不太对？', 'You seem off today.'],
    ['我在这儿呢，别紧张。', 'I\'m right here. Relax.'],
  ],
}

app.get('/api/pet/sassy', async (req) => {
  const { scene = 'idle' } = req.query || {}
  const pool = SASSY[scene] || SASSY.idle
  const pick = pool[Math.floor(Math.random() * pool.length)]
  return { zh: pick[0], en: pick[1], scene }
})

// ─────────────────────── 鉴权 ───────────────────────

app.post('/api/auth/register', async (req, reply) => {
  const { email, password } = req.body || {}
  try {
    const user = createUser(email, password)
    ensureProfile(user.id, { user_name: String(email).split('@')[0] })
    const token = issueToken(user)
    reply.header('Set-Cookie', buildSessionCookie(token))
    // token 仍返回给客户端一段兼容期（老页面还在用 localStorage）
    return { token, user }
  } catch (e) {
    return reply.code(400).send({ error: e.message })
  }
})

app.post('/api/auth/login', async (req, reply) => {
  const { email, password } = req.body || {}
  const rateKey = String(email || '').trim().toLowerCase() || req.ip || 'anon'

  // 先看是否已被锁，避免继续消耗 scrypt 算力
  const rate = checkLoginRate(rateKey)
  if (!rate.ok) return reply.code(429).send({ error: rate.message })

  try {
    const user = loginUser(email, password)
    recordLoginOk(rateKey)
    ensureProfile(user.id)
    const token = issueToken(user)
    reply.header('Set-Cookie', buildSessionCookie(token))
    return { token, user }
  } catch (e) {
    recordLoginFail(rateKey)
    return reply.code(400).send({ error: e.message })
  }
})

/** 用户实际用的音色：自己挑过的优先，否则跟角色走 */
function voiceFor(profile, companion) {
  return profile?.voice_id || companion?.defaultVoice || companion?.voice || DEFAULT_VOICE
}

/**
 * 声线配对：桌宠只有一套声音配置，中文台词和电话共用；
 * 英文自动配同性别美式音色（晓晓→Aria，云希→Andrew）。
 * GSV 本地音色不在配对表里——CPU 合成 3~8s，电话和弹窗都等不起，
 * 挑了它的老用户在英文台词/电话里落回神经音色。
 */
const VOICE_PAIR = {
  xiaoxiao: 'aria', xiaoyi: 'aria', xiaobei: 'aria', xiaoni: 'aria', hiugaai: 'aria', hiumaan: 'aria',
  yunxi: 'andrew', yunxia: 'andrew', yunjian: 'andrew', yunyang: 'andrew', wanlung: 'andrew',
  sonia: 'aria', libby: 'aria', emma: 'aria', natasha: 'aria', clara: 'aria',
  andrew: 'andrew', brian: 'andrew', ryan: 'andrew',
}

/** 她说中文时的声线（配置了配对表里的中文声线就用它，否则默认晓晓） */
function companionZhVoice(profile) {
  const vid = profile?.voice_id || ''
  return VOICE_PAIR[vid] ? vid : 'xiaoxiao'
}

/** 她说英文时的声线（按中文声线配对，兜底美式女声） */
function companionEnVoice(profile) {
  const vid = profile?.voice_id || ''
  return VOICE_PAIR[vid] || 'aria'
}

app.get('/api/me', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const profile = ensureProfile(user.id)
  const rel = getRelation(user.id)
  const companion = COMPANIONS[profile.companion_id] || COMPANIONS[DEFAULT_COMPANION]
  return {
    user,
    profile,
    relation: { ...rel, level: levelOf(rel.xp) },
    companion: { ...companion, voice: voiceFor(profile, companion) },
    voiceId: voiceFor(profile, companion),
    petOn: !!profile.pet_on,
    cards: cardStats(user.id),
    words: wordStats(user.id),
    today: todayStats(user.id),
    checkin: checkinStatus(user.id),
  }
})

app.put('/api/profile', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  return { profile: updateProfile(user.id, req.body || {}) }
})

// ─────────────────────── 每日签到 ───────────────────────
// 固定 10 经验，一天一次；日期由服务端生成，改本机时间无效

app.get('/api/checkin', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  return checkinStatus(user.id)
})

app.post('/api/checkin', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  return claimDaily(user.id)
})

// ─────────────────────── 用户名（好友功能的唯一标识） ───────────────────────

app.put('/api/profile/username', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const r = setUsername(user.id, (req.body || {}).username)
  if (!r.ok) return reply.code(400).send({ error: r.error })
  return { profile: r.profile }
})

// ─────────────────────── 好友排行榜（只共享聚合学习数据） ───────────────────────

app.get('/api/friends', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  return {
    username: myUsername(user.id),
    friends: listFriends(user.id),
    board: leaderboard(user.id),
  }
})

app.post('/api/friends', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  if (!myUsername(user.id)) return reply.code(400).send({ error: '先设置自己的用户名，好友才能找到你' })
  const r = addFriend(user.id, (req.body || {}).username)
  if (!r.ok) return reply.code(400).send({ error: r.error })
  return { friends: listFriends(user.id), board: leaderboard(user.id) }
})

app.delete('/api/friends/:id', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  removeFriend(user.id, req.params.id)
  return { friends: listFriends(user.id), board: leaderboard(user.id) }
})

// ─────────────────────── 开场：主动陪伴 ───────────────────────
// 打开 App 不是空白输入框，而是一句「你上次说…」

app.post('/api/session/start', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })

  const { scenarioId } = req.body || {}
  const scenario = scenarioId ? getScenario(scenarioId) : null

  const profile = ensureProfile(user.id)
  const companion = COMPANIONS[profile.companion_id] || COMPANIONS[DEFAULT_COMPANION]
  const episodes = recentEpisodes(user.id, 5)
  const gap = daysSinceLastVisit(user.id)
  const rel = getRelation(user.id)
  const level = levelOf(rel.xp)

  const sessionId = uid('s_')
  run(
    'INSERT INTO sessions (id, user_id, started_at, scenario_id) VALUES (?, ?, ?, ?)',
    sessionId, user.id, now(), scenario?.id || ''
  )

  // 场景模式：开场就是剧本里的第一句
  if (scenario) {
    saveMessage({ sessionId, userId: user.id, role: 'assistant', content: scenario.opener })
    return {
      sessionId,
      opening: scenario.opener,
      topics: [],
      scenario: {
        id: scenario.id,
        title: scenario.title,
        titleEn: scenario.titleEn,
        emoji: scenario.emoji,
        color: scenario.color,
        goals: scenario.goals,
        hints: scenario.hints,
        where: scenario.where,
      },
      companion,
      level,
      episodes: [],
      gapDays: gap,
    }
  }

  // 开场钩子：优先追问情节记忆，其次按关系等级给破冰
  let opening
  const first = episodes[0]
  if (first?.followup) {
    const intro = gap >= 3 ? `It's been ${gap} days. ` : ''
    opening = `${intro}${first.followup}`
  } else if (episodes.length) {
    opening = gap >= 7 ? `You're back. I'd started to think you'd given up on me.` : `Hey. How's the week going?`
  } else {
    opening =
      level.level >= 2
        ? `Hey you. What's actually on your mind today?`
        : `Hi — I'm ${companion.name}. We can just talk, and I'll help where it helps. What brought you here?`
  }

  const topics = buildTopics({ episodes, gap, level, profile })

  saveMessage({ sessionId, userId: user.id, role: 'assistant', content: opening })

  return {
    sessionId,
    opening,
    topics,
    companion,
    level,
    episodes: episodes.map((e) => ({ event: e.event, when: e.happened_at })),
    gapDays: gap,
  }
})

function buildTopics({ episodes, gap, level, profile }) {
  const t = []
  if (episodes[0]?.followup) t.push({ label: '继续上次', prompt: episodes[0].followup, kind: 'episode' })
  t.push({ label: '聊今天', prompt: "Let me tell you about my day.", kind: 'daily' })
  t.push({ label: '随便聊', prompt: "I don't know what to say. Ask me something.", kind: 'free' })
  if ((profile?.goals || '').match(/interview|面试/i)) t.push({ label: '模拟面试', prompt: "Can we do a job interview practice?", kind: 'scene' })
  else if ((profile?.goals || '').match(/travel|旅行/i)) t.push({ label: '旅行英语', prompt: "Let's talk about travelling. I want to book a trip.", kind: 'scene' })
  else t.push({ label: '练个场景', prompt: "Can we practise ordering coffee?", kind: 'scene' })
  return t.slice(0, 3)
}

// ─────────────────────── 对话（SSE 流式） ───────────────────────

app.post('/api/chat', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })

  const { sessionId, text } = req.body || {}
  if (!sessionId || !text?.trim()) return reply.code(400).send({ error: '缺少 sessionId 或 text' })
  // 一条消息最多 2000 字：粘一整本书进来只会白白烧掉 token
  if (text.length > 2000) return reply.code(400).send({ error: '一次说得太长了，控制在 2000 字以内' })

  const session = one('SELECT * FROM sessions WHERE id = ? AND user_id = ?', sessionId, user.id)
  if (!session) return reply.code(404).send({ error: '会话不存在' })

  const profile = ensureProfile(user.id)
  const companion = COMPANIONS[profile.companion_id] || COMPANIONS[DEFAULT_COMPANION]
  const rel = getRelation(user.id)
  const level = levelOf(rel.xp)

  saveMessage({ sessionId, userId: user.id, role: 'user', content: text.trim() })

  const history = recentMessages(sessionId, 12)
  const episodes = recentEpisodes(user.id, 5)
  // 四层记忆 + 变化：她记得的不该只有最近几条情节，
  // 还有「上个月起你就在准备面试」「你上周改口说先不辞职了」
  const memory = buildMemoryContext(user.id)

  // 场景模式用另一套 prompt：她变成场景里的角色，且当场不纠错
  const scenario = session.scenario_id ? getScenario(session.scenario_id) : null
  const system = scenario
    ? buildScenarioPrompt({ companion, scenario, profile, level, episodes })
    : buildSystemPrompt({ companion, profile, level, episodes, recent: history })

  // 记忆接在系统提示词后面。场景模式也接：她演店员也还是记得你，
  // 只是不会突然跳出来说「你上次说……」——这条由 prompt 里的
  // 场景约束管着，不用在这里区分。
  const systemWithMemory = memory ? `${system}\n\n${memory}` : system

  const messages = [
    { role: 'system', content: systemWithMemory },
    ...history.map((m) => ({ role: m.role, content: m.content })),
  ]

  reply.raw.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  })

  const send = (obj) => reply.raw.write(`data: ${JSON.stringify(obj)}\n\n`)

  let full = ''
  try {
    for await (const delta of streamChat(messages, { temperature: 0.9, maxTokens: 320, userId: user.id })) {
      full += delta
      send({ type: 'delta', text: delta })
    }
  } catch (e) {
    send({ type: 'error', message: String(e.message || e) })
  }

  if (full.trim()) {
    saveMessage({ sessionId, userId: user.id, role: 'assistant', content: full.trim() })
  }

  // 纠错：独立于对话流，前端单独展示，不打断陪伴感
  // 场景模式当场不纠错——真实对话里没人会打断你改语法，复盘时一起说
  let correction = null
  if (!scenario) {
    try {
      const raw = await complete(
        [
          { role: 'system', content: correctionPrompt(level.level) },
          { role: 'user', content: `LEARNER: ${text.trim()}` },
        ],
        { userId: user.id }
      )
      const parsed = JSON.parse(raw)
      if (!parsed.skip && parsed.original && parsed.better) {
        correction = parsed
        send({ type: 'correction', correction: parsed })
      }
    } catch {
      /* 纠错失败不影响对话 */
    }
  }

  // 关系结算：轮数 + 新表达 + 主动分享
  const shared = /\b(I (felt|thought|went|did|had|was)|yesterday|last week|today I)\b/i.test(text)
  const awardRes = award(user.id, { turns: 1, newExpressions: correction ? 1 : 0, sharedMoments: shared ? 1 : 0 })
  send({ type: 'relation', relation: awardRes })
  bump(user.id, 'turns', 1)
  // 开口时长估算：一句话大约 0.45 秒/词
  bump(user.id, 'speak_seconds', Math.max(2, Math.round(text.trim().split(/\s+/).length * 0.45)))

  // 单词本：从这句里顺手长出 1-2 个词（不打扰对话）
  let newWords = []
  try {
    const picked = await extractWords(text.trim(), complete, !isMock, profile?.goals || '')
    // 自由聊天没有场景 id，但「聊什么」本身就是语境：
    // 跟 AI 聊工作学到的词，和聊旅行学到的词，不是一回事。
    // 所以拿最近一个记忆主题当语境标签，比统一记成 'chat' 有意义。
    const chatContext = chatContextOf(user.id)
    for (const w of picked) {
      const before = findByWord(user.id, w.word)
      const saved = addWord(user.id, {
        word: w.word,
        phonetic: w.phonetic || '',
        meaning: w.meaning || '',
        pos: w.pos || '',
        example: w.example || '',
        source: 'chat',
        context: chatContext,
      })
      if (saved && !before) {
        newWords.push({ word: saved.word, meaning: saved.meaning, phonetic: saved.phonetic })
        bump(user.id, 'words_new', 1)
      }
    }
    if (newWords.length) send({ type: 'words', words: newWords })
  } catch {
    /* 抽词失败不影响对话 */
  }

  send({ type: 'done', text: full, correction, words: newWords })
  reply.raw.end()

  // ── 语音预合成：回复一落地就在后台把音频做出来，塞进 TTS 缓存 ──
  // 前端自动朗读是「文本完 → 调 /api/tts」，有 ~2s 的微软往返。
  // 用户读字的时间里音频已经悄悄备好，点开/自动播基本是秒出。
  // 缓存键必须和前端取的完全一致：语音偏好 + 默认 rate/pitch + 同样的文本清洗。
  // 用户配了自带 TTS 时不预合成——那条路不经这个缓存，别白烧内置通道。
  if (full.trim() && resolveConfig(user.id, 'tts')?.source !== 'user') {
    const voiceId = voiceFor(profile, companion)
    const clean = String(full).replace(/\*\*(.+?)\*\*/g, '$1').replace(/[*_`]/g, '')
    synthesize(clean.slice(0, 1200), { voice: voiceId }).catch(() => {})
  }
})

// ─────────────────────── 结束会话：复盘 + 记忆 + 卡片 ───────────────────────

app.post('/api/session/end', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })

  const { sessionId } = req.body || {}
  const session = one('SELECT * FROM sessions WHERE id = ? AND user_id = ?', sessionId, user.id)
  if (!session) return reply.code(404).send({ error: '会话不存在' })

  const msgs = all(
    'SELECT role, content FROM messages WHERE session_id = ? ORDER BY created_at ASC',
    sessionId
  )
  const userTurns = msgs.filter((m) => m.role === 'user')
  const transcript = msgs.map((m) => `${m.role === 'user' ? 'LEARNER' : 'COMPANION'}: ${m.content}`).join('\n')

  const scenario = session.scenario_id ? getScenario(session.scenario_id) : null

  // 1) 四层记忆抽取
  const memories = await extractMemories(user.id, transcript, sessionId)
  const { episodes } = memories

  // 2) 表达升级卡（场景模式改为场景复盘，带目标命中）
  const cards = []
  let scenarioReview = null
  if (userTurns.length) {
    if (scenario) {
      scenarioReview = await runScenarioReview({ user, scenario, transcript, cards })
    } else {
      const sample = userTurns
        .slice(-8)
        .map((m, i) => `${i + 1}. ${m.content}`)
        .join('\n')
      try {
        const raw = await complete(
          [
            {
              role: 'system',
              content: `You are helping an English learner review their spoken English. Pick 3-5 sentences from their turns that could sound notably more natural, and rewrite each one.

Return JSON only: {"items":[{"original":"exact learner words","better":"natural English","note":"<=12 words why"}]}
Choose only genuinely improvable lines. If nothing is worth it, return {"items":[]}.`,
            },
            { role: 'user', content: sample },
          ],
          { userId: user.id }
        )
        const parsed = JSON.parse(raw)
        for (const it of parsed.items || []) {
          if (it.original && it.better) {
            addCard(user.id, { original: it.original, better: it.better, note: it.note || '' })
            cards.push(it)
          }
        }
      } catch {
        /* 复盘失败不阻塞 */
      }
    }
  }

  // 3) 会话小结
  let summary = ''
  try {
    const raw = await complete(
      [
        {
          role: 'system',
          content: scenario
            ? `Summarise this role-play practice in ONE sentence, second person ("You practised…"). Max 20 words. Plain text, no JSON.`
            : 'Summarise this English practice conversation in ONE sentence, second person ("You talked about…"). Max 20 words. Plain text, no JSON.',
        },
        { role: 'user', content: transcript.slice(-3000) },
      ],
      { json: false, userId: user.id }
    )
    summary = raw.replace(/^["'`]|["'`]$/g, '').trim()
  } catch {
    summary = userTurns.length ? `You practised for ${userTurns.length} turns today.` : ''
  }

  run('UPDATE sessions SET ended_at = ?, summary = ? WHERE id = ?', now(), summary, sessionId)

  const rel = getRelation(user.id)
  return {
    summary,
    episodes,
    cards,
    scenario: scenarioReview,
    turns: userTurns.length,
    relation: { ...rel, level: levelOf(rel.xp) },
    cardStats: cardStats(user.id),
    wordStats: wordStats(user.id),
  }
})

/** 场景复盘：命中几个沟通目标 + 两处改进 + 三五个词 */
async function runScenarioReview({ user, scenario, transcript, cards }) {
  const { system, user: userMsg } = scenarioReviewPrompt(scenario, transcript)
  let parsed = null
  try {
    const raw = await complete(
      [
        { role: 'system', content: system },
        { role: 'user', content: userMsg.slice(-3000) },
      ],
      { userId: user.id }
    )
    parsed = JSON.parse(raw)
  } catch {
    /* 落到规则版 */
  }

  if (!parsed) {
    // 规则兜底：至少把对话轮数和目标数给出来
    parsed = {
      summary: `You ran the "${scenario.title}" scenario.`,
      goalsHit: [],
      bestMoment: '',
      fixes: [],
      vocab: [],
    }
  }

  // 改进项进表达卡
  for (const it of (parsed.fixes || []).slice(0, 2)) {
    if (it.original && it.better) {
      addCard(user.id, { original: it.original, better: it.better, note: it.note || '' })
      cards.push(it)
    }
  }

  // 场景词进单词本
  const addedWords = []
  for (const w of (parsed.vocab || []).slice(0, 3)) {
    if (!w.word) continue
    const before = findByWord(user.id, w.word)
    const saved = addWord(user.id, {
      word: w.word,
      meaning: w.meaning || '',
      phonetic: w.phonetic || '',
      source: 'scenario',
      // 记下这个词是在哪个场景里碰到的：同一个词在咖啡馆和面试里
      // 各出现一次，比只在咖啡馆出现三次更能说明它真会了
      context: scenario.id,
    })
    if (saved && !before) {
      addedWords.push({ word: saved.word, meaning: saved.meaning })
      bump(user.id, 'words_new', 1)
    }
  }

  return {
    id: scenario.id,
    title: scenario.title,
    emoji: scenario.emoji,
    color: scenario.color,
    summary: parsed.summary || '',
    goals: scenario.goals.map((g, i) => ({ text: g, hit: (parsed.goalsHit || []).includes(i + 1) })),
    hitCount: (parsed.goalsHit || []).length,
    bestMoment: parsed.bestMoment || '',
    fixes: (parsed.fixes || []).slice(0, 2),
    vocab: addedWords,
  }
}

// ─────────────────────── 语音 ───────────────────────

/**
 * 两条完全独立的语音通道（用户 2026-11-04 明确要求）：
 *
 *   ① 朗读通道（purpose='en-practice' / 默认）
 *      用来念英文单词、例句、跟读材料、听力题。
 *      音色**永远固定**成 DEFAULT_VOICE（云端英文母语模型），
 *      不受用户偏好影响 —— 像多邻国那样，发音必须是准的。
 *
 *   ② 桌宠通道（purpose='pet'）
 *      桌宠自己的台词，用户可以挑本地甜嗓（流萤/三月七…）。
 *      读中文没问题，读英文会自动切回云端。
 *
 * 这样用户在设置里挑「流萤」，不会影响到练口语时的发音。
 */
app.post('/api/tts', async (req, reply) => {
  const { text, voice, purpose } = req.body || {}
  if (!text?.trim()) return reply.code(400).send({ error: '缺少 text' })

  const requestPurpose =
    typeof purpose === 'string' && purpose.trim() ? purpose.trim().toLowerCase() : 'en-practice'

  // 单词和句子从入口就分开。单词通道收到整句时直接拒绝，绝不拿句子音频充数。
  if (requestPurpose === 'word') {
    if (!isLikelyWordSpeech(text)) {
      return reply.code(400).send({ error: '单词朗读只接受一个短词或短词组' })
    }
  }

  const isPet = requestPurpose === 'pet'
  const user = userFromRequest(req)

  // 只有桌宠通道才读用户偏好
  let useVoice = voice
  if (isPet && !useVoice) {
    if (user) {
      const profile = ensureProfile(user.id)
      const companion = COMPANIONS[profile.companion_id] || COMPANIONS[DEFAULT_COMPANION]
      useVoice = voiceFor(profile, companion)
    }
  }

  /**
   * 文本语言判定：本地 GPT-SoVITS 都是中文模型，读英文会走音、吞词、
   * 甚至卡住不出声。所以英文字母占一半以上就强制走云端。
   */
  const letters = text.replace(/[^a-zA-Z]/g, '').length
  const visible = text.replace(/\s/g, '').length
  const englishRatio = letters / Math.max(1, visible)

  const wantsLocal = isPet && (useVoice === 'gsv' || useVoice?.startsWith('gsv:'))
  const forceCloud = !isPet || englishRatio > 0.5

  if (wantsLocal && !forceCloud) {
    const prompt = useVoice.startsWith('gsv:') ? useVoice.slice(4) : undefined
    const g = await gsvSynthesize(text.slice(0, 500), prompt)
    if (g) {
      return reply
        .header('Content-Type', g.mime)
        .header('X-TTS-Provider', 'gpt-sovits')
        .header('X-TTS-Note', 'local-zh-model')
        .header('Cache-Control', 'public, max-age=86400')
        .send(g.buffer)
    }
    // GSV 挂了就继续走下面的通用链路
  }

  /**
   * 朗读通道：标准美式发音，固定一女一男——
   *   听力 / 朗读 / 听写 → Aria（美式女）
   *   跟读示范（purpose=shadow）→ Andrew（美式男）
   * 打电话（purpose=call）→ 独立自然中文声线（和桌宠弹窗同一套配置），偶发英文句子用配对音色。
   * 桌宠通道：用户选了本地音色但要读英文时，也落回美式女声。
   */
  let practiceVoice = requestPurpose === 'shadow' ? 'andrew' : 'aria'
  if (requestPurpose === 'call') {
    const p = user ? ensureProfile(user.id) : {}
    const wantedLang = /[\u4e00-\u9fff]/.test(text) ? 'zh' : 'en'
    const requestedVoice = listVoices().find(
      (v) => v.id === voice && String(v.accent || '').toLowerCase().startsWith(wantedLang)
    )
    practiceVoice = requestedVoice?.id ||
      (wantedLang === 'zh' ? companionZhVoice(p) : companionEnVoice(p))
  }
  if (requestPurpose === 'chat') {
    // 她念自己的英文回复：跟随声线配置（云希→Andrew，默认→Aria）
    practiceVoice = companionEnVoice(user ? ensureProfile(user.id) : null)
  }
  const cloudVoice = !isPet || wantsLocal ? practiceVoice : useVoice || DEFAULT_VOICE

  // 用户自带 TTS：只作用于练习朗读，桌宠仍用内置音色
  if (!isPet && user) {
    const own = resolveConfig(user.id, 'tts')
    if (own?.source === 'user') {
      const buf = await speechFromProvider(text.slice(0, 1600), own)
      if (buf) {
        console.log(`[tts] provider=user:${own.provider} bytes=${buf.length} voice=${own.voice || 'default'}`)
        return reply
          .header('Content-Type', 'audio/mpeg')
          .header('X-TTS-Provider', 'user')
          .header('Cache-Control', 'public, max-age=86400')
          .send(buf)
      }
    }
  }

  const out = await synthesize(text.slice(0, 1600), { voice: cloudVoice, purpose: requestPurpose })
  // 临时诊断日志：谁在播、播了多长、原文是什么
  console.log(
    `[tts] purpose=${requestPurpose} provider=${out ? out.provider : 'none'} bytes=${out ? out.buffer.length : 0} voice=${cloudVoice} text="${text.slice(0, 80)}${text.length > 80 ? '…' : ''}"`
  )
  if (!out) return reply.code(503).send({ error: 'TTS 不可用，请使用浏览器语音' })
  return reply
    .header('Content-Type', out.mime)
    .header('X-TTS-Provider', out.provider)
    .header('X-TTS-Purpose', requestPurpose)
    .header('X-TTS-Note', wantsLocal && forceCloud ? 'switched-to-cloud-for-english' : '')
    .header('Cache-Control', 'public, max-age=86400')
    .send(out.buffer)
})

/**
 * 流式 TTS：按句切分，逐句推 audio chunk（NDJSON，每行一句）。
 * 前端收到第一句就能播，不用等整段合成。
 */
app.post('/api/tts/stream', async (req, reply) => {
  const { text, voice } = req.body || {}
  if (!text?.trim()) return reply.code(400).send({ error: '缺少 text' })

  reply.raw.writeHead(200, {
    'Content-Type': 'application/x-ndjson; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  })

  let prompt = undefined
  if (typeof voice === 'string' && voice.startsWith('gsv:')) prompt = voice.slice(4)

  try {
    for await (const piece of streamSpeech(text.slice(0, 600), prompt)) {
      reply.raw.write(
        JSON.stringify({
          type: 'audio',
          text: piece.text,
          mime: piece.mime,
          data: piece.buffer.toString('base64'),
        }) + '\n'
      )
    }
    reply.raw.write(JSON.stringify({ type: 'done' }) + '\n')
  } catch (e) {
    reply.raw.write(JSON.stringify({ type: 'error', message: String(e.message || e) }) + '\n')
  }
  reply.raw.end()
})

// 翻译：跟读页、单词页、场景提示都要中文
app.post('/api/translate', async (req, reply) => {
  const { texts, text } = req.body || {}
  if (Array.isArray(texts)) {
    const zh = await translateBatch(texts.slice(0, 20))
    return { zh }
  }
  if (typeof text === 'string' && text.trim()) {
    return { zh: [await translateOne(text)] }
  }
  return reply.code(400).send({ error: '缺少 text 或 texts' })
})

app.post('/api/asr', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const { audioBase64, mime = 'audio/webm' } = req.body || {}
  if (!audioBase64) return reply.code(400).send({ error: '缺少音频' })
  try {
    const buf = Buffer.from(audioBase64, 'base64')
    const res = await transcribe(buf, mime)
    return res
  } catch (e) {
    return reply.code(502).send({ error: String(e.message || e) })
  }
})

// ─────────────────────── 卡片复习 ───────────────────────

app.get('/api/cards', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  return {
    due: dueCards(user.id, 30),
    all: allCards(user.id, 200),
    stats: cardStats(user.id),
  }
})

app.post('/api/cards/review', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const { cardId, grade } = req.body || {}
  const card = reviewCard(user.id, cardId, Number(grade))
  if (!card) return reply.code(404).send({ error: '卡片不存在' })
  return { card, stats: cardStats(user.id) }
})

// ─────────────────────── 单词本 ───────────────────────

app.get('/api/words', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const profile = ensureProfile(user.id)
  // 你的目标下「该会的词」学到哪了（只算进度，不硬塞词表）
  const gk = goalKeyOf(profile?.goals || '')
  const domain = gk ? domainProgress(user.id, gk, domainOf(gk)) : null
  return {
    due: dueWords(user.id, 50),
    all: allWords(user.id, 400),
    stats: wordStats(user.id),
    domain,
    // 这些词分别在几种场合用过：一种算碰过，三种以上才算真会
    contexts: contextBreakdown(user.id),
  }
})

app.post('/api/words', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const { word, meaning, phonetic, pos, example } = req.body || {}
  if (!word?.trim()) return reply.code(400).send({ error: '缺少 word' })
  const saved = addWord(user.id, {
    word: word.trim(),
    meaning: meaning || '',
    phonetic: phonetic || '',
    pos: pos || '',
    example: example || '',
    source: 'manual',
  })
  return { word: saved, stats: wordStats(user.id) }
})

app.post('/api/words/review', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const { wordId, grade } = req.body || {}
  const w = reviewWord(user.id, wordId, Number(grade))
  if (!w) return reply.code(404).send({ error: '词不存在' })
  return { word: w, stats: wordStats(user.id) }
})

app.delete('/api/words/:id', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  deleteWord(user.id, req.params.id)
  return { ok: true, stats: wordStats(user.id) }
})

/** 拼写听写：拿题目（不含答案） */
app.get('/api/words/dictation', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const size = Math.min(20, Number(req.query?.size) || 10)
  return { items: dictationSet(user.id, size), stats: wordStats(user.id) }
})

/** 拼写听写：交答案 */
app.post('/api/words/dictation', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const { wordId, attempt } = req.body || {}
  const res = checkSpelling(user.id, wordId, attempt)
  if (!res) return reply.code(404).send({ error: '词不存在' })
  // 写对了按「勉强」推进一次；写错重置到明天
  if (res.ok) reviewWord(user.id, wordId, 4)
  else if (res.close) reviewWord(user.id, wordId, 3)
  return { ...res, stats: wordStats(user.id) }
})

// ─────────────────────── 跟读 ───────────────────────

app.get('/api/shadow', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const user_id = user.id
  const episodes = recentEpisodes(user_id, 3)
  const profile = ensureProfile(user_id)
  const companion = COMPANIONS[profile.companion_id] || COMPANIONS[DEFAULT_COMPANION]
  const level = levelOf(getRelation(user_id).xp)

  // 跟读句子：优先取她说过的话（真对话里的句子），不够用角色口吻兜底
  const said = all(
    "SELECT content FROM messages WHERE user_id = ? AND role = 'assistant' AND length(content) BETWEEN 20 AND 160 ORDER BY created_at DESC LIMIT 8",
    user_id
  ).map((m) => m.content.replace(/\s+/g, ' ').trim())

  const fallback = [
    `Honestly, I wasn't sure I'd like it at first.`,
    `Right — that's the bit nobody tells you about.`,
    `I've been thinking about it all week, actually.`,
    `It's not about being perfect, it's about not stopping.`,
  ]

  const pool = [...new Set([...said, ...fallback].filter((s) => s && s.length > 12))]
  const picked = []
  const used = new Set()
  while (picked.length < 3 && used.size < pool.length) {
    const i = Math.floor(Math.random() * pool.length)
    if (used.has(i)) continue
    used.add(i)
    picked.push(pool[i])
  }

  return {
    sentences: picked,
    recent: recentShadowing(user_id, 6),
    today: todayStats(user_id),
    companion,
    level,
    episodes: episodes.map((e) => ({ event: e.event })),
    saved: savedForShadow(user_id, 6).map((s) => ({ id: s.id, text: s.text, times: s.times })),
  }
})

app.post('/api/shadow', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const { target, heard } = req.body || {}
  if (!target?.trim()) return reply.code(400).send({ error: '缺少 target' })
  const analysis = analyzeShadowing(target, heard)
  const score = analysis.score
  const rec = addShadowing(user.id, { target, heard: heard || '', score })
  // 如果这句是收藏来的，记一次练习次数（跟读池靠它把练过的往后放）
  const { saveId } = req.body || {}
  if (saveId) markSavePracticed(user.id, saveId)
  return {
    score,
    heard: heard || '',
    record: rec,
    analysis,
    note: '这里依据语音识别文本比较用词差异，不等同于音素级发音评分。',
    today: todayStats(user.id),
  }
})

// ─────────────────────── 学习统计 ───────────────────────

app.get('/api/stats', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const rel = getRelation(user.id)
  return {
    today: todayStats(user.id),
    days: recentDays(user.id, 14),
    words: wordStats(user.id),
    cards: cardStats(user.id),
    relation: { ...rel, level: levelOf(rel.xp) },
  }
})

// ─────────────────────── 今日（一页决定现在做什么） ───────────────────────

app.get('/api/today', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  return buildToday(user.id)
})

// ─────────────────────── 收藏（对话里捡回来的句子） ───────────────────────
// 注意：addWord 已在词库导入里，这里直接用

app.get('/api/saves', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const kind = String(req.query?.kind || '')
  return { saves: listSaves(user.id, kind), stats: saveStats(user.id) }
})

app.post('/api/saves', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const { text, kind = 'shadow', note = '', sessionId = '', asWord = false } = req.body || {}
  if (!String(text || '').trim()) return reply.code(400).send({ error: '缺少句子' })

  const saved = addSave(user.id, { kind, text, note, sessionId })

  // 顺手收词：只收词组里最长的一个实词，不去猜
  let word = null
  if (asWord) {
    const candidate = String(text)
      .match(/[A-Za-z][A-Za-z'-]{3,}/g)
      ?.map((x) => x.toLowerCase())
      .sort((a, b) => b.length - a.length)?.[0]
    if (candidate) word = addWord(user.id, { word: candidate, meaning: '', source: 'save' })
  }

  return { save: saved, word, stats: saveStats(user.id) }
})

app.delete('/api/saves/:id', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  deleteSave(user.id, req.params.id)
  return { ok: true, stats: saveStats(user.id) }
})

// ─────────────────────── 通知（她找你的时候） ───────────────────────

app.get('/api/notify/pending', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const items = pendingNudges(user.id)
  return { items, unread: unreadCount(user.id) + items.length }
})

app.get('/api/notify', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  return { items: listNudges(user.id), unread: unreadCount(user.id) }
})

app.post('/api/notify/read', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const { id } = req.body || {}
  if (id) markNudgeRead(user.id, id)
  else markAllRead(user.id)
  return { ok: true, unread: unreadCount(user.id) }
})

/** 客户端确认「已经弹过这条」：落库去重，避免每次刷新重复弹 */
app.post('/api/notify/ack', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const { kind, title, body, href, ref } = req.body || {}
  if (!kind) return reply.code(400).send({ error: '缺少 kind' })
  pushNudge(user.id, { kind, title: title || '', body: body || '', ref: ref || href || '' })
  return { ok: true }
})

// ─────────────────────── 每周成长信 ───────────────────────

/** 本周的信（没有就现写一封） */
app.get('/api/letters/current', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })

  const week = weekStart()
  let letter = getLetter(user.id, week)
  const profile = ensureProfile(user.id)
  const companion = COMPANIONS[profile.companion_id] || COMPANIONS[DEFAULT_COMPANION]
  const level = levelOf(getRelation(user.id).xp)
  const facts = weeklyFacts(user.id, week)

  if (!letter) {
    let body = ''
    try {
      const { system } = letterPrompt({ facts, companion, profile, level })
      body = await complete([{ role: 'system', content: system }, { role: 'user', content: 'Write the letter.' }], {
        json: false,
        maxTokens: 400,
        temperature: 0.8,
        userId: user.id,
      })
      body = String(body).trim()
    } catch {
      body = ''
    }
    if (!body) body = mockLetter({ facts, companion, profile, level })
    letter = saveLetter(user.id, week, body, facts)
  }

  return { letter: { ...letter, stats: safeJson(letter.stats) }, facts, week, companion }
})

/** 历史信件 */
app.get('/api/letters', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  return {
    letters: listLetters(user.id, 20).map((l) => ({ ...l, stats: safeJson(l.stats) })),
  }
})

app.post('/api/letters/:id/read', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  markRead(user.id, req.params.id)
  return { ok: true }
})

/** 手动让她重写一封（mock 下就是换一种说法） */
app.post('/api/letters/regenerate', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const week = weekStart()
  const profile = ensureProfile(user.id)
  const companion = COMPANIONS[profile.companion_id] || COMPANIONS[DEFAULT_COMPANION]
  const level = levelOf(getRelation(user.id).xp)
  const facts = weeklyFacts(user.id, week)

  let body = ''
  try {
    const { system } = letterPrompt({ facts, companion, profile, level })
    body = await complete([{ role: 'system', content: system }, { role: 'user', content: 'Write the letter.' }], {
      json: false,
      maxTokens: 400,
      temperature: 0.95,
      userId: user.id,
    })
    body = String(body).trim()
  } catch {
    body = ''
  }
  if (!body) body = mockLetter({ facts, companion, profile, level })
  const letter = saveLetter(user.id, week, body, facts)
  return { letter: { ...letter, stats: safeJson(letter.stats) }, facts }
})

function safeJson(s) {
  try {
    return JSON.parse(s || '{}')
  } catch {
    return {}
  }
}

// ─────────────────────── 记忆管理（用户可看可删） ───────────────────────

app.get('/api/memory', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  return {
    // 第一层：会话窗口（不展示，太大）
    episodes: all(
      'SELECT * FROM episodes WHERE user_id = ? ORDER BY pinned DESC, happened_at DESC LIMIT 50',
      user.id
    ),
    // 第二层：心理学标签
    tags: getTags(user.id, 30),
    // 第三层：主题归档
    topics: getTopics(user.id, 20),
    // 第四层：每周小日记
    diary: getDiary(user.id, 5),
    // 第五层：你前后改口过的事（她记得的不是你喜欢什么，是你变了什么）
    changes: all(
      'SELECT * FROM mem_changes WHERE user_id = ? ORDER BY seen_at DESC LIMIT 30',
      user.id
    ),
  }
})

app.post('/api/memory', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const { event, emotion, followup } = req.body || {}
  if (!event?.trim()) return reply.code(400).send({ error: '缺少内容' })
  addEpisode(user.id, { event: event.trim(), emotion: emotion || '', followup: followup || '' })
  return { ok: true }
})

app.put('/api/memory/:id', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const { event, emotion, followup } = req.body || {}
  if (!event?.trim()) return reply.code(400).send({ error: '缺少内容' })
  run(
    'UPDATE episodes SET event = ?, emotion = ?, followup = ? WHERE id = ? AND user_id = ?',
    event.trim(),
    String(emotion || ''),
    String(followup || ''),
    req.params.id,
    user.id
  )
  return {
    ok: true,
    episode: one('SELECT * FROM episodes WHERE id = ? AND user_id = ?', req.params.id, user.id),
  }
})

app.put('/api/memory/:id/pin', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const pinned = req.body?.pinned ? 1 : 0
  run(
    'UPDATE episodes SET pinned = ? WHERE id = ? AND user_id = ?',
    pinned,
    req.params.id,
    user.id
  )
  return { ok: true, pinned: !!pinned }
})

app.delete('/api/memory/:id', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  run('DELETE FROM episodes WHERE id = ? AND user_id = ?', req.params.id, user.id)
  return { ok: true }
})

// ─────────────────────── 听力 ───────────────────────

/** 材料列表（可按等级过滤） */
app.get('/api/listening', async (req) => {
  const level = Number(req.query?.level) || 0
  const clips = listClips(level)
  return {
    clips: clips.map((c) => ({
      id: c.id,
      title: c.title,
      title_zh: c.title_zh,
      source: c.source,
      level: c.level,
      accent: c.accent,
      duration_sec: c.duration_sec,
      note: c.note,
      tags: c.tags,
      sentences: sentencesOf(c).length,
    })),
    levels: [1, 2, 3],
  }
})

/** 单条材料详情（含逐句文本 + 中文） */
app.get('/api/listening/:id', async (req, reply) => {
  const clip = getClip(req.params.id)
  if (!clip) return reply.code(404).send({ error: '材料不存在' })

  const user = userFromRequest(req)
  let progress = null
  if (user) {
    progress = one(
      'SELECT * FROM listening_progress WHERE user_id = ? AND clip_id = ?',
      user.id,
      clip.id
    )
  }

  return {
    ...clip,
    sentences: sentencesOf(clip),
    progress,
  }
})

/** 逐句听写判分 */
app.post('/api/listening/:id/dictation', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })

  const clip = getClip(req.params.id)
  if (!clip) return reply.code(404).send({ error: '材料不存在' })

  const { index, attempt } = req.body || {}
  const sentences = sentencesOf(clip)
  const idx = Number(index)
  if (!Number.isInteger(idx) || idx < 0 || idx >= sentences.length) {
    return reply.code(400).send({ error: 'index 不合法' })
  }

  const target = sentences[idx]
  const result = scoreDictation(target, attempt || '')

  // 累计进度
  const existing = one(
    'SELECT * FROM listening_progress WHERE user_id = ? AND clip_id = ?',
    user.id,
    clip.id
  )
  if (existing) {
    run(
      'UPDATE listening_progress SET plays = plays + 1, dictation_hits = dictation_hits + ?, dictation_total = dictation_total + ?, score = MAX(score, ?), last_at = ? WHERE id = ?',
      result.hits,
      result.total,
      result.score,
      now(),
      existing.id
    )
  } else {
    run(
      'INSERT INTO listening_progress (id, user_id, clip_id, plays, dictation_hits, dictation_total, score, last_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?)',
      uid('lp_'),
      user.id,
      clip.id,
      result.hits,
      result.total,
      result.score,
      now()
    )
  }

  return { ...result, target, index: idx }
})

/** 听力进度汇总 */
app.get('/api/listening/progress/all', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  const rows = all(
    'SELECT * FROM listening_progress WHERE user_id = ? ORDER BY last_at DESC',
    user.id
  )
  const done = rows.filter((r) => r.score >= 80).length
  return {
    items: rows,
    stats: { total: CLIPS.length, practiced: rows.length, mastered: done },
  }
})

// ─────────────────────── 词汇量测试 ───────────────────────

/** 开始一次测试 */
app.post('/api/vocab/start', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })

  const { questions, answers } = buildTest()
  const id = uid('vt_')
  run(
    'INSERT INTO vocab_tests (id, user_id, started_at, asked, correct, estimate, state, answered) VALUES (?, ?, ?, 0, 0, 0, ?, ?)',
    id,
    user.id,
    now(),
    JSON.stringify({ questions, answers }),
    '{}'
  )

  return {
    testId: id,
    total: questions.length,
    questions: questions.map((q) => ({ id: q.id, word: q.word, options: q.options })),
    bands: BAND_META,
  }
})

/** 提交答案并出结果 */
app.post('/api/vocab/submit', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })

  const { testId, answers: userAnswers } = req.body || {}
  const row = one('SELECT * FROM vocab_tests WHERE id = ? AND user_id = ?', testId, user.id)
  if (!row) return reply.code(404).send({ error: '测试不存在' })
  if (row.finished_at) return reply.code(400).send({ error: '已经交过了' })

  let state
  try {
    state = JSON.parse(row.state)
  } catch {
    return reply.code(500).send({ error: '测试数据损坏' })
  }

  const ans = userAnswers || {}
  const result = estimateVocab(state.questions, state.answers, ans)

  let correct = 0
  for (const q of state.questions) {
    if (ans[q.id] === state.answers[q.id]) correct++
  }

  run(
    'UPDATE vocab_tests SET finished_at = ?, asked = ?, correct = ?, estimate = ?, answered = ? WHERE id = ?',
    now(),
    state.questions.length,
    correct,
    result.estimate,
    JSON.stringify(ans),
    testId
  )

  return {
    ...result,
    correct,
    total: state.questions.length,
    history: vocabHistory(user.id),
  }
})

/** 历史测试记录 */
app.get('/api/vocab/history', async (req, reply) => {
  const user = userFromRequest(req)
  if (!user) return reply.code(401).send({ error: '未登录' })
  return { history: vocabHistory(user.id) }
})

function vocabHistory(userId) {
  return all(
    'SELECT id, started_at, finished_at, asked, correct, estimate FROM vocab_tests WHERE user_id = ? AND finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 20',
    userId
  ).map((r) => ({
    id: r.id,
    when: r.finished_at,
    correct: r.correct,
    total: r.asked,
    estimate: r.estimate,
    cefr: r.estimate < 1500 ? 'A1' : r.estimate < 2750 ? 'A2' : r.estimate < 4000 ? 'B1' : r.estimate < 6000 ? 'B2' : r.estimate < 9000 ? 'C1' : 'C2',
  }))
}

// ─────────────────────── 静态资源（生产：前端打包产物） ───────────────────────

const distDir = join(__dirname, '..', '..', 'web', 'dist')

/**
 * SPA 回落规则：
 *   只有「看起来像页面路由」的请求才回 index.html。
 *   带扩展名的（.js / .css / .png …）必须老老实实 404，
 *   否则找不到的 JS 会返回 HTML，浏览器按 JS 解析 HTML → 语法错误 → 整页黑屏。
 */
const ASSET_EXT = /\.(js|mjs|css|png|jpe?g|gif|svg|webp|ico|woff2?|ttf|otf|eot|mp3|wav|ogg|webm|json|map|txt|xml|wasm|zip|pdf)$/i

/**
 * 独立 HTML（public/ 下的静态页面）：
 *   如果是 /xxx.html 且文件真实存在，交给 static 插件直接服务；
 *   不存在才 404。不能回落到 SPA 的 index.html，否则用户会看到
 *   完全不相干的页面（这个 bug 之前让 landing-dark.html 显示成了聊天页）。
 */
const STANDALONE_HTML = /^\/[^/]+\.html$/i

if (existsSync(distDir)) {
  await app.register(staticPlugin, {
    root: distDir,
    // index: false —— 不让 static 插件把 / 直接指到 index.html。
    // 根路径要按会话分流（见下方 setNotFoundHandler）：已登录给 SPA，
    // 未登录直接给落地页，省掉「SPA 启动 → 查会话 → 再跳一次落地页」的双重加载。
    index: false,
    // 不缓存任何静态文件：自用/开发场景下，正确性优先于首屏性能。
    // （之前被旧的 index.html / sw.js / JS 缓存坑过好几次：
    //   改了代码却还在跑旧版，导致「明明关掉了自动朗读却还在响」）
    cacheControl: false,
    etag: false,
    lastModified: false,
  })

  /**
   * 统一的缓存策略（在 onRequest 阶段就写好，static 插件不会覆盖已存在的头）。
   *   带内容哈希的 assets/*.js|css → 长缓存
   *   其它（html / sw.js / 图片）  → 一律 no-store
   */
  app.addHook('onRequest', async (req, reply) => {
    const url = (req.url || '').split('?')[0]
    if (url.startsWith('/api/')) return
    const isHashed = /\/assets\/.*-[A-Za-z0-9_-]{8,}\.(js|css)$/.test(url)
    if (isHashed) {
      reply.header('Cache-Control', 'public, max-age=31536000, immutable')
    } else {
      reply.header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
      reply.header('Pragma', 'no-cache')
      reply.header('Expires', '0')
    }
    // 根路径按会话直出：已登录 → SPA（前端路由会进 /today），未登录 → 落地页本体。
    // 放在 onRequest 钩子里拦下 —— static 插件关掉 index 后对 / 的目录请求
    // 会直接 403，轮不到 notFound handler。
    if (url === '/') {
      return reply.sendFile(userFromRequest(req) ? 'index.html' : 'landing-cel.html')
    }
  })

  app.setNotFoundHandler((req, reply) => {
    const url = (req.url || '').split('?')[0]

    if (url.startsWith('/api/')) {
      return reply.code(404).send({ error: 'Not found' })
    }

    // 独立 HTML 页面：存在就返文件，不存在真 404
    if (STANDALONE_HTML.test(url)) {
      return reply.code(404).type('text/plain').send('Not found')
    }

    // 静态资源找不到 → 真 404，不要回退成 HTML
    if (ASSET_EXT.test(url)) {
      return reply.code(404).type('text/plain').send('Not found')
    }

    // 页面路由 → 交给前端 history 路由
    reply.header('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
    return reply.sendFile('index.html')
  })
}

/**
 * 生产环境启动自检。
 *
 * 目的：把「部署完发现一半功能不能用」的问题在启动时就暴露出来，
 * 而不是等用户访问时才 403 / 麦克风没权限。
 * 这些只是警告，不阻断启动 —— 本机开发和内网试用仍需能跑。
 */
function productionWarnings() {
  if (process.env.NODE_ENV !== 'production') return
  const warns = []
  if (!allowedOrigins.length) {
    warns.push('未设置 CORS_ORIGINS：跨域 POST 会被 CSRF 拦截，请填对外域名（https://your.domain）')
  }
  if (allowedOrigins.some((o) => o.startsWith('http://'))) {
    warns.push('CORS_ORIGINS 里是 http://：麦克风需要 HTTPS，请换成 https://')
  }
  if (isMock) {
    warns.push('未配置模型 key：对话走 mock 预设回复（功能完整，但不会真正理解用户）')
  }
  if (warns.length) {
    console.warn('\n  ⚠ 生产环境配置提醒：')
    for (const w of warns) console.warn('    · ' + w)
    console.warn('')
  }
}

app.listen({ port: PORT, host: '0.0.0.0' }).then(() => {
  console.log(`\n  Echo 语伴 server  →  http://127.0.0.1:${PORT}`)
  console.log(`  LLM: ${providerName}   ASR: ${asrProviderName}${isMock ? '   (mock 模式，填 .env 即可接真模型)' : ''}\n`)
  warmEdgeTts() // 把 python TTS worker 在启动时拉起来，第一句语音不用陪跑冷启动
  productionWarnings()
})
