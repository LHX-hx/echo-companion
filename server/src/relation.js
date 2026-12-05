// 关系值：由互动质量累积，不是打卡次数。
// 设计意图见 docs/plan.md §3.3。

import { one, run, uid, now } from './db.js'
import { levelOf } from './personas.js'

const DAY_MS = 86400000

function dayKey(ts = now()) {
  return new Date(ts).toISOString().slice(0, 10)
}

export function getRelation(userId) {
  let rel = one('SELECT * FROM relation WHERE user_id = ?', userId)
  if (!rel) {
    run('INSERT INTO relation (user_id, xp, last_active_at, streak, last_streak_day) VALUES (?, 0, ?, 0, ?)', userId, now(), '')
    rel = one('SELECT * FROM relation WHERE user_id = ?', userId)
  }
  return rel
}

/**
 * 一次互动结算。
 * @param {object} p
 * @param {number} p.turns 本次对话轮数
 * @param {number} p.newExpressions 新表达尝试次数
 * @param {number} p.sharedMoments 主动分享（讲了自己生活里的事）
 */
export function award(userId, { turns = 1, newExpressions = 0, sharedMoments = 0 } = {}) {
  const rel = getRelation(userId)
  const today = dayKey()

  // 基础和互动质量分：说得越多、试得越多、交心越深，涨得越快
  let delta = turns * 3 + newExpressions * 2 + sharedMoments * 4

  // 断联衰减：超过 3 天没来，回来时小幅扣减（不是惩罚，是「关系会淡」）
  const last = rel.last_active_at || 0
  const gapDays = Math.floor((now() - last) / DAY_MS)
  if (gapDays > 3) delta -= Math.min(20, (gapDays - 3) * 3)

  // 连续天数
  let streak = rel.streak || 0
  if (rel.last_streak_day !== today) {
    const yesterday = dayKey(now() - DAY_MS)
    streak = rel.last_streak_day === yesterday ? streak + 1 : 1
  }

  const xp = Math.max(0, (rel.xp || 0) + Math.round(delta))
  run(
    'UPDATE relation SET xp = ?, last_active_at = ?, streak = ?, last_streak_day = ? WHERE user_id = ?',
    xp,
    now(),
    streak,
    today,
    userId
  )

  const before = levelOf(rel.xp || 0)
  const after = levelOf(xp)
  return {
    xp,
    streak,
    delta: Math.round(delta),
    leveledUp: after.level > before.level,
    level: after,
  }
}

/** 签到基础奖励（固定 10，规则简单不易被刷） */
export const CHECKIN_XP = 10

/**
 * 今天是否已签到。
 * 日期用服务端时间算，用户改本机时间无效。
 */
export function checkinStatus(userId) {
  const today = dayKey()
  const rel = getRelation(userId)
  const row = one('SELECT * FROM daily_claims WHERE user_id = ? AND day = ?', userId, today)
  return {
    claimed: !!row,
    day: today,
    xp: row ? row.xp : CHECKIN_XP,
    streak: rel.streak || 0,
    totalXp: rel.xp || 0,
    level: levelOf(rel.xp || 0),
  }
}

/**
 * 领取今日签到奖励。已领过则原样返回，不重复加经验。
 * 连续天数和互动结算用同一套规则。
 */
export function claimDaily(userId) {
  const rel = getRelation(userId)
  const today = dayKey()
  const exists = one('SELECT xp FROM daily_claims WHERE user_id = ? AND day = ?', userId, today)
  if (exists) {
    // 注意顺序：checkinStatus 里 claimed 是 true，这里要覆盖成 false 表示「本次没领到」
    return { ...checkinStatus(userId), claimed: false, delta: 0 }
  }

  run(
    'INSERT INTO daily_claims (user_id, day, xp, created_at) VALUES (?, ?, ?, ?)',
    userId, today, CHECKIN_XP, now()
  )

  // 连续天数：昨天来过就 +1，否则重新从 1 开始
  let streak = rel.streak || 0
  if (rel.last_streak_day !== today) {
    const yesterday = dayKey(now() - DAY_MS)
    streak = rel.last_streak_day === yesterday ? streak + 1 : 1
  }

  const before = levelOf(rel.xp || 0)
  const xp = Math.max(0, (rel.xp || 0) + CHECKIN_XP)
  run(
    'UPDATE relation SET xp = ?, last_active_at = ?, streak = ?, last_streak_day = ? WHERE user_id = ?',
    xp, now(), streak, today, userId
  )
  const after = levelOf(xp)

  return {
    claimed: true,
    delta: CHECKIN_XP,
    day: today,
    xp: CHECKIN_XP,
    streak,
    totalXp: xp,
    leveledUp: after.level > before.level,
    level: after,
  }
}

/** 静默检测：上次来是几天前（用于「你上次说…」的开场钩子） */export function daysSinceLastVisit(userId) {
  const rel = getRelation(userId)
  if (!rel.last_active_at) return 0
  return Math.floor((now() - rel.last_active_at) / DAY_MS)
}
