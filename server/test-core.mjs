import assert from 'node:assert/strict'
import { sealSecret, openSecret } from './src/secrets.js'
import { analyzeShadowing } from './src/stats.js'
import { isLikelyWordSpeech, providerOrderForPurpose } from './src/tts.js'
import { verifyOrigin } from './src/auth.js'

const sample = 'sk-test-secret-value'
const sealed = sealSecret(sample)
assert.notEqual(sealed, sample)
assert.equal(sealed.startsWith('enc:v1:'), true)
assert.equal(openSecret(sealed), sample)
assert.equal(openSecret('legacy-plain-key'), 'legacy-plain-key')

const shadow = analyzeShadowing(
  'I have been thinking about it all week',
  'I have thinking about this week',
)
assert.ok(shadow.score > 0 && shadow.score < 100)
assert.ok(shadow.missing.includes('been'))
assert.ok(shadow.extra.includes('this'))

assert.equal(isLikelyWordSpeech('agree'), true)
assert.equal(isLikelyWordSpeech('look forward to'), true)
assert.equal(isLikelyWordSpeech('I am agree with you.'), false)

assert.deepEqual(
  providerOrderForPurpose('word'),
  ['edge', 'baidu'],
  '单词朗读不能落到会返回无关语音的 iSpeech 演示通道',
)
assert.deepEqual(
  providerOrderForPurpose('en-practice'),
  ['edge', 'ispeech', 'baidu'],
  '句子和场景朗读仍保留原有的三级降级链',
)

assert.equal(
  verifyOrigin({
    headers: {
      origin: 'http://10.33.166.50:8789',
      host: '10.33.166.50:8789',
    },
  }),
  true,
  '局域网设备从当前站点自己的地址提交登录，应视为同源',
)
assert.equal(
  verifyOrigin({
    headers: {
      origin: 'https://evil.example',
      host: '10.33.166.50:8789',
    },
  }),
  false,
  '其他网站伪造来源时仍必须拒绝',
)

console.log('PASS core tests')
