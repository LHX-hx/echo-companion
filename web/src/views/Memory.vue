<script setup lang="ts">
// 四层记忆架构 · 前端展示
// Tab 1: 情节（episodes，她记住的具体事）
// Tab 2: 主题（topics，聊过哪些话题、聊了几次）
// Tab 3: 标签（tags，你的性格/偏好/困扰）
// Tab 4: 日记（diary，每周一段小日记）

import { ref, onMounted, computed } from 'vue'
import { useRouter } from 'vue-router'
import { useApp } from '../stores/app'
import { api } from '../lib/api'
import PageParts from '../components/PageParts.vue'

const router = useRouter()
const app = useApp()

type Tab = 'episodes' | 'topics' | 'tags' | 'changes' | 'diary'
const tab = ref<Tab>('episodes')

/** 每个 tab 在说什么——用户不用猜「情节」和「话题」差在哪 */
const TAB_HINTS: Record<Tab, string> = {
  episodes: '她记住的是具体的事，不是概括。所以这里都是一句话一条。',
  topics: '有些话你会反复提起，她记着次数。隔太久没说的，会单独标出来。',
  tags: '这些是她从你说过的话里，慢慢拼出来的印象。不一定准，可以改。',
  changes: '同一件事，你前后说法不一样的时候，她会注意到。人记朋友，记的其实是变化。',
  diary: '每周一小段，写你这周有什么不一样。',
}
const currentHint = computed(() => TAB_HINTS[tab.value] || '')

const loading = ref(true)
const episodes = ref<any[]>([])
const topics = ref<any[]>([])
const tags = ref<any[]>([])
const changes = ref<any[]>([])
const diary = ref<any[]>([])
const adding = ref(false)
const text = ref('')
const followup = ref('')
const editingId = ref('')
const editText = ref('')
const editFollowup = ref('')

onMounted(load)

async function load() {
  loading.value = true
  try {
    const r = await api.memory()
    episodes.value = r.episodes || []
    topics.value = r.topics || []
    tags.value = r.tags || []
    changes.value = r.changes || []
    diary.value = r.diary || []
  } catch {
    episodes.value = []
    topics.value = []
    tags.value = []
    changes.value = []
    diary.value = []
  }
  loading.value = false
}

async function add() {
  if (!text.value.trim()) return
  await api.addMemory(text.value.trim(), followup.value.trim())
  text.value = ''
  followup.value = ''
  adding.value = false
  await load()
}

async function remove(id: string) {
  if (!confirm('让她忘掉这件事？之后不会再把它带进对话。')) return
  await api.deleteMemory(id)
  await load()
}

async function togglePin(e: any) {
  await api.pinMemory(e.id, !e.pinned)
  await load()
}

function startEdit(e: any) {
  editingId.value = e.id
  editText.value = e.event || ''
  editFollowup.value = e.followup || ''
}

function cancelEdit() {
  editingId.value = ''
  editText.value = ''
  editFollowup.value = ''
}

async function saveEdit(e: any) {
  if (!editText.value.trim()) return
  await api.updateMemory(e.id, {
    event: editText.value.trim(),
    followup: editFollowup.value.trim(),
    emotion: e.emotion || '',
  })
  cancelEdit()
  await load()
}

function fmt(ts: number) {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** 说人话的时间：昨天 / 三天前 / 上个月 */
function agoText(ts: number) {
  if (!ts) return ''
  const days = Math.floor((Date.now() - ts) / 86400000)
  if (days <= 0) return '今天'
  if (days === 1) return '昨天'
  if (days <= 3) return `${days}天前`
  if (days <= 7) return '这周'
  if (days <= 14) return '上周'
  if (days <= 30) return '这半个月'
  if (days <= 60) return '上个月'
  if (days <= 120) return '两个月前'
  if (days <= 240) return '半年前'
  return '很久以前'
}

const kindZh: Record<string, string> = {
  trait: '性格',
  interest: '兴趣',
  work: '职业',
  person: '身边人',
  struggle: '困扰',
}

const kindColor: Record<string, string> = {
  trait: 'bg-purple-500/10 text-purple-700',
  interest: 'bg-blue-500/10 text-blue-700',
  work: 'bg-amber-500/10 text-amber-700',
  person: 'bg-pink-500/10 text-pink-700',
  struggle: 'bg-red-500/10 text-red-700',
}

const nextStops = [
  { to: '/chat', title: '自由对话', desc: '具体的事才留得下' },
  { to: '/scenario', title: '情景对话', desc: '办一件真事' },
  { to: '/vocab', title: '词汇测评', desc: '知道自己在哪儿' },
  { to: '/settings?tab=me', title: '你的样子', desc: '她怎么认识你' },
]
</script>

<template>
  <div class="flex-1 flex flex-col overflow-y-auto no-scrollbar safe-t">
    <div class="w-full max-w-4xl mx-auto px-5 md:px-8 pb-24 md:pb-12">
      <header class="pt-6 md:pt-9 pb-5 flex items-start gap-3">
        <button
          @click="router.back()"
          class="w-10 h-10 rounded-lg border border-line flex items-center justify-center hover:bg-[rgba(138,86,230,0.14)] transition-colors shrink-0"
          aria-label="返回"
        >
          ←
        </button>
        <div>
          <h1 class="serif text-[26px] leading-tight text-ink">她记得的</h1>
          <p class="text-[14px] text-soft mt-1">她跟你聊过的事、记住的印象、发现的变化</p>
        </div>
      </header>

      <!-- Tab 切换 -->
      <div class="grid grid-cols-2 sm:grid-cols-5 gap-1 mb-2 border-b border-line">
        <button
          v-for="t in [
            { k: 'episodes', label: '事情', hint: '她记得你说过的具体的事' },
            { k: 'topics', label: '话题', hint: '哪些话你反复提起' },
            { k: 'tags', label: '你是什么人', hint: '她对你形成的印象' },
            { k: 'changes', label: '你变了的', hint: '同一件事，你前后说法不一样' },
            { k: 'diary', label: '她写给你的', hint: '每周一小段' },
          ]"
          :key="t.k"
          @click="tab = t.k as Tab"
          class="px-3 py-3 text-[13px] transition-colors border-b-2 -mb-px whitespace-nowrap"
          :class="tab === t.k ? 'text-ink border-accent' : 'text-faint border-transparent hover:text-soft'"
        >
          {{ t.label }}
        </button>
      </div>

      <!-- 当前 tab 在说什么：一行字，省得用户猜 -->
      <p class="text-[13px] text-faint mb-5 leading-relaxed">{{ currentHint }}</p>

      <!-- 加载中 -->
      <div v-if="loading" class="text-center py-16 text-faint text-[13px]">
        …
      </div>

      <!-- Tab 1: 情节 -->
      <div v-else-if="tab === 'episodes'">
        <button
          v-if="!adding"
          @click="adding = true"
          class="w-full mb-4 py-3 text-[12.5px] text-soft border border-dashed border-line rounded-lg hover:border-accent/50 hover:text-accent transition-colors"
        >
          + 手动加一条
        </button>
        <div v-else class="mb-4 p-4 border border-line rounded-lg bg-page/60">
          <textarea
            v-model="text"
            rows="2"
            placeholder="你想让她记住什么？"
            class="w-full text-[13px] bg-transparent resize-none outline-none"
          ></textarea>
          <input
            v-model="followup"
            placeholder="下次可以问什么（选填）"
            class="w-full text-[12px] text-faint bg-transparent outline-none mt-2 border-t border-line pt-2"
          />
          <div class="flex gap-2 mt-3 justify-end">
            <button @click="adding = false; text = ''; followup = ''" class="px-3 py-1.5 text-[12px] text-soft hover:text-ink">取消</button>
            <button
              @click="add"
              :disabled="!text.trim()"
              class="px-3 py-1.5 text-[12px] rounded-lg disabled:opacity-40"
              :style="{ background: 'var(--accent)', color: '#fff' }"
            >保存</button>
          </div>
        </div>

        <div v-if="!episodes.length" class="text-center py-16 text-faint text-[13px]">
          还没记住什么。跟她说点具体的事，她就能记住了。
        </div>
        <div v-else class="space-y-3">
          <div
            v-for="e in episodes"
            :key="e.id"
            class="group p-4 rounded-lg border border-line/70 bg-page/40 hover:bg-page/70 transition-colors relative"
          >
            <div class="flex items-start gap-3">
              <div class="w-1.5 h-1.5 rounded-full mt-2 shrink-0" :class="e.pinned ? 'bg-accent' : 'bg-faint/50'"></div>
              <div class="flex-1 min-w-0">
                <template v-if="editingId === e.id">
                  <textarea
                    v-model="editText"
                    rows="2"
                    class="w-full text-[14px] bg-transparent resize-none outline-none text-ink"
                  ></textarea>
                  <input
                    v-model="editFollowup"
                    placeholder="下次可以问什么（选填）"
                    class="w-full text-[12px] text-faint bg-transparent outline-none mt-2 border-t border-line pt-2"
                  />
                  <div class="flex gap-2 mt-3 justify-end">
                    <button @click="cancelEdit" class="px-3 py-1.5 text-[12px] text-soft hover:text-ink">取消</button>
                    <button
                      @click="saveEdit(e)"
                      :disabled="!editText.trim()"
                      class="px-3 py-1.5 text-[12px] rounded-lg disabled:opacity-40"
                      :style="{ background: 'var(--accent)', color: '#281a47' }"
                    >保存修改</button>
                  </div>
                </template>
                <template v-else>
                  <div class="flex items-start gap-2">
                    <p class="text-[14px] text-ink leading-relaxed flex-1">{{ e.event }}</p>
                    <span v-if="e.pinned" class="text-[10px] text-accent shrink-0">置顶</span>
                  </div>
                  <div class="flex items-center gap-3 mt-2 text-[11.5px] text-faint">
                    <span>{{ fmt(e.happened_at) }}</span>
                    <span v-if="e.emotion">· {{ e.emotion }}</span>
                    <span v-if="e.source_session_id">· 来自一次对话</span>
                  </div>
                  <p v-if="e.followup" class="text-[13px] text-soft mt-2 italic">→ {{ e.followup }}</p>
                </template>
              </div>
            </div>
            <div v-if="editingId !== e.id" class="flex items-center gap-3 mt-3 pt-2.5 border-t border-line/50 text-[11.5px]">
              <button @click="togglePin(e)" class="text-faint hover:text-accent">{{ e.pinned ? '取消置顶' : '置顶' }}</button>
              <button @click="startEdit(e)" class="text-faint hover:text-ink">修正</button>
              <button @click="remove(e.id)" class="ml-auto text-faint hover:text-red-300">不想让她记住</button>
            </div>
          </div>
        </div>
      </div>

      <!-- Tab 2: 主题 -->
      <div v-else-if="tab === 'topics'">
        <div v-if="!topics.length" class="text-center py-16 text-faint text-[13px]">
          还没聊出什么话题。多聊几次就有了。
        </div>
        <div v-else class="space-y-3">
          <div
            v-for="tp in topics"
            :key="tp.id"
            class="p-4 rounded-lg border border-line/70 bg-page/40"
          >
            <div class="flex items-center justify-between mb-1.5">
              <h3 class="text-[14px] text-ink font-medium">{{ tp.topic }}</h3>
              <span class="text-[11px] text-faint bg-[rgba(138,86,230,0.20)] px-2 py-0.5 rounded-full">×{{ tp.mentions }}</span>
            </div>
            <p v-if="tp.summary" class="text-[12.5px] text-soft leading-relaxed">{{ tp.summary }}</p>
            <p v-else class="text-[12px] text-faint italic">聊到了 {{ tp.mentions }} 次</p>
          </div>
        </div>
      </div>

      <!-- Tab 3: 标签 -->
      <div v-else-if="tab === 'tags'">
        <div v-if="!tags.length" class="text-center py-16 text-faint text-[13px]">
          她还没拼出你的样子。多聊几次，她慢慢就知道了。
        </div>
        <div v-else class="flex flex-wrap gap-2">
          <div
            v-for="t in tags"
            :key="t.id"
            class="group px-3 py-1.5 rounded-full border border-line bg-page/60 text-[12.5px] text-ink relative"
          >
            <span>{{ t.tag }}</span>
            <span v-if="t.kind" class="ml-2 text-[10px] px-1.5 py-0.5 rounded" :class="kindColor[t.kind] || 'bg-[rgba(138,86,230,0.24)] text-faint'">
              {{ kindZh[t.kind] || t.kind }}
            </span>
            <span v-if="t.confidence && t.confidence < 0.8" class="ml-1 text-[10px] text-faint opacity-60">?</span>
          </div>
        </div>
      </div>

      <!-- Tab 4: 变了的 -->
      <div v-else-if="tab === 'changes'">
        <div v-if="!changes.length" class="text-center py-16 text-faint text-[13px] leading-relaxed">
          她还没发现你有过什么改口。<br />
          同一件事聊几次、说法不一样，这里就会记下来。
        </div>
        <div v-else class="space-y-3">
          <div v-for="c in changes" :key="c.id" class="sheet p-4">
            <div class="flex items-baseline justify-between mb-2.5">
              <span class="text-[13px] font-black text-ink">{{ c.topic }}</span>
              <span class="text-[10px] text-faint">{{ agoText(c.seen_at) }}</span>
            </div>
            <div class="space-y-1.5">
              <p class="text-[12px] text-faint leading-relaxed flex gap-2">
                <span class="shrink-0 opacity-60">以前</span>
                <span class="line-through opacity-70">{{ c.before }}</span>
              </p>
              <p class="text-[12.5px] leading-relaxed flex gap-2">
                <span class="shrink-0 text-accent">现在</span>
                <span class="text-ink">{{ c.after }}</span>
              </p>
            </div>
          </div>
          <p class="text-[10.5px] text-faint/70 leading-relaxed pt-1">
            她记得的不是你喜欢什么，是你变了什么。
          </p>
        </div>
      </div>

      <!-- Tab 5: 日记 -->
      <div v-else-if="tab === 'diary'">
        <div v-if="!diary.length" class="text-center py-16 text-faint text-[13px]">
          这周还没写。聊得多了她就会写。
        </div>
        <div v-else class="space-y-4">
          <div
            v-for="d in diary"
            :key="d.id"
            class="p-5 rounded-lg border border-line/70 bg-page/40"
          >
            <div class="flex items-center justify-between mb-3">
              <div class="text-[11px] text-faint">{{ d.week_start }}</div>
              <div v-if="d.mood" class="text-[10px] text-faint bg-[rgba(138,86,230,0.20)] px-2 py-0.5 rounded-full">{{ d.mood }}</div>
            </div>
            <p class="text-[13.5px] text-ink leading-[1.9] whitespace-pre-wrap">{{ d.body }}</p>
          </div>
        </div>
      </div>

      <PageParts :items="nextStops" class="mt-10" />
    </div>
  </div>
</template>
