// 她主动找你说的那些话（本地通知的数据源）
//
// 为什么不用推送服务：PWA 在 iOS/安卓上推得动，但要配 VAPID、要用户点两次授权，
// 而这个产品的语气是「不催」。所以先做站内 + 系统通知的轻量版：
//   - 打开页面时拉一次 /api/notify/pending
//   - 前台用 Notification API 弹一条；没权限就只在铃铛上显示数字
//   - 手机装了 PWA 也能用（Notification 在已安装的 PWA 里可用）
//
// 什么时候该说话（不刷存在感）：
//   morning  早上一句，只在有欠账或连续天数 >= 3 时
//   evening  晚上提醒，如果今天一次都没开口
//   letter   周信出来了
//   streak   连续 7 / 14 / 30 天
//   return   超过 3 天没来（回来时才会看到，不打扰）

import { one, all, run, uid, now } from './db.js'
import { getRelation } from './relation.js'
import { wordStats } from './words.js'
import { cardStats } from './cards.js'
import { todayStats } from './stats.js'
import { latestLetter } from './letters.js'

const DAY_MS = 86400000

function dayKey(ts = now()) {
  return new Date(ts).toISOString().slice(0, 10)
}

export function pushNudge(userId, { kind, title, body = '', ref = '' }) {
  const id = uid('n_')
  run(
    'INSERT INTO nudges (id, user_id, kind, title, body, ref, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    id, userId, kind, title, body, ref, now()
  )
  return one('SELECT * FROM nudges WHERE id = ?', id)
}

export function listNudges(userId, limit = 20) {
  return all('SELECT * FROM nudges WHERE user_id = ? ORDER BY created_at DESC LIMIT ?', userId, limit)
}

export function markNudgeRead(userId, id) {
  run('UPDATE nudges SET read_at = ? WHERE id = ? AND user_id = ?', now(), id, userId)
}

export function markAllRead(userId) {
  run('UPDATE nudges SET read_at = ? WHERE user_id = ? AND read_at IS NULL', now(), userId)
}

export function unreadCount(userId) {
  return one('SELECT COUNT(*) AS n FROM nudges WHERE user_id = ? AND read_at IS NULL', userId)?.n || 0
}

/**
 * 算出「现在有哪些话该说给你听」。
 * 不写库——前台每次打开调一次，重复的靠 ref 去重。
 * 这样不会因为用户不开页面而堆一堆过期通知。
 */
export function pendingNudges(userId) {
  const out = []
  const rel = getRelation(userId)
  const w = wordStats(userId)
  const c = cardStats(userId)
  const t = todayStats(userId)
  const letter = latestLetter(userId)
  const hour = new Date(now()).getHours()
  const today = dayKey()

  const lastNudge = (kind) =>
    one('SELECT * FROM nudges WHERE user_id = ? AND kind = ? ORDER BY created_at DESC LIMIT 1', userId, kind) ||
    null

  const notSameDay = (n) => !n || new Date(n.created_at).toISOString().slice(0, 10) !== today

  // 周信：本周写好但还没读
  if (letter && !letter.read_at) {
    const last = lastNudge('letter')
    if (!last || last.ref !== letter.id) {
      out.push({
        id: `letter:${letter.id}`,
        kind: 'letter',
        title: '她这周写了封信',
        body: '写的是你这周哪里不太一样了，110 词，当阅读练。',
        href: '/letter',
        fresh: true,
      })
    }
  }

  const daysSince = rel.last_active_at ? Math.floor((now() - rel.last_active_at) / DAY_MS) : 99

  // 好几天没来：只说一次
  if (daysSince >= 3 && daysSince < 90 && notSameDay(lastNudge('return'))) {
    out.push({
      id: 'return',
      kind: 'return',
      title: '她没提你几天没来',
      body: '「你回来了。上次那句话我还留着。」',
      href: '/chat',
      freshest: true,
    })
  }

  // 早上：有欠账才说
  if (hour < 11 && (w.due + c.due) > 0 && notSameDay(lastNudge('morning'))) {
    out.push({
      id: 'morning',
      kind: 'morning',
      title: `早上好，欠了 ${w.due + c.due} 个该复习的`,
      body: '不看也行，只是想让你知道它们在。',
      href: '/today',
    })
  }

  // 晚上：今天一次都没开口
  if (hour >= 20 && (t.turns || 0) === 0 && notSameDay(lastNudge('evening'))) {
    out.push({
      id: 'evening',
      kind: 'evening',
      title: '今天还没说话',
      body: '一句也行，我等你。',
      href: '/chat',
    })
  }

  // 连续天数里程碑
  const streak = rel.streak || 0
  if ([7, 14, 30, 60, 100].includes(streak)) {
    const last = lastNudge('streak')
    if (!last || last.ref !== String(streak)) {
      out.push({
        id: `streak:${streak}`,
        kind: 'streak',
        title: `连续第 ${streak} 天了`,
        body: '我记着呢。',
        href: '/stats',
      })
    }
  }

  return out
}
