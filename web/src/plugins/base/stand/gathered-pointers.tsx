// 縁にまとめるマークポインタの表（スタンドのレイヤーごとに 1 つ）: 囲むスクロールの外に出た物のスタンドが知らせ、
// 同じ縁（鍵 key）ごとに集めて、レイヤーに 1 つずつ描く（GatheredPointers.tsx）
import { type ReactNode, useId, useLayoutEffect, useRef } from "react"
import { useStandContext } from "./anchor-context"
import type { StandEdge } from "./anchors"

// まとめた印に出す絵と、隠れた物が 1 つのときの、押すと何をするか（「〇〇を見せる」）
export interface GatheredLook {
  look: string // 絵の種類（同じ絵は 1 つだけ出す）
  icon: ReactNode
  label: string
}
interface GatheredEntry extends GatheredLook {
  at: StandEdge
  show: () => void
}

interface Gathering {
  first: GatheredEntry // 縁に一番近い物
  count: number // 隠れた物の数（同じ物に付いた物は 1 件に数える）
  icons: readonly GatheredEntry[] // 出す絵（近い順。同じ種類は 1 つ）
}

export interface Gathered {
  put(id: string, entry: GatheredEntry): void
  drop(id: string): void
  all(): readonly Gathering[] // 縁ごとに 1 つ
  subscribe(listener: () => void): () => void
  snapshot(): number // 変わるたびに増える数
}

// 遠さの並び a と b を、前から比べる
function byNear(a: readonly number[], b: readonly number[]): number {
  const at = a.findIndex((v, i) => v !== b[i])
  return at < 0 ? 0 : (a[at] ?? 0) - (b[at] ?? 0)
}

function gather(entries: readonly GatheredEntry[]): Gathering[] {
  return [...new Set(entries.map(e => e.at.key))].flatMap(key => {
    const near = entries.filter(e => e.at.key === key).sort((a, b) => byNear(a.at.near, b.at.near))
    const [first] = near
    if (!first) return []
    const icons = near.filter((e, i) => near.findIndex(o => o.look === e.look) === i)
    return [{ first, count: new Set(near.map(e => e.at.anchor)).size, icons }]
  })
}

const sameEntry = (a: GatheredEntry | undefined, b: GatheredEntry): boolean =>
  a !== undefined &&
  a.look === b.look &&
  a.label === b.label &&
  a.at.key === b.at.key &&
  a.at.anchor === b.at.anchor &&
  byNear(a.at.near, b.at.near) === 0

export function newGathered(): Gathered {
  const entries = new Map<string, GatheredEntry>()
  const listeners = new Set<() => void>()
  let version = 0
  const changed = () => {
    version += 1
    for (const listener of listeners) listener()
  }
  return {
    put(id, entry) {
      if (sameEntry(entries.get(id), entry)) return
      entries.set(id, entry)
      changed()
    },
    drop(id) {
      if (entries.delete(id)) changed()
    },
    all: () => gather([...entries.values()]),
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    snapshot: () => version,
  }
}

// スタンドの中に置き、付けた物が縁 at の向こうに隠れている間、まとめた印に加わる（ここには何も描かない）
export function JoinGathered({ at, look, icon, label, show }: GatheredEntry) {
  const id = useId()
  const gathered = useStandContext()?.gathered
  const latest = useRef(show)
  latest.current = show
  useLayoutEffect(() => {
    gathered?.put(id, { at, look, icon, label, show: () => latest.current() })
  })
  useLayoutEffect(() => () => gathered?.drop(id), [gathered, id])
  return null
}
