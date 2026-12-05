# Echo 语伴 —— 陪伴式英语学习 PWA

> 一个记得你、会等你、你来了会高兴的英语搭子。学习是这段关系的副产品，不是任务。

**当前状态**：v1.8 已跑通（mock 模式零配置可用）。语音对话、三层记忆、关系成长、单词本、拼写听写、跟读打分、场景练习、每周成长信、表达卡复习、学习统计、**桌面宠物**、**第三方 API 接入**、PWA 安装全部可用。

## 文档

- [docs/plan.md](docs/plan.md) —— 产品定义、同类项目调研、陪伴机制设计、技术架构、版本规划
- [docs/dev.md](docs/dev.md) —— 本地开发、接模型、冒烟测试、本机已知限制
- [docs/integrate.md](docs/integrate.md) —— **第三方接入指南**（自带 key / 自建服务 / 程序化调用）
- [docs/DEPLOY.md](docs/DEPLOY.md) —— **上线部署指南**（Docker / HTTPS / 数据备份 / 自检清单）
- [docs/API-ROUTES.md](docs/API-ROUTES.md) —— 全部 61 个接口清单与安全审查要点
- [docs/FONT-LICENSE.md](docs/FONT-LICENSE.md) —— 字体合规说明（全用系统字体，零字体文件）

## 快速上线

```bash
cp .env.production.example server/.env   # 填 JWT_SECRET + CORS_ORIGINS
docker compose up -d --build
```

**必须 HTTPS**（麦克风需要），完整步骤见 [docs/DEPLOY.md](docs/DEPLOY.md)。
零 API key 也能完整运行（对话走 mock），只是不会真正理解用户。

## 桌面宠物 🐱

右下角常驻的猫娘，会动、会说话、会看时候。

| 交互 | 效果 |
|---|---|
| 拖动 | 挪位置，记忆 |
| 单击 | 展开小面板（聊天 / 单词本 / 跟读 / 浮到桌面） |
| 双击 | 让她说一句 |
| 静置 45 秒 | 自己开口 |

**54 句台词**，按上下文挑：早上问睡够没、深夜劝你睡、隔几天回来问「你还好吗」、有卡到期提醒复习、连续 7 天夸你、聊完给反馈、偶尔夹一条英语小知识。

每句台词都是**中文气泡 + 英文语音**——看得懂，同时练听力。

**语音已接通**：`POST /api/pet/say` 返回台词 + base64 音频，走三通道自动降级（Edge → iSpeech → 百度）。

## 第三方 API 接入

用户/开发者可以带自己的 key，三种粒度：

| 粒度 | 怎么用 |
|---|---|
| **给用户** | 「你的样子」→「接入自己的 API」，填 key 即可。支持 DeepSeek / OpenAI / 硅基流动 / Kimi / 智谱 / Groq / Anthropic |
| **给自建服务** | 展开「高级设置」，Base URL 填任何 OpenAI 兼容端点 |
| **给程序** | 所有能力都有 HTTP 接口，`POST /api/open/chat` 免登录可用（限流 30 次/分） |

安全边界：**key 只存服务端，任何读接口都只回传 `sk-****cdef`**。每个用户只能看自己的配置。

三种能力（对话 / 语音合成 / 语音识别）可以分别配不同服务商。


## 它和别的英语 App 有什么不一样

调研过的同类项目（Echo-Loop、MuJing、BabelDuck、AI-Spoken-English-Trainer 等）共同问题是：**首用惊艳，第三天吃灰**——它们都是「用完即走的工具」。

Echo 把留存建立在**关系**上：

| 机制 | 实现 |
|---|---|
| 有性格的角色 | Nova / Theo 两张角色卡，说话方式、口癖、好恶都不同 |
| 三层记忆 | 会话窗口 + 用户画像 + **情节记忆**（记得你上周说周五要面试） |
| 关系成长 | LV1→LV5，由互动质量累积，升级后角色的行为规则真的会变（prompt 分级） |
| 主动陪伴 | 打开就有话：「你上次说周三要跟 lead 提涨薪，成了吗？」 |
| 低决策成本 | 一个按钮开始，配 3 张一键话题卡，不用想「今天练什么」 |
| 轻量闭环 | 每轮最多纠 1 处，用角色口吻；结束后生成表达升级卡，进 SM-2 复习 |

## 学习功能（不只是聊天）

聊天是主线，但学习模块必须齐。**所有素材都从你们的对话里长出来，没有预制词表。**

| 模块 | 怎么练 |
|---|---|
| **单词本** | 你每说一句话，自动抽 0–2 个值得记的词（带音标、中文释义、例句）。也可以手动加 |
| **拼写听写** | 看释义 + 字母数 + 音标，把词敲出来。差一两个字母提示「差一点」而不是直接判错 |
| **跟读练习** | 她念一句（优先用她在真实对话里说过的句子），你跟着念，按词级相似度打分 |
| **表达卡** | 说错的句子被改成更自然的说法，进 SM-2 间隔复习 |
| **场景练习** | 6 个真实情境（面试 / 点咖啡 / 看医生 / 租房 / 机场 / 闲聊），她演另一个人。当场不纠错，练完看目标命中 |
| **每周成长信** | 每周一封英文信，说你这周哪里不一样了。不是报表，是她写的 |

三套复习共用同一节奏：**1 天 → 3 天 → 7 天 → 天×ease**（上限 180 天）。

底部三个 Tab：**对话 / 学习 / 数据**。学习页汇总今日开口分钟、新词数、跟读句数，以及 14 天柱状图。


## 技术栈

- **前端**：Vue 3 + Vite + TypeScript + Tailwind + Pinia + vite-plugin-pwa
- **后端**：Fastify 5 + `node:sqlite`（Node 内置，零原生编译）
- **语音**：MediaRecorder / Web Speech 识别 → LLM 流式（SSE）→ Edge TTS，失败自动降级浏览器语音
- **零配置可跑**：不填任何 Key，LLM/ASR/TTS 自动落 mock，完整体验产品逻辑

## 快速开始

```powershell
cd server; npm install --ignore-scripts; npm run dev
cd web;    npm install --ignore-scripts; npm run dev     # http://127.0.0.1:5173
```

或单端口（生产形态）：

```powershell
cd web; npm run build
cd ..\server; npm start                                   # http://127.0.0.1:8787
```

## 目录结构

```
echo-companion/
├─ server/src/
│  ├─ index.js      # 全部 HTTP 路由
│  ├─ personas.js   # 角色卡 + buildSystemPrompt（关系等级规则）
│  ├─ memory.js     # 三层记忆 + 情节抽取
│  ├─ relation.js   # 关系值结算
│  ├─ cards.js      # 表达升级卡 + 简化 SM-2
│  ├─ words.js      # 单词本 + 抽词 + 拼写判定（Levenshtein）
│  ├─ stats.js      # 每日练习量 + 跟读打分（词级 LCS-F1）
│  ├─ scenarios.js  # 6 个场景卡 + 场景 prompt + 复盘 prompt
│  ├─ letters.js    # 每周成长信：数据汇总 + prompt + mock 版
│  ├─ llm.js        # LLM 适配层（deepseek / openai / mock）
│  ├─ tts.js        # Edge TTS + OpenAI TTS 兜底
│  ├─ asr.js        # Whisper / Groq 识别
│  ├─ auth.js       # scrypt + 自签 JWT
│  └─ db.js         # node:sqlite schema（7 张表）
├─ web/src/
│  ├─ views/        # Landing / Auth / Chat / Learn / Scenario / Words / Dictation / Shadow / Letter / Stats / Cards / Memory / Profile
│  ├─ components/   # MessageBubble / LevelBar / ReportModal / TabBar
│  ├─ lib/          # api.ts（含 SSE）/ speech.ts（TTS+ASR）/ install.ts（PWA）
│  └─ stores/app.ts # Pinia
└─ docs/
```
