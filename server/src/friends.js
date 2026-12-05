// 好友排行榜：只交换聚合学习数据，不碰聊天内容、错题、日记。
//
// 设计取舍：
//   - 加好友用「用户名」精确查找，不做好友申请流（两个人自己约好名字即可）。
//   - 关系双向存两行，A 加 B 后 B 也能看到 A，省掉“同意/拒绝”的状态机。
//   - 排名只在好友之间比，不做全站榜，避免陌生人看到你的数据。

import { one, all, run, now } from './db.js'
import { weekStart } from './letters.js'

/** 我设置的用户名（没设置时是空串） */
export function myUsername(userId) {
  return one('SELECT username FROM profiles WHERE user_id = ?', userId)?.username || ''
}

/** 按用户名加好友：双方各写一行 */
export function addFriend(userId, raw) {
  const name = String(raw || '').trim()
  if (!name) return { ok: false, error: '请输入对方用户名' }
  const target = one('SELECT user_id FROM profiles WHERE lower(username) = lower(?)', name)
  if (!target) return { ok: false, error: '没有找到这个用户名' }
  if (target.user_id === userId) return { ok: false, error: '不能加自己' }

  const t = now()
  run('INSERT OR IGNORE INTO friends (user_id, friend_id, created_at) VALUES (?, ?, ?)', userId, target.user_id, t)
  run('INSERT OR IGNORE INTO friends (user_id, friend_id, created_at) VALUES (?, ?, ?)', target.user_id, userId, t)
  return { ok: true }
}

/** 删除好友：两边一起删 */
export function removeFriend(userId, friendId) {
  run(
    'DELETE FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)',
    userId, friendId, friendId, userId
  )
  return { ok: true }
}

/** 好友列表（只返回用户名，不返回头像/真名） */
export function listFriends(userId) {
  return all(
    `SELECT p.user_id AS id, p.username AS name
       FROM friends f
       JOIN profiles p ON p.user_id = f.friend_id
      WHERE f.user_id = ? AND p.username <> ''
      ORDER BY p.username COLLATE NOCASE ASC`,
    userId
  )
}

/** 某个用户本周的聚合数据 */
function weekStats(userId, week) {
  const d = one(
    `SELECT COALESCE(SUM(speak_seconds), 0) AS sec,
            COALESCE(SUM(turns), 0) AS turns,
            COALESCE(SUM(words_new), 0) AS wordsNew
       FROM daily_stats
      WHERE user_id = ? AND day >= ?`,
    userId, week
  )
  const rel = one('SELECT streak FROM relation WHERE user_id = ?', userId)
  const w = one('SELECT COUNT(*) AS n FROM words WHERE user_id = ?', userId)
  return {
    minutes: Math.round((d?.sec || 0) / 60),
    turns: d?.turns || 0,
    wordsNew: d?.wordsNew || 0,
    streak: rel?.streak || 0,
    totalWords: w?.n || 0,
  }
}

/** 排行榜：我 + 所有好友（排序交给前端按指标来） */
export function leaderboard(userId) {
  const week = weekStart()
  const me = { id: userId, name: myUsername(userId) || '我', isMe: true, ...weekStats(userId, week) }
  const rows = listFriends(userId).map((f) => ({
    id: f.id,
    name: f.name,
    isMe: false,
    ...weekStats(f.id, week),
  }))
  return { week, rows: [me, ...rows] }
}
