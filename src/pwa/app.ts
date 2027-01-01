import { useSyncExternalStore } from 'react'

interface InstallPrompt extends Event {
  prompt: () => Promise<unknown>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}
interface State {
  /** The app can open without a connection. */
  ready: boolean
  /** A newer version is saved and waiting. */
  update: ServiceWorker | null
  prompt: InstallPrompt | null
  installed: boolean
}

const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
let state: State = { ready: false, update: null, prompt: null, installed: standalone() }
const watchers = new Set<() => void>()
const set = (next: Partial<State>) => {
  state = { ...state, ...next }
  watchers.forEach((w) => w())
}
export const useApp = () => useSyncExternalStore((w) => { watchers.add(w); return () => watchers.delete(w) }, () => state)

export function startApp() {
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    set({ prompt: e as InstallPrompt })
  })
  addEventListener('appinstalled', () => set({ installed: true, prompt: null }))
  // Without this, a browser may clear saved songs when the phone runs low on space.
  if (state.installed) void navigator.storage?.persist?.().catch(() => {})
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  void navigator.serviceWorker.ready.then(() => set({ ready: true }))
  // A failure here only means that the app keeps needing a connection to open.
  void register().catch((e) => console.warn(e))
}

async function register() {
  const registration = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' })
  const look = () => {
    // The very first one is not an update.
    if (registration.waiting && navigator.serviceWorker.controller) set({ update: registration.waiting })
  }
  look()
  registration.addEventListener('updatefound', () => registration.installing?.addEventListener('statechange', look))
  // An installed app can stay open for days.
  let last = Date.now()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - last < 30 * 60_000) return
    last = Date.now()
    void registration.update().catch(() => {})
  })
}

/** Only ever on request: reloading by itself could interrupt an edit or a song. */
export function updateApp() {
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true })
  // Another tab may have switched already.
  if (state.update?.state === 'installed') state.update.postMessage('update')
  else location.reload()
}

export async function installApp() {
  const { prompt } = state
  if (!prompt) return
  await prompt.prompt()
  await prompt.userChoice
  // A prompt works once.
  set({ prompt: null })
}
