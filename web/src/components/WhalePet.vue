<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { registerWhale } from '../lib/whale'
import { useApp } from '../stores/app'
import { applyPetAction, loadPetStats, type PetStats } from '../lib/pet-stats'
import { playEffect, playStep, playTouch } from '../lib/effects'
import { api } from '../lib/api'
import { petSay, stopPetSpeech } from '../lib/petspeech'

/**
 * 鲸鱼娘桌宠（全站）
 * 内部是独立 iframe（public/whale-musume.html），通过 contentWindow 调用其全局函数。
 * 站内答题结果通过 window 的 `echo:pet-say` 事件驱动：
 *   right → 开心拍手   wrong → 委屈   proud → 连对蹦跳
 *
 * 养成分工：
 *   - 等级 / 连续天数：读网站真实的 app.level / app.me，不另存
 *   - 好感度 / 饱食度：只存本浏览器（lib/pet-stats.ts）
 */
const frame = ref<HTMLIFrameElement | null>(null)
const app = useApp()
const router = useRouter()
const route = useRoute()
// 显示状态以服务端资料为准。AppShell 只在登录资料加载完成后挂载桌宠，
// 所以这里直接读取 petOn；不能默认打开，否则设置里写着“关”角色仍会出现。
const quietUntilKey = 'echo.pet.quietUntil'
const quietNow = () => {
  try {
    return Number(localStorage.getItem(quietUntilKey) || 0) > Date.now()
  } catch {
    return false
  }
}
const visible = ref(app.petOn && !quietNow())
const menuOpen = ref(false)
const companionOpen = ref(false)
const companionLoading = ref(false)
const companionSpeaking = ref(false)
const companionLine = ref<{ zh: string; en: string } | null>(null)
const memoryText = ref('')
const companionError = ref('')
const stats = ref<PetStats>({ affinity: 0, hunger: 0, updatedAt: 0 })
const dragX = ref(0)
const dragY = ref(0)
const roamX = ref(0)
const dragging = ref(false)
const menuBelow = ref(false)
const dragStyle = computed(() => ({ translate: `${dragX.value + roamX.value}px ${dragY.value}px` }))
let ready = false
let petDoc: Document | null = null
const pending: Array<{ fn: string; args: unknown[] }> = []
let quietTimer: ReturnType<typeof setInterval> | null = null
let autonomyTimer: ReturnType<typeof setTimeout> | null = null
let autonomyBusy = false
let lastInteractionAt = Date.now()

const level = computed(() => {
  const lv = app.level as any
  return lv && typeof lv.level === 'number' ? lv.level : 0
})
const streak = computed(() => Number((app.me as any)?.relation?.streak) || 0)

function call(fn: string, ...args: unknown[]) {
  const win = frame.value?.contentWindow as any
  if (!win || !ready || typeof win[fn] !== 'function') {
    pending.push({ fn, args })
    return false
  }
  win[fn](...args)
  return true
}

function onLoad() {
  setTimeout(() => {
    ready = true
    pending.splice(0).forEach((p) => call(p.fn, ...p.args))
    call('petHello')
    greetOncePerDay()
  }, 350)
  // iframe 内的右键事件不会冒泡到父页面，所以直接挂到它的 document 上
  petDoc = frame.value?.contentDocument || null
  petDoc?.addEventListener('contextmenu', onPetContextMenu)
  // 用 capture：iframe 内部可能 stopPropagation，冒泡阶段会漏掉
  petDoc?.addEventListener('pointerdown', onPetPointerDown, true)
  petDoc?.addEventListener('pointermove', onPetPointerMove, true)
  petDoc?.addEventListener('pointerup', onPetPointerUp, true)
  petDoc?.addEventListener('pointercancel', onPetPointerCancel, true)
  petDoc?.addEventListener('lostpointercapture', onPetPointerCancel, true)
  // 禁止浏览器把拖动桌宠的手势当成页面滚动
  petDoc?.documentElement.style.setProperty('touch-action', 'none')
  petDoc?.body?.style.setProperty('touch-action', 'none')
}

const PET_WIDTH = 212
const PET_HEIGHT = 300
let activePointerId: number | null = null
let didDrag = false
let downX = 0
let downY = 0
let startDragX = 0
let startDragY = 0
let comboCount = 0
let lastTapAt = 0

const tapScene = computed(() => {
  if (route.path === '/chat' || route.path === '/call') return 'chat'
  if (
    ['/words', '/dictation', '/shadow', '/cards', '/listening', '/scenario', '/vocab'].includes(
      route.path,
    )
  ) {
    return 'study'
  }
  return 'idle'
})

/** 把 iframe 内坐标换算成主页面坐标，同时兼容手机端缩放。 */
function petPoint(e: PointerEvent) {
  const el = frame.value
  if (!el) return { x: e.clientX, y: e.clientY }
  const rect = el.getBoundingClientRect()
  const scaleX = rect.width / el.offsetWidth || 1
  const scaleY = rect.height / el.offsetHeight || 1
  return { x: rect.left + e.clientX * scaleX, y: rect.top + e.clientY * scaleY }
}

/** 拖动使用相对默认位置的偏移；每次移动都限制在可视区域内。 */
function setDragPosition(x: number, y: number) {
  const mobile = window.innerWidth <= 768
  const defaultLeft = window.innerWidth - PET_WIDTH - (mobile ? 0 : 8)
  const defaultTop = window.innerHeight - PET_HEIGHT - (mobile ? 78 : 8)
  const maxLeft = Math.max(0, window.innerWidth - PET_WIDTH)
  const maxTop = Math.max(0, window.innerHeight - PET_HEIGHT)
  const left = Math.min(Math.max(0, defaultLeft + x), maxLeft)
  const top = Math.min(Math.max(0, defaultTop + y), maxTop)
  dragX.value = left - defaultLeft
  dragY.value = top - defaultTop
  // 靠近顶部时把菜单改到桌宠下方，避免菜单被拖出屏幕
  menuBelow.value = top < 280
}

function onPetPointerDown(e: PointerEvent) {
  if (e.button !== 0 || activePointerId !== null) return
  lastInteractionAt = Date.now()
  // 从当前漫游位置接着拖，避免手指一碰就瞬移回右下角。
  dragX.value += roamX.value
  roamX.value = 0
  activePointerId = e.pointerId
  didDrag = false
  const point = petPoint(e)
  downX = point.x
  downY = point.y
  startDragX = dragX.value
  startDragY = dragY.value
  // 捕获指针后，拖出 iframe 也能继续收到移动和抬起事件
  ;(e.target as Element | null)?.setPointerCapture(e.pointerId)
}

function onPetPointerMove(e: PointerEvent) {
  if (e.pointerId !== activePointerId) return
  const point = petPoint(e)
  const dx = point.x - downX
  const dy = point.y - downY
  if (!didDrag && Math.hypot(dx, dy) <= 8) return
  if (!didDrag) {
    didDrag = true
    dragging.value = true
    closeMenu()
  }
  setDragPosition(startDragX + dx, startDragY + dy)
  e.preventDefault()
}

function finishPetDrag() {
  activePointerId = null
  didDrag = false
  dragging.value = false
}

function petContext(tapCount = 1) {
  return {
    tapCount,
    tapScene: tapScene.value,
    dueCards: app.cards?.due || 0,
    dueWords: app.me?.words?.due || 0,
    todayTurns: app.me?.today?.turns || 0,
  }
}

async function openCompanion() {
  if (!visible.value || companionOpen.value) return
  // 她听见你叫她，就回到右下角固定位置再说话。
  roamX.value = 0
  menuOpen.value = false
  companionOpen.value = true
  companionLoading.value = true
  companionError.value = ''
  memoryText.value = ''
  companionLine.value = null

  try {
    const r = await api.memory()
    const latest = Array.isArray(r?.episodes) ? r.episodes[0] : null
    const event = String(latest?.event || '').trim()
    const followup = String(latest?.followup || '').trim()
    if (event) {
      memoryText.value = followup
        ? `你上次说「${event}」。${followup}`
        : `你上次说「${event}」。后来怎么样了？`
      companionLine.value = {
        zh: memoryText.value,
        en: 'You mentioned that last time. How did it turn out?',
      }
    } else {
      companionLine.value = {
        zh: '今天想跟我说一件小事吗？',
        en: 'Tell me one small thing about today.',
      }
    }
  } catch {
    companionLine.value = {
      zh: '今天想跟我说一件小事吗？',
      en: 'Tell me one small thing about today.',
    }
  } finally {
    companionLoading.value = false
  }
}

function closeCompanion() {
  companionOpen.value = false
  companionError.value = ''
}

async function listenToPet() {
  if (companionSpeaking.value) {
    stopPetSpeech()
    companionSpeaking.value = false
    return
  }
  companionSpeaking.value = true
  companionError.value = ''
  try {
    const line = await petSay({
      event: 'greeting',
      context: petContext(),
      voice: app.currentVoice(),
      speak: true,
    })
    if (line?.zh || line?.en) {
      companionLine.value = {
        zh: line.zh || companionLine.value?.zh || '',
        en: line.en || companionLine.value?.en || '',
      }
      memoryText.value = ''
      call('petEncourage', line.zh || '')
    } else {
      companionError.value = '这次没听见她的声音，再试一次吧。'
    }
  } finally {
    companionSpeaking.value = false
  }
}

function startPetTalk() {
  closeCompanion()
  router.push('/chat')
}

function openPetMemory() {
  closeCompanion()
  router.push('/memory')
}

function quietFor30() {
  try {
    localStorage.setItem(quietUntilKey, String(Date.now() + 30 * 60 * 1000))
  } catch {
    /* 隐私模式忽略 */
  }
  closeCompanion()
  closeMenu()
  stopPetSpeech()
  visible.value = false
  scheduleQuietReturn()
}

function scheduleQuietReturn() {
  if (quietTimer || !app.petOn) return
  quietTimer = setInterval(() => {
    if (!app.petOn) {
      if (quietTimer) clearInterval(quietTimer)
      quietTimer = null
      return
    }
    if (quietNow()) return
    if (quietTimer) clearInterval(quietTimer)
    quietTimer = null
    visible.value = true
    scheduleAutonomy()
    setTimeout(() => call('petEncourage', '我回来啦。'), 120)
  }, 1000)
}

function canWander() {
  return (
    visible.value &&
    app.petOn &&
    !dragging.value &&
    !companionOpen.value &&
    !menuOpen.value &&
    !document.hidden &&
    !(window as any).__echoSpeaking &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function scheduleAutonomy(delay = 36000 + Math.random() * 30000) {
  if (autonomyTimer) clearTimeout(autonomyTimer)
  autonomyTimer = setTimeout(() => {
    autonomyTimer = null
    if (!canWander()) {
      scheduleAutonomy(15000)
      return
    }
    // 用户正在操作时不表演；安静十几秒后再考虑自己活动。
    if (Date.now() - lastInteractionAt < 12000) {
      scheduleAutonomy(12000)
      return
    }
    performAutonomy()
  }, delay)
}

function performAutonomy(kind?: 'walk' | 'eat' | 'stretch') {
  if (!canWander()) {
    scheduleAutonomy(15000)
    return
  }
  if (autonomyBusy) return
  autonomyBusy = true

  const action = kind || (Math.random() < 0.56 ? 'walk' : Math.random() < 0.5 ? 'eat' : 'stretch')
  if (action === 'walk') {
    const reach = Math.min(180, Math.max(70, window.innerWidth * 0.2))
    roamX.value =
      roamX.value < -12
        ? 0
        : -Math.round(36 + Math.random() * Math.max(20, reach - 36))
    ;[0, 650, 1300, 1950].forEach((delay) => {
      setTimeout(() => {
        if (visible.value && !document.hidden) playStep()
      }, delay)
    })
    setTimeout(() => {
      autonomyBusy = false
      scheduleAutonomy()
    }, 2700)
    return
  }

  if (action === 'eat') {
    call('petFeed', '我自己找点吃的，你继续。')
  } else {
    const lines = [
      '伸个懒腰，再陪你一会儿。',
      '我翻两页书，你忙你的。',
      '坐久了，起来动一动。',
    ]
    call('petEncourage', lines[Math.floor(Math.random() * lines.length)])
  }

  setTimeout(() => {
    autonomyBusy = false
    scheduleAutonomy()
  }, 2600)
}

function onAutonomyEvent(e: Event) {
  const detail = String((e as CustomEvent).detail || '')
  if (detail === 'walk' || detail === 'eat' || detail === 'stretch') {
    performAutonomy(detail)
  }
}

/** 点她一下 → 「啵」声；连点变成更尖的两声（和旧桌宠一致） */
function onPetPointerUp(e: PointerEvent) {
  if (e.pointerId !== activePointerId) return
  const point = petPoint(e)
  const isTap = !didDrag && Math.hypot(point.x - downX, point.y - downY) <= 8
  finishPetDrag()
  if (!isTap) return
  const now = Date.now()
  comboCount = now - lastTapAt < 700 ? comboCount + 1 : 1
  lastTapAt = now
  lastInteractionAt = now
  playTouch(comboCount >= 3 ? 'poke_hard' : 'poke')
  void openCompanion()
}

function onPetPointerCancel(e: PointerEvent) {
  if (e.pointerId === activePointerId) finishPetDrag()
}

function onWindowPointerUp(e: PointerEvent) {
  if (e.pointerId === activePointerId) finishPetDrag()
}

function onResize() {
  roamX.value = 0
  setDragPosition(dragX.value, dragY.value)
}

/** 每天第一次见到她时，按连续天数说一句 */
function greetOncePerDay() {
  const today = new Date().toISOString().slice(0, 10)
  const KEY = 'echo.pet.greet.day'
  let last = ''
  try {
    last = localStorage.getItem(KEY) || ''
  } catch {
    last = ''
  }
  if (last === today) return
  try {
    localStorage.setItem(KEY, today)
  } catch {
    /* 忽略 */
  }
  if (streak.value >= 3) {
    call('petEncourage', `连续 ${streak.value} 天都见到你了，我记住啦。`)
  } else if (streak.value > 0) {
    call('petEncourage', `今天也来了，第 ${streak.value} 天了。`)
  }
}

/** 右键桌宠 → 打开互动菜单（两条路：直接挂 iframe 文档 + iframe 内 postMessage） */
function onPetContextMenu(e: Event) {
  e.preventDefault()
  closeCompanion()
  menuOpen.value = true
}

function onFrameMessage(e: MessageEvent) {
  if (e.source !== frame.value?.contentWindow) return
  if ((e.data as any)?.type === 'whale-menu') menuOpen.value = true
}

function closeMenu() {
  menuOpen.value = false
}

/** 菜单项：执行互动 → 更新本地数值 → 调桌宠函数 */
function act(action: 'feed' | 'pat' | 'poke' | 'praise' | 'rest', fn: string) {
  closeMenu()
  if (action !== 'rest') stats.value = applyPetAction(stats.value, action)
  call(fn)
}

function hidePet() {
  closeMenu()
  closeCompanion()
  stopPetSpeech()
  visible.value = false
  app.petOn = false
  try {
    localStorage.setItem('echo.pet', '0')
  } catch {
    /* 隐私模式忽略 */
  }
  app.saveProfile({ pet_on: '0' }).catch(() => {})
}

// 站内答题反馈 → 音效 + 桌宠动作
function onPetSay(e: Event) {
  const detail = (e as CustomEvent).detail
  if (detail === 'right') {
    playEffect('right')
    call('petRight')
  } else if (detail === 'wrong') {
    playEffect('wrong')
    // 答错不是“把宠物弄难过”，而是让她侧耳听你再说一遍。
    call('petListenStart')
    setTimeout(() => {
      call('petListenEnd')
      call('petEncourage', '没关系，我陪你再说一遍。')
    }, 1200)
  } else if (detail === 'proud') {
    call('petJump')
  }
  // iframe 里的 addStats 已经把好感/心情写进 localStorage，这里同步一份给菜单显示，
  // 否则答完题打开菜单看到的是旧数字，像「奖励没生效」
  setTimeout(() => {
    stats.value = loadPetStats()
  }, 300)
}

// 设置页的桌宠开关
function onPetToggle(e: Event) {
  visible.value = !!(e as CustomEvent).detail
  if (!visible.value) {
    closeMenu()
    closeCompanion()
    stopPetSpeech()
  } else {
    scheduleAutonomy()
  }
}

// 点页面其他地方 / 按 Esc → 关菜单
function onDocClick() {
  lastInteractionAt = Date.now()
  if (menuOpen.value) closeMenu()
  if (companionOpen.value) closeCompanion()
}
function onKeydown(e: KeyboardEvent) {
  lastInteractionAt = Date.now()
  if (e.key === 'Escape') {
    closeMenu()
    closeCompanion()
  }
}

/**
 * 站内奖励联动：升级或连续天数变化时，让她蹦一下并说一句。
 * 只做轻反馈，不弹面板、不打断学习。
 */
let lastRewardKey = ''
watch(
  () => `${level.value}-${streak.value}`,
  (key) => {
    if (!level.value && !streak.value) return
    if (!lastRewardKey) {
      lastRewardKey = key
      return
    }
    if (key === lastRewardKey) return
    lastRewardKey = key
    call('petJump')
    if (level.value) call('petEncourage', `升到 LV${level.value} 啦，真厉害。`)
  }
)

watch(
  () => app.petOn,
  (enabled) => {
    visible.value = enabled && !quietNow()
    if (!visible.value) {
      closeMenu()
      closeCompanion()
      stopPetSpeech()
    } else {
      scheduleQuietReturn()
      scheduleAutonomy()
    }
  },
)

onMounted(() => {
  stats.value = loadPetStats()
  setDragPosition(dragX.value, dragY.value)
  scheduleQuietReturn()
  scheduleAutonomy()
})

registerWhale(call)
window.addEventListener('echo:pet-say', onPetSay)
window.addEventListener('echo:pet-toggle', onPetToggle)
window.addEventListener('echo:pet-autonomy', onAutonomyEvent)
window.addEventListener('pointerdown', onDocClick)
window.addEventListener('pointerup', onWindowPointerUp)
window.addEventListener('pointercancel', onWindowPointerUp)
window.addEventListener('keydown', onKeydown)
window.addEventListener('message', onFrameMessage)
window.addEventListener('resize', onResize)
window.addEventListener('blur', finishPetDrag)

onBeforeUnmount(() => {
  ready = false
  if (quietTimer) clearInterval(quietTimer)
  quietTimer = null
  if (autonomyTimer) clearTimeout(autonomyTimer)
  autonomyTimer = null
  pending.length = 0
  petDoc?.removeEventListener('contextmenu', onPetContextMenu)
  petDoc?.removeEventListener('pointerdown', onPetPointerDown, true)
  petDoc?.removeEventListener('pointermove', onPetPointerMove, true)
  petDoc?.removeEventListener('pointerup', onPetPointerUp, true)
  petDoc?.removeEventListener('pointercancel', onPetPointerCancel, true)
  petDoc?.removeEventListener('lostpointercapture', onPetPointerCancel, true)
  petDoc = null
  registerWhale(null)
  window.removeEventListener('echo:pet-say', onPetSay)
  window.removeEventListener('echo:pet-toggle', onPetToggle)
  window.removeEventListener('echo:pet-autonomy', onAutonomyEvent)
  window.removeEventListener('pointerdown', onDocClick)
  window.removeEventListener('pointerup', onWindowPointerUp)
  window.removeEventListener('pointercancel', onWindowPointerUp)
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('message', onFrameMessage)
  window.removeEventListener('resize', onResize)
  window.removeEventListener('blur', finishPetDrag)
})

defineExpose({ call })
</script>

<template>
  <!-- 紫蓝柔光：衬在立绘后面，让角色和紫背景融在一起 -->
  <div
    v-show="visible"
    class="whale-glow"
    :class="{ 'whale-glow-dragging': dragging }"
    :style="dragStyle"
    aria-hidden="true"
  />
  <iframe
    v-show="visible"
    ref="frame"
    src="/whale-musume.html"
    class="whale-pet"
    :class="{ 'whale-pet-dragging': dragging }"
    :style="dragStyle"
    title="鲸鱼娘桌宠"
    @load="onLoad"
  />
  <button
    v-if="visible && !companionOpen"
    class="pet-invite"
    :class="{ 'pet-invite-dragging': dragging }"
    :style="dragStyle"
    :aria-label="`打开和 ${app.companion?.name || 'Nova'} 的对话`"
    @pointerdown.stop
    @click.stop="openCompanion"
  >
    <span class="pet-invite-dot"></span>
    和她说一句
  </button>

  <!-- 右键菜单：放在 iframe 外面，避免被 212×300 的透明区域裁掉 -->
  <div
    v-if="visible && menuOpen"
    class="pet-menu"
    :class="{ 'pet-menu-below': menuBelow }"
    :style="dragStyle"
    @pointerdown.stop
    @contextmenu.prevent
  >
    <div class="pet-stat">
      <span>好感</span>
      <span class="pet-bar"><i :style="{ width: stats.affinity + '%' }" /></span>
      <b>{{ stats.affinity }}</b>
    </div>
    <div class="pet-stat">
      <span>饱食</span>
      <span class="pet-bar"><i :style="{ width: stats.hunger + '%' }" /></span>
      <b>{{ stats.hunger }}</b>
    </div>
    <div class="pet-menu-sep" />
    <button class="pet-menu-item" @click="act('feed', 'petFeed')">喂她吃点东西</button>
    <button class="pet-menu-item" @click="act('pat', 'petRight')">摸摸头</button>
    <button class="pet-menu-item" @click="act('poke', 'petWrong')">戳一下</button>
    <button class="pet-menu-item" @click="act('praise', 'petEncourage')">夸夸她</button>
    <button class="pet-menu-item" @click="act('rest', 'petRest')">让她歇会儿</button>
    <div class="pet-menu-sep" />
    <button class="pet-menu-item pet-menu-dim" @click="hidePet">藏起来（设置里可再打开）</button>
  </div>

  <!-- 单击桌宠后的陪伴卡：不是功能菜单，而是一段能接得上的对话 -->
  <Transition name="pet-panel">
    <section
      v-if="visible && companionOpen"
      class="pet-companion"
      role="dialog"
      :aria-label="`和 ${app.companion?.name || 'Nova'} 说一句`"
      @pointerdown.stop
      @contextmenu.prevent
    >
      <header class="pet-companion-head">
        <img src="/pet/pet-chibi@180.png" alt="" class="pet-companion-avatar" />
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2">
            <b>{{ app.companion?.name || 'Nova' }}</b>
            <span class="pet-companion-online">在听</span>
          </div>
          <p>她不会催你，只会在你回来时接着上次聊。</p>
        </div>
        <button class="pet-companion-close" aria-label="收起陪伴卡" @click="closeCompanion">×</button>
      </header>

      <div class="pet-companion-note">
        <span class="pet-companion-label">{{ memoryText ? '她记得' : '此刻' }}</span>
        <p v-if="companionLoading" class="pet-companion-loading">她正在翻你们的小本子…</p>
        <template v-else>
          <p class="pet-companion-zh">{{ companionLine?.zh || '今天想跟我说一件小事吗？' }}</p>
          <p class="pet-companion-en">{{ companionLine?.en || 'Tell me one small thing about today.' }}</p>
        </template>
      </div>

      <button class="pet-companion-main" @click="startPetTalk">
        <span>回她一句</span>
        <small>用英语说，中文也行</small>
      </button>

      <div class="pet-companion-actions">
        <button @click="listenToPet" :disabled="companionLoading">
          {{ companionSpeaking ? '◼ 停下' : '▶ 听她读' }}
        </button>
        <button @click="openPetMemory">看看她记得的</button>
        <button @click="quietFor30">安静 30 分钟</button>
      </div>

      <p v-if="companionError" class="pet-companion-error">{{ companionError }}</p>
    </section>
  </Transition>
</template>

<style scoped>
/* 尺寸按组件内部布局算：宽 = 左右留白(20×2) + 立绘 168；
   高 = 底部留白 18 + 立绘 168 + 气泡约 100。太小会把头顶气泡裁掉。 */
.whale-glow {
  position: fixed;
  right: -22px;
  bottom: -12px;
  width: 268px;
  height: 342px;
  z-index: 39;
  pointer-events: none;
  background: radial-gradient(
    closest-side,
    rgba(138, 86, 230, 0.34),
    rgba(138, 86, 230, 0.14) 58%,
    transparent 78%
  );
  filter: blur(16px);
  transition: translate 2.4s cubic-bezier(0.2, 0.9, 0.3, 1);
}

.whale-pet {
  position: fixed;
  right: 8px;
  bottom: 8px;
  width: 212px;
  height: 300px;
  border: 0;
  background: transparent;
  z-index: 40;
  cursor: grab;
  /* 待机时轻轻上下漂，让她看起来是活的；动作动画在 iframe 内部，互不干扰 */
  animation: pet-idle 6s ease-in-out infinite;
  transition: translate 2.4s cubic-bezier(0.2, 0.9, 0.3, 1);
}

.whale-pet-dragging {
  animation-play-state: paused;
  cursor: grabbing;
  transition: none;
}

.whale-glow-dragging {
  transition: none;
}

.pet-invite {
  position: fixed;
  right: 26px;
  bottom: 304px;
  z-index: 40;
  min-height: 32px;
  padding: 5px 10px 5px 8px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.13);
  background: rgba(24, 17, 39, 0.94);
  box-shadow: 0 10px 26px rgba(9, 5, 20, 0.25);
  color: var(--soft);
  font-size: 10.5px;
  transition:
    translate 2.4s cubic-bezier(0.2, 0.9, 0.3, 1),
    color 0.15s ease,
    border-color 0.15s ease,
    background-color 0.15s ease;
}

.pet-invite-dragging {
  transition: none;
}

.pet-invite:hover {
  color: var(--ink);
  border-color: rgba(255, 210, 77, 0.48);
  background: rgba(37, 25, 58, 0.98);
}

.pet-invite-dot {
  display: inline-block;
  width: 6px;
  height: 6px;
  margin-right: 5px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 8px rgba(255, 210, 77, 0.48);
  vertical-align: 1px;
}

@keyframes pet-idle {
  0%,
  100% {
    transform: translateY(0);
  }
  50% {
    transform: translateY(-5px);
  }
}

.pet-menu {
  position: fixed;
  right: 12px;
  bottom: 316px;
  z-index: 41;
  width: 156px;
  padding: 8px;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(18, 22, 34, 0.96);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.pet-menu.pet-menu-below {
  top: 100vh;
  bottom: auto;
}

.pet-stat {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px;
  font-size: 11px;
  color: #9fa8bd;
}

.pet-stat b {
  color: #e8ecf6;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.pet-bar {
  flex: 1;
  height: 4px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.12);
  overflow: hidden;
}

.pet-bar i {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #6ea8ff, #9d7bff);
  transition: width 0.25s ease;
}

.pet-menu-sep {
  height: 1px;
  margin: 4px 2px;
  background: rgba(255, 255, 255, 0.1);
}

.pet-menu-item {
  text-align: left;
  padding: 8px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #e8ecf6;
  font-size: 13px;
  line-height: 1.2;
  cursor: pointer;
}

.pet-menu-item:hover {
  background: rgba(255, 255, 255, 0.1);
}

.pet-menu-dim {
  color: #9fa8bd;
  font-size: 12px;
}

.pet-companion {
  position: fixed;
  right: 18px;
  bottom: 318px;
  z-index: 42;
  width: 326px;
  padding: 16px;
  border-radius: 18px;
  border: 1px solid rgba(246, 243, 255, 0.17);
  background:
    radial-gradient(240px 150px at 100% 0%, rgba(255, 210, 77, 0.12), transparent 70%),
    linear-gradient(155deg, rgba(39, 26, 62, 0.985), rgba(25, 30, 61, 0.985));
  box-shadow:
    0 24px 70px rgba(8, 5, 20, 0.48),
    0 0 0 1px rgba(138, 86, 230, 0.1);
  color: var(--ink);
}

.pet-companion-head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.pet-companion-avatar {
  width: 42px;
  height: 42px;
  flex: 0 0 auto;
  border-radius: 13px;
  object-fit: cover;
  object-position: 50% 24%;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.12);
}

.pet-companion-head b {
  font-size: 14px;
  line-height: 1.3;
}

.pet-companion-head p {
  margin-top: 3px;
  color: var(--soft);
  font-size: 11px;
  line-height: 1.5;
}

.pet-companion-online {
  padding: 2px 7px;
  border-radius: 999px;
  background: rgba(255, 210, 77, 0.12);
  color: var(--accent);
  font-size: 9px;
  font-weight: 700;
}

.pet-companion-close {
  width: 34px;
  height: 34px;
  flex: 0 0 auto;
  border-radius: 10px;
  color: var(--soft);
  font-size: 20px;
  line-height: 1;
}

.pet-companion-close:hover {
  background: rgba(255, 255, 255, 0.08);
  color: var(--ink);
}

.pet-companion-note {
  margin-top: 14px;
  padding: 13px 14px;
  border-radius: 13px;
  background: rgba(8, 7, 21, 0.28);
  border: 1px solid rgba(255, 255, 255, 0.08);
}

.pet-companion-label {
  display: inline-block;
  margin-bottom: 7px;
  color: var(--accent);
  font-size: 9px;
  font-weight: 800;
  letter-spacing: 0.18em;
}

.pet-companion-zh {
  color: var(--ink);
  font-size: 16px;
  font-weight: 800;
  line-height: 1.55;
}

.pet-companion-en {
  margin-top: 5px;
  color: var(--soft);
  font-family: Georgia, 'Times New Roman', serif;
  font-size: 12.5px;
  line-height: 1.55;
}

.pet-companion-loading {
  color: var(--soft);
  font-size: 12px;
}

.pet-companion-main {
  width: 100%;
  min-height: 54px;
  margin-top: 12px;
  padding: 8px 14px;
  border-radius: 12px;
  background: var(--accent);
  color: #281a47;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  text-align: left;
  box-shadow: 0 10px 28px rgba(255, 210, 77, 0.16);
}

.pet-companion-main span {
  font-size: 14px;
  font-weight: 900;
}

.pet-companion-main small {
  margin-top: 1px;
  color: rgba(40, 26, 71, 0.68);
  font-size: 10.5px;
  font-weight: 600;
}

.pet-companion-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  margin-top: 8px;
}

.pet-companion-actions button {
  min-height: 38px;
  padding: 7px 9px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 9px;
  color: var(--soft);
  font-size: 11px;
  line-height: 1.3;
}

.pet-companion-actions button:last-child {
  grid-column: 1 / -1;
}

.pet-companion-actions button:hover {
  color: var(--ink);
  border-color: rgba(255, 210, 77, 0.4);
  background: rgba(255, 210, 77, 0.06);
}

.pet-companion-actions button:disabled {
  opacity: 0.55;
}

.pet-companion-error {
  margin-top: 8px;
  color: #ffd0cb;
  font-size: 11px;
  line-height: 1.5;
}

.pet-panel-enter-active,
.pet-panel-leave-active {
  transition:
    opacity 0.18s ease,
    transform 0.22s cubic-bezier(0.2, 0.9, 0.3, 1);
  transform-origin: 85% 100%;
}

.pet-panel-enter-from,
.pet-panel-leave-to {
  opacity: 0;
  transform: translateY(12px) scale(0.96);
}

/* 手机上抬到底栏上方，并按比例缩小，避免挡住导航按钮 */
@media (max-width: 768px) {
  .whale-pet {
    right: -4px;
    bottom: 66px;
    /* 用独立 scale，避免待机 keyframes 的 transform 把缩放覆盖掉 */
    scale: 0.62;
    transform-origin: 100% 100%;
  }

  .whale-glow {
    right: -8px;
    bottom: 58px;
    width: 176px;
    height: 222px;
  }

  .pet-menu {
    right: 8px;
    bottom: 300px;
  }

  .pet-menu.pet-menu-below {
    top: calc(100vh - 70px);
    bottom: auto;
  }

  .pet-invite {
    right: 12px;
    bottom: 248px;
    min-height: 36px;
    font-size: 11.5px;
  }

  .pet-companion {
    right: 10px;
    bottom: 128px;
    width: min(350px, calc(100vw - 20px));
    padding: 14px;
  }
}
</style>
