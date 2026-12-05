// 每周成长信：她写给你的，不是系统报表。
//
// 关键差别：百词斩/多邻国给你的是一串数字和排名；这里给的是一个人
// 对你这周的观察——你哪儿说得比上周好了、她注意到你总在躲什么、
// 下周想跟你聊什么。

import { one, all, run, uid, now } from './db.js'
import { levelOf } from './personas.js'

const DAY_MS = 86400000

/** 本周（周一起）的起始日 YYYY-MM-DD */
export function weekStart(ts = now()) {
  const d = new Date(ts)
  const day = d.getUTCDay() // 0=Sun
  const diff = day === 0 ? 6 : day - 1
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - diff))
  return monday.toISOString().slice(0, 10)
}

export function getLetter(userId, week) {
  return one('SELECT * FROM letters WHERE user_id = ? AND week_start = ?', userId, week)
}

export function latestLetter(userId) {
  return one('SELECT * FROM letters WHERE user_id = ? ORDER BY created_at DESC LIMIT 1', userId)
}

export function listLetters(userId, limit = 12) {
  return all('SELECT * FROM letters WHERE user_id = ? ORDER BY created_at DESC LIMIT ?', userId, limit)
}

export function saveLetter(userId, week, body, stats) {
  const existing = getLetter(userId, week)
  if (existing) {
    run('UPDATE letters SET body = ?, stats = ? WHERE id = ?', body, JSON.stringify(stats || {}), existing.id)
    return one('SELECT * FROM letters WHERE id = ?', existing.id)
  }
  const id = uid('l_')
  run(
    'INSERT INTO letters (id, user_id, week_start, body, stats, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    id, userId, week, body, JSON.stringify(stats || {}), now()
  )
  return one('SELECT * FROM letters WHERE id = ?', id)
}

export function markRead(userId, letterId) {
  run('UPDATE letters SET read_at = ? WHERE id = ? AND user_id = ?', now(), letterId, userId)
}

/** 汇总这周的数据，喂给模型 */
export function weeklyFacts(userId, week) {
  const start = Date.parse(week + 'T00:00:00Z')
  const end = start + 7 * DAY_MS

  const stats = all(
    'SELECT * FROM daily_stats WHERE user_id = ? AND day >= ? AND day < ? ORDER BY day ASC',
    userId, week, new Date(end).toISOString().slice(0, 10)
  )

  const activeDays = stats.filter((s) => s.turns > 0).length
  const minutes = Math.round((stats.reduce((a, s) => a + s.speak_seconds, 0) / 60) * 10) / 10
  const turns = stats.reduce((a, s) => a + s.turns, 0)
  const newWords = stats.reduce((a, s) => a + s.words_new, 0)
  const shadow = stats.reduce((a, s) => a + s.shadow_count, 0)

  const wordsAdded = all(
    'SELECT word, meaning FROM words WHERE user_id = ? AND created_at >= ? AND created_at < ? ORDER BY created_at DESC LIMIT 12',
    userId, start, end
  )

  const cardsAdded = all(
    'SELECT original, better FROM cards WHERE user_id = ? AND created_at >= ? AND created_at < ? ORDER BY created_at DESC LIMIT 8',
    userId, start, end
  )

  const sessions = all(
    "SELECT summary FROM sessions WHERE user_id = ? AND started_at >= ? AND started_at < ? AND summary != '' ORDER BY started_at DESC LIMIT 6",
    userId, start, end
  )

  const episodes = all(
    'SELECT event FROM episodes WHERE user_id = ? AND happened_at >= ? AND happened_at < ? ORDER BY happened_at DESC LIMIT 8',
    userId, start, end
  )

  const prevStart = start - 7 * DAY_MS
  const prevStats = all(
    'SELECT * FROM daily_stats WHERE user_id = ? AND day >= ? AND day < ?',
    userId, new Date(prevStart).toISOString().slice(0, 10), week
  )
  const prevTurns = prevStats.reduce((a, s) => a + s.turns, 0)

  // 最常卡住的语法点（从表达卡里出现频率最高的关键词猜）
  const stuckOn = detectStuckOn(cardsAdded)

  return {
    week,
    activeDays,
    minutes,
    turns,
    newWords,
    shadow,
    prevTurns,
    trend: prevTurns ? Math.round(((turns - prevTurns) / prevTurns) * 100) : null,
    wordsAdded,
    cardsAdded,
    sessions: sessions.map((s) => s.summary),
    episodes: episodes.map((e) => e.event),
    stuckOn,
  }
}

/** 从表达卡里找反复出现的错误类型，让信里能说「你总在这儿绊一下」 */
function detectStuckOn(cards) {
  const text = cards.map((c) => `${c.original} ${c.better}`).join(' ').toLowerCase()
  const patterns = [
    [/\b(am|is|are|was|were)\s+(agree|disagree)/, 'adding "be" before a verb ("I am agree")'],
    [/\bthinked|goed|buyed|teached\b/, 'irregular past tenses ("thinked" instead of "thought")'],
    [/\bmore (better|worse|easier)\b/, 'double comparatives ("more better")'],
    [/\bdiscuss about\b/, '"discuss" taking an extra "about"'],
    [/\bhow to say\b/, 'word order in questions ("how do you say")'],
    [/\bvery (like|want|need)\b/, '"very" sitting in front of a verb'],
    [/\bin the last (time|week)\b/, 'extra prepositions ("in the last time")'],
  ]
  for (const [re, label] of patterns) if (re.test(text)) return label
  return ''
}

export function letterPrompt({ facts, companion, profile, level }) {
  const factsText = [
    `Days practised: ${facts.activeDays}/7`,
    `Minutes speaking: ${facts.minutes}`,
    `Conversation turns: ${facts.turns}${facts.trend !== null ? ` (last week: ${facts.prevTurns}, ${facts.trend > 0 ? '+' : ''}${facts.trend}%)` : ''}`,
    `New words kept: ${facts.newWords}`,
    `Sentences shadowed: ${facts.shadow}`,
    facts.wordsAdded.length ? `Words they picked up: ${facts.wordsAdded.map((w) => w.word).join(', ')}` : '',
    facts.cardsAdded.length ? `Phrases they fixed: ${facts.cardsAdded.map((c) => c.better).join(' | ')}` : '',
    facts.episodes.length ? `Things they told you: ${facts.episodes.join('; ')}` : '',
    facts.sessions.length ? `Session notes: ${facts.sessions.join(' / ')}` : '',
  ].filter(Boolean).join('\n')

  return {
    system: `You are ${companion.name}, a ${companion.job} in ${companion.city}, writing a short weekly letter to a Chinese learner of English you have been talking with. This is NOT a progress report. It is a letter from a friend.

Their name: ${profile?.user_name || 'your friend'}
Your relationship stage: LV${level.level} ${level.name}
Your voice: ${companion.speechStyle}
You dislike: ${companion.dislikes.join(', ')}

Write 3 short paragraphs in ENGLISH (they are learning — this is reading practice), total under 110 words:
1. Something specific you noticed about them this week (use the real data below — a word they picked up, a thing they told you, a phrase they fixed).
2. What you think they are avoiding or struggling with, said gently and honestly. If they were absent, say you noticed, without guilt-tripping.
3. What you want to talk about next week — one concrete question.

Rules:
- Plain text only. No headings, no bullet points, no emoji, no "Dear".
- Do not list numbers mechanically. One or two at most, woven in naturally.
- If they barely practised, be brief and warm, not disappointed. Never lecture.
- End with your name on its own line.

DATA FOR THIS WEEK:
${factsText}`,
    user: 'Write the letter.',
  }
}

/** mock 版成长信：规则拼装，保证零配置也能看到效果 */
export function mockLetter({ facts, companion, profile, level }) {
  const c = companion?.name || 'Nova'
  const lines = []

  // 第一段：具体的观察
  const bits = []
  if (facts.wordsAdded.length) bits.push(`"${facts.wordsAdded[0].word}"`)
  // 只引「短语级」的改写；整句建议塞进信里会像机器人
  const shortPhrase = (facts.cardsAdded || []).find((c) => c.better && c.better.length <= 40)
  if (shortPhrase) bits.push(`"${shortPhrase.better}"`)
  const said = facts.episodes[0]

  if (facts.activeDays === 0) {
    lines.push(`I did not hear from you at all this week. I am not keeping score — I just noticed the quiet.`)
  } else if (bits.length) {
    lines.push(
      `You came by ${facts.activeDays} ${facts.activeDays === 1 ? 'day' : 'days'} this week, and you started using ${bits.join(' and ')} without me prompting you. That is the bit that actually matters.`
    )
  } else if (said) {
    lines.push(`You told me about ${String(said).toLowerCase()} this week. I have been thinking about it since.`)
  } else {
    lines.push(`We talked ${facts.activeDays} ${facts.activeDays === 1 ? 'time' : 'times'} this week. Short conversations, but real ones.`)
  }

  // 第二段：她观察到的困难（优先说具体的语法点）
  if (facts.stuckOn) {
    lines.push(`You keep tripping on one thing: ${facts.stuckOn}. It is a small fix, but it will make you sound much more like yourself.`)
  } else if (facts.trend !== null && facts.trend < -30) {    lines.push(`You were around less than last week. I would rather you came for five minutes than planned for thirty and skipped it.`)
  } else if (facts.minutes < 3 && facts.activeDays > 0) {
    lines.push(`Your turns are still short — you answer, then stop. Next time, try adding one sentence about how you felt, not just what happened.`)
  } else {
    lines.push(`You still reach for the safe sentence first, then correct yourself. That hesitation is the last thing to go, and it does go.`)
  }

  // 第三段：下周想聊什么
  const nextTopic = facts.wordsAdded[0]
    ? `Next week I want to hear you use "${facts.wordsAdded[0].word}" in a story of your own.`
    : `Next week, tell me one thing that annoyed you. Complaining is excellent practice.`

  lines.push(nextTopic)
  lines.push(c)

  return lines.join('\n\n')
}
