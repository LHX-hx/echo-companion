// 桌宠的发声引擎。
//
// 设计取舍：桌宠的台词自带英文 + 中文，说话时两样都放：
//   1. 英文走 TTS（服务端合成），这是"练听力"的部分
//   2. 中文显示在气泡里，这是"看懂"的部分
//
// 语音接口不是"预留"，是真的接了：
//   - 优先用 /api/pet/say 一次性拿到 文本 + 音频
//   - TTS 不可用时静默降级成纯文字气泡，不报错、不打断

import { api } from './api'

export interface PetLine {
  zh: string
  en: string
  mood?: string
  tone?: string
  voice?: string
  audio?: string
  provider?: string
}

let currentAudio: HTMLAudioElement | null = null
/** 每播一段就自增，用来判断「这次播放是否已经被后来的打断」 */
let playToken = 0

export function stopPetSpeech() {
  // 让所有在途的 playDataUrl 立刻失效
  playToken++
  ;(window as any).__echoSpeaking = false
  if (currentAudio) {
    try {
      currentAudio.pause()
      currentAudio.currentTime = 0
      // 断开引用，避免事件在回收前再触发一次
      currentAudio.onended = null
      currentAudio.onerror = null
      currentAudio.src = ''
    } catch {
      /* noop */
    }
    currentAudio = null
  }
  if ('speechSynthesis' in window) window.speechSynthesis.cancel()
}

/** 播一段 base64 mp3，返回是否成功 */
function playDataUrl(dataUrl: string): Promise<boolean> {
  return new Promise((resolve) => {
    const myToken = ++playToken
    try {
      const a = new Audio(dataUrl)
      currentAudio = a

      // 关键：只认「真的播完」，不能靠固定超时猜。
      // 之前用 setTimeout 6s 兜底，长句子会在播放中途被当成结束，
      // 调用方接着播下一句 → 两路音频重叠 → 听起来就是破音/杂音。
      let fallbackTimer: ReturnType<typeof setTimeout> | null = null

      const done = (ok: boolean) => {
        if (fallbackTimer) {
          clearTimeout(fallbackTimer)
          fallbackTimer = null
        }
        ;(window as any).__echoSpeaking = false
        if (myToken !== playToken) return // 已被后来的播放打断，静默退出
        a.onended = null
        a.onerror = null
        if (currentAudio === a) currentAudio = null
        resolve(ok)
      }

      a.onended = () => done(true)
      a.onerror = () => done(false)

      // 用真实时长 + 2s 做兜底，长句也不会被误判
      a.addEventListener('loadedmetadata', () => {
        if (fallbackTimer) clearTimeout(fallbackTimer)
        const ms = Number.isFinite(a.duration) ? a.duration * 1000 + 2000 : 30000
        fallbackTimer = setTimeout(() => done(true), Math.min(Math.max(ms, 4000), 120000))
      })

      ;(window as any).__echoSpeaking = true
      a.play().then(
        () => {
          /* 播放中，等 onended */
        },
        () => done(false)
      )
    } catch {
      resolve(false)
    }
  })
}

/** 浏览器兜底：用系统语音念（中文走 zh-CN，英文走 en-US） */
function speakByBrowser(text: string, voice?: string) {
  if (!('speechSynthesis' in window)) return
  const u = new SpeechSynthesisUtterance(text)
  const hasCJK = /[\u4e00-\u9fa5]/.test(text)
  u.lang = hasCJK ? 'zh-CN' : (voice || '').startsWith('en-GB') ? 'en-GB' : 'en-US'
  u.rate = 0.95
  const vs = window.speechSynthesis.getVoices()
  const match = hasCJK
    ? vs.find((v) => v.lang === 'zh-CN' && /female|Xiaoxiao|Xiaoyi|Huihui|Yaoyao/i.test(v.name)) ||
      vs.find((v) => v.lang.startsWith('zh'))
    : vs.find((v) => v.lang === u.lang && /female|Sonia|Serena|Aria/i.test(v.name)) ||
      vs.find((v) => v.lang === u.lang) ||
      vs.find((v) => v.lang.startsWith('en'))
  if (match) u.voice = match
  window.speechSynthesis.speak(u)
}

/**
 * 让桌宠说一句。
 * @param opts.event 上下文事件
 * @param opts.context 额外上下文（streak / daysSince / dueCards ...）
 * @param opts.speak 是否出声（默认 true）
 * @param opts.voice 指定音色
 */
export async function petSay(opts: {
  event?: string
  context?: Record<string, any>
  speak?: boolean
  voice?: string
} = {}): Promise<PetLine | null> {
  const { event = 'idle', context = {}, speak = true, voice } = opts

  try {
    const r = await api.petSay({
      event,
      audio: speak ? 1 : 0,
      voice,
      hour: new Date().getHours(),
      ...context,
    })
    const line: PetLine = r

    if (speak) {
      // 说中文（气泡那句），贴合当下情境
      const speakText = line?.zh || line?.en || ''
      if (speakText) {
        if (line.audio) {
          const ok = await playDataUrl(line.audio)
          if (!ok) speakByBrowser(speakText)
        } else {
          speakByBrowser(speakText)
        }
      }
    }

    return line
  } catch {
    return null
  }
}

/** 只要文本不出声（用于预览台词列表） */
export async function petLineText(event = 'idle', context: Record<string, any> = {}) {
  return petSay({ event, context, speak: false })
}
