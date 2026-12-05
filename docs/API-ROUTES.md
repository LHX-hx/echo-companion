# 后端接口清单

> 整理日期：2026-11-04 · 共 **61** 个路由
>
> 鉴权约定：除 `/api/health`、`/api/auth/*`、`/api/companions`、
> `/api/scenarios`、`/api/voices` 外，其余接口均要求
> `Authorization: Bearer <token>`。
>
> **已清理**：`/api/open/chat`（免登录公开接口，任何人可调、消耗模型额度）
> 于 2026-11-04 删除，防止绕过权限控制。

## 一、系统 / 鉴权

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 运行时状态（LLM / ASR / TTS 通道） |
| POST | `/api/auth/register` | 注册（scrypt 存密码，带登录限流） |
| POST | `/api/auth/login` | 登录，返回 JWT |
| GET | `/api/me` | 当前用户画像 + 角色 + 关系 |
| PUT | `/api/profile` | 更新画像（昵称、目标、喜好、音色等） |

## 二、角色 / 音色 / 场景

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/companions` | 角色摘要（含桌宠配色） |
| GET | `/api/voices` | 音色列表：`local` 本地 / `cloud` 云端 / `readingVoice` 固定朗读音色 |
| GET | `/api/pet/voices` | 桌宠可用音色 |
| GET | `/api/scenarios` | 6 个场景练习 |

## 三、对话（SSE）

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/session/start` | 开场白 + 话题卡 |
| POST | `/api/chat` | 流式对话，SSE 事件：`delta / correction / words / relation / done` |
| POST | `/api/session/end` | 结束并复盘（记忆 / 表达卡 / 摘要） |
| POST | `/api/call/start` | 电话模式开场（中文闲聊） |
| POST | `/api/call/say` | 电话模式一轮对话 |
| POST | `/api/call/end` | 电话模式结束 |

## 四、语音

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/tts` | 文字转语音。**朗读通道固定用云端英文音色**，`purpose='pet'` 时才用桌宠音色 |
| POST | `/api/tts/stream` | 流式 TTS，按句推 audio chunk（NDJSON） |
| POST | `/api/asr` | 语音转文字 |
| POST | `/api/translate` | 英译中（批量，带缓存） |

## 五、桌宠

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/pet/say` | 桌宠说一句（可返回 base64 音频） |
| GET | `/api/pet/lines` | 全部台词（设置页预览） |
| GET | `/api/pet/sassy` | 做题时点她的「抖机灵」台词 |
| GET | `/api/reminder` | 每日提醒（有冷却） |

## 六、学习模块

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/today` | 今日计划页数据 |
| GET | `/api/stats` | 学习统计 |
| GET/POST | `/api/cards` `/api/cards/review` | 表达卡（SM-2 复习） |
| GET/POST/DELETE | `/api/words` `/api/words/review` `/api/words/:id` | 单词本 |
| GET/POST | `/api/words/dictation` | 拼写听写 |
| GET/POST | `/api/shadow` | 跟读练习 + 打分 |
| GET | `/api/listening` `/api/listening/:id` | 听力材料列表 / 详情 |
| POST | `/api/listening/:id/dictation` | 逐句听写判分 |
| GET | `/api/listening/progress/all` | 听力进度汇总 |
| POST | `/api/vocab/start` `/api/vocab/submit` | 词汇量测试 |
| GET | `/api/vocab/history` | 词汇量历史 |

## 七、记忆 / 信件 / 通知 / 收藏

| 方法 | 路径 | 说明 |
|---|---|---|
| GET/POST/PUT/DELETE | `/api/memory` `/api/memory/:id` | 情节记忆：新增、修正、置顶、忘记 |
| PUT | `/api/memory/:id/pin` | 置顶 / 取消置顶一条记忆 |
| GET | `/api/letters/current` `/api/letters` | 本周成长信 / 历史 |
| POST | `/api/letters/:id/read` `/api/letters/regenerate` | 标记已读 / 重写 |
| GET | `/api/notify/pending` `/api/notify` | 待处理 / 全部通知 |
| POST | `/api/notify/read` `/api/notify/ack` | 已读 / 确认 |
| GET/POST/DELETE | `/api/saves` `/api/saves/:id` | 收藏 |

## 八、第三方 API 接入

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/providers/presets` | 可选服务商预设 |
| GET | `/api/providers` | 当前用户配置（key 已脱敏） |
| PUT/DELETE | `/api/providers/:capability` | 保存 / 删除某个能力的配置 |
| POST | `/api/providers/test` | 连通性测试（真实发一次最小请求） |

## 安全审查要点

1. **所有写接口都过 `userFromRequest`**，用 `user.id` 限定数据范围，不能越权访问他人数据
2. **key 永不回传**：`listUserSettings()` 只返回 `maskKey()` 处理过的 `sk-****cdef`
3. **登录限流**：`checkLoginRate` 防暴力破解
4. **SQL 全用 `?` 占位符**：`all/one/run` 封装，无字符串拼接
5. **已无免登录的写/模型调用接口**：`/api/open/chat` 已删除
6. **静态资源 404 不回落 HTML**：`ASSET_EXT` 规则，避免 JS 被当成 HTML 解析导致黑屏
