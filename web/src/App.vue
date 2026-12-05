<script setup lang="ts">
import { onMounted, onBeforeUnmount, computed, ref } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import { useApp } from './stores/app'
import TabBar from './components/TabBar.vue'
import AppShell from './components/AppShell.vue'
import WhalePet from './components/WhalePet.vue'

const app = useApp()
const route = useRoute()
const appError = ref('')
function onAppError(e: Event) {
  appError.value = String((e as CustomEvent).detail?.message || '页面出了点问题，请再试一次。')
}
onMounted(() => {
  window.addEventListener('echo:app-error', onAppError)
  app.boot()
})
onBeforeUnmount(() => window.removeEventListener('echo:app-error', onAppError))

// 登录后的所有页面都套同一套外壳：否则从左栏点进 /words，左栏会消失
const shelled = computed(
  () => app.authed && !['landing', 'auth'].includes(String(route.name || ''))
)

// 通话页是全屏沉浸，不显示底栏/桌宠；其余页面（含登录页）都显示鲸鱼娘
const immersive = computed(() => route.path === '/call')
</script>

<template>
  <div class="h-full flex flex-col overflow-hidden" style="background: transparent">
    <div
      v-if="appError"
      class="fixed left-1/2 top-4 -translate-x-1/2 z-[120] max-w-[92vw] px-4 py-3 rounded-xl border border-red-300/30 bg-[#2a1420] text-[13px] text-red-100 shadow-xl flex items-center gap-3"
      role="alert"
    >
      <span>{{ appError }}</span>
      <button class="text-red-200/70 hover:text-white" aria-label="关闭错误提示" @click="appError = ''">×</button>
    </div>
    <div v-if="!app.ready" class="flex-1 grid place-items-center">
      <div class="flex flex-col items-center gap-4">
        <div class="w-12 h-12 rounded-2xl grid place-items-center text-[20px] font-black text-deep breathe"
             style="background: linear-gradient(150deg, #fff, #b9c6e8); box-shadow: 0 18px 40px -16px rgba(190,205,255,.9)">E</div>
        <div class="text-[10px] text-soft/60 tracking-[0.3em] uppercase">echo…</div>
      </div>
    </div>

    <template v-else>
      <AppShell v-if="shelled">
        <RouterView v-slot="{ Component }">
          <transition name="fade" mode="out-in">
            <component :is="Component" :key="route.path" />
          </transition>
        </RouterView>
      </AppShell>

      <div v-else class="flex-1 flex flex-col min-h-0">
        <RouterView v-slot="{ Component }">
          <transition name="fade" mode="out-in">
            <component :is="Component" :key="route.path" />
          </transition>
        </RouterView>
      </div>

      <!-- 手机上底栏对所有登录页都在（通话页除外），二级页也能一键回主导航 -->
      <TabBar v-if="shelled && !immersive" />
      <WhalePet v-if="!immersive" />
    </template>
  </div>
</template>
