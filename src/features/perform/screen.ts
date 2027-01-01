import { useEffect } from 'react'

/** Keep the screen on and use all of it, where the browser can. */
export function useStageScreen() {
  useEffect(() => {
    let lock: WakeLockSentinel | undefined
    let done = false
    const stayAwake = async () => {
      // The browser lets go whenever the app is hidden.
      if (document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return
      try {
        const got = await navigator.wakeLock.request('screen')
        if (done) void got.release()
        else lock = got
      } catch { /* Low battery, for example. */ }
    }
    void stayAwake()
    document.addEventListener('visibilitychange', stayAwake)
    const entered = document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {})
    return () => {
      done = true
      document.removeEventListener('visibilitychange', stayAwake)
      void lock?.release()
      void Promise.resolve(entered).then(() => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}) })
    }
  }, [])
}

const KEY = 'chord-scanner-text-size'
export const SIZES = [14, 16, 18, 20, 22, 25, 28, 32, 36, 42, 48]
export const savedSize = () => { const n = Number(localStorage.getItem(KEY)); return SIZES.includes(n) ? n : 20 }
export const saveSize = (n: number) => localStorage.setItem(KEY, String(n))
