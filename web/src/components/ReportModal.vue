<script setup lang="ts">
import { computed } from 'vue'
import { useApp } from '../stores/app'

const props = defineProps<{ report: any }>()
const emit = defineEmits<{ close: []; cards: [] }>()
const app = useApp()

const cards = computed(() => props.report?.cards || [])
const episodes = computed(() => props.report?.episodes || [])
</script>

<template>
  <div class="fixed inset-0 z-50 bg-black/65 backdrop-blur-md flex items-end sm:items-center justify-center" @click.self="emit('close')">
    <div class="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto no-scrollbar sheet rounded-t-3xl sm:rounded-3xl px-6 pt-6 pb-6 safe-b msg-in">
      <div class="flex items-center justify-between mb-1">
        <div class="flex items-center gap-2">
          <span class="w-1 h-1 rounded-full bg-accent"></span>
          <span class="text-[10px] tracking-[0.24em] text-soft uppercase">Session Review</span>
        </div>
        <button @click="emit('close')" class="w-7 h-7 rounded-lg grid place-items-center text-soft hover:text-ink transition-colors">×</button>
      </div>

      <p class="text-[16px] leading-relaxed text-ink mt-3">{{ report?.summary || `今天聊了 ${report?.turns || 0} 轮。` }}</p>

      <!-- 场景复盘：目标命中 -->
      <section v-if="report?.scenario" class="mt-5">
        <div class="rounded-2xl p-4" :style="`background:${report.scenario.color}14; border:1px solid ${report.scenario.color}3a`">
          <div class="flex items-center justify-between mb-3">
            <div class="flex items-center gap-2">
              <span class="text-[15px]">{{ report.scenario.emoji }}</span>
              <span class="text-[12px] font-semibold" :style="`color:${report.scenario.color}`">{{ report.scenario.title }}</span>
            </div>
            <span class="text-[11px] tnum" :style="`color:${report.scenario.color}`">
              {{ report.scenario.hitCount }} / {{ report.scenario.goals.length }}
            </span>
          </div>
          <ul class="space-y-1.5">
            <li v-for="(g, i) in report.scenario.goals" :key="i" class="flex items-start gap-2 text-[12px]">
              <span class="shrink-0 w-4 h-4 rounded grid place-items-center text-[9px] mt-0.5"
                    :style="g.hit ? `background:${report.scenario.color}33; color:${report.scenario.color}` : 'background:rgba(138,86,230,0.20); color:rgba(200,185,230,.55)'">
                {{ g.hit ? '✓' : '·' }}
              </span>
              <span :class="g.hit ? 'text-ink' : 'text-soft/55'">{{ g.text }}</span>
            </li>
          </ul>
          <p v-if="report.scenario.bestMoment" class="mt-3 pt-3 border-t text-[12px] text-soft/85 prose-en leading-relaxed"
             :style="`border-color:${report.scenario.color}26`">
            「{{ report.scenario.bestMoment }}」
          </p>
        </div>
      </section>

      <div class="mt-5 grid grid-cols-3 gap-2">
        <div class="rounded-2xl px-2 py-3.5 text-center" style="background:rgba(138,86,230,0.14); border:1px solid rgba(168,140,255,0.22)">
          <div class="text-[22px] font-bold tnum text-ink">{{ report?.turns ?? 0 }}</div>
          <div class="text-[9.5px] text-soft mt-1">轮对话</div>
        </div>
        <div class="rounded-2xl px-2 py-3.5 text-center" style="background:rgba(255,210,77,.10); border:1px solid rgba(255,210,77,.24)">
          <div class="text-[22px] font-bold tnum" style="color:var(--moss)">{{ cards.length }}</div>
          <div class="text-[9.5px] text-soft mt-1">张新卡</div>
        </div>
        <div class="rounded-2xl px-2 py-3.5 text-center" style="background:rgba(138,86,230,.14); border:1px solid rgba(138,86,230,.26)">
          <div class="text-[17px] font-bold text-accent mt-0.5">{{ report?.relation?.level?.name || app.levelName }}</div>
          <div class="text-[9.5px] text-soft mt-1.5">关系</div>
        </div>
      </div>

      <!-- 她记住了什么 -->
      <section v-if="episodes.length" class="mt-7">
        <h3 class="text-[9.5px] tracking-[0.22em] text-soft/75 uppercase mb-2.5 flex items-center gap-1.5">
          <span class="w-1 h-1 rounded-full bg-accent"></span>她记住了
        </h3>
        <ul class="space-y-2">
          <li v-for="(e, i) in episodes" :key="i"
              class="flex gap-2.5 text-[13px] leading-relaxed rounded-xl px-3 py-2.5"
              style="background:rgba(138,86,230,.14); border:1px solid rgba(168,140,255,.26)">
            <span class="text-accent/80 shrink-0 mt-0.5">◆</span>
            <span>{{ e.event }}<span v-if="e.followup" class="text-soft/70"> → {{ e.followup }}</span></span>
          </li>
        </ul>
      </section>

      <!-- 表达升级 -->
      <section v-if="cards.length" class="mt-7">
        <h3 class="text-[9.5px] tracking-[0.22em] text-soft/75 uppercase mb-2.5 flex items-center gap-1.5">
          <span class="w-1 h-1 rounded-full bg-lime"></span>说得更好一点
        </h3>
        <div class="space-y-2.5">
          <div v-for="(c, i) in cards" :key="i" class="rounded-xl p-3.5"
               style="background:linear-gradient(135deg,rgba(138,86,230,0.20),rgba(138,86,230,0.14)); border:1px solid rgba(168,140,255,0.22)">
            <p class="text-[12.5px] text-soft/55 line-through decoration-soft/25 prose-en">{{ c.original }}</p>
            <p class="text-[15px] text-ink mt-1 prose-en">{{ c.better }}</p>
            <p v-if="c.note" class="text-[10.5px] text-soft/80 mt-1.5">{{ c.note }}</p>
          </div>
        </div>
      </section>

      <div class="mt-7 space-y-2.5">
        <button
          @click="emit('cards')"
          class="w-full h-12 rounded-2xl btn-ink text-[15px] font-semibold"
        >
          去学习中心（{{ (report?.cardStats?.due ?? 0) + (report?.wordStats?.due ?? 0) }} 项待复习）
        </button>
        <button @click="emit('close')" class="w-full h-11 rounded-2xl border border-white/12 text-soft text-[14px] hover:text-ink transition-colors">
          明天见
        </button>
      </div>
    </div>
  </div>
</template>
