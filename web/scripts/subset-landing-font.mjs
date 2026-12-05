/**
 * 落地页显示字体子集化:得意黑 Smiley Sans → public/fonts/echo-display-subset.woff2
 *
 * 为什么子集:全量 woff2 约 1.9MB,落地页只用到 ~230 个字符,
 * 子集后约 27KB。许可 SIL OFL 1.1,来源与合规说明见 docs/FONT-LICENSE.md。
 *
 * 什么时候要重跑:落地页文案改了,或 server/src/petlines.js 加了新台词
 * (出现子集外的新字符)。缺字会自动回退到系统字体,不会坏版,
 * 只是那一两个字不带走意黑的斜体味。
 *
 * 用法(在 web 目录下):
 *   node scripts/subset-landing-font.mjs
 *
 * 源字体:scripts/_SmileySans-Oblique-src.woff2(v2.0.1,@fontpkg/smiley-sans 打包)。
 * 需要全量字库时替换这个文件(比如升级到 2.6 版)即可,参数不用动。
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const htmlPath = join(here, '..', 'public', 'landing-cel.html')
const srcFont = join(here, '_SmileySans-Oblique-src.woff2')
const outFont = join(here, '..', 'public', 'fonts', 'echo-display-subset.woff2')
const charsFile = join(here, '_subset-chars.txt')

// 1. 抽字符:落地页 HTML(去 script/style/标签)+ 服务端桌宠台词库
//    —— 气泡台词是动态的,全量 54 句的字符都得进子集,否则缺字混排
let html = readFileSync(htmlPath, 'utf8')
html = html
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
const petlines = readFileSync(join(here, '..', '..', 'server', 'src', 'petlines.js'), 'utf8')
const extra =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 ，。！？·：；、（）—…！"#\$%&\'()*+,-./:;<=>?@[\\]^_`{|}~'
const chars = new Set((html + petlines + extra).replace(/\s+/g, ' ').split(''))
writeFileSync(charsFile, [...chars].join(''))

// 2. pyftsubset(fonttools + brotli:pip install fonttools brotli)
execFileSync('python', [
  '-m', 'fontTools.subset', srcFont,
  '--text-file=' + charsFile,
  '--flavor=woff2',
  '--layout-features=*',
  '--output-file=' + outFont,
], { stdio: 'inherit' })

const kb = (statSync(outFont).size / 1024).toFixed(1)
console.log(`✓ echo-display-subset.woff2  ${chars.size} 字符  ${kb}KB`)
