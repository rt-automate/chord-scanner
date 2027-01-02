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

/** How wide a file is shown, in percent of the screen. */
export const ZOOMS = [50, 75, 100, 125, 150, 200, 250, 300]

const MODE = 'chord-scanner-perform'
export type Mode = 'pages' | 'scroll'
export const savedMode = (): Mode => (localStorage.getItem(MODE) === 'scroll' ? 'scroll' : 'pages')
export const saveMode = (mode: Mode) => localStorage.setItem(MODE, mode)

const SPEED = 'chord-scanner-scroll-speed'
export const FASTEST = 20
export const savedSpeed = () => { const n = Number(localStorage.getItem(SPEED)); return Number.isInteger(n) && n >= 1 && n <= FASTEST ? n : 5 }
export const saveSpeed = (n: number) => localStorage.setItem(SPEED, String(n))
/** Pixels per second. Follows the text size, so larger text passes in about as many lines a minute.
 *  Smaller steps above 10, where each one is already a big change. */
export const pace = (speed: number, size: number) => size * 0.1 * 1.35 ** (Math.min(speed, 10) - 1) * 1.15 ** Math.max(0, speed - 10)
