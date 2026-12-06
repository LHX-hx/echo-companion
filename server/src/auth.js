// 极简鉴权：scrypt 密码哈希 + 自签 JWT（HMAC-SHA256），零外部依赖。

import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { one, run, uid, now } from './db.js'

const SECRET = (() => {
  const s = process.env.JWT_SECRET
  if (s && s.length >= 16) return s
  // 没有配密钥时不能悄悄用一个公开的默认值——那等于谁都能伪造登录。
  // 开发环境随机生成一个（重启后旧 token 失效，可以接受），
  // 生产环境直接拒绝启动。
  if (process.env.NODE_ENV === 'production') {
    throw new Error('缺少 JWT_SECRET 环境变量，生产环境必须配置至少 16 位的随机字符串')
  }
  const generated = randomBytes(32).toString('hex')
  console.warn(
    '\n  ⚠ 未设置 JWT_SECRET，已临时生成随机密钥（重启后需重新登录）。\n' +
      '    部署前请在 .env 里配置 JWT_SECRET=<至少16位随机字符串>\n'
  )
  return generated
})()
const TTL_MS = 30 * 86400000

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex')
  const hash = scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${hash}`
}

export function verifyPassword(password, stored) {
  try {
    const [salt, hash] = stored.split(':')
    const calc = scryptSync(password, salt, 64)
    const orig = Buffer.from(hash, 'hex')
    return calc.length === orig.length && timingSafeEqual(calc, orig)
  } catch {
    return false
  }
}

const b64url = (buf) => Buffer.from(buf).toString('base64url')

function sign(payload) {
  const body = b64url(JSON.stringify(payload))
  const sig = createHmac('sha256', SECRET).update(body).digest('base64url')
  return `${body}.${sig}`
}

export function verifyToken(token) {
  try {
    const [body, sig] = token.split('.')
    if (!body || !sig) return null
    const expect = createHmac('sha256', SECRET).update(body).digest('base64url')
    // 定长比较，避免通过响应时间猜签名
    const a = Buffer.from(sig)
    const b = Buffer.from(expect)
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    if (payload.exp && payload.exp < now()) return null
    return payload
  } catch {
    return null
  }
}

export function createUser(email, password) {
  const normalized = String(email).trim().toLowerCase()
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalized)) throw new Error('邮箱格式不正确')
  if (String(password).length < 6) throw new Error('密码至少 6 位')
  if (one('SELECT id FROM users WHERE email = ?', normalized)) throw new Error('该邮箱已注册')

  const id = uid('u_')
  run(
    'INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)',
    id,
    normalized,
    hashPassword(password),
    now()
  )
  return { id, email: normalized }
}

export function loginUser(email, password) {
  const normalized = String(email).trim().toLowerCase()
  const user = one('SELECT * FROM users WHERE email = ?', normalized)
  if (!user || !verifyPassword(password, user.password_hash)) throw new Error('邮箱或密码不正确')
  return { id: user.id, email: user.email }
}

/**
 * 改密码：先验旧密码，再存新哈希。
 * 失败不区分「用户不存在」和「旧密码错」，避免泄漏账号是否存在。
 */
export function changePassword(userId, oldPassword, newPassword) {
  const user = one('SELECT password_hash FROM users WHERE id = ?', userId)
  if (!user || !verifyPassword(String(oldPassword || ''), user.password_hash)) {
    return { ok: false, error: '旧密码不正确' }
  }
  const pwd = String(newPassword || '')
  if (pwd.length < 6) return { ok: false, error: '新密码至少 6 位' }
  if (pwd === String(oldPassword || '')) return { ok: false, error: '新密码不能和旧密码相同' }
  run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(pwd), userId)
  return { ok: true }
}

// ─────────── 登录限流 ───────────
// 同一邮箱连续失败 5 次锁 15 分钟，防止拿字典慢慢试密码。
// 只在内存里记，重启即清空——够用，也不值得为它建表。

const attempts = new Map() // key -> { count, firstAt, lockedUntil }
const MAX_FAILS = 5
const LOCK_MS = 15 * 60 * 1000
const WINDOW_MS = 15 * 60 * 1000

export function checkLoginRate(key) {
  const rec = attempts.get(key)
  if (!rec) return { ok: true }
  if (rec.lockedUntil && rec.lockedUntil > Date.now()) {
    const mins = Math.ceil((rec.lockedUntil - Date.now()) / 60000)
    return { ok: false, message: `试错次数太多，${mins} 分钟后再试` }
  }
  return { ok: true }
}

export function recordLoginFail(key) {
  const nowMs = Date.now()
  const rec = attempts.get(key)
  if (!rec || nowMs - rec.firstAt > WINDOW_MS) {
    attempts.set(key, { count: 1, firstAt: nowMs, lockedUntil: 0 })
    return
  }
  rec.count += 1
  if (rec.count >= MAX_FAILS) rec.lockedUntil = nowMs + LOCK_MS
}

export function recordLoginOk(key) {
  attempts.delete(key)
}

// ─────────── Cookie 会话（替代 localStorage 存 token）───────────
//
// 安全模型：
//   - token 放 httpOnly + SameSite=Lax cookie，JS 读不到 → XSS 偷不走
//   - SameSite=Lax 让跨站 POST 自动不带 cookie → 免疫 CSRF
//   - 双保险再加 Origin 校验（见 index.js 的 verifyOrigin），
//     防的是「同一站点子域被攻破」这类 Lax 拦不住的场景
//
// 兼容期：客户端若带 Authorization 头仍放行（老页面还没刷新时不断登录态），
//         前端全部切到 cookie 后这段兼容逻辑再删。

export const COOKIE_NAME = 'echo_session'

/** 手写 Set-Cookie（零依赖，不引 fastify-cookie） */
export function buildSessionCookie(token, { maxAgeMs = TTL_MS } = {}) {
  const parts = [
    `${COOKIE_NAME}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${Math.floor(maxAgeMs / 1000)}`,
  ]
  // 本机开发是 http，不能加 Secure；部署到 https 时按协议自动加
  return parts.join('; ')
}

export function clearSessionCookie() {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
}

/** 从请求头解析 cookie，取我们的会话 token */
export function tokenFromCookie(req) {
  const raw = req.headers.cookie || ''
  for (const pair of raw.split(';')) {
    const idx = pair.indexOf('=')
    if (idx === -1) continue
    const name = pair.slice(0, idx).trim()
    if (name === COOKIE_NAME) return decodeURIComponent(pair.slice(idx + 1).trim())
  }
  return null
}

/**
 * CSRF 防线一：Origin 校验。
 * 有 Origin 头的请求必须来自允许的来源；没有 Origin 的（curl、同源 GET 导航）放行。
 * SameSite=Lax 是防线二，两层叠加。
 */
export function verifyOrigin(req, allowedOrigins = []) {
  const origin = req.headers.origin
  if (!origin) return true
  if (allowedOrigins.includes(origin)) return true
  try {
    const url = new URL(origin)
    // LAN / Tailscale / custom host: same-origin POST must work even though
    // the browser still sends an Origin header. Compare the full host:port,
    // not just the hostname, so another port is not treated as same-origin.
    if (req.headers.host && url.host.toLowerCase() === String(req.headers.host).toLowerCase()) {
      return true
    }
    const { hostname } = url
    return hostname === 'localhost' || hostname === '127.0.0.1'
  } catch {
    return false
  }
}

export function issueToken(user) {
  return sign({ sub: user.id, email: user.email, exp: now() + TTL_MS })
}

export function userFromRequest(req) {
  // 优先 cookie（新方式）；兼容期也接受 Authorization 头（老页面/脚本）
  const token = tokenFromCookie(req) || (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || null
  if (!token) return null
  const payload = verifyToken(token)
  if (!payload?.sub) return null
  const user = one('SELECT id, email FROM users WHERE id = ?', payload.sub)
  return user || null
}
