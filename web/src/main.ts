import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHistory } from 'vue-router'
import App from './App.vue'
import './style.css'

import Auth from './views/Auth.vue'
import Onboarding from './views/Onboarding.vue'
import Today from './views/Today.vue'
import Chat from './views/Chat.vue'
import Learn from './views/Learn.vue'
import Plan from './views/Plan.vue'
import Scenario from './views/Scenario.vue'
import Words from './views/Words.vue'
import Dictation from './views/Dictation.vue'
import Shadow from './views/Shadow.vue'
import Listening from './views/Listening.vue'
import Vocab from './views/Vocab.vue'
import Stats from './views/Stats.vue'
import Cards from './views/Cards.vue'
import Memory from './views/Memory.vue'
import Settings from './views/Settings.vue'
import Call from './views/Call.vue'
import Friends from './views/Friends.vue'
import Letters from './views/Letters.vue'
import { verifySession } from './lib/api'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    // 「/」不直接 redirect：要先问服务器登录态，交给下面的守卫处理
    { path: '/', component: { render: () => null } },
    { path: '/auth', name: 'auth', component: Auth },
    // 进门第一问：你学英语是为了什么（注册后先到这里）
    { path: '/onboarding', name: 'onboarding', component: Onboarding, meta: { auth: true } },
    { path: '/today', name: 'today', component: Today, meta: { auth: true, tab: true, wide: true } },
    { path: '/chat', name: 'chat', component: Chat, meta: { auth: true, tab: true } },
    { path: '/learn', name: 'learn', component: Learn, meta: { auth: true, tab: true, wide: true } },
    { path: '/plan', name: 'plan', component: Plan, meta: { auth: true, tab: true, wide: true } },
    { path: '/scenario', name: 'scenario', component: Scenario, meta: { auth: true, wide: true } },
    { path: '/words', name: 'words', component: Words, meta: { auth: true, wide: true } },
    { path: '/dictation', name: 'dictation', component: Dictation, meta: { auth: true, wide: true } },
    { path: '/shadow', name: 'shadow', component: Shadow, meta: { auth: true, wide: true } },
    { path: '/stats', name: 'stats', component: Stats, meta: { auth: true, tab: true, wide: true } },
    { path: '/friends', name: 'friends', component: Friends, meta: { auth: true, wide: true } },
    { path: '/letters', name: 'letters', component: Letters, meta: { auth: true, wide: true } },
    { path: '/cards', name: 'cards', component: Cards, meta: { auth: true, wide: true } },
    { path: '/memory', name: 'memory', component: Memory, meta: { auth: true, wide: true } },
    // 设置：角色/声音、API 接入、资料、桌宠，全收在一个入口
    { path: '/settings', name: 'settings', component: Settings, meta: { auth: true, wide: true } },
    // 旧地址保留，别让收藏的链接 404
    { path: '/profile', redirect: (to) => ({ path: '/settings', query: { ...to.query, tab: 'account' } }) },
    { path: '/providers', redirect: (to) => ({ path: '/settings', query: { ...to.query, tab: 'keys' } }) },
    { path: '/call', name: 'call', component: Call, meta: { auth: true } },
    { path: '/listening', name: 'listening', component: Listening, meta: { auth: true, wide: true } },
    { path: '/vocab', name: 'vocab', component: Vocab, meta: { auth: true } },
  ],
  scrollBehavior: () => ({ top: 0 }),
})

/**
 * 登录守卫：进入带 meta.auth 的页面前，先向服务器确认会话是否有效。
 * 本地 token / “来过”标记都可能过期或伪造，不能再作为放行依据。
 * verifySession 只缓存成功结果，所以刚注册完的那次导航会重新校验并通过。
 */
router.beforeEach(async (to) => {
  // 根路径：已登录进主页，未登录去静态落地页（非 SPA 路由，需整页跳转）
  if (to.path === '/') {
    if (await verifySession()) return { path: '/today' }
    location.replace('/landing-cel.html')
    return false
  }
  if (!to.meta.auth) return true
  if (await verifySession()) return true
  return { name: 'auth', query: { next: to.fullPath } }
})

const app = createApp(App)
app.config.errorHandler = (error, _instance, info) => {
  console.error('[Echo UI]', info, error)
  window.dispatchEvent(
    new CustomEvent('echo:app-error', {
      detail: { message: '页面刚才出了点小问题，可以再试一次。' },
    }),
  )
}
window.addEventListener('unhandledrejection', (event) => {
  console.error('[Echo async]', event.reason)
  window.dispatchEvent(
    new CustomEvent('echo:app-error', {
      detail: { message: '这次请求没有完成，检查网络后再试。' },
    }),
  )
})

app.use(createPinia()).use(router).mount('#app')

/**
 * 显示偏好：动效与字号。
 * 设置页写 localStorage，这里在启动时恢复，刷新后依然生效。
 */
function applyDisplayPrefs() {
  try {
    const reduce = localStorage.getItem('echo.reduceMotion') === '1'
    document.documentElement.classList.toggle('reduce-motion', reduce)
    const large = localStorage.getItem('echo.fontScale') === 'large'
    document.documentElement.style.setProperty('--ui-scale', large ? '1.08' : '1')
  } catch {
    /* 隐私模式下 localStorage 可能不可用，忽略即可 */
  }
}
applyDisplayPrefs()
