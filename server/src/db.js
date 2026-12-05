import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DATA_DIR = process.env.DATA_DIR || join(__dirname, '..', 'data')
mkdirSync(DATA_DIR, { recursive: true })

export const db = new DatabaseSync(join(DATA_DIR, 'echo.db'))

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name TEXT DEFAULT '',
  companion_id TEXT DEFAULT 'nova',
  user_name TEXT DEFAULT '',
  goals TEXT DEFAULT '',
  level TEXT DEFAULT 'beginner',
  weak_points TEXT DEFAULT '',
  likes TEXT DEFAULT '',
  dislikes TEXT DEFAULT '',
  accent TEXT DEFAULT 'british',
  voice_id TEXT DEFAULT '',
  pet_on INTEGER DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  summary TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  correction TEXT DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, created_at);

CREATE TABLE IF NOT EXISTS episodes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  happened_at INTEGER NOT NULL,
  event TEXT NOT NULL,
  emotion TEXT DEFAULT '',
  followup TEXT DEFAULT '',
  pinned INTEGER DEFAULT 0,
  source_session_id TEXT DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_episodes_user ON episodes(user_id, happened_at DESC);

CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  original TEXT NOT NULL,
  better TEXT NOT NULL,
  note TEXT DEFAULT '',
  due_at INTEGER NOT NULL,
  interval_days REAL DEFAULT 1,
  ease REAL DEFAULT 2.5,
  reps INTEGER DEFAULT 0,
  lapses INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cards_due ON cards(user_id, due_at);

CREATE TABLE IF NOT EXISTS relation (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  xp INTEGER DEFAULT 0,
  last_active_at INTEGER,
  streak INTEGER DEFAULT 0,
  last_streak_day TEXT DEFAULT ''
);

-- 单词本：从对话里长出来的，不是背别人的词表
CREATE TABLE IF NOT EXISTS words (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  word TEXT NOT NULL,
  phonetic TEXT DEFAULT '',
  meaning TEXT DEFAULT '',
  pos TEXT DEFAULT '',
  example TEXT DEFAULT '',
  example_zh TEXT DEFAULT '',
  source TEXT DEFAULT 'chat',
  status TEXT DEFAULT 'learning',
  ease REAL DEFAULT 2.5,
  interval_days REAL DEFAULT 1,
  reps INTEGER DEFAULT 0,
  due_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_words_uniq ON words(user_id, word);
CREATE INDEX IF NOT EXISTS idx_words_due ON words(user_id, due_at);

-- 跟读记录：她念一句，你跟着念
CREATE TABLE IF NOT EXISTS shadowing (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target TEXT NOT NULL,
  heard TEXT DEFAULT '',
  score INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shadow_user ON shadowing(user_id, created_at DESC);

-- 每日练习量：给「今天开口几分钟」这类数字用
CREATE TABLE IF NOT EXISTS daily_stats (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  speak_seconds INTEGER DEFAULT 0,
  turns INTEGER DEFAULT 0,
  words_new INTEGER DEFAULT 0,
  shadow_count INTEGER DEFAULT 0,
  PRIMARY KEY (user_id, day)
);

-- 每周成长信：她写给你的，不是系统报告
CREATE TABLE IF NOT EXISTS letters (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week_start TEXT NOT NULL,
  body TEXT NOT NULL,
  stats TEXT DEFAULT '',
  read_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_letters_user ON letters(user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_letters_week ON letters(user_id, week_start);

-- 翻译缓存：同一句英文只翻一次，省免费配额也省等待
CREATE TABLE IF NOT EXISTS translations (
  id TEXT PRIMARY KEY,
  en TEXT NOT NULL,
  zh TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- 用户自带的 API key（每用户每能力一条，key 只在服务端）
CREATE TABLE IF NOT EXISTS user_settings (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  capability TEXT NOT NULL,
  provider TEXT NOT NULL,
  api_key TEXT DEFAULT '',
  model TEXT DEFAULT '',
  base_url TEXT DEFAULT '',
  verified INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_settings ON user_settings(user_id, capability);

-- 开发者注册的 provider（接任意 OpenAI 兼容端点）
CREATE TABLE IF NOT EXISTS providers (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  capability TEXT NOT NULL,
  base_url TEXT NOT NULL,
  api_key TEXT DEFAULT '',
  model TEXT DEFAULT '',
  adapter TEXT DEFAULT 'openai',
  enabled INTEGER DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_providers_user ON providers(user_id, capability);

-- 听力材料：剧集 / 播客片段，按难度分级
CREATE TABLE IF NOT EXISTS listening (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  title_zh TEXT DEFAULT '',
  source TEXT DEFAULT '',
  level INTEGER DEFAULT 2,
  accent TEXT DEFAULT 'en-US',
  duration_sec INTEGER DEFAULT 0,
  transcript TEXT DEFAULT '',
  note TEXT DEFAULT '',
  tags TEXT DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_listening_level ON listening(level);

-- 听力练习记录
CREATE TABLE IF NOT EXISTS listening_progress (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  clip_id TEXT NOT NULL,
  user_id2 TEXT DEFAULT '',
  plays INTEGER DEFAULT 0,
  dictation_hits INTEGER DEFAULT 0,
  dictation_total INTEGER DEFAULT 0,
  score INTEGER DEFAULT 0,
  last_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lp_user ON listening_progress(user_id, clip_id);

-- 词汇量测试会话
CREATE TABLE IF NOT EXISTS vocab_tests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  asked INTEGER DEFAULT 0,
  correct INTEGER DEFAULT 0,
  estimate INTEGER DEFAULT 0,
  state TEXT DEFAULT '',
  answered TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_vt_user ON vocab_tests(user_id, started_at DESC);

-- 四层记忆架构 · 第二层：心理学标签（性格/偏好/特质，从对话自动抽）
CREATE TABLE IF NOT EXISTS mem_tags (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,          -- 如 "内向" "程序员" "爱猫"
  kind TEXT DEFAULT '',       -- trait(性格) | interest(兴趣) | work(职业) | person(身边人) | struggle(困扰)
  confidence REAL DEFAULT 1.0, -- 0..1，LLM 判定的可信度
  source TEXT DEFAULT '',     -- 来源摘要 "2026-11-21 提到面试紧张"
  last_seen INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(user_id, tag)
);
CREATE INDEX IF NOT EXISTS idx_mem_tags_user ON mem_tags(user_id, last_seen DESC);

-- 四层记忆架构 · 第三层：主题归档（聊过哪些话题、聊到什么程度）
CREATE TABLE IF NOT EXISTS mem_topics (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic TEXT NOT NULL,        -- 如 "面试" "旅行" "工作压力"
  summary TEXT DEFAULT '',    -- 聊到了什么程度（面试紧张、准备了两周）
  mentions INTEGER DEFAULT 1, -- 被提到的次数
  last_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(user_id, topic)
);
CREATE INDEX IF NOT EXISTS idx_mem_topics_user ON mem_topics(user_id, last_at DESC);

-- 四层记忆架构 · 第四层：每周小日记（AI 写的"你这周怎么样"）
CREATE TABLE IF NOT EXISTS mem_diary (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  week_start TEXT NOT NULL,   -- YYYY-MM-DD，周一
  body TEXT NOT NULL,         -- AI 写的一段小日记
  mood TEXT DEFAULT '',       -- 整体情绪基调
  created_at INTEGER NOT NULL,
  UNIQUE(user_id, week_start)
);
CREATE INDEX IF NOT EXISTS idx_mem_diary_user ON mem_diary(user_id, week_start DESC);

-- 变化追踪：同一件事，她前后说过的两个版本。
-- 人记朋友，记的其实是变化——「你上次说想辞，现在还想吗」。
-- 只记「说法变了」的，说法没变的不进这张表。
CREATE TABLE IF NOT EXISTS mem_changes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic TEXT NOT NULL,          -- 变化的是什么事，比如 "换工作"
  before TEXT NOT NULL,         -- 上次怎么说的
  after TEXT NOT NULL,          -- 这次怎么说的
  seen_at INTEGER NOT NULL,     -- 这次说的时间
  acknowledged INTEGER DEFAULT 0, -- 提醒过用户一次就置 1，不反复念
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mem_changes_user ON mem_changes(user_id, seen_at DESC);
`)

// 老库升级：sessions 加 scenario_id（SQLite 没有 ADD COLUMN IF NOT EXISTS）
const sessionCols = db.prepare('PRAGMA table_info(sessions)').all().map((c) => c.name)
if (!sessionCols.includes('scenario_id')) {
  db.exec("ALTER TABLE sessions ADD COLUMN scenario_id TEXT DEFAULT ''")
}

// 老库升级：words 加 contexts（这个词在几个不同场景里出现过）
// 存成逗号分隔的场景 id：'cafe,interview,meeting'。
// 为什么不用单独一张表：读的时候几乎总是要连词一起读，一列就够，
// 而且这一列本身很短。真要拆表，等它长到十几个场景再说。
const wordCols = db.prepare('PRAGMA table_info(words)').all().map((c) => c.name)
if (!wordCols.includes('contexts')) {
  db.exec("ALTER TABLE words ADD COLUMN contexts TEXT DEFAULT ''")
}

// 记忆卡片：可置顶、可追溯来自哪次对话。
const episodeCols = db.prepare('PRAGMA table_info(episodes)').all().map((c) => c.name)
if (!episodeCols.includes('pinned')) {
  db.exec('ALTER TABLE episodes ADD COLUMN pinned INTEGER DEFAULT 0')
}
if (!episodeCols.includes('source_session_id')) {
  db.exec("ALTER TABLE episodes ADD COLUMN source_session_id TEXT DEFAULT ''")
}

// 老库升级：profiles 加 voice_id（用户可以单独挑音色，不必跟着角色绑定）
const profileCols = db.prepare('PRAGMA table_info(profiles)').all().map((c) => c.name)
if (!profileCols.includes('voice_id')) {
  db.exec("ALTER TABLE profiles ADD COLUMN voice_id TEXT DEFAULT ''")
}

// 老库升级：profiles 加 pet_pos（桌宠窗口位置，记住上次拖到哪儿）
if (!profileCols.includes('pet_on')) {
  db.exec('ALTER TABLE profiles ADD COLUMN pet_on INTEGER DEFAULT 0')
}

// 老库升级：每日学习提醒（开关 / 时间 / 上次提醒日期）
if (!profileCols.includes('remind_on')) {
  db.exec("ALTER TABLE profiles ADD COLUMN remind_on INTEGER DEFAULT 1")
}
if (!profileCols.includes('remind_time')) {
  db.exec("ALTER TABLE profiles ADD COLUMN remind_time TEXT DEFAULT '20:00'")
}
if (!profileCols.includes('remind_last')) {
  db.exec("ALTER TABLE profiles ADD COLUMN remind_last TEXT DEFAULT ''")
}

// 老库升级：profiles 加 username（好友功能用，唯一、可空）
if (!profileCols.includes('username')) {
  db.exec("ALTER TABLE profiles ADD COLUMN username TEXT DEFAULT ''")
}
// 空字符串不算重名，所以用部分索引
db.exec(`
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_username
  ON profiles(lower(username)) WHERE username IS NOT NULL AND username <> '';

-- 每日签到：一人一天一条，改本地时间绕不过去
CREATE TABLE IF NOT EXISTS daily_claims (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  xp INTEGER NOT NULL DEFAULT 10,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, day)
);

-- 好友关系：加好友时双向各存一行，双方都能看到对方
CREATE TABLE IF NOT EXISTS friends (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, friend_id)
);
CREATE INDEX IF NOT EXISTS idx_friends_user ON friends(user_id);
`)

// 老库升级：user_settings 加 voice（用户自带的音色 id）
const usCols = db.prepare('PRAGMA table_info(user_settings)').all().map((c) => c.name)
if (!usCols.includes('voice')) {
  db.exec("ALTER TABLE user_settings ADD COLUMN voice TEXT DEFAULT ''")
}

// 老库升级：relation 加 stage（四层记忆架构 · 关系阶段）
const relationCols = db.prepare('PRAGMA table_info(relation)').all().map((c) => c.name)
if (!relationCols.includes('stage')) {
  db.exec("ALTER TABLE relation ADD COLUMN stage TEXT DEFAULT 'acquaintance'")
}

// ── 收藏（从对话里捡回来的一句话：进跟读池，或直接丢进单词本） ──
db.exec(`
CREATE TABLE IF NOT EXISTS saves (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'shadow',
  text TEXT NOT NULL,
  note TEXT DEFAULT '',
  session_id TEXT DEFAULT '',
  times INTEGER DEFAULT 0,
  last_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_saves_user ON saves(user_id, created_at DESC);

-- 她主动说的话（提醒 / 周信 / 找你说话），本地通知读这张表
CREATE TABLE IF NOT EXISTS nudges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT DEFAULT '',
  ref TEXT DEFAULT '',
  read_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_nudges_user ON nudges(user_id, created_at DESC);

-- 她的脾气：按天累积，好好学几天才哄得回来
CREATE TABLE IF NOT EXISTS mood_state (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  grump INTEGER NOT NULL DEFAULT 0,          -- 0..100 怒气值
  last_day TEXT DEFAULT '',                  -- 上次结算是哪天（YYYY-MM-DD）
  last_active_day TEXT DEFAULT ''           -- 上次有认真开口是哪天
);
`)

/**
 * 当前时间戳（毫秒）。全项目统一用它，避免各处直接调 Date.now() 造成格式不一致。
 */
export const now = () => Date.now()

/**
 * 生成一个短随机 ID。
 * @param {string} prefix 前缀，用来区分实体类型（如 'u_' 用户、'us_' 用户设置）
 * @returns {string} 形如 `u_k3f9a2b1z9x` 的唯一标识
 *
 * 说明：用 base36 随机数 + 时间戳尾段拼接，长度短、可读性尚可，
 * 对单用户/小规模自用场景足够，不需要 UUID 那种重量级方案。
 */
export function uid(prefix = '') {
  return prefix + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
}

/**
 * 执行查询并只取第一行（找不到返回 undefined）。
 * 用于「按 id 查一条」「取某个配置」这类场景。
 */
export function one(sql, ...params) {
  return db.prepare(sql).get(...params)
}

/**
 * 执行查询并取全部结果行（返回数组，没有结果就是空数组）。
 * 用于列表、最近 N 条等场景。
 */
export function all(sql, ...params) {
  return db.prepare(sql).all(...params)
}

/**
 * 执行写操作（INSERT / UPDATE / DELETE），返回执行结果。
 * 参数用 `?` 占位符传入，避免 SQL 注入。
 */
export function run(sql, ...params) {
  return db.prepare(sql).run(...params)
}
