<script setup lang="ts">
// 目标专属方案：/plan
//
// 这一页回答的是「我这几个月往哪走」，不是「今天学没学」——后者是 /today 的事。
// 所以这里没有打卡、没有连胜、没有排行榜；阶段是周/月粒度的路线，
// 每个任务都指向一个真能用的页面，点开就能做事，不做静态装饰卡。
//
// 口吻是 Nova「我替你排的」，不是系统课程表：阶段状态叫「走过了 / 在这儿 / 以后」，
// 不叫「已完成 / 已解锁」。所有考试数字都是估算，界面上带着「约」和考纲兜底。

import { ref, onMounted, computed, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { useApp } from '../stores/app'
import { api } from '../lib/api'

const router = useRouter()
const app = useApp()

const loading = ref(true)
const error = ref('')
const data = ref<any>(null)

/** 改目标确认弹窗 */
const showConfirm = ref(false)
function confirmChangeGoal() {
  showConfirm.value = true
  // 锁 body 滚动 + ESC 关闭
  document.body.style.overflow = 'hidden'
  window.addEventListener('keydown', onEsc)
}
function doChangeGoal() {
  closeConfirm()
  router.push('/settings?tab=me')
}
function closeConfirm() {
  showConfirm.value = false
  document.body.style.overflow = ''
  window.removeEventListener('keydown', onEsc)
}
function onEsc(e: KeyboardEvent) {
  if (e.key === 'Escape') closeConfirm()
}

// 离开页面时清理（保险）
onBeforeUnmount(() => {
  if (showConfirm.value) closeConfirm()
})

// 模块 → 一个字的小标签，任务卡左上角
const MOD: Record<string, { label: string; chip: string }> = {
  vocab: { label: '词汇', chip: '词' },
  listen: { label: '听力', chip: '听' },
  speak: { label: '口语', chip: '说' },
  read: { label: '阅读', chip: '读' },
  output: { label: '输出', chip: '写' },
}

onMounted(load)

async function load() {
  loading.value = true
  error.value = ''
  try {
    data.value = await api.plan()
  } catch (e: any) {
    error.value = e?.message || '没取到方案'
  } finally {
    loading.value = false
  }
}

const plan = computed(() => data.value?.plan || null)
const domain = computed(() => data.value?.domain || null)
const goalKey = computed(() => data.value?.goalKey || null)

/** 词进度粗略映射到走到第几段：只用于可视化，不当真实阶段判定 */
const currentStage = computed(() => {
  const p = plan.value
  if (!p?.stages?.length) return 0
  const pct = domain.value?.percent || 0
  return Math.min(p.stages.length - 1, Math.floor((pct / 100) * p.stages.length))
})

const stageState = (i: number) =>
  i < currentStage.value ? 'done' : i === currentStage.value ? 'now' : 'later'

const totalWeeks = computed(() =>
  (plan.value?.stages || []).reduce((a: number, s: any) => a + (s.weeks || 0), 0)
)

const nova = computed(() => app.companion?.name || 'Nova')

function stageChip(i: number) {
  const s = stageState(i)
  return s === 'done' ? '走过了' : s === 'now' ? '在这儿' : '以后'
}
</script>

<template>
  <div class="flex-1 flex flex-col overflow-y-auto no-scrollbar">
    <div class="w-full px-5 md:px-8 pb-28 md:pb-12">

      <!-- ── 加载 / 出错：也给个能点的东西，不留白屏 ── -->
      <div v-if="loading" class="pt-16 text-center">
        <p class="hand text-[13px] text-faint/80">她在翻本子，等一下…</p>
      </div>
      <div v-else-if="error" class="pt-16 text-center">
        <p class="text-[13px] text-soft">{{ error }}</p>
        <button class="btn-line mt-5 px-4 py-2 text-[12px]" @click="load">再试一次</button>
      </div>

      <!-- ── 没设目标：引导去选，而不是空白 ── -->
      <div v-else-if="!goalKey || !plan" class="pt-12">
        <h1 class="text-[26px] leading-none">还没定方向</h1>
        <p class="hand text-[13px] text-faint/85 mt-4 leading-relaxed quote-line pl-4">
          先告诉我你学英语是为了什么，我再把路排给你。
        </p>
        <button class="btn-ink mt-7 px-5 py-2.5 text-[13px]" @click="router.push('/settings?tab=me')">
          去选个目标 →
        </button>
        <div class="rule-dashed my-8"></div>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <button
            v-for="c in [
              { to: '/vocab', t: '先测词汇量', d: '看看现在在哪' },
              { to: '/chat', t: '说一句', d: '词会从话里长出来' },
              { to: '/words', t: '单词本', d: '从你说过的话里挑' },
            ]"
            :key="c.to"
            @click="router.push(c.to)"
            class="slip text-left p-4 hover:translate-y-[-2px] transition-transform"
          >
            <span class="text-[13px] font-bold text-ink">{{ c.t }}</span>
            <span class="block text-[10.5px] text-faint mt-1">{{ c.d }}</span>
          </button>
        </div>
      </div>

      <!-- ── 正式方案 ── -->
      <template v-else>
        <!-- 页眉 -->
        <header class="pt-7 pb-5">
          <div class="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <div class="flex items-baseline gap-2.5 flex-wrap">
                <h1 class="text-[26px] leading-none">学习计划</h1>
                <span class="mark-hl text-[12px] px-2 py-0.5">{{ plan.label }}</span>
              </div>
              <p class="text-[12.5px] text-soft mt-2.5 leading-relaxed">{{ plan.tagline }}</p>
            </div>
            <button
              class="btn-line px-3 py-1.5 text-[11px] shrink-0"
              @click="confirmChangeGoal"
            >改目标</button>
          </div>
        </header>

        <!-- Nova 的话：楷体手写感，不做系统提示条 -->
        <p class="hand text-[13px] text-soft/90 leading-relaxed quote-line pl-4 mb-6">
          {{ nova }} 说：{{ plan.novaIntro }}
        </p>

        <!-- 每屏一个显眼动作：先测一次 -->
        <button
          @click="router.push('/vocab')"
          class="btn-ink w-full flex items-center justify-between gap-3 px-5 py-4 text-left"
        >
          <span>
            <span class="block text-[14.5px]">今天先做这个 → 测一次，看看你在哪</span>
            <span class="block text-[11px] font-normal opacity-80 mt-1">
              五分钟，量一下大概认得多少词，再决定从哪段起步
            </span>
          </span>
          <span class="text-[20px] leading-none shrink-0">→</span>
        </button>

        <div class="rule-dashed my-6"></div>

        <div class="grid grid-cols-1 md:grid-cols-[1fr_264px] gap-6">

          <!-- ── 左：阶段路线 ── -->
          <section>
            <div class="flex items-baseline justify-between mb-4">
              <span class="text-[11px] tracking-[0.16em] text-faint uppercase">
                {{ plan.kind === 'exam' ? '备考路线' : '场景路线' }}
              </span>
              <span class="text-[10.5px] text-faint tnum">共约 {{ totalWeeks }} 周</span>
            </div>

            <div class="relative pl-1">
              <!-- 竖线 -->
              <span class="absolute left-[11px] top-2 bottom-2 w-[2px] bg-line"></span>

              <div v-for="(s, i) in plan.stages" :key="s.title" class="relative mb-4 last:mb-0">
                <div class="flex items-start gap-3.5">
                  <!-- 节点 -->
                  <span
                    class="relative z-10 mt-0.5 w-[22px] h-[22px] shrink-0 rounded-full border border-line flex items-center justify-center"
                    :class="{
                      'bg-[var(--accent)]': stageState(i) !== 'later',
                      'bg-[var(--card)]': stageState(i) === 'later',
                      'breathe': stageState(i) === 'now',
                    }"
                  >
                    <span
                      v-if="stageState(i) === 'done'"
                      class="text-[10px] text-[#281a47] font-black leading-none"
                    >✓</span>
                    <span
                      v-else-if="stageState(i) === 'now'"
                      class="w-[7px] h-[7px] rounded-full bg-accent"
                    ></span>
                  </span>

                  <!-- 阶段卡 -->
                  <div
                    class="slip flex-1 p-4"
                    :class="stageState(i) === 'later' ? 'opacity-60' : ''"
                  >
                    <div class="flex items-start justify-between gap-2 flex-wrap">
                      <div>
                        <span class="text-[15px] font-black text-ink">{{ s.title }}</span>
                        <span class="text-[10px] text-faint tnum ml-2">· {{ s.weeks }} 周</span>
                      </div>
                      <span
                        class="text-[9.5px] px-2 py-0.5 rounded-[3px] border border-line shrink-0"
                        :class="stageState(i) === 'now' ? 'bg-[var(--accent)] text-[#281a47]' : 'text-faint'"
                      >{{ stageChip(i) }}</span>
                    </div>
                    <p class="text-[11.5px] text-soft mt-1.5 leading-relaxed">{{ s.focus }}</p>
                    <p class="text-[10.5px] text-accent/80 mt-1">目标词量：{{ s.wordGoal }}</p>

                    <!-- 里程碑 -->
                    <ul class="mt-3 space-y-1">
                      <li v-for="m in s.milestones" :key="m" class="flex gap-2 text-[11px] text-soft leading-relaxed">
                        <span class="text-faint/70">·</span><span>{{ m }}</span>
                      </li>
                    </ul>

                    <!-- 能点的任务 -->
                    <div class="flex flex-wrap gap-2 mt-3.5">
                      <button
                        v-for="t in s.tasks"
                        :key="t.label"
                        @click="router.push(t.to)"
                        class="btn-line inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[10.5px]"
                      >
                        <span
                          class="w-[15px] h-[15px] rounded-[2px] border border-accent bg-[var(--accent)] text-[#281a47] text-[9px] font-black flex items-center justify-center leading-none shrink-0"
                        >{{ (MOD[t.module] || { chip: '·' }).chip }}</span>
                        {{ t.label }}
                        <span class="text-faint/70">→</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <!-- ── 右：进度 / 考试信息 / 专属模块 ── -->
          <aside class="space-y-5">
            <!-- 词汇进度：只有一条，不铺百分比 -->
            <div class="sheet p-4">
              <div class="flex items-baseline justify-between">
                <span class="text-[11px] tracking-[0.14em] text-faint uppercase">词走到哪了</span>
                <span class="text-[10px] text-faint tnum">{{ domain?.total || 0 }} 个目标词</span>
              </div>
              <div class="flex items-baseline gap-1.5 mt-2">
                <span class="text-[24px] font-black text-ink tnum leading-none">{{ domain?.learned || 0 }}</span>
                <span class="text-[12px] text-faint">/ {{ domain?.total || 0 }}</span>
              </div>
              <div class="mt-3 h-[8px] rounded-[2px] border border-line bg-[var(--abyss)] overflow-hidden">
                <div
                  class="h-full bg-[var(--accent)] transition-all"
                  :style="{ width: Math.max((domain?.percent || 0), 2) + '%' }"
                ></div>
              </div>
              <!-- 空态让 Nova 说话，不干巴巴一个 0 -->
              <p v-if="!domain?.learned" class="hand text-[11.5px] text-faint/85 mt-3 leading-relaxed">
                {{ nova }} 说：还没开始呢，先去说一句，词会自己长出来。
              </p>
              <p v-else class="text-[10.5px] text-faint mt-2.5 leading-relaxed">
                这些词只在对话里真用到才算进来。
              </p>
              <button class="btn-line w-full mt-3 px-3 py-1.5 text-[11px]" @click="router.push('/words')">
                去看单词本 →
              </button>
            </div>

            <!-- 考试信息：数字都带「约」，并给兜底 -->
            <div v-if="plan.exam" class="slip p-4">
              <span class="text-[11px] tracking-[0.14em] text-faint uppercase">关于这场考试</span>
              <div class="mt-3 space-y-2.5">
                <div v-for="f in plan.exam.facts" :key="f.t" class="flex items-baseline justify-between gap-2">
                  <span class="text-[17px] font-black text-accent tnum leading-none">{{ f.n }}</span>
                  <span class="text-[10.5px] text-soft text-right leading-snug">{{ f.t }}</span>
                </div>
              </div>
              <div class="rule-dashed my-3"></div>
              <p class="text-[10px] text-faint/80 leading-relaxed">{{ plan.exam.note }}</p>
            </div>

            <!-- 专属模块 -->
            <div class="slip p-4">
              <span class="text-[11px] tracking-[0.14em] text-faint uppercase">
                {{ plan.kind === 'exam' ? '这一门的专项' : '给你留的' }}
              </span>
              <div class="mt-3 space-y-2.5">
                <component
                  v-for="sp in plan.specialties"
                  :key="sp.title"
                  :is="sp.to ? 'button' : 'div'"
                  @click="sp.to && router.push(sp.to)"
                  class="w-full text-left block"
                  :class="sp.to ? 'group' : ''"
                >
                  <div class="flex items-start justify-between gap-2">
                    <span class="text-[12px] font-bold group-hover:text-accent transition-colors">{{ sp.title }}</span>
                    <span v-if="sp.to" class="text-faint/70 text-[12px] shrink-0">→</span>
                  </div>
                  <p class="text-[10.5px] text-faint leading-relaxed mt-0.5">{{ sp.desc }}</p>
                </component>
              </div>
            </div>
          </aside>
        </div>

        <!-- 底部：红线 + Nova 一句，别让页脚空着 -->
        <div class="rule-dashed my-7"></div>
        <p class="text-[10.5px] text-faint/80 leading-relaxed">{{ plan.footerNote }}</p>
        <p class="hand text-[12px] text-faint/80 mt-3 leading-relaxed">
          {{ nova }} 说：别急着翻完，走一段算一段。
        </p>
      </template>
    </div>
  </div>

  <!-- 改目标确认弹窗 -->
  <Teleport to="body">
    <div
      v-if="showConfirm"
      class="fixed inset-0 z-50 flex items-center justify-center px-4"
      @click.self="closeConfirm"
    >
      <div class="absolute inset-0 bg-black/30"></div>
      <div class="relative rounded-xl shadow-xl max-w-sm w-full p-5 border border-line/60" style="background: var(--field)">
        <p class="text-[15px] text-ink font-medium">换目标？</p>
        <p class="mt-2 text-[12.5px] text-soft leading-relaxed">
          之前的词进度和练习记录还在，但整条路线会重置——阶段、优先级、每周量都要重新排。
        </p>
        <div class="mt-5 flex items-center justify-end gap-2">
          <button
            @click="closeConfirm"
            class="px-4 py-1.5 rounded-md text-[12.5px] text-soft hover:text-ink hover:bg-[rgba(138,86,230,0.14)] transition"
          >再想想</button>
          <button
            @click="doChangeGoal"
            class="px-4 py-1.5 rounded-md text-[12.5px] bg-accent text-[#281a47] hover:bg-accent/85 transition"
          >确定要换</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
