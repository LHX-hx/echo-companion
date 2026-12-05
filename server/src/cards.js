// 表达升级卡 + 简化 SM-2 间隔复习。
// 卡片不是错题本，是「你上次这么说过，其实可以这么说」。

import { all, one, run, uid, now } from './db.js'

const DAY_MS = 86400000

export function addCard(userId, { original, better, note = '' }) {
  if (!original?.trim() || !better?.trim()) return null
  // 去重：同一句原句不重复建卡
  const dup = one('SELECT id FROM cards WHERE user_id = ? AND lower(original) = lower(?)', userId, original.trim())
  if (dup) return dup.id

  const id = uid('c_')
  run(
    `INSERT INTO cards (id, user_id, original, better, note, due_at, interval_days, ease, reps, lapses, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 1, 2.5, 0, 0, ?)`,
    id,
    userId,
    original.trim(),
    better.trim(),
    note,
    now(),
    now()
  )
  return id
}

export function dueCards(userId, limit = 20) {
  return all(
    'SELECT * FROM cards WHERE user_id = ? AND due_at <= ? ORDER BY due_at ASC LIMIT ?',
    userId,
    now(),
    limit
  )
}

export function allCards(userId, limit = 100) {
  return all('SELECT * FROM cards WHERE user_id = ? ORDER BY created_at DESC LIMIT ?', userId, limit)
}

/**
 * 复习结果：grade 0=忘了 3=勉强 5=轻松
 */
export function reviewCard(userId, cardId, grade) {
  const card = one('SELECT * FROM cards WHERE id = ? AND user_id = ?', cardId, userId)
  if (!card) return null

  let { ease = 2.5, interval_days = 1, reps = 0, lapses = 0 } = card
  if (grade < 3) {
    reps = 0
    lapses += 1
    interval_days = 1
  } else {
    reps += 1
    if (reps === 1) interval_days = 1
    else if (reps === 2) interval_days = 3
    else if (reps === 3) interval_days = 7
    else interval_days = Math.round(interval_days * ease)
    ease = Math.max(1.3, ease + (0.1 - (5 - grade) * 0.08))
  }
  interval_days = Math.min(interval_days, 180)

  run(
    'UPDATE cards SET ease = ?, interval_days = ?, reps = ?, lapses = ?, due_at = ? WHERE id = ?',
    ease,
    interval_days,
    reps,
    lapses,
    now() + interval_days * DAY_MS,
    cardId
  )
  return one('SELECT * FROM cards WHERE id = ?', cardId)
}

export function cardStats(userId) {
  const total = one('SELECT COUNT(*) AS n FROM cards WHERE user_id = ?', userId)?.n || 0
  const due = one('SELECT COUNT(*) AS n FROM cards WHERE user_id = ? AND due_at <= ?', userId, now())?.n || 0
  const learned = one('SELECT COUNT(*) AS n FROM cards WHERE user_id = ? AND reps >= 3', userId)?.n || 0
  return { total, due, learned }
}
