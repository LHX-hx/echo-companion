import assert from 'node:assert/strict'
import { buildCallVoiceOptions, callServerVoice } from './src/lib/call-voices.ts'

const cloud = [
  { id: 'xiaoxiao', label: '晓晓', accent: 'zh-CN', accentName: '中文', desc: '温暖成熟' },
  { id: 'yunxi', label: '云希', accent: 'zh-CN', accentName: '中文', desc: '清爽大男孩' },
  { id: 'aria', label: 'Aria', accent: 'en-US', accentName: '美国', desc: '美式女声' },
  { id: 'andrew', label: 'Andrew', accent: 'en-US', accentName: '美国', desc: '美式男声' },
]

const zhOptions = buildCallVoiceOptions(cloud, [], 'zh')
assert.deepEqual(
  zhOptions.map((x) => x.value),
  ['cloud:xiaoxiao', 'cloud:yunxi'],
  '浏览器没有本机音色时，中文下拉仍应显示服务端音色',
)

const enOptions = buildCallVoiceOptions(cloud, [], 'en')
assert.deepEqual(
  enOptions.map((x) => x.value),
  ['cloud:aria', 'cloud:andrew'],
  '英文下拉应从服务端目录加载英文音色',
)

assert.equal(callServerVoice('cloud:xiaoyi'), 'xiaoyi')
assert.equal(callServerVoice(''), null)

console.log('PASS call voice catalog tests')
