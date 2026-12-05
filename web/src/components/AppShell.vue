<script setup lang="ts">
// 应用外壳。
//
// 一个页面「空不空」，八成是外壳决定的，不是页面本身：
// 手机竖屏时内容自然填满；一放到桌面，同样的内容缩在中间一条，
// 两边全白 → 看起来像没做完。
//
// 所以外壳分两套布局，用同一份内容：
//   < md  单列，底栏三个页签，像在手机上用
//   >=md  左侧常驻目录（连续翻页的笔记本），右边内容按页宽自适应
//
// 左栏还有个副作用：/today /memory /profile /providers /call 这些
// 以前只能从「更多」菜单进的页面，现在有稳定入口了。

import { ref, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../lib/api'
import { useApp } from '../stores/app'
import NotifyBell from './NotifyBell.vue'
import GuideTour from './GuideTour.vue'

const route = useRoute()
const router = useRouter()
const app = useApp()

/** 左侧目录：名称按「一看就懂」排，桌宠电话是核心特色，单独标记 */
const nav = [
  { to: '/today', label: '今日学习', en: 'today' },
  { to: '/chat', label: '自由对话', hint: '· 英语闲聊', en: 'talk' },
  { to: '/call', label: '桌宠电话', hint: '· 先试这个', en: 'call', hot: true },
  { to: '/learn', label: '功能总览', en: 'contents' },
  { to: '/plan', label: '学习计划', en: 'plan' },
  { to: '/vocab', label: '词汇测评', en: 'vocab' },
  { to: '/words', label: '单词本', en: 'words' },
  { to: '/cards', label: '句型卡', en: 'cards' },
  { to: '/shadow', label: '段落跟读', hint: '· 长文本进阶', en: 'shadow', query: { mode: 'paragraph' } },
  { to: '/dictation', label: '单词拼写', en: 'spell' },
  { to: '/listening', label: '听力练习', en: 'listening' },
  { to: '/scenario', label: '情景对话', en: 'scene' },
  { to: '/stats', label: '学习复盘', en: 'days' },
  { to: '/letters', label: '每周一信', en: 'letters' },
  { to: '/friends', label: '一起学习', en: 'friends' },
]

/** 点导航：有 query 的带上 query（跟读页靠它切到段落模式） */
function go(n: { to: string; query?: Record<string, string> }) {
  router.push(n.query ? { path: n.to, query: n.query } : n.to)
}

/** 页面自己声明要宽还是窄，不靠猜 */
const width = computed(() => (route.meta.wide ? 'max-w-[1120px]' : 'max-w-[800px]'))

/** 高亮：子页面归到父级 */
const isActive = (to: string) => {
  if (to === '/chat') return ['/chat', '/call'].includes(route.path)
  return route.path === to
}

/** 给 cards / words 显示到期角标 */
function navDue(to: string): number {
  if (to === '/cards') return app.cards?.due || 0
  if (to === '/words') return app.me?.words?.due || 0
  return 0
}

const unread = ref(0)

onMounted(async () => {
  if (!app.authed) return
  try {
    const r = await api.notifyPending()
    unread.value = r.unread || 0
  } catch {
    /* 通知不重要，失败就算了 */
  }
})

const letters = computed(() => 'abcdefghijklmnopqrstuvwxyz'.slice(0, nav.length).split(''))

/** 侧栏「新手引导」：让弹窗重新出现 */
function openTour() {
  window.dispatchEvent(new CustomEvent('echo:open-tour'))
}
</script>

<template>
  <div class="h-full flex overflow-hidden">
    <!-- ── 桌面左栏：一列书签，像本子侧面贴的标签 ── -->
    <aside
      class="hidden md:flex shrink-0 w-[208px] flex-col border-r border-line/70"
      style="background: var(--sidebar)"
    >
      <div class="px-5 pt-6 pb-4 flex items-start justify-between gap-2">
        <button @click="router.push('/today')" class="block text-left">
          <span class="text-[17px] tracking-tight text-ink">Echo</span>
          <span class="block text-[10.5px] tracking-[0.22em] text-faint uppercase mt-0.5">语伴</span>
        </button>
        <NotifyBell />
      </div>

      <div class="px-4">
        <div class="rule-dashed mb-2"></div>
      </div>

      <nav class="flex-1 overflow-y-auto no-scrollbar px-2 pb-3">
        <button
          v-for="(n, i) in nav"
          :key="n.to"
          @click="go(n)"
          class="group w-full flex items-center gap-3 px-3 py-[8px] rounded-lg text-left transition-colors relative"
          :class="isActive(n.to) ? 'bg-[rgba(236,235,255,0.08)] text-ink font-medium' : n.hot ? 'text-ink hover:bg-[rgba(138,86,230,0.14)]' : 'text-soft hover:bg-[rgba(138,86,230,0.14)] hover:text-ink'"
        >
          <span
            v-if="isActive(n.to)"
            class="absolute -left-2 top-1/2 -translate-y-1/2 w-[4px] h-6 rounded-full"
            style="background: var(--accent); box-shadow: 0 0 6px rgba(255, 210, 77, 0.35)"
          ></span>
          <span class="hand text-[12px] text-faint/80 w-3 shrink-0">{{ letters[i] }}</span>
          <span v-if="n.hint" class="flex-1 min-w-0 leading-tight">
            <span class="text-[14px] block truncate" :style="n.hot ? 'color: var(--accent)' : ''">{{ n.label }}</span>
            <span class="text-[10.5px] block truncate" :class="n.hot ? '' : 'text-soft'" :style="n.hot ? 'color: var(--accent); opacity:.78' : ''">{{ n.hint }}</span>
          </span>
          <span v-else class="text-[14px] flex-1 truncate">{{ n.label }}</span>
          <!-- 核心特色角标 -->
          <span
            v-if="n.hot"
            class="text-[9px] leading-none px-2 py-[3px] rounded-full shrink-0"
            style="background: rgba(255, 210, 77, 0.16); color: var(--accent)"
          >特色</span>
          <!-- due 数字角标：cards 和 words 有到期数才显示 -->
          <span
            v-if="navDue(n.to) > 0"
            class="text-[10px] leading-none px-1.5 py-0.5 rounded-full bg-red-500 text-white shrink-0"
          >{{ navDue(n.to) }}</span>
        </button>
      </nav>

      <!-- 左下角：她记得的 / 设置。和主导航用同一套按钮样式（图标 + 文字），不再是纯文字小字 -->
      <div class="shrink-0 px-2 pb-2">
        <div class="rule-dashed mx-2 mb-2.5"></div>

        <!-- 新手引导：随时能重看，不占主导航 -->
        <button
          @click="openTour"
          class="group w-full flex items-center gap-3 px-3 py-[8px] rounded-lg text-left transition-colors text-soft hover:bg-[rgba(138,86,230,0.14)] hover:text-ink"
        >
          <svg
            class="w-[15px] h-[15px] shrink-0"
            style="color: var(--faint)"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M9.6 9.2a2.5 2.5 0 1 1 3.6 2.3c-.8.4-1.2 1-1.2 1.9" />
            <path d="M12 17.2h.01" />
          </svg>
          <span class="text-[14px] flex-1 truncate">新手引导</span>
        </button>

        <button
          v-for="x in [
            { to: '/memory', label: '她记得的', icon: 'memory' },
            { to: '/settings', label: '设置', icon: 'gear' },
          ]"
          :key="x.to"
          @click="router.push(x.to)"
          class="group w-full flex items-center gap-3 px-3 py-[8px] rounded-lg text-left transition-colors relative"
          :class="isActive(x.to) ? 'bg-[rgba(236,235,255,0.08)] text-ink font-medium' : 'text-soft hover:bg-[rgba(138,86,230,0.14)] hover:text-ink'"
        >
          <span
            v-if="isActive(x.to)"
            class="absolute -left-2 top-1/2 -translate-y-1/2 w-[4px] h-6 rounded-full"
            style="background: var(--accent); box-shadow: 0 0 6px rgba(255, 210, 77, 0.35)"
          ></span>

          <!-- 和主导航一样：16px 线性图标，冰蓝色，跟着文字变亮 -->
          <svg
            class="w-[15px] h-[15px] shrink-0"
            :style="{ color: isActive(x.to) ? 'var(--accent)' : 'var(--faint)' }"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <!-- 她记得的：一本带书签的册子 -->
            <template v-if="x.icon === 'memory'">
              <path d="M5 4.5h11l3 3v12H5z" />
              <path d="M8.5 9h6.5M8.5 12.5h6.5M8.5 16h4" />
            </template>
            <!-- 设置：同心环 + 四向刻度 -->
            <template v-else>
              <circle cx="12" cy="12" r="3.2" />
              <path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6" />
            </template>
          </svg>

          <span class="text-[14px] flex-1 truncate">{{ x.label }}</span>
        </button>

        <p class="hand text-[11.5px] text-faint/80 leading-relaxed px-3 pt-2">
          {{ app.companion?.name || 'Nova' }} 也在这儿
        </p>
      </div>
    </aside>

    <!-- ── 内容列：宽度由页面在路由上声明，页面自己不再写 max-w ── -->
    <main class="flex-1 flex flex-col min-w-0 overflow-hidden">
      <div class="flex-1 flex flex-col min-h-0 overflow-hidden">
        <div class="flex-1 flex flex-col min-h-0 mx-auto w-full" :class="width">
          <slot />
        </div>
      </div>
    </main>

    <!-- 首次打开的新手引导：优先推荐桌宠电话 -->
    <GuideTour />
  </div>
</template>
