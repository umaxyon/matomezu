// フッタ行の空きの右クリックのメニュー（footer-row-context）: そのステージのブックの並び（ページタブと同じ順・アイコン・名前）を、押した所から上へ開き、選ぶとそのタブを押したのと同じに開く。
// フッタ行の中のボタンやタブなど、押せる物の上では開かない（タブは自分のメニューを開く）。並びが空なら開かない。
// 今開いているエントリの行には印を付け、ロック中のページの行には鍵の印を添える。選んだタブは、ページタブが見える所まで送る

import type { MouseEvent } from "react"
import { lineupOf } from "../../../core/book"
import type { Book, LineupEntry } from "../../../core/schema/book"
import {
  binderOf,
  NO_REFERENCE,
  NOTHING_OPENED,
  type Opened,
  openedBook,
  openedReference,
  shownPageId,
} from "../../../core/stage"
import { useCommand } from "../../../ui/commands"
import { useContextMenu } from "../../../ui/context-menu"
import type { ContextMenuRow } from "../../../ui/plugin"
import { useStageHere } from "../../../ui/scope"
import { useMatomezuState } from "../../../ui/store-context"
import { PAGE_OPEN } from "../pages"
import { FOOTER_ROW_CONTEXT } from "."
import { openOf, useEntryLook } from "./entry-look"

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

// 今開いているエントリか（ページタブの選ばれたタブと同じ物）
function chosenIn(book: Book, opened: Opened | typeof NOTHING_OPENED): (e: LineupEntry) => boolean {
  const binder = binderOf(book, opened)
  const ref = openedReference(opened)
  const reference = ref === NO_REFERENCE ? NO_REFERENCE : ref.reference
  const shown = shownPageId(opened)
  return e => (e.kind === "page" ? e.id === shown : e.kind === "binder" ? e.id === binder : e.id === reference)
}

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
