// 端到端冒烟测试：注册 → 开场 → 三轮对话(SSE) → 结束复盘 → 卡片复习 → 记忆管理
const BASE = process.env.BASE || 'http://127.0.0.1:8787'

const log = (...a) => console.log(...a)
let token = ''

async function j(path, opts = {}) {
  const res = await fetch(BASE + path, {
    ...opts,
    headers: {
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.headers || {}),
    },
  })
  const text = await res.text()
  let data
  try {
    data = JSON.parse(text)
  } catch {
    data = text
  }
  if (!res.ok) throw new Error(`${path} → ${res.status} ${JSON.stringify(data).slice(0, 200)}`)
  return data
}

async function chatSSE(sessionId, text) {
  const res = await fetch(BASE + '/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ sessionId, text }),
  })
  if (!res.ok) throw new Error('chat ' + res.status + ' ' + (await res.text()))
  const reader = res.body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  const events = []
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    const parts = buf.split('\n\n')
    buf = parts.pop() || ''
    for (const p of parts) {
      const line = p.trim()
      if (!line.startsWith('data:')) continue
      events.push(JSON.parse(line.slice(5).trim()))
    }
  }
  const full = events.filter((e) => e.type === 'delta').map((e) => e.text).join('')
  const corr = events.find((e) => e.type === 'correction')?.correction || null
  const rel = events.find((e) => e.type === 'relation')?.relation || null
  const words = events.find((e) => e.type === 'words')?.words || []
  return { full, corr, rel, words, list: events, events: events.length }
}

;(async () => {
  const email = `smoke${Date.now()}@test.io`

  let r = await j('/api/auth/register', { method: 'POST', body: JSON.stringify({ email, password: 'secret123' }) })
  token = r.token
  log('✓ 注册', email, '→', r.user.id)

  r = await j('/api/me')
  log('✓ me  等级:', r.relation.level.name, '| 卡片:', JSON.stringify(r.cards), '| 角色:', r.companion.name)

  r = await j('/api/profile', {
    method: 'PUT',
    body: JSON.stringify({ user_name: 'Kevin', goals: '职场面试', level: 'intermediate', likes: '电影, 猫', weak_points: '时态' }),
  })
  log('✓ 画像保存:', r.profile.user_name, r.profile.goals)

  const sess = await j('/api/session/start', { method: 'POST' })
  log('✓ 开场:', JSON.stringify(sess.opening))
  log('  话题:', sess.topics.map((t) => t.label).join(' / '))

  const turns = [
    'Hi. I am agree with you, yesterday I have an interview and I was very nervous.',
    'The job is about data analyse. I thinked I did not good because my english speak is slow.',
    'But the manager is friendly. She asked me about my travel plan next month.',
  ]
  for (const t of turns) {
    const res = await chatSSE(sess.sessionId, t)
    log(`✓ 轮次回复(${res.full.length}字):`, JSON.stringify(res.full.slice(0, 90)))
    if (res.corr) log('   纠错:', res.corr.original, '→', res.corr.better, '|', res.corr.why)
    if (res.rel) log('   关系: Lv', res.rel.level.level, res.rel.level.name, 'xp=', res.rel.xp, 'streak=', res.rel.streak, res.rel.leveledUp ? '(升级!)' : '')
  }

  const end = await j('/api/session/end', { method: 'POST', body: JSON.stringify({ sessionId: sess.sessionId }) })
  log('✓ 复盘摘要:', JSON.stringify(end.summary))
  log('  记住:', end.episodes.length, '条 →', end.episodes.map((e) => e.event).join(' | '))
  log('  卡片:', end.cards.length, '张')

  const mem = await j('/api/memory')
  log('✓ 记忆列表:', mem.episodes.length, '条')

  const cards = await j('/api/cards')
  log('✓ 卡片:', JSON.stringify(cards.stats))
  if (cards.due.length) {
    const rev = await j('/api/cards/review', { method: 'POST', body: JSON.stringify({ cardId: cards.due[0].id, grade: 5 }) })
    log('✓ 复习一张 → 下次到期 in', rev.card.interval_days, '天 | 剩余到期', rev.stats.due)
  }

  // 第二次开场应该带上记忆追问
  const sess2 = await j('/api/session/start', { method: 'POST' })
  log('✓ 二次开场(记忆追问):', JSON.stringify(sess2.opening))

  // ── 单词本 ──
  const w = await j('/api/words')
  log('✓ 单词本:', JSON.stringify(w.stats))
  if (w.all.length) {
    log('  词:', w.all.slice(0, 4).map((x) => `${x.word}(${x.meaning})`).join(' | '))
    const rw = await j('/api/words/review', { method: 'POST', body: JSON.stringify({ wordId: w.due[0]?.id || w.all[0].id, grade: 5 }) })
    log('✓ 复习一个词 → 下次 in', rw.word.interval_days, '天 | 剩余到期', rw.stats.due)
  }

  // ── 拼写听写 ──
  const dict = await j('/api/words/dictation?size=5')
  log('✓ 听写题:', dict.items.length, '题')
  if (dict.items.length) {
    const q = dict.items[0]
    const bad = await j('/api/words/dictation', { method: 'POST', body: JSON.stringify({ wordId: q.id, attempt: 'zzzz' }) })
    log('  故意拼错 →', bad.ok ? '竟然对了?!' : bad.close ? '接近' : '判错', '| 答案:', bad.word)
    const good = await j('/api/words/dictation', { method: 'POST', body: JSON.stringify({ wordId: q.id, attempt: bad.word }) })
    log('✓ 拼对 →', good.ok ? '通过' : '失败')
  }

  // ── 跟读 ──
  const sh = await j('/api/shadow')
  log('✓ 跟读句:', sh.sentences.length, '句 →', sh.sentences[0])
  const shRes = await j('/api/shadow', { method: 'POST', body: JSON.stringify({ target: sh.sentences[0], heard: sh.sentences[0] }) })
  log('✓ 跟读评分(原样复述):', shRes.score, '分')
  const shRes2 = await j('/api/shadow', { method: 'POST', body: JSON.stringify({ target: sh.sentences[0], heard: 'something totally different' }) })
  log('✓ 跟读评分(完全无关):', shRes2.score, '分')

  // ── 学习统计 ──
  const st = await j('/api/stats')
  log('✓ 统计: 今日', JSON.stringify(st.today), '| 14天有数据', st.days.filter((d) => d.turns).length, '天')

  // ── 场景练习 ──
  const scs = await j('/api/scenarios')
  log('✓ 场景数:', scs.length, '→', scs.map((s) => s.title).join(' / '))
  const cafe = scs.find((s) => s.id === 'cafe')
  const scSess = await j('/api/session/start', { method: 'POST', body: JSON.stringify({ scenarioId: 'cafe' }) })
  log('✓ 场景开场:', JSON.stringify(scSess.opening), '| 目标', scSess.scenario.goals.length, '个')
  for (const line of ['Can I get a medium latte, please?', 'For here, thanks. And could I also add a croissant?']) {
    const ev = await chatSSE(scSess.sessionId, line)
    log('  她说:', ev.full)
    if (ev.corr) log('  ⚠ 场景里不该出现纠错！', ev.corr.original)
  }
  const scEnd = await j('/api/session/end', { method: 'POST', body: JSON.stringify({ sessionId: scSess.sessionId }) })
  log('✓ 场景复盘:', scEnd.scenario?.title, '命中', scEnd.scenario?.hitCount, '/', scEnd.scenario?.goals.length)
  for (const g of scEnd.scenario?.goals || []) log(`  [${g.hit ? '✓' : ' '}] ${g.text}`)
  if (scEnd.scenario?.vocab?.length) log('  场景词:', scEnd.scenario.vocab.map((v) => `${v.word}(${v.meaning})`).join(', '))

  // ── 每周成长信 ──
  const cur = await j('/api/letters/current')
  log('✓ 成长信 week:', cur.week, '| 段落', cur.letter.body.split(/\n{2,}/).length)
  log('  ' + cur.letter.body.split(/\n{2,}/)[0].slice(0, 110))
  const re = await j('/api/letters/regenerate', { method: 'POST' })
  log('✓ 重写:', re.letter.body.split(/\n{2,}/)[0].slice(0, 70) === cur.letter.body.split(/\n{2,}/)[0].slice(0, 70) ? '内容相同（可能无数据）' : '内容已变')
  const hist = await j('/api/letters')
  log('✓ 历史信件:', hist.letters.length, '封')

  // TTS
  const ttsRes = await fetch(BASE + '/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'Right — that is the interesting bit. What happened next?', voice: 'en-GB-SoniaNeural' }),
  })
  if (ttsRes.ok) {
    const buf = Buffer.from(await ttsRes.arrayBuffer())
    log('✓ TTS 合成:', buf.length, 'bytes', buf.subarray(0, 3).toString('latin1') === 'ID3' || buf[0] === 0xff ? '(mp3)' : '')
  } else {
    log('✗ TTS:', ttsRes.status, await ttsRes.text())
  }

  log('\n全部通过')
})().catch((e) => {
  console.error('✗ 失败:', e.message)
  process.exit(1)
})
