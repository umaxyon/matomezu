// 選んで読む: 読む側が値から要る分だけを選び、選んだ分が値で前と同じなら、前の物を返して描き直さない
import { useCallback, useRef, useSyncExternalStore } from "react"
import { sameData } from "../core/same"

// 値を 1 つ持ち、置き直したら読む側に知らせる入れ物（読む側は usePick で、選んだ分が変わったときだけ描き直す）
export class PickStore<T> {
  latest: T
  private listeners = new Set<() => void>()
  constructor(value: T) {
    this.latest = value
  }
  subscribe = (f: () => void) => {
    this.listeners.add(f)
    return () => {
      this.listeners.delete(f)
    }
  }
  // 値を置き直し、読む側に知らせる
  publish(value: T) {
    this.latest = value
    for (const f of this.listeners) f()
  }
}

// 選び方 pick を、選んだ分が値で前と同じなら前の物を返す選び方にする（選ぶたびに新しい物を作っても、読む側は描き直さない）
export function useSettledPick<S, T>(pick: (s: S) => T): (s: S) => T {
  const latest = useRef(pick)
  latest.current = pick
  const last = useRef<{ value: T } | null>(null)
  return useCallback((s: S) => {
    const value = latest.current(s)
    if (last.current && sameData(last.current.value, value)) return last.current.value
    last.current = { value }
    return value
  }, [])
}

// 入れ物 store の値から pick で選んだ分（値で前と同じなら描き直さない）
export function usePick<T, U>(store: PickStore<T>, pick: (value: T) => U): U {
  const select = useSettledPick(pick)
  return useSyncExternalStore(store.subscribe, () => select(store.latest))
}
