import { ref } from 'vue'

let deferredPrompt: any = null
const canInstall = ref(false)
const installed = ref(false)

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: any) => {
    e.preventDefault()
    deferredPrompt = e
    canInstall.value = true
  })
  window.addEventListener('appinstalled', () => {
    canInstall.value = false
    installed.value = true
  })
  if (window.matchMedia?.('(display-mode: standalone)').matches) installed.value = true
}

export function useInstall() {
  async function install(): Promise<boolean> {
    if (!deferredPrompt) return false
    deferredPrompt.prompt()
    const { outcome } = await deferredPrompt.userChoice
    deferredPrompt = null
    canInstall.value = false
    return outcome === 'accepted'
  }
  return { canInstall, installed, install }
}
