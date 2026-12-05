/**
 * 答题音效。
 *
 * 答对 / 答错用试听后选定音效文件（public/sounds/）：
 *   right —— answer-right.wav（C6→E6 上扬两音）
 *   wrong —— answer-wrong.wav（E4→C4 下行带滑音）
 * proud（做得很好/连对）仍用 Web Audio 合成，不需要额外文件。
 * 文件加载/解码失败时自动退回合成音，保证不会没声音。
 *
 * 遵守静音规则：
 *   - speakMode === 'off'（完全安静）时不播
 *   - 用户正在朗读时（__echoSpeaking）不播，避免叠音
 *   - 浏览器不支持 Web Audio 时静默跳过
 */

type Effect = 'right' | 'wrong' | 'proud'
/** 新音效单独一个类型：它们的可播条件和答题音效不一样 */
type TouchEffect = 'poke' | 'poke_hard'

/** 音量（0..1），足够听到但不刺耳 */
const GAIN = 0.08

/**
 * 答题音效是否可播。
 *
 * 音效（一声「叮」/「噗」/三连音）和「她说话」是两回事：
 *   - 不检查 speakMode —— 用户要「答对猜对有音效」，即使桌宠设为
 *     「完全安静」，短促反馈音也该在（它不是朗读，不会打扰）
 *   - 只避开「正在朗读」：不能和 TTS 叠在一起
 *   - 有独立总开关 echo.sfxEnabled，默认开；用户不想要可在设置里关
 */
export function canPlayEffect(): boolean {
  if (localStorage.getItem('echo.sfxEnabled') === '0') return false
  if ((window as any).__echoSpeaking) return false
  return typeof window !== 'undefined' && 'AudioContext' in window
}

/**
 * 播放一个音符序列。
 *
 * 音色选型：为什么用 sine 加一层轻微的正弦谐波，而不是 triangle：
 *   triangle 是 8-bit 游戏的标配音色，硬、亮、像方块；
 *   软萌的音是"圆"的，基频为主、谐波很少。
 *   所以这里叠两个 oscillator（基频 + 一半音量的二次谐波），
 *   听起来比纯正弦厚一点，但仍然圆润。
 *
 * @param notes [{ f: 频率Hz, d: 时长秒 }]
 */
function playNotes(notes: { f: number; d: number }[]) {
  try {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext
    if (!Ctx) return
    const ctx = new Ctx()

    let t = ctx.currentTime
    for (const n of notes) {
      const osc = ctx.createOscillator()
      const osc2 = ctx.createOscillator()
      const gain = ctx.createGain()
      const gain2 = ctx.createGain()

      // 基频：正弦，圆
      osc.type = 'sine'
      osc.frequency.value = n.f
      // 二次谐波：高八度、音量三成，给一点"厚度"但不刺
      osc2.type = 'sine'
      osc2.frequency.value = n.f * 2
      gain2.gain.value = 0.35

      // 包络：快速起音 → 保持 → 快速收尾
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.exponentialRampToValueAtTime(GAIN, t + 0.01)
      gain.gain.setValueAtTime(GAIN, t + n.d * 0.6)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + n.d)

      osc.connect(gain)
      osc2.connect(gain2)
      gain2.connect(gain)
      gain.connect(ctx.destination)
      osc.start(t)
      osc2.start(t)
      osc.stop(t + n.d)
      osc2.stop(t + n.d)
      t += n.d
    }

    // 播完释放
    const total = notes.reduce((s, n) => s + n.d, 0)
    setTimeout(() => ctx.close().catch(() => {}), total * 1000 + 200)
  } catch {
    /* 音频不可用时静默 */
  }
}

/**
 * 摸她一下的音效是否可播。
 *
 * 和答题音效的差别：**不检查用户是否正在朗读**。
 * 戳她是用户自己的动作，就算她正在念课文，戳一下也该有个回应——
 * 静音掉反而怪，像是点了没反应。
 *
 * 但仍然尊重总开关（用户把音效全关了就不响）。
 */
export function canPlayTouch(): boolean {
  if (localStorage.getItem('echo.sfxEnabled') === '0') return false
  return typeof window !== 'undefined' && 'AudioContext' in window
}

// ─────────── 脚步声 ───────────

/** 走路是连续的，复用一个 AudioContext，别每步都新建 */
let stepCtx: AudioContext | null = null
let stepFoot = false

/**
 * 一步的「哒」：低频正弦 + 极短的滤波噪声，听起来像鞋底轻碰地面。
 * 音量压得很低（0.025），只有她真的在走时才调用。
 * 左右脚交替换一点音高，避免机械重复。
 */
export function playStep() {
  if (!canPlayTouch()) return
  try {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext
    if (!Ctx) return
    if (!stepCtx) stepCtx = new Ctx()
    const ctx = stepCtx!
    const t = ctx.currentTime

    stepFoot = !stepFoot
    const base = stepFoot ? 128 : 142

    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 620
    osc.type = 'sine'
    osc.frequency.setValueAtTime(base, t)
    osc.frequency.exponentialRampToValueAtTime(base * 0.72, t + 0.07)

    gain.gain.setValueAtTime(0.0001, t)
    gain.gain.exponentialRampToValueAtTime(0.025, t + 0.006)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09)

    osc.connect(lp)
    lp.connect(gain)
    gain.connect(ctx.destination)
    osc.start(t)
    osc.stop(t + 0.1)
  } catch {
    /* 音频不可用时静默 */
  }
}

/** 点击音文件：用户试听后选定的「啾~」 */
const TOUCH_SRC = '/sounds/pet-tap.wav'

/** 主音量：0.7 足够清楚，连点也不吵 */
const TOUCH_VOL = 0.7

/**
 * 播一个「摸一下」的音。
 *
 * 用试听后选定的音效文件（public/sounds/pet-tap.wav）：
 * 上滑的小颤音，短、轻、有动漫感。
 *
 * 文件加载/解码失败时自动退回下方合成的音，保证不会点了没反应。
 */
export function playTouch(kind: TouchEffect) {
  if (!canPlayTouch()) return

  // 主音
  playSoundFile(TOUCH_SRC, TOUCH_VOL, 0, () => playTouchSynth(kind))

  // 连击：再补一声，略轻略低，像她躲了一下
  if (kind === 'poke_hard') {
    playSoundFile(TOUCH_SRC, TOUCH_VOL * 0.7, 160, () => {}, 0.92)
  }
}

/** 播一个音效文件；失败时交给 onFail 决定是否降级 */
function playSoundFile(src: string, vol: number, delay: number, onFail: () => void, rate = 1) {
  const fire = () => {
    try {
      const a = new Audio(src)
      a.volume = vol
      a.playbackRate = rate
      a.onerror = onFail
      a.play().catch(onFail)
    } catch {
      onFail()
    }
  }
  if (delay > 0) setTimeout(fire, delay)
  else fire()
}

/**
 * 合成版「摸一下」音（没有音效文件时的兜底）。
 *
 * 原插件用的是打包的 Ya1.mp3 / Ya2.mp3（按压 / 松开），
 * 但那些音效不在它的 MIT 授权里（素材是 as-is 提供，不授予再许可）…
 * 现在项目里已放入用户自己提供的音效文件，这一段只在文件不可用时才走。
 */
function playTouchSynth(kind: TouchEffect) {
  if (!canPlayTouch()) return
  try {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext
    if (!Ctx) return
    const ctx = new Ctx()

    /**
     * 一声 whale 风的「咔/啾」。
     *
     * 实测原音（Ya1/Ya2）的特征：
     *   - 主峰 7500Hz 左右
     *   - 但主峰附近只占 22-28% 的能量——**不是纯正弦**，泛音和噪声很丰富
     *
     * 纯正弦听起来像电子表的「嘀」，所以这里特意叠三层：
     *   ① 主音（高频正弦）—— 给音高
     *   ② 泛音（2倍、3倍频）—— 给"金属/清脆"的质感
     *   ③ 一小段带通白噪 —— 给"咔"的摩擦感
     */
    const tick = (f0: number, f1: number, dur: number, vol: number, delay = 0) => {
      const t0 = ctx.currentTime + delay
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(f0, t0)
      osc.frequency.exponentialRampToValueAtTime(f1, t0 + dur * 0.8)

      gain.gain.setValueAtTime(0.0001, t0)
      gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.004)
      gain.gain.setValueAtTime(vol * 0.85, t0 + dur * 0.6)
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)

      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(t0)
      osc.stop(t0 + dur + 0.01)

      // 泛音层：2 倍和 3 倍频，音量递减
      for (const [mult, v] of [[2, 0.4], [3, 0.18]] as const) {
        const h = ctx.createOscillator()
        const hg = ctx.createGain()
        h.type = 'sine'
        h.frequency.setValueAtTime(f0 * mult, t0)
        h.frequency.exponentialRampToValueAtTime(f1 * mult, t0 + dur * 0.8)
        hg.gain.setValueAtTime(0.0001, t0)
        hg.gain.exponentialRampToValueAtTime(vol * v, t0 + 0.004)
        hg.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
        h.connect(hg)
        hg.connect(ctx.destination)
        h.start(t0)
        h.stop(t0 + dur + 0.01)
      }

      // 噪声层：带通到主频附近，模拟"咔"的摩擦
      const len = Math.max(1, Math.floor(ctx.sampleRate * dur))
      const buf = ctx.createBuffer(1, len, ctx.sampleRate)
      const data = buf.getChannelData(0)
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.5)
      }
      const src = ctx.createBufferSource()
      src.buffer = buf
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = f0
      bp.Q.value = 0.8
      const ng = ctx.createGain()
      ng.gain.value = vol * 0.9
      src.connect(bp)
      bp.connect(ng)
      ng.connect(ctx.destination)
      src.start(t0)
    }

    if (kind === 'poke') {
      // 「咔」+「啾」：Ya2 先响，Ya1 紧跟，间隔 45ms
      tick(7600, 7200, 0.11, 0.11, 0) // 咔：轻、短
      tick(7400, 7000, 0.24, 0.34, 0.045) // 啾：响、拖尾
      setTimeout(() => ctx.close().catch(() => {}), 500)
    } else {
      // 连按：再来一组，第二组略低略轻，像她躲了一下
      tick(7600, 7200, 0.11, 0.11, 0)
      tick(7400, 7000, 0.24, 0.34, 0.045)
      tick(7000, 6600, 0.1, 0.09, 0.19)
      tick(6800, 6400, 0.2, 0.26, 0.23)
      setTimeout(() => ctx.close().catch(() => {}), 800)
    }
  } catch {
    /* 音频不可用时静默 */
  }
}

/** 答题音效文件：用户试听后选定的 R1 / W1 */
const ANSWER_SRC = {
  right: '/sounds/answer-right.wav',
  wrong: '/sounds/answer-wrong.wav',
} as const

/** 答题音效音量：0.5 清楚但不抢戏 */
const ANSWER_VOL = 0.5

/** 连对叠加音：从 3 连开始，音调随连对数升高 */
const COMBO_SRC = '/sounds/combo.wav'
const COMBO_VOL = 0.55
/** 连对几声才开始叠「连击音」 */
const COMBO_MIN = 3
/** 最多升几个半音，避免越连越高变尖 */
const COMBO_MAX_STEP = 4
/** 两题间隔超过 12 秒就不算连对（毫秒） */
const COMBO_WINDOW = 12000

/** 当前连对次数，只在本页面会话内有效 */
let rightStreak = 0
let lastAnswerAt = 0

/** 供 UI 取当前连对数（决定夸哪一句） */
export function getAnswerStreak(): number {
  return rightStreak
}

/** 播放答题音效 */
export function playEffect(kind: Effect) {
  if (!canPlayEffect()) return

  if (kind === 'right' || kind === 'wrong') {
    const now = Date.now()
    // 隔太久不算连对
    if (now - lastAnswerAt > COMBO_WINDOW) rightStreak = 0
    lastAnswerAt = now

    if (kind === 'wrong') {
      rightStreak = 0
      playSoundFile(ANSWER_SRC.wrong, ANSWER_VOL, 0, () => playAnswerSynth('wrong'))
      return
    }

    rightStreak++
    playSoundFile(ANSWER_SRC.right, ANSWER_VOL, 0, () => playAnswerSynth('right'))

    // 3 连起再叠一层「连击音」，音调随连对数升高（消消乐那种）
    if (rightStreak >= COMBO_MIN) {
      const step = Math.min(rightStreak - COMBO_MIN, COMBO_MAX_STEP)
      playSoundFile(COMBO_SRC, COMBO_VOL, 140, () => {}, Math.pow(2, step / 12))
    }
    return
  }

  // proud 仍用合成音
  playAnswerSynth(kind)
}

/** 合成版答题音效（文件不可用时的兜底；proud 正常走这里） */
function playAnswerSynth(kind: Effect) {
  if (kind === 'right') {
    // 「叮咚↑」：G5 → B5，上扬两连，比原来高一个三度
    playNotes([
      { f: 784, d: 0.08 },
      { f: 1047, d: 0.13 },
    ])
  } else if (kind === 'wrong') {
    // 「嗯…」：降两个半音然后滑下去，软一点的低音，不是硬邦邦的"噗"
    playNotes([
      { f: 392, d: 0.1 },
      { f: 311, d: 0.16 },
    ])
  } else if (kind === 'proud') {
    // 「叮叮叮叮↑」：C5→E5→G5→C6→E6，五连上行，尾巴拉长
    playNotes([
      { f: 523, d: 0.075 },
      { f: 659, d: 0.075 },
      { f: 784, d: 0.075 },
      { f: 1047, d: 0.09 },
      { f: 1319, d: 0.24 },
    ])
  }
}
