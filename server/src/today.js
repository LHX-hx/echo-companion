// 今日：（这一页的目的不是「统计」，是「替你决定现在做什么」）
//
// 为什么需要它：八个章节摆在那儿，用户每次都得先做一道选择题——
// 今天练哪个？于是多数人点开聊两句就关了。
// 这里把「今天该干什么」排成一条 10 分钟的路，附带素材预览，
// 让页面在任何数据量下都有内容可看（没数据时给默认素材，不是空白）。
//
// 原则：可以一次都不点。排好的清单不作为任务，只作为建议。

import { one, all, now } from './db.js'
import { wordStats, dueWords } from './words.js'
import { cardStats, dueCards } from './cards.js'
import { todayStats, recentDays } from './stats.js'
import { getRelation } from './relation.js'
import { latestLetter, weekStart } from './letters.js'
import { CLIPS } from './listening.js'

const DAY_MS = 86400000

/** 稳定伪随机：同一天同一用户拿到同一条素材，不会每次刷新都跳 */
function seededPick(list, seed) {
  if (!list.length) return null
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return list[Math.abs(h) % list.length]
}

function hourOfDay() {
  return new Date(now()).getHours()
}

/** 她开口的第一句：跟时间段、连续天数、欠账有关，但不是那种「欢迎回来！」 */
function opening({ hour, streak, dueWords: dw, dueCards: dc, daysSince }) {
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)]

  if (daysSince >= 3) {
    return pick([
      { line: '好几天没见。不用解释，我也没数着。', zh: '直接开口就行。' },
      { line: '你回来了。上次那句话我还留着没改。', zh: '接着上次往下说。' },
    ])
  }
  if (streak >= 7) {
    return { line: `第 ${streak} 天了。我都快习惯你每天来了。`, zh: '今天也不必多，说两句就够。' }
  }
  if (hour < 11) {
    return pick([
      { line: '这么早。先别管学不学，昨晚睡够了吗？', zh: '说两句今天打算干嘛。' },
      { line: '早。你现在说话的声音应该还没醒。', zh: '正好，练的就是这种没准备的时候。' },
    ])
  }
  if (hour >= 23) {
    return pick([
      { line: '这个点还醒着。说一句就放你去睡。', zh: '明天再补，我不催。' },
      { line: '夜里说英语反而容易，因为不紧张。', zh: '随便说点什么。' },
    ])
  }
  if (dw + dc >= 12) {
    return { line: `你手上欠了 ${dw + dc} 个该复习的。不着急，一天还一点。`, zh: '先挑十个，五分钟。' }
  }
  if (dw + dc > 0) {
    return { line: `今天有 ${dw} 个词、${dc} 张卡该看一眼。`, zh: '看完就走，不用聊也行。' }
  }
  return pick([
    { line: '今天没什么欠账。想说什么就说什么。', zh: '没有任务，随便聊。' },
    { line: '你在的那句话我一直记得。今天说点新的？', zh: '从一件小事开始。' },
  ])
}

/**
 * 排今天的清单。
 * 每项都给 minutes 和 why——why 必须说「为什么是今天」，不能是空话。
 */
function buildPlan({ stats, dw, dc, shadowToday, listeningToday, letter, hasWords }) {
  const plan = []

  // 1) 开口：永远是第一项，因为这是这个产品本身
  plan.push({
    id: 'talk',
    kind: 'talk',
    href: '/chat',
    title: '说两句',
    why: stats.turns
      ? `今天已经说了 ${stats.turns} 轮，再补几句就够`
      : '五句话也行，不用组织语言',
    minutes: 5,
    primary: true,
  })

  // 2) 复习：有欠账才排
  if (dw > 0) {
    plan.push({
      id: 'words',
      kind: 'words',
      href: '/words',
      title: `${Math.min(dw, 10)} 个词该看了`,
      why: dw > 10 ? `一共欠 ${dw} 个，今天先还十个` : '都在到期边缘，现在看最省力',
      minutes: 4,
      count: dw,
    })
  }
  if (dc > 0) {
    plan.push({
      id: 'cards',
      kind: 'cards',
      href: '/cards',
      title: `${Math.min(dc, 8)} 张表达卡`,
      why: '是你自己说过的句子，看一眼就想起来',
      minutes: 3,
      count: dc,
    })
  }

  // 3) 跟读：今天还没念过才排
  if (!shadowToday) {
    plan.push({
      id: 'shadow',
      kind: 'shadow',
      href: '/shadow',
      title: '跟着念三句',
      why: hasWords ? '她从你说过的话里挑的句子' : '先念别人的，练嘴型',
      minutes: 4,
    })
  }

  // 4) 听：今天没听就排一段
  if (!listeningToday) {
    plan.push({
      id: 'listening',
      kind: 'listening',
      href: '/listening',
      title: '听一段',
      why: '20 秒的材料，一句一句拆开听',
      minutes: 5,
    })
  }

  // 5) 场景：一周一次就够，别天天面试
  if (stats.weekScenarios < 1) {
    plan.push({
      id: 'scenario',
      kind: 'scenario',
      href: '/scenario',
      title: '演一场',
      why: '这周还没练过场景，挑一个真用得上的',
      minutes: 8,
    })
  }

  // 6) 周信：没读才提醒
  if (letter && !letter.read_at) {
    plan.unshift({
      id: 'letter',
      kind: 'letter',
      href: '/letter',
      title: '她这周写了封信给你',
      why: '还没打开',
      minutes: 3,
      fresh: true,
    })
  }

  return plan
}

export function buildToday(userId) {
  const stats = todayStats(userId)
  const w = wordStats(userId)
  const c = cardStats(userId)
  const rel = getRelation(userId)
  const days = recentDays(userId, 14)
  const letter = latestLetter(userId)
  const dw = w.due
  const dc = c.due

  const daysSince = rel.last_active_at
    ? Math.floor((now() - rel.last_active_at) / DAY_MS)
    : 99

  // 今天做过的：用来把「已经做过的」和「还没做的」分开，页面才不空
  const doneToday = []
  if (stats.turns) doneToday.push({ kind: 'talk', text: `说了 ${stats.turns} 轮` })
  if (stats.words_new) doneToday.push({ kind: 'words', text: `收了 ${stats.words_new} 个新词` })
  if (stats.shadow_count) doneToday.push({ kind: 'shadow', text: `跟读 ${stats.shadow_count} 句` })

  // 今天听没听：听力的练习记录不在 daily_stats 里，单独查
  const listeningToday =
    one(
      'SELECT COUNT(*) AS n FROM listening_progress WHERE user_id = ? AND last_at >= ?',
      userId,
      startOfDay()
    )?.n || 0

  // 这周演过几场
  const weekScenarios =
    one(
      "SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND scenario_id != '' AND started_at >= ?",
      userId,
      startOfWeek()
    )?.n || 0

  const withExtra = {
    turns: stats.turns || 0,
    wordsNew: stats.words_new || 0,
    shadow: stats.shadow_count || 0,
    minutes: Math.max(0, Math.round(((stats.speak_seconds || 0) / 60) * 10) / 10),
    dueWords: dw,
    dueCards: dc,
    streak: rel.streak || 0,
    weekScenarios,
  }

  const plan = buildPlan({
    stats: withExtra,
    dw,
    dc,
    shadowToday: stats.shadow_count || 0,
    listeningToday,
    letter,
    hasWords: w.total > 0,
  })

  const seed = new Date(now()).toISOString().slice(0, 10) + userId

  // 素材预览：让页面「有东西可看」，哪怕一项都没开始
  const previewWord = seededPick(dueWords(userId, 40), seed + 'w') || null
  const previewCard = seededPick(dueCards(userId, 20), seed + 'c') || null
  const previewClip = seededPick(
    CLIPS.filter((x) => x.level <= 2),
    seed + 'l'
  ) || null

  // 收藏的句子：还没练过的优先
  const saved = all(
    'SELECT * FROM saves WHERE user_id = ? ORDER BY COALESCE(last_at, 0) ASC, created_at DESC LIMIT 3',
    userId
  )
  const savedShadow = saved.filter((s) => s.kind === 'shadow')

  return {
    date: new Date(now()).toISOString().slice(0, 10),
    opening: opening({
      hour: hourOfDay(),
      streak: rel.streak || 0,
      dueWords: dw,
      dueCards: dc,
      daysSince,
    }),
    stats: withExtra,
    plan,
    doneToday,
    days,
    letter: letter ? { id: letter.id, week: letter.week_start, read: !!letter.read_at } : null,
    week: weekStart(),
    preview: {
      word: previewWord
        ? { word: previewWord.word, phonetic: previewWord.phonetic, meaning: previewWord.meaning }
        : null,
      card: previewCard
        ? { original: previewCard.original, better: previewCard.better, note: previewCard.note }
        : null,
      clip: previewClip
        ? {
            id: previewClip.id,
            title: previewClip.title,
            title_zh: previewClip.title_zh,
            level: previewClip.level,
            seconds: previewClip.duration_sec,
            firstLine: (previewClip.transcript || [])[0] || '',
          }
        : null,
      saved: savedShadow.map((s) => ({ id: s.id, text: s.text, times: s.times })),
    },
    counts: {
      words: w.total,
      wordsKnown: w.known,
      cards: c.total,
      saved: saved.length,
    },
  }
}

function startOfDay() {
  const d = new Date(now())
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

function startOfWeek() {
  const day = new Date(now()).getDay() // 0=周日
  const diff = (day + 6) % 7 // 周一为一周开始
  const d = new Date(now())
  d.setHours(0, 0, 0, 0)
  return d.getTime() - diff * DAY_MS
}
