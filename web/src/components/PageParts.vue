<script setup lang="ts">
// 页脚的一排入口：给空状态页撑住版面，也真的能把人带到下一件事。
//
// 为什么要它：这些页面在数据少的时候只有左上一小坨，下面全是纸。
// 一排横向的、能直接点的东西，比「暂无数据」有用得多。
//
// 用法：<PageParts :items="[...]" title="还能去哪儿" />

import { useRouter } from 'vue-router'

withDefaults(
  defineProps<{
    title?: string
    hint?: string
    items: { to: string; title: string; desc: string }[]
    cols?: number
  }>(),
  { title: '还能去哪儿', hint: '不用今天做完', cols: 4 }
)

const router = useRouter()
</script>

<template>
  <section v-if="items.length" class="mt-10 pt-6 border-t border-line/70">
    <div class="flex items-baseline justify-between mb-3">
      <h2 class="text-[10px] tracking-[0.18em] text-faint uppercase">{{ title }}</h2>
      <span v-if="hint" class="text-[10.5px] text-faint">{{ hint }}</span>
    </div>

    <div
      class="grid grid-cols-2 gap-x-6 gap-y-1"
      :class="cols === 3 ? 'md:grid-cols-3' : 'md:grid-cols-4'"
    >
      <button
        v-for="c in items"
        :key="c.to"
        @click="router.push(c.to)"
        class="group text-left py-2 border-b border-line/40 hover:border-rule transition-colors"
      >
        <span class="block text-[13px] text-soft group-hover:text-ink transition-colors">{{ c.title }}</span>
        <span class="block text-[10.5px] text-faint mt-0.5 truncate">{{ c.desc }}</span>
      </button>
    </div>
  </section>
</template>
