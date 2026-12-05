// 流式语音播放器：边合成边播，可随时被打断。
//
// 设计：
//   - 服务端按句推音频（NDJSON），前端收到第一句就播
//   - 后续句子排队，上一句播完立刻接上（无缝）
//   - 随时可调用 stop() 立刻掐断（用于"用户开口插话"）

import { getToken } from './api'

export interface StreamHandle {
  stop: () => void
  /** 已经播到第几句（从 1 开始），0 = 还没开始 */
  progress: () => number
  /** 整段播完的 Promise */
  done: Promise<void>
  /** 是否还在播 */
  speaking: () => boolean
}

/**
 * 流式朗读一段文本。立刻返回 handle，音频边到边播。
 */
export function speakStream(
  text: string,
  opts: { voice?: string; onFirstAudio?: () => void; onEnd?: () => void } = {}
): StreamHandle {
  let stopped = false
  let played = 0
  let currentAudio: HTMLAudioElement | null = null
  let resolveDone: () => void = () => {}
  const done = new Promise<void>((r) => (resolveDone = r))

  // 内部：收到一句就放进队列
  const queue: Blob[] = []
  let pumping = false
  let streamEnded = false

  async function pump() {
    if (pumping) return
    pumping = true
    while (!stopped) {
      const blob = queue.shift()
      if (!blob) {
        if (streamEnded) break
        await new Promise((r) => setTimeout(r, 60))
        continue
      }
      const url = URL.createObjectURL(blob)
      const audio = new Audio(url)
      currentAudio = audio
      await new Promise<void>((resolve) => {
        let settled = false
        const finish = () => {
          if (settled) return
          settled = true
          URL.revokeObjectURL(url)
          resolve()
        }
        audio.onended = finish
        audio.onerror = finish
        audio.play().catch(finish)
        // 安全兜底：音频异常卡住时别阻塞队列
        setTimeout(finish, 60000)
        // 被 stop 打断
        const iv = setInterval(() => {
          if (stopped) {
            clearInterval(iv)
            try { audio.pause() } catch { /* noop */ }
            finish()
          }
        }, 100)
      })
      played++
      if (stopped) break
    }
    pumping = false
    currentAudio = null
    if (!stopped) opts.onEnd?.()
    resolveDone()
  }

  // 发起请求，读 NDJSON 流
  ;(async () => {
    const token = getToken()
    let res: Response
    try {
      res = await fetch('/api/tts/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ text: text.slice(0, 600), voice: opts.voice || 'gsv' }),
      })
    } catch {
      streamEnded = true
      pump()
      return
    }
    if (!res.ok || !res.body) {
      streamEnded = true
      pump()
      return
    }

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buf = ''
    let first = true
    while (!stopped) {
      const { value, done: rd } = await reader.read()
      if (rd) break
      buf += decoder.decode(value, { stream: true })
      const lines = buf.split('\n')
      buf = lines.pop() || ''
      for (const line of lines) {
        const t = line.trim()
        if (!t) continue
        try {
          const obj = JSON.parse(t)
          if (obj.type === 'audio' && obj.data) {
            const bin = atob(obj.data)
            const bytes = new Uint8Array(bin.length)
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
            queue.push(new Blob([bytes], { type: obj.mime || 'audio/wav' }))
            if (first) {
              first = false
              opts.onFirstAudio?.()
            }
            pump()
          } else if (obj.type === 'done') {
            streamEnded = true
          }
        } catch {
          /* 跳过坏行 */
        }
      }
    }
    streamEnded = true
    pump()
  })()

  return {
    stop() {
      if (stopped) return
      stopped = true
      try { currentAudio?.pause() } catch { /* noop */ }
      currentAudio = null
      queue.length = 0
      resolveDone()
    },
    progress: () => played,
    done,
    speaking: () => !stopped && (pumping || queue.length > 0 || !streamEnded),
  }
}

/**
 * 语音活动检测（VAD）：用麦克风电平判断用户是否开口。
 * 用于"她说话时你插话就打断她"。
 *
 * @returns stop() 停止检测
 */
export async function createVoiceActivityDetector(
  onVoice: () => void,
  opts: { threshold?: number; minMs?: number } = {}
): Promise<{ stop: () => void } | null> {
  if (!navigator.mediaDevices?.getUserMedia) return null
  const threshold = opts.threshold ?? 0.06
  const minMs = opts.minMs ?? 180

  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
  } catch {
    return null
  }

  const ctx = new AudioContext()
  const src = ctx.createMediaStreamSource(stream)
  const analyser = ctx.createAnalyser()
  analyser.fftSize = 1024
  src.connect(analyser)
  const data = new Uint8Array(analyser.fftSize)

  let quietSince = Date.now()
  let fired = false
  let raf = 0

  const tick = () => {
    if (fired) return
    analyser.getByteTimeDomainData(data)
    let sum = 0
    for (let i = 0; i < data.length; i++) {
      const v = (data[i] - 128) / 128
      sum += v * v
    }
    const rms = Math.sqrt(sum / data.length)

    if (rms > threshold) {
      if (Date.now() - quietSince >= minMs) {
        fired = true
        onVoice()
        cleanup()
        return
      }
    } else {
      quietSince = Date.now()
    }
    raf = requestAnimationFrame(tick)
  }

  function cleanup() {
    cancelAnimationFrame(raf)
    try { stream.getTracks().forEach((t) => t.stop()) } catch { /* noop */ }
    try { ctx.close() } catch { /* noop */ }
  }

  raf = requestAnimationFrame(tick)

  return {
    stop: () => {
      fired = true
      cleanup()
    },
  }
}
