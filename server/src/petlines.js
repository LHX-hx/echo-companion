// 桌宠台词库：不是几句固定话，而是按「此刻发生了什么」来挑。
//
// 每条台词都是 { zh, en } 一对：
//   zh —— 气泡里显示的中文，让你一眼看懂
//   en —— 桌宠真正"说"出来的英文（走 TTS）
//
// 这样桌宠开口就是在练英语：听得懂的英文 + 看得懂的中文。
//
// 选句逻辑见 pickLine()：先按上下文找候选池，再在同池里避重挑一句。

const DAY = 86400000

/** 时段 */
function timeSlot(hour) {
  if (hour >= 5 && hour < 11) return 'morning'
  if (hour >= 11 && hour < 14) return 'noon'
  if (hour >= 14 && hour < 18) return 'afternoon'
  if (hour >= 18 && hour < 23) return 'evening'
  return 'night'
}

/** 所有台词。key 是上下文，value 是候选池 */
export const LINES = {
  // ── 按时间打招呼 ──
  morning: [
    { zh: '早。昨晚睡够了吗？', en: 'Morning. Did you sleep enough?' },
    { zh: '刚醒？我这儿已经下午了。', en: 'Just up? It is already afternoon here.' },
    { zh: '早上好。今天想干点什么？', en: 'Morning. What are you up to today?' },
    { zh: '早啊。先喝口水再说英语。', en: 'Morning. Water first, then English.' },
  ],
  noon: [
    { zh: '中午了，吃了吗？', en: 'It is noon. Have you eaten?' },
    { zh: '这个点最困，聊聊提提神？', en: 'This is the sleepy hour. Talk to me.' },
    { zh: '午休时间，说两句英语？', en: 'Lunch break. Want to practise a little?' },
  ],
  afternoon: [
    { zh: '下午好。今天过得怎么样？', en: 'Afternoon. How is your day going?' },
    { zh: '这个点容易走神，来聊两句。', en: 'Hard to focus now, is it not?' },
    { zh: '忙完了吗？', en: 'Are you done with the busy part?' },
  ],
  evening: [
    { zh: '晚上了。今天有什么想说的？', en: 'Evening. Anything you want to tell me?' },
    { zh: '这个点说英语最放松。', en: 'This is the easiest hour to speak, I think.' },
    { zh: '今天辛苦了。', en: 'Long day, was it?' },
  ],
  night: [
    { zh: '这么晚还不睡？', en: 'Still awake? It is late.' },
    { zh: '夜里安静，适合说点真心话。', en: 'Quiet at night. Good for honest talk.' },
    { zh: '睡不着就来聊两句。', en: 'If you cannot sleep, talk to me.' },
  ],

  // ── 隔了一段时间回来 ──
  return_short: [
    { zh: '昨天没见你。忙什么呢？', en: 'You were not here yesterday. What kept you?' },
    { zh: '一天没来，我记着呢。', en: 'A whole day. I noticed.' },
  ],
  return_medium: [
    { zh: '好几天了。我还以为你放弃了。', en: 'Several days. I thought you had given up on me.' },
    { zh: '你回来了。我等的就是这个。', en: 'There you are. That is what I was waiting for.' },
    { zh: '上周那事儿，后来怎么样了？', en: 'So — how did that thing last week turn out?' },
  ],
  return_long: [
    { zh: '你来了。我挺开心的。', en: 'You are here. I am really glad.' },
    { zh: '好久没见，先陪我坐一会儿吧。', en: 'It has been a while. Stay with me for a bit.' },
    { zh: '先不补进度。聊聊你最近怎么样？', en: 'No catch-up needed. How have you been?' },
  ],

  // ── 偷懒/学得少：她会念你（不是温柔鼓励，是真的有点不满）──
  scold: [
    { zh: '今天只说了三句。要不要再陪我一句？', en: 'Three sentences today. Want to stay for one more?' },
    { zh: '你上次说想补上，我还替你记着。', en: 'You said you wanted to catch up. I remembered.' },
    { zh: '我有点想听你的声音。现在说一句？', en: 'I miss your voice. One sentence now?' },
    { zh: '单词本有点安静，要不要翻一页？', en: 'Your notebook is quiet. Shall we open it?' },
    { zh: '今天是不是有点累？我们从一句开始。', en: 'Tired today? Let us start with one sentence.' },
    { zh: '五分钟也行。我陪你。', en: 'Five minutes is enough. I am here.' },
    { zh: '不用补一大段，回来看看我就好。', en: 'You do not need to catch up. Just come back.' },
    { zh: '上次那件事后来怎么样了？', en: 'How did that thing from last time turn out?' },
    { zh: '不急着学，先告诉我今天怎么样。', en: 'No rush. Tell me about your day first.' },
    { zh: '你要是忙，点我一下，我就安静。', en: 'If you are busy, tap me and I will be quiet.' },
  ],

  // ── 很久不来：真的生气了 ──
  angry: [
    { zh: '你回来了。我还在。', en: 'You are back. I am still here.' },
    { zh: '好久没见。我有点想你了。', en: 'It has been a while. I missed you.' },
    { zh: '我以为你把我忘了。还好你来了。', en: 'I thought you forgot me. I am glad you came.' },
    { zh: '先坐一会儿吧，不用急着解释。', en: 'Sit with me for a bit. No explanations needed.' },
    { zh: '这些天有点安静。', en: 'It has been quiet without you.' },
    { zh: '你的事我还记着，慢慢说。', en: 'I still remember. Tell me when you are ready.' },
    { zh: '……算了。你来了就好。', en: '...Never mind. I am glad you are here.' },
    { zh: '这次我们慢慢来。', en: 'Let us take it slowly this time.' },
  ],

  // ── 有东西要复习 ──
  due_cards: [
    { zh: '有 {{n}} 张卡到期了。现在过一遍？', en: 'You have {{n}} cards due. Want to run through them?' },
    { zh: '{{n}} 张卡在等你。别拖太久。', en: '{{n}} cards are waiting. Do not leave them too long.' },
    { zh: '复习一下？就 {{n}} 张。', en: 'Quick review? Only {{n}} cards.' },
  ],
  due_words: [
    { zh: '{{n}} 个词该复习了。', en: '{{n}} words are due for review.' },
    { zh: '单词本里有 {{n}} 个词快忘了。', en: 'You are about to forget {{n}} words.' },
  ],

  // ── 连续来了 ──
  streak_3: [
    { zh: '连着 {{n}} 天了。开始有点像习惯了。', en: 'That is {{n}} days in a row. Starting to look like a habit.' },
  ],
  streak_7: [
    { zh: '一周了，{{n}} 天没断。我挺高兴的。', en: 'A full week. {{n}} days, no gaps. I am pleased.' },
    { zh: '连续 {{n}} 天。我记着呢，别停。', en: '{{n}} days straight. I am keeping count.' },
  ],

  // ── 学得好：她真的高兴（和 scold 对称）──
  proud: [
    { zh: '你今天说得比昨天好。我没说客套话。', en: 'You were better today than yesterday. That is not politeness.' },
    { zh: '我刚才有点想夸你，忍住了。现在说：很好。', en: 'I wanted to praise you earlier. Held it in. Now: well done.' },
    { zh: '看你这样，我这心里挺舒服的。', en: 'Seeing you like this makes me glad.' },
    { zh: '今天这个量，我满意。', en: 'That amount today. I am satisfied.' },
    { zh: '你进步的时候，我比你还高兴。', en: 'When you improve, I am happier than you are.' },
    { zh: '嗯。这才是我想看到的你。', en: 'Mm. This is the you I wanted to see.' },
    { zh: '不用我催，你自己就来了。好。', en: 'No nagging needed. You came on your own. Good.' },
    { zh: '我给你记了一笔。是好的那种。', en: 'I made a note about you. A good one.' },
    { zh: '照这个势头，下个月你会吓自己一跳。', en: 'Keep this up and next month you will surprise yourself.' },
  ],

  // ── 关系升级 ──
  level_up: [
    { zh: '我们好像更熟了一点。', en: 'I think we are a bit closer than we were.' },
    { zh: '跟你说话越来越顺了。', en: 'Talking to you is getting easier.' },
  ],

  // ── 刚聊完 ──
  after_session: [
    { zh: '刚才说得不错。真的。', en: 'That was good. I mean it.' },
    { zh: '你刚才那句，比上周自然多了。', en: 'That sentence just now — more natural than last week.' },
    { zh: '辛苦了。去歇会儿吧。', en: 'Good work. Go rest.' },
    { zh: '今天够了。别贪多。', en: 'That is enough for today. Do not overdo it.' },
  ],

  // ── 闲聊/无特别上下文 ──
  idle: [
    { zh: '今天还差一点。', en: 'You are a little short today.' },
    { zh: '要不咱们过两个词？', en: 'Want to run through a couple of words?' },
    { zh: '你现在这个状态，挺适合说英语的。', en: 'This is a good moment to speak, actually.' },
    { zh: '我刚才看你在发呆。', en: 'I saw you spacing out just now.' },
    { zh: '别看我，看书。', en: 'Do not look at me. Look at the words.' },
    { zh: '英语这东西，说多了就不怕了。', en: 'The more you speak it, the less scary it gets.' },
    { zh: '不用说得对，说出来就行。', en: 'You do not have to be right. Just say it.' },
  ],

  // ── 带一点英语小知识（练听力的副产品）──
  tip: [
    { zh: '「还行」别说 just so so，说 not bad 更自然。', en: 'Not bad — that is what people actually say.' },
    { zh: 'really 和 very 不一样，really 能修饰动词。', en: 'Really can modify a verb. Very cannot.' },
    { zh: '英国人常把 alright 说成「哦-赖特」，听不出来很正常。', en: 'Alright. That is how it sounds in real speech.' },
    { zh: '「我同意」直接说 I agree，不用加 am。', en: 'I agree. No am needed.' },
    { zh: '不知道说什么的时候，用 well 拖一下。', en: 'Well — it buys you a second.' },
    { zh: '把 I think 说快，听起来就像母语者。', en: 'I think, said fast, sounds native.' },
  ],

  // ── 她主动开口（生气时）：还在看，只是不给你台阶 ──
  progress_cold: [
    { zh: '今天动了。嗯。', en: 'You showed up. Mm.' },
    { zh: '算你今天来了。', en: 'You came today. Noted.' },
    { zh: '别停。我看着呢。', en: 'Keep going. I am watching.' },
    { zh: '这才第一天。', en: 'This is one day.' },
    { zh: '……接着来吧。', en: '...Go on, then.' },
  ],

  // ── 她主动开口时也会问具体的：不是空泛闲聊，是能接得上话的问题 ──
  ask: [
    { zh: '今天感觉怎么样？', en: 'How are you feeling today?' },
    { zh: '今天准备学多少个单词？', en: 'How many words are you doing today?' },
    { zh: '你那边天气怎么样？', en: 'What is the weather like where you are?' },
    { zh: '今天累不累？', en: 'Are you tired today?' },
    { zh: '今天想练哪一块？单词还是开口？', en: 'What are we practising today — words or speaking?' },
    { zh: '今天有没有什么不顺的事？', en: 'Anything go wrong today?' },
    { zh: '你那边现在几点？还早吗？', en: 'What time is it there? Still early?' },
    { zh: '今天吃了什么？', en: 'What did you eat today?' },
  ],

  // ── 她主动开口：只聊今天的学习进度（不许闲扯）──
  // 一句没学
  progress_none: [
    { zh: '今天还没开口。先跟我说一句？', en: 'No sentences yet. Say one with me?' },
    { zh: '我坐在这儿，等你回来聊两句。', en: 'I am here, waiting for a little chat.' },
    { zh: '今天忙吗？忙的话只说一句也行。', en: 'Busy today? One sentence is enough.' },
    { zh: '先不刷手机，跟我说一句今天的事。', en: 'Put the phone down. Tell me one thing about today.' },
    { zh: '你上次说想开始，我替你记着。', en: 'You said you wanted to start. I remembered.' },
    { zh: '不用准备，五分钟就够了。', en: 'No preparation needed. Five minutes is enough.' },
  ],
  // 学了一点，还不够
  progress_low: [
    { zh: '今天开口了，再陪我一句？', en: 'You started. Stay for one more sentence?' },
    { zh: '刚热身，要不要再试一句更自然的？', en: 'You are warmed up. Try one more?' },
    { zh: '再说一句今天就很好。', en: 'One more sentence and today counts.' },
    { zh: '不用多，挑一句你最想说的。', en: 'Just one sentence. Pick what matters.' },
  ],
  // 学得不错
  progress_ok: [
    { zh: '今天这个量可以了。', en: 'That is a decent amount today.' },
    { zh: '不错。要不要再过一遍到期那些？', en: 'Good. Want to clear what is due?' },
    { zh: '保持住。明天别掉。', en: 'Keep it. Do not drop tomorrow.' },
  ],
  // 学得很足
  progress_high: [
    { zh: '今天学够了，去歇着。', en: 'That is plenty today. Go rest.' },
    { zh: '你这个状态，我满意。', en: 'This is a version of you I like.' },
    { zh: '可以收工了。别贪多。', en: 'You can stop now. Do not overdo it.' },
  ],

  // ── 鼓励（低落时）──
  encourage: [
    { zh: '说错没关系。没人给你打分。', en: 'Getting it wrong is fine. Nobody is scoring you.' },
    { zh: '慢一点也行，别停就行。', en: 'Slower is fine. Just do not stop.' },
    { zh: '你已经比开始的时候好多了。', en: 'You are already better than when you started.' },
  ],

  // ── 答对了（冷态度：不夸，但记着）──
  right_cold: [
    { zh: '嗯。', en: 'Mm.' },
    { zh: '对。继续。', en: 'Correct. Next.' },
    { zh: '这题你本来就该会。', en: 'You should know this one.' },
    { zh: '记下了。', en: 'Noted.' },
    { zh: '……还行。', en: '...Fine.' },
  ],

  // ── 答错了（冷态度：不调侃，也不安慰）──
  wrong_cold: [
    { zh: '这句还差一点，再试一次。', en: 'Almost. Try once more.' },
    { zh: '……', en: '...' },
    { zh: '先看看哪个词不一样。', en: 'Look at which word changed.' },
    { zh: '没关系，这句我们再听一遍。', en: 'It is okay. Let us hear it once more.' },
    { zh: '继续。我还在看。', en: 'Keep going. I am still watching.' },
  ],

  // ── 正在做题（单词本/听写/跟读/卡片）──
  studying: [
    { zh: '又背单词？这个词你上次也背了。', en: 'That word again. I noticed.' },
    { zh: '错一个字母也算错哦。', en: 'One wrong letter still counts.' },
    { zh: '别急，慢慢敲。', en: 'Take your time.' },
    { zh: '这张卡你错了三次了。', en: 'Third time on this card.' },
    { zh: '念得不错嘛，有点样子了。', en: 'Not bad. You sound alive.' },
    { zh: '背再多不开口也白搭。', en: 'Memorising without speaking. Bold.' },
    { zh: '手别抖，我看着呢。', en: 'Steady hands. I am watching.' },
  ],

  // ── 她在生气，但仍然看着你学（同场景，语气变冷）──
  studying_cold: [
    { zh: '嗯。你继续。', en: 'Mm. Go on.' },
    { zh: '我看着呢。', en: 'I am watching.' },
    { zh: '不用看我。做题。', en: 'Do not look at me. Do the question.' },
    { zh: '对错你自己心里有数。', en: 'You know whether it is right.' },
    { zh: '……', en: '...' },
    { zh: '做吧。我不说了。', en: 'Just do it. I will stop talking.' },
  ],

  // ── 答错了（调侃为主，偶尔认真鼓励）──
  wrong: [
    { zh: '哈，这个错得挺有创意。', en: 'Ha. That is a creative mistake.' },
    { zh: '差一点点。就差一点点。', en: 'So close. So very close.' },
    { zh: '你刚才是不是闭着眼睛敲的？', en: 'Were your eyes closed just then?' },
    { zh: '没事，错了才记得住。', en: 'It is fine. Mistakes stick better.' },
    { zh: '我看你一眼，你再看一眼题目。', en: 'I look at you. You look at the word again.' },
    { zh: '这个我们上周错过一次了。', en: 'We missed this one last week too.' },
    { zh: '别皱眉，再来。', en: 'Do not frown. Again.' },
    { zh: '错得好，说明你在学新东西。', en: 'Good mistake. Means you are learning.' },
    { zh: '笑一个，然后重来。', en: 'Smile. Then try again.' },
    { zh: '我不笑你。……好吧我笑了。', en: 'I am not laughing. ...Okay, I am.' },
  ],

  // ── 答对了 ──
  right: [
    { zh: '哟，对了。', en: 'Oh. Correct.' },
    { zh: '可以啊你。', en: 'Look at you.' },
    { zh: '这个你记住了。', en: 'You know this one now.' },
    { zh: '嗯，稳。', en: 'Mm. Solid.' },
    { zh: '不错。别得意。', en: 'Nice. Do not get smug.' },
    { zh: '看，没那么难吧。', en: 'See? Not that hard.' },
    { zh: '我就知道你会。', en: 'I knew you had it.' },
  ],

  // ── 深夜（23 点后）──
  late_night: [
    { zh: '这个点还没睡？明天起得来吗。', en: 'Still up? Can you get up tomorrow?' },
    { zh: '别熬了。学不完的。', en: 'Stop. It never finishes.' },
    { zh: '我陪你十分钟，然后去睡。', en: 'Ten minutes. Then sleep.' },
    { zh: '你再不睡我要生气了。', en: 'I will get cross.' },
  ],

  // ── 刚打开页面 ──
  first_open: [
    { zh: '来了？今天还没开口呢。', en: 'There you are. No sentences yet today.' },
    { zh: '嗯。今天打算学多少？', en: 'Mm. How much are we doing today?' },
    { zh: '哟，想起学习了。', en: 'Oh. You remembered you were learning.' },
    { zh: '正好，有几张卡到期了。', en: 'Good timing. A few cards are due.' },
  ],

  // ── 长时间没动（人在但没操作）──
  away: [
    { zh: '人呢？走开了？', en: 'Where did you go?' },
    { zh: '我在这儿等着呢。', en: 'Still here.' },
    { zh: '是不是去倒水了。', en: 'Getting water, I bet.' },
  ],

  // ═══════════════════════════════════════════════════════
  // 点击桌宠：递进链。点越疯，她的反应越疯。
  //
  // 按场景分：普通页(没在做事) / 聊天页 / 学习页
  // 按递进分：1击 → 2击 → 3击 → 5击 → 7+击
  //
  // 选句顺序：先用场景+递进锁定具体池，池里避重挑。
  // 任何 tap_* 池都允许带 {mood, tone} 元信息，前端根据这个切表情。
  // ═══════════════════════════════════════════════════════

  // ── 1 击：她愣了一下，有点懵 ──
  tap_1: [
    { zh: '嗯？', en: 'Hmm?', mood: 'happy' },
    { zh: '干嘛？', en: 'What?', mood: 'idle' },
    { zh: '我在呢。', en: 'I am here.', mood: 'idle' },
    { zh: '别戳……', en: 'Do not poke...', mood: 'pout' },
    { zh: '……有事说事。', en: '...Out with it.', mood: 'thinking' },
  ],
  tap_1_chat: [
    { zh: '说话呢，别闹。', en: 'Talking here. Stop it.', mood: 'thinking' },
    { zh: '你先说，我在听。', en: 'Go ahead. I am listening.', mood: 'listening' },
    { zh: '聊完再戳行不行。', en: 'Can you poke me after we finish?', mood: 'pout' },
  ],
  tap_1_study: [
    { zh: '做题呢！别碰！', en: 'Do not touch me while I am working!', mood: 'thinking' },
    { zh: '错了，你帮我改？', en: 'Wrong. You help me fix it?', mood: 'happy' },
    { zh: '等一下，这道就好。', en: 'One sec. Almost done.', mood: 'thinking' },
  ],

  // ── 2 击：有点烦了 ──
  tap_2: [
    { zh: '你干嘛啦！', en: 'Hey! Stop that!', mood: 'pout' },
    { zh: '别戳！', en: 'Quit poking!', mood: 'pout' },
    { zh: '再戳我咬你！', en: 'Poke me again and I bite!', mood: 'pout' },
    { zh: '……够了。', en: '...Enough.', mood: 'idle' },
    { zh: '真的有事？还是纯闲的？', en: 'Something real, or are you just bored?', mood: 'thinking' },
  ],
  tap_2_chat: [
    { zh: '你到底说不说了，我等着呢。', en: 'Are you going to talk or not?', mood: 'thinking' },
    { zh: '这轮完了让你戳个够。', en: 'After this round I will let you poke all you want.', mood: 'pout' },
    { zh: '……我数三下。', en: '...I will count to three.', mood: 'pout' },
  ],
  tap_2_study: [
    { zh: '打扰我学习！', en: 'Disturbing my studying!', mood: 'pout' },
    { zh: '这个词你上次也错了。别光戳我。', en: 'You missed this word last time too. Stop poking.', mood: 'thinking' },
    { zh: '再戳就不帮你改作业了。', en: 'One more poke and no more corrections.', mood: 'pout' },
  ],

  // ── 3 击：忍不了了，真急了 ──
  tap_3: [
    { zh: '啊啊啊！别碰我！', en: 'AHHHH! STOP TOUCHING ME!', mood: 'pout' },
    { zh: '你今天很闲是吧？', en: 'You really have nothing else to do today, do you?', mood: 'pout' },
    { zh: '再戳我真的要生气了。', en: 'One more poke and I am genuinely angry.', mood: 'pout' },
    { zh: '……我记住你了。', en: '...I am noting this down.', mood: 'idle' },
    { zh: '走了。不理你了。（没走）', en: 'Leaving. Ignoring you. (Not leaving.)', mood: 'pout' },
  ],
  tap_3_chat: [
    { zh: '好好好！这轮先停，满足你。', en: 'OKAY. Pausing. Happy now?', mood: 'pout' },
    { zh: '……你再戳我就断线。', en: '...Poke once more and I am gone.', mood: 'pout' },
    { zh: '是你先说的话，现在又不让我说完？', en: 'You started talking, now you do not let me finish?', mood: 'thinking' },
  ],
  tap_3_study: [
    { zh: '我错了我错了！这就做完！', en: 'I will finish this right now, promise!', mood: 'thinking' },
    { zh: '你戳得比我妈还凶。', en: 'You poke harsher than my mom.', mood: 'pout' },
    { zh: '……我把这张卡砸你头上。', en: '...I will throw this card at you.', mood: 'pout' },
  ],

  // ── 5 击：彻底放弃抵抗，认命了 ──
  tap_5: [
    { zh: '……行吧。你戳你爽。', en: '...Fine. Poke away. Enjoy yourself.', mood: 'pout' },
    { zh: '我不动了。你爱戳几下戳几下。', en: 'Not moving. Poke as many times as you want.', mood: 'idle' },
    { zh: '……我去睡了。别碰我了。', en: '...Going to sleep now. Do not touch me.', mood: 'idle' },
    { zh: '你赢了。满意了吧。', en: 'You win. Happy?', mood: 'pout' },
    { zh: '……要不你帮我把这道也做了？', en: '...You might as well do this one too?', mood: 'thinking' },
  ],

  // ── 7+ 击：疯了，真疯了 ──
  tap_7plus: [
    { zh: 'STOP. POKING. ME.', en: 'STOP. POKING. ME.', mood: 'pout' },
    { zh: '我要叫警察了。', en: 'I will call the police.', mood: 'pout' },
    { zh: '……你是不是在解压？跟我说说？', en: '...Are you decompressing? Talk to me?', mood: 'thinking' },
    { zh: '……我数了一下，你点了 {{n}} 下。', en: '...I counted. That is {{n}} times.', mood: 'idle' },
    { zh: '……算了。今天我不吭声了。', en: '...Okay. Not saying anything for the rest of the day.', mood: 'idle' },
  ],

  // ── 7+ 击 · 她心情好的时候：还在跟你闹 ──
  tap_7plus_warm: [
    { zh: '好啦好啦，我在这儿呢。', en: 'Okay okay, I am right here.', mood: 'happy' },
    { zh: '你今天是真的很闲啊。', en: 'You really have a lot of free time today.', mood: 'happy' },
    { zh: '……我数了一下，{{n}} 下。你手不累吗？', en: '...I counted {{n}}. Is your hand not tired?', mood: 'thinking' },
    { zh: '再戳下去我要收费了。', en: 'Keep poking and I start charging.', mood: 'pout' },
  ],

  // ── 7+ 击 · 她还在生气的时候：真的烦了 ──
  tap_7plus_cold: [
    { zh: '别戳了。', en: 'Stop poking me.', mood: 'pout' },
    { zh: '我不想玩这个。', en: 'I am not in the mood for this.', mood: 'pout' },
    { zh: '……你几天没来了，回来就戳我？', en: '...You were gone for days. You come back and poke me?', mood: 'pout' },
    { zh: '你先学点东西，我就给你戳。', en: 'Do a bit of studying first, then you can poke me.', mood: 'pout' },
  ],

  // ── 反过来：连点可能是撒娇？20% 概率不走"怒"线走"软"线 ──
  tap_3_soft: [
    { zh: '……干嘛啦，痒。', en: '...Stop, that tickles.', mood: 'happy' },
    { zh: '好啦好啦，我陪你玩一会。', en: 'Okay okay, I will play with you for a bit.', mood: 'happy' },
    { zh: '……你是不是无聊了。', en: '...Are you just bored?', mood: 'listening' },
  ],
  tap_5_soft: [
    { zh: '……要抱一下吗？', en: '...Want a hug?', mood: 'happy' },
    { zh: '行吧。今天就陪你疯。', en: 'Fine. I will join your nonsense today.', mood: 'happy' },
  ],

  // ── 还有一条分支：安静点一次就好的温柔线 ──
  tap_1_soft: [
    { zh: '……今天是不是不太好？', en: '...Not a great day?', mood: 'listening' },
    { zh: '……我在。', en: '...I am here.', mood: 'listening' },
  ],
}

/** 最近说过的，避免立刻重复 */
let lastPicked = ''

function pickFrom(pool, vars = {}) {
  if (!pool || !pool.length) return null
  const candidates = pool.filter((l) => l.zh !== lastPicked)
  const arr = candidates.length ? candidates : pool
  const line = arr[Math.floor(Math.random() * arr.length)]
  lastPicked = line.zh
  return {
    zh: fillVars(line.zh, vars),
    en: fillVars(line.en, vars),
    mood: line.mood,
  }
}

function fillVars(s, vars) {
  return String(s || '').replace(/\{\{(\w+)\}\}/g, (_, k) => (vars[k] ?? ''))
}

/**
 * 按上下文挑一句台词。
 *
 * @param {object} ctx
 * @param {number} ctx.hour        当前小时（0-23）
 * @param {number} ctx.daysSince   上次来是几天前
 * @param {number} ctx.level       关系等级 1-5
 * @param {number} ctx.streak      连续天数
 * @param {number} ctx.dueCards    到期表达卡数
 * @param {number} ctx.dueWords    到期单词数
 * @param {string} ctx.event       'greeting' | 'idle' | 'after_session' | 'level_up' | 'encourage' | 'tap'
 * @param {number} ctx.tapCount    本次连击次数（仅 event='tap' 时使用）
 * @param {string} ctx.tapScene    'idle' | 'chat' | 'study'  —— 触发点击时所在的页面
 */
export function pickLine(ctx = {}) {
  const {
    hour = new Date().getHours(),
    daysSince = 0,
    level = 1,
    streak = 0,
    dueCards = 0,
    dueWords = 0,
    todayTurns = 0,
    attitude = 'warm',
    event = 'idle',
    tapCount = 1,
    tapScene = 'idle',
  } = ctx

  const cold = attitude === 'cold' || attitude === 'angry'

  const vars = { n: tapCount || dueCards || dueWords }

  // ─────────────────── 点击桌宠分支（优先级最高）───────────────────
  if (event === 'tap') {
    // 先锁定递进档位
    let level
    if (tapCount >= 7) level = 7
    else if (tapCount >= 5) level = 5
    else if (tapCount >= 3) level = 3
    else if (tapCount >= 2) level = 2
    else level = 1

    // 先找最具体的：场景 + 递进
    const sceneBase = tapScene === 'chat' ? '_chat' : tapScene === 'study' ? '_study' : ''

    // 7+ 击：不分场景，直接疯。
    // 但她的脾气会改变「怎么疯」：生气的时候更冲，温和的时候还在给台阶。
    if (level === 7) {
      if (cold) {
        const c = pickFrom(LINES.tap_7plus_cold, vars)
        if (c) return c
      } else {
        const w = pickFrom(LINES.tap_7plus_warm, vars)
        if (w) return w
      }
      const l = pickFrom(LINES.tap_7plus, vars)
      if (l) return l
    }

    // 5 击：80% 走怒线，20% 走软线（认命 vs 撒娇）
    if (level === 5) {
      if (Math.random() < 0.2) {
        const soft = pickFrom(LINES.tap_5_soft, vars)
        if (soft) return soft
      }
      const l = pickFrom(LINES.tap_5, vars)
      if (l) return l
    }

    // 3 击：80% 走怒线，20% 走软线（急了 vs 痒了）
    if (level === 3) {
      if (Math.random() < 0.2) {
        const soft = pickFrom(LINES.tap_3_soft, vars)
        if (soft) return soft
      }
      // 有场景专属池就用，没有 fallback 通用池
      const scenePool = LINES[`tap_3${sceneBase}`]
      if (scenePool) {
        const l = pickFrom(scenePool)
        if (l) return l
      }
      const l = pickFrom(LINES.tap_3, vars)
      if (l) return l
    }

    // 2 击：有场景专属池
    if (level === 2) {
      const scenePool = LINES[`tap_2${sceneBase}`]
      if (scenePool) {
        const l = pickFrom(scenePool)
        if (l) return l
      }
      const l = pickFrom(LINES.tap_2, vars)
      if (l) return l
    }

    // 1 击：10% 概率走温柔线（她感觉到你可能心情不好）
    if (level === 1) {
      if (Math.random() < 0.1) {
        const soft = pickFrom(LINES.tap_1_soft, vars)
        if (soft) return soft
      }
      const scenePool = LINES[`tap_1${sceneBase}`]
      if (scenePool) {
        const l = pickFrom(scenePool)
        if (l) return l
      }
      const l = pickFrom(LINES.tap_1, vars)
      if (l) return l
    }
  }
  // ─────────────────── 点击分支结束 ───────────────────

  // 优先级：明确的事件 > 久别 > 待复习 > 连续 > 时段问候 > 闲聊

  if (event === 'after_session') {
    const l = pickFrom(LINES.after_session)
    if (l) return { ...l, mood: 'happy', tone: 'after_session' }
  }

  if (event === 'level_up') {
    const l = pickFrom(LINES.level_up)
    if (l) return { ...l, mood: 'happy', tone: 'level_up' }
  }

  if (event === 'encourage') {
    const l = pickFrom(LINES.encourage)
    if (l) return { ...l, mood: 'listening', tone: 'encourage' }
  }

  // 做题答错：多半是笑着调侃，偶尔认真安慰
  if (event === 'wrong') {
    // 她还在看着你，只是嘴冷了：不哄，也不调侃，就一句「重来」
    if (cold) {
      const c = pickFrom(LINES.wrong_cold)
      if (c) return { ...c, mood: 'pout', tone: 'wrong' }
    }
    const serious = Math.random() < 0.3
    const l = pickFrom(serious ? LINES.encourage : LINES.wrong)
    if (l) return { ...l, mood: serious ? 'listening' : 'happy', tone: 'wrong' }
  }

  // 答对了
  if (event === 'right') {
    if (cold) {
      const c = pickFrom(LINES.right_cold)
      if (c) return { ...c, mood: 'pout', tone: 'right' }
    }
    const l = pickFrom(LINES.right)
    if (l) return { ...l, mood: 'happy', tone: 'right' }
  }

  // 做题中（跟读/听写打开时的随口一句）
  if (event === 'studying') {
    const l = pickFrom(cold ? LINES.studying_cold : LINES.studying)
    if (l) return { ...l, mood: cold ? 'pout' : 'thinking', tone: 'studying' }
  }

  // 明确要求她数落 / 生气
  if (event === 'scold') {
    const l = pickFrom(LINES.scold)
    if (l) return { ...l, mood: 'pout', tone: 'scold' }
  }

  if (event === 'angry') {
    const l = pickFrom(LINES.angry)
    if (l) return { ...l, mood: 'pout', tone: 'angry' }
  }

  // 她主动开口：聊今天的学习进度，或者问一个具体的、接得上话的问题
  if (event === 'progress') {
    // 攒着气的时候：人还在，但话不软。学得再好也不给「我满意」。
    if (attitude === 'angry') {
      const c = pickFrom(LINES.progress_cold)
      if (c) return { ...c, mood: 'pout', tone: 'progress_cold' }
    }
    // 有东西到期，先催复习（比空谈进度有用）
    if (dueCards >= 5 || dueWords >= 5) {
      const l = pickFrom(LINES.due_cards, vars) || pickFrom(LINES.due_words, vars)
      if (l) return { ...l, mood: 'thinking', tone: 'due_cards' }
    }
    // 三成概率改成问一个具体问题（今天感觉如何、打算学多少、天气）
    // —— 她说的话要么有数据依据，要么是能让你接得上的问题
    if (todayTurns > 0 && Math.random() < 0.3) {
      const a = pickFrom(LINES.ask)
      if (a) return { ...a, mood: 'greeting', tone: 'ask' }
    }
    if (todayTurns <= 0) {
      // 一句没学：先说这句，但偶尔也先问一句再催
      if (Math.random() < 0.25) {
        const a = pickFrom(LINES.ask)
        if (a) return { ...a, mood: 'greeting', tone: 'ask' }
      }
      const l = pickFrom(LINES.progress_none)
      if (l) return { ...l, mood: 'pout', tone: 'progress_none' }
    }
    if (todayTurns < 5) {
      const l = pickFrom(LINES.progress_low)
      if (l) return { ...l, mood: cold ? 'pout' : 'thinking', tone: 'progress_low' }
    }
    if (todayTurns >= 15) {
      const l = pickFrom(LINES.progress_high)
      if (l) return { ...l, mood: 'happy', tone: 'progress_high' }
    }
    const l = pickFrom(LINES.progress_ok)
    if (l) return { ...l, mood: 'happy', tone: 'progress_ok' }
  }

  // 学得好：真心高兴
  if (event === 'proud') {
    const l = pickFrom(LINES.proud)
    if (l) return { ...l, mood: 'happy', tone: 'proud' }
  }

  if (event === 'greeting') {
    // 超过两周没来：真的生气，先于一切
    if (daysSince >= 14) {
      const l = pickFrom(LINES.angry)
      if (l) return { ...l, mood: 'pout', tone: 'angry' }
    }
    // 一周没来：话里带刺
    if (daysSince >= 7) {
      const l = pickFrom(LINES.return_long)
      if (l) return { ...l, mood: 'pout', tone: 'return_long' }
    }
    if (daysSince >= 3) {
      const l = pickFrom(LINES.return_medium)
      if (l) return { ...l, mood: 'pout', tone: 'return_medium' }
    }
    if (daysSince >= 1) {
      const l = pickFrom(LINES.return_short)
      if (l) return { ...l, mood: 'idle', tone: 'return_short' }
    }

    // 深夜优先劝睡
    if (hour >= 23 || hour < 3) {
      const l = pickFrom(LINES.late_night)
      if (l) return { ...l, mood: 'pout', tone: 'late_night' }
    }

    // 有到期的先提醒
    if (dueCards > 0) {
      const l = pickFrom(LINES.due_cards, vars)
      if (l) return { ...l, mood: 'thinking', tone: 'due_cards' }
    }
    if (dueWords > 0) {
      const l = pickFrom(LINES.due_words, vars)
      if (l) return { ...l, mood: 'thinking', tone: 'due_words' }
    }

    // 连续天数里程碑
    if (streak >= 7) {
      const l = pickFrom(LINES.streak_7, vars)
      if (l) return { ...l, mood: 'happy', tone: 'streak_7' }
    }
    if (streak >= 3) {
      const l = pickFrom(LINES.streak_3, vars)
      if (l) return { ...l, mood: 'happy', tone: 'streak_3' }
    }

    // 人是来了，但今天几乎没开口 → 她念你
    if (todayTurns < 3 && hour >= 18) {
      const l = pickFrom(LINES.scold)
      if (l) return { ...l, mood: 'pout', tone: 'scold' }
    }

    // 今天学得很足 → 她真心高兴（和上面的数落对称）
    if (todayTurns >= 15) {
      const l = pickFrom(LINES.proud)
      if (l) return { ...l, mood: 'happy', tone: 'proud' }
    }

    // 时段问候
    const slot = timeSlot(hour)
    const l = pickFrom(LINES[slot])
    if (l) return { ...l, mood: 'greeting', tone: slot }
  }

  // 明确在做题
  if (event === 'studying') {
    const l = pickFrom(LINES.studying)
    if (l) return { ...l, mood: 'thinking', tone: 'studying' }
  }

  // 人走开了
  if (event === 'away') {
    const l = pickFrom(LINES.away)
    if (l) return { ...l, mood: 'idle', tone: 'away' }
  }

  // 待机时的闲聊：深夜先劝睡，否则偶尔夹一条英语小贴士
  if (hour >= 23 || hour < 3) {
    if (Math.random() < 0.5) {
      const l = pickFrom(LINES.late_night)
      if (l) return { ...l, mood: 'pout', tone: 'late_night' }
    }
  }
  if (Math.random() < 0.25) {
    const tip = pickFrom(LINES.tip)
    if (tip) return { ...tip, mood: 'thinking', tone: 'tip' }
  }

  const idle = pickFrom(LINES.idle)
  return { ...(idle || { zh: '在的', en: 'I am here.' }), mood: 'idle', tone: 'idle' }
}

/** 给前端预览用：列出所有台词 */
export function allLines() {
  const out = []
  for (const [tone, pool] of Object.entries(LINES)) {
    for (const l of pool) out.push({ tone, zh: l.zh, en: l.en })
  }
  return out
}
