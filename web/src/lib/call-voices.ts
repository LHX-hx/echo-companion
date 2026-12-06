export type CallLang = 'zh' | 'en'

export type CallVoiceOption = {
  value: string
  label: string
}

type CloudVoice = {
  id: string
  label: string
  accent?: string
  accentName?: string
  desc?: string
}

type BrowserVoice = {
  name: string
  lang: string
}

/**
 * 电话页不能只列浏览器语音。内置浏览器通常不会暴露系统音色，
 * 这时仍然要展示服务端音色目录，否则下拉框只剩“自动”。
 */
export function buildCallVoiceOptions(
  cloudVoices: CloudVoice[],
  browserVoices: BrowserVoice[],
  lang: CallLang,
): CallVoiceOption[] {
  const prefix = lang === 'zh' ? 'zh' : 'en'
  const cloud = cloudVoices
    .filter((v) => String(v.accent || '').toLowerCase().startsWith(prefix))
    .map((v) => ({
      value: `cloud:${v.id}`,
      label: `${v.label} · ${v.desc || v.accentName || (lang === 'zh' ? '中文' : '英文')}`,
    }))

  const browser = browserVoices
    .filter((v) => v.lang.replace('_', '-').toLowerCase().startsWith(prefix))
    .map((v) => ({
      value: `browser:${v.name}`,
      label: v.name,
    }))

  return [...cloud, ...browser]
}

/** 电话页的 explicit cloud 选择直接交给服务端 TTS，保住用户选中的声线。 */
export function callServerVoice(preference: string): string | null {
  return preference.startsWith('cloud:') ? preference.slice(6) : null
}
