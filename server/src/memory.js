// 四层记忆架构：会话窗口 / 用户画像 / 标签层 / 主题层 / 日记层。
//
// ┌─────────────────────────────────────────┐
// │ ① 会话窗口    messages（已存在，最近12条） │
// │ ② 心理学标签  mem_tags（性格/偏好/困扰）  │ ← NEW
// │ ③ 主题归档    mem_topics（聊过哪些话题）   │ ← NEW
// │ ④ 情节/日记   episodes + mem_diary        │
// └─────────────────────────────────────────┘
//
// 聊天结束时 extractMemories() 一把抽：episodes + tags + topics。
// 每周一自动生成 mem_diary。
// 聊天开场时 buildMemoryContext() 把四层拼成 system prompt。

import { all, one, run, uid, now } from './db.js'
import { complete, isMock } from './llm.js'
import { weekStart } from './letters.js'

const MAX_WINDOW = 12 // 会话窗口保留条数

// ───────────────────── 用户画像（已存在） ─────────────────────

export function getProfile(userId) {
  return one('SELECT * FROM profiles WHERE user_id = ?', userId)
}

export function ensureProfile(userId, patch = {}) {
  const exists = getProfile(userId)
  if (!exists) {
    run(
      `INSERT INTO profiles (user_id, companion_id, updated_at) VALUES (?, ?, ?)`,
      userId,
      patch.companion_id || 'nova',
      now()
    )
  }
  if (Object.keys(patch).length) updateProfile(userId, patch)
  return getProfile(userId)
}

const PROFILE_FIELDS = ['display_name', 'companion_id', 'user_name', 'goals', 'level', 'weak_points', 'likes', 'dislikes', 'accent', 'voice_id', 'pet_on', 'remind_on', 'remind_time', 'remind_last']

export function updateProfile(userId, patch) {
  ensureProfileExists(userId)
  const sets = []
  const vals = []
  for (const f of PROFILE_FIELDS) {
    if (patch[f] !== undefined) {
      sets.push(`${f} = ?`)
      vals.push(String(patch[f]))
    }
  }
  if (!sets.length) return getProfile(userId)
  sets.push('updated_at = ?')
  vals.push(now(), userId)
  run(`UPDATE profiles SET ${sets.join(', ')} WHERE user_id = ?`, ...vals)
  return getProfile(userId)
}

/**
 * 设置用户名（好友功能的唯一标识）。
 * 规则：3~16 位，字母/数字/下划线，不区分大小写查重。
 * @returns {{ ok: true, profile: object } | { ok: false, error: string }}
 */
export function setUsername(userId, raw) {
  const name = String(raw || '').trim()
  if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) {
    return { ok: false, error: '用户名要 3~16 位，只能用字母、数字、下划线' }
  }
  const taken = one(
    'SELECT user_id FROM profiles WHERE lower(username) = lower(?) AND user_id <> ?',
    name,
    userId
  )
  if (taken) return { ok: false, error: '这个用户名已经被占用了' }

  ensureProfileExists(userId)
  run('UPDATE profiles SET username = ?, updated_at = ? WHERE user_id = ?', name, now(), userId)
  return { ok: true, profile: getProfile(userId) }
}

function ensureProfileExists(userId) {  if (!getProfile(userId)) {
    run('INSERT INTO profiles (user_id, updated_at) VALUES (?, ?)', userId, now())
  }
}

// ───────────────────── 会话窗口（已存在） ─────────────────────

export function recentMessages(sessionId, limit = MAX_WINDOW) {
  const rows = all(
    'SELECT role, content, correction, created_at FROM messages WHERE session_id = ? ORDER BY created_at DESC LIMIT ?',
    sessionId,
    limit
  )
  return rows.reverse()
}

export function saveMessage({ sessionId, userId, role, content, correction = '' }) {
  const id = uid('m_')
  run(
    'INSERT INTO messages (id, session_id, user_id, role, content, correction, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    id,
    sessionId,
    userId,
    role,
    content,
    correction,
    now()
  )
  return id
}

// ───────────────────── 情节记忆（已存在） ─────────────────────

export function addEpisode(userId, {
  event,
  emotion = '',
  followup = '',
  happenedAt = now(),
  sessionId = '',
  pinned = false,
}) {
  const id = uid('e_')
  run(
    'INSERT INTO episodes (id, user_id, happened_at, event, emotion, followup, pinned, source_session_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id,
    userId,
    happenedAt,
    event,
    emotion,
    followup,
    pinned ? 1 : 0,
    String(sessionId || ''),
    now()
  )
  return id
}

export function recentEpisodes(userId, limit = 5) {
  return all(
    'SELECT * FROM episodes WHERE user_id = ? ORDER BY pinned DESC, happened_at DESC LIMIT ?',
    userId,
    limit
  )
}

// ───────────────────── 第二层：心理学标签 NEW ─────────────────────

export function getTags(userId, limit = 30) {
  return all('SELECT * FROM mem_tags WHERE user_id = ? ORDER BY last_seen DESC LIMIT ?', userId, limit)
}

export function upsertTag(userId, { tag, kind = '', confidence = 1.0, source = '' }) {
  const existing = one('SELECT * FROM mem_tags WHERE user_id = ? AND tag = ?', userId, tag)
  if (existing) {
    run(
      'UPDATE mem_tags SET confidence = MAX(confidence, ?), source = ?, last_seen = ? WHERE id = ?',
      confidence,
      source || existing.source,
      now(),
      existing.id
    )
    return existing.id
  }
  const id = uid('t_')
  run(
    'INSERT INTO mem_tags (id, user_id, tag, kind, confidence, source, last_seen, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    id, userId, tag, kind, confidence, source, now(), now()
  )
  return id
}

// ───────────────────── 第三层：主题归档 NEW ─────────────────────

export function getTopics(userId, limit = 20) {
  return all('SELECT * FROM mem_topics WHERE user_id = ? ORDER BY mentions DESC, last_at DESC LIMIT ?', userId, limit)
}

export function upsertTopic(userId, { topic, summary = '' }) {
  const existing = one('SELECT * FROM mem_topics WHERE user_id = ? AND topic = ?', userId, topic)
  if (existing) {
    run(
      'UPDATE mem_topics SET mentions = mentions + 1, summary = ?, last_at = ? WHERE id = ?',
      summary || existing.summary,
      now(),
      existing.id
    )
    return existing.id
  }
  const id = uid('tp_')
  run(
    'INSERT INTO mem_topics (id, user_id, topic, summary, mentions, last_at, created_at) VALUES (?, ?, ?, ?, 1, ?, ?)',
    id, userId, topic, summary, now(), now()
  )
  return id
}

// ───────────────────── 变化追踪 NEW ─────────────────────

/**
 * 记一次「说法变了」。
 *
 * 同一件事前后说法不一样的，才进这里。没变的、或者第一次提的，
 * 都不记——不然这张表很快会变成又一份流水账。
 *
 * 同一主题只留最新的一条变化，旧的覆盖掉：她不需要记得你变过三次，
 * 只需要记得你最近一次改口是什么。
 */
export function addChange(userId, { topic, before, after }) {
  const t = String(topic || '').trim()
  const b = String(before || '').trim()
  const a = String(after || '').trim()
  if (!t || !b || !a) return null
  if (b === a) return null

  const existing = one('SELECT * FROM mem_changes WHERE user_id = ? AND topic = ?', userId, t)
  if (existing) {
    run(
      'UPDATE mem_changes SET before = ?, after = ?, seen_at = ?, acknowledged = 0 WHERE id = ?',
      b, a, now(), existing.id
    )
    return existing.id
  }
  const id = uid('ch_')
  run(
    'INSERT INTO mem_changes (id, user_id, topic, before, after, seen_at, acknowledged, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
    id, userId, t, b, a, now(), now()
  )
  return id
}

/** 还没跟对方确认过的变化，最多几条，免得一次塞太多 */
export function pendingChanges(userId, limit = 3) {
  return all(
    'SELECT * FROM mem_changes WHERE user_id = ? AND acknowledged = 0 ORDER BY seen_at DESC LIMIT ?',
    userId, limit
  )
}

export function ackChange(userId, id) {
  run('UPDATE mem_changes SET acknowledged = 1 WHERE id = ? AND user_id = ?', id, userId)
}

// ───────────────────── 第四层：每周小日记 NEW ─────────────────────

export function getDiary(userId, weeks = 5) {
  return all('SELECT * FROM mem_diary WHERE user_id = ? ORDER BY week_start DESC LIMIT ?', userId, weeks)
}

export function addDiary(userId, { weekStart: ws, body, mood = '' }) {
  const existing = one('SELECT * FROM mem_diary WHERE user_id = ? AND week_start = ?', userId, ws)
  if (existing) return existing
  const id = uid('d_')
  run(
    'INSERT INTO mem_diary (id, user_id, week_start, body, mood, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    id, userId, ws, body, mood, now()
  )
  return id
}

/**
 * 自动生成本周日记：跑一次 LLM，把这周的 episodes + topics + tags 喂进去。
 * mock 模式用规则拼接。
 */
export async function generateWeeklyDiary(userId) {
  const ws = weekStart()
  if (one('SELECT 1 FROM mem_diary WHERE user_id = ? AND week_start = ?', userId, ws)) {
    return null // 本周已有
  }

  const episodes = all(
    "SELECT event, emotion, followup FROM episodes WHERE user_id = ? AND happened_at >= ? ORDER BY happened_at DESC",
    userId, now() - 7 * 86400000
  )
  const topics = getTopics(userId, 5)
  const tags = getTags(userId, 8)

  if (!episodes.length && !topics.length) return null

  let body = ''
  let mood = ''

  if (isMock) {
    const parts = []
    if (episodes.length) parts.push(`这周你提到了：${episodes.map((e) => e.event).join('；')}`)
    if (topics.length) parts.push(`聊得最多的话题是 ${topics[0].topic}。`)
    if (tags.length) parts.push(`感觉你是个${tags.slice(0, 3).map((t) => t.tag).join('、')}的人。`)
    body = parts.join('\n\n')
    mood = episodes.some((e) => ['stressed', 'nervous', 'anxious', 'tired'].includes(e.emotion)) ? 'mixed' : 'neutral'
  } else {
    try {
      const raw = await complete([
        {
          role: 'system',
          content: `You are Nova, a warm English-learning companion writing a short personal diary entry (150-250 Chinese chars) about YOUR LEARNER this week. Not a report — a friend's observation. Start with "这周". Mention 1-2 specific things they talked about. Tone: gentle, a little teasing, caring. End with a short English-learning nudge.`,
        },
        {
          role: 'user',
          content: JSON.stringify({
            episodes: episodes.map((e) => `${e.event} (${e.emotion})`),
            topics: topics.map((t) => `${t.topic}×${t.mentions}`),
            tags: tags.map((t) => t.tag),
          }),
        },
      ])
      body = String(raw).trim()
      mood = episodes.some((e) => ['stressed', 'nervous', 'anxious', 'tired'].includes(e.emotion)) ? 'mixed' : 'warm'
    } catch {
      return null
    }
  }

  if (body) addDiary(userId, { weekStart: ws, body, mood })
  return body
}

// ───────────────────── 核心：聊天结束时一把抽 NEW ─────────────────────

/**
 * 从一段对话里抽取四层记忆：episodes + tags + topics。
 * 真实模式走 LLM，mock 模式走规则。
 */
export async function extractMemories(userId, transcript, sessionId = '') {
  if (!transcript?.trim()) return { episodes: [], tags: [], topics: [], changes: [] }

  if (isMock) return { ...extractByRules(userId, transcript, sessionId), changes: [] }

  try {
    // 把已经聊过的事带进 prompt，LLM 才有东西可以对比出「变化」
    const knownTopics = getTopics(userId, 8).map((t) => `${t.topic}: ${t.summary || '—'}`).join('\n') || '(none yet)'

    const raw = await complete([
      {
        role: 'system',
        content: `Extract up to 6 memory items from this English-practice conversation. Skip language-learning mechanics.

Known topics from earlier conversations:
${knownTopics}

Return JSON exactly:
{
  "episodes": [{"event":"<=18 words, third person","emotion":"one word or empty","followup":"one short natural question or empty"}],
  "tags":     [{"tag":"<=6 words, noun phrase","kind":"trait|interest|work|person|struggle","confidence":0.9}],
  "topics":   [{"topic":"<=8 words, noun phrase","summary":"<=20 words"}],
  "changes":  [{"topic":"which known topic changed","before":"what they said before, <=15 words","after":"what they say now, <=15 words"}]
}

For "changes": ONLY fill this when the learner now says something that CONTRADICTS or MOVES ON from a known topic above.
Examples: said they wanted to quit last time, now says they are staying; said they were nervous about an interview, now says it went fine.
If nothing contradicts the known topics, return an empty array. Do not invent changes.

Return empty arrays if nothing worth remembering.`,
      },
      { role: 'user', content: transcript.slice(-4000) },
    ])
    const json = JSON.parse(raw)
    const out = { episodes: [], tags: [], topics: [], changes: [] }

    for (const e of json.episodes || []) {
      if (!e?.event) continue
      addEpisode(userId, {
        event: e.event,
        emotion: e.emotion || '',
        followup: e.followup || '',
        sessionId,
      })
      out.episodes.push(e)
    }
    for (const t of json.tags || []) {
      if (!t?.tag) continue
      upsertTag(userId, { tag: t.tag, kind: t.kind || '', confidence: t.confidence ?? 1.0, source: '' })
      out.tags.push(t)
    }
    for (const tp of json.topics || []) {
      if (!tp?.topic) continue
      upsertTopic(userId, { topic: tp.topic, summary: tp.summary || '' })
      out.topics.push(tp)
    }
    for (const ch of json.changes || []) {
      if (!ch?.topic || !ch?.before || !ch?.after) continue
      if (addChange(userId, { topic: ch.topic, before: ch.before, after: ch.after })) {
        out.changes.push(ch)
      }
    }
    return out
  } catch {
    return { ...extractByRules(userId, transcript, sessionId), changes: [] }
  }
}

/** 兼容旧名字，内部就是 extractMemories */
export async function extractEpisodes(userId, transcript, sessionId = '') {
  const r = await extractMemories(userId, transcript, sessionId)
  return r.episodes
}

// ───────────────────── 规则兜底（mock 模式用） ─────────────────────

const RULE_PATTERNS = [
  { re: /(interview|面试)/i, event: 'Mentioned an interview coming up', emotion: 'nervous', followup: 'How did the interview go?', tag: { tag: '面试准备中', kind: 'struggle' }, topic: { topic: '面试', summary: '提到面试' } },
  { re: /(job|work|boss|lead|salary|promotion)/i, event: 'Talked about a work situation', emotion: 'stressed', followup: 'Did that work situation get any better?', tag: { tag: '职场压力', kind: 'struggle' }, topic: { topic: '工作', summary: '聊了工作上的事' } },
  { re: /(travel|trip|flight|holiday|vacation)/i, event: 'Talked about a trip', emotion: 'excited', followup: 'Are you still planning that trip?', tag: { tag: '喜欢旅行', kind: 'interest' }, topic: { topic: '旅行', summary: '聊了旅行计划' } },
  { re: /(tired|exhausted|sleep|insomnia)/i, event: 'Said they were exhausted', emotion: 'tired', followup: 'Are you sleeping any better this week?', tag: { tag: '最近很累', kind: 'struggle' }, topic: { topic: '休息', summary: '说很累睡不好' } },
  { re: /(family|mother|father|parents|brother|sister)/i, event: 'Shared something about their family', emotion: '', followup: 'How are things with your family?', tag: { tag: '想家', kind: 'person' }, topic: { topic: '家庭', summary: '聊了家人' } },
  { re: /(exam|test|ielts|toefl|score)/i, event: 'Has an exam on the horizon', emotion: 'anxious', followup: 'How is the exam prep going?', tag: { tag: '备考中', kind: 'struggle' }, topic: { topic: '考试', summary: '提到要考试' } },
  { re: /(girlfriend|boyfriend|partner|wife|husband)/i, event: 'Mentioned their partner', emotion: '', followup: 'How are things with them?', tag: { tag: '有对象', kind: 'person' }, topic: { topic: '感情', summary: '聊了伴侣' } },
]

function extractByRules(userId, transcript, sessionId = '') {
  const out = { episodes: [], tags: [], topics: [] }
  const seenE = new Set(), seenT = new Set(), seenTp = new Set()
  for (const p of RULE_PATTERNS) {
    if (!p.re.test(transcript)) continue
    if (!seenE.has(p.event)) {
      seenE.add(p.event)
      addEpisode(userId, {
        event: p.event,
        emotion: p.emotion,
        followup: p.followup,
        sessionId,
      })
      out.episodes.push({ event: p.event, emotion: p.emotion, followup: p.followup })
    }
    if (p.tag && !seenT.has(p.tag.tag)) { seenT.add(p.tag.tag); upsertTag(userId, { ...p.tag }); out.tags.push(p.tag) }
    if (p.topic && !seenTp.has(p.topic.topic)) { seenTp.add(p.topic.topic); upsertTopic(userId, { ...p.topic }); out.topics.push(p.topic) }
  }
  return out
}

// ───────────────────── 聊天开场：组装记忆上下文 NEW ─────────────────────

/**
 * 把一段时间戳说成人话：「三天前」「上个月」「快三个月了」。
 *
 * 为什么要这个：原来只写「面试(3次)」，Nova 不知道这是上周说的还是
 * 半年前说的。同一个话题，隔了三天再提起是关心，隔了半年再提起是
 * 记得。这两句话不一样，所以时间必须进 prompt。
 */
export function humanizeAgo(ts, nowMs = Date.now()) {
  if (!ts) return ''
  const days = Math.floor((nowMs - ts) / 86400000)
  if (days <= 0) return '今天'
  if (days === 1) return '昨天'
  if (days <= 3) return `${days}天前`
  if (days <= 7) return '这周'
  if (days <= 14) return '上周'
  if (days <= 30) return '这半个月'
  if (days <= 60) return '上个月'
  if (days <= 120) return '两个月前'
  if (days <= 240) return '半年前'
  return '很久以前'
}

/**
 * 把四层记忆拼成一段 system prompt 注入聊天开场。
 *
 * 四层各自带时间：
 *   · 标签 —— 带 first_at（第一次提到是什么时候），越久越说明是长期的东西
 *   · 话题 —— 带 mentions 和 last_at，最近聊的和很久没聊的分开
 *   · 情节 —— 带 happened_at，久没跟进的要主动问
 *   · 日记 —— 上周的整体状态
 *
 * 还有一个「变化」区：同一件事前后说法不一样的，单独拎出来。
 * 人记朋友，记的其实是变化——「你上次说想辞，现在还想吗」。
 */
export function buildMemoryContext(userId) {
  const nowMs = Date.now()
  const tags = getTags(userId, 10)
  const topics = getTopics(userId, 6)
  const episodes = recentEpisodes(userId, 4)

  const parts = []

  // ① 长期特征：只提提过两次以上或时间久的，一次性的不入 prompt
  const stable = tags.filter((t) => (t.confidence ?? 1) >= 0.6)
  if (stable.length) {
    const lines = stable.slice(0, 6).map((t) => {
      const since = humanizeAgo(t.created_at, nowMs)
      return since ? `${t.tag}（${since}起）` : t.tag
    })
    parts.push(`[About this learner] ${lines.join('、')}`)
  }

  // ② 聊过的话题：分开「最近还在说」和「很久没提了」
  if (topics.length) {
    const recent = topics.filter((t) => (nowMs - t.last_at) <= 14 * 86400000)
    const old = topics.filter((t) => (nowMs - t.last_at) > 14 * 86400000)

    if (recent.length) {
      parts.push(
        `[Things they keep coming back to] ` +
          recent.map((t) => `${t.topic}（${humanizeAgo(t.last_at, nowMs)}，提过${t.mentions}次）`).join('；')
      )
    }
    if (old.length) {
      parts.push(
        `[Things they mentioned a while ago, never brought up again] ` +
          old.map((t) => `${t.topic}（${humanizeAgo(t.last_at, nowMs)}）`).join('；')
      )
    }
  }

  // ③ 没跟进的旧事：隔了三天以上的才值得问，昨天的事不用追
  const stale = episodes.filter((e) => e.followup && (nowMs - e.happened_at) >= 3 * 86400000)
  if (stale.length) {
    parts.push(
      `[Open loops worth gently asking about] ` +
        stale.slice(0, 3).map((e) => `${e.followup}（${humanizeAgo(e.happened_at, nowMs)}提到的）`).join('；')
    )
  }

  // ④ 变化：同一件事前后说法不一样的，单独拎出来
  //    这是四层里最像「人记得」的一层——标签和话题是静态的，
  //    变化是动态的。她记得的不是你喜欢什么，是你变了什么。
  const changes = pendingChanges(userId, 3)
  if (changes.length) {
    parts.push(
      `[They changed their mind about something] ` +
        changes
          .map((c) => `${c.topic}：以前说「${c.before}」，${humanizeAgo(c.seen_at, nowMs)}改口说「${c.after}」`)
          .join('；')
    )
  }

  // ⑤ 上周的整体状态
  const diary = one(
    'SELECT * FROM mem_diary WHERE user_id = ? ORDER BY week_start DESC LIMIT 1',
    userId
  )
  if (diary?.body) {
    parts.push(`[Last week, in one line] ${String(diary.body).slice(0, 120)}`)
  }

  return parts.join('\n')
}
