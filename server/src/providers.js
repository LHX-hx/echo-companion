// 第三方 API 接入：让用户/开发者能带自己的 key、自己的服务。
//
// 三个层次，越往下越通用：
//
//   1. 用户在设置页填 key          → 存进 user_settings，只用来自用，不上传不共享
//   2. 开发者注册自己的 provider    → 存进 providers 表，可以指向任何 OpenAI 兼容端点
//   3. 程序化调用                   → 所有能力都暴露成 HTTP，带 providerId 参数即可切换
//
// 安全边界：
//   - key 只存在服务端，任何读接口都不回传明文（只回传 sk-****1234）
//   - 每个用户只能看到/修改自己的配置
//   - 转发到第三方时用该用户的 key，不走平台的

import { one, all, run, uid, now } from './db.js'
import { sealSecret, openSecret } from './secrets.js'

/** 支持的能力 */
export const CAPABILITIES = ['llm', 'tts', 'asr', 'translate']

/** 常见服务商的预设，省得用户自己填 baseURL */
export const PRESETS = {
  deepseek: {
    label: 'DeepSeek',
    caps: { llm: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' } },
    keyHint: 'sk-...',
    docs: 'https://platform.deepseek.com/api_keys',
  },
  openai: {
    label: 'OpenAI',
    caps: {
      llm: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
      tts: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini-tts', voice: 'nova' },
      asr: { baseUrl: 'https://api.openai.com/v1', model: 'whisper-1' },
    },
    keyHint: 'sk-...',
    docs: 'https://platform.openai.com/api-keys',
  },
  siliconflow: {
    label: '硅基流动 SiliconFlow',
    caps: {
      llm: { baseUrl: 'https://api.siliconflow.cn/v1', model: 'deepseek-ai/DeepSeek-V3' },
      tts: { baseUrl: 'https://api.siliconflow.cn/v1', model: 'FunAudioLLM/CosyVoice2-0.5B', voice: 'FunAudioLLM/CosyVoice2-0.5B:alex' },
    },
    keyHint: 'sk-...',
    docs: 'https://cloud.siliconflow.cn/account/ak',
  },
  moonshot: {
    label: 'Kimi / Moonshot',
    caps: { llm: { baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' } },
    keyHint: 'sk-...',
    docs: 'https://platform.moonshot.cn/console/api-keys',
  },
  zhipu: {
    label: '智谱 GLM',
    caps: { llm: { baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash' } },
    keyHint: '...',
    docs: 'https://open.bigmodel.cn/usercenter/apikeys',
  },
  groq: {
    label: 'Groq',
    caps: {
      llm: { baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
      asr: { baseUrl: 'https://api.groq.com/openai/v1', model: 'whisper-large-v3-turbo' },
    },
    keyHint: 'gsk_...',
    docs: 'https://console.groq.com/keys',
  },
  anthropic: {
    label: 'Anthropic Claude',
    caps: { llm: { baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-4-5' } },
    keyHint: 'sk-ant-...',
    docs: 'https://console.anthropic.com/settings/keys',
    /** Anthropic 不走 OpenAI 兼容协议，需要单独的 adapter */
    adapter: 'anthropic',
  },
}

/** key 脱敏：只留头尾，任何接口都不回传明文 */
export function maskKey(key) {
  if (!key) return ''
  const s = String(key)
  if (s.length <= 8) return '****'
  return `${s.slice(0, 3)}****${s.slice(-4)}`
}

// ─────────────── 用户自带的 key ───────────────

/** 每用户每能力一条记录 */
export function getUserSetting(userId, capability) {
  return one('SELECT * FROM user_settings WHERE user_id = ? AND capability = ?', userId, capability)
}

export function listUserSettings(userId) {
  return all('SELECT * FROM user_settings WHERE user_id = ?', userId).map((s) => ({
    capability: s.capability,
    provider: s.provider,
    model: s.model,
    baseUrl: s.base_url,
    voice: s.voice || '',
    keyMasked: maskKey(openSecret(s.api_key)),
    hasKey: !!s.api_key,
    updatedAt: s.updated_at,
    verified: !!s.verified,
  }))
}

export function saveUserSetting(userId, { capability, provider, apiKey, model, baseUrl, voice }) {
  if (!CAPABILITIES.includes(capability)) throw new Error(`不支持的能力：${capability}`)
  const preset = PRESETS[provider] || {}
  const capPreset = preset.caps?.[capability] || {}

  const finalModel = model || capPreset.model || ''
  const finalBase = (baseUrl || capPreset.baseUrl || '').replace(/\/$/, '')
  const finalVoice = voice === undefined ? capPreset.voice || '' : String(voice)

  const existing = getUserSetting(userId, capability)
  const keyToStore = apiKey === undefined ? existing?.api_key || '' : sealSecret(String(apiKey))

  if (existing) {
    run(
      `UPDATE user_settings SET provider = ?, api_key = ?, model = ?, base_url = ?, voice = ?, verified = 0, updated_at = ?
       WHERE user_id = ? AND capability = ?`,
      provider, keyToStore, finalModel, finalBase, finalVoice, now(), userId, capability
    )
  } else {
    run(
      `INSERT INTO user_settings (id, user_id, capability, provider, api_key, model, base_url, voice, verified, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      uid('us_'), userId, capability, provider, keyToStore, finalModel, finalBase, finalVoice, now(), now()
    )
  }
  return getUserSetting(userId, capability)
}

export function markVerified(userId, capability, ok) {
  run('UPDATE user_settings SET verified = ? WHERE user_id = ? AND capability = ?', ok ? 1 : 0, userId, capability)
}

export function deleteUserSetting(userId, capability) {
  run('DELETE FROM user_settings WHERE user_id = ? AND capability = ?', userId, capability)
}

/**
 * 拿到「这个用户实际该用哪套配置」。
 * 优先用户自己的，其次平台默认（环境变量），最后 mock。
 */
export function resolveConfig(userId, capability) {
  const own = userId ? getUserSetting(userId, capability) : null
  if (own?.api_key) {
    return {
      source: 'user',
      provider: own.provider,
      apiKey: openSecret(own.api_key),
      model: own.model,
      baseUrl: own.base_url,
      voice: own.voice || '',
      adapter: PRESETS[own.provider]?.adapter || 'openai',
    }
  }

  // 平台默认：读环境变量
  const envMap = {
    llm: { provider: 'deepseek', key: process.env.DEEPSEEK_API_KEY, base: process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com/v1', model: process.env.DEEPSEEK_MODEL || 'deepseek-chat' },
    tts: { provider: 'openai', key: process.env.OPENAI_API_KEY, base: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1', model: process.env.TTS_MODEL || 'gpt-4o-mini-tts' },
    asr: { provider: 'groq', key: process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY, base: process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1', model: process.env.ASR_MODEL || 'whisper-large-v3-turbo' },
  }
  const def = envMap[capability]
  if (def?.key) {
    return { source: 'platform', provider: def.provider, apiKey: def.key, model: def.model, baseUrl: def.base, adapter: 'openai' }
  }

  return { source: 'none', provider: '', apiKey: '', model: '', baseUrl: '', adapter: 'openai' }
}

// ─────────────── 连通性测试 ───────────────

/**
 * 用给定配置打一次最小请求，确认 key 和 baseUrl 能用。
 * 不抛异常，返回 { ok, message }。
 */
export async function testConnection({ capability, provider, apiKey, model, baseUrl }) {
  const preset = PRESETS[provider] || {}
  const capPreset = preset.caps?.[capability] || {}
  const base = (baseUrl || capPreset.baseUrl || '').replace(/\/$/, '')
  const mdl = model || capPreset.model || ''
  const key = apiKey

  if (!key) return { ok: false, message: '没填 API Key' }
  if (!base) return { ok: false, message: '没填 Base URL' }

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 12000)

  try {
    if (capability === 'llm') {
      const res = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model: mdl,
          messages: [{ role: 'user', content: 'Reply with the single word: ok' }],
          max_tokens: 8,
        }),
      })
      if (!res.ok) {
        const t = await res.text().catch(() => '')
        return { ok: false, message: `HTTP ${res.status}：${t.slice(0, 120)}` }
      }
      const j = await res.json()
      const txt = j?.choices?.[0]?.message?.content || ''
      return { ok: true, message: `连上了，返回：「${txt.trim().slice(0, 30)}」` }
    }

    if (capability === 'asr') {
      const res = await fetch(`${base}/models`, { signal: ctrl.signal, headers: { Authorization: `Bearer ${key}` } })
      return res.ok
        ? { ok: true, message: '密钥有效（语音识别端点可达）' }
        : { ok: false, message: `HTTP ${res.status}` }
    }

    // tts / translate：只探测端点可达性
    const res = await fetch(`${base}/models`, { signal: ctrl.signal, headers: { Authorization: `Bearer ${key}` } })
    return res.ok
      ? { ok: true, message: '密钥有效' }
      : { ok: false, message: `HTTP ${res.status}（部分服务不开放 /models，可忽略）` }
  } catch (e) {
    return { ok: false, message: `连不上：${String(e.message || e).slice(0, 80)}` }
  } finally {
    clearTimeout(timer)
  }
}
