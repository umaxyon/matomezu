// 書庫の画面のツリーで追う（⇄ のボタンが入っている間）: ブックスクリーンの今のステージで開いている物が変わるたびに、その行までツリーを開き足して見える所まで送る。
// 中身の一覧で選んだ行が中を出せる行なら、その行までの道とその行の中もツリーに出す。開くフォルダ・選ぶ行・焦点は変えない。DOM を読んでツリーを送るので .tsx

import { type RefObject, useEffect, useRef, useState } from "react"
import { useReadPluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { useReadState } from "../../../ui/store-context"
import { kit } from "../kit"
import { NO_BOOK_SCREEN, useOpenedToReveal } from "./hooks"
import { LIBRARY_TREE_SCOPE } from "./keys"
import { holdsRows, type LibraryRow } from "./library-rows"
import { followedAt, openedKeyOf, revealedOf } from "./reveal-opened"
import type { LibraryShown } from "./shown-rows"
import { LIBRARY_UNFOLDED } from "./state"
import { unfoldable } from "./tree"

// root: 画面の根の要素（ツリーを送る行を探す）。follows: 追うか。picked・rows・opened: 中身の一覧で選んでいる行と、中身の一覧の行と、開いているフォルダ。libraryShown: フォルダの下に映す物
export function useFollowOpened({
  root,
  follows,
  picked,
  rows,
  opened,
  libraryShown,
}: {
  root: RefObject<HTMLElement | null>
  follows: boolean
  picked: string | undefined
  rows: readonly LibraryRow[]
  opened: string
  libraryShown: LibraryShown
}): void {
  const read = useReadState()
  const setUnfolded = useSetPluginState(kit, LIBRARY_UNFOLDED)
  const readUnfolded = useReadPluginState(kit, LIBRARY_UNFOLDED)
  // 追う間は、ブックスクリーンの今のステージで開いている物が変わるたびに（追い始めたとき・書庫を出したときも）、その行までツリーを開き足し、その行が見える所までツリーを送る
  // （ほかのフォルダは開いたまま。開くフォルダ・選ぶ行・焦点は変えない）。合わせるのは、上下に並んだブックスクリーンがあればその物、無ければいちばん最近カレントにしたブックスクリーンの物。
  // ブックスクリーンが 1 枚も無い・何も開いていない・行が書庫に無い物（ゴミ箱の中など）を開いている間は、何もしない
  const openedToReveal = useOpenedToReveal()
  const openedKey = openedToReveal === NO_BOOK_SCREEN ? undefined : openedKeyOf(openedToReveal)
  const followed = useRef<string | undefined>(undefined)
  // ツリーを送る先の、開いている物の行（追ったとき。描き直したあとで送る）
  const [followedRow, setFollowedRow] = useState<{ id: string } | undefined>(undefined)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 開いている物が変わったとき・追い始めたときだけ追う（ほかの値が変わっても追い直さない）
  useEffect(() => {
    if (!follows) {
      followed.current = undefined
      return
    }
    if (openedKey === undefined || openedKey === followed.current || openedToReveal === NO_BOOK_SCREEN) return
    followed.current = openedKey
    const now = readUnfolded()
    const next = revealedOf(read().folders, openedToReveal, libraryShown, now)
    if (next === undefined) return
    if (next.unfolded !== now) setUnfolded([...next.unfolded])
    setFollowedRow({ id: next.row })
  }, [follows, openedKey])
  useEffect(() => {
    if (followedRow === undefined) return
    root.current
      ?.querySelector<HTMLElement>(
        `[data-library-row="${CSS.escape(followedRow.id)}"][data-key-scope="${LIBRARY_TREE_SCOPE}"]`,
      )
      ?.scrollIntoView({ block: "nearest" })
  }, [followedRow, root.current?.querySelector])
  // 追う間は、中身の一覧で選んだ行（押した・矢印で動かした）が中を出せる行なら、その行までの道とその行の中をツリーに出す（ほかのフォルダは開いたまま）
  // biome-ignore lint/correctness/useExhaustiveDependencies: 選んだ行が変わったとき・追い始めたときだけ開き足す（行の中身が変わっても開き直さない）
  useEffect(() => {
    if (!follows || picked === undefined) return
    const row = rows.find(r => r.id === picked)
    if (row === undefined || !unfoldable(row.id, holdsRows(row))) return
    const now = readUnfolded()
    const next = followedAt(read().folders, { id: row.id, holder: opened, holds: false }, now, libraryShown, true)
    if (next.unfolded !== now) setUnfolded([...next.unfolded])
  }, [follows, picked, opened])
}
