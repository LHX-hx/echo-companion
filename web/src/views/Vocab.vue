<script setup lang="ts">
// 词汇量测试：五分钟量一下你在哪儿。
//
// 关键取舍：不让你自评「我认识」，而是选中文意思。
// 否则所有人都点「认识」，最后估出两万词。

import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../lib/api'

const router = useRouter()

type Q = { id: string; word: string; options: string[] }

const phase = ref<'intro' | 'test' | 'result'>('intro')
const testId = ref('')
const questions = ref<Q[]>([])
const answers = ref<Record<string, string>>({})
const idx = ref(0)
const submitting = ref(false)
const result = ref<any>(null)
const history = ref<any[]>([])
const loading = ref(true)

const current = computed<Q | null>(() => questions.value[idx.value] || null)
const progress = computed(() =>
  questions.value.length ? Math.round(((idx.value + (current.value && answers.value[current.value.id] ? 1 : 0)) / questions.value.length) * 100) : 0
)
const answeredCount = computed(() => Object.keys(answers.value).length)

onMounted(async () => {
  try {
    const r = await api.vocabHistory()
    history.value = r.history || []
  } catch {
    history.value = []
  }
  loading.value = false
})

async function start() {
  try {
    const r = await api.vocabStart()
    testId.value = r.testId
    questions.value = r.questions || []
    answers.value = {}
    idx.value = 0
    phase.value = 'test'
  } catch {
    /* noop */
  }
}

function pick(opt: string) {
  if (!current.value) return
  answers.value[current.value.id] = opt
  // 自动跳到下一题（有节奏感）
  setTimeout(() => {
    if (idx.value < questions.value.length - 1) idx.value++
  }, 180)
}

async function submit() {
  if (submitting.value) return
  submitting.value = true
  try {
    result.value = await api.vocabSubmit(testId.value, answers.value)
    history.value = result.value.history || history.value
    phase.value = 'result'
    // 测完给一次反馈：正确率 >80% 算做得好
    const rate = (Number(result.value?.correct) || 0) / Math.max(1, Number(result.value?.total) || 1)
    try {
      window.dispatchEvent(
        new CustomEvent('echo:pet-say', { detail: rate >= 0.8 ? 'proud' : rate >= 0.5 ? 'right' : 'wrong' })
      )
    } catch {
      /* noop */
    }
  } catch (e: any) {
    alert(e?.message || '提交失败')
  }
  submitting.value = false
}

function again() {
  phase.value = 'intro'
  result.value = null
  questions.value = []
  answers.value = {}
  idx.value = 0
}

const bandRows = computed(() => {
  if (!result.value) return []
  const labels: Record<string, string> = {
    b1: '最常用 1000',
    b2: '1000-2000',
    b3: '2000-3000',
    b4: '3000-5000',
    b5: '5000-8000',
    b6: '8000-12000',
    b7: '12000-20000',
  }
  return Object.entries(result.value.detail || {}).map(([k, v]: any) => ({
    key: k,
    label: labels[k] || k,
    rate: v.rate,
    capacity: v.capacity,
    contribution: v.contribution,
  }))
})
</script>

<template>
  <div class="flex-1 flex flex-col overflow-y-auto no-scrollbar">
    <div class="max-w-xl mx-auto w-full px-5 pb-24" :class="phase === 'test' ? 'sm:max-w-2xl' : ''">
      <header class="pt-6 pb-5 flex items-center gap-3">
        <button @click="router.back()" class="text-soft hover:text-ink text-lg leading-none">←</button>
        <div class="flex-1">
          <h1 class="text-[21px] leading-none">词汇量测试</h1>
          <p class="text-[11.5px] text-soft mt-1.5">{{ questions.length ? `${questions.length} 题` : '五分钟' }}</p>
        </div>
      </header>

      <!-- 介绍 -->
      <template v-if="phase === 'intro'">
        <div class="sheet p-5 mb-5">
          <p class="text-[13px] leading-relaxed text-ink/85">
            从最常用的词到很生僻的词，每档随机抽几个。
            <span class="mark-hl">别猜</span>——不确定就按不确定选，估出来才准。
          </p>
          <div class="rule-dashed my-4"></div>
          <ul class="space-y-1.5 text-[11.5px] text-soft leading-relaxed">
            <li>· 每题四个中文意思，选一个</li>
            <li>· 答完自动翻下一页</li>
            <li>· 结果只是一个大约的数，不是考试分数</li>
          </ul>
        </div>

        <button @click="start" class="btn-ink w-full h-12 text-[14px] font-medium">
          开始测
        </button>

        <!-- 历史 -->
        <section v-if="history.length" class="mt-8">
          <div class="text-[10.5px] tracking-[0.16em] text-faint uppercase mb-3">测过的</div>
          <div class="space-y-2">
            <div
              v-for="h in history.slice(0, 6)"
              :key="h.id"
              class="flex items-baseline gap-3 text-[12px] py-2 border-b border-line/60 last:border-0"
            >
              <span class="tnum text-ink font-medium">{{ h.estimate.toLocaleString() }}</span>
              <span class="text-[10.5px] text-faint">{{ h.cefr }}</span>
              <span class="text-[10.5px] text-faint tnum ml-auto">
                {{ new Date(h.when).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }) }}
              </span>
            </div>
          </div>
        </section>
      </template>

      <!-- 答题 -->
      <template v-else-if="phase === 'test' && current">
        <!-- 进度：一条细线 -->
        <div class="h-[2px] bg-line rounded-full overflow-hidden mb-6">
          <div
            class="h-full bg-accent transition-all duration-300"
            :style="{ width: progress + '%' }"
          ></div>
        </div>

        <div class="mb-8">
          <div class="text-[10.5px] text-faint tracking-[0.16em] uppercase mb-3">
            {{ idx + 1 }} / {{ questions.length }}
          </div>
          <h2 class="prose-en text-[32px] leading-none tracking-tight">{{ current.word }}</h2>
        </div>

        <div class="space-y-2">
          <button
            v-for="(opt, i) in current.options"
            :key="opt"
            @click="pick(opt)"
            class="w-full text-left px-4 py-3.5 rounded-xl border transition-all"
            :class="answers[current.id] === opt
              ? 'border-accent/60 bg-[rgba(255,210,77,0.12)] text-ink'
              : 'border-line hover:border-accent/40 hover:bg-[rgba(138,86,230,0.14)]'"
          >
            <span class="text-[10px] text-faint mr-2.5">{{ ['A', 'B', 'C', 'D'][i] }}</span>
            <span class="text-[14px]">{{ opt }}</span>
          </button>
        </div>

        <div class="flex items-center justify-between mt-6">
          <button
            @click="idx = Math.max(0, idx - 1)"
            :disabled="idx === 0"
            class="btn-line h-9 px-4 text-[12px]"
          >上一题</button>

          <button
            v-if="idx === questions.length - 1"
            @click="submit"
            :disabled="submitting || answeredCount < questions.length"
            class="btn-ink h-9 px-5 text-[12px]"
          >
            {{ submitting ? '算…' : `看结果 (${answeredCount}/${questions.length})` }}
          </button>
          <button
            v-else
            @click="idx = Math.min(questions.length - 1, idx + 1)"
            class="btn-line h-9 px-4 text-[12px]"
          >下一题</button>
        </div>
      </template>

      <!-- 结果 -->
      <template v-else-if="phase === 'result' && result">
        <div class="text-center py-6">
          <div class="text-[10.5px] tracking-[0.2em] text-faint uppercase mb-3">大概</div>
          <div class="text-[52px] leading-none tnum" style="font-family:ui-serif,Georgia,serif">
            {{ result.estimate.toLocaleString() }}
          </div>
          <div class="text-[13px] text-soft mt-2.5">{{ result.label }}</div>
          <div class="inline-block mt-3 px-2.5 py-1 rounded-full text-[11px] border border-line text-soft">
            CEFR {{ result.cefr }}
          </div>
          <p v-if="result.cefrLabel" class="text-[11px] text-faint mt-2 leading-relaxed px-4">
            {{ result.cefrLabel }}
          </p>
        </div>

        <!-- 分档 -->
        <div class="sheet p-4 mt-2 mb-4">
          <div class="text-[10.5px] tracking-[0.16em] text-faint uppercase mb-3">每一档你认多少</div>
          <div class="space-y-2.5">
            <div v-for="b in bandRows" :key="b.key">
              <div class="flex items-baseline justify-between mb-1">
                <span class="text-[11.5px] text-soft">{{ b.label }}</span>
                <span class="text-[10.5px] text-faint tnum">{{ b.rate }}%</span>
              </div>
              <div class="h-[3px] bg-line/70 rounded-full overflow-hidden">
                <div
                  class="h-full transition-all duration-700"
                  :style="{
                    width: b.rate + '%',
                    background: b.rate >= 60 ? 'var(--moss)' : b.rate >= 30 ? 'var(--mark)' : 'var(--accent)',
                  }"
                ></div>
              </div>
            </div>
          </div>
          <div class="rule-dashed my-3.5"></div>
          <p class="text-[11px] text-faint leading-relaxed">
            答对 {{ result.correct }} / {{ result.total }} 题。
            上面每一档的百分比，乘以这一档的词数，加起来就是这个数。
          </p>
        </div>

        <div class="flex gap-2">
          <button @click="again" class="btn-ink flex-1 h-11 text-[13px]">再测一次</button>
          <button @click="router.push('/learn')" class="btn-line flex-1 h-11 text-[13px]">去学习</button>
        </div>
      </template>
    </div>
  </div>
</template>
