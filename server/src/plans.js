// 目标专属方案：静态课程骨架。
//
// 为什么是静态数据、不是 LLM 现生成：
//   · 方案要稳定、可预期、零费用（用户在意账号额度，别引不稳定和账单）
//   · 它只是「把已有页面编成一张能走的表」，不需要生成新内容
//
// 设计约束（与产品气质一致，别做成冷冰冰的闯关课程表）：
//   · 口吻是 Nova「我替你排的」，不是系统提示
//   · /plan 只回答「这几个月往哪走」，不做今日打卡（那是 /today 的事）
//   · 所有考试数字都是公开估算，UI 必须标「约」+ 以当年/本省考纲为准
//   · 词只在对话里真用到才算数，所以任务都指向真实页面，不硬塞词表
//
// 数据结构：
//   PLANS[key] = {
//     label, kind: 'exam' | 'conversation', tagline,
//     novaIntro,                       // Nova 一句话开场
//     exam: { facts:[...], note } | null,   // 考试目标才有
//     stages: [{
//       title, weeks, focus, wordGoal,
//       milestones: [],               // 2-3 条里程碑
//       tasks: [{ label, to, module }] // module: vocab|listen|speak|read|output
//     }],
//     specialties: [{ title, desc, to? }]  // 专属模块（考试目标为主）
//     footerNote,                      // 底部一句（复用「词只算真用到」红线）
//   }
//
// module → 页面：
//   vocab   /words /vocab /dictation
//   listen  /listening /shadow
//   speak   /chat /scenario /call
//   read    /letter /cards
//   output  /letter /memory

export const PLAN_VERSION = 1

const WORD_ONLY_NOTE = '这些词只在对话里真用到才算进来，我们不硬背别人的词表。'

export const MODULES = {
  vocab:   { label: '词汇', color: 'var(--accent)' },
  listen:  { label: '听力', color: 'var(--moss)' },
  speak:   { label: '口语', color: 'var(--accent)' },
  read:    { label: '阅读', color: 'var(--moss)' },
  output:  { label: '输出', color: 'var(--accent)' },
}

export const PLANS = {
  // ───────────────── 考试目标 ─────────────────
  cet46: {
    label: '四六级',
    kind: 'exam',
    tagline: '大纲词不用全背，先把常考高频和校园话题拿下。',
    novaIntro: '四六级我替你排了三段，先测一次看看从哪起步，别一上来就啃单词书。',
    exam: {
      facts: [
        { n: '约 4500', t: '四级大纲词量' },
        { n: '约 5500', t: '六级大纲词量' },
        { n: '约 1700', t: '这套方案覆盖的常考高频' },
      ],
      note: '以上为公开资料估算，非官方大纲；题型、时间、词量以当年考试说明为准。',
    },
    stages: [
      {
        title: '基础夯实', weeks: 4, focus: '把高频词和基础语法过一遍', wordGoal: '约 40 词 / 周',
        milestones: ['测一次词汇量，知道自己在哪', '收下前 160 个常考词', '能听懂慢速校园对话大意'],
        tasks: [
          { label: '先测一次词汇量', to: '/vocab', module: 'vocab' },
          { label: '记下这周遇到的词', to: '/words', module: 'vocab' },
          { label: '精听 3 篇校园场景', to: '/listening', module: 'listen' },
          { label: '聊两个校园场景', to: '/scenario', module: 'speak' },
        ],
      },
      {
        title: '专项突破', weeks: 6, focus: '翻译、阅读、听力逐个练', wordGoal: '约 40 词 / 周',
        milestones: ['中国文化类翻译词过一遍', '读得进每周一信', '跟读一段能跟上节奏'],
        tasks: [
          { label: '拼写练到 80% 正确', to: '/dictation', module: 'vocab' },
          { label: '跟读 2 段', to: '/shadow', module: 'listen' },
          { label: '过 10 张表达卡', to: '/cards', module: 'read' },
          { label: '读一封每周一信', to: '/letter', module: 'read' },
        ],
      },
      {
        title: '真题冲刺', weeks: 4, focus: '作文句型、真题节奏、查缺补漏', wordGoal: '复盘为主',
        milestones: ['攒够一套自己的作文句型', '把没记住的词再过一轮', '自由聊一次不卡壳'],
        tasks: [
          { label: '把快到期的词复习掉', to: '/words', module: 'vocab' },
          { label: '自由聊一次', to: '/chat', module: 'speak' },
          { label: '写封回信练输出', to: '/letter', module: 'output' },
        ],
      },
    ],
    specialties: [
      { title: '中国文化翻译', desc: '四六级翻译常考的节气、习俗、地理词，先在对话里用起来。', to: '/scenario' },
      { title: '作文句型', desc: '不用背模板，把你真正说顺的句子收进表达卡。', to: '/cards' },
      { title: '真题节奏', desc: '按周安排，不刷整套;具体真题请自备，这里只管排节奏。' },
    ],
    footerNote: WORD_ONLY_NOTE,
  },

  kaoyan: {
    label: '考研英语',
    kind: 'exam',
    tagline: '5500 不用全背，抓高频词和长难句，顺带把复试口语练上。',
    novaIntro: '考研这段路长一点，我按八周、八周、六周给你排，慢是慢，但走得稳。',
    exam: {
      facts: [
        { n: '约 5500', t: '大纲词量' },
        { n: '约 4200', t: '这套方案覆盖的高频 + 进阶词' },
        { n: '约 22 周', t: '建议备考周期' },
      ],
      note: '以上为公开资料估算；招生单位自定科目与复试要求，以当年招生简章为准。',
    },
    stages: [
      {
        title: '基础', weeks: 8, focus: '核心词 + 长难句基本功', wordGoal: '约 40 词 / 周',
        milestones: ['测一次词汇量', '拆顺 20 个长难句', '听懂学术类慢速段落'],
        tasks: [
          { label: '先测一次词汇量', to: '/vocab', module: 'vocab' },
          { label: '记下这周遇到的词', to: '/words', module: 'vocab' },
          { label: '精听 3 篇', to: '/listening', module: 'listen' },
          { label: '读一封每周一信', to: '/letter', module: 'read' },
        ],
      },
      {
        title: '强化', weeks: 8, focus: '阅读速度、学术表达、观点输出', wordGoal: '约 40 词 / 周',
        milestones: ['表达卡攒到 30 张', '能就一个观点聊三轮', '拼写稳定'],
        tasks: [
          { label: '过 10 张表达卡', to: '/cards', module: 'read' },
          { label: '练一场观点/答辩场景', to: '/scenario', module: 'speak' },
          { label: '拼写练一轮', to: '/dictation', module: 'vocab' },
          { label: '跟读 2 段', to: '/shadow', module: 'listen' },
        ],
      },
      {
        title: '冲刺与复试', weeks: 6, focus: '查缺补漏 + 复试口语', wordGoal: '复盘为主',
        milestones: ['自我介绍说得顺', '模拟问答不慌', '没记住的词收尾'],
        tasks: [
          { label: '模拟面试场景', to: '/scenario', module: 'speak' },
          { label: '打电话练一次即时反应', to: '/call', module: 'speak' },
          { label: '把快到期的词复习掉', to: '/words', module: 'vocab' },
          { label: '看看她记得的', to: '/memory', module: 'output' },
        ],
      },
    ],
    specialties: [
      { title: '长难句拆解', desc: '把读不顺的长句收进表达卡，逐句拆，不靠语法书。', to: '/cards' },
      { title: '复试口语', desc: '自我介绍、研究兴趣、答辩问答，用真实场景练。', to: '/scenario' },
      { title: '学术表达', desc: '会议、汇报、质疑与回应，都是能站着说的那种。', to: '/scenario' },
    ],
    footerNote: WORD_ONLY_NOTE,
  },

  zhuanshengben: {
    label: '专升本',
    kind: 'exam',
    tagline: '常考高频约一千，先把高频和基础词吃透，再谈别的。',
    novaIntro: '专升本没有统一大纲，我按「高频先、基础稳」给你排了三段，够用就好，不贪多。',
    exam: {
      facts: [
        { n: '约 3500', t: '一般要求词量' },
        { n: '约 1000', t: '常考高频词' },
        { n: '约 1600', t: '这套方案覆盖的高频 + 基础词' },
      ],
      note: '专升本无全国统一大纲，各省要求不同；词量、题型以本省当年考试说明为准。',
    },
    stages: [
      {
        title: '基础巩固', weeks: 6, focus: '基础词 + 常用语法', wordGoal: '约 40 词 / 周',
        milestones: ['测一次词汇量', '收下前 200 个基础词', '听懂日常慢速对话'],
        tasks: [
          { label: '先测一次词汇量', to: '/vocab', module: 'vocab' },
          { label: '记下这周遇到的词', to: '/words', module: 'vocab' },
          { label: '精听 3 篇', to: '/listening', module: 'listen' },
          { label: '聊两个基础场景', to: '/scenario', module: 'speak' },
        ],
      },
      {
        title: '强化', weeks: 6, focus: '语法专项 + 阅读', wordGoal: '约 40 词 / 周',
        milestones: ['拼写正确率上 80%', '读得进每周一信', '跟读能跟上'],
        tasks: [
          { label: '拼写练到 80% 正确', to: '/dictation', module: 'vocab' },
          { label: '跟读 2 段', to: '/shadow', module: 'listen' },
          { label: '过 10 张表达卡', to: '/cards', module: 'read' },
          { label: '读一封每周一信', to: '/letter', module: 'read' },
        ],
      },
      {
        title: '冲刺', weeks: 4, focus: '本省真题节奏 + 查缺补漏', wordGoal: '复盘为主',
        milestones: ['没记住的词再过一轮', '自由聊一次不卡壳', '写得出一段完整回信'],
        tasks: [
          { label: '把快到期的词复习掉', to: '/words', module: 'vocab' },
          { label: '自由聊一次', to: '/chat', module: 'speak' },
          { label: '写封回信练输出', to: '/letter', module: 'output' },
        ],
      },
    ],
    specialties: [
      { title: '语法专项', desc: '时态、从句、非谓语，用你真说过的句子来讲，不空讲规则。', to: '/cards' },
      { title: '各省真题', desc: '各省考纲不同，真题自备；这里只帮你排好复习节奏。' },
      { title: '基础面试', desc: '自我介绍、校园经历，先能开口再说漂亮。', to: '/scenario' },
    ],
    footerNote: WORD_ONLY_NOTE,
  },

  // ───────────────── 对话目标（不叫阶段，叫场景路线） ─────────────────
  travel: {
    label: '出国旅游',
    kind: 'conversation',
    tagline: '按出门的顺序练：行前、落地、应急，用的都是真会碰上的话。',
    novaIntro: '出门在外最怕卡在一句话上，我按你真正会走的顺序给你排好了。',
    exam: null,
    stages: [
      {
        title: '行前', weeks: 2, focus: '订票、订房、值机', wordGoal: '把行前词先过一遍',
        milestones: ['报得出预订信息', '问得清价格和时间', '订房对话不卡壳'],
        tasks: [
          { label: '练订房 / 值机场景', to: '/scenario', module: 'speak' },
          { label: '记下这周遇到的词', to: '/words', module: 'vocab' },
          { label: '精听 2 篇出行对话', to: '/listening', module: 'listen' },
        ],
      },
      {
        title: '落地', weeks: 3, focus: '机场、问路、点餐、购物', wordGoal: '边用边收词',
        milestones: ['问路能听懂也能答', '点一道菜说清忌口', '逛景点问得清票价'],
        tasks: [
          { label: '练问路 / 点餐场景', to: '/scenario', module: 'speak' },
          { label: '跟读 2 段', to: '/shadow', module: 'listen' },
          { label: '过 10 张表达卡', to: '/cards', module: 'read' },
        ],
      },
      {
        title: '应急', weeks: 2, focus: '改签、丢行李、就医、求助', wordGoal: '复盘为主',
        milestones: ['航班出问题能说清', '丢了东西会描述', '身体不适讲得明'],
        tasks: [
          { label: '练改签 / 求助场景', to: '/scenario', module: 'speak' },
          { label: '打电话练一次', to: '/call', module: 'speak' },
          { label: '自由聊一次', to: '/chat', module: 'speak' },
        ],
      },
    ],
    specialties: [
      { title: '随身短句', desc: '把最常用的几句收进表达卡，落地前过一遍。', to: '/cards' },
      { title: '应急一句话', desc: '改签、丢行李、看医生，先备好开口那句。', to: '/scenario' },
    ],
    footerNote: WORD_ONLY_NOTE,
  },

  work: {
    label: '职场沟通',
    kind: 'conversation',
    tagline: '从敢开口，到会上能说，再到谈得成。',
    novaIntro: '工作里最难的从来不是单词，是那句敢不敢说出口。我陪你一段段来。',
    exam: null,
    stages: [
      {
        title: '敢开口', weeks: 2, focus: '自介、寒暄、电话', wordGoal: '把开场句练顺',
        milestones: ['三十秒介绍自己', '接得住一通电话', '寒暄不冷场'],
        tasks: [
          { label: '练自介 / 寒暄场景', to: '/scenario', module: 'speak' },
          { label: '打电话练一次', to: '/call', module: 'speak' },
          { label: '记下这周遇到的词', to: '/words', module: 'vocab' },
        ],
      },
      {
        title: '会上能说', weeks: 3, focus: '汇报、答疑、争取时间', wordGoal: '边用边收词',
        milestones: ['汇报讲得清进展', '被追问不慌', '能礼貌争取'],
        tasks: [
          { label: '练汇报 / 答疑场景', to: '/scenario', module: 'speak' },
          { label: '精听 3 篇', to: '/listening', module: 'listen' },
          { label: '过 10 张表达卡', to: '/cards', module: 'read' },
        ],
      },
      {
        title: '谈得成', weeks: 3, focus: '薪资、绩效、反馈', wordGoal: '复盘为主',
        milestones: ['谈薪酬不撕破脸', '给反馈说得出口', '写一封像样的跟进信'],
        tasks: [
          { label: '练薪资 / 绩效场景', to: '/scenario', module: 'speak' },
          { label: '写封回信练输出', to: '/letter', module: 'output' },
          { label: '自由聊一次', to: '/chat', module: 'speak' },
        ],
      },
    ],
    specialties: [
      { title: '邮件与跟进', desc: '把说顺的句子变成写得出的信。', to: '/letter' },
      { title: '会议表达卡', desc: '汇报、同意、补充、异议，攒成自己的一套。', to: '/cards' },
    ],
    footerNote: WORD_ONLY_NOTE,
  },

  daily: {
    label: '日常交流',
    kind: 'conversation',
    tagline: '从搭上话，到聊得深，再到像本地人那样自然。',
    novaIntro: '聊天嘛，不用急。我们先从一句「周末过得怎么样」开始。',
    exam: null,
    stages: [
      {
        title: '搭上话', weeks: 2, focus: '天气、邀约、小聊聊', wordGoal: '把开场句练顺',
        milestones: ['天气聊得下去', '约得出一次见面', '能反问对方一句'],
        tasks: [
          { label: '练天气 / 邀约场景', to: '/scenario', module: 'speak' },
          { label: '记下这周遇到的词', to: '/words', module: 'vocab' },
          { label: '精听 2 篇日常对话', to: '/listening', module: 'listen' },
        ],
      },
      {
        title: '聊得深', weeks: 3, focus: '观点、道歉、抱怨、求助', wordGoal: '边用边收词',
        milestones: ['说得出不同看法', '道歉不别扭', '投诉讲得清'],
        tasks: [
          { label: '练观点 / 道歉场景', to: '/scenario', module: 'speak' },
          { label: '跟读 2 段', to: '/shadow', module: 'listen' },
          { label: '过 10 张表达卡', to: '/cards', module: 'read' },
        ],
      },
      {
        title: '像本地人', weeks: 3, focus: '每周一信、看剧、自然收尾', wordGoal: '复盘为主',
        milestones: ['读得进一封长信', '自然结束一段对话', '写得回一封信'],
        tasks: [
          { label: '读一封每周一信', to: '/letter', module: 'read' },
          { label: '自由聊一次', to: '/chat', module: 'speak' },
          { label: '写封回信练输出', to: '/letter', module: 'output' },
        ],
      },
    ],
    specialties: [
      { title: '每周一信', desc: '她写给你的一封信，是最好读的真实英文。', to: '/letter' },
      { title: '自然收尾', desc: '怎么不尴尬地结束一段话，比开场更难。', to: '/chat' },
    ],
    footerNote: WORD_ONLY_NOTE,
  },
}

/** 取某目标的方案；未知目标返回 null */
export function planOf(goalKey) {
  return PLANS[goalKey] || null
}
