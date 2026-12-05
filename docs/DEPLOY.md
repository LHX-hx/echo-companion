# Echo 语伴 — 上线部署指南

> 更新日期：2026-11-05
>
> 结论先说：**这个项目可以直接上线**，前端静态页 + 后端 Fastify + SQLite，
> 单进程、单端口（8787），没有 Redis / MySQL / 消息队列等外部依赖。
> 唯一的硬要求是 **HTTPS**（麦克风需要）。

---

## 一、上线前必须知道的三件事

### 1. 必须 HTTPS

`navigator.mediaDevices.getUserMedia`（语音输入）**只在 HTTPS 下可用**。
用 `http://IP:8787` 打开，页面能看、文字能聊，但**按住说话会没反应**。
另外登录 token 存在 localStorage，http 明文传输也不安全。

### 2. `CORS_ORIGINS` 必须填

后端有 CSRF 防护：所有 POST/PUT/DELETE 只要带 `Origin` 头，来源必须在
`CORS_ORIGINS` 白名单里，否则 **403**。不填的话只放行 localhost，
线上用户所有写操作都会失败。

```dotenv
CORS_ORIGINS=https://echo.example.com
```

多个域名用逗号分隔。填的必须是**用户浏览器地址栏里看到的那个完整地址**（含协议、不含路径）。

### 3. `JWT_SECRET` 必须填

生产环境（`NODE_ENV=production`）不设会**直接拒绝启动**，这是刻意的：
默认密钥等于任何人都能伪造登录 token。

```bash
openssl rand -hex 32
```

---

## 二、最快的上线方式（Docker Compose，推荐）

### 准备

| 项 | 要求 |
|---|---|
| 服务器 | 1 核 1G 就够（SQLite + Node，很轻） |
| 系统 | Linux（Debian/Ubuntu），装好 Docker + Compose |
| 域名 | 一个解析到服务器 IP 的域名 |
| 证书 | Let's Encrypt 免费，certbot 自动续期 |

### 步骤

```bash
# 1. 把项目弄到服务器上（git clone / scp 都行）
cd echo-companion

# 2. 建配置
cp .env.production.example server/.env
nano server/.env
#    必填：JWT_SECRET、CORS_ORIGINS
#    选填：DEEPSEEK_API_KEY（不填就 mock 模式）

# 3. 生成密钥
openssl rand -hex 32        # 把输出粘到 JWT_SECRET

# 4. 起服务（首次会构建镜像，约 2-5 分钟）
docker compose up -d --build

# 5. 看日志确认
docker compose logs -f echo
#    应看到： Echo 语伴 server → http://127.0.0.1:8787
#    以及 LLM: deepseek 或 mock
```

### 配 HTTPS（宿主机 Nginx）

```bash
sudo apt install nginx certbot python3-certbot-nginx -y
sudo cp deploy/nginx.conf /etc/nginx/conf.d/echo.conf
# 把里面的 echo.example.com 改成你的域名
sudo nano /etc/nginx/conf.d/echo.conf
sudo certbot --nginx -d echo.example.com
sudo nginx -t && sudo systemctl reload nginx
```

访问 `https://echo.example.com`。

---

## 三、不用 Docker 也行（裸 Node）

```bash
# 要求 Node >= 22.5（node:sqlite 需要）
node --version

cd web
npm ci --ignore-scripts
npm run build                  # 产出 web/dist

cd ../server
npm install --omit=dev --ignore-scripts
NODE_ENV=production \
JWT_SECRET=<随机串> \
CORS_ORIGINS=https://echo.example.com \
DATA_DIR=/var/lib/echo/data \
PORT=8787 \
node src/index.js
```

配 systemd 保活（示例 `/etc/systemd/system/echo.service`）：

```ini
[Unit]
Description=Echo Companion
After=network.target

[Service]
Type=simple
WorkingDirectory=/opt/echo-companion/server
EnvironmentFile=/opt/echo-companion/server/.env
Environment=NODE_ENV=production
ExecStart=/usr/bin/node src/index.js
Restart=always
RestartSec=5
User=echo

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl enable --now echo
```

---

## 四、部署后自检清单

```bash
# 1. 健康检查
curl https://echo.example.com/api/health
#    期望：{"ok":true,"llm":"deepseek",...}

# 2. 首页能开
curl -I https://echo.example.com/          # 200

# 3. 静态页（落地页）能开
curl -I https://echo.example.com/landing-cel.html   # 200

# 4. 注册登录能通（写操作，验证 CSRF 没误伤）
curl -X POST https://echo.example.com/api/auth/register \
  -H 'Content-Type: application/json' \
  -H 'Origin: https://echo.example.com' \
  -d '{"email":"a@b.com","password":"12345678"}'
#    期望：{"token":...}，不能是 403
```

浏览器里再验一遍：
- [ ] 首页立绘显示
- [ ] 注册 / 登录
- [ ] 发一条消息，AI 有回复
- [ ] 点「听」有声音
- [ ] **按住说话有反应**（这条只有 HTTPS 才有）
- [ ] 设置页能打开、音色能切换

---

## 五、数据与备份

所有数据在一个 SQLite 文件里：`/app/data/echo.db`（compose 的 volume `echo-data`）。

```bash
# 备份
docker compose exec echo sh -c 'cp /app/data/echo.db /app/data/backup.db'
docker cp echo-companion:/app/data/backup.db ./echo-backup-$(date +%F).db

# 或直接宿主机备份 volume
docker run --rm -v echo-companion_echo-data:/d -v $PWD:/b alpine \
  cp /d/echo.db /b/echo-backup.db
```

建议加个 cron 每天备份一次。

---

## 六、常见坑

| 现象 | 原因 | 解决 |
|---|---|---|
| 按麦克风没反应 | 用了 http | 上 HTTPS |
| 所有 POST 403 | 没填 `CORS_ORIGINS` | 填对外域名 |
| 服务起不来，报 JWT_SECRET | 生产环境必填 | `openssl rand -hex 32` |
| 对话像自动回复 | 没配模型 key | 填 `DEEPSEEK_API_KEY`，或接受 mock |
| SSE 回复卡住不吐字 | Nginx 开了 `proxy_buffering` | 配置里已 `off` |
| 改了代码没生效 | 浏览器缓存旧 JS | 本项目已关 PWA / 强制 no-store |
| 桌宠没声音 | 本地 GPT-SoVITS 没部署 | 不部署也能用（走免费云端 TTS） |
| 桌面宠物音色想用本地 | 需另起 GPT-SoVITS | 见 `D:\项目\gpt-sovits\部署清单.md` |

---

## 七、成本与规模

| 项 | 说明 |
|---|---|
| 服务器 | 1核1G 云服务器，约 30-60 元/月 |
| 域名 | 约 50 元/年 |
| HTTPS 证书 | Let's Encrypt 免费 |
| 语音合成 | 免费公共通道，无需 key |
| 语音识别 | 浏览器自带，无需 key |
| 翻译 | MyMemory 免费接口 |
| **对话模型** | **唯一按量付费项**。让用户去「设置 → 用谁的模型」填自己的 key 可分摊成本 |

### 关于「让用户自带 key」

设置页已有「用谁的模型」分节。用户填的 key 只存在**你自己服务器的数据库**里
（`user_settings` 表），接口只回传脱敏后的 `sk-****cdef`，不会明文外泄。

⚠️ 但如果面向不特定公众开放，替用户保管 API key 有合规风险。
更稳妥的做法是**只用自己的 key**（接受成本），或在服务条款里写清楚。

---

## 八、相关文件

| 文件 | 用途 |
|---|---|
| `Dockerfile` | 两阶段构建镜像 |
| `docker-compose.yml` | 单机编排 + 数据卷 |
| `.dockerignore` | 排除依赖/数据/日志 |
| `.env.production.example` | 生产配置模板 |
| `deploy/nginx.conf` | HTTPS 反代模板 |
| `server/.env.example` | 开发环境配置说明 |
| `docs/API-ROUTES.md` | 全部接口清单 |
| `docs/FONT-LICENSE.md` | 字体合规说明 |
