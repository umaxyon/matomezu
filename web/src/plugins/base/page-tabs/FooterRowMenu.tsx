// フッタ行の空きの右クリックのメニュー（footer-row-context。開くのは workspace/footer-row-menu.tsx）の行: そのステージのブックの並び（ページタブと同じ順・アイコン・名前）で、選ぶとそのタブを押したのと同じに開く。
// 今開いているエントリの行には印を付け、ロック中のページの行には鍵の印を添える。選んだタブは、ページタブが見える所まで送る

import { lineupOf } from "../../../core/book"
import { NOTHING_OPENED } from "../../../core/stage"
import type { ContextMenuRow } from "../../../ui/plugin"
import { useStageHere } from "../../../ui/scope"
import { useMatomezuState } from "../../../ui/store-context"
import { chosenIn, openOf, useEntryLook } from "./lineup-entry"

// メニューの行: ブック book の並びの 1 つずつ
export function useFooterRowRows({ book }: { book: string }): readonly ContextMenuRow[] {
  const found = useMatomezuState(s => s.books[book])
  const opened = useStageHere(st => st?.opened ?? NOTHING_OPENED)
  const lookOf = useEntryLook()
  if (!found) return []
  const chosen = chosenIn(found, opened)
  return lineupOf(found).map(e => {
    const look = lookOf(e)
    return {
      ...openOf(e),
      label: look.title,
      labelLook: "data",
      icon: look.icon,
      iconLook: "picture",
      choice: chosen(e) ? "chosen" : "unchosen",
      lock: e.kind === "page" && e.locked ? "locked" : "none",
    }
  })
}
