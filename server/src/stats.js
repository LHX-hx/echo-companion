// 学习统计：把「今天练了多少」变成看得见的数字。
// 不做打卡惩罚——只记录，不催。

import { one, all, run, now, uid } from './db.js'

/**
 * 把时间戳转成 `YYYY-MM-DD` 的日期键（UTC）。
 * 全项目按天存统计，统一用这个格式做主键，避免时区导致的重复行。
 */
function dayKey(ts = now()) {
  return new Date(ts).toISOString().slice(0, 10)
}

/**
 * 确保某用户在某天有一行统计记录，没有就补一行全 0 的。
 * 这样后面 bump 可以直接 UPDATE，不用先判断存在性。
 */
function ensureDay(userId, day = dayKey()) {
  one('SELECT * FROM daily_stats WHERE user_id = ? AND day = ?', userId, day) ||
    run('INSERT INTO daily_stats (user_id, day) VALUES (?, ?)', userId, day)
  return one('SELECT * FROM daily_stats WHERE user_id = ? AND day = ?', userId, day)
}

/**
 * 累加「今天」的某项统计。
 * @param {string} field 只允许白名单里的四个字段，防止调用方拼 SQL 注入列名
 * @param {number} amount 增量，默认 +1
 *
 * 设计取舍：只记录、不设目标、不做打卡惩罚，所以这里没有「达标」逻辑。
 */
export function bump(userId, field, amount = 1) {
  const day = dayKey()
  ensureDay(userId, day)
  const allowed = ['speak_seconds', 'turns', 'words_new', 'shadow_count']
  if (!allowed.includes(field)) return
  run(`UPDATE daily_stats SET ${field} = ${field} + ? WHERE user_id = ? AND day = ?`, amount, userId, day)
}

/** 取今日统计（全 0 兜底，前端不用处理 null） */
export function todayStats(userId) {
  const row = ensureDay(userId)
  return row || { user_id: userId, day: dayKey(), speak_seconds: 0, turns: 0, words_new: 0, shadow_count: 0 }
}

/**
 * 最近 N 天的练习量，**没练的日子补 0**。
 * 补零是为了前端能直接画柱状图，不用自己对齐日期。
 */
export function recentDays(userId, n = 14) {
  const rows = all(
    'SELECT * FROM daily_stats WHERE user_id = ? ORDER BY day DESC LIMIT ?',
    userId, n
  )
  const map = new Map(rows.map((r) => [r.day, r]))
  const out = []
  const DAY_MS = 86400000
  for (let i = n - 1; i >= 0; i--) {
    const d = dayKey(now() - i * DAY_MS)
    const r = map.get(d)
    out.push({
      day: d,
      minutes: Math.round(((r?.speak_seconds || 0) / 60) * 10) / 10,
      turns: r?.turns || 0,
      words: r?.words_new || 0,
      shadow: r?.shadow_count || 0,
    })
  }
  return out
}

// ───────────── 跟读（她念一句，你跟着念） ─────────────

/** 保存一次跟读结果，同时给今日跟读计数 +1 */
export function addShadowing(userId, { target, heard, score }) {
  const id = uid('sh_')
  run(
    'INSERT INTO shadowing (id, user_id, target, heard, score, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    id, userId, String(target || ''), String(heard || ''), Number(score) || 0, now()
  )
  bump(userId, 'shadow_count', 1)
  return one('SELECT * FROM shadowing WHERE id = ?', id)
}

/** 最近的跟读记录（供「跟读练习」页显示历史句子） */
export function recentShadowing(userId, limit = 20) {
  return all('SELECT * FROM shadowing WHERE user_id = ? ORDER BY created_at DESC LIMIT ?', userId, limit)
}

/**
 * 跟读打分：没有真 ASR 置信度时，用「词重合率 + 长度接近度」估算。
 * 这是刻意保守的近似——给的是「像不像」，不是「对不对」。
 */
export function analyzeShadowing(target, heard) {
  const norm = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s']/g, ' ')
      .split(/\s+/)
      .filter(Boolean)

  const t = norm(target)
  const h = norm(heard)
  if (!t.length) return { score: 0, targetWords: [], heardWords: [], missing: [], extra: [] }
  if (!h.length) return { score: 0, targetWords: t, heardWords: [], missing: [...new Set(t)], extra: [] }

  // 最长公共子序列，按词算
  const m = t.length, n = h.length
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0))
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = t[i - 1] === h[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1])
    }
  }
  const lcs = dp[m][n]
  const recall = lcs / m
  const precision = lcs / n
  const f1 = recall + precision ? (2 * recall * precision) / (recall + precision) : 0
  const targetSet = new Set(t)
  const heardSet = new Set(h)
  return {
    score: Math.round(f1 * 100),
    matchedWords: lcs,
    targetWordCount: m,
    heardWordCount: n,
    missing: [...new Set(t.filter((word) => !heardSet.has(word)))].slice(0, 12),
    extra: [...new Set(h.filter((word) => !targetSet.has(word)))].slice(0, 12),
  }
}

export function scoreShadowing(target, heard) {
  return analyzeShadowing(target, heard).score
}
