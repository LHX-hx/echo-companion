<script setup lang="ts">
// 进门第一问：你学英语是为了什么？
//
// 为什么单独一页而不是塞进注册表单：
//   注册时人刚来，填了邮箱密码就想进去看看。目标问题需要一个「选中后能
//   看见后果」的场景——这里选完直接告诉她「你的场景/词汇会怎么变」，
//   比在注册表单里多塞一个下拉框有仪式感，也真的会被人认真填。
//
// 选完写入 profile.goals，之后场景排序、词汇提取权重都会往这偏。

import { ref, computed } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useApp } from '../stores/app'
import { api } from '../lib/api'
import { GOAL_SCENARIOS } from '../lib/goals'

const router = useRouter()
const route = useRoute()
const app = useApp()

const goals = ref<{ id: string; label: string; desc: string }[]>([])
const picked = ref('')
const busy = ref(false)

// 每个 id 对应的专属场景数（前端静态映射，与后端 GOAL_SCENARIOS 同步）
const sceneCount = computed(() => (GOAL_SCENARIOS[picked.value] || []).length)

const chosen = computed(() => goals.value.find((g) => g.id === picked.value))

import { onMounted } from 'vue'
onMounted(async () => {
  try {
    const r = await api.goals()
    goals.value = r.goals || []
  } catch {
    goals.value = [
      { id: 'cet46', label: '四六级', desc: '应试为主，校园与职场话题' },
      { id: 'kaoyan', label: '考研英语', desc: '复试口语、学术表达' },
      { id: 'zhuanshengben', label: '专升本', desc: '基础巩固 + 面试' },
      { id: 'travel', label: '出国旅游', desc: '机场酒店餐厅问路，用得上' },
      { id: 'work', label: '职场沟通', desc: '会议邮件汇报，站着能说' },
      { id: 'daily', label: '日常交流', desc: '生活里聊得起来' },
    ]
  }
})

async function confirm() {
  if (!picked.value || busy.value) return
  busy.value = true
  try {
    // goals 存 label（中文），后端 goalKeyOf 能从中文反解出 key
    const label = chosen.value?.label || picked.value
    await app.saveProfile({ goals: label })
    try { localStorage.setItem('echo.onboarded', '1') } catch { /* ignore */ }
    router.replace(String(route.query.next || '/today'))
  } finally {
    busy.value = false
  }
}

function skip() {
  try { localStorage.setItem('echo.onboarded', '1') } catch { /* ignore */ }
  router.replace(String(route.query.next || '/today'))
}
</script>

<template>
  <div class="flex-1 flex flex-col px-6 max-w-md mx-auto w-full safe-t overflow-y-auto no-scrollbar">
    <div class="flex-1 flex flex-col justify-center py-10">
      <p class="text-[10px] tracking-[0.24em] text-faint uppercase mb-2">One question</p>
      <h1 class="text-[24px] font-bold tracking-tight leading-tight">你学英语，是为了什么？</h1>
      <p class="mt-2 text-[12.5px] text-soft leading-relaxed">
        选一个。之后给你的场景、挑出来的词，都会往这个方向偏。
      </p>

      <div class="mt-6 space-y-2">
        <button
          v-for="g in goals"
          :key="g.id"
          @click="picked = g.id"
          class="w-full text-left rounded-xl px-4 py-3.5 transition-all flex items-center gap-3"
          :class="picked === g.id ? 'ring-1 ring-accent/70 bg-accent/[0.08]' : 'border border-line/70 hover:border-rule'"
        >
          <span class="flex-1 min-w-0">
            <span class="block text-[14px] text-ink">{{ g.label }}</span>
            <span class="block text-[11px] text-faint mt-0.5">{{ g.desc }}</span>
          </span>
          <span
            class="shrink-0 w-4 h-4 rounded-full border transition-colors"
            :class="picked === g.id ? 'border-accent bg-accent' : 'border-rule'"
          >
            <span v-if="picked === g.id" class="block w-1.5 h-1.5 rounded-full bg-page m-auto mt-[3px]"></span>
          </span>
        </button>
      </div>

      <!-- 选中后立刻看见后果：专属方案不是空话 -->
      <transition name="fade">
        <div v-if="chosen" class="mt-4 rounded-xl px-4 py-3 text-[11.5px] leading-relaxed slip">
          你的「{{ chosen.label }}」专属方案：{{ sceneCount }} 个专属场景排到最前面，
          生词本只挑对它有用的词，她也知道该跟你聊什么。
        </div>
      </transition>

      <button
        @click="confirm"
        :disabled="!picked || busy"
        class="mt-6 w-full h-12 rounded-xl btn-ink text-[15px] font-semibold disabled:opacity-40"
      >
        {{ busy ? '…' : chosen ? `按「${chosen.label}」开始` : '选一个开始' }}
      </button>
      <button @click="skip" class="mt-3 text-[11.5px] text-faint hover:text-soft self-center transition-colors">
        先跳过，以后再说
      </button>
    </div>

    <div class="pb-8 safe-b"></div>
  </div>
</template>

<style scoped>
.fade-enter-active, .fade-leave-active { transition: opacity .2s ease; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
</style>
