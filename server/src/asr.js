// ASR 适配层：openai(whisper) / groq / mock。
// 前端优先用浏览器 Web Speech；只有浏览器不行时才走这里。

const PROVIDER =
  (process.env.ASR_PROVIDER || '').toLowerCase() ||
  (process.env.GROQ_API_KEY ? 'groq' : process.env.OPENAI_API_KEY ? 'openai' : 'mock')

const CONFIG = {
  openai: {
    baseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
    apiKey: process.env.OPENAI_API_KEY,
    model: process.env.ASR_MODEL || 'whisper-1',
  },
  groq: {
    baseUrl: process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1',
    apiKey: process.env.GROQ_API_KEY,
    model: process.env.ASR_MODEL || 'whisper-large-v3-turbo',
  },
}

export const asrProviderName = PROVIDER

export function asrAvailable() {
  return PROVIDER !== 'mock' && !!CONFIG[PROVIDER]?.apiKey
}

/**
 * @param {Buffer} audio
 * @param {string} mime 例如 audio/webm
 * @returns {Promise<{text: string, provider: string}>}
 */
export async function transcribe(audio, mime = 'audio/webm') {
  if (!asrAvailable()) {
    return { text: '', provider: 'mock', note: 'ASR 未配置，请使用浏览器识别或手动输入' }
  }
  const cfg = CONFIG[PROVIDER]
  const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm'
  const form = new FormData()
  form.append('file', new Blob([audio], { type: mime }), `clip.${ext}`)
  form.append('model', cfg.model)
  form.append('language', 'en')
  form.append('response_format', 'json')

  const res = await fetch(`${cfg.baseUrl}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.apiKey}` },
    body: form,
  })
  if (!res.ok) {
    const err = await res.text().catch(() => '')
    throw new Error(`ASR ${res.status}: ${err.slice(0, 200)}`)
  }
  const json = await res.json()
  return { text: (json.text || '').trim(), provider: PROVIDER }
}
