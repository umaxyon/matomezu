// 光らせる Range を、名前ごとに窓 1 つの表（CSS Custom Highlight API）へ足し・外すフック（検索の当たり・スパンの字の塗りなど。色は名前ごとに CSS の ::highlight() で付ける）
import { useEffect, useRef } from "react"

// 名前ごとの、ビューが足した Range（ビューごと）。足す・外すたびに、その名前の光らせる物を作り直す
const owned = new Map<string, Map<symbol, readonly Range[]>>()

function redraw(name: string) {
  if (typeof CSS === "undefined" || !("highlights" in CSS) || typeof Highlight === "undefined") return
  const ranges = [...(owned.get(name)?.values() ?? [])].flat()
  if (ranges.length === 0) CSS.highlights.delete(name)
  else CSS.highlights.set(name, new Highlight(...ranges))
}

// ビューが光らせる Range を名前 name で足す（ranges が変わるたびに差し替え、外したら消す。分割したほかのビューの物と合わせて光らせる）
export function useHighlightRanges(name: string, ranges: readonly Range[]): void {
  const me = useRef(Symbol(name)).current
  useEffect(() => {
    const table = owned.get(name) ?? new Map<symbol, readonly Range[]>()
    owned.set(name, table)
    table.set(me, ranges)
    redraw(name)
    return () => {
      table.delete(me)
      redraw(name)
    }
  }, [name, ranges, me])
}
