// 零依赖 .env 加载：优先 process.env，其次 server/.env，最后仓库根 .env。
// 用 `node --env-file` 不方便（文件不存在会直接报错），这里手写一个最小解析。

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const candidates = [
  process.env.ENV_FILE,
  join(__dirname, '..', '.env'),
  join(__dirname, '..', '..', '.env'),
].filter(Boolean)

export function loadEnv() {
  for (const file of candidates) {
    if (!existsSync(file)) continue
    const text = readFileSync(file, 'utf8')
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim()
      if (!line || line.startsWith('#')) continue
      const eq = line.indexOf('=')
      if (eq === -1) continue
      const key = line.slice(0, eq).trim()
      let val = line.slice(eq + 1).trim()
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1)
      }
      if (key && process.env[key] === undefined) process.env[key] = val
    }
    return file
  }
  return null
}

export const envFile = loadEnv()
