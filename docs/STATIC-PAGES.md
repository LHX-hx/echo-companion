# 前端静态页面现状说明

> 整理日期：2026-11-04

## 当前入口

未登录访问 `/` 时由**服务端直出** `landing-cel.html`（已登录给 SPA，前端路由进 `/today`）。
分流逻辑在 `server/src/index.js` 的 onRequest 钩子（static 插件 `index: false`），
开发模式（Vite）仍是 SPA 启动后由 `main.ts` 路由守卫跳转。

## public/ 下的静态页

| 文件 | 状态 | 说明 |
|---|---|---|
| `landing-cel.html` | ✅ **当前生效** | 赛博朋克 + 赛璐璐落地页；Tailwind 已编译成静态 CSS 内联（不再走 CDN，编译配置见 `web/scripts/landing-tailwind.config.js`） |
| `landing.html` | 🟡 保留待定 | 后续做的「双页面」版首页，共用 `_cel.css` |
| `workspace.html` | 🟡 保留待定 | 配套的内部工作区，共用 `_cel.css` |
| `_cel.css` | 🟡 配套样式 | 上面两个页面共用的赛璐璐设计系统 |
| `landing-3d.html` | ❌ 已删除 | 更早的 3D 空间版，已废弃 |
| `landing-dark.html` | ❌ 已删除 | 最早的暗黑玻璃版，已废弃 |

## 注意

`landing.html` + `workspace.html` 是一套完整的「外部首页 + 内部工作区」方案，
但**目前没有接入路由**。如果用户希望切到这一套，需要改 `Landing.vue` 里的
`location.replace()` 指向 `/landing.html`，并在 `workspace.html` 的卡片上接好
真实的 Vue 路由跳转。

清理时未擅自删除，因为它们是完整可运行的成果，删了不可逆。
