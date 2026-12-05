# 本地开发

## 前置

- Node ≥ 22.5（用到内置 `node:sqlite`，本机为 v24.16.0）
- （可选，音质更好）Python 3 + `pip install edge-tts`：
  TTS 的 Edge 神经语音通道走本机 `python -m edge_tts`（微软 2025 换了 v2 DRM 票据后，
  自写 WebSocket 已 403，由 edge-tts 官方库跟进）。没装也能跑，自动降到 ispeech / 百度——
  但那俩机械感重，想要自然听感就装上。

## 第一次

```powershell
# 1) 后端
cd server
npm install --registry=https://registry.npmmirror.com/ --cache ..\.npm-cache --ignore-scripts
copy .env.example .env          # 可选；不建也能跑 mock

# 2) 前端
cd ..\web
npm install --registry=https://registry.npmmirror.com/ --cache ..\.npm-cache --ignore-scripts
```

## 跑起来

**方式 A：开发模式（前后端分离，改代码热更新）**

```powershell
# 终端 1
cd server; npm run dev          # http://127.0.0.1:8787

# 终端 2
cd web; npm run dev             # http://127.0.0.1:5173（已配 /api 代理）
```

**方式 B：单端口（推荐日常用，跟上线一致）**

```powershell
cd web; npm run build
cd ..\server; npm start         # 直接访问 http://127.0.0.1:8787
```

后端会检测 `web/dist` 是否存在并托管它，所以 B 方式只有一个端口、也只有一个进程。

## 接真实模型

复制 `server\.env.example` 为 `server\.env`，填任意一项即可：

```dotenv
# DeepSeek（便宜，中文好）
LLM_PROVIDER=deepseek
DEEPSEEK_API_KEY=sk-xxxx

# 或 OpenAI
# LLM_PROVIDER=openai
# OPENAI_API_KEY=sk-xxxx

# 语音识别（不填则用浏览器识别；浏览器不支持时退回手动输入）
ASR_PROVIDER=groq
GROQ_API_KEY=gsk_xxxx
```

改完重启后端。前端顶栏的「演示模式」字样消失即为接入成功。

> TTS 说明：服务端走 Edge TTS（免费、无需 key）。部分网络下微软会返回 403，此时服务端 10 分钟内不再重试，前端自动降级到浏览器自带的 `speechSynthesis`——音色差一些，但不会哑。

## 冒烟测试

```powershell
cd server
node smoke.mjs      # 注册→开场→3 轮对话→复盘→卡片复习→二次开场记忆追问→TTS
```

## 已知本机限制（Windows + DSH 沙箱）

| 现象 | 原因 | 处理 |
|---|---|---|
| `vite build` 报 `spawn EPERM` | esbuild 需要起子进程，沙箱禁止 | 构建命令需在 danger-full-access 下执行 |
| npm 装包卡住/超时 | 官方源慢 | 加 `--registry=https://registry.npmmirror.com/` |
| npm 缓存写入被拒 | 默认缓存在 AppData | 加 `--cache <工作区内路径>` |
| Edge TTS 返回 403 | 本机网络被微软 CDN 拒绝 | 已做降级；上线到正常网络后自动恢复 |

## 目录速查

| 文件 | 作用 |
|---|---|
| `server/src/index.js` | 所有 HTTP 路由 |
| `server/src/personas.js` | 角色卡 + `buildSystemPrompt`（等级规则在这里） |
| `server/src/memory.js` | 三层记忆 + 情节抽取 |
| `server/src/relation.js` | 关系值结算（`award`） |
| `server/src/cards.js` | 表达卡 + SM-2 |
| `server/src/llm.js` | LLM 适配层（含 mock） |
| `server/src/tts.js` / `asr.js` | 语音适配层 |
| `web/src/views/Chat.vue` | 主界面（流式、语音、复盘） |
