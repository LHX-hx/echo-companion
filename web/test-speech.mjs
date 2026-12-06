import assert from 'node:assert/strict'
import { isLikelyWordSpeech, speakWord } from './src/lib/speech.ts'

assert.equal(typeof speakWord, 'function')
assert.equal(isLikelyWordSpeech('agree'), true)
assert.equal(isLikelyWordSpeech('look forward to'), true)
assert.equal(isLikelyWordSpeech('I am agree with you.'), false)
assert.equal(isLikelyWordSpeech("don't"), true)

console.log('PASS speech separation tests')
