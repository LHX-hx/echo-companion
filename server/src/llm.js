// LLM 适配层：mock / 平台默认 / 用户自带 key 三种来源，统一 stream 接口。
//
// 优先级（每次调用现算，用户改了配置立刻生效）：
//   1. 用户自己填的 key（user_settings）—— 用他的额度，不走平台
//   2. 平台环境变量（DEEPSEEK_API_KEY / OPENAI_API_KEY）
//   3. mock —— 零配置也能完整体验

import { resolveConfig } from './providers.js'

const PROVIDER = (process.env.LLM_PROVIDER || '').toLowerCase() ||
  (process.env.DEEPSEEK_API_KEY ? 'deepseek' : process.env.OPENAI_API_KEY ? 'openai' : 'mock')

const CONFIG = {
  deepseek: {
    baseUrl: process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com/v1',
    apiKey: process.env.DEEPSEEK_API_KEY,
    model: process.env.DEEPSEEK_MODEL || 'deepseek-chat',
  },
  openai: {
    baseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
    apiKey: process.env.OPENAI_API_KEY,
    model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
  },
}

export const providerName = PROVIDER
export const isMock = PROVIDER === 'mock'

/**
 * 解析这次调用该用哪套配置。
 * @param {string} [userId] 传了就优先用这个用户自己的 key
 */
export function llmConfigFor(userId) {
  if (userId) {
    const c = resolveConfig(userId, 'llm')
    if (c.source === 'user' && c.apiKey) {
      return { baseUrl: c.baseUrl, apiKey: c.apiKey, model: c.model, provider: c.provider, source: 'user' }
    }
  }

  if (PROVIDER !== 'mock') {
    const cfg = CONFIG[PROVIDER]
    if (cfg?.apiKey) return { ...cfg, provider: PROVIDER, source: 'platform' }
  }
  return null
}

/** 流式对话，逐 token yield 文本 */
export async function* streamChat(messages, { temperature = 0.9, maxTokens = 400, userId, timeoutMs = 90000 } = {}) {
  const cfg = llmConfigFor(userId)
  if (!cfg?.apiKey) {
    yield* mockStream(messages)
    return
  }

  // 首字节和后续每个 token 都可能卡住，统一给一个总超时
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)

  const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify({
      model: cfg.model,
      messages,
      temperature,
      max_tokens: maxTokens,
      stream: true,
    }),
    signal: ctrl.signal,
  }).catch((e) => {
    clearTimeout(timer)
    throw e.name === 'AbortError' ? new Error('模型响应超时') : e
  })

  if (!res.ok) {
    clearTimeout(timer)
    const err = await res.text().catch(() => '')
    throw new Error(`LLM ${res.status}: ${err.slice(0, 300)}`)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buf += decoder.decode(value, { stream: true })
      const lines = buf.split('\n')
      buf = lines.pop() || ''
      for (const line of lines) {
        const t = line.trim()
        if (!t.startsWith('data:')) continue
        const data = t.slice(5).trim()
        if (data === '[DONE]') return
        try {
          const json = JSON.parse(data)
          const delta = json.choices?.[0]?.delta?.content
          if (delta) yield delta
        } catch {
          /* 忽略心跳等非 JSON 行 */
        }
      }
    }
  } finally {
    // 无论正常结束、超时还是调用方提前 return，都要清掉定时器
    clearTimeout(timer)
  }
}

/** 非流式一次性调用，用于纠错/记忆抽取这类结构化任务 */
export async function complete(messages, { temperature = 0.2, maxTokens = 300, json = true, userId, timeoutMs = 45000 } = {}) {
  const cfg = llmConfigFor(userId)
  if (!cfg?.apiKey) return mockComplete(messages)

  // 没有超时的话，上游卡住会把整个请求挂死
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)

  try {
    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        messages,
        temperature,
        max_tokens: maxTokens,
        ...(json ? { response_format: { type: 'json_object' } } : {}),
      }),
      signal: ctrl.signal,
    })
    if (!res.ok) throw new Error(`LLM ${res.status}`)
    const data = await res.json()
    return data.choices?.[0]?.message?.content || ''
  } finally {
    clearTimeout(timer)
  }
}

// ─────────────────────────── mock 实现 ───────────────────────────
// 目标：不接 key 也能完整体验「被记得、被追问」的陪伴感。

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function lastUser(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user') return messages[i].content
  }
  return ''
}

const MOCK_REPLIES = [
  "Right — that's the interesting bit. What happened next?",
  "Hm. Honestly I'd have said the same thing. Why do you think it mattered so much?",
  "Okay, you've got my attention. Tell me it properly, not the short version.",
  "That's a good one. Does it still bother you, or is it just a story now?",
  "Fair. So what would you do if it happened again tomorrow?",
  "See, that's the part people never say out loud. Say more.",
  "Wait — that's actually a bit lovely. Where were you when this happened?",
  "I don't buy that. Not fully. Convince me.",
  "Mm. And how did you feel about it afterwards?",
  "Alright, your turn to ask me something. I get bored doing all the asking.",
]

const CORRECTION_RULES = [
  { re: /\bI am agree\b/i, better: 'I agree', why: '"agree" is a verb, so drop "am"' },
  { re: /\bvery much like\b/i, better: 'really like', why: '"very much like" sounds stiff here' },
  { re: /\bdiscuss about\b/i, better: 'discuss', why: '"discuss" takes no "about"' },
  { re: /\bhow to say\b/i, better: 'how do you say', why: 'question form needs "do you"' },
  { re: /\bI have\s+(\d+)\s+years? old\b/i, better: 'I am $1 years old', why: 'age uses "be", not "have"' },
  { re: /\bmore better\b/i, better: 'better', why: '"better" is already comparative' },
  { re: /\bthinked\b/i, better: 'thought', why: 'irregular past tense' },
  { re: /\bcan able to\b/i, better: 'can', why: 'only need one modal' },
  { re: /\bin the last time\b/i, better: 'last time', why: 'drop "in the"' },
  { re: /\bmake a travel\b/i, better: 'take a trip', why: '"take a trip" is the natural collocation' },
  { re: /\bI very\s+(\w+)\b/i, better: 'I really $1', why: '"very" alone can\'t modify a verb' },
  { re: /\bspeak English is\b/i, better: 'speaking English is', why: 'gerund needed as subject' },
]

function mockCorrection(text) {
  for (const rule of CORRECTION_RULES) {
    const m = text.match(rule.re)
    if (m) {
      const better = rule.better.replace(/\$1/g, m[1] || '')
      return { original: m[0], better, why: rule.why }
    }
  }
  const lower = text.trim()
  if (lower.length > 60 && !/\b(because|so that|which)\b/i.test(lower)) {
    return { skip: true }
  }
  return { skip: true }
}

const MOCK_REPLIES_BY_THEME = {
  story: [
    "Wait — three years? Where were you when you ran into each other?",
    "That's the kind of thing that only happens in cafés. Did it feel strange?",
    "And did he look the same, or had he changed?",
    "I like that. Was it awkward at first, or did you just carry on?",
  ],
  feeling: [
    "Hm. That's a lot to carry quietly. How long has it felt like that?",
    "Yeah. That tracks. You don't have to perform for me, you know.",
    "Does anyone at work actually know that?",
    "Right. So what would a good week look like for you?",
  ],
  work: [
    "Work stuff. Right. Did it go the way you'd planned, or sideways?",
    "And how did your manager take it? People are funny about that.",
    "Honestly, that sounds like a lot. Who decided the deadline?",
    "Would you say it out loud to them, or only to me?",
  ],
  travel: [
    "A year of travelling — that's a big thing to say out loud. Is he serious?",
    "Would you ever do it? Not hypothetically, actually.",
    "Where would you go first, if money were not the issue?",
  ],
  small: [
    "That's a bit thin. Give me the real version.",
    "Mm. And what did you actually do after that?",
    "Okay, your turn to ask me something. I get bored doing all the asking.",
  ],
}

// 场景模式：mock 也要像那个角色，不能跳出戏
const SCENARIO_REPLIES = {
  interview: [
    'Alright. And what made you apply for this role in particular?',
    'Mm-hm. Can you give me a concrete example of that?',
    'Okay. And what would you want to know about us?',
    'That is helpful. Is there anything you would like to ask me?',
    'Thanks — that is useful. We will be in touch this week.',
  ],
  cafe: [
    'Sure. What size would you like — small, medium, or large?',
    'Got it. Is that for here or to go?',
    'Anything to eat with that? The pastries just came out.',
    'That will be four eighty. Card or cash?',
    'Thanks — I will bring it right over.',
  ],
  doctor: [
    'Okay. And how long has that been going on?',
    'Any fever, or just the throat?',
    'Are you taking anything for it at the moment?',
    'Alright. I would like to take a look — open wide.',
    'Fine. I will give you something, and come back if it is no better in a week.',
  ],
  rent: [
    'Rent is eighteen hundred a month, deposit is the same.',
    'No pets, I am afraid. The last tenant had a cat and it did not end well.',
    'It is available from the first of next month.',
    'Any other questions about the flat?',
    'Right — I will send you the paperwork tonight.',
  ],
  airport: [
    'Let me see your booking reference. What was the original flight?',
    'There is one at eight tomorrow morning, and one at two.',
    'Your bag will follow automatically if you take the morning one.',
    'Alright, I have moved you to the eight. Anything else?',
    'Here is your new boarding pass. Have a good flight.',
  ],
  smalltalk: [
    'Nice — that sounds like a good one. What did you get up to?',
    'Fair enough. I mostly just did errands, honestly.',
    'Oh, and are you on the new project as well?',
    'Same. Anyway, I should get back to it — good catching up.',
  ],
}

let lastPick = ''

function pick(arr) {
  // 避免连续两句一样，mock 也要像人
  let r = arr[Math.floor(Math.random() * arr.length)]
  for (let i = 0; i < 4 && r === lastPick; i++) r = arr[Math.floor(Math.random() * arr.length)]
  lastPick = r
  return r
}

/** 场景内按「用户已说到第几步」推进，而不是死板地按轮次数 */
function pickScenario(id, userText, allUserText) {
  const arr = SCENARIO_REPLIES[id]
  const signals = SCENARIO_GOAL_SIGNALS[id]
  if (!arr) return null
  if (!signals) return arr[Math.min(0, arr.length - 1)]

  // 找出用户已经覆盖到第几个信号
  let covered = 0
  for (let i = 0; i < signals.length; i++) {
    if (signals[i].test(allUserText)) covered = i + 1
  }
  // 回复第 covered 句：既回应他刚说的，又把他往下一目标推
  return arr[Math.min(covered, arr.length - 1)]
}

/** 每个场景三个目标对应的英文信号词（和复盘共用同一套判断逻辑） */
const SCENARIO_GOAL_SIGNALS = {
  interview: [
    /\b(i (have|'ve) been working|i work(ed)? as|my background|i am a|i'm a|four years|years of)\b/i,
    /\b(want|drew me|interested in|why i|because i|excited about|motivated)\b/i,
    /\b(could you tell me|what (does|is) the team|how do you|may i ask|what would)\b/i,
  ],
  cafe: [
    /\b(can i get|i('d| would) like|a (latte|coffee|tea|flat white|cappuccino))\b/i,
    /\b(for here|to go|takeaway|take away)\b/i,
    /\b(also|as well|and a|plus|could i add)\b/i,
  ],
  doctor: [
    /\b(i('ve| have) had|it hurts|i feel|my throat|sore|cough|fever|for (about )?\w+ days)\b/i,
    /\b(no allergies|i('m| am) taking|not taking|no medication|nothing)\b/i,
    /\b(should i|do i need|what should|come back|how long)\b/i,
  ],
  rent: [
    /\b(how much|rent|deposit|per month|a month)\b/i,
    /\b(pet|cat|dog|allowed|redecorate|paint|furniture)\b/i,
    /\b(when|available|move in|from)\b/i,
  ],
  airport: [
    /\b(cancelled|canceled|my flight|delayed|not flying)\b/i,
    /\b(earlier|next flight|another flight|rebook|move me|options)\b/i,
    /\b(bag|luggage|checked|suitcase)\b/i,
  ],
  smalltalk: [
    /\b(pretty good|it was (good|fine|okay)|i (went|did|had)|my weekend)\b/i,
    /\b(what about you|how about you|and you|your weekend)\b/i,
    /\b(anyway|i should|get back|good catching)\b/i,
  ],
}

async function* mockStream(messages) {
  const userText = lastUser(messages)
  const sys = messages.find((m) => m.role === 'system')?.content || ''
  const lvMatch = sys.match(/Relationship stage: LV(\d)/)
  const lv = lvMatch ? Number(lvMatch[1]) : 1
  const name = sys.match(/^You are (\w+),/m)?.[1] || 'Nova'
  const history = messages.filter((m) => m.role === 'user')
  const isFirstTurn = history.length <= 1

  // 场景模式：优先走剧本回复
  const scenarioId = sys.match(/role-play scenario/i) ? detectScenario(sys) : null

  let reply
  if (scenarioId && SCENARIO_REPLIES[scenarioId]) {
    const allUserText = history.map((m) => m.content).join(' ')
    reply = pickScenario(scenarioId, userText, allUserText)
  } else if (isFirstTurn && /^\s*(hi|hello|hey|yo)\b/i.test(userText)) {
    reply =
      lv >= 3
        ? "Hey you. I was literally just thinking about that thing you said last time."
        : `Hi. I'm ${name}. What are you actually here for — the English, or the talking?`
  } else if (/\?\s*$/.test(userText) && userText.length < 40) {
    reply = 'Good question. Short answer: probably yes. Long answer — what do you think first?'
  } else if (userText.trim().length < 12) {
    reply = pick(MOCK_REPLIES_BY_THEME.small)
  } else if (/\b(friend|met|met up|coffee shop|café|yesterday|three years|strange day)\b/i.test(userText)) {
    reply = pick(MOCK_REPLIES_BY_THEME.story)
  } else if (/\b(tired|exhaust|stress|anxious|nervous|quit|burn ?out)\b/i.test(userText)) {
    reply = pick(MOCK_REPLIES_BY_THEME.feeling)
  } else if (/\b(job|interview|work|boss|manager|lead|salary|meeting|deadline)\b/i.test(userText)) {
    reply = pick(MOCK_REPLIES_BY_THEME.work)
  } else if (/\b(travel|trip|holiday|vacation|year off)\b/i.test(userText)) {
    reply = pick(MOCK_REPLIES_BY_THEME.travel)
  } else {
    reply = pick(MOCK_REPLIES)
  }

  // 逐词吐出，模拟真实流式
  const parts = reply.split(/(\s+)/)
  for (const p of parts) {
    yield p
    await sleep(p.trim() ? 45 : 12)
  }
}

/** 从 system prompt 里认出是哪个场景 */
function detectScenario(sys) {
  const m = sys.match(/scenario: "([^"]+)"/i) || sys.match(/role-play scenario: "([^"]+)"/i)
  const title = m?.[1] || ''
  if (/面试|interview/i.test(title)) return 'interview'
  if (/咖啡|coffee/i.test(title)) return 'cafe'
  if (/医生|doctor/i.test(title)) return 'doctor'
  if (/租房|flat|rent/i.test(title)) return 'rent'
  if (/机场|flight|airport/i.test(title)) return 'airport'
  if (/闲聊|small talk|office/i.test(title)) return 'smalltalk'
  // 兜底：从 goals 里猜
  if (/interview/i.test(sys)) return 'interview'
  if (/barista|coffee/i.test(sys)) return 'cafe'
  if (/symptom|doctor/i.test(sys)) return 'doctor'
  if (/rent|deposit|landlord/i.test(sys)) return 'rent'
  if (/flight|cancelled|boarding/i.test(sys)) return 'airport'
  return null
}

function mockComplete(messages) {
  const sys = messages[0]?.content || ''
  const last = messages[messages.length - 1]?.content || ''

  // 顺序很重要：更具体的任务先匹配
  // 0) 每周成长信：返回空串，交给 letters.js 的规则版拼装（它手里有结构化数据，更准）
  if (/writing a short weekly letter/i.test(sys)) return ''

  // 1) 场景复盘（在「表达升级卡」之前，因为它也含 rewrite/JSON 字样）
  if (/role-play scenario/i.test(sys) && /goalsHit/i.test(sys)) return mockScenarioReview(sys, last)

  // 2) 会话小结
  if (/Summarise/i.test(sys)) return mockSummary(last)

  // 3) 复盘：表达升级卡
  if (/natural English/.test(sys) || /rewrite each one/.test(sys)) {
    return JSON.stringify({ items: mockReviewCards(last) })
  }

  // 4) 情节抽取
  if (/durable facts/i.test(sys)) return JSON.stringify({ episodes: [] })

  // 5) 纠错任务
  if (/Return JSON only: \{"original"/.test(sys) || /^LEARNER:/m.test(last)) {
    const userText = last.match(/LEARNER:\s*(.+)/is)?.[1] || last
    return JSON.stringify(mockCorrection(userText))
  }

  return JSON.stringify({ skip: true })
}

/** 场景目标的英文信号词：mock 模式下靠这些判断「说到没说到」 */
const GOAL_SIGNALS = {
  工作面试: [
    /\b(i (have|'ve) been working|i work(ed)? as|my background|i am a|i'm a|four years|years of)\b/i,
    /\b(want|drew me|interested in|why i|because i|excited about|motivated)\b/i,
    /\b(could you tell me|what (does|is) the team|how do you|may i ask|what would)\b/i,
  ],
  点咖啡: [/\b(can i get|i('d| would) like|a (latte|coffee|tea|flat white|cappuccino))\b/i, /\b(for here|to go|takeaway|take away)\b/i, /\b(also|as well|and a|plus|could i add)\b/i],
  看医生: [/\b(i('ve| have) had|it hurts|i feel|my throat|sore|cough|fever|for (about )?\w+ days)\b/i, /\b(no allergies|i('m| am) taking|not taking|no medication|nothing)\b/i, /\b(should i|do i need|what should|come back|how long)\b/i],
  租房看房: [/\b(how much|rent|deposit|per month|a month)\b/i, /\b(pet|cat|dog|allowed|redecorate|paint|furniture)\b/i, /\b(when|available|move in|from)\b/i],
  机场改签: [/\b(cancelled|canceled|my flight|delayed|not flying)\b/i, /\b(earlier|next flight|another flight|rebook|move me|options)\b/i],
  同事闲聊: [/\b(pretty good|it was (good|fine|okay)|i (went|did|had)|my weekend)\b/i, /\b(what about you|how about you|and you|your weekend)\b/i],
}

/** mock 场景复盘：按信号词粗判目标是否命中 */
function mockScenarioReview(sys, transcript) {
  const title = sys.match(/scenario: "([^"]+)"/i)?.[1] || ''
  const goals = [...sys.matchAll(/^\d+\. (.+)$/gm)].map((m) => m[1])

  // 只取学员说的话，并且去掉 LEARNER: 前缀
  const learnerTurns = String(transcript)
    .split('\n')
    .filter((l) => l.startsWith('LEARNER:'))
    .map((l) => l.slice(8).trim())
  const learnerText = learnerTurns.join(' ')

  const signals = GOAL_SIGNALS[title] || []
  const hit = []
  goals.forEach((g, i) => {
    const sig = signals[i]
    if (sig && sig.test(learnerText)) hit.push(i + 1)
    // 第一轮只要开口够长也算达成（自我介绍类目标本来就好命中）
    else if (i === 0 && learnerText.length > 40) hit.push(i + 1)
  })

  const fixes = mockReviewCards(
    learnerTurns.map((t, i) => `${i + 1}. ${t}`).join('\n')
  ).slice(0, 2)

  // 词汇用内置词典抽，保证有真释义
  const vocab = []
  const seen = new Set()
  for (const w of learnerText.toLowerCase().match(/[a-z][a-z'-]{2,}/g) || []) {
    if (seen.has(w)) continue
    const entry = SCENARIO_DICT[w]
    if (!entry) continue
    seen.add(w)
    vocab.push({ word: w, meaning: entry.m, phonetic: entry.p })
    if (vocab.length >= 3) break
  }

  return JSON.stringify({
    summary: `You ran the "${title}" scenario and held ${hit.length} of ${goals.length} goals.`,
    goalsHit: hit,
    bestMoment: '',
    fixes,
    vocab,
  })
}

/** 场景里最可能出现的词，mock 模式给真释义 */
const SCENARIO_DICT = {
  interview: { p: '/ˈɪntəvjuː/', m: '面试' },
  apply: { p: '/əˈplaɪ/', m: '申请' },
  role: { p: '/rəʊl/', m: '职位；角色' },
  experience: { p: '/ɪkˈspɪəriəns/', m: '经验' },
  background: { p: '/ˈbækɡraʊnd/', m: '背景' },
  team: { p: '/tiːm/', m: '团队' },
  designer: { p: '/dɪˈzaɪnə/', m: '设计师' },
  manage: { p: '/ˈmænɪdʒ/', m: '管理' },
  latte: { p: '/ˈlɑːteɪ/', m: '拿铁' },
  medium: { p: '/ˈmiːdiəm/', m: '中杯；中等的' },
  receipt: { p: '/rɪˈsiːt/', m: '收据' },
  deposit: { p: '/dɪˈpɒzɪt/', m: '押金' },
  available: { p: '/əˈveɪləbl/', m: '可用的；能入住的' },
  landlord: { p: '/ˈlændlɔːd/', m: '房东' },
  cancelled: { p: '/ˈkænsld/', m: '被取消的' },
  boarding: { p: '/ˈbɔːdɪŋ/', m: '登机' },
  luggage: { p: '/ˈlʌɡɪdʒ/', m: '行李' },
  symptom: { p: '/ˈsɪmptəm/', m: '症状' },
  allergy: { p: '/ˈælədʒi/', m: '过敏' },
  prescription: { p: '/prɪˈskrɪpʃn/', m: '处方' },
  appointment: { p: '/əˈpɔɪntmənt/', m: '预约' },
  weekend: { p: '/ˌwiːkˈend/', m: '周末' },
  project: { p: '/ˈprɒdʒekt/', m: '项目' },
  schedule: { p: '/ˈʃedjuːl/', m: '日程' },
  colleague: { p: '/ˈkɒliːɡ/', m: '同事' },
  deadline: { p: '/ˈdedlaɪn/', m: '截止日期' },
}

/** mock 成长信：从 system prompt 里把本周数据抠出来拼一封 */
function mockLetterText(sys) {
  const name = sys.match(/Their name: (.+)/)?.[1]?.trim() || 'you'
  const speaker = sys.match(/^You are (\w+),/m)?.[1] || 'Nova'
  const days = Number(sys.match(/Days practised: (\d+)\/7/)?.[1] || 0)
  const minutes = Number(sys.match(/Minutes speaking: ([\d.]+)/)?.[1] || 0)
  const words = (sys.match(/Words they picked up: (.+)/)?.[1] || '').split(',').filter(Boolean)
  const phrases = (sys.match(/Phrases they fixed: (.+)/)?.[1] || '').split('|').filter(Boolean)
  const things = (sys.match(/Things they told you: (.+)/)?.[1] || '').split(';').filter(Boolean)

  const p1 =
    days === 0
      ? `I did not hear from you at all this week. I am not keeping score — I just noticed the quiet.`
      : words.length
        ? `You came by ${days} ${days === 1 ? 'day' : 'days'} this week, and you started using "${words[0]}" without me prompting you. That is the bit that actually matters.`
        : things.length
          ? `You told me about ${String(things[0]).toLowerCase()} this week. I have been thinking about it since.`
          : `We talked ${days} ${days === 1 ? 'time' : 'times'} this week. Short conversations, but real ones.`

  const p2 =
    minutes < 3 && days > 0
      ? `Your turns are still short — you answer, then stop. Next time, try adding one sentence about how you felt, not just what happened.`
      : `You still reach for the safe sentence first, then correct yourself. That hesitation is the last thing to go, and it does go.`

  const p3 = phrases.length
    ? `Next week I want to hear you use "${phrases[0]}" in a story of your own.`
    : `Next week, tell me one thing that annoyed you. Complaining is excellent practice.`

  return `${p1}\n\n${p2}\n\n${p3}\n\n${speaker}`
}

const CARD_PATTERNS = [
  { re: /\bI am agree\b/i, better: 'I agree', note: '"agree" is already a verb' },
  { re: /\bI thinked\b/i, better: 'I thought', note: 'irregular past tense' },
  { re: /\bmy english speak is\b/i, better: 'my spoken English is', note: 'use "spoken English"' },
  { re: /\bI did not good\b/i, better: "I didn't do well", note: 'needs an adverb, not an adjective' },
  { re: /\bdiscuss about\b/i, better: 'discuss', note: '"discuss" takes no "about"' },
  { re: /\bhow to say\b/i, better: 'how do you say', note: 'question form needs "do you"' },
  { re: /\bmore better\b/i, better: 'better', note: '"better" is already comparative' },
  { re: /\bI have\s+(\d+)\s+years? old\b/i, better: 'I am $1 years old', note: 'age uses "be"' },
  { re: /\bvery much like\b/i, better: 'really like', note: '"very much like" sounds stiff' },
  { re: /\bin the last time\b/i, better: 'last time', note: 'drop "in the"' },
  { re: /\bI very\s+(\w+)\b/i, better: 'I really $1', note: '"very" can\'t modify a verb' },
]

function mockReviewCards(sample) {
  const out = []
  for (const line of String(sample).split('\n')) {
    const text = line.replace(/^\s*\d+\.\s*/, '').trim()
    if (!text) continue
    for (const p of CARD_PATTERNS) {
      const m = text.match(p.re)
      if (m) {
        out.push({
          original: m[0],
          better: p.better.replace(/\$1/g, m[1] || ''),
          note: p.note,
        })
        break
      }
    }
    if (out.length >= 4) break
  }
  // 没有命中规则时返回空——宁可少说一句，也不要给假建议
  return out
}

const TOPIC_WORDS = [
  [/\binterview\b/i, 'an interview'],
  [/\bjob|work|boss|manager|lead\b/i, 'work'],
  [/\btravel|trip|holiday|vacation\b/i, 'a trip you are planning'],
  [/\bfamily|parents|mother|father\b/i, 'your family'],
  [/\bexam|test|ielts|toefl\b/i, 'an exam'],
  [/\btired|exhaust|stress|nervous\b/i, 'how tired you have been'],
  [/\bfilm|movie|series|show\b/i, 'something you watched'],
  [/\bcat|dog|pet\b/i, 'your pet'],
]

function mockSummary(transcript) {
  const text = String(transcript)
  const hits = TOPIC_WORDS.filter(([re]) => re.test(text)).map(([, w]) => w)
  const turns = (text.match(/^LEARNER:/gm) || []).length
  if (!hits.length) return `You practised for ${turns} turns today.`
  const uniq = [...new Set(hits)].slice(0, 2)
  return `You talked about ${uniq.join(' and ')}, for ${turns} turns.`
}
