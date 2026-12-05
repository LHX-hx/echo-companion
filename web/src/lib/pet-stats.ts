/**
 * 桌宠本地养成数值（只存浏览器，不进数据库）。
 *
 * 为什么不在服务端：网站已经有一套真实养成（relation 表的 xp / streak / 等级），
 * 桌宠这边只做「喂食、摸摸」这种轻量互动，避免两套等级打架。
 * 等级和连续天数一律读 app.me / app.level，不在这里复制。
 */
export type PetStats = {
  affinity: number
  hunger: number
  updatedAt: number
}

const KEY = 'echo.pet.stats.v1'
const MAX = 100
/** 饱食度每小时衰减点数 */
const HUNGER_DECAY_PER_HOUR = 6

function clamp(n: number) {
  return Math.max(0, Math.min(MAX, Math.round(n)))
}

export function loadPetStats(): PetStats {
  let raw: Partial<PetStats> = {}
  try {
    raw = JSON.parse(localStorage.getItem(KEY) || '{}') || {}
  } catch {
    raw = {}
  }
  const now = Date.now()
  const updatedAt = Number(raw.updatedAt) || now
  const hours = Math.max(0, (now - updatedAt) / 3600000)
  return {
    affinity: clamp(Number(raw.affinity) || 0),
    hunger: clamp((Number(raw.hunger) || 0) - hours * HUNGER_DECAY_PER_HOUR),
    updatedAt: now,
  }
}

export function savePetStats(s: PetStats) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...s, updatedAt: Date.now() }))
  } catch {
    /* 隐私模式下忽略 */
  }
}

/** 互动带来的数值变化；返回变化后的数值 */
export function applyPetAction(
  s: PetStats,
  action: 'feed' | 'pat' | 'poke' | 'praise'
): PetStats {
  const next = { ...s }
  if (action === 'feed') {
    next.hunger = clamp(next.hunger + 20)
    next.affinity = clamp(next.affinity + 3)
  } else if (action === 'pat') {
    next.affinity = clamp(next.affinity + 1)
  } else if (action === 'poke') {
    next.affinity = clamp(next.affinity - 3)
  } else if (action === 'praise') {
    next.affinity = clamp(next.affinity + 2)
  }
  savePetStats(next)
  return next
}
