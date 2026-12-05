// 收藏：把「她说的一句好听的话」或「你说对了的一句」留下来。
//
// 跟单词本的区别：单词本是词，这里是句子。它直接进跟读池——
// 跟读练的就是她自己说过的句子，所以收藏等于给跟读喂素材。
//
// kind:
//   shadow  → 进跟读池（默认）
//   word    → 同时把其中的词收进单词本（由调用方处理）
//   note    → 只是留着看（暂存，不参与练习）

import { one, all, run, uid, now } from './db.js'

export function addSave(userId, { kind = 'shadow', text, note = '', sessionId = '' }) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  if (!clean) return null

  // 同一句只存一次，重复收藏只把它往队列前面提
  const dup = one('SELECT * FROM saves WHERE user_id = ? AND text = ?', userId, clean)
  if (dup) return dup

  const id = uid('sv_')
  run(
    'INSERT INTO saves (id, user_id, kind, text, note, session_id, times, last_at, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, NULL, ?)',
    id, userId, kind, clean, note, sessionId, now()
  )
  return one('SELECT * FROM saves WHERE id = ?', id)
}

export function listSaves(userId, kind = '', limit = 50) {
  if (kind) {
    return all(
      'SELECT * FROM saves WHERE user_id = ? AND kind = ? ORDER BY created_at DESC LIMIT ?',
      userId, kind, limit
    )
  }
  return all('SELECT * FROM saves WHERE user_id = ? ORDER BY created_at DESC LIMIT ?', userId, limit)
}

/** 跟读池：优先用没练过的收藏句 */
export function savedForShadow(userId, limit = 6) {
  const un = all(
    'SELECT * FROM saves WHERE user_id = ? AND kind = ? AND COALESCE(times, 0) = 0 ORDER BY created_at DESC LIMIT ?',
    userId, 'shadow', limit
  )
  if (un.length >= limit) return un
  const rest = all(
    'SELECT * FROM saves WHERE user_id = ? AND kind = ? AND COALESCE(times, 0) > 0 ORDER BY COALESCE(last_at, 0) ASC LIMIT ?',
    userId, 'shadow', limit - un.length
  )
  return [...un, ...rest]
}

export function markSavePracticed(userId, saveId) {
  run(
    'UPDATE saves SET times = COALESCE(times, 0) + 1, last_at = ? WHERE id = ? AND user_id = ?',
    now(), saveId, userId
  )
  return one('SELECT * FROM saves WHERE id = ?', saveId)
}

export function deleteSave(userId, id) {
  run('DELETE FROM saves WHERE id = ? AND user_id = ?', id, userId)
}

export function saveStats(userId) {
  return {
    total: one('SELECT COUNT(*) AS n FROM saves WHERE user_id = ?', userId)?.n || 0,
    shadow: one("SELECT COUNT(*) AS n FROM saves WHERE user_id = ? AND kind = 'shadow'", userId)?.n || 0,
    pending: one(
      "SELECT COUNT(*) AS n FROM saves WHERE user_id = ? AND kind = 'shadow' AND COALESCE(times,0) = 0",
      userId
    )?.n || 0,
  }
}
