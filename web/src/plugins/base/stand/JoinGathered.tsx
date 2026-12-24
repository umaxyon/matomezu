// スタンドの中に置き、付けた物が縁 at の向こうに隠れている間、まとめたマークポインタに加わる（ここには何も描かない）
import { useId, useLayoutEffect, useRef } from "react"
import { useStandContext } from "./anchor-context"
import type { GatheredEntry } from "./gathered-table"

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
