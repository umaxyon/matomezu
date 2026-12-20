// フッタ行の空きの右クリックのメニュー（footer-row-context）の id と、フッタ行に付ける右クリックの受け口。メニューの行はページタブが出す（page-tabs/FooterRowMenu.tsx）。
// そのステージのブックの並びを、押した所から上へ開く。フッタ行の中のボタンやタブなど、押せる物の上では開かない（タブは自分のメニューを開く）。並びが空なら開かない

import type { MouseEvent } from "react"
import { lineupOf } from "../../../core/book"
import { NOTHING_OPENED, openedBook } from "../../../core/stage"
import { useCommand } from "../../../ui/commands"
import { useContextMenu } from "../../../ui/context-menu"
import { useStageHere } from "../../../ui/scope"
import { useMatomezuState } from "../../../ui/store-context"
import { kit } from "../kit"
import { PAGE_OPEN } from "../pages"

// フッタ行の空きの右クリックのメニュー: そのブックの並び（ページタブと同じ物）を選ぶ
export const FOOTER_ROW_CONTEXT = kit.name("footer-row-context")

// 押せる物（この上の右クリックでは開かない）
const PRESSABLE = "button, a, input, select, textarea, [role='tab'], [tabindex]"

// フッタ行の要素に付ける右クリックの受け口
export function useFooterRowMenu(): (e: MouseEvent<HTMLElement>) => void {
  const opened = useStageHere(st => st?.opened ?? NOTHING_OPENED)
  const book = useMatomezuState(s => openedBook(s.books, opened))
  const openPage = useCommand(PAGE_OPEN.id)
  const open = useContextMenu(FOOTER_ROW_CONTEXT)
  return e => {
    const pressable = e.target instanceof Element ? e.target.closest(PRESSABLE) : null
    if (pressable && e.currentTarget.contains(pressable)) return
    if (!book || !openPage.enabled || lineupOf(book).length === 0) return
    open(e, { book: book.id }, { opens: "up" })
  }
}
