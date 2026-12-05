# 字体合规说明

> 核查日期：2026-11-04 · 更新：2026-11-29（落地页新增内嵌字体）

## 结论

**本项目字体合规定期核查过，当前有一处内嵌字体：落地页的得意黑子集（OFL，合规）。**

- 落地页 `landing-cel.html` 内嵌一个子集化中文字体：`web/public/fonts/echo-display-subset.woff2`（约 77KB，详见下节）
- 其余页面仍全部使用**系统字体栈**，无内嵌、无外链字体
- `package.json` 里没有字体相关的 npm 运行时依赖

## 字体使用清单

项目全部使用**系统字体栈**：浏览器从用户操作系统中取字，网站不分发字体文件。
这种情况下，字体授权由操作系统提供，网站无需单独取得授权。

### 内嵌字体：得意黑子集（Echo Display）

| 项 | 说明 |
|---|---|
| 原字体 | **得意黑 Smiley Sans**（Oblique），v2.0.1，[atelier-anchor/smiley-sans](https://github.com/atelier-anchor/smiley-sans) |
| 授权 | **SIL Open Font License 1.1**（免费商用、可修改分发） |
| 内嵌形态 | 只保留落地页文案 + 桌宠台词库字符的**子集**（~638 字符，77KB），`font-display: swap` |
| 家族改名 | 子集以 `Echo Display` 名称声明（避免与原字体名冲突，OFL 谨慎起见） |
| 用途 | 仅落地页展示元素：主标题 / 副标题 / 引言 / 卡片标题 / 按钮 / 徽章 / 装饰字母 |
| 再生成 | `web/scripts/subset-landing-font.mjs`（改文案或加台词后重跑）；源字体 `web/scripts/_SmileySans-Oblique-src.woff2` |
| 为什么选它 | 中文无真斜体，原来靠 `skewX(-8deg)` 硬掰 + 900 伪粗；得意黑自带前倾斜体结构，一份文件解决三件事 |

| 字体名 | 授权 / 来源 | 用途 | 可商用 |
|---|---|---|---|
| Echo Display（得意黑子集） | SIL OFL 1.1，内嵌子集 | 落地页标题/展示 | ✅ |
| Inter | SIL Open Font License 1.1（免费开源） | 界面首选字体（仅声明，不分发文件） | ✅ |
| system-ui / sans-serif | 操作系统自带 | 兜底无衬线 | ✅ |
| Georgia / Times New Roman | 操作系统自带 | 英文衬线（`.prose-en`） | ✅ |
| PingFang SC（苹方） | macOS / iOS 自带 | 中文界面 | ✅ |
| Microsoft YaHei（微软雅黑） | Windows 自带 | 中文界面 | ✅ |
| Kaiti SC / KaiTi / STKaiti（楷体） | 系统自带 | 手写批注（`.hand`） | ✅ |

### Inter 授权依据

官网 <https://rsms.me/inter/> 明确说明：

> Inter is a free and open source font family. You are free to use this font in almost any way imaginable. Refer to the **SIL Open Font License 1.1** for exact details.

SIL OFL 1.1 允许商用、修改、分发，主要限制是「不得单独售卖字体本身」以及「修改版需沿用同名限制」。本项目**不内嵌、不分发** Inter 文件，仅把它作为 `font-family` 的优先项，因此完全不涉及这些限制。

## 已清理的无效字体

| 项 | 处理 |
|---|---|
| `Iowan Old Style` | **已移除**。Apple 付费系统字体，Windows 上不存在，属无效声明 |
| 未使用的 `@font-face` | 无（本来就没有） |
| 未使用的字体依赖包 | 无（本来就没有） |

## 后续注意事项

1. **不要**为了「统一外观」把 Inter 的 `.woff2` 打包进 `public/`——那才会引入体积和授权义务。当前用系统栈回退是最优解。
2. 如果将来确需内嵌中文字体（例如站酷快乐体、思源黑体），请：
   - 确认授权为 OFL / 免费商用（思源黑体 = SIL OFL 1.1，站酷系列 = 免费商用）
   - 只内嵌需要的字重，不要全字重打包
   - 用 `font-display: swap` 避免阻塞渲染
   - 在本文档补上来源链接与授权类型
3. **商业字体红线**：微软雅黑、苹方、方正系列若作为**内嵌字体文件**分发，需要商业授权；作为 `font-family` 依赖用户系统则不需要。本项目属于后者。

## 相关文件

- `web/src/style.css` — 字体声明与合规注释
- `web/tailwind.config.js` — `fontFamily` 配置
- `web/src/views/Vocab.vue` — 一处内联系统衬线（大数字展示）
