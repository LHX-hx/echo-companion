# 第三方接入指南

Echo 语伴的所有 AI 能力都可以换成你自己的。三个层次，按需选。

---

## 层次一：给普通用户 —— 在界面上填 Key

**入口**：「你的样子」→「接入自己的 API」

**步骤**：

1. 选能力（对话模型 / 语音合成 / 语音识别）
2. 选服务商（DeepSeek / OpenAI / 硅基流动 / Kimi / 智谱 / Groq / Anthropic）
3. 粘贴 API Key
4. 点「测一下」——会真的发一次最小请求验证
5. 通了就「保存」

**特性**：

- 三种能力可以分别配不同服务商（比如对话用 DeepSeek、语音用 OpenAI）
- Key 加密后只存服务端数据库，**前端永远拿不回明文**，界面只显示 `sk-****cdef`
- 换 Key 直接粘贴新的，留空表示不修改
- 删掉配置就回退到平台默认

**支持的预设**：

| 服务商 | 对话 | 语音合成 | 语音识别 | 申请地址 |
|---|---|---|---|---|
| DeepSeek | ✅ | | | https://platform.deepseek.com/api_keys |
| OpenAI | ✅ | ✅ | ✅ | https://platform.openai.com/api-keys |
| 硅基流动 | ✅ | ✅ | | https://cloud.siliconflow.cn/account/ak |
| Kimi / Moonshot | ✅ | | | https://platform.moonshot.cn/console/api-keys |
| 智谱 GLM | ✅ | | | https://open.bigmodel.cn/usercenter/apikeys |
| Groq | ✅ | | ✅ | https://console.groq.com/keys |
| Anthropic | ✅ | | | https://console.anthropic.com/settings/keys |

---

## 层次二：给自建服务 / 中转站

展开「高级设置」，填两个字段：

- **模型**：服务端认识的模型名
- **Base URL**：`https://你的域名/v1`（必须 OpenAI 兼容协议）

典型用途：

- 公司内网部署的模型
- 第三方中转站
- 本地跑 Ollama / vLLM（`http://127.0.0.1:11434/v1`）
- Cloudflare Workers AI 代理

只要对方实现了 `POST {baseUrl}/chat/completions`，就能接。

---

## 层次三：给程序调用

### 不提供免登录模型接口

对话、语音合成和语音识别都会消耗第三方额度，因此必须登录后再调用。
旧版文档里的 `/api/open/chat` 已删除，不要在生产环境重新开放。

### 带登录的接口

先拿 token：

```bash
curl -X POST http://127.0.0.1:8787/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"you@example.com","password":"******"}'
# → { "token": "eyJ..." }
```

之后所有请求带 `Authorization: Bearer <token>`。

### 完整接口表

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 运行时状态（llm / asr / tts 分别是哪个通道） |
| GET | `/api/voices` | 可用音色列表 |
| GET | `/api/companions` | 角色卡（含桌宠素材路径） |
| POST | `/api/pet/say` | **桌宠说一句**（可带音频） |
| GET | `/api/pet/lines` | 全部台词 |
| POST | `/api/session/start` | 开一次对话，返回开场白 + 话题卡 |
| POST | `/api/chat` | **SSE 流式对话** |
| POST | `/api/session/end` | 结束并复盘（记忆 / 表达卡 / 摘要） |
| POST | `/api/tts` | 文字转语音，返回 mp3 |
| POST | `/api/asr` | 语音转文字 |
| POST | `/api/translate` | 英译中（批量） |
| GET/POST | `/api/words` | 单词本 |
| GET/POST | `/api/words/dictation` | 拼写听写 |
| GET/POST | `/api/shadow` | 跟读练习 + 打分 |
| GET | `/api/stats` | 学习统计 |
| GET | `/api/letters/current` | 本周成长信 |
| GET/PUT/DELETE | `/api/providers` | 第三方配置管理 |

### 桌宠发声示例

```bash
curl -X POST http://127.0.0.1:8787/api/pet/say \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{
    "event": "greeting",
    "audio": 1,
    "hour": 9,
    "dueCards": 3,
    "daysSince": 2
  }'
```

响应：

```json
{
  "zh": "有 3 张卡到期了。现在过一遍？",
  "en": "You have 3 cards due. Want to run through them?",
  "mood": "thinking",
  "tone": "due_cards",
  "voice": "sonia",
  "audio": "data:audio/mpeg;base64,SUQz...",
  "provider": "ispeech"
}
```

`event` 可选值：`greeting` / `idle` / `after_session` / `level_up` / `encourage`

### SSE 流式对话

```js
const res = await fetch('/api/chat', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  body: JSON.stringify({ sessionId, text: 'I am agree with you' }),
})

const reader = res.body.getReader()
// 事件类型：
//   { type: 'delta', text: '...' }        逐字
//   { type: 'correction', correction: { original, better, why } }
//   { type: 'words', words: [{ word, meaning, phonetic }] }
//   { type: 'relation', relation: { xp, level, leveledUp } }
//   { type: 'done', text, correction, words }
```

---

## 配置优先级

每次调用现算，改了配置立刻生效：

```
1. 用户自己的 key（user_settings 表）
2. 平台环境变量（DEEPSEEK_API_KEY / OPENAI_API_KEY / GROQ_API_KEY）
3. mock 模式
```

---

## 安全说明

| 项 | 做法 |
|---|---|
| Key 存储 | 服务端 SQLite，AES-256-GCM 加密后保存；主密钥来自 `ECHO_SECRET_KEY` |
| Key 回传 | **永不**。任何读接口只返回 `maskKey()` 处理后的字符串 |
| 越权 | 每个查询都带 `user_id` 条件，只能看自己的 |
| 转发 | 用请求者的 key 调第三方，不混用 |
| 限流 | 开放接口 30 次/分/IP；登录接口按需加 |

---

## 加一个新服务商

改 `server/src/providers.js` 的 `PRESETS`：

```js
myprovider: {
  label: '我的服务',
  caps: {
    llm: { baseUrl: 'https://api.mine.com/v1', model: 'my-model' },
  },
  keyHint: 'mk-...',
  docs: 'https://mine.com/keys',
}
```

前端会自动列出来，不用改 UI。
