<script setup lang="ts">
// 消息：不画气泡框。
//
// 排版规则：
//   她说的 —— 无框英文 + 下方中文翻译（自动加载）+ 听/留按钮
//   你说的 —— 缩进 + 浅色底；说错的部分有批注
//
// 翻译说明（用户 2026-11-04 要求「每段英文下面要有中文翻译」）：
//   她的回复渲染完成后自动调 /api/translate（带缓存，同一句只翻一次），
//   翻译默认展开，点一下可以收起。

import { ref, watch } from 'vue'
import { api } from '../lib/api'

const props = defineProps<{ msg: any; speaking: boolean; saved?: boolean }>()
const emit = defineEmits<{ play: [text: string, id: string]; save: [text: string, msg: any] }>()

function lines(text: string) {
  return text.split('\n').filter((l) => l.trim().length)
}

// ── 翻译 ──
const zh = ref('')
const zhLoading = ref(false)
const zhOpen = ref(true)
const translated = ref('') // 已翻译过的原文，防止重复请求

/**
 * 监听「内容」和「是否还在流式输出」两个信号。
 *
 * 为什么要监听 streaming：流式回复期间 content 一直在变，但那时翻译
 * 没意义（句子还不完整）；等 streaming 变 false 时 content 反而不再变化，
 * 只监听 content 的话会永远漏掉最后一次触发 —— 表现为「最后一条回复
 * 没有中文翻译」。监听 streaming 正好补上这一刀。
 */
watch(
  [() => props.msg.content, () => props.msg.streaming],
  async ([val, streaming]) => {
    if (props.msg.role !== 'assistant' || streaming) return
    const text = String(val || '').trim()
    if (!text || text.startsWith('—')) return
    if (translated.value === text) return // 同一句不重翻
    translated.value = text
    zhLoading.value = true
    try {
      const r = await api.translate([text])
      // 后端 /api/translate 返回 { zh: [...] }
      zh.value = (Array.isArray(r?.zh) ? r.zh[0] : r?.zh || '').trim()
    } catch {
      zh.value = ''
    }
    zhLoading.value = false
  },
  { immediate: true }
)
</script>

<template>
  <div class="msg-in">
    <!-- 系统行（关系升级） -->
    <div v-if="msg.content.startsWith('—')" class="flex items-center gap-3 py-2">
      <span class="flex-1 rule-dashed"></span>
      <span class="text-[11.5px] text-faint whitespace-nowrap">{{ msg.content }}</span>
      <span class="flex-1 rule-dashed"></span>
    </div>

    <!-- 你说的 -->
    <template v-else-if="msg.role === 'user'">
      <div class="flex justify-end">
        <div class="max-w-[86%]">
          <div class="text-[11px] text-faint text-right mb-1 tracking-wide">你</div>
          <div class="px-3.5 py-2.5 rounded-xl border border-line/70" style="background: var(--bubble)">
            <p class="text-[14px] leading-relaxed prose-en whitespace-pre-wrap text-ink">{{ msg.content }}</p>
          </div>

          <!-- 批注：划掉 → 改法 → 为什么 -->
          <div v-if="msg.correction" class="mt-2.5 pl-3 border-l-2 border-accent/35">
            <div class="text-[11px] tracking-[0.14em] text-faint uppercase mb-1">改一下</div>
            <p class="prose-en text-[14px] leading-relaxed">
              <span v-if="msg.correction.original" class="strike text-soft/80">{{ msg.correction.original }}</span>
              <span class="text-accent mx-1.5">→</span>
              <span class="mark-hl text-[#281a47]">{{ msg.correction.better }}</span>
            </p>
            <p v-if="msg.correction.why" class="text-[13px] text-accent/90 mt-1 leading-relaxed">
              {{ msg.correction.why }}
            </p>
          </div>

          <!-- 收进本子的词 -->
          <div v-if="msg.words?.length" class="flex flex-wrap gap-x-2.5 gap-y-1 mt-2 justify-end">
            <span
              v-for="w in msg.words"
              :key="w.word"
              class="inline-flex items-baseline gap-1 text-[12px] text-faint"
            >
              <span class="prose-en text-soft">{{ w.word }}</span>
              <span class="text-faint/70">{{ w.meaning }}</span>
            </span>
          </div>
        </div>
      </div>
    </template>

    <!-- 她说的：英文 + 中文翻译 -->
    <template v-else>
      <div class="max-w-[94%] pl-3.5" style="border-left: 2px solid rgba(168, 140, 255, 0.30)">
        <p
          class="prose-en text-[15px] leading-[1.8] whitespace-pre-wrap text-ink"
          :class="msg.streaming && !msg.content ? 'caret' : ''"
        >
          <template v-for="(l, i) in lines(msg.content)" :key="i">{{ l }}<br v-if="i < lines(msg.content).length - 1" /></template>
        </p>

        <!-- 中文翻译：回复完自动加载，点一下收起/展开 -->
        <div v-if="!msg.streaming && msg.content" class="mt-1.5">
          <button
            v-if="zh"
            @click="zhOpen = !zhOpen"
            class="min-h-[32px] text-[12px] text-faint hover:text-soft transition-colors"
            :title="zhOpen ? '收起翻译' : '展开翻译'"
          >
            {{ zhOpen ? '▾ 中文' : '▸ 中文' }}
          </button>
          <span v-else-if="zhLoading" class="text-[12px] text-faint breathe">翻译中…</span>

          <p v-if="zh && zhOpen" class="text-[14px] leading-relaxed text-soft mt-1 pl-1">
            {{ zh }}
          </p>
        </div>

        <div v-if="!msg.streaming && msg.content" class="mt-2.5 flex items-center gap-2">
          <!-- 听：默认朗读（这里是「说话功能」页，声音是核心） -->
          <button
            @click="emit('play', msg.content, msg.id)"
            class="inline-flex items-center gap-1.5 min-h-[36px] text-[12px] px-3 py-1.5 rounded-full border transition-colors"
            :class="speaking
              ? 'border-accent/60 text-accent bg-accent/10'
              : 'border-line text-faint hover:border-accent/50 hover:text-accent'"
          >
            <span>{{ speaking ? '停' : '▶ 听这句' }}</span>
            <span v-if="speaking" class="eq" style="height: 9px">
              <i style="animation-delay: 0ms"></i><i style="animation-delay: 120ms"></i><i style="animation-delay: 240ms"></i>
            </span>
          </button>

          <!-- 收藏这句：进跟读池 -->
          <button
            @click="emit('save', msg.content, msg)"
            class="inline-flex items-center gap-1 min-h-[36px] text-[12px] px-3 py-1.5 rounded-full border transition-colors"
            :class="saved
              ? 'border-accent/60 text-accent bg-accent/10'
              : 'border-line text-faint hover:border-accent/50 hover:text-accent'"
            :title="saved ? '已经留下了' : '留下这句，进跟读'"
          >
            {{ saved ? '✓ 留下了' : '✎ 留下这句' }}
          </button>
        </div>
      </div>
    </template>
  </div>
</template>
