import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto'

const PREFIX = 'enc:v1:'

function key() {
  const material =
    process.env.ECHO_SECRET_KEY ||
    process.env.JWT_SECRET ||
    'echo-local-development-key-change-me'
  return createHash('sha256').update(`echo-secrets:${material}`).digest()
}

/** Encrypt a provider key before it is written to SQLite. */
export function sealSecret(value) {
  const text = String(value || '')
  if (!text || text.startsWith(PREFIX)) return text
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key(), iv)
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${PREFIX}${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`
}

/** Read old plaintext values and new encrypted values transparently. */
export function openSecret(value) {
  const text = String(value || '')
  if (!text || !text.startsWith(PREFIX)) return text
  try {
    const [ivText, tagText, bodyText] = text.slice(PREFIX.length).split('.')
    const decipher = createDecipheriv(
      'aes-256-gcm',
      key(),
      Buffer.from(ivText, 'base64url'),
    )
    decipher.setAuthTag(Buffer.from(tagText, 'base64url'))
    return Buffer.concat([
      decipher.update(Buffer.from(bodyText, 'base64url')),
      decipher.final(),
    ]).toString('utf8')
  } catch {
    return ''
  }
}
