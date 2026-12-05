<script setup lang="ts">
// 设置：模型密钥、账号、提醒、外观。
//
// 这里只放「能改的东西」：角色和音色、学习资料不再出现在设置里，
// 它们仍保存在数据库里照常生效，只是不在这里编辑。

import { ref, onMounted, computed } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useApp } from '../stores/app'
import { api } from '../lib/api'
const router = useRouter()
const route = useRoute()
const app = useApp()

type Tab = 'keys' | 'account' | 'notify' | 'look' | 'data'

// 旧链接兼容：api → keys，me/voice → account，pet → look
const LEGACY: Record<string, Tab> = { api: 'keys', me: 'account', voice: 'account', pet: 'look' }
const initial = String(route.query.tab || 'keys')
const tab = ref<Tab>(LEGACY[initial] || (initial as Tab))

const SECTIONS: { id: Tab; label: string; en: string; desc: string }[] = [
  { id: 'keys', label: '模型与密钥', en: 'api', desc: '接入自己的 key' },
  { id: 'account', label: '账号', en: 'you', desc: '昵称与密码' },
  { id: 'notify', label: '通知与提醒', en: 'notify', desc: '她什么时候找你' },
  { id: 'data', label: '数据', en: 'data', desc: '导出与清空' },
  { id: 'look', label: '外观与动效', en: 'look', desc: '配色、桌宠、动效、字号' },
]

const loading = ref(true)

// ── 模型与密钥 ──
const presets = ref<any[]>([])
const settings = ref<any[]>([])
const effective = ref<any>({})
const activeCap = ref<'llm' | 'tts' | 'asr'>('llm')
const apiForm = ref({ provider: '', apiKey: '', model: '', baseUrl: '', voice: '' })
const testing = ref(false)
const testResult = ref<any>(null)
const apiSaving = ref(false)

const CAP_META: Record<string, { label: string; desc: string }> = {
  llm: { label: '对话模型', desc: '她说什么、怎么纠错，全靠这个' },
  tts: { label: '语音合成', desc: '她的声音从哪来。不配就用内置通道' },
  asr: { label: '语音识别', desc: '你说话转成文字。不配就用浏览器自带' },
}
const caps = ['llm', 'tts', 'asr'] as const

const availablePresets = computed(() =>
  presets.value.filter((p) => (p.caps || []).includes(activeCap.value))
)
const currentSetting = computed(() =>
  settings.value.find((s) => s.capability === activeCap.value)
)

// ── 账号 ──
const email = computed(() => app.me?.user?.email || '')
const username = ref('')
const usernameErr = ref('')
const usernameSaved = ref(false)
const pwd = ref({ old: '', next: '', confirm: '' })
const pwdErr = ref('')
const pwdOk = ref('')
const pwdBusy = ref(false)

// ── 通知与提醒 ──
const remindOn = ref(true)
const remindTime = ref('20:00')
const remindBusy = ref(false)
const remindMsg = ref('')
const notifyPerm = ref<NotificationPermission | 'unsupported'>('default')

// ── 外观与动效 ──
const theme = ref<'violet' | 'classic'>(
  localStorage.getItem('echo.theme') === 'classic' ? 'classic' : 'violet'
)
const petOn = ref(localStorage.getItem('echo.pet') === '1')
const reduceMotion = ref(localStorage.getItem('echo.reduceMotion') === '1')
const fontScale = ref<'normal' | 'large'>(
  localStorage.getItem('echo.fontScale') === 'large' ? 'large' : 'normal'
)

onMounted(load)

// 服务端资料加载完成后，以跨设备同步的 petOn 为准。
onMounted(() => {
  petOn.value = app.petOn
})

// ── 外观与动效：她的声音 ──
const cloudVoices = ref<any[]>([])
const zhVoices = computed(() => cloudVoices.value.filter((v) => v.accent?.startsWith('zh')))
const enVoices = computed(() => cloudVoices.value.filter((v) => v.accent?.startsWith('en') && v.enQuality !== 'poor'))
onMounted(async () => {
  try {
    const r = await api.voices()
    cloudVoices.value = Array.isArray(r?.cloud) ? r.cloud : []
  } catch {
    cloudVoices.value = []
  }
})

function pickCloudVoice(id: string) {
  app.setVoice(id).catch(() => {})
}

async function load() {
  loading.value = true
  try {
    const [pr, st, rem] = await Promise.all([
      api.providerPresets(),
      api.providerSettings(),
      api.reminder().catch(() => null),
    ])
    presets.value = Array.isArray(pr?.presets) ? pr.presets : []
    settings.value = Array.isArray(st?.settings) ? st.settings : []
    effective.value = st?.effective || {}
    if (rem) {
      remindOn.value = !!rem.enabled
      remindTime.value = rem.time || '20:00'
    }
    username.value = app.profile?.username || ''
    notifyPerm.value = 'Notification' in window ? Notification.permission : 'unsupported'
    if (tab.value === 'data') loadData()
  } catch {
    /* noop */
  }
  loading.value = false
}

function switchTab(t: Tab) {
  tab.value = t
  router.replace({ query: { ...route.query, tab: t } })
  if (t === 'data' && !Object.keys(dataCounts.value).length) loadData()
}

// ── 账号 ──
async function saveUsername() {
  usernameErr.value = ''
  usernameSaved.value = false
  const name = username.value.trim()
  if (name === (app.profile?.username || '')) return
  try {
    await api.setUsername(name)
    await app.loadMe()
    username.value = app.profile?.username || name
    usernameSaved.value = true
  } catch (e: any) {
    usernameErr.value = e?.message || '保存失败'
  }
}

async function savePassword() {
  pwdErr.value = ''
  pwdOk.value = ''
  if (pwd.value.next.length < 6) {
    pwdErr.value = '新密码至少 6 位'
    return
  }
  if (pwd.value.next !== pwd.value.confirm) {
    pwdErr.value = '两次输入的新密码不一致'
    return
  }
  pwdBusy.value = true
  try {
    await api.setPassword(pwd.value.old, pwd.value.next)
    pwd.value = { old: '', next: '', confirm: '' }
    pwdOk.value = '密码已更新，下次登录用新密码'
  } catch (e: any) {
    pwdErr.value = e?.message || '修改失败'
  } finally {
    pwdBusy.value = false
  }
}

function logout() {
  app.logout()
  router.replace('/')
}

// ── 通知与提醒 ──
async function saveRemind() {
  remindBusy.value = true
  remindMsg.value = ''
  try {
    const r = await api.saveReminder({ on: remindOn.value, time: remindTime.value })
    remindOn.value = !!r.on
    remindTime.value = r.time
    remindMsg.value = '已保存'
  } catch (e: any) {
    remindMsg.value = e?.message || '保存失败'
  } finally {
    remindBusy.value = false
  }
}

async function askNotify() {
  if (!('Notification' in window)) return
  notifyPerm.value = await Notification.requestPermission()
}

// ── 外观与动效 ──
function setTheme(v: 'violet' | 'classic') {
  theme.value = v
  localStorage.setItem('echo.theme', v)
  if (v === 'classic') document.documentElement.dataset.theme = 'classic'
  else delete document.documentElement.dataset.theme
}

function togglePet() {
  petOn.value = !petOn.value
  localStorage.setItem('echo.pet', petOn.value ? '1' : '0')
  app.petOn = petOn.value
  app.saveProfile({ pet_on: petOn.value ? '1' : '0' }).catch(() => {})
  window.dispatchEvent(new CustomEvent('echo:pet-toggle', { detail: petOn.value }))
}

function setReduce(on: boolean) {
  reduceMotion.value = on
  localStorage.setItem('echo.reduceMotion', on ? '1' : '0')
  document.documentElement.classList.toggle('reduce-motion', on)
}

function setScale(v: 'normal' | 'large') {
  fontScale.value = v
  localStorage.setItem('echo.fontScale', v)
  document.documentElement.style.setProperty('--ui-scale', v === 'large' ? '1.08' : '1')
}

// ── 数据 ──
const dataCounts = ref<Record<string, number>>({})
const dataScopes = ref<Record<string, string>>({})
const dataLoading = ref(false)
const dataMsg = ref('')
const purgeScope = ref('')
const purgeText = ref('')
const purgeBusy = ref(false)

async function loadData() {
  dataLoading.value = true
  dataMsg.value = ''
  try {
    const r: any = await api.dataSummary()
    dataCounts.value = r?.counts || {}
    dataScopes.value = r?.scopes || {}
  } catch (e: any) {
    dataMsg.value = e?.message || '读取失败'
  } finally {
    dataLoading.value = false
  }
}

async function exportData() {
  dataMsg.value = ''
  try {
    const r: any = await api.dataExport()
    const blob = new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `echo-数据导出-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
    dataMsg.value = '已导出'
  } catch (e: any) {
    dataMsg.value = e?.message || '导出失败'
  }
}

function askPurge(scope: string) {
  purgeScope.value = purgeScope.value === scope ? '' : scope
  purgeText.value = ''
  dataMsg.value = ''
}

async function doPurge() {
  if (purgeText.value !== '清空' || !purgeScope.value) return
  purgeBusy.value = true
  try {
    const r: any = await api.dataPurge(purgeScope.value, purgeText.value)
    dataCounts.value = r?.counts || {}
    dataMsg.value = `已清空 ${r?.removed ?? 0} 条`
    purgeScope.value = ''
    purgeText.value = ''
  } catch (e: any) {
    dataMsg.value = e?.message || '清空失败'
  } finally {
    purgeBusy.value = false
  }
}

// ── 模型与密钥 ──
async function testApi() {
  testing.value = true
  testResult.value = null
  try {
    const r = await api.testProvider({
      capability: activeCap.value,
      provider: apiForm.value.provider,
      apiKey: apiForm.value.apiKey || undefined,
      model: apiForm.value.model || undefined,
      baseUrl: apiForm.value.baseUrl || undefined,
    })
    testResult.value = r
  } catch (e: any) {
    testResult.value = { ok: false, message: e.message || '测试失败' }
  } finally {
    testing.value = false
  }
}

async function saveApi() {
  apiSaving.value = true
  try {
    const r = await api.saveProvider(activeCap.value, {
      provider: apiForm.value.provider,
      apiKey: apiForm.value.apiKey || undefined,
      model: apiForm.value.model || undefined,
      baseUrl: apiForm.value.baseUrl || undefined,
      voice: apiForm.value.voice || undefined,
    })
    settings.value = r.settings || []
    const st = await api.providerSettings()
    effective.value = st.effective || {}
    apiForm.value.apiKey = ''
  } finally {
    apiSaving.value = false
  }
}

async function clearApi() {
  const r = await api.deleteProvider(activeCap.value)
  settings.value = r.settings || []
  const st = await api.providerSettings()
  effective.value = st.effective || {}
  apiForm.value = { provider: '', apiKey: '', model: '', baseUrl: '', voice: '' }
  testResult.value = null
}

function pickPreset(p: any) {
  apiForm.value.provider = p.id
  const d = p.defaults?.[activeCap.value] || {}
  apiForm.value.model = d.model || ''
  apiForm.value.baseUrl = d.baseUrl || ''
  apiForm.value.voice = d.voice || ''
}

const sourceZh = (s: string) =>
  s === 'user' ? '你自己的 key' : s === 'platform' ? '平台默认' : '未配置'
</script>

<template>
  <div class="flex-1 flex flex-col overflow-y-auto no-scrollbar safe-t">
    <div class="w-full px-5 md:px-8 pb-28 md:pb-12">
      <header class="pt-6 md:pt-9 pb-5">
          <h1 class="text-[26px] text-ink leading-tight">设置</h1>
          <p class="text-[13px] text-soft mt-1">模型密钥、账号、提醒、数据、外观。</p>
      </header>

      <div class="rule-dashed mb-6"></div>

      <div class="grid grid-cols-1 md:grid-cols-[168px_1fr] gap-6 md:gap-10 items-start">
        <!-- 分节目录：手机上横滑 -->
        <nav class="md:sticky md:top-4">
          <div class="grid grid-cols-2 gap-1 md:flex md:flex-col md:overflow-visible">
            <button
              v-for="s in SECTIONS"
              :key="s.id"
              @click="switchTab(s.id)"
              class="min-w-0 md:w-full text-left px-3 py-2.5 rounded-lg transition-colors relative"
              :class="tab === s.id ? 'bg-[rgba(255,210,77,0.12)] text-ink font-medium' : 'text-soft hover:bg-[rgba(138,86,230,0.14)]'"
            >
              <span
                v-if="tab === s.id"
                class="hidden md:block absolute left-0 top-1/2 -translate-y-1/2 w-[4px] h-5 rounded-full"
                style="background: var(--accent); box-shadow: 0 0 10px rgba(255, 210, 77, 0.55), 0 0 2px rgba(255, 210, 77, 0.9)"
              ></span>
              <span class="block text-[14px] whitespace-nowrap">{{ s.label }}</span>
              <span class="hidden md:block text-[11px] text-faint mt-0.5">{{ s.desc }}</span>
            </button>
          </div>
        </nav>

        <!-- 内容 -->
        <div v-if="loading" class="py-16 text-center text-[12px] text-faint breathe">…</div>

        <div v-else class="min-w-0">
          <!-- ───── 模型与密钥 ───── -->
          <section v-if="tab === 'keys'" class="space-y-6">
            <p class="text-[13px] text-soft leading-relaxed">
              key 只存在服务端，接口不回传明文。不配也能用——走平台默认。
            </p>

            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                v-for="c in caps"
                :key="c"
                @click="activeCap = c; apiForm = { provider: '', apiKey: '', model: '', baseUrl: '', voice: '' }; testResult = null"
                class="text-left rounded-lg px-3 py-2.5 transition-colors"
                :class="activeCap === c ? 'ring-1 ring-accent/60 bg-accent/[0.07]' : 'border border-line/70 hover:border-rule'"
              >
                <span class="block text-[13px] text-ink">{{ CAP_META[c].label }}</span>
                <span class="block text-[11px] mt-0.5" :style="`color:${effective[c]?.source === 'user' ? 'var(--moss)' : 'var(--faint)'}`">
                  {{ sourceZh(effective[c]?.source) }}
                </span>
              </button>
            </div>

            <p class="text-[13px] text-soft">{{ CAP_META[activeCap].desc }}</p>

            <div>
              <p class="text-[11px] tracking-[0.16em] text-faint uppercase mb-2">服务商</p>
              <div class="flex flex-wrap gap-1.5">
                <button
                  v-for="p in availablePresets"
                  :key="p.id"
                  @click="pickPreset(p)"
                  class="px-3 py-2 rounded-md text-[12px] transition-colors"
                  :class="apiForm.provider === p.id ? 'bg-accent text-[#281a47]' : 'border border-line/70 text-soft hover:border-accent/40'"
                >
                  {{ p.label }}
                </button>
              </div>
            </div>

            <div class="space-y-3">
              <label class="block">
                <span class="text-[12px] text-faint">API Key</span>
                <input
                  v-model="apiForm.apiKey"
                  type="password"
                  class="mt-1 w-full h-11 px-3 rounded-lg bg-transparent border border-line/70 outline-none text-[14px] focus:border-rule"
                  :placeholder="currentSetting?.hasKey ? `已保存 ${currentSetting.keyMasked}，留空不改` : '粘贴你的 key'"
                />
              </label>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label class="block">
                  <span class="text-[12px] text-faint">模型</span>
                  <input
                    v-model="apiForm.model"
                    class="mt-1 w-full h-11 px-3 rounded-lg bg-transparent border border-line/70 outline-none text-[14px] focus:border-rule"
                    placeholder="例如 deepseek-chat"
                  />
                </label>
                <label class="block">
                  <span class="text-[12px] text-faint">Base URL</span>
                  <input
                    v-model="apiForm.baseUrl"
                    class="mt-1 w-full h-11 px-3 rounded-lg bg-transparent border border-line/70 outline-none text-[14px] focus:border-rule"
                    placeholder="https://api.example.com/v1"
                  />
                </label>
              </div>
              <label v-if="activeCap === 'tts'" class="block">
                <span class="text-[10.5px] text-faint">音色</span>
                <input
                  v-model="apiForm.voice"
                  class="mt-1 w-full h-10 px-3 rounded-lg bg-transparent border border-line/70 outline-none text-[13px] focus:border-rule"
                  :placeholder="currentSetting?.voice ? `已保存 ${currentSetting.voice}，留空不改` : '例如 nova / alloy'"
                />
                <span class="block mt-1 text-[10.5px] text-faint">填服务商支持的音色 id；留空用默认音色</span>
              </label>
            </div>

            <div v-if="testResult" class="rounded-lg px-3 py-2.5 text-[11.5px] leading-relaxed"
                 :style="testResult.ok ? 'background:rgba(255,210,77,.12); color:var(--moss)' : 'background:rgba(168,68,44,.1); color:var(--accent)'">
              {{ testResult.ok ? '通了。' : '' }}{{ testResult.message || '' }}
            </div>

            <div class="flex gap-2.5">
              <button @click="testApi" :disabled="testing || !apiForm.provider" class="btn-line flex-1 h-10 text-[12.5px] disabled:opacity-40">
                {{ testing ? '测试中…' : '测一下' }}
              </button>
              <button @click="saveApi" :disabled="apiSaving || !apiForm.provider" class="btn-ink flex-1 h-10 text-[12.5px] disabled:opacity-40">
                {{ apiSaving ? '保存中…' : '保存' }}
              </button>
            </div>

            <button v-if="currentSetting" @click="clearApi" class="text-[11.5px] text-faint hover:text-accent transition-colors">
              清除这项配置，回到平台默认
            </button>

            <div v-if="apiForm.provider" class="slip p-3.5">
              <p class="text-[10px] tracking-[0.16em] text-faint uppercase mb-1.5">这个服务商的文档</p>
              <p class="text-[11px] text-soft leading-relaxed">
                {{ availablePresets.find((p) => p.id === apiForm.provider)?.docs || '填 OpenAI 兼容端点即可' }}
              </p>
            </div>

          </section>

          <!-- ───── 账号 ───── -->
          <section v-else-if="tab === 'account'" class="space-y-5">
            <div class="sheet p-4">
              <p class="text-[10px] tracking-[0.18em] text-faint uppercase mb-1.5">邮箱</p>
              <p class="text-[13px] text-ink">{{ email || '—' }}</p>
              <p class="text-[10.5px] text-faint mt-1">邮箱就是登录账号，暂不支持修改。</p>
            </div>

            <div class="sheet p-4">
              <p class="text-[10px] tracking-[0.18em] text-faint uppercase mb-2">昵称</p>
              <div class="flex gap-2">
                <input
                  v-model="username"
                  class="flex-1 h-10 px-3 rounded-lg bg-transparent border border-line/70 outline-none text-[13px] focus:border-rule"
                  placeholder="3~16 位，字母、数字、下划线"
                />
                <button @click="saveUsername" class="btn-line px-3.5 h-10 text-[12px] shrink-0">保存</button>
              </div>
              <p v-if="usernameErr" class="text-[11px] text-warm mt-2">{{ usernameErr }}</p>
              <p v-else-if="usernameSaved" class="text-[11px] text-accent mt-2">已保存</p>
            </div>

            <div class="sheet p-4 space-y-3">
              <p class="text-[10px] tracking-[0.18em] text-faint uppercase">修改密码</p>
              <input
                v-model="pwd.old"
                type="password"
                autocomplete="current-password"
                class="w-full h-10 px-3 rounded-lg bg-transparent border border-line/70 outline-none text-[13px] focus:border-rule"
                placeholder="旧密码"
              />
              <div class="grid grid-cols-2 gap-2">
                <input
                  v-model="pwd.next"
                  type="password"
                  autocomplete="new-password"
                  class="h-10 px-3 rounded-lg bg-transparent border border-line/70 outline-none text-[13px] focus:border-rule"
                  placeholder="新密码（至少 6 位）"
                />
                <input
                  v-model="pwd.confirm"
                  type="password"
                  autocomplete="new-password"
                  class="h-10 px-3 rounded-lg bg-transparent border border-line/70 outline-none text-[13px] focus:border-rule"
                  placeholder="再输一次"
                />
              </div>
              <p v-if="pwdErr" class="text-[11px] text-warm">{{ pwdErr }}</p>
              <p v-if="pwdOk" class="text-[11px] text-accent">{{ pwdOk }}</p>
              <button @click="savePassword" :disabled="pwdBusy" class="btn-ink w-full h-10 text-[12.5px] disabled:opacity-40">
                {{ pwdBusy ? '保存中…' : '更新密码' }}
              </button>
            </div>

            <button @click="logout" class="text-[12px] text-faint hover:text-warm transition-colors">退出登录</button>
          </section>

          <!-- ───── 通知与提醒 ───── -->
          <section v-else-if="tab === 'notify'" class="space-y-5">
            <div class="sheet p-4 space-y-4">
              <div class="flex items-start justify-between gap-4">
                <div>
                  <p class="text-[13px] text-ink">每日提醒</p>
                  <p class="text-[11px] text-soft mt-0.5 leading-relaxed">到点她会轻轻提一句，不弹窗轰炸。</p>
                </div>
                <button
                  @click="remindOn = !remindOn"
                  class="shrink-0 w-12 h-7 rounded-md border-2 border-line text-[11px] font-bold transition-colors"
                  :class="remindOn ? 'bg-accent text-black' : 'bg-page text-faint'"
                >{{ remindOn ? '开' : '关' }}</button>
              </div>

              <label class="block">
                <span class="text-[10.5px] text-faint">提醒时间</span>
                <input
                  v-model="remindTime"
                  type="time"
                  class="mt-1 w-full h-10 px-3 rounded-lg bg-transparent border border-line/70 outline-none text-[13px] focus:border-rule"
                />
              </label>

              <button @click="saveRemind" :disabled="remindBusy" class="btn-ink w-full h-10 text-[12.5px] disabled:opacity-40">
                {{ remindBusy ? '保存中…' : '保存提醒设置' }}
              </button>
              <p v-if="remindMsg" class="text-[11px]" :class="remindMsg === '已保存' ? 'text-accent' : 'text-warm'">{{ remindMsg }}</p>
            </div>

            <div class="sheet p-4">
              <p class="text-[13px] text-ink">浏览器通知</p>
              <p class="text-[11px] text-soft mt-1 leading-relaxed">关掉网页也能收到她说的话，需要你授权。</p>
              <button
                v-if="notifyPerm === 'default'"
                @click="askNotify"
                class="btn-line mt-3 h-9 px-3.5 text-[12px]"
              >允许浏览器通知</button>
              <p v-else class="text-[11px] mt-2.5" :class="notifyPerm === 'granted' ? 'text-accent' : 'text-faint'">
                {{ notifyPerm === 'granted' ? '已允许' : notifyPerm === 'denied' ? '已拒绝，需要在浏览器设置里改' : '当前浏览器不支持' }}
              </p>
            </div>
          </section>

          <!-- ───── 数据 ───── -->
          <section v-else-if="tab === 'data'" class="space-y-5">
            <p class="text-[11.5px] text-soft leading-relaxed">
              导出只包含你自己账号下的数据。清空不可恢复，需要输入「清空」两个字确认。
            </p>

            <div class="sheet p-4">
              <div class="flex items-center justify-between gap-3">
                <div>
                  <p class="text-[13px] text-ink">导出全部数据</p>
                  <p class="text-[11px] text-soft mt-0.5 leading-relaxed">对话、词卡、跟读、记忆、统计，打包成一个 JSON 文件。</p>
                </div>
                <button @click="exportData" class="btn-line h-9 px-3.5 text-[12px] shrink-0">导出</button>
              </div>
              <p v-if="dataMsg" class="text-[11px] mt-2 text-accent">{{ dataMsg }}</p>
            </div>

            <div class="sheet p-4 space-y-3">
              <div class="flex items-center justify-between">
                <p class="text-[13px] text-ink">分类清空</p>
                <button @click="loadData" class="text-[11px] text-faint hover:text-accent transition-colors">
                  {{ dataLoading ? '读取中…' : '刷新条数' }}
                </button>
              </div>

              <div
                v-for="(label, key) in dataScopes"
                :key="key"
                class="border-t border-line/50 pt-3 first:border-0 first:pt-0"
              >
                <div class="flex items-center justify-between gap-3">
                  <div>
                    <p class="text-[12.5px] text-ink">{{ label }}</p>
                    <p class="text-[10.5px] text-faint mt-0.5">{{ dataCounts[key] ?? '—' }} 条</p>
                  </div>
                  <button
                    @click="askPurge(String(key))"
                    class="text-[11.5px] shrink-0 transition-colors"
                    :class="purgeScope === key ? 'text-accent' : 'text-faint hover:text-accent'"
                  >{{ purgeScope === key ? '取消' : '清空' }}</button>
                </div>

                <div v-if="purgeScope === key" class="mt-2.5 flex gap-2">
                  <input
                    v-model="purgeText"
                    class="flex-1 h-9 px-3 rounded-lg bg-transparent border border-line/70 outline-none text-[12px] focus:border-rule"
                    placeholder="输入「清空」两个字"
                  />
                  <button
                    @click="doPurge"
                    :disabled="purgeText !== '清空' || purgeBusy"
                    class="btn-ink h-9 px-3.5 text-[12px] shrink-0 disabled:opacity-40"
                  >{{ purgeBusy ? '清空中…' : '确认' }}</button>
                </div>
              </div>
            </div>
          </section>

          <!-- ───── 外观与动效 ───── -->
          <section v-else-if="tab === 'look'" class="space-y-5">
            <div class="sheet p-4">
              <p class="text-[13px] text-ink">配色</p>
              <p class="text-[11px] text-soft mt-0.5 leading-relaxed">经典深蓝紫是首页最早那版；紫霓虹是现在这版。</p>
              <div class="grid grid-cols-2 gap-2 mt-3">
                <button
                  @click="setTheme('violet')"
                  class="rounded-lg p-2.5 text-left border transition-colors"
                  :class="theme === 'violet' ? 'border-accent/70 bg-accent/[0.08]' : 'border-line/70 hover:border-rule'"
                >
                  <span class="block h-10 rounded-md mb-2" style="background: linear-gradient(168deg, #2d1d47, #212e56)"></span>
                  <span class="text-[12px] text-ink">紫霓虹</span>
                </button>
                <button
                  @click="setTheme('classic')"
                  class="rounded-lg p-2.5 text-left border transition-colors"
                  :class="theme === 'classic' ? 'border-accent/70 bg-accent/[0.08]' : 'border-line/70 hover:border-rule'"
                >
                  <span class="block h-10 rounded-md mb-2" style="background: linear-gradient(168deg, #1a0b2e, #0b1b3d)"></span>
                  <span class="text-[12px] text-ink">经典深蓝紫</span>
                </button>
              </div>
            </div>

            <div class="sheet p-4 flex items-start justify-between gap-4">
              <div>
                <p class="text-[13px] text-ink">桌面宠物</p>
                <p class="text-[11px] text-soft mt-0.5 leading-relaxed">右下角那只鲸鱼娘，关掉就完全安静。</p>
              </div>
              <button
                @click="togglePet"
                class="shrink-0 w-12 h-7 rounded-md border-2 border-line text-[11px] font-bold transition-colors"
                :class="petOn ? 'bg-accent text-black' : 'bg-page text-faint'"
              >{{ petOn ? '开' : '关' }}</button>
            </div>

            <div class="sheet p-4">
              <p class="text-[13px] text-ink">她的声音</p>
              <p class="text-[11px] text-soft mt-0.5 leading-relaxed">
                桌宠弹窗台词、打电话、英文回复共用这一套声线。选中文声线后，
                英文自动配同性别美式音色（晓晓→Aria，云希→Andrew）。
                学习功能的朗读固定用美式一女（Aria）一男（Andrew），不受这里影响。
              </p>
              <p class="text-[11px] text-ink mt-3 mb-1.5">中文声线（弹窗台词 + 电话）</p>
              <div class="grid grid-cols-2 gap-1.5">
                <button
                  v-for="c in zhVoices"
                  :key="c.id"
                  @click="pickCloudVoice(c.id)"
                  class="text-left rounded-md px-2.5 py-1.5 border transition-colors"
                  :class="app.voiceId === c.id ? 'border-accent/70 bg-accent/[0.08] text-ink' : 'border-line/70 text-soft hover:border-rule'"
                >
                  <span class="text-[11.5px] font-semibold">{{ c.label }}</span>
                  <span class="text-[10px] text-faint ml-1">{{ c.gender === 'male' ? '男声' : '女声' }}</span>
                  <span class="block text-[10px] text-faint mt-0.5">{{ c.desc }}</span>
                </button>
              </div>
              <p class="text-[11px] text-ink mt-3 mb-1.5">美式声线（英文回复自动配对）</p>
              <div class="grid grid-cols-2 gap-1.5">
                <button
                  v-for="c in enVoices"
                  :key="c.id"
                  @click="pickCloudVoice(c.id)"
                  class="text-left rounded-md px-2.5 py-1.5 border transition-colors"
                  :class="app.voiceId === c.id ? 'border-accent/70 bg-accent/[0.08] text-ink' : 'border-line/70 text-soft hover:border-rule'"
                >
                  <span class="text-[11.5px] font-semibold">{{ c.label }}</span>
                  <span class="text-[10px] text-faint ml-1">{{ c.accentName }} · {{ c.gender === 'male' ? '男' : '女' }}</span>
                </button>
              </div>
              <button
                @click="pickCloudVoice('')"
                class="mt-3 w-full text-left rounded-md px-3 py-2 border transition-colors"
                :class="!app.voiceId ? 'border-accent/70 bg-accent/[0.08] text-ink' : 'border-line/70 text-soft hover:border-rule'"
              >
                <span class="font-semibold text-[12px]">跟随角色默认</span>
                <span class="block text-[10.5px] text-faint mt-0.5">中文用晓晓，英文用配对的美式音色</span>
              </button>
              <p class="text-[11px] text-soft mt-3 leading-relaxed border-t border-line/60 pt-2.5">
                都不满意？到
                <span class="text-accent font-semibold">「模型与密钥 → 语音合成」</span>
                填自己的 key 和音色 id（任何 OpenAI 兼容服务都行，比如硅基流动的
                FunAudioLLM/CosyVoice2-0.5B），桌宠台词、电话就用你自己的声音。
              </p>
            </div>

            <div class="sheet p-4 flex items-start justify-between gap-4">
              <div>
                <p class="text-[13px] text-ink">减少动效</p>
                <p class="text-[11px] text-soft mt-0.5 leading-relaxed">关掉进出场动画，更省电、更稳。</p>
              </div>
              <button
                @click="setReduce(!reduceMotion)"
                class="shrink-0 w-12 h-7 rounded-md border-2 border-line text-[11px] font-bold transition-colors"
                :class="reduceMotion ? 'bg-accent text-black' : 'bg-page text-faint'"
              >{{ reduceMotion ? '开' : '关' }}</button>
            </div>

            <div class="sheet p-4">
              <p class="text-[13px] text-ink">字号</p>
              <p class="text-[11px] text-soft mt-0.5">整体放大一档，看着不费劲。</p>
              <div class="grid grid-cols-2 gap-2 mt-3">
                <button
                  @click="setScale('normal')"
                  class="h-9 rounded-md border-2 text-[12px] font-bold transition-colors"
                  :class="fontScale === 'normal' ? 'bg-accent text-black border-line' : 'border-line/70 text-soft hover:border-rule'"
                >标准</button>
                <button
                  @click="setScale('large')"
                  class="h-9 rounded-md border-2 text-[12px] font-bold transition-colors"
                  :class="fontScale === 'large' ? 'bg-accent text-black border-line' : 'border-line/70 text-soft hover:border-rule'"
                >大</button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  </div>
</template>
