// 她的脾气：不是「今天不高兴明天就忘了」，而是会攒着。
//
// 设计原则（用户明确要求过）：
//   - 她生气时人还在，还看着你学，只是语气变差；不会消失、不会不理人。
//   - 好好学几天才能哄回来，所以怒气衰减比累积慢。
//   - 有上限（0..100），永远不会真的把人赶跑。
//
// 结算口径：按本地日历天，一天只结算一次，刷新页面不会反复扣。
// 判定用的是「距上次认真学过了几天」，不是「距上次结算过了几天」——
// 后者会把好好学的那天误算成偷懒。

import { one, run } from './db.js'

const MAX = 100
const DAY_MS = 86400000

/**
 * 数值口径（2026-11-21 调整）。
 *
 * 原来的账：学一天 −18，偷懒一天 +8，隔 10 天没来直接 +60 到 angry，
 * 要连学 4 天才哄得回来。太长了——她不是债主，用户也不是来还债的。
 *
 * 现在的账：
 *   认真学一天  −30（原来 −18）
 *   敷衍一天    +3  （原来 +4）
 *   完全没来    +6  （原来 +8）
 *   隔 N 天补    +5×N（原来 +6×N）
 *
 * 意思是：**隔两周没来，学两天就能哄回来；连续学三天，多生气也回到 warm。**
 * 哄得回来这件事本身才是陪伴，不是考核。
 */
const DAILY_CALM = 30 // 认真学一天，怒气降多少
const SLACK_ADD = 3 // 来了但没认真学
const ABSENT_ADD = 6 // 一天没来
const GAP_ADD = 2 // 空档每多一天补多少（比 DAILY_CALM 小得多，保证回来就降）


const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const dayNum = (k) => (k ? Date.parse(k + 'T00:00:00') / DAY_MS : 0)

function ensure(userId) {
  if (!one('SELECT user_id FROM mood_state WHERE user_id = ?', userId)) {
    run(
      'INSERT INTO mood_state (user_id, grump, last_day, last_active_day) VALUES (?, 0, ?, ?)',
      userId, '', ''
    )
  }
  return one('SELECT * FROM mood_state WHERE user_id = ?', userId)
}

/**
 * 每天结算一次。
 * @param {string} userId
 * @param {number} todayTurns 今天开口说了几句（role=user 的消息数）
 * @returns {{ grump:number, level:'warm'|'cold'|'angry', attentive:boolean }}
 */
export function settleMood(userId, todayTurns = 0) {
  const row = ensure(userId)
  const today = dayKey()
  let grump = Number(row.grump) || 0
  let lastActive = row.last_active_day || ''

  if (row.last_day !== today) {
    const studiedToday = todayTurns >= 5

    if (studiedToday) {
      // 今天认真学过了：先把「距上次认真学」的空档补上，再扣。
      //
      // 但**回来的第一天不该比不来更气**：原来先补 gap×6 再扣 18，
      // 隔 10 天没来的人第一天学完怒气反而从 60 涨到 70，不讲道理。
      // 现在补的量压得很轻（GAP_ADD=2，原来 6），扣的分比补的多，
      // 保证「只要回来学，怒气一定往下走」。
      if (lastActive) {
        const gap = Math.max(0, dayNum(today) - dayNum(lastActive) - 1)
        if (gap > 0) grump = Math.min(MAX, grump + gap * GAP_ADD)
      }
      grump = Math.max(0, grump - DAILY_CALM)
      lastActive = today
    } else {
      // 今天没认真学：轻微加一点，不叠加「上次结算」造成的重复惩罚
      grump = Math.min(MAX, grump + (todayTurns === 0 ? ABSENT_ADD : SLACK_ADD))
    }

    run(
      'UPDATE mood_state SET grump = ?, last_day = ?, last_active_day = ? WHERE user_id = ?',
      grump, today, lastActive, userId
    )
  }

  const level = grump >= 60 ? 'angry' : grump >= 25 ? 'cold' : 'warm'
  // 无论多生气，她都还在看着你
  return { grump, level, attentive: true }
}

/** 读取当前状态，不触发结算 */
export function peekMood(userId) {
  const row = ensure(userId)
  const grump = Number(row.grump) || 0
  return {
    grump,
    level: grump >= 60 ? 'angry' : grump >= 25 ? 'cold' : 'warm',
    lastDay: row.last_day || '',
    lastActiveDay: row.last_active_day || '',
  }
}
