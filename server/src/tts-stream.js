// 流式 TTS：把长文本按句切开，逐句合成、逐句推给前端，第一句就先出声。
//
// 为什么这样做：GPT-SoVITS 是 CPU 推理，整段合成要 8-30 秒。
// 按句切 + 逐句推送后，第一句大约 3-8 秒就能听到，剩余边播边合成。

import { gsvSynthesize, gsvAvailable } from './gsv.js'

/** 按中英文标点切句，同时保证每段不超过 80 字 */
export function splitSentences(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  if (!clean) return []
  // 在 。！？.!?;；\n 处切
  const parts = clean.split(/(?<=[。！？!?；;\n])/).map((s) => s.trim()).filter(Boolean)
  const out = []
  for (const p of parts) {
    if (p.length <= 80) {
      out.push(p)
      continue
    }
    // 太长再按逗号切
    const subs = p.split(/(?<=[，,、])/).map((s) => s.trim()).filter(Boolean)
    let cur = ''
    for (const s of subs) {
      if ((cur + s).length > 80 && cur) {
        out.push(cur)
        cur = s
      } else {
        cur += s
      }
    }
    if (cur) out.push(cur)
  }
  return out.length ? out : [clean.slice(0, 80)]
}

/**
 * 生成器：逐句产出音频（每句一个 wav Buffer）。
 * 前端每收到一句就能立刻播放。
 */
export async function* streamSpeech(text, prompt) {
  if (!gsvAvailable()) return
  const sentences = splitSentences(text)
  for (const s of sentences) {
    const r = await gsvSynthesize(s, prompt)
    if (r) yield { text: s, buffer: r.buffer, mime: r.mime }
  }
}
