<script setup lang="ts">
// 新手引导：第一次打开时出现，三步把「从哪儿开始」讲清楚。
//
// 为什么第一步必须是桌宠电话：它是这个站最不一样的功能，也是最容易上手的一个
// （不用想话题、全程中文）。新用户如果先看到一堆「跟读/听写」，很容易以为
// 这又是一个背单词网站就走了。
//
// 引导只自动弹一次，用 localStorage 按用户记；侧栏「新手引导」可以随时重看。

import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useApp } from '../stores/app'

const router = useRouter()
const route = useRoute()
const app = useApp()

const open = ref(false)
const step = ref(0)

const steps = [
  {
    tag: '核心特色',
    title: '先打个电话给她',
    lines: [
      '不用准备话题，中文随便聊。她像朋友一样接话，你随时可以打断。',
      '这是这个站最不一样的地方——先体验一次，比看十个功能介绍都清楚。',
    ],
    action: { label: '现在打个电话', to: '/call' },
  },
  {
    tag: '怎么开口',
    title: '想练英语，有三种方式',
    lines: [
      '自由对话：英文闲聊，说错了她回头再帮你改。',
      '情景对话：她演面试官、店员、房东，你去办一件真事。',
      '桌宠电话：中文热身，先把「敢开口」这一步迈过去。',
    ],
    action: { label: '看看功能总览', to: '/learn' },
  },
  {
    tag: '练完不丢',
    title: '说过的词，会自己留下来',
    lines: [
      '聊天时值得记的词会被自动挑进单词本，都带着你当时的原句。',
      '之后用单词拼写、句型卡复习；想练嘴，短句用「短句影子跟读」，长文本用「段落跟读」。',
    ],
    action: { label: '打开单词本', to: '/words' },
  },
]

const storeKey = computed(() => `echo.tour.v1.${app.me?.user?.id || 'anon'}`)

function seen() {
  try {
    return localStorage.getItem(storeKey.value) === '1'
  } catch {
    return true // 本地存储不可用时不再打扰
  }
}

function markSeen() {
  try {
    localStorage.setItem(storeKey.value, '1')
  } catch {
    /* 忽略 */
  }
}

// 等登录信息回来再判断：否则会先按 anon 记一次，换账号就不再弹了
watch(
  [() => app.me?.user?.id, () => route.path],
  ([id, path]) => {
    if (path === '/onboarding') {
      open.value = false
      return
    }
    if (id && !seen()) open.value = true
  },
  { immediate: true },
)

function onOpen() {
  step.value = 0
  open.value = true
}

onMounted(() => window.addEventListener('echo:open-tour', onOpen))
onBeforeUnmount(() => window.removeEventListener('echo:open-tour', onOpen))

function next() {
  if (step.value >= steps.length - 1) close()
  else step.value++
}

function back() {
  step.value = Math.max(0, step.value - 1)
}

function close() {
  open.value = false
  markSeen()
}

function jump(to: string) {
  close()
  router.push(to)
}
</script>

<template>
  <transition name="tour-fade">
    <div
      v-if="open"
      class="fixed inset-0 z-[90] flex items-center justify-center px-4"
      style="background: rgba(11, 20, 40, 0.42); backdrop-filter: blur(3px)"
      role="dialog"
      aria-modal="true"
      aria-label="新手引导"
      @click.self="close"
    >
      <div class="sheet w-full max-w-[440px] p-6 md:p-7">
        <div class="flex items-baseline justify-between mb-4">
          <span class="text-[10px] tracking-[0.2em] text-faint uppercase">{{ step + 1 }} / {{ steps.length }}</span>
          <button @click="close" class="text-[11.5px] text-faint hover:text-soft transition-colors">跳过</button>
        </div>

        <div class="flex items-center gap-2 mb-2">
          <span
            class="text-[10px] px-2 py-[2px] rounded-sm"
            style="background: rgba(168, 68, 44, 0.09); color: var(--accent)"
          >{{ steps[step].tag }}</span>
        </div>

        <h2 class="text-[21px] leading-snug text-ink">{{ steps[step].title }}</h2>

        <div class="mt-3 space-y-2">
          <p v-for="(l, i) in steps[step].lines" :key="i" class="text-[12.5px] text-soft leading-relaxed">
            {{ l }}
          </p>
        </div>

        <button
          @click="jump(steps[step].action.to)"
          class="btn-ink w-full h-11 text-[13.5px] mt-5"
        >
          {{ steps[step].action.label }}
        </button>

        <div class="flex items-center justify-between mt-3">
          <button
            @click="back"
            :disabled="step === 0"
            class="text-[11.5px] text-soft hover:text-ink transition-colors disabled:opacity-30"
          >
            ← 上一步
          </button>

          <div class="flex items-center gap-1.5">
            <span
              v-for="(s, i) in steps"
              :key="i"
              class="w-1.5 h-1.5 rounded-full transition-colors"
              :style="{ background: i === step ? 'var(--accent)' : 'var(--line)' }"
            ></span>
          </div>

          <button @click="next" class="text-[11.5px] text-ink hover:text-accent transition-colors">
            {{ step >= steps.length - 1 ? '知道了' : '下一步 →' }}
          </button>
        </div>
      </div>
    </div>
  </transition>
</template>

<style scoped>
.tour-fade-enter-active,
.tour-fade-leave-active {
  transition: opacity 0.18s ease;
}
.tour-fade-enter-from,
.tour-fade-leave-to {
  opacity: 0;
}
</style>
