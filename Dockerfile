# ══════════════════════════════════════════════════════════════
# Echo 语伴 — 生产镜像（两阶段构建）
#
#   阶段 1 builder：装前端依赖 → vite build → 产出 web/dist
#   阶段 2 runtime：只装后端生产依赖 + 拷入 dist
#
# 基础镜像用 node:22 LTS：node:sqlite(DatabaseSync) 需要 >= 22.5，
# 且项目 engines 要求 >=22.5。
# ══════════════════════════════════════════════════════════════

# ─────────── 阶段 1：构建前端 ───────────
FROM node:22-bookworm-slim AS builder
WORKDIR /build/web

# 先拷依赖清单，利用层缓存（依赖不变就不重装）
COPY web/package.json web/package-lock.json* ./
RUN npm ci --ignore-scripts --registry=https://registry.npmmirror.com

COPY web/ ./
RUN npm run build


# ─────────── 阶段 2：运行时 ───────────
FROM node:22-bookworm-slim AS runtime

ENV NODE_ENV=production \
    PORT=8787 \
    DATA_DIR=/app/data \
    TZ=Asia/Shanghai

WORKDIR /app

# python3 + edge-tts：Edge 神经语音（最自然的免费音色）需要它。
# 没装也能跑 —— TTS 自动降级到 ispeech / 百度（机械感重）。
# 镜像体积代价约 +70MB。
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-pip \
    && pip3 install --no-cache-dir --break-system-packages edge-tts \
    && rm -rf /var/lib/apt/lists/*

# 后端依赖：单独一个目录装，避免和前端依赖混在一起
COPY server/package.json /app/deps/package.json
RUN cd /app/deps \
    && npm install --omit=dev --ignore-scripts --registry=https://registry.npmmirror.com \
    && mkdir -p /app/node_modules \
    && cp -r /app/deps/node_modules/. /app/node_modules/ \
    && rm -rf /app/deps

# 后端源码 + 前端构建产物
# index.js 里 distDir = join(__dirname,'..','..','web','dist') → /app/web/dist
COPY server/src /app/server/src
COPY server/package.json /app/server/package.json
COPY --from=builder /build/web/dist /app/web/dist

RUN mkdir -p /app/data \
    && groupadd --system --gid 1001 echo \
    && useradd --system --uid 1001 --gid echo echo \
    && chown -R 1001:1001 /app
VOLUME ["/app/data"]

USER 1001
EXPOSE 8787

# 健康检查用 node 自带 fetch，镜像里不用装 curl
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server/src/index.js"]
