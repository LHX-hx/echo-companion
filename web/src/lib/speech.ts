// 语音：TTS 优先服务端 Edge TTS，失败降级浏览器 speechSynthesis；ASR 优先浏览器识别。

let currentAudio: HTMLAudioElement | null = null
let currentUrl: string | null = null
/** 打断令牌：每次 stop 自增，在途的播放据此判断自己是否已作废 */
let speakToken = 0

/**
 * 用户「刚点过东西」的时间戳。
 *
 * 目的：区分「用户主动点的播放」和「代码自动触发的播放」。
 * 浏览器不允许我们在没有手势的情况下出声，而很多自动播放的 bug
 * 就是趁用户刚点完别的东西时偷偷播的。
 * 规则：只有 800ms 内有过真实点击/按键，才认为这次播放是用户要的。
 */
let lastUserGesture = 0

if (typeof window !== 'undefined') {
  const stamp = () => {
    lastUserGesture = Date.now()
  }
  // 用 capture 且 passive，不影响业务逻辑
  window.addEventListener('pointerdown', stamp, { capture: true, passive: true })
  window.addEventListener('keydown', stamp, { capture: true, passive: true })
  window.addEventListener('touchstart', stamp, { capture: true, passive: true })
}

/** 这次播放能否被认定为「用户主动要求的」 */
function hasRecentGesture(): boolean {
  return Date.now() - lastUserGesture < 800
}

/**
 * 全局「正在朗读」标记。
 * 桌宠等会主动说话的模块读它，避免用户在朗读/跟读时被插话。
 */
function markSpeaking(on: boolean) {
  ;(window as any).__echoSpeaking = on
  if (!on) {
    // 广播：朗读结束。桌宠收到后可以把攒着的答题反馈补上
    try {
      window.dispatchEvent(new CustomEvent('echo:speaking-end'))
    } catch {
      /* noop */
    }
  }
}

/**
 * 全局静音开关（用户 2026-11-04：「不需要让她说话了」）。
 *
 * 语义：默认**只允许用户主动触发的播放**（点「听」按钮、点「中」按钮）。
 * 任何程序自动发起的朗读都必须传 force:true 或先把这个开关打开。
 *
 * 用 localStorage 记忆，默认 false（=自动朗读关闭）。
 */
export function isAutoSpeakAllowed(): boolean {
  return localStorage.getItem('echo.chat.autoSpeak') === '1'
}

export function isSpeakingNow(): boolean {
  return !!(window as any).__echoSpeaking
}

/**
 * 单词卡只接受一个短词或短语。它不是为了判断英语难度，而是最后一道
 * 防串线：即使未来某处误把例句绑到单词按钮，也不会按“单词”通道朗读整句。
 */
export function isLikelyWordSpeech(text: string): boolean {
  const clean = String(text || '').trim()
  if (!clean || clean.length > 80 || /[.!?。！？]/.test(clean)) return false
  const words = clean.split(/\s+/)
  if (words.length > 4) return false
  if (words.length > 1 && /^(i|you|he|she|we|they|it)\b/i.test(clean)) return false
  return /^[A-Za-z][A-Za-z'’-]*(?:\s+[A-Za-z][A-Za-z'’-]*){0,3}$/.test(clean)
}

export function stopSpeaking() {
  speakToken++
  markSpeaking(false)
  if (currentAudio) {
    try {
      currentAudio.pause()
      // 归零 + 断引用：否则旧音频可能残留一小段尾巴，和新音频叠在一起变成杂音
      currentAudio.currentTime = 0
      currentAudio.onended = null
      currentAudio.onerror = null
      currentAudio.src = ''
    } catch {
      /* noop */
    }
    currentAudio = null
  }
  if (currentUrl) {
    URL.revokeObjectURL(currentUrl)
    currentUrl = null
  }
  if ('speechSynthesis' in window) window.speechSynthesis.cancel()
}

// ───────────── 浏览器语音引擎（方案 A） ─────────────
// 云端 edge 通道常被网络拦截，会降级到 ispeech 演示密钥，发音不够地道。
// 英文优先用系统自带的神经语音（如 Windows 的 “Microsoft Aria Online (Natural)”）。
const ENGINE_KEY = 'echo.tts.engine'

/** 默认走浏览器语音；设为 'server' 可强制走云端 */
export function browserTtsEnabled() {
  try {
    return (localStorage.getItem(ENGINE_KEY) || 'browser') !== 'server'
  } catch {
    return true
  }
}

export function setBrowserTts(on: boolean) {
  try {
    localStorage.setItem(ENGINE_KEY, on ? 'browser' : 'server')
  } catch {
    /* 隐私模式下忽略 */
  }
}

/** 语音列表在部分浏览器是异步填充的，这里最多等 300ms（等太久会白等，拖慢朗读） */
async function loadVoices(timeout = 300): Promise<SpeechSynthesisVoice[]> {
  const list = window.speechSynthesis.getVoices()
  if (list.length) return list
  await new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(done, timeout)
    window.speechSynthesis.addEventListener('voiceschanged', done, { once: true })
  })
  return window.speechSynthesis.getVoices()
}

/** 挑一个英文音色；natural 表示是系统神经网络语音（音质接近 Edge TTS） */
async function pickEnglishVoice(hint?: string) {
  if (!('speechSynthesis' in window)) return null
  const voices = await loadVoices()
  if (!voices.length) return null
  const want = /en-GB/i.test(hint || '') ? 'en-GB' : 'en-US'
  const en = voices.filter((v) => v.lang.replace('_', '-').startsWith('en'))
  if (!en.length) return null
  const NATURAL =
    /natural|online|neural|aria|jenny|guy|sonia|ryan|serena|libby|emma|google (us|uk) english/i
  const natural = en.filter((v) => NATURAL.test(v.name))
  const bestNatural =
    natural.find((v) => v.lang.replace('_', '-') === want) || natural[0]
  if (bestNatural) return { voice: bestNatural, natural: true }
  const fallback = en.find((v) => v.lang.replace('_', '-') === want) || en[0]
  return fallback ? { voice: fallback, natural: false } : null
}

/**
 * 用浏览器语音播放。
 * 返回是否「真的开始出声」：
 *   - onstart 触发 → true
 *   - error 触发 → false（调用方回落服务端）
 *   - 400ms 内既没开始也没报错（部分系统会静默失败）→ false
 * 旧实现只要把任务丢给 speechSynthesis 就返回 true，系统不出声时
 * 用户看到的就是「点了没反应」。
 */
function speakByBrowser(
  text: string,
  voice: SpeechSynthesisVoice | null,
  rate: number,
  opts: { onEnd?: () => void }
): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    try {
      const u = new SpeechSynthesisUtterance(text)
      if (voice) {
        u.voice = voice
        u.lang = voice.lang
      }
      u.rate = Math.max(0.5, Math.min(1.5, 0.95 * rate))
      let settled = false
      const settle = (ok: boolean) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (!ok) {
          // 超时/报错时必须取消排队中的朗读，否则它会晚一步响起来，
          // 和随后回落的服务端音频叠在一起 → 用户听到「两个声音」
          try {
            window.speechSynthesis.cancel()
          } catch {
            /* noop */
          }
          markSpeaking(false)
        }
        resolve(ok)
      }
      const timer = setTimeout(() => settle(false), 400)
      u.onstart = () => settle(true)
      u.onend = () => {
        markSpeaking(false)
        opts.onEnd?.()
      }
      u.onerror = () => {
        markSpeaking(false)
        settle(false)
      }
      markSpeaking(true)
      window.speechSynthesis.speak(u)
    } catch {
      markSpeaking(false)
      resolve(false)
    }
  })
}

type SpeakOptions = {
  voice?: string
  rate?: number
  onStart?: () => void
  onEnd?: () => void
  ttsFetch?: (t: string, v: string) => Promise<Blob | null>
  /** 显式要求发声，无视全局静音开关（只有用户主动点「听」时传） */
  force?: boolean
}

/**
 * 内部统一播放器。preferAnyBrowserVoice 只给单词通道使用：
 * 单词宁可听系统普通发音，也不要落回会把词读成整句的演示音频。
 */
async function speakInternal(
  text: string,
  opts: SpeakOptions,
  preferAnyBrowserVoice: boolean,
): Promise<void> {
  /**
   * 最后一道闸门：不是用户刚点出来的播放，一律不播。
   *
   * 这一条能挡住所有「代码自己偷偷播」的情况，包括：
   *   - Service Worker 缓存的旧前端里遗留的自动朗读
   *   - 定时器 / watch / onMounted 里漏掉的 speak 调用
   *   - 任何第三方组件悄悄调 speak
   * 想让播放通过，要么是真实点击（800ms 内），要么显式传 force:true。
   */
  if (!opts.force && !hasRecentGesture()) {
    return
  }

  stopSpeaking()
  const clean = text.replace(/[*_`#>]/g, '').trim()
  if (!clean) return
  const rate = Math.max(0.5, Math.min(1.5, opts.rate ?? 1))

  opts.onStart?.()

  // 0) 有服务端音频可用时，一律只用服务端，不同时启用浏览器语音。
  //    两个音源（Audio 元素 + speechSynthesis）互相独立，一旦同时启动就会叠音；
  //    这里从源头上保证「一次播放只有一个音源」。
  const letters = clean.replace(/[^a-zA-Z]/g, '').length
  const visible = clean.replace(/\s/g, '').length
  const isEnglish = letters > 0 && letters / Math.max(1, visible) > 0.5
  if (isEnglish && browserTtsEnabled()) {
    const picked = await pickEnglishVoice(opts.voice)
    if (picked && (picked.natural || preferAnyBrowserVoice)) {
      const myToken = ++speakToken
      const started = await speakByBrowser(clean, picked.voice, rate, opts)
      if (started) {
        if (myToken === speakToken) return
        // 期间被新的播放打断：cancel 已在 stopSpeaking 里做过
        return
      }
    }
  }

  // 1) 服务端 Edge TTS
  if (opts.ttsFetch) {
    const myToken = ++speakToken
    try {
      const blob = await opts.ttsFetch(clean.slice(0, 1200), opts.voice || 'en-GB-SoniaNeural')
      // 等网络的过程中被别的播放打断了 → 不要再出声
      if (myToken !== speakToken) return
      if (blob) {
        // 彻底关掉可能还在排队的浏览器语音，保证不叠音
        try {
          window.speechSynthesis.cancel()
        } catch {
          /* noop */
        }
        const url = URL.createObjectURL(blob)
        currentUrl = url
        const audio = new Audio(url)
        currentAudio = audio
        // 慢放：浏览器的 playbackRate 对 mp3 效果足够好，不用重新合成
        audio.playbackRate = rate
        audio.onended = () => {
          markSpeaking(false)
          opts.onEnd?.()
        }
        audio.onerror = () => {
          markSpeaking(false)
          opts.onEnd?.()
        }
        try {
          markSpeaking(true)
          await audio.play()
          return
        } catch {
          markSpeaking(false)
          opts.onEnd?.()
          return
        }
      }
    } catch {
      /* 降级到浏览器 */
    }
  }

  // 2) 浏览器兜底：英文用英语音色，中文优先中文音色
  if ('speechSynthesis' in window) {
    const voice = isEnglish
      ? (await pickEnglishVoice(opts.voice))?.voice ?? null
      : (await loadVoices()).find((v) => v.lang.replace('_', '-').startsWith('zh')) ?? null
    if (await speakByBrowser(clean, voice, rate, opts)) return
  }
  opts.onEnd?.()
}

/** 句子、场景、跟读、聊天等完整文本统一走这里。 */
export async function speak(text: string, opts: SpeakOptions = {}): Promise<void> {
  return speakInternal(text, opts, false)
}

/** 单词卡专用：只接受短词/短词组，并优先使用不会窜句的浏览器发音。 */
export async function speakWord(text: string, opts: SpeakOptions = {}): Promise<void> {
  const clean = String(text || '').trim()
  if (!isLikelyWordSpeech(clean)) {
    console.warn('[speech] 单词通道拒绝了疑似句子：', clean.slice(0, 80))
    return
  }
  return speakInternal(clean, opts, true)
}

/** 浏览器语音识别（Chrome/Edge 支持；不支持则返回 null） */
export function createRecognizer(
  onResult: (text: string, final: boolean) => void,
  onEnd?: () => void,
  lang = 'en-US'
) {
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
  if (!SR) return null
  const rec = new SR()
  rec.lang = lang
  rec.continuous = false
  rec.interimResults = true
  rec.maxAlternatives = 1
  rec.onresult = (e: any) => {
    let text = ''
    let isFinal = false
    for (let i = e.resultIndex; i < e.results.length; i++) {
      text += e.results[i][0].transcript
      if (e.results[i].isFinal) isFinal = true
    }
    onResult(text.trim(), isFinal)
  }
  rec.onerror = () => onEnd?.()
  rec.onend = () => onEnd?.()
  return rec
}

/** 录音（用于上传到服务端 ASR） */
export async function startRecording(): Promise<{ stop: () => Promise<Blob> } | null> {
  if (!navigator.mediaDevices?.getUserMedia) return null
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : ''
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
    const chunks: Blob[] = []
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    rec.start()

    return {
      stop: () =>
        new Promise<Blob>((resolve) => {
          rec.onstop = () => {
            stream.getTracks().forEach((t) => t.stop())
            resolve(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }))
          }
          rec.stop()
        }),
    }
  } catch {
    return null
  }
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] || '')
    r.onerror = reject
    r.readAsDataURL(blob)
  })
}

// 兼容别名
export const stopSpeak = stopSpeaking

