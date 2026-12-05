// 单词本：词从对话里长出来，不是背别人的词表。
//
// 设计取舍：不做一个「3500 词词表 + 进度条」的东西——那正是所有背单词 App 的
// 死法。这里只收两类词：
//   1. 你说的话里有用、但可能是第一次用的词（跟着语境记，印象最深）
//   2. 她说过、你复述时卡住的词
// 复习沿用 SM-2，和表达卡同一套节奏。

import { one, all, run, uid, now } from './db.js'

const DAY_MS = 86400000
const MAX_INTERVAL = 180

/**
 * 加一个词。按 user_id + word 去重。
 *
 * 重复出现时不再直接跳过——这正是「多语境」要记的东西：
 * 同一个词第二次、第三次出现在不同的场景里，说明它真的在用，
 * 不是背下来的。所以每次出现都把当前场景 id 追加进 contexts，
 * 但不动 SM-2 的进度（复习节奏还是按原来的走）。
 *
 * context 传空时（手动添加、从收藏夹加）不记语境。
 */
export function addWord(userId, { word, phonetic = '', meaning = '', pos = '', example = '', example_zh = '', source = 'chat', context = '' }) {
  const clean = String(word || '').trim().toLowerCase()
  if (!clean) return null

  const ctx = String(context || '').trim()
  const existing = one('SELECT * FROM words WHERE user_id = ? AND word = ?', userId, clean)
  if (existing) {
    if (ctx) {
      const list = String(existing.contexts || '').split(',').filter(Boolean)
      if (!list.includes(ctx)) {
        list.push(ctx)
        run('UPDATE words SET contexts = ? WHERE id = ?', list.join(','), existing.id)
        return { ...existing, contexts: list.join(',') }
      }
    }
    return existing
  }

  const id = uid('w_')
  run(
    `INSERT INTO words (id, user_id, word, phonetic, meaning, pos, example, example_zh, source, contexts, status, ease, interval_days, reps, due_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'learning', 2.5, 1, 0, ?, ?)`,
    id, userId, clean, phonetic, meaning, pos, example, example_zh, source, ctx, now(), now()
  )
  return one('SELECT * FROM words WHERE id = ?', id)
}

/**
 * 一个词见了几种语境。
 * 0 或 1 = 只在一种场合碰过；2 以上开始有意义；3 以上算真的会用。
 */
export function contextCount(word) {
  return String(word?.contexts || '').split(',').filter(Boolean).length
}

/**
 * 按「见过几种语境」把单词本分组。
 *
 * 为什么要这个：一个词只在咖啡馆出现过一次，和它在咖啡馆、面试、
 * 电话里各出现过一次，掌握程度完全不是一回事。只看总词数会高估自己。
 *
 * 分三档：
 *   1 种  = 碰过一次，可能只是记住那个场景
 *   2 种  = 换了个场合还想得起来，开始算会
 *   3 种+ = 真的会用
 */
export function contextBreakdown(userId) {
  const rows = all('SELECT word, contexts FROM words WHERE user_id = ?', userId)
  const buckets = { one: [], two: [], three: [] }
  for (const r of rows) {
    const n = contextCount(r)
    if (n >= 3) buckets.three.push(r.word)
    else if (n === 2) buckets.two.push(r.word)
    else buckets.one.push(r.word)
  }
  return {
    total: rows.length,
    one: buckets.one.length,
    two: buckets.two.length,
    three: buckets.three.length,
    // 举几个例子给界面用，不要一次塞几百个词进去
    sampleTwo: buckets.two.slice(0, 6),
    sampleThree: buckets.three.slice(0, 6),
  }
}



export function dueWords(userId, limit = 40) {
  return all(
    'SELECT * FROM words WHERE user_id = ? AND due_at <= ? ORDER BY due_at ASC LIMIT ?',
    userId, now(), limit
  )
}

export function allWords(userId, limit = 400) {
  return all('SELECT * FROM words WHERE user_id = ? ORDER BY created_at DESC LIMIT ?', userId, limit)
}

/**
 * 你这个目标下，「该会的词」学了多少。
 *
 * 只算进度，不预先塞进单词本——单词本仍然只收从对话里真长出来的词。
 * 这样用户看到的是「旅行场景 46 个词，你已经掌握 8 个」，
 * 而不是被硬灌一张别人的词表。
 */
export function domainProgress(userId, goal, domainWords = []) {
  if (!domainWords.length) return null
  const known = new Set(
    all('SELECT word FROM words WHERE user_id = ?', userId).map((r) => String(r.word).toLowerCase())
  )
  const hit = domainWords.filter((d) => known.has(String(d.w).toLowerCase()))
  return {
    goal,
    total: domainWords.length,
    learned: hit.length,
    percent: Math.round((hit.length / domainWords.length) * 100),
    remaining: domainWords.filter((d) => !known.has(String(d.w).toLowerCase())).slice(0, 12),
  }
}

export function findByWord(userId, word) {
  return one('SELECT * FROM words WHERE user_id = ? AND word = ?', userId, String(word || '').trim().toLowerCase())
}

/** SM-2（简化）：grade 1 忘了 / 3 勉强 / 5 轻松 */
export function reviewWord(userId, wordId, grade) {
  const w = one('SELECT * FROM words WHERE id = ? AND user_id = ?', wordId, userId)
  if (!w) return null

  const g = Math.max(1, Math.min(5, Number(grade) || 3))
  let ease = w.ease ?? 2.5
  let interval = w.interval_days ?? 1
  let reps = w.reps ?? 0

  if (g <= 2) {
    reps = 0
    interval = 1
    ease = Math.max(1.3, ease - 0.2)
  } else {
    reps += 1
    ease = Math.max(1.3, ease + (0.1 - (5 - g) * 0.08))
    if (reps === 1) interval = 1
    else if (reps === 2) interval = 3
    else interval = Math.min(MAX_INTERVAL, Math.round(interval * ease))
  }

  const status = interval >= 21 ? 'known' : reps === 0 ? 'learning' : 'reviewing'
  run(
    'UPDATE words SET ease = ?, interval_days = ?, reps = ?, due_at = ?, status = ? WHERE id = ?',
    ease, interval, reps, now() + interval * DAY_MS, status, wordId
  )
  return one('SELECT * FROM words WHERE id = ?', wordId)
}

export function deleteWord(userId, wordId) {
  run('DELETE FROM words WHERE id = ? AND user_id = ?', wordId, userId)
}

export function wordStats(userId) {
  const total = one('SELECT COUNT(*) AS c FROM words WHERE user_id = ?', userId)?.c || 0
  const due = one('SELECT COUNT(*) AS c FROM words WHERE user_id = ? AND due_at <= ?', userId, now())?.c || 0
  const known = one("SELECT COUNT(*) AS c FROM words WHERE user_id = ? AND status = 'known'", userId)?.c || 0
  const today = new Date().toISOString().slice(0, 10)
  const addedToday = one('SELECT COUNT(*) AS c FROM words WHERE user_id = ? AND created_at >= ?', userId, Date.parse(today))?.c || 0
  return { total, due, known, addedToday }
}

// ───────────── 拼写听写 ─────────────
// 从词库里抽一个词，遮住拼写，用读音 + 中文释义提示，让用户敲出来。
export function dictationSet(userId, size = 10) {
  const pool = all(
    'SELECT * FROM words WHERE user_id = ? ORDER BY RANDOM() LIMIT ?',
    userId, size
  )
  return pool.map((w) => ({
    id: w.id,
    meaning: w.meaning,
    pos: w.pos,
    phonetic: w.phonetic,
    letterMask: w.word.replace(/[a-zA-Z]/g, (c, i) => (i === 0 ? c : '_')).replace(/_/g, ' _ ').trim(),
    length: w.word.length,
  }))
}

/** 判定拼写：忽略大小写与首尾空白 */
export function checkSpelling(userId, wordId, attempt) {
  const w = one('SELECT * FROM words WHERE id = ? AND user_id = ?', wordId, userId)
  if (!w) return null
  const a = String(attempt || '').trim().toLowerCase()
  const ok = a === w.word
  // 差一两个字母给「接近」的反馈，比直接判错更鼓励人
  const close = !ok && levenshtein(a, w.word) <= Math.max(1, Math.floor(w.word.length / 4))
  return { ok, close, word: w.word, meaning: w.meaning, phonetic: w.phonetic }
}

function levenshtein(a, b) {
  if (a === b) return 0
  const m = a.length, n = b.length
  if (!m) return n
  if (!n) return m
  let prev = Array.from({ length: n + 1 }, (_, i) => i)
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return prev[n]
}

// ───────────── 单词抽取 ─────────────

/** 从学习者的话里挑出值得记的词。真模型走 LLM，mock 走规则 + 内置词典。
 *
 *  goals 会传进 prompt：学「出国旅行」的人和学「雅思」的人，
 *  该记的词不一样——前者要机场酒店的实词，后者要抽象表达。 */
export async function extractWords(learnedText, llmComplete, llmOk, goals = '') {
  const text = String(learnedText || '').trim()
  if (!text) return []

  if (llmOk) {
    try {
      const goalLine = goals
        ? `\n\nThe learner is studying English for: ${goals}. Prefer words and phrases that are useful for that goal.`
        : ''
      const raw = await llmComplete([
        {
          role: 'system',
          content: `You help a Chinese learner of English keep a personal vocabulary list. From the learner's message, pick 0-2 words or short phrases that are worth remembering: useful, not too basic, and actually used by them.${goalLine}

Return JSON only: {"items":[{"word":"base form, lowercase","phonetic":"/ˈwɜːd/","meaning":"中文释义，简短","pos":"n./v./adj./adv./phrase","example":"a natural short sentence using it"}]}
If nothing is worth keeping, return {"items":[]}.`,
        },
        { role: 'user', content: text },
      ])
      const parsed = JSON.parse(raw)
      return (parsed.items || []).filter((i) => i.word && i.meaning).slice(0, 2)
    } catch {
      /* 落到规则 */
    }
  }
  return mockExtract(text)
}

/** 规则版：只挑内置词典里有的词，保证 mock 模式下释义是真的 */
function mockExtract(text) {
  const known = new Set(STOPWORDS)
  const words = text.toLowerCase().match(/[a-z][a-z'-]{2,}/g) || []
  const out = []
  const seen = new Set()

  for (const w of words) {
    if (seen.has(w) || known.has(w)) continue
    const entry = DICT[w]
    if (!entry) continue
    seen.add(w)
    out.push({
      word: w,
      phonetic: entry.p || '',
      meaning: entry.m,
      pos: entry.pos || '',
      example: entry.e || '',
    })
    if (out.length >= 2) break
  }
  return out
}

const STOPWORDS = [
  'the', 'and', 'for', 'you', 'are', 'was', 'were', 'have', 'has', 'had', 'but', 'not', 'this',
  'that', 'with', 'from', 'they', 'them', 'their', 'there', 'here', 'what', 'when', 'where',
  'which', 'who', 'how', 'why', 'can', 'could', 'would', 'should', 'will', 'just', 'very',
  'really', 'about', 'because', 'some', 'any', 'all', 'one', 'two', 'get', 'got', 'make',
  'made', 'know', 'think', 'want', 'like', 'going', 'gonna', 'yeah', 'yes', 'okay', 'well',
  'today', 'yesterday', 'tomorrow', 'time', 'day', 'week', 'good', 'bad', 'much', 'many',
  'more', 'most', 'other', 'into', 'over', 'than', 'then', 'also', 'even', 'back', 'said',
  'say', 'says', 'went', 'come', 'came', 'take', 'took', 'look', 'looks', 'feel', 'felt',
]

/** 内置迷你词典：mock 模式下让单词本有真内容 */
const DICT = {
  interview: { p: '/ˈɪntəvjuː/', m: '面试；访谈', pos: 'n.', e: 'I have an interview on Friday.' },
  deadline: { p: '/ˈdedlaɪn/', m: '截止日期', pos: 'n.', e: 'The deadline is next Monday.' },
  colleague: { p: '/ˈkɒliːɡ/', m: '同事', pos: 'n.', e: 'My colleague helped me with it.' },
  schedule: { p: '/ˈʃedjuːl/', m: '日程；安排', pos: 'n./v.', e: 'My schedule is packed this week.' },
  nervous: { p: '/ˈnɜːvəs/', m: '紧张的', pos: 'adj.', e: 'I was really nervous before it.' },
  exhausted: { p: '/ɪɡˈzɔːstɪd/', m: '筋疲力尽的', pos: 'adj.', e: 'I was exhausted after work.' },
  frustrated: { p: '/frʌˈstreɪtɪd/', m: '沮丧的；受挫的', pos: 'adj.', e: 'I felt frustrated with myself.' },
  apologize: { p: '/əˈpɒlədʒaɪz/', m: '道歉', pos: 'v.', e: 'I should apologize to her.' },
  postpone: { p: '/pəˈspəʊn/', m: '推迟', pos: 'v.', e: 'We had to postpone the meeting.' },
  recommend: { p: '/ˌrekəˈmend/', m: '推荐', pos: 'v.', e: 'Can you recommend a good place?' },
  negotiate: { p: '/nɪˈɡəʊʃieɪt/', m: '谈判；协商', pos: 'v.', e: 'I want to negotiate my salary.' },
  opportunity: { p: '/ˌɒpəˈtjuːnəti/', m: '机会', pos: 'n.', e: 'It is a great opportunity for me.' },
  responsibility: { p: '/rɪˌspɒnsəˈbɪləti/', m: '责任；职责', pos: 'n.', e: 'That is my responsibility now.' },
  confident: { p: '/ˈkɒnfɪdənt/', m: '自信的', pos: 'adj.', e: 'I feel more confident speaking now.' },
  anxious: { p: '/ˈæŋkʃəs/', m: '焦虑的', pos: 'adj.', e: 'I get anxious when I speak English.' },
  awkward: { p: '/ˈɔːkwəd/', m: '尴尬的；别扭的', pos: 'adj.', e: 'It was a bit awkward at first.' },
  awkwardly: { p: '/ˈɔːkwədli/', m: '尴尬地', pos: 'adv.', e: 'He smiled awkwardly.' },
  overwhelmed: { p: '/ˌəʊvəˈwelmd/', m: '不堪重负的', pos: 'adj.', e: 'I felt overwhelmed by the work.' },
  exhausted_alt: { p: '', m: '', pos: '', e: '' },
  commute: { p: '/kəˈmjuːt/', m: '通勤', pos: 'v./n.', e: 'I commute by subway every day.' },
  resign: { p: '/rɪˈzaɪn/', m: '辞职', pos: 'v.', e: 'She resigned last month.' },
  landlord: { p: '/ˈlændlɔːd/', m: '房东', pos: 'n.', e: 'My landlord raised the rent.' },
  appointment: { p: '/əˈpɔɪntmənt/', m: '预约', pos: 'n.', e: 'I have a dentist appointment.' },
  insurance: { p: '/ɪnˈʃʊərəns/', m: '保险', pos: 'n.', e: 'Do you have travel insurance?' },
  itinerary: { p: '/aɪˈtɪnərəri/', m: '行程', pos: 'n.', e: 'Here is our itinerary for the trip.' },
  reservation: { p: '/ˌrezəˈveɪʃn/', m: '预订', pos: 'n.', e: 'I made a reservation for two.' },
  luggage: { p: '/ˈlʌɡɪdʒ/', m: '行李', pos: 'n.', e: 'My luggage is still missing.' },
  refund: { p: '/ˈriːfʌnd/', m: '退款', pos: 'n./v.', e: 'Can I get a refund?' },
  complaint: { p: '/kəmˈpleɪnt/', m: '投诉；抱怨', pos: 'n.', e: 'I want to file a complaint.' },
  promotion: { p: '/prəˈməʊʃn/', m: '晋升', pos: 'n.', e: 'I am hoping for a promotion.' },
  colleague_alt: { p: '', m: '', pos: '', e: '' },
  presentation: { p: '/ˌpreznˈteɪʃn/', m: '演示；汇报', pos: 'n.', e: 'I have to give a presentation.' },
  feedback: { p: '/ˈfiːdbæk/', m: '反馈', pos: 'n.', e: 'Thanks for the honest feedback.' },
  brainstorm: { p: '/ˈbreɪnstɔːm/', m: '头脑风暴', pos: 'v.', e: 'Let us brainstorm some ideas.' },
  hesitate: { p: '/ˈhezɪteɪt/', m: '犹豫', pos: 'v.', e: 'Do not hesitate to ask me.' },
  appreciate: { p: '/əˈpriːʃieɪt/', m: '感激；欣赏', pos: 'v.', e: 'I really appreciate your help.' },
  depression: { p: '/dɪˈpreʃn/', m: '抑郁；沮丧', pos: 'n.', e: 'He went through a hard time.' },
  exhausted2: { p: '', m: '', pos: '', e: '' },
  overwhelmed2: { p: '', m: '', pos: '', e: '' },
  awkward2: { p: '', m: '', pos: '', e: '' },
  enthusiastic: { p: '/ɪnˌθjuːziˈæstɪk/', m: '热情的', pos: 'adj.', e: 'She was very enthusiastic about it.' },
  frustrated2: { p: '', m: '', pos: '', e: '' },
  accomplish: { p: '/əˈkʌmplɪʃ/', m: '完成；实现', pos: 'v.', e: 'I accomplished a lot today.' },
  struggle: { p: '/ˈstrʌɡl/', m: '挣扎；努力', pos: 'v./n.', e: 'I struggle with the pronunciation.' },
  fluency: { p: '/ˈfluːənsi/', m: '流利度', pos: 'n.', e: 'I want to improve my fluency.' },
  pronunciation: { p: '/prəˌnʌnsiˈeɪʃn/', m: '发音', pos: 'n.', e: 'My pronunciation is not great.' },
  vocabulary: { p: '/vəˈkæbjələri/', m: '词汇量', pos: 'n.', e: 'I need to build my vocabulary.' },
  grammar: { p: '/ˈɡræmə/', m: '语法', pos: 'n.', e: 'Grammar is my weak point.' },
  confident2: { p: '', m: '', pos: '', e: '' },
  embarrassed: { p: '/ɪmˈbærəst/', m: '尴尬的；不好意思的', pos: 'adj.', e: 'I was embarrassed to speak up.' },
  determined: { p: '/dɪˈtɜːmɪnd/', m: '坚定的', pos: 'adj.', e: 'I am determined to keep going.' },
  curious: { p: '/ˈkjʊəriəs/', m: '好奇的', pos: 'adj.', e: 'I am curious about your life.' },
  jealous: { p: '/ˈdʒeləs/', m: '嫉妒的', pos: 'adj.', e: 'I am kind of jealous, honestly.' },
  sincerely: { p: '/sɪnˈsɪəli/', m: '真诚地', pos: 'adv.', e: 'I sincerely hope it works out.' },

  // ─────────── 出国旅行 ───────────
  boarding: { p: '/ˈbɔːdɪŋ/', m: '登机', pos: 'n.', e: 'Boarding starts in twenty minutes.' },
  departure: { p: '/dɪˈpɑːtʃə/', m: '出发；离境', pos: 'n.', e: 'The departure time moved to nine.' },
  arrival: { p: '/əˈraɪvl/', m: '到达', pos: 'n.', e: 'Our arrival is at six in the evening.' },
  terminal: { p: '/ˈtɜːmɪnl/', m: '航站楼', pos: 'n.', e: 'Which terminal is the flight from?' },
  customs: { p: '/ˈkʌstəmz/', m: '海关', pos: 'n.', e: 'We went through customs quickly.' },
  immigration: { p: '/ˌɪmɪˈɡreɪʃn/', m: '入境处', pos: 'n.', e: 'The immigration queue was long.' },
  visa: { p: '/ˈviːzə/', m: '签证', pos: 'n.', e: 'Do I need a visa for this country?' },
  aisle: { p: '/aɪl/', m: '过道', pos: 'n.', e: 'I would like an aisle seat, please.' },
  window_seat: { p: '/ˈwɪndəʊ siːt/', m: '靠窗座位', pos: 'n.', e: 'Can I have a window seat?' },
  baggage: { p: '/ˈbæɡɪdʒ/', m: '行李', pos: 'n.', e: 'My baggage did not arrive.' },
  trolley: { p: '/ˈtrɒli/', m: '行李车', pos: 'n.', e: 'Let me grab a trolley for you.' },
  transit: { p: '/ˈtrænzɪt/', m: '转机；中转', pos: 'n.', e: 'I have a three-hour transit in Dubai.' },
  transfer_desk: { p: '/ˈtrænsfɜː desk/', m: '转机柜台', pos: 'n.', e: 'Where is the transfer desk?' },
  accommodation: { p: '/əˌkɒməˈdeɪʃn/', m: '住宿', pos: 'n.', e: 'We need accommodation for two nights.' },
  double_room: { p: '/ˈdʌbl ruːm/', m: '双人房', pos: 'n.', e: 'I booked a double room.' },
  checkout: { p: '/ˈtʃekaʊt/', m: '退房', pos: 'n.', e: 'Checkout is at eleven.' },
  deposit: { p: '/dɪˈpɒzɪt/', m: '押金', pos: 'n.', e: 'They asked for a deposit.' },
  breakfast_included: { p: '/ˈbrekfəst ɪnˈkluːdɪd/', m: '含早餐', pos: 'phrase', e: 'Is breakfast included in the price?' },
  reception: { p: '/rɪˈsepʃn/', m: '前台', pos: 'n.', e: 'Please call reception if you need anything.' },
  lift: { p: '/lɪft/', m: '电梯', pos: 'n.', e: 'The lift is on your left.' },
  towels: { p: '/ˈtaʊəlz/', m: '毛巾', pos: 'n.', e: 'Could I get extra towels?' },
  menu_eng: { p: '/ˈmenjuː/', m: '菜单', pos: 'n.', e: 'Could I see the menu, please?' },
  starter: { p: '/ˈstɑːtə/', m: '前菜', pos: 'n.', e: 'I will start with the soup as a starter.' },
  main_course: { p: '/meɪn kɔːs/', m: '主菜', pos: 'n.', e: 'What is today main course?' },
  dessert: { p: '/dɪˈzɜːt/', m: '甜点', pos: 'n.', e: 'Do you want dessert?' },
  beverage: { p: '/ˈbevərɪdʒ/', m: '饮料', pos: 'n.', e: 'Any beverage for you?' },
  vegetarian: { p: '/ˌvedʒəˈteəriən/', m: '素食的', pos: 'adj.', e: 'Do you have vegetarian options?' },
  allergy: { p: '/ˈælədʒi/', m: '过敏', pos: 'n.', e: 'I have a nut allergy.' },
  spicy: { p: '/ˈspaɪsi/', m: '辣的', pos: 'adj.', e: 'Not too spicy, please.' },
  takeaway: { p: '/ˈteɪkəweɪ/', m: '外带', pos: 'n.', e: 'Is this for here or takeaway?' },
  split_the_bill: { p: '/splɪt ðə bɪl/', m: '分开付账', pos: 'phrase', e: 'Can we split the bill?' },
  subway: { p: '/ˈsʌbweɪ/', m: '地铁', pos: 'n.', e: 'Take the subway line two.' },
  platform: { p: '/ˈplætfɔːm/', m: '站台', pos: 'n.', e: 'The train leaves from platform three.' },
  fare: { p: '/feə/', m: '车费', pos: 'n.', e: 'How much is the fare?' },
  round_trip: { p: '/raʊnd trɪp/', m: '往返', pos: 'n.', e: 'I want a round-trip ticket.' },
  one_way: { p: '/wʌn weɪ/', m: '单程', pos: 'n.', e: 'Just one way, please.' },
  timetable: { p: '/ˈtaɪmteɪbl/', m: '时刻表', pos: 'n.', e: 'Let me check the timetable.' },
  traffic_light: { p: '/ˈtræfɪk laɪt/', m: '红绿灯', pos: 'n.', e: 'Turn right at the traffic light.' },
  intersection: { p: '/ˌɪntəˈsekʃn/', m: '十字路口', pos: 'n.', e: 'Go straight to the intersection.' },
  block: { p: '/blɒk/', m: '街区', pos: 'n.', e: 'It is two blocks away.' },
  landmark: { p: '/ˈlændmɑːk/', m: '地标', pos: 'n.', e: 'The tower is a famous landmark.' },
  souvenir: { p: '/ˌsuːvəˈnɪə/', m: '纪念品', pos: 'n.', e: 'I want to buy a souvenir.' },
  discount: { p: '/ˈdɪskaʊnt/', m: '折扣', pos: 'n.', e: 'Is there any discount?' },
  receipt_travel: { p: '/rɪˈsiːt/', m: '收据', pos: 'n.', e: 'Keep the receipt, please.' },
  exchange_rate: { p: '/ɪksˈtʃeɪndʒ reɪt/', m: '汇率', pos: 'n.', e: 'What is the exchange rate today?' },
  pharmacy: { p: '/ˈfɑːməsi/', m: '药房', pos: 'n.', e: 'Is there a pharmacy nearby?' },
  emergency: { p: '/ɪˈmɜːdʒənsi/', m: '紧急情况', pos: 'n.', e: 'Call this number in an emergency.' },
  embassy: { p: '/ˈembəsi/', m: '大使馆', pos: 'n.', e: 'I need to contact my embassy.' },
  lost: { p: '/lɒst/', m: '迷路的；丢失的', pos: 'adj.', e: 'I think I am lost.' },
  directions: { p: '/dəˈrekʃnz/', m: '方向指引', pos: 'n.', e: 'Could you give me directions?' },

  // ─────────── 职场面试 ───────────
  resume: { p: '/ˈrezjumeɪ/', m: '简历', pos: 'n.', e: 'I updated my resume last week.' },
  candidate: { p: '/ˈkændɪdət/', m: '候选人', pos: 'n.', e: 'You are the strongest candidate.' },
  recruiter: { p: '/rɪˈkruːtə/', m: '招聘人员', pos: 'n.', e: 'The recruiter called me yesterday.' },
  position: { p: '/pəˈzɪʃn/', m: '职位', pos: 'n.', e: 'I am applying for this position.' },
  qualification: { p: '/ˌkwɒlɪfɪˈkeɪʃn/', m: '资历', pos: 'n.', e: 'My qualifications match the role.' },
  background: { p: '/ˈbækɡraʊnd/', m: '背景', pos: 'n.', e: 'Tell me about your background.' },
  strength: { p: '/streŋθ/', m: '优势', pos: 'n.', e: 'My main strength is problem solving.' },
  weakness: { p: '/ˈwiːknəs/', m: '弱点', pos: 'n.', e: 'My weakness is public speaking.' },
  achievement: { p: '/əˈtʃiːvmənt/', m: '成就', pos: 'n.', e: 'That was my biggest achievement.' },
  challenge_work: { p: '/ˈtʃælɪndʒ/', m: '挑战', pos: 'n.', e: 'I enjoy a good challenge.' },
  teamwork: { p: '/ˈtiːmwɜːk/', m: '团队合作', pos: 'n.', e: 'Teamwork is important here.' },
  leadership: { p: '/ˈliːdəʃɪp/', m: '领导力', pos: 'n.', e: 'I developed leadership skills.' },
  initiative: { p: '/ɪˈnɪʃətɪv/', m: '主动性', pos: 'n.', e: 'I took the initiative on that project.' },
  reliable: { p: '/rɪˈlaɪəbl/', m: '可靠的', pos: 'adj.', e: 'I am reliable under pressure.' },
  adaptable: { p: '/əˈdæptəbl/', m: '适应性强的', pos: 'adj.', e: 'I am adaptable to new tools.' },
  motivated: { p: '/ˈməʊtɪveɪtɪd/', m: '有动力的', pos: 'adj.', e: 'I am highly motivated to learn.' },
  detail_oriented: { p: '/ˈdiːteɪl ˈɔːrientɪd/', m: '注重细节的', pos: 'phrase', e: 'I am detail oriented.' },
  deadline_work: { p: '/ˈdedlaɪn/', m: '截止期限', pos: 'n.', e: 'I always meet my deadline.' },
  workload: { p: '/ˈwɜːkləʊd/', m: '工作量', pos: 'n.', e: 'My workload is heavy this month.' },
  overtime: { p: '/ˈəʊvətaɪm/', m: '加班', pos: 'n.', e: 'I worked overtime all week.' },
  probation: { p: '/prəˈbeɪʃn/', m: '试用期', pos: 'n.', e: 'The probation period is three months.' },
  contract: { p: '/ˈkɒntrækt/', m: '合同', pos: 'n.', e: 'I signed the contract today.' },
  benefits: { p: '/ˈbenɪfɪts/', m: '福利', pos: 'n.', e: 'What benefits does the role include?' },
  bonus: { p: '/ˈbəʊnəs/', m: '奖金', pos: 'n.', e: 'The bonus depends on performance.' },
  notice_period: { p: '/ˈnəʊtɪs ˈpɪəriəd/', m: '通知期', pos: 'n.', e: 'My notice period is one month.' },
  resignation: { p: '/ˌrezɪɡˈneɪʃn/', m: '辞职', pos: 'n.', e: 'I handed in my resignation.' },
  reference: { p: '/ˈrefrəns/', m: '推荐人', pos: 'n.', e: 'Can I list you as a reference?' },
  portfolio: { p: '/pɔːtˈfəʊliəʊ/', m: '作品集', pos: 'n.', e: 'Here is my portfolio.' },
  certification: { p: '/ˌsɜːtɪfɪˈkeɪʃn/', m: '证书', pos: 'n.', e: 'I have a certification in data analysis.' },
  proficiency: { p: '/prəˈfɪʃnsi/', m: '熟练程度', pos: 'n.', e: 'What level of English proficiency is needed?' },
  relocate: { p: '/ˌriːləʊˈkeɪt/', m: '搬迁', pos: 'v.', e: 'I am willing to relocate.' },
  onboarding: { p: '/ˈɒnbɔːdɪŋ/', m: '入职培训', pos: 'n.', e: 'Onboarding starts next Monday.' },
  supervisor: { p: '/ˈsuːpəvaɪzə/', m: '主管', pos: 'n.', e: 'My supervisor gave me good feedback.' },
  subordinate: { p: '/səˈbɔːdɪnət/', m: '下属', pos: 'n.', e: 'I manage five subordinates.' },
  department: { p: '/dɪˈpɑːtmənt/', m: '部门', pos: 'n.', e: 'I work in the design department.' },
  promotion_work: { p: '/prəˈməʊʃn/', m: '晋升', pos: 'n.', e: 'I am working towards a promotion.' },
  career: { p: '/kəˈrɪə/', m: '职业', pos: 'n.', e: 'I want to grow my career here.' },
  industry: { p: '/ˈɪndəstri/', m: '行业', pos: 'n.', e: 'I have ten years in this industry.' },

  // ─────────── 同事沟通 ───────────
  agenda: { p: '/əˈdʒendə/', m: '议程', pos: 'n.', e: 'Here is the agenda for today.' },
  minutes: { p: '/ˈmɪnɪts/', m: '会议记录', pos: 'n.', e: 'Could you take the minutes?' },
  attend: { p: '/əˈtend/', m: '参加', pos: 'v.', e: 'I cannot attend the meeting.' },
  reschedule: { p: '/ˌriːˈʃedjuːl/', m: '改期', pos: 'v.', e: 'Can we reschedule to Friday?' },
  follow_up: { p: '/ˈfɒləʊ ʌp/', m: '跟进', pos: 'n./v.', e: 'I will follow up by email.' },
  update: { p: '/ˌʌpˈdeɪt/', m: '更新', pos: 'n./v.', e: 'Here is a quick update.' },
  clarify: { p: '/ˈklærəfaɪ/', m: '澄清', pos: 'v.', e: 'Let me clarify that point.' },
  confirm_meeting: { p: '/kənˈfɜːm/', m: '确认', pos: 'v.', e: 'Can you confirm the time?' },
  attach: { p: '/əˈtætʃ/', m: '附上', pos: 'v.', e: 'I attached the file to this email.' },
  forward: { p: '/ˈfɔːwəd/', m: '转发', pos: 'v.', e: 'I will forward it to you.' },
  reply_all: { p: '/rɪˈplaɪ ɔːl/', m: '回复全部', pos: 'phrase', e: 'Please reply all so everyone sees it.' },
  cc: { p: '/siː siː/', m: '抄送', pos: 'n./v.', e: 'Please cc me on that.' },
  urgent: { p: '/ˈɜːdʒənt/', m: '紧急的', pos: 'adj.', e: 'This is quite urgent.' },
  priority: { p: '/praɪˈɒrəti/', m: '优先事项', pos: 'n.', e: 'What is the top priority?' },
  task: { p: '/tɑːsk/', m: '任务', pos: 'n.', e: 'I finished the task early.' },
  progress: { p: '/ˈprəʊɡres/', m: '进展', pos: 'n.', e: 'Let me share our progress.' },
  blocker: { p: '/ˈblɒkə/', m: '阻碍因素', pos: 'n.', e: 'We have one blocker on this.' },
  align: { p: '/əˈlaɪn/', m: '达成一致', pos: 'v.', e: 'Let us align on the plan.' },
  sync: { p: '/sɪŋk/', m: '同步沟通', pos: 'n./v.', e: 'Let us do a quick sync tomorrow.' },
  deadline_extend: { p: '/ˈdedlaɪn/', m: '延期', pos: 'n.', e: 'Can we extend the deadline?' },
  deliverable: { p: '/dɪˈlɪvərəbl/', m: '交付物', pos: 'n.', e: 'The deliverables are ready.' },
  scope_work: { p: '/skəʊp/', m: '范围', pos: 'n.', e: 'That is out of scope.' },
  stakeholder: { p: '/ˈsteɪkhəʊldə/', m: '利益相关方', pos: 'n.', e: 'The stakeholders approved it.' },
  escalate: { p: '/ˈeskəleɪt/', m: '上报；升级', pos: 'v.', e: 'I need to escalate this issue.' },
  approve: { p: '/əˈpruːv/', m: '批准', pos: 'v.', e: 'My manager approved the request.' },
  feedback_loop: { p: '/ˈfiːdbæk/', m: '反馈', pos: 'n.', e: 'I appreciate the feedback.' },
  budget: { p: '/ˈbʌdʒɪt/', m: '预算', pos: 'n.', e: 'We are over budget.' },
  resource: { p: '/rɪˈzɔːs/', m: '资源', pos: 'n.', e: 'We need more resources.' },
  schedule_meeting: { p: '/ˈʃedjuːl/', m: '安排会议', pos: 'v.', e: 'Let us schedule a meeting.' },
  standup: { p: '/ˈstændʌp/', m: '每日站会', pos: 'n.', e: 'The standup is at nine.' },
  handover: { p: '/ˈhændəʊvə/', m: '交接', pos: 'n.', e: 'Let us plan the handover.' },
  deadline_stress: { p: '/stres/', m: '压力', pos: 'n.', e: 'I am under a lot of stress.' },
  colleague_help: { p: '/ˈkɒliːɡ/', m: '同事', pos: 'n.', e: 'A colleague helped me debug it.' },
  teamwork_office: { p: '/ˈtiːmwɜːk/', m: '协作', pos: 'n.', e: 'Good teamwork made it work.' },
  remote_work: { p: '/rɪˈməʊt wɜːk/', m: '远程办公', pos: 'n.', e: 'I work remote twice a week.' },
  hybrid: { p: '/ˈhaɪbrɪd/', m: '混合办公', pos: 'adj.', e: 'We use a hybrid model.' },

  // ─────────── 雅思口语 / 学术 ───────────
  significant: { p: '/sɪɡˈnɪfɪkənt/', m: '显著的', pos: 'adj.', e: 'There is a significant difference.' },
  considerable: { p: '/kənˈsɪdərəbl/', m: '相当大的', pos: 'adj.', e: 'It took considerable effort.' },
  substantial: { p: '/səbˈstænʃl/', m: '可观的', pos: 'adj.', e: 'That is a substantial amount.' },
  crucial: { p: '/ˈkruːʃl/', m: '至关重要的', pos: 'adj.', e: 'Sleep is crucial for learning.' },
  essential: { p: '/ɪˈsenʃl/', m: '必要的', pos: 'adj.', e: 'Practice is essential.' },
  beneficial: { p: '/ˌbenɪˈfɪʃl/', m: '有益的', pos: 'adj.', e: 'It is beneficial in the long run.' },
  detrimental: { p: '/ˌdetrɪˈmentl/', m: '有害的', pos: 'adj.', e: 'It can be detrimental to health.' },
  inevitable: { p: '/ɪnˈevɪtəbl/', m: '不可避免的', pos: 'adj.', e: 'Change is inevitable.' },
  controversial: { p: '/ˌkɒntrəˈvɜːʃl/', m: '有争议的', pos: 'adj.', e: 'This is a controversial topic.' },
  phenomenon: { p: '/fəˈnɒmɪnən/', m: '现象', pos: 'n.', e: 'It is a common phenomenon.' },
  tendency: { p: '/ˈtendənsi/', m: '趋势', pos: 'n.', e: 'There is a tendency to overwork.' },
  factor: { p: '/ˈfæktə/', m: '因素', pos: 'n.', e: 'Cost is a major factor.' },
  aspect: { p: '/ˈæspekt/', m: '方面', pos: 'n.', e: 'Let us look at another aspect.' },
  perspective: { p: '/pəˈspektɪv/', m: '视角', pos: 'n.', e: 'From my perspective, it helps.' },
  argument: { p: '/ˈɑːɡjumənt/', m: '论点', pos: 'n.', e: 'That is a strong argument.' },
  evidence: { p: '/ˈevɪdəns/', m: '证据', pos: 'n.', e: 'There is little evidence for it.' },
  consequence: { p: '/ˈkɒnsɪkwəns/', m: '后果', pos: 'n.', e: 'It has serious consequences.' },
  solution: { p: '/səˈluːʃn/', m: '解决方案', pos: 'n.', e: 'We need a practical solution.' },
  approach: { p: '/əˈprəʊtʃ/', m: '方法', pos: 'n.', e: 'That approach works well.' },
  moreover: { p: '/mɔːrˈəʊvə/', m: '此外', pos: 'adv.', e: 'Moreover, it saves time.' },
  furthermore: { p: '/ˌfɜːðəˈmɔː/', m: '而且', pos: 'adv.', e: 'Furthermore, the cost is low.' },
  however: { p: '/haʊˈevə/', m: '然而', pos: 'adv.', e: 'However, there are downsides.' },
  therefore: { p: '/ˈðeəfɔː/', m: '因此', pos: 'adv.', e: 'Therefore, I disagree.' },
  nevertheless: { p: '/ˌnevəðəˈles/', m: '尽管如此', pos: 'adv.', e: 'Nevertheless, it is worth trying.' },
  whereas: { p: '/ˌweərˈæz/', m: '而', pos: 'conj.', e: 'Some prefer cities, whereas others do not.' },
  in_contrast: { p: '/ɪn ˈkɒntrɑːst/', m: '相比之下', pos: 'phrase', e: 'In contrast, the rural area is quiet.' },
  on_the_other_hand: { p: '/ɒn ði ˈʌðə hænd/', m: '另一方面', pos: 'phrase', e: 'On the other hand, it is expensive.' },
  to_sum_up: { p: '/tə sʌm ʌp/', m: '总结来说', pos: 'phrase', e: 'To sum up, both have merit.' },
  for_instance: { p: '/fər ˈɪnstəns/', m: '例如', pos: 'phrase', e: 'For instance, many students work part time.' },
  in_terms_of: { p: '/ɪn tɜːmz əv/', m: '就…而言', pos: 'phrase', e: 'In terms of cost, it is cheaper.' },
  as_a_result: { p: '/əz ə rɪˈzʌlt/', m: '结果是', pos: 'phrase', e: 'As a result, traffic improved.' },
  due_to: { p: '/djuː tə/', m: '由于', pos: 'phrase', e: 'Due to rain, the event moved.' },
  despite: { p: '/dɪˈspaɪt/', m: '尽管', pos: 'prep.', e: 'Despite the cost, they bought it.' },
  whereas_contrast: { p: '/ˌweərˈæz/', m: '对比', pos: 'conj.', e: 'He is quiet, whereas she is loud.' },
  advantage: { p: '/ədˈvɑːntɪdʒ/', m: '优点', pos: 'n.', e: 'The main advantage is flexibility.' },
  drawback: { p: '/ˈdrɔːbæk/', m: '缺点', pos: 'n.', e: 'The drawback is the price.' },
  impact: { p: '/ˈɪmpækt/', m: '影响', pos: 'n.', e: 'It has a big impact on health.' },
  trend: { p: '/trend/', m: '趋势', pos: 'n.', e: 'This trend is growing.' },
  statistics: { p: '/stəˈtɪstɪks/', m: '统计数据', pos: 'n.', e: 'The statistics show a rise.' },
  majority: { p: '/məˈdʒɒrəti/', m: '多数', pos: 'n.', e: 'The majority agreed.' },
  minority: { p: '/maɪˈnɒrəti/', m: '少数', pos: 'n.', e: 'A minority disagreed.' },
  proportion: { p: '/prəˈpɔːʃn/', m: '比例', pos: 'n.', e: 'A large proportion of people work late.' },
  average: { p: '/ˈævərɪdʒ/', m: '平均', pos: 'n./adj.', e: 'The average is about five hours.' },
  increase: { p: '/ɪnˈkriːs/', m: '增加', pos: 'v./n.', e: 'Prices increased sharply.' },
  decrease: { p: '/dɪˈkriːs/', m: '减少', pos: 'v./n.', e: 'Demand decreased last year.' },
  fluctuate: { p: '/ˈflʌktʃueɪt/', m: '波动', pos: 'v.', e: 'Numbers fluctuate seasonally.' },
  remain_stable: { p: '/rɪˈmeɪn ˈsteɪbl/', m: '保持稳定', pos: 'phrase', e: 'It remained stable for years.' },
  peak: { p: '/piːk/', m: '峰值', pos: 'n.', e: 'Sales peaked in December.' },
  decline: { p: '/dɪˈklaɪn/', m: '下降', pos: 'v./n.', e: 'Interest is in decline.' },

  // ─────────── 看剧 / 生活口语 ───────────
  awesome: { p: '/ˈɔːsəm/', m: '太棒了', pos: 'adj.', e: 'That sounds awesome.' },
  weird: { p: '/wɪəd/', m: '奇怪的', pos: 'adj.', e: 'That is a bit weird.' },
  hilarious: { p: '/hɪˈleəriəs/', m: '非常好笑的', pos: 'adj.', e: 'That scene was hilarious.' },
  annoying: { p: '/əˈnɔɪɪŋ/', m: '烦人的', pos: 'adj.', e: 'He is so annoying sometimes.' },
  gorgeous: { p: '/ˈɡɔːdʒəs/', m: '美极了', pos: 'adj.', e: 'You look gorgeous today.' },
  exhausted_tv: { p: '/ɪɡˈzɔːstɪd/', m: '累坏了', pos: 'adj.', e: 'I am exhausted, let us stay in.' },
  starving: { p: '/ˈstɑːvɪŋ/', m: '饿死了', pos: 'adj.', e: 'I am starving, let us eat.' },
  hang_out: { p: '/hæŋ aʊt/', m: '一起玩', pos: 'phrase', e: 'Want to hang out later?' },
  figure_out: { p: '/ˈfɪɡər aʊt/', m: '弄明白', pos: 'phrase', e: 'I will figure it out.' },
  give_up: { p: '/ɡɪv ʌp/', m: '放弃', pos: 'phrase', e: 'Do not give up yet.' },
  show_up: { p: '/ʃəʊ ʌp/', m: '出现；到场', pos: 'phrase', e: 'He did not show up.' },
  run_into: { p: '/rʌn ˈɪntuː/', m: '偶遇', pos: 'phrase', e: 'I ran into an old friend.' },
  get_along: { p: '/ɡet əˈlɒŋ/', m: '相处', pos: 'phrase', e: 'We get along well.' },
  make_sense: { p: '/meɪk sens/', m: '说得通', pos: 'phrase', e: 'That makes sense now.' },
  no_big_deal: { p: '/nəʊ bɪɡ diːl/', m: '没什么大不了', pos: 'phrase', e: 'No big deal, really.' },
  kind_of: { p: '/kaɪnd əv/', m: '有点', pos: 'phrase', e: 'I am kind of tired.' },
  sort_of: { p: '/sɔːt əv/', m: '算是', pos: 'phrase', e: 'It is sort of complicated.' },
  by_the_way: { p: '/baɪ ðə weɪ/', m: '顺便说', pos: 'phrase', e: 'By the way, I moved house.' },
  as_far_as_i_know: { p: '/əz fɑːr əz aɪ nəʊ/', m: '据我所知', pos: 'phrase', e: 'As far as I know, it is closed.' },
  to_be_honest: { p: '/tə bi ˈɒnɪst/', m: '说实话', pos: 'phrase', e: 'To be honest, I disagree.' },
  i_mean: { p: '/aɪ miːn/', m: '我是说', pos: 'phrase', e: 'I mean, it is not that bad.' },
  you_know: { p: '/juː nəʊ/', m: '你知道的', pos: 'phrase', e: 'It was, you know, awkward.' },
  actually: { p: '/ˈæktʃuəli/', m: '其实', pos: 'adv.', e: 'Actually, I liked it.' },
  probably: { p: '/ˈprɒbəbli/', m: '大概', pos: 'adv.', e: 'I will probably be late.' },
  definitely: { p: '/ˈdefɪnətli/', m: '肯定', pos: 'adv.', e: 'I will definitely come.' },
  absolutely: { p: '/ˈæbsəluːtli/', m: '绝对', pos: 'adv.', e: 'That is absolutely right.' },
  whatever: { p: '/wɒtˈevə/', m: '随便；无论什么', pos: 'pron.', e: 'Whatever you prefer.' },
  anyway: { p: '/ˈeniweɪ/', m: '反正', pos: 'adv.', e: 'Anyway, let us move on.' },
  guess: { p: '/ɡes/', m: '猜', pos: 'v.', e: 'I guess you are right.' },
  bet: { p: '/bet/', m: '打赌；肯定', pos: 'v.', e: 'I bet it was fun.' },
  figure: { p: '/ˈfɪɡə/', m: '认为；弄清楚', pos: 'v.', e: 'I figure we should try.' },
  wonder: { p: '/ˈwʌndə/', m: '想知道', pos: 'v.', e: 'I wonder what happened.' },
  realize: { p: '/ˈriːəlaɪz/', m: '意识到', pos: 'v.', e: 'I realized I was wrong.' },
  notice: { p: '/ˈnəʊtɪs/', m: '注意到', pos: 'v.', e: 'I noticed you changed your hair.' },
  remind: { p: '/rɪˈmaɪnd/', m: '提醒', pos: 'v.', e: 'Remind me to call her.' },
  complain: { p: '/kəmˈpleɪn/', m: '抱怨', pos: 'v.', e: 'He complains about everything.' },
  apologize_tv: { p: '/əˈpɒlədʒaɪz/', m: '道歉', pos: 'v.', e: 'I should apologize properly.' },
  forgive: { p: '/fəˈɡɪv/', m: '原谅', pos: 'v.', e: 'Please forgive me.' },
  grateful: { p: '/ˈɡreɪtfl/', m: '感激的', pos: 'adj.', e: 'I am grateful for your help.' },
  disappointed: { p: '/ˌdɪsəˈpɔɪntɪd/', m: '失望的', pos: 'adj.', e: 'I was a bit disappointed.' },
  relieved: { p: '/rɪˈliːvd/', m: '松了一口气', pos: 'adj.', e: 'I felt relieved after it.' },
  shocked: { p: '/ʃɒkt/', m: '震惊的', pos: 'adj.', e: 'I was shocked by the news.' },
  proud: { p: '/praʊd/', m: '自豪的', pos: 'adj.', e: 'I am proud of you.' },
  upset: { p: '/ʌpˈset/', m: '难过的', pos: 'adj.', e: 'She seemed upset yesterday.' },
  thrilled: { p: '/θrɪld/', m: '兴奋的', pos: 'adj.', e: 'I am thrilled about the trip.' },
  lonely: { p: '/ˈləʊnli/', m: '孤独的', pos: 'adj.', e: 'It gets lonely sometimes.' },
  stressed: { p: '/strest/', m: '有压力的', pos: 'adj.', e: 'I am really stressed this week.' },
  calm: { p: '/kɑːm/', m: '平静的', pos: 'adj.', e: 'Try to stay calm.' },

  // ─────────── 日常 / 聊天 ───────────
  hobby: { p: '/ˈhɒbi/', m: '爱好', pos: 'n.', e: 'What is your hobby?' },
  weekend_trip: { p: '/ˈwiːkend/', m: '周末', pos: 'n.', e: 'Any plans for the weekend?' },
  neighbor: { p: '/ˈneɪbə/', m: '邻居', pos: 'n.', e: 'My neighbor is friendly.' },
  apartment: { p: '/əˈpɑːtmənt/', m: '公寓', pos: 'n.', e: 'I live in a small apartment.' },
  furniture: { p: '/ˈfɜːnɪtʃə/', m: '家具', pos: 'n.', e: 'We bought new furniture.' },
  rent: { p: '/rent/', m: '租金', pos: 'n./v.', e: 'The rent is quite high.' },
  utility: { p: '/juːˈtɪləti/', m: '水电费', pos: 'n.', e: 'Utilities are included.' },
  lease: { p: '/liːs/', m: '租约', pos: 'n.', e: 'I signed a one-year lease.' },
  roommate: { p: '/ˈruːmmeɪt/', m: '室友', pos: 'n.', e: 'My roommate is very quiet.' },
  commute_long: { p: '/kəˈmjuːt/', m: '通勤', pos: 'v.', e: 'I commute an hour each way.' },
  grocery: { p: '/ˈɡrəʊsəri/', m: '杂货', pos: 'n.', e: 'I need to buy groceries.' },
  recipe: { p: '/ˈresəpi/', m: '食谱', pos: 'n.', e: 'Can you share the recipe?' },
  ingredient: { p: '/ɪnˈɡriːdiənt/', m: '原料', pos: 'n.', e: 'What ingredients do we need?' },
  laundry: { p: '/ˈlɔːndri/', m: '洗衣', pos: 'n.', e: 'I will do the laundry later.' },
  appointment_doctor: { p: '/əˈpɔɪntmənt/', m: '预约', pos: 'n.', e: 'I have a doctor appointment.' },
  symptom: { p: '/ˈsɪmptəm/', m: '症状', pos: 'n.', e: 'What are your symptoms?' },
  prescription: { p: '/prɪˈskrɪpʃn/', m: '处方', pos: 'n.', e: 'The doctor gave me a prescription.' },
  fever: { p: '/ˈfiːvə/', m: '发烧', pos: 'n.', e: 'I have a slight fever.' },
  headache: { p: '/ˈhedeɪk/', m: '头痛', pos: 'n.', e: 'I have a bad headache.' },
  insurance_health: { p: '/ɪnˈʃʊərəns/', m: '保险', pos: 'n.', e: 'Do you have health insurance?' },
  appointment_reschedule: { p: '/ˌriːˈʃedjuːl/', m: '改约', pos: 'v.', e: 'Can I reschedule my appointment?' },
  exercise: { p: '/ˈeksəsaɪz/', m: '锻炼', pos: 'n./v.', e: 'I exercise three times a week.' },
  diet: { p: '/ˈdaɪət/', m: '饮食', pos: 'n.', e: 'My diet is not very healthy.' },
  sleep_well: { p: '/sliːp wel/', m: '睡得好', pos: 'phrase', e: 'Did you sleep well?' },
  relax: { p: '/rɪˈlæks/', m: '放松', pos: 'v.', e: 'I just want to relax tonight.' },
  travel_plan: { p: '/ˈtrævl plæn/', m: '旅行计划', pos: 'n.', e: 'What is your travel plan?' },
  book_a_flight: { p: '/bʊk ə flaɪt/', m: '订机票', pos: 'phrase', e: 'I need to book a flight.' },
  pack: { p: '/pæk/', m: '打包行李', pos: 'v.', e: 'I have not packed yet.' },
  souvenir_shop: { p: '/ˌsuːvəˈnɪə/', m: '纪念品', pos: 'n.', e: 'Let us check the souvenir shop.' },
  weather_forecast: { p: '/ˈweðə ˈfɔːkɑːst/', m: '天气预报', pos: 'n.', e: 'The weather forecast says rain.' },
  sunny: { p: '/ˈsʌni/', m: '晴朗的', pos: 'adj.', e: 'It is sunny today.' },
  humid: { p: '/ˈhjuːmɪd/', m: '潮湿的', pos: 'adj.', e: 'It gets very humid in summer.' },
  freezing: { p: '/ˈfriːzɪŋ/', m: '极冷的', pos: 'adj.', e: 'It is freezing outside.' },
  temperature: { p: '/ˈtemprətʃə/', m: '温度', pos: 'n.', e: 'The temperature dropped a lot.' },
}

// 清理占位键
for (const k of Object.keys(DICT)) {
  if (!DICT[k].m) delete DICT[k]
}
