<script setup lang="ts">
// 今天：这本本子摊开在桌上的那一页。
//
// 为什么要有这一页：八个章节摆在那儿，每次打开都得先做一道选择题——
// 今天练哪个？选不出来就关掉了。这里替你把顺序排好，
// 但**你可以一次都不点**：它只是建议，不是任务。
//
// 版式上刻意做成左右两栏（桌面）。左栏是「该做什么」，
// 右栏是「材料长什么样」——右边有真东西可看，页面就不会空。

import { ref, onMounted, computed } from 'vue'
import { useRouter } from 'vue-router'
import { useApp } from '../stores/app'
import { api } from '../lib/api'
import { speak } from '../lib/speech'
import NotifyBell from '../components/NotifyBell.vue'

const router = useRouter()
const app = useApp()

const loading = ref(true)
const d = ref<any>(null)

onMounted(load)

async function load() {
  try {
    d.value = await api.today()
  } catch {
    d.value = null
  }
  loading.value = false
}

const greetingZh = computed(() => {
  const h = new Date().getHours()
  if (h < 6) return '夜里'
  if (h < 11) return '早上'
  if (h < 14) return '中午'
  if (h < 19) return '下午'
  return '晚上'
})

const totalMinutes = computed(
  () => (d.value?.plan || []).reduce((a: number, p: any) => a + p.minutes, 0)
)

const maxTurns = computed(() => Math.max(1, ...(d.value?.days || []).map((x: any) => x.turns || 0)))

function hear(text: string) {
  if (!text) return
  speak(text, { voice: app.currentVoice(), ttsFetch: api.tts, force: true })
}

/** 给计划项配一个手写的序号，不用图标 */
const noOf = (i: number) => '一二三四五六七八九十'[i] || String(i + 1)

/** 底部的「还没翻过的页」：跟左栏目的一致，但这里只说它是什么 */
const more = [
  { to: '/call', title: '桌宠电话', desc: '给她打个电话，全程中文' },
  { to: '/dictation', title: '听写练习', desc: '听发音把词敲出来' },
  { to: '/vocab', title: '词汇测评', desc: '五分钟，测词汇量' },
  { to: '/memory', title: '她记得的', desc: '你说过的事' },
  { to: '/settings?tab=me', title: '你的样子', desc: '她怎么认识你' },
]

/** 今天到期的复习量（cards + words）
 * 优先用 /api/today 返回的 stats.dueCards / stats.dueWords，
 * 拿不到再 fallback 到 app store。用 ?? 而不是 ||，避免 0 被跳过。 */
const dueCards = computed(() => d.value?.stats?.dueCards ?? app.cards?.due ?? 0)
const dueWords = computed(() => d.value?.stats?.dueWords ?? app.me?.words?.due ?? 0)
const totalDue = computed(() => dueCards.value + dueWords.value)
</script>

<template>
  <div class="flex-1 flex flex-col overflow-y-auto no-scrollbar">
    <div class="w-full px-5 md:px-8 pb-28 md:pb-12">
      <div v-if="loading" class="py-24 text-center text-[12px] text-faint breathe">…</div>

      <template v-else-if="d">
        <!-- ── 页眉：日期 + 她开口的第一句 ── -->
        <header class="pt-7 md:pt-10 pb-7">
          <div class="flex items-baseline justify-between gap-4">
            <span class="text-[12px] tracking-[0.18em] text-faint uppercase">
              {{ d.date }} · {{ greetingZh }}
            </span>
            <div class="flex items-center gap-3 shrink-0">
              <button
                @click="router.push('/stats')"
                class="text-[12px] text-faint hover:text-accent transition-colors"
              >
                学习复盘 →
              </button>
              <NotifyBell class="md:hidden" />
            </div>
          </div>

          <p class="mt-4 text-[22px] md:text-[28px] leading-[1.6] text-ink read">
            「{{ d.opening.line }}」
          </p>
          <p class="mt-2 text-[14px] text-soft">{{ d.opening.zh }}</p>
        </header>

        <!-- ── 到期复习提醒：有 due 才显示（暖色只在这里出现，代表“她在等你”） ── -->
        <div
          v-if="totalDue > 0"
          class="mb-5 flex items-center gap-2 px-3.5 py-2.5 rounded-lg border-2 border-warm/45 bg-warm/[0.08] text-[13px]"
        >
          <span class="text-warm">📌</span>
          <span class="text-warm">今天该复习：</span>
          <button
            v-if="dueCards > 0"
            @click="router.push('/cards')"
            class="px-2 py-0.5 rounded-full bg-warm text-black text-[11px] font-bold border border-line hover:bg-warmDeep transition"
          >句型卡 {{ dueCards }}</button>
          <button
            v-if="dueWords > 0"
            @click="router.push('/words')"
            class="px-2 py-0.5 rounded-full bg-warmDeep text-black text-[11px] font-bold border border-line hover:bg-warm transition"
          >单词 {{ dueWords }}</button>
        </div>

        <!-- 打开页面就是见面，不再用签到奖励制造任务感。 -->
        <div
          class="mb-5 flex items-center gap-3 px-3.5 py-2.5 rounded-lg border border-line/70 bg-[rgba(138,86,230,0.14)]"
        >
          <span class="text-[14px] text-soft">今天来过了</span>
          <span class="text-[12px] text-faint ml-auto">不用签到，打开这一页就算见面。</span>
        </div>

        <div class="rule-dashed mb-1"></div>

        <!-- ── 两栏 ── -->
        <div class="grid md:grid-cols-[1.15fr_0.85fr] gap-8 md:gap-10 pt-6">
          <!-- 左：今天先做什么 -->
          <section>
            <div class="flex items-baseline justify-between mb-4">
              <h2 class="text-[15px] tracking-[0.12em] uppercase text-soft">今天先做什么</h2>
              <span class="text-[12px] text-faint tnum">约 {{ totalMinutes }} 分钟</span>
            </div>

            <!-- 已经做过的：先说这个，别让今天从头开始 -->
            <div v-if="d.doneToday.length" class="mb-5 flex flex-wrap gap-x-4 gap-y-1.5">
              <span v-for="x in d.doneToday" :key="x.kind" class="text-[13px] text-moss">
                ✓ {{ x.text }}
              </span>
            </div>

            <ol class="space-y-1">
              <li v-for="(p, i) in d.plan" :key="p.id">
                <button
                  @click="router.push(p.href)"
                  class="group w-full text-left flex items-start gap-3.5 py-3 -mx-2 px-2 rounded-lg transition-colors hover:bg-[rgba(138,86,230,0.14)]"
                >
                  <span class="hand text-[13px] text-faint/80 pt-[3px] w-4 shrink-0">{{ noOf(i) }}</span>

                  <span class="min-w-0 flex-1">
                    <span class="flex items-baseline gap-2 flex-wrap">
                      <span
                        class="text-[16.5px] transition-colors"
                        :class="p.primary ? 'text-ink font-medium' : 'text-soft group-hover:text-ink'"
                      >
                        {{ p.title }}
                      </span>
                      <span
                        v-if="p.fresh"
                        class="text-[9.5px] px-1.5 py-[1px] rounded-sm text-accent"
                        style="background: rgba(168, 68, 44, 0.09)"
                      >
                        新的
                      </span>
                    </span>
                    <span class="block text-[13px] text-faint mt-1 leading-relaxed">{{ p.why }}</span>
                  </span>

                  <span class="text-[12px] text-faint/80 tnum pt-[3px] shrink-0">{{ p.minutes }}′</span>
                </button>
              </li>
            </ol>

            <p class="hand text-[13px] text-faint/85 mt-6 leading-relaxed">
              排好了，但不用照着走。
            </p>
          </section>

          <!-- 右：材料长什么样（这一栏是「不空」的关键） -->
          <section class="space-y-3.5">
            <!-- 收藏的句子 / 或她最近说的 -->
            <div v-if="d.preview.saved.length" class="sheet p-4">
              <div class="flex items-baseline justify-between mb-2.5">
                <span class="text-[11.5px] tracking-[0.14em] text-faint uppercase">你留下的句子</span>
                <button @click="router.push('/shadow')" class="text-[12px] text-soft hover:text-accent">去念 →</button>
              </div>
              <div v-for="s in d.preview.saved" :key="s.id" class="py-1.5">
                <p class="prose-en text-[15px] text-ink leading-snug">{{ s.text }}</p>
                <p v-if="s.times" class="text-[11.5px] text-faint mt-0.5">念过 {{ s.times }} 次</p>
              </div>
            </div>

            <!-- 一个待复习的词 -->
            <div v-if="d.preview.word" class="sheet p-4">
              <div class="flex items-baseline justify-between mb-1">
                <span class="text-[11.5px] tracking-[0.14em] text-faint uppercase">该复习的词</span>
                <button
                  @click="hear(d.preview.word.word)"
                  class="text-[12px] text-soft hover:text-accent transition-colors"
                  aria-label="听发音"
                >
                  🔊
                </button>
              </div>
              <p class="prose-en text-[22px] text-ink leading-none mt-2">{{ d.preview.word.word }}</p>
              <p class="text-[12px] text-faint mt-1.5">{{ d.preview.word.phonetic }}</p>
              <p class="text-[14px] text-soft mt-2">{{ d.preview.word.meaning || '（还没写释义）' }}</p>
            </div>

            <!-- 一张句型卡 -->
            <div v-if="d.preview.card" class="slip p-4">
              <span class="text-[11.5px] tracking-[0.14em] text-faint uppercase">一句更好的说法</span>
              <p class="prose-en text-[14px] text-faint strike mt-2">{{ d.preview.card.original }}</p>
              <p class="prose-en text-[15px] text-ink mt-1.5">→ {{ d.preview.card.better }}</p>
              <p v-if="d.preview.card.note" class="annot text-[12px] mt-1.5">{{ d.preview.card.note }}</p>
            </div>

            <!-- 一段听力 -->
            <div v-if="d.preview.clip" class="sheet p-4">
              <div class="flex items-baseline justify-between mb-2">
                <span class="text-[11.5px] tracking-[0.14em] text-faint uppercase">今天这一段</span>
                <span class="text-[11.5px] text-faint">L{{ d.preview.clip.level }} · {{ d.preview.clip.seconds }}″</span>
              </div>
              <p class="text-[15px] text-ink">{{ d.preview.clip.title_zh }}</p>
              <p class="prose-en text-[14px] text-soft mt-1 leading-relaxed">{{ d.preview.clip.firstLine }}</p>
              <button
                @click="router.push('/listening')"
                class="mt-2.5 text-[12.5px] text-soft hover:text-accent transition-colors"
              >
                一句一句听 →
              </button>
            </div>

            <!-- 没有素材时：给一句能直接用的，不留白 -->
            <div v-if="!d.preview.word && !d.preview.card && !d.preview.clip && !d.preview.saved.length" class="sheet p-5">
              <p class="text-[15px] text-ink">还没有素材。</p>
              <p class="text-[13px] text-soft mt-1.5 leading-relaxed">
                跟她聊两句，词和句子会自己长出来——这里就有东西可看了。
              </p>
              <button @click="router.push('/chat')" class="btn-ink px-4 h-9 text-[12px] mt-3.5">
                去说两句
              </button>
            </div>

            <!-- 这两周 -->
            <div v-if="d.days.length && d.stats.streak" class="pt-1">
              <div class="flex items-baseline justify-between mb-2">
                <span class="text-[11.5px] tracking-[0.14em] text-faint uppercase">这两周</span>
                <span class="text-[12px] text-faint tnum">连续 {{ d.stats.streak }} 天</span>
              </div>
              <div class="flex items-end gap-[3px] h-10">
                <div v-for="x in d.days" :key="x.day" class="flex-1 flex flex-col justify-end" :title="x.day">
                  <div
                    class="w-full rounded-[1px]"
                    :style="{
                      height: Math.max(2, Math.min(40, ((x.turns || 0) / maxTurns) * 40)) + 'px',
                      background: x.turns ? 'var(--ink)' : 'var(--line)',
                      opacity: x.turns ? 0.75 : 0.5,
                    }"
                  ></div>
                </div>
              </div>
            </div>
            <div v-else class="pt-1">
              <p class="text-[11.5px] tracking-[0.14em] text-faint uppercase mb-2">这两周</p>
              <p class="text-[12.5px] text-faint/90 leading-relaxed">
                还没有记录。今天说一句，这里就有一条竖线。
              </p>
            </div>
          </section>
        </div>

        <!-- 底部：整幅宽的一排入口。页面短的时候靠它把版面撑住，也真的有用 -->
        <section class="mt-10 pt-6 border-t border-line/70">
          <div class="flex items-baseline justify-between mb-3">
            <h2 class="text-[11.5px] tracking-[0.16em] text-faint uppercase">还没翻过的页</h2>
            <span class="text-[12px] text-faint">不用今天做完</span>
          </div>

          <div class="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-1">
            <button
              v-for="c in more"
              :key="c.to"
              @click="router.push(c.to)"
              class="group text-left py-2 border-b border-line/40 hover:border-rule transition-colors"
            >
              <span class="block text-[14.5px] text-soft group-hover:text-ink transition-colors">
                {{ c.title }}
              </span>
              <span class="block text-[12px] text-faint mt-0.5 truncate">{{ c.desc }}</span>
            </button>
          </div>
        </section>

        <!-- 页脚：一句她的话 -->
        <p class="hand text-[13px] text-faint/85 mt-8 leading-relaxed">
          {{ app.companion?.name || 'Nova' }} 说：{{ d.stats.turns ? '今天已经说过了，那就够了。' : '不用说得好，说就行。' }}
        </p>
      </template>

      <div v-else class="py-24 text-center">
        <p class="text-[13px] text-soft">没读到今天的安排</p>
        <button @click="load" class="btn-line px-4 h-9 text-[12px] mt-3">再试一次</button>
      </div>
    </div>
  </div>
</template>
