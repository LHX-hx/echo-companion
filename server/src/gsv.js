// GPT-SoVITS 本地 TTS 桥接：桌宠的语音通道。
//
// 架构：
//   Echo 服务端 → cosy-bridge(7890) → GPT-SoVITS 引擎(9880)
//
// 音色从 voices/catalog.json 动态读取，加新音色只需改 JSON，不用改代码。
// 每个音色 = 参考音频(3~10s) + 逐字文字稿 + 可选专属权重。

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const GSV_BRIDGE = process.env.GSV_BRIDGE || 'http://127.0.0.1:7890'
const GSV_ENGINE = process.env.GSV_ENGINE || 'http://127.0.0.1:9880'

// 音色目录：优先环境变量，其次 gpt-sovits/voices
const VOICES_DIR = process.env.GSV_VOICES_DIR || 'D:/项目/gpt-sovits/voices'
const CATALOG_PATH = join(VOICES_DIR, 'catalog.json')

/** 内置兜底音色：音色包已删除（2026-11-29，CPU 合成 3~8s 延迟太大），catalog 不存在时就是「没有音色」 */
const FALLBACK = {}

/** 读音色目录，带缓存（文件改动后 5 秒内自动刷新） */
let catalogCache = { at: 0, data: null }

export function loadCatalog() {
  const now = Date.now()
  if (catalogCache.data && now - catalogCache.at < 5000) return catalogCache.data

  let data = null
  try {
    if (existsSync(CATALOG_PATH)) {
      const raw = JSON.parse(readFileSync(CATALOG_PATH, 'utf8'))
      if (raw && typeof raw === 'object') data = raw
    }
  } catch {
    /* 解析失败用兜底 */
  }
  if (!data) data = FALLBACK
  catalogCache = { at: now, data }
  return data
}

export const GSV_DEFAULT_PROMPT = ''

/** 取一个音色配置（支持 id 或 name） */
function resolveVoice(id) {
  const cat = loadCatalog()
  if (!id) return cat[GSV_DEFAULT_PROMPT] || cat[Object.keys(cat)[0]]
  if (cat[id]) return cat[id]
  // 允许用中文名查找
  for (const [key, v] of Object.entries(cat)) {
    if (v.name === id) return v
  }
  return cat[GSV_DEFAULT_PROMPT] || cat[Object.keys(cat)[0]]
}

/** 前端用的音色列表 */
export function gsvPrompts() {
  const cat = loadCatalog()
  return Object.entries(cat).map(([id, v]) => ({
    id,
    name: v.name || id,
    desc: v.desc || '',
    lang: v.lang || 'zh',
  }))
}

/** 当前已加载的权重（切音色时用，避免重复切换） */
let loadedWeights = { gpt: '', sovits: '' }

/** 确保引擎加载了该音色的权重 */
async function ensureWeights(p) {
  if (!p.gpt && !p.sovits) return true // 用全局默认
  const target = { gpt: p.gpt || '', sovits: p.sovits || '' }
  if (loadedWeights.gpt === target.gpt && loadedWeights.sovits === target.sovits) return true

  const calls = []
  if (target.gpt && loadedWeights.gpt !== target.gpt) {
    calls.push(fetch(`${GSV_ENGINE}/set_gpt_weights?weights_path=${encodeURIComponent(target.gpt)}`))
  }
  if (target.sovits && loadedWeights.sovits !== target.sovits) {
    calls.push(fetch(`${GSV_ENGINE}/set_sovits_weights?weights_path=${encodeURIComponent(target.sovits)}`))
  }
  if (calls.length) {
    try {
      const rs = await Promise.all(calls)
      if (rs.some((r) => !r.ok)) return false
      loadedWeights = target
    } catch {
      return false
    }
  }
  return true
}

/** 桥是否可达（失败后冷却 60s 避免每句都等超时） */
let downUntil = 0
export function gsvAvailable() {
  return Date.now() >= downUntil
}

/**
 * 用 GPT-SoVITS 合成。
 * @param {string} text 要读的文本
 * @param {string} [voiceId] 音色 id（不填用默认）
 * @param {number} [speed] 语速 0.5-2.0
 * @returns {Promise<{buffer: Buffer, mime: string} | null>} 失败返回 null
 */
export async function gsvSynthesize(text, voiceId = GSV_DEFAULT_PROMPT, speed = 1.0) {
  if (!gsvAvailable()) { console.log('[gsv] skip: cooling down'); return null }
  const p = resolveVoice(voiceId)
  const clean = String(text || '').trim()
  if (!clean) return null
  if (!p?.file) { console.log('[gsv] skip: no file for', voiceId); return null }

  if (!(await ensureWeights(p))) { console.log('[gsv] skip: ensureWeights failed'); return null }

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 180000)
  try {
    const res = await fetch(`${GSV_BRIDGE}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: clean.slice(0, 500),
        prompt: p.file,
        prompt_text: p.prompt_text,
        speed: Math.min(2, Math.max(0.5, Number(speed) || 1.0)),
      }),
      signal: ctrl.signal,
    })
    if (!res.ok) {
      const body = await res.text().catch(() => '')
      console.log(`[gsv] bridge HTTP ${res.status}: ${body.slice(0, 300)}`)
      downUntil = Date.now() + 60 * 1000
      return null
    }
    const data = await res.json()
    if (!data?.audio_base64) {
      console.log('[gsv] bridge returned no audio_base64')
      downUntil = Date.now() + 60 * 1000
      return null
    }
    return { buffer: Buffer.from(data.audio_base64, 'base64'), mime: 'audio/wav' }
  } catch {
    downUntil = Date.now() + 60 * 1000
    return null
  } finally {
    clearTimeout(timer)
  }
}
