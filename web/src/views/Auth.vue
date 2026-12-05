<script setup lang="ts">
import { ref } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useApp } from '../stores/app'
import { whaleCall } from '../lib/whale'

const router = useRouter()
const route = useRoute()
const app = useApp()

const mode = ref<'login' | 'register'>('register')
const email = ref('')
const password = ref('')
const err = ref('')
const busy = ref(false)

// 你开始输入时，她凑近“听”
function onFieldFocus() {
  whaleCall('petListen')
}

async function submit() {
  err.value = ''
  busy.value = true
  try {
    if (mode.value === 'register') await app.register(email.value, password.value)
    else await app.login(email.value, password.value)
    // 新注册的用户先问目标（只问一次）；老用户直接进今天
    if (mode.value === 'register') {
      router.replace({ path: '/onboarding', query: { next: String(route.query.next || '/today') } })
    } else {
      router.replace(String(route.query.next || '/today'))
    }
  } catch (e: any) {
    err.value = e.message || '出错了'
    // 登录/注册失败时轻声鼓励，动作优先级低于任何答题反馈
    whaleCall('petEncourage', '别急，先看看邮箱和密码有没有打错。')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="flex-1 flex flex-col px-7 max-w-md mx-auto w-full safe-t overflow-y-auto no-scrollbar">
    <button @click="router.back()" class="mt-6 self-start w-10 h-10 rounded-lg text-soft hover:text-ink text-base transition-colors" aria-label="返回">←</button>

    <div class="flex-1 flex flex-col justify-center py-8">
      <!-- 与首页一致的横排字标 -->
      <div class="flex items-center gap-3 mb-7">
        <span class="w-1.5 h-10 rounded-full" style="background: var(--accent)"></span>
        <div>
          <span class="block text-[22px] font-black tracking-[0.14em] text-ink">ECHO</span>
          <span class="block text-[10px] tracking-[0.24em] text-faint uppercase">English speaking companion</span>
        </div>
      </div>

      <h1 class="text-[30px] font-bold tracking-tight leading-tight">
        {{ mode === 'register' ? '先留个名字' : '欢迎回来' }}
      </h1>
      <p class="mt-2 text-[14px] text-soft leading-relaxed">
        {{ mode === 'register' ? '她不会知道你的密码，只会记住你告诉过她的事。' : 'Nova 应该记得你。' }}
      </p>

      <form @submit.prevent="submit" class="mt-8 space-y-3">
        <input
          v-model="email"
          type="email"
          required
          placeholder="邮箱"
          autocomplete="email"
          class="w-full h-12 px-4 rounded-xl outline-none transition-colors text-[15px]"
          @focus="onFieldFocus"
        />
        <input
          v-model="password"
          type="password"
          required
          minlength="6"
          placeholder="密码（至少 6 位）"
          :autocomplete="mode === 'register' ? 'new-password' : 'current-password'"
          class="w-full h-12 px-4 rounded-xl outline-none transition-colors text-[15px]"
          @focus="onFieldFocus"
        />
        <p v-if="err" class="text-[12px] text-warm px-1">{{ err }}</p>

        <button
          type="submit"
          :disabled="busy"
          class="w-full h-12 rounded-xl btn-ink text-[15px] font-semibold disabled:opacity-45"
        >
          {{ busy ? '…' : mode === 'register' ? '开始' : '登录' }}
        </button>
      </form>

      <button
        @click="mode = mode === 'register' ? 'login' : 'register'; err = ''"
        class="mt-5 text-[12px] text-soft hover:text-ink transition-colors self-center"
      >
        {{ mode === 'register' ? '已有账号，去登录' : '还没有账号，注册一个' }}
      </button>

      <!-- 静态落地页没走 Vue Router，用普通链接 -->
      <a
        href="/landing-cel.html"
        class="mt-3 text-[11.5px] text-faint hover:text-ink transition-colors self-center"
      >← 看看首页</a>
    </div>

    <div class="pb-8 safe-b"></div>
  </div>
</template>
