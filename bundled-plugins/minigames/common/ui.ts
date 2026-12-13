// ゲームに共通の見た目: 1 秒ごとに描き直すフックと、m:ss の文
import { useEffect, useState } from "react"

// 1 秒ごとに描き直す（遊んでいる間だけ）
export function useTick(on: boolean): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!on) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [on])
  return now
}

export const clock = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
}
