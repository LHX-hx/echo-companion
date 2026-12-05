// 听力材料：内容是「真实语速的短句 + 逐句听写」。
//
// 设计取舍：不做「播客播放器」。播客的问题是——你会一直听，但一句也没真听懂。
// 这里每条材料都很短（20-60 秒），配三种练法：
//   1. 盲听：不听文字，先猜大意
//   2. 精听：逐句听写，对答案
//   3. 复述：用自己的话说一遍
//
// 素材来源：内置一批四六级/雅思常考场景句 + 可由用户自己加。
// 如果接了真模型，可以按用户水平动态生成。

export const CLIPS = [
  {
    id: 'cafe-order',
    title: 'Ordering at a busy cafe',
    title_zh: '在忙碌的咖啡馆点单',
    source: 'daily life',
    level: 1,
    accent: 'en-US',
    duration_sec: 24,
    tags: 'daily,cafe,beginner',
    note: '日常场景，语速偏慢',
    transcript: [
      'Hi, good morning. What can I get for you today?',
      'Could I have a medium latte, please?',
      'Sure. Would you like that hot or iced?',
      'Hot, please. And could I add a blueberry muffin?',
      'Of course. Is that for here or to go?',
      'For here, thanks. How much is that?',
      'That comes to nine fifty.',
    ],
  },
  {
    id: 'job-interview',
    title: 'A job interview opening',
    title_zh: '面试开场那几句',
    source: 'work',
    level: 2,
    accent: 'en-US',
    duration_sec: 28,
    tags: 'work,interview,intermediate',
    note: '职场高频句，注意连读',
    transcript: [
      'Thanks for coming in today. Please, have a seat.',
      'So, tell me a little about yourself.',
      'I have been working as a product designer for about four years.',
      'And what made you apply for this role?',
      'I have been following your team for a while, and the work really interests me.',
      'Good. What would you say is your biggest weakness?',
    ],
  },
  {
    id: 'lost-luggage',
    title: 'Reporting lost luggage',
    title_zh: '行李丢了怎么跟机场说',
    source: 'travel',
    level: 2,
    accent: 'en-GB',
    duration_sec: 26,
    tags: 'travel,airport,intermediate',
    note: '英音，机场高频场景',
    transcript: [
      'Good evening. How can I help you?',
      'My suitcase did not come out on the belt.',
      'I see. Do you have your baggage claim tag?',
      'Yes, here it is.',
      'Thank you. We will trace it and deliver it to your hotel.',
      'How long will that take?',
      'Usually within twenty four hours.',
    ],
  },
  {
    id: 'doctor-visit',
    title: 'At the doctor',
    title_zh: '看医生怎么说症状',
    source: 'health',
    level: 2,
    accent: 'en-US',
    duration_sec: 25,
    tags: 'health,doctor,intermediate',
    note: '描述症状的固定说法',
    transcript: [
      'So, what seems to be the problem?',
      'I have had a sore throat for about four days.',
      'Any fever or cough?',
      'A slight fever, but no cough.',
      'Are you taking anything for it?',
      'Just some lozenges.',
    ],
  },
  {
    id: 'small-talk',
    title: 'Office small talk',
    title_zh: '茶水间闲聊',
    source: 'work',
    level: 1,
    accent: 'en-US',
    duration_sec: 20,
    tags: 'work,smalltalk,beginner',
    note: '最容易听懂，也最常用',
    transcript: [
      'Hey, how was your weekend?',
      'Pretty good, actually. I finally went hiking.',
      'Nice. Where did you go?',
      'Up north, about two hours away.',
      'That sounds lovely. I mostly just stayed in.',
    ],
  },
  {
    id: 'rent-viewing',
    title: 'Viewing a flat',
    title_zh: '看房时会问什么',
    source: 'housing',
    level: 2,
    accent: 'en-GB',
    duration_sec: 27,
    tags: 'housing,rent,intermediate',
    note: '英音，押金/租期这些词',
    transcript: [
      'So this is the living room. Any questions so far?',
      'How much is the rent, and how much is the deposit?',
      'Eighteen hundred a month, and the deposit is the same.',
      'Is it furnished?',
      'Partially. There is a bed and a sofa.',
      'And when would it be available?',
      'From the first of next month.',
    ],
  },
  {
    id: 'phone-call',
    title: 'A work phone call',
    title_zh: '接个工作电话',
    source: 'work',
    level: 3,
    accent: 'en-US',
    duration_sec: 22,
    tags: 'work,phone,advanced',
    note: '语速快，有吞音',
    transcript: [
      'Hi, is this Kevin?',
      'Speaking. Sorry, who is this?',
      'It is Sarah from the design team. Do you have a minute?',
      'Yeah, go ahead.',
      'We need to push the deadline back by a week.',
      'Okay, that works for me.',
    ],
  },
  {
    id: 'news-brief',
    title: 'A short news brief',
    title_zh: '一分钟新闻',
    source: 'news',
    level: 3,
    accent: 'en-GB',
    duration_sec: 30,
    tags: 'news,advanced',
    note: '新闻腔，信息密度高',
    transcript: [
      'The city council has approved a new plan to expand public transport.',
      'Under the plan, three new tram lines will be built over the next five years.',
      'Officials say the project will reduce traffic in the city centre by nearly a third.',
      'Construction is expected to begin early next year.',
    ],
  },
  {
    id: 'hotel-checkin',
    title: 'Checking into a hotel',
    title_zh: '酒店办理入住',
    source: 'travel',
    level: 1,
    accent: 'en-US',
    duration_sec: 26,
    tags: 'travel,hotel,beginner',
    note: '前台对话，语速正常',
    transcript: [
      'Good evening. Do you have a reservation with us?',
      'Yes, it should be under Chen, for two nights.',
      'Let me check. Yes, a double room, checking out on Sunday.',
      'That is right. Is breakfast included?',
      'It is, from seven to ten in the dining room.',
      'Great. And could I get the Wi-Fi password?',
      'Of course. It is on the card in your room.',
    ],
  },
  {
    id: 'restaurant-order',
    title: 'Ordering dinner',
    title_zh: '餐厅点晚餐',
    source: 'travel',
    level: 2,
    accent: 'en-GB',
    duration_sec: 28,
    tags: 'travel,restaurant,food',
    note: '含饮食禁忌表达',
    transcript: [
      'Are you ready to order, or would you like a minute?',
      'I think we are ready. I will start with the soup.',
      'Good choice. And for your main course?',
      'The pasta, please. Just one thing, I am allergic to nuts.',
      'Thanks for telling me, I will let the kitchen know.',
      'Also, could we get the bill together at the end?',
      'Of course, no problem at all.',
    ],
  },
  {
    id: 'asking-directions',
    title: 'Asking for directions',
    title_zh: '问路',
    source: 'travel',
    level: 1,
    accent: 'en-GB',
    duration_sec: 24,
    tags: 'travel,directions,beginner',
    note: '方向词密集，适合精听',
    transcript: [
      'Sorry, are you lost? You look like you are looking for something.',
      'Yes, I am trying to find the train station.',
      'Right, go straight along this road for about five minutes.',
      'Then turn left at the second traffic light.',
      'Is it far on foot?',
      'Not really, maybe ten minutes in total.',
      'Thanks a lot, that is really helpful.',
    ],
  },
  {
    id: 'shopping-clothes',
    title: 'Trying on clothes',
    title_zh: '试衣服',
    source: 'daily life',
    level: 1,
    accent: 'en-US',
    duration_sec: 25,
    tags: 'daily,shopping,beginner',
    note: '含尺码、退换货表达',
    transcript: [
      'Hi there, do you have this in a medium?',
      'Let me have a look. Yes, here you are, the fitting room is just there.',
      'Thanks. How much is it?',
      'It is thirty-nine ninety, and it is twenty percent off today.',
      'Nice. What is your return policy if it does not fit?',
      'You can bring it back within thirty days with the receipt.',
    ],
  },
  {
    id: 'meeting-update',
    title: 'A weekly team meeting',
    title_zh: '周会上汇报进度',
    source: 'work',
    level: 2,
    accent: 'en-US',
    duration_sec: 32,
    tags: 'work,meeting,intermediate',
    note: '职场常用，含阻碍和下一步',
    transcript: [
      'Let us get started. Can you give us a quick update on your side?',
      'Sure. We finished the design review on Monday.',
      'One blocker is that we are still waiting for the data from marketing.',
      'When do you expect that to arrive?',
      'Hopefully by Wednesday. If not, we may need to extend the deadline.',
      'Understood. Let us flag it to them today.',
      'I will follow up by email this afternoon.',
    ],
  },
  {
    id: 'work-phone-call',
    title: 'A call about a project',
    title_zh: '工作电话沟通',
    source: 'work',
    level: 2,
    accent: 'en-GB',
    duration_sec: 28,
    tags: 'work,phone,intermediate',
    note: '含确认和跟进表达',
    transcript: [
      'Hi, this is Alex from the design team. Is now a good time?',
      'Speaking. Yes, go ahead.',
      'I wanted to check whether the files went out to the client.',
      'Let me confirm. You mean the final versions from Tuesday?',
      'That is right.',
      'Yes, they were sent yesterday afternoon.',
      'Perfect. I will update the tracker and let you know if anything comes back.',
    ],
  },
  {
    id: 'salary-negotiation',
    title: 'Talking about salary',
    title_zh: '谈薪资',
    source: 'work',
    level: 3,
    accent: 'en-US',
    duration_sec: 33,
    tags: 'work,interview,advanced',
    note: '语速快，句式复杂',
    transcript: [
      'So, about compensation, what number did you have in mind?',
      'Based on my experience, I was hoping for something in the mid-range for this role.',
      'I see. That is slightly above our starting band.',
      'Could you walk me through how the bonus structure works?',
      'It is performance based, usually ten to twenty percent of the base.',
      'Is there flexibility on the base if the bonus is capped?',
      'Let me discuss with my manager and come back to you tomorrow.',
    ],
  },
  {
    id: 'presentation-qa',
    title: 'Questions after a presentation',
    title_zh: '汇报后的提问',
    source: 'work',
    level: 3,
    accent: 'en-GB',
    duration_sec: 34,
    tags: 'work,presentation,advanced',
    note: '含承认不确定和高阶表达',
    transcript: [
      'Thanks for the talk. I have a question about the numbers you showed.',
      'Sure, go ahead.',
      'Where does the twenty percent figure come from?',
      'It comes from last quarter, comparing two similar regions.',
      'Was that adjusted for seasonality?',
      'I do not have that data at hand, but I can check and send it over.',
      'That would be great. Also, the key point I want to stress is that this is still early.',
    ],
  },
  {
    id: 'making-friends',
    title: 'Meeting a new neighbour',
    title_zh: '认识新邻居',
    source: 'daily life',
    level: 1,
    accent: 'en-US',
    duration_sec: 27,
    tags: 'daily,social,beginner',
    note: '寒暄类，适合盲听',
    transcript: [
      'Hi! I think we are neighbours. I just moved into 3B.',
      'Oh, welcome. I am in 2A. How is the move going?',
      'Slowly. There are still boxes everywhere.',
      'I know that feeling. Do you need any help?',
      'That is really kind. Maybe later this week.',
      'Just knock on the door. We should grab a coffee sometime.',
    ],
  },
  {
    id: 'making-plans',
    title: 'Making weekend plans',
    title_zh: '约周末安排',
    source: 'daily life',
    level: 1,
    accent: 'en-US',
    duration_sec: 24,
    tags: 'daily,plans,beginner',
    note: '短句多，语速慢',
    transcript: [
      'Hey, are we still doing something this weekend?',
      'I was thinking Saturday afternoon. How about you?',
      'Saturday works. What did you have in mind?',
      'Maybe the market and then coffee?',
      'Sounds good. Shall we meet at two at the entrance?',
      'Perfect, see you then.',
    ],
  },
  {
    id: 'apologizing',
    title: 'Apologising for being late',
    title_zh: '为迟到道歉',
    source: 'daily life',
    level: 2,
    accent: 'en-GB',
    duration_sec: 29,
    tags: 'daily,social,intermediate',
    note: '含解释但不辩解的分寸',
    transcript: [
      'You are forty minutes late. I was about to leave.',
      'I am really sorry. The trains were cancelled and I could not get a signal.',
      'You could have messaged me.',
      'I know, and that is not an excuse. I should have tried harder.',
      'Well, you are here now.',
      'Let me get the coffee, and I will make it up to you properly.',
    ],
  },
  {
    id: 'complaining-service',
    title: 'Making a complaint',
    title_zh: '投诉服务问题',
    source: 'daily life',
    level: 2,
    accent: 'en-US',
    duration_sec: 30,
    tags: 'daily,complaint,intermediate',
    note: '礼貌但不退让的语气',
    transcript: [
      'Thank you for calling. What seems to be the issue?',
      'The problem is that my order arrived damaged.',
      'I am sorry to hear that. Do you have the order number?',
      'Yes, it is on the receipt. What I would like is a replacement.',
      'I can arrange that. Would a refund be easier?',
      'I understand, but I still need the item by Friday.',
      'Let me see what I can do to get it out today.',
    ],
  },
  {
    id: 'pharmacy-visit',
    title: 'At the pharmacy',
    title_zh: '药房买药',
    source: 'daily life',
    level: 2,
    accent: 'en-GB',
    duration_sec: 27,
    tags: 'health,pharmacy,intermediate',
    note: '症状和用法用量表达',
    transcript: [
      'Hi, how can I help you today?',
      'I have had a sore throat and a cough for three days.',
      'Any allergies to medication?',
      'No allergies that I know of.',
      'This should help. Take one tablet twice a day after food.',
      'How long should I take it for?',
      'Five days. If it has not improved by then, see a doctor.',
    ],
  },
  {
    id: 'phone-appointment',
    title: 'Booking an appointment by phone',
    title_zh: '电话预约',
    source: 'daily life',
    level: 2,
    accent: 'en-GB',
    duration_sec: 26,
    tags: 'health,phone,intermediate',
    note: '含信息确认',
    transcript: [
      'Good morning, City Clinic. How can I help?',
      'I would like to book an appointment for a check-up.',
      'Of course. Are you registered with us?',
      'Yes, my name is Chen, date of birth the third of May.',
      'Thank you. I can offer Tuesday at ten, or Thursday at three.',
      'Tuesday at ten works well.',
      'So that is Tuesday at ten, with Doctor Lee. See you then.',
    ],
  },
  {
    id: 'bank-visit',
    title: 'Opening a bank account',
    title_zh: '银行开户',
    source: 'daily life',
    level: 2,
    accent: 'en-US',
    duration_sec: 28,
    tags: 'daily,bank,intermediate',
    note: '含证件和手续费表达',
    transcript: [
      'Good afternoon. What can I do for you today?',
      'I would like to open a current account.',
      'Certainly. Do you have photo identification with you?',
      'Yes, here is my passport and proof of address.',
      'Thank you. Is there a monthly fee for this account?',
      'Not if you pay in your salary each month.',
      'And how long does it take for the card to arrive?',
      'About five working days.',
    ],
  },
  {
    id: 'lost-luggage-desk',
    title: 'Reporting a missing bag',
    title_zh: '行李丢失登记',
    source: 'travel',
    level: 2,
    accent: 'en-US',
    duration_sec: 29,
    tags: 'travel,airport,intermediate',
    note: '含航班号和行李牌',
    transcript: [
      'Hello. Is your bag not coming out?',
      'I have been waiting for forty minutes and it has not appeared.',
      'Which flight were you on?',
      'BA two one five from London.',
      'Do you have your baggage tag?',
      'Yes, here it is. It is a dark blue suitcase with wheels.',
      'I have logged it. We will deliver it to your hotel once it is found.',
    ],
  },
  {
    id: 'small-talk-weather',
    title: 'Small talk in the lift',
    title_zh: '电梯里聊天气',
    source: 'daily life',
    level: 1,
    accent: 'en-GB',
    duration_sec: 20,
    tags: 'daily,smalltalk,beginner',
    note: '最短一篇，适合入门',
    transcript: [
      'Miserable weather today, is it not?',
      'Tell me about it. I got completely soaked on the way in.',
      'They say it should clear up by the weekend.',
      'I hope so. I have plans on Saturday.',
      'Well, have a good one.',
      'You too.',
    ],
  },
  {
    id: 'disagreeing-politely',
    title: 'Disagreeing in a discussion',
    title_zh: '讨论中礼貌表达异议',
    source: 'work',
    level: 3,
    accent: 'en-US',
    duration_sec: 33,
    tags: 'work,debate,advanced',
    note: '高阶：先认同再反驳',
    transcript: [
      'I think we should just ship it now and fix things later.',
      'I see your point, especially about the timeline pressure.',
      'So you agree?',
      'Not entirely. My concern is that we would be shipping something two of our biggest clients cannot use.',
      'That is a fair point, though waiting costs us the quarter.',
      'The reason I say that is we would spend twice as long repairing trust.',
      'Alright, let us look at what could be ready in two weeks instead.',
    ],
  },
  {
    id: 'job-rejection-call',
    title: 'After a job rejection',
    title_zh: '接到拒信电话',
    source: 'work',
    level: 3,
    accent: 'en-GB',
    duration_sec: 31,
    tags: 'work,interview,advanced',
    note: '情绪克制，表达得体',
    transcript: [
      'Hi, thanks for your time last week. I am calling about the outcome.',
      'Of course. I appreciate you telling me directly.',
      'We decided to go with someone with more experience in that specific area.',
      'I understand. Could you share what I could improve for next time?',
      'Honestly, your answers were strong. The gap was mostly on the technical side.',
      'That is useful to know. I would still love to be considered in future.',
      'Definitely. I will keep your details on file.',
    ],
  },
  {
    id: 'flight-rebooking',
    title: 'Rebooking a cancelled flight',
    title_zh: '航班取消后改签',
    source: 'travel',
    level: 3,
    accent: 'en-US',
    duration_sec: 30,
    tags: 'travel,airport,advanced',
    note: '压力场景下的清晰表达',
    transcript: [
      'Good evening. How can I help you today?',
      'My flight was cancelled and I need to get to Berlin tonight.',
      'Let me check your booking. The next available is tomorrow at six.',
      'Is there anything earlier, even with a stopover?',
      'There is one via Amsterdam, arriving at eleven tonight.',
      'That works. What happens to my checked bag?',
      'It will be transferred automatically. Here is your new boarding pass.',
    ],
  },
  {
    id: 'making-a-speech',
    title: 'A short thank-you speech',
    title_zh: '简短致谢发言',
    source: 'social',
    level: 3,
    accent: 'en-GB',
    duration_sec: 32,
    tags: 'social,speech,advanced',
    note: '正式场合，适合模仿语调',
    transcript: [
      'I was not expecting to be asked to speak, so forgive me if this is short.',
      'When I joined three years ago, I could barely follow a meeting.',
      'The people in this room were patient with me in a way I did not expect.',
      'I want to thank you not for the results, but for the way you worked with me.',
      'So, here is to the next three years, and to being patient with whoever comes next.',
    ],
  },
]

export function listClips(level) {
  const all = CLIPS
  if (!level) return all
  return all.filter((c) => c.level <= level)
}

export function getClip(id) {
  return CLIPS.find((c) => c.id === id) || null
}

/** 把 transcript 拆成句子（听写用） */
export function sentencesOf(clip) {
  return clip.transcript.map((s) => s.trim()).filter(Boolean)
}

/**
 * 听写判分：按词级 LCS 算召回率。
 * 和跟读打分同一套逻辑，但这里更宽松（拼错一个字母不算错）。
 */
export function scoreDictation(target, attempt) {
  const norm = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s']/g, ' ')
      .split(/\s+/)
      .filter(Boolean)

  const t = norm(target)
  const h = norm(attempt)
  if (!t.length) return { score: 0, missing: [], hits: 0, total: 0 }
  if (!h.length) return { score: 0, missing: t, hits: 0, total: t.length }

  const m = t.length
  const n = h.length
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0))
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = t[i - 1] === h[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1])
    }
  }
  // 回溯找出没被匹配到的目标词
  const matched = new Set()
  let i = m
  let j = n
  while (i > 0 && j > 0) {
    if (t[i - 1] === h[j - 1]) {
      matched.add(i - 1)
      i--
      j--
    } else if (dp[i - 1][j] >= dp[i][j - 1]) {
      i--
    } else {
      j--
    }
  }
  const missing = t.filter((_, idx) => !matched.has(idx))
  const hits = matched.size

  return {
    score: Math.round((hits / m) * 100),
    missing,
    hits,
    total: m,
  }
}
