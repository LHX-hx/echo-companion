// 英译中：给「跟读 / 单词 / 场景」这些页面补中文释义。
//
// 策略：先查本地缓存 → 有真模型就用模型（最准）→ 否则用 MyMemory 免费接口兜底。
// 翻译结果按「原文哈希」缓存，同一句只翻一次，避免每次都打网络。

import { createHash } from 'node:crypto'
import { one, run, now } from './db.js'
import { complete, isMock } from './llm.js'

function key(text) {
  return createHash('sha1').update(text.trim().toLowerCase()).digest('hex').slice(0, 32)
}

export function getCached(text) {
  const row = one('SELECT zh FROM translations WHERE id = ?', key(text))
  return row?.zh || ''
}

function saveCache(text, zh) {
  try {
    run(
      'INSERT OR REPLACE INTO translations (id, en, zh, created_at) VALUES (?, ?, ?, ?)',
      key(text), text.slice(0, 400), zh, now()
    )
  } catch {
    /* 缓存失败不影响主流程 */
  }
}

/** MyMemory 免费翻译，实测可用（每天有配额，靠缓存摊薄） */
async function myMemory(text) {
  const q = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 480))}&langpair=en|zh-CN`
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), 9000)
  try {
    const res = await fetch(q, { signal: ctrl.signal, headers: { 'User-Agent': 'Echo-Companion/1.0' } })
    if (!res.ok) return ''
    const j = await res.json()
    const zh = String(j?.responseData?.translatedText || '').trim()
    // 接口出错时会原样返回英文或返回 "MYMEMORY WARNING"
    if (!zh || /^MYMEMORY/i.test(zh) || zh.toLowerCase() === text.trim().toLowerCase()) return ''
    return zh
  } catch {
    return ''
  } finally {
    clearTimeout(t)
  }
}

/** 有真模型时用模型翻，更贴合学习者语境 */
async function llmTranslate(text) {
  try {
    const raw = await complete(
      [
        {
          role: 'system',
          content:
            'Translate the English sentence into natural, colloquial Chinese (简体中文). Keep the speaker\'s tone. ' +
            'If it is a fragment, translate the fragment. Return ONLY the translation, no quotes, no explanation.',
        },
        { role: 'user', content: text },
      ],
      { json: false, maxTokens: 200, temperature: 0.3 }
    )
    const out = String(raw || '').trim()
    if (!out || /^["']?\{/.test(out)) return ''
    return out
  } catch {
    return ''
  }
}

/**
 * 批量翻译（跟读页面一次要多句）。
 * 返回与输入等长的数组，翻不出来的位置是空字符串。
 */
export async function translateBatch(texts = []) {
  const out = []
  const todo = []

  for (const raw of texts) {
    const t = String(raw || '').trim()
    if (!t) {
      out.push('')
      continue
    }
    const cached = getCached(t)
    if (cached) {
      out.push(cached)
    } else {
      out.push('')
      todo.push(t)
    }
  }

  // 只翻没缓存的，最多并发 4 个，避免把免费配额一下吃光
  const results = new Map()
  const limited = todo.slice(0, 12)
  for (let i = 0; i < limited.length; i += 4) {
    const batch = limited.slice(i, i + 4)
    const done = await Promise.all(
      batch.map(async (t) => {
        let zh = isMock ? '' : await llmTranslate(t)
        if (!zh) zh = await myMemory(t)
        if (zh) saveCache(t, zh)
        return [t, zh]
      })
    )
    for (const [t, zh] of done) results.set(t, zh)
  }

  return out.map((zh, i) => zh || results.get(String(texts[i] || '').trim()) || '')
}

export async function translateOne(text) {
  const [zh] = await translateBatch([text])
  return zh || ''
}
