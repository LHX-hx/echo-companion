<script setup lang="ts">
// 一起学习的人：只展示彼此本周的学习概况，不排名、不共享聊天内容。

import { ref, computed, onMounted } from 'vue'
import { api } from '../lib/api'

const loading = ref(true)
const username = ref('')
const nameInput = ref('')
const nameSaving = ref(false)
const nameMsg = ref('')

const friendInput = ref('')
const adding = ref(false)
const msg = ref('')

const friends = ref<{ id: string; name: string }[]>([])
const board = ref<{ week: string; rows: any[] }>({ week: '', rows: [] })
const rows = computed(() => board.value.rows)
const hasFriends = computed(() => friends.value.length > 0)

async function load() {
  loading.value = true
  msg.value = ''
  try {
    const r: any = await api.friends()
    username.value = r.username || ''
    nameInput.value = r.username || ''
    friends.value = r.friends || []
    board.value = r.board || { week: '', rows: [] }
  } catch (e: any) {
    msg.value = e.message || '加载失败'
  } finally {
    loading.value = false
  }
}

async function saveName() {
  const name = nameInput.value.trim()
  if (!name || nameSaving.value) return
  nameSaving.value = true
  nameMsg.value = ''
  try {
    const r: any = await api.setUsername(name)
    username.value = r?.profile?.username || name
    nameInput.value = username.value
    nameMsg.value = '已保存'
    await load()
  } catch (e: any) {
    nameMsg.value = e.message || '保存失败'
  } finally {
    nameSaving.value = false
  }
}

async function add() {
  const name = friendInput.value.trim()
  if (!name || adding.value) return
  adding.value = true
  msg.value = ''
  try {
    const r: any = await api.addFriend(name)
    friends.value = r.friends || friends.value
    board.value = r.board || board.value
    friendInput.value = ''
    msg.value = `已添加 ${name}`
  } catch (e: any) {
    msg.value = e.message || '添加失败'
  } finally {
    adding.value = false
  }
}

async function remove(id: string, name: string) {
  if (!confirm(`移除学习同伴 ${name}？`)) return
  try {
    const r: any = await api.removeFriend(id)
    friends.value = r.friends || []
    board.value = r.board || board.value
  } catch (e: any) {
    msg.value = e.message || '移除失败'
  }
}

onMounted(load)
</script>

<template>
  <div class="max-w-4xl mx-auto w-full px-4 md:px-8 py-6">
    <div class="flex items-baseline gap-3">
      <h1 class="text-[26px] font-semibold text-ink">一起学习的人</h1>
      <span class="text-[12px] text-faint">只看近况，不排名，不共享聊天内容</span>
    </div>

    <!-- 我的用户名 -->
    <section class="slip mt-4 p-4">
      <div class="flex items-center gap-2">
        <span class="text-[13px] font-medium text-ink">我的用户名</span>
        <span v-if="username" class="text-[11px] text-accent">@{{ username }}</span>
        <span v-else class="text-[11px] text-faint">设了用户名，学习同伴才能找到你</span>
      </div>
      <div class="mt-2 flex gap-2">
        <div class="input-paper flex-1 h-10 px-3 flex items-center">
          <input
            v-model="nameInput"
            maxlength="16"
            class="w-full bg-transparent outline-none text-[13px] text-ink placeholder:text-faint"
            placeholder="3~16 位字母、数字或下划线"
          />
        </div>
        <button class="btn-ink h-10 px-4 rounded-lg text-[13px]" :disabled="nameSaving" @click="saveName">
          {{ nameSaving ? '保存中…' : username ? '修改' : '保存' }}
        </button>
      </div>
      <p v-if="nameMsg" class="mt-1.5 text-[11px]" :class="nameMsg === '已保存' ? 'text-soft' : 'text-red-300'">
        {{ nameMsg }}
      </p>
    </section>

    <!-- 加好友 -->
    <section class="slip mt-3 p-4">
      <div class="text-[13px] font-medium text-ink">添加学习同伴</div>
      <div class="mt-2 flex gap-2">
        <div class="input-paper flex-1 h-10 px-3 flex items-center">
          <input
            v-model="friendInput"
            class="w-full bg-transparent outline-none text-[13px] text-ink placeholder:text-faint"
            placeholder="输入对方的用户名"
            @keyup.enter="add"
          />
        </div>
        <button class="btn-line h-10 px-4 rounded-lg text-[13px]" :disabled="adding" @click="add">
          {{ adding ? '添加中…' : '添加' }}
        </button>
      </div>
      <p v-if="msg" class="mt-1.5 text-[11px] text-soft">{{ msg }}</p>
    </section>

    <!-- 同伴近况 -->
    <section class="slip mt-3 p-4">
      <div class="flex items-center justify-between gap-3 flex-wrap">
        <div class="text-[15px] font-medium text-ink">本周近况</div>
        <span class="text-[11.5px] text-faint">{{ board.week || '本周' }}</span>
      </div>

      <div v-if="loading" class="py-8 text-center text-[12px] text-faint">加载中…</div>
      <div v-else-if="!hasFriends" class="py-8 text-center text-[12px] text-faint">
        还没有学习同伴。把用户名发给朋友，互相添加后就能看见彼此本周的近况。
      </div>
      <div v-else class="mt-3 divide-y divide-line/60">
        <div
          v-for="r in rows"
          :key="r.id"
          class="flex flex-wrap items-center gap-x-4 gap-y-2 py-3"
          :class="r.isMe ? 'rounded-md bg-accent/[0.06] px-2 -mx-2' : ''"
        >
          <span class="min-w-[110px] flex-1 text-[14px] text-ink truncate font-medium">
            {{ r.name }}
            <span v-if="r.isMe" class="ml-1 text-[10px] text-accent">（我）</span>
          </span>
          <span class="text-[12px] text-soft tabular-nums">开口 {{ r.minutes || 0 }} 分钟</span>
          <span class="text-[12px] text-soft tabular-nums">{{ r.turns || 0 }} 轮</span>
          <span class="text-[12px] text-soft tabular-nums">{{ r.wordsNew || 0 }} 个新词</span>
        </div>
      </div>
    </section>

    <!-- 学习同伴管理 -->
    <section v-if="hasFriends" class="slip mt-3 p-4">
      <div class="text-[13px] font-medium text-ink">学习同伴</div>
      <div class="mt-2 flex flex-wrap gap-2">
        <span
          v-for="f in friends"
          :key="f.id"
          class="inline-flex items-center gap-2 px-2.5 py-1 rounded-md border border-line/70 text-[12px] text-soft"
        >
          {{ f.name }}
          <button class="text-faint hover:text-red-300" @click="remove(f.id, f.name)">移除</button>
        </span>
      </div>
    </section>

    <p class="mt-4 text-[11px] text-faint leading-relaxed">
      这里只展示本周的开口时长、对话轮数和新学单词；
      聊天内容、错题、日记、记忆都不会共享给好友。
    </p>
  </div>
</template>
