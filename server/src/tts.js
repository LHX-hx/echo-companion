// TTS 适配层：多通道自动降级，保证「总有声音」。
//
// 通道优先级（auto 模式）：
//   1. edge    —— 微软 Edge 免费 TTS，神经语音最自然、免 key。
//                 走本机 python edge-tts CLI（v2 DRM 票据，微软 2025 换算法后
//                 自写的 WebSocket 已 403，由 edge-tts 官方库持续跟进）。
//   2. ispeech —— 走普通 HTTPS，音色多，但演示 key 要 2~4s，且输出不稳定
//   3. baidu   —— 百度翻译 TTS，免 key、国内直连、快，但音质机械感重，最后兜底
//
// 需要本机装有 python + edge-tts（pip install edge-tts），没有也照样跑：
// 自动落到 ispeech / baidu。
//
// 统一返回 mp3 Buffer；全部失败返回 null，前端再降级到浏览器 speechSynthesis。

import { createHash } from 'node:crypto'
import { spawn, execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))

const TRUSTED_TOKEN = '6A5AA1D4EAFF4E9FB37E23D68491D6F4'
const WS_URL = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${TRUSTED_TOKEN}`
const CHROMIUM_FULL_VERSION = '130.0.2849.68'
const OUTPUT_FORMAT = 'audio-24khz-48kbitrate-mono-mp3'

const ISPEECH_KEY = process.env.ISPEECH_KEY || 'developerdemokeydeveloperdemokey'

const PROVIDER = (process.env.TTS_PROVIDER || 'auto').toLowerCase()

// 某个通道挂掉后先冷却，避免每次请求都吃一次超时
const FAIL_TTL = 10 * 60 * 1000
let edgeDownUntil = 0
let ispeechDownUntil = 0
let baiduDownUntil = 0

/**
 * 音色目录。id 是跨通道的「逻辑音色」名，每个通道各自映射到自己的音色 id。
 * 前端只用 id 和 label，换通道时不感知。
 */
export const VOICES = [
  {
    id: 'sonia', label: 'Sonia', accent: 'en-GB', accentName: '英国', gender: 'female',
    desc: '成熟温柔，像播音员念书，语速稳',
    edge: 'en-GB-SoniaNeural', ispeech: 'ukenglishfemale1',
  },
  {
    id: 'libby', label: 'Libby', accent: 'en-GB', accentName: '英国', gender: 'female',
    desc: '年轻清亮，英国女孩日常说话',
    edge: 'en-GB-LibbyNeural', ispeech: 'ukenglishfemale2',
  },
  {
    id: 'aria', label: 'Aria', accent: 'en-US', accentName: '美国', gender: 'female',
    desc: '美式女声，语调有起伏，适合聊天',
    edge: 'en-US-AriaNeural', ispeech: 'usenglishfemale1',
  },
  {
    id: 'emma', label: 'Emma', accent: 'en-US', accentName: '美国', gender: 'female',
    desc: '轻快明亮，像朋友在跟你讲话',
    edge: 'en-US-EmmaNeural', ispeech: 'usenglishfemale2',
  },
  {
    id: 'ryan', label: 'Ryan', accent: 'en-GB', accentName: '英国', gender: 'male',
    desc: '沉稳英式男声，低音不糊',
    edge: 'en-GB-RyanNeural', ispeech: 'ukenglishmale1',
  },
  {
    id: 'andrew', label: 'Andrew', accent: 'en-US', accentName: '美国', gender: 'male',
    desc: '美式男声，放松、口语感强',
    edge: 'en-US-AndrewNeural', ispeech: 'usenglishmale1',
  },
  {
    id: 'brian', label: 'Brian', accent: 'en-US', accentName: '美国', gender: 'male',
    desc: '浑厚一点，念长句不累',
    edge: 'en-US-BrianNeural', ispeech: 'usenglishmale2',
  },
  {
    id: 'natasha', label: 'Natasha', accent: 'en-AU', accentName: '澳洲', gender: 'female',
    desc: '澳式口音，想练澳洲腔选她',
    edge: 'en-AU-NatashaNeural', ispeech: 'auenglishfemale1',
  },
  {
    id: 'clara', label: 'Clara', accent: 'en-CA', accentName: '加拿大', gender: 'female',
    desc: '加拿大口音，接近美式但更平',
    edge: 'en-CA-ClaraNeural', ispeech: 'caenglishfemale1',
  },
  {
    id: 'xiaoxiao', label: '晓晓', accent: 'zh-CN', accentName: '中文', gender: 'female',
    desc: '温暖成熟，默认声线',
    edge: 'zh-CN-XiaoxiaoNeural', ispeech: 'chinesefemale',
  },
  {
    id: 'xiaoyi', label: '晓伊', accent: 'zh-CN', accentName: '中文', gender: 'female',
    desc: '活泼可爱少女感，动漫女主气质',
    edge: 'zh-CN-XiaoyiNeural', ispeech: 'chinesefemale',
  },
  {
    id: 'yunxi', label: '云希', accent: 'zh-CN', accentName: '中文', gender: 'male',
    desc: '阳光清爽大男孩',
    edge: 'zh-CN-YunxiNeural', ispeech: 'chinesemale',
  },
  {
    id: 'yunxia', label: '云夏', accent: 'zh-CN', accentName: '中文', gender: 'male',
    desc: '可爱少年音（正太），动漫味最浓',
    edge: 'zh-CN-YunxiaNeural', ispeech: 'chinesemale',
  },
  {
    id: 'yunjian', label: '云健', accent: 'zh-CN', accentName: '中文', gender: 'male',
    desc: '热血燃向，打气搭档',
    edge: 'zh-CN-YunjianNeural', ispeech: 'chinesemale',
  },
  {
    id: 'yunyang', label: '云扬', accent: 'zh-CN', accentName: '中文', gender: 'male',
    desc: '新闻播音腔，字正腔圆',
    edge: 'zh-CN-YunyangNeural', ispeech: 'chinesemale',
  },
  {
    id: 'xiaobei', label: '晓贝', accent: 'zh-CN-liaoning', accentName: '东北', gender: 'female',
    desc: '东北口音，自带喜感',
    edge: 'zh-CN-liaoning-XiaobeiNeural', ispeech: 'chinesefemale',
  },
  {
    id: 'xiaoni', label: '晓妮', accent: 'zh-CN-shaanxi', accentName: '陕西', gender: 'female',
    desc: '陕西口音，明快敞亮',
    edge: 'zh-CN-shaanxi-XiaoniNeural', ispeech: 'chinesefemale',
  },
  {
    id: 'hiugaai', label: '慧珈', accent: 'zh-HK', accentName: '粤语', gender: 'female',
    desc: '粤语女声，温柔港风',
    edge: 'zh-HK-HiuGaaiNeural', ispeech: 'chinesefemale',
  },
  {
    id: 'hiumaan', label: '慧曼', accent: 'zh-HK', accentName: '粤语', gender: 'female',
    desc: '粤语女声，气质稍沉稳',
    edge: 'zh-HK-HiuMaanNeural', ispeech: 'chinesefemale',
  },
  {
    id: 'wanlung', label: '万隆', accent: 'zh-HK', accentName: '粤语', gender: 'male',
    desc: '粤语男声，港风公子',
    edge: 'zh-HK-WanLungNeural', ispeech: 'chinesemale',
  },
]

export const DEFAULT_VOICE = 'sonia'

const VOICE_MAP = Object.fromEntries(VOICES.map((v) => [v.id, v]))

/** 兼容旧调用：传 en-GB-SoniaNeural 这类完整名也能找到对应逻辑音色 */
function resolveVoice(id) {
  if (!id) return VOICE_MAP[DEFAULT_VOICE]
  if (VOICE_MAP[id]) return VOICE_MAP[id]
  const byEdge = VOICES.find((v) => v.edge === id)
  if (byEdge) return byEdge
  return VOICE_MAP[DEFAULT_VOICE]
}

export function listVoices() {
  return VOICES.map((v) => ({
    id: v.id,
    label: v.label,
    accent: v.accent,
    accentName: v.accentName,
    gender: v.gender,
    desc: v.desc,
  }))
}

export function ttsProviderName() {
  return PROVIDER === 'auto' ? 'auto' : PROVIDER
}

/** 单词通道的内容闸门；整句不能伪装成单词音频。 */
export function isLikelyWordSpeech(text) {
  const clean = String(text || '').trim()
  if (!clean || clean.length > 80 || /[.!?。！？]/.test(clean)) return false
  const words = clean.split(/\s+/)
  if (words.length > 4) return false
  if (words.length > 1 && /^(i|you|he|she|we|they|it)\b/i.test(clean)) return false
  return /^[A-Za-z][A-Za-z'’-]*(?:\s+[A-Za-z][A-Za-z'’-]*){0,3}$/.test(clean)
}

/**
 * 不同朗读用途走不同的降级链。
 *
 * iSpeech 的 public demo key 会返回和输入不匹配的长音频：单词 "agree"
 * 被读成近 4 秒，单词 "cat" 甚至接近 7 秒。句子用途仍保留旧的降级顺序，
 * 单词用途则完全跳过 iSpeech，避免把句子或无关语音塞进单词卡。
 */
export function providerOrderForPurpose(purpose = 'en-practice') {
  if (purpose === 'word' && PROVIDER === 'ispeech') return []
  if (PROVIDER !== 'auto') {
    return ['edge', 'ispeech', 'baidu'].includes(PROVIDER) ? [PROVIDER] : []
  }
  return purpose === 'word' ? ['edge', 'baidu'] : ['edge', 'ispeech', 'baidu']
}

// ─────────────────────────── 入口 ───────────────────────────

/**
 * 用户自带的 TTS（OpenAI 兼容 /audio/speech）。
 * 失败返回 null，由内置通道兜底，不影响正常朗读。
 */
export async function speechFromProvider(text, { baseUrl, apiKey, model, voice } = {}) {
  if (!baseUrl || !apiKey || !text) return null
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 8000)
  try {
    const res = await fetch(`${String(baseUrl).replace(/\/$/, '')}/audio/speech`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: model || 'gpt-4o-mini-tts',
        input: text,
        voice: voice || 'nova',
        response_format: 'mp3',
      }),
      signal: ctrl.signal,
    })
    if (!res.ok) {
      console.warn(`[tts:user] ${res.status} ${(await res.text().catch(() => '')).slice(0, 120)}`)
      return null
    }
    const buffer = Buffer.from(await res.arrayBuffer())
    return buffer.length > 1000 ? buffer : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

// 合成结果缓存：同一句（同音色、同语速）第二次听直接返回，不再走网络
const CACHE_MAX = 200
const cache = new Map()
const inflight = new Map() // 正在合成的请求：同一段文本并发只跑一次

/**
 * @param {string} text
 * @param {{ voice?: string, rate?: string, pitch?: string }} opts
 * @returns {Promise<{buffer: Buffer, mime: string, provider: string} | null>}
 */
export async function synthesize(
  text,
  { voice = DEFAULT_VOICE, rate = '+0%', pitch = '+0Hz', purpose = 'en-practice' } = {},
) {
  const clean = String(text || '').trim()
  if (!clean) return null

  const v = resolveVoice(voice)
  const order = providerOrderForPurpose(purpose)
  if (!order.length) return null
  const cacheKey = `${v.id}|${rate}|${pitch}|${order.join(',')}|${clean}`
  const hit = cache.get(cacheKey)
  if (hit) return hit

  // 在途去重：预合成和前端请求同时到，只跑一次（不然长文本要白烧两遍微软）
  const running = inflight.get(cacheKey)
  if (running) return running

  const task = (async () => {
    for (const provider of order) {
      if (provider === 'edge') {
        if (Date.now() < edgeDownUntil) continue
        // 主：常驻 python worker（v2 DRM）。备：旧 WebSocket（微软哪天放开 v1 还能省一次进程开销）
        // 国内到 speech.platform.bing.com 的线路时好时坏（连接中断是常态），
        // worker 失败立刻重试一次再降级，能救回一半的瞬时抖动。
        const r =
          (await withTimeout(edgeTtsPy(clean, { voice: v.edge, rate, pitch }), 12000)) ||
          (await withTimeout(edgeTtsPy(clean, { voice: v.edge, rate, pitch }), 8000)) ||
          (await withTimeout(edgeTts(clean, { voice: v.edge, rate, pitch }), 2500))
        if (r) return remember(cacheKey, { buffer: r, mime: 'audio/mpeg', provider: 'edge' })
        edgeDownUntil = Date.now() + FAIL_TTL
      }

      if (provider === 'ispeech') {
        if (Date.now() < ispeechDownUntil) continue
        const r = await withTimeout(ispeechTts(clean, v.ispeech), 5000)
        if (r) return remember(cacheKey, { buffer: r, mime: 'audio/mpeg', provider: 'ispeech' })
        ispeechDownUntil = Date.now() + FAIL_TTL
      }

      if (provider === 'baidu') {
        if (Date.now() < baiduDownUntil) continue
        const r = await withTimeout(baiduTts(clean), 8000)
        if (r) return remember(cacheKey, { buffer: r, mime: 'audio/mpeg', provider: 'baidu' })
        baiduDownUntil = Date.now() + FAIL_TTL
      }
    }

    return null
  })()

  inflight.set(cacheKey, task)
  try {
    return await task
  } finally {
    inflight.delete(cacheKey)
  }
}

/** 写入缓存并淘汰最旧的一条 */
function remember(key, out) {
  cache.set(key, out)
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value)
  return out
}

export function ttsAvailable() {
  if (PROVIDER === 'none') return false
  return Date.now() >= edgeDownUntil || Date.now() >= ispeechDownUntil || Date.now() >= baiduDownUntil
}

function withTimeout(promise, ms) {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms)
    promise.then(
      (v) => { clearTimeout(t); resolve(v) },
      () => { clearTimeout(t); resolve(null) }
    )
  })
}

function uuid() {
  return 'xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16))
}

function escapeXml(s = '') {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

// ─────────────────────────── Edge TTS ───────────────────────────

/** Sec-MS-GEC：Edge TTS 要求的防滥用票据（Windows 时间戳 300 秒对齐 + token 的 sha256） */
function secMsGec() {
  const WIN_EPOCH = 11644473600n
  let ticks = BigInt(Math.floor(Date.now() / 1000)) + WIN_EPOCH
  ticks -= ticks % 300n
  ticks *= 10000000n
  return createHash('sha256').update(ticks.toString().toUpperCase() + TRUSTED_TOKEN, 'ascii').digest('hex').toUpperCase()
}

// ── Edge 主通道：常驻 python edge-tts worker ──
// 微软给 readaloud 端点换了 v2 DRM 票据（自改 SHA-256 + CS64 双摘要），
// 自写的 WebSocket 已被 403。edge-tts 7.x 持续跟进这套算法，
// 与其在 JS 里手抄几百行密码学，不如直接调官方库，微软再改只要 pip 升级。
//
// 为什么是「常驻进程」而不是每次 spawn：解释器启动 + 模块导入要 ~1.5s，
// 语音对话里每句都等不起。worker 只启动一次，单次合成只剩网络时间。
// 协议见 edge-worker.py：stdin 收 JSON 行任务，stdout 回 JSON 行（mp3 base64）。
let pyEdgeCmd = null // 'python' | 'python3'，探测过才有值
let pyEdgeBroken = false

function findPythonEdge() {
  if (pyEdgeBroken) return null
  if (pyEdgeCmd) return pyEdgeCmd
  for (const cmd of ['python', 'python3']) {
    try {
      execFileSync(cmd, ['-c', 'import edge_tts'], { timeout: 8000, stdio: 'ignore' })
      pyEdgeCmd = cmd
      return cmd
    } catch {
      /* 下一个候选 */
    }
  }
  pyEdgeBroken = true
  return null
}

/** 异步探测（给启动预热用，别阻塞事件循环；请求路径用同步版就够） */
async function findPythonEdgeAsync() {
  if (pyEdgeBroken) return null
  if (pyEdgeCmd) return pyEdgeCmd
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const run = promisify(execFile)
  for (const cmd of ['python', 'python3']) {
    try {
      await run(cmd, ['-c', 'import edge_tts'], { timeout: 8000 })
      pyEdgeCmd = cmd
      return cmd
    } catch {
      /* 下一个候选 */
    }
  }
  pyEdgeBroken = true
  return null
}

/**
 * 启动预热：服务起来就把 python worker 拉起来（解释器启动 + 导入 aiohttp
 * 要 ~1s），用户第一句话就不用陪跑冷启动。失败安静落地，不拦启动。
 */
export function warmEdgeTts() {
  setTimeout(async () => {
    try {
      const py = await findPythonEdgeAsync()
      if (py && !edgeWorker.proc) startEdgeWorker(py)
    } catch {
      /* 预热失败无所谓，请求路径会再试 */
    }
  }, 800)
}

const edgeWorker = {
  proc: null,
  buf: '',
  pending: new Map(), // id -> { resolve, timer }
  nextId: 1,
  brokenUntil: 0, // 崩了先冷却，别在热循环里反复拉起
}

function edgeWorkerFailAll() {
  for (const [, p] of edgeWorker.pending) {
    clearTimeout(p.timer)
    p.resolve(null)
  }
  edgeWorker.pending.clear()
  edgeWorker.buf = ''
}

function startEdgeWorker(py) {
  let proc
  try {
    proc = spawn(py, ['-u', join(__dirname, 'edge-worker.py')], {
      stdio: ['pipe', 'pipe', 'pipe'],
    })
  } catch (e) {
    console.log('[tts:edge-worker] spawn 失败:', e.message)
    pyEdgeBroken = true
    return
  }
  console.log('[tts:edge-worker] worker 已启动 pid=' + proc.pid)
  edgeWorker.proc = proc
  edgeWorker.buf = ''

  proc.stdout.setEncoding('utf8')
  proc.stdout.on('data', (chunk) => {
    edgeWorker.buf += chunk
    let i
    while ((i = edgeWorker.buf.indexOf('\n')) >= 0) {
      const line = edgeWorker.buf.slice(0, i).trim()
      edgeWorker.buf = edgeWorker.buf.slice(i + 1)
      if (!line) continue
      let msg
      try {
        msg = JSON.parse(line)
      } catch {
        console.log('[tts:edge-worker] 坏行(丢弃):', line.slice(0, 120))
        continue
      }
      const p = edgeWorker.pending.get(msg.id)
      if (!p) continue
      edgeWorker.pending.delete(msg.id)
      clearTimeout(p.timer)
      if (msg.ok) {
        p.resolve(Buffer.from(msg.b64, 'base64'))
      } else {
        console.log('[tts:edge-worker] 任务失败:', msg.err)
        p.resolve(null)
      }
    }
  })
  // worker 的 stderr 平时静默，只捞崩溃现场
  let errShown = 0
  proc.stderr.setEncoding('utf8')
  proc.stderr.on('data', (c) => {
    if (errShown < 5) {
      console.log('[tts:edge-worker][stderr]', c.trim().slice(0, 200))
      errShown++
    }
  })
  proc.on('error', (e) => {
    console.log('[tts:edge-worker] 进程错误:', e.message)
    pyEdgeBroken = true
    edgeWorkerFailAll()
    edgeWorker.proc = null
  })
  proc.on('close', (code) => {
    console.log('[tts:edge-worker] worker 退出 code=' + code)
    edgeWorkerFailAll()
    edgeWorker.proc = null
    // 崩溃冷却 30s，期间 TTS 走后面的通道
    edgeWorker.brokenUntil = Date.now() + 30 * 1000
  })
}

function edgeTtsPy(text, { voice, rate, pitch }) {
  if (Date.now() < edgeWorker.brokenUntil) return Promise.resolve(null)
  const py = findPythonEdge()
  if (!py) return Promise.resolve(null)
  if (!edgeWorker.proc) startEdgeWorker(py)
  if (!edgeWorker.proc) return Promise.resolve(null)

  return new Promise((resolve) => {
    const id = edgeWorker.nextId++
    const p = {
      resolve,
      timer: setTimeout(() => {
        // 超时大概率是 worker 挂了：杀掉让它下次重启，别越积越多
        edgeWorker.pending.delete(id)
        try {
          edgeWorker.proc?.kill()
        } catch {
          /* noop */
        }
        resolve(null)
      }, 13000),
    }
    edgeWorker.pending.set(id, p)
    try {
      edgeWorker.proc.stdin.write(JSON.stringify({ id, voice, text, rate, pitch }) + '\n')
    } catch {
      edgeWorker.pending.delete(id)
      clearTimeout(p.timer)
      resolve(null)
    }
  })
}

function edgeTts(text, { voice, rate, pitch }) {
  return new Promise((resolve) => {
    let settled = false
    let ws

    const finish = (v) => {
      if (settled) return
      settled = true
      try { ws?.close() } catch { /* noop */ }
      resolve(v)
    }

    const url = `${WS_URL}&Sec-MS-GEC=${secMsGec()}&Sec-MS-GEC-Version=1-${CHROMIUM_FULL_VERSION}`
    try {
      ws = new WebSocket(url)
      ws.binaryType = 'arraybuffer'
    } catch {
      return resolve(null)
    }

    const chunks = []

    ws.onopen = () => {
      const ts = new Date().toISOString()
      ws.send(
        `X-Timestamp:${ts}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
          JSON.stringify({
            context: {
              synthesis: {
                audio: {
                  metadataoptions: { sentenceBoundaryEnabled: 'false', wordBoundaryEnabled: 'false' },
                  outputFormat: OUTPUT_FORMAT,
                },
              },
            },
          })
      )
      const ssml =
        `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>` +
        `<voice name='${voice}'><prosody pitch='${pitch}' rate='${rate}' volume='+0%'>` +
        escapeXml(text) +
        `</prosody></voice></speak>`
      ws.send(`X-RequestId:${uuid()}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${ts}Z\r\nPath:ssml\r\n\r\n${ssml}`)
    }

    ws.onmessage = (ev) => {
      if (typeof ev.data === 'string') {
        if (ev.data.includes('Path:turn.end')) finish(chunks.length ? Buffer.concat(chunks) : null)
        return
      }
      const buf = Buffer.from(ev.data)
      const headerEnd = buf.indexOf('\r\n\r\n')
      if (headerEnd === -1) return
      const header = buf.subarray(0, headerEnd).toString('utf8')
      if (!header.includes('Path:audio')) return
      chunks.push(buf.subarray(headerEnd + 4))
    }

    ws.onerror = () => finish(null)
    ws.onclose = () => finish(chunks.length ? Buffer.concat(chunks) : null)
  })
}

// ─────────────────────────── iSpeech ───────────────────────────

/** 把长句切成 ≤40 词的片段（接口硬上限 50 词，留余量） */
function chunkBySentence(text, maxWords = 40) {
  const sentences = text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?…])\s+/)
    .filter(Boolean)

  const out = []
  let cur = []
  let count = 0

  const push = () => {
    if (cur.length) out.push(cur.join(' '))
    cur = []
    count = 0
  }

  for (const s of sentences) {
    const words = s.split(' ').filter(Boolean)
    // 单句本身就超长 → 按词硬切
    if (words.length > maxWords) {
      push()
      for (let i = 0; i < words.length; i += maxWords) {
        out.push(words.slice(i, i + maxWords).join(' '))
      }
      continue
    }
    if (count + words.length > maxWords) push()
    cur.push(s)
    count += words.length
  }
  push()
  return out.filter((s) => s.trim())
}

function httpGet(url, timeout = 18000) {
  return new Promise((resolve) => {
    let settled = false
    const done = (v) => { if (!settled) { settled = true; resolve(v) } }
    const t = setTimeout(() => done(null), timeout)

    fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0' } })
      .then(async (res) => {
        if (!res.ok) return done(null)
        const buf = Buffer.from(await res.arrayBuffer())
        done(buf.length > 1200 ? buf : null)
      })
      .catch(() => done(null))
      .finally(() => clearTimeout(t))
  })
}

async function ispeechTts(text, voice) {
  const pieces = chunkBySentence(text, 40)
  if (!pieces.length) return null

  const buffers = []
  for (const piece of pieces) {
    const q =
      `https://api.ispeech.org/api/rest?apikey=${ISPEECH_KEY}` +
      `&action=convert&format=mp3&speed=0&pitch=100` +
      `&voice=${encodeURIComponent(voice)}&text=${encodeURIComponent(piece)}`
    const buf = await httpGet(q)
    if (!buf) return null
    buffers.push(buf)
  }

  // 临时诊断日志：看长句被切成几段、每段音频多大
  console.log(
    `[tts:ispeech] pieces=${pieces.length} bytes=${buffers.map((b) => b.length).join('+')} text="${text.slice(0, 80)}${text.length > 80 ? '…' : ''}"`
  )

  // MPEG 裸帧流可以直接首尾拼接（同采样率），浏览器 <audio> 能连续播放
  return buffers.length === 1 ? buffers[0] : Buffer.concat(buffers)
}

// ─────────────────────────── 百度翻译 TTS ───────────────────────────

async function baiduTts(text) {
  // 接口大约 400 字上限，按句切开，一片一片取
  const pieces = chunkBySentence(text, 60)
  if (!pieces.length) return null

  // lan=en 读中文只会出一小段，必须按文本语言切换；中文用稍快语速更像对话
  const zh = /[\u4e00-\u9fff]/.test(text)
  const lan = zh ? 'zh' : 'en'
  const spd = zh ? 5 : 3

  const buffers = []
  for (const piece of pieces.slice(0, 8)) {
    const q =
      `https://fanyi.baidu.com/gettts?lan=${lan}&spd=${spd}&source=web` +
      `&text=${encodeURIComponent(piece.slice(0, 380))}`
    const buf = await httpGet(q)
    if (!buf) return null
    buffers.push(buf)
  }
  return buffers.length === 1 ? buffers[0] : Buffer.concat(buffers)
}
