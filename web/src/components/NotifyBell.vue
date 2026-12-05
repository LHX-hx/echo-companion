<script setup lang="ts">
// 铃铛：她主动找你说话的那几条。
//
// 不弹窗、不红点催促。打开时如果真有话说，就带上一条系统通知（用户授权过才发）。
// 没授权也照样能用——数字就挂在铃上。

import { ref, onMounted, onBeforeUnmount, computed } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../lib/api'

const router = useRouter()

const open = ref(false)
const items = ref<any[]>([])
const notified = ref(false)

/** 浏览器支持通知、且还没授权过，才显示「让浏览器也提醒我」 */
const canAsk = ref(false)

const count = computed(() => items.value.length)

// 轮询定时器：在顶层声明，卸载时一定能清掉
let pollTimer: any = null

onMounted(() => {
  canAsk.value = 'Notification' in window && Notification.permission === 'default'
  refresh()
  // 隔一会儿再看一次：长时间开着网页也不会漏掉
  pollTimer = setInterval(refresh, 5 * 60 * 1000)
})

onBeforeUnmount(() => {
  if (pollTimer) clearInterval(pollTimer)
})

async function refresh() {
  try {
    const r = await api.notifyPending()
    items.value = r.items || []
    if (items.value.length) maybeNotify()
  } catch {
    items.value = []
  }
}

/** 有话说且用户允许过 → 发一条系统通知，然后 ack 去重 */
async function maybeNotify() {
  if (notified.value) return
  if (!('Notification' in window) || Notification.permission !== 'granted') return
  const top = items.value[0]
  if (!top) return
  notified.value = true
  try {
    new Notification(top.title, { body: top.body, tag: top.id, icon: '/icon-192.png' })
    await api.notifyAck({
      kind: top.kind,
      title: top.title,
      body: top.body,
      ref: top.id,
    })
  } catch {
    /* 通知失败不影响页面 */
  }
}

async function askPermission() {
  if (!('Notification' in window)) return
  const p = await Notification.requestPermission()
  if (p === 'granted') maybeNotify()
}

async function go(it: any) {
  open.value = false
  try {
    await api.notifyRead()
  } catch {
    /* noop */
  }
  items.value = items.value.filter((x) => x.id !== it.id)
  if (it.href) router.push(it.href)
}

async function dismissAll() {
  open.value = false
  try {
    await api.notifyRead()
  } catch {
    /* noop */
  }
  items.value = []
}
</script>

<template>
  <div class="relative">
    <button
      @click="open = !open"
      class="relative w-8 h-8 rounded-lg grid place-items-center text-[13px] transition-colors"
      :class="count ? 'text-ink' : 'text-faint hover:text-soft'"
      :aria-label="count ? `${count} 条她留下的话` : '她没留话'"
    >
      <span aria-hidden="true">✦</span>
      <span
        v-if="count"
        class="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-1 rounded-full grid place-items-center text-[8.5px] tnum text-paper"
        style="background: var(--accent)"
      >{{ count > 9 ? '9+' : count }}</span>
    </button>

    <!-- 展开：像一本便签，不是通知中心 -->
    <div v-if="open" class="fixed inset-0 z-40" @click.self="open = false">
      <div class="absolute right-4 top-14 w-[280px] sheet overflow-hidden msg-in">
        <div class="px-4 py-3 border-b border-line flex items-center justify-between">
          <span class="text-[10px] tracking-[0.16em] text-faint uppercase">她留下的</span>
          <button v-if="count" @click="dismissAll" class="text-[10px] text-faint hover:text-soft">都看过</button>
        </div>

        <div v-if="!count" class="px-4 py-6 text-center">
          <p class="text-[12px] text-soft">现在没什么要说的。</p>
          <p class="hand text-[11px] text-faint/80 mt-1.5">她不会为了刷存在感开口。</p>
        </div>

        <div v-else class="divide-y divide-line/60 max-h-[60vh] overflow-y-auto no-scrollbar">
          <button
            v-for="it in items"
            :key="it.id"
            @click="go(it)"
            class="w-full text-left px-4 py-3 hover:bg-[rgba(138,86,230,0.14)] transition-colors"
          >
            <p class="text-[12.5px] text-ink">{{ it.title }}</p>
            <p v-if="it.body" class="text-[11px] text-soft mt-0.5 leading-relaxed">{{ it.body }}</p>
          </button>
        </div>

        <button
          v-if="canAsk"
          @click="askPermission"
          class="w-full text-left px-4 py-2.5 border-t border-line text-[10.5px] text-faint hover:text-soft transition-colors"
        >
          让浏览器也提醒我
        </button>
      </div>
    </div>
  </div>
</template>
