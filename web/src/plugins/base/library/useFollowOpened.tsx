// 書庫の画面のツリーで追う（⇄ のボタンが入っている間）: ブックスクリーンの今のステージで開いている物が変わるたびに、その行までツリーを開き足して見える所まで送る。
// 中身の一覧で選んだ行（選んでいなければ、開いているフォルダの行）までの道と、選んだ行が中を出せる行ならその中も、ツリーに出す。開くフォルダ・選ぶ行・焦点は変えない

import { type RefObject, useEffect, useRef, useState } from "react"
import { useReadPluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { useReadState } from "../../../ui/store-context"
import { kit } from "../kit"
import { NO_BOOK_SCREEN, useOpenedToReveal } from "./hooks"
import { LIBRARY_TREE_SCOPE } from "./keys"
import { holdsRows, type LibraryRow } from "./library-rows"
import { openedKeyOf, revealedOf, viewedUnfoldedOf } from "./reveal-opened"
import type { LibraryShown } from "./shown-rows"
import { LIBRARY_UNFOLDED } from "./state"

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
  // ツリーを送る先の行（追ったとき。描き直したあとで送る）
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
  }, [followedRow, root])
  // 追う間は、中身の一覧で選んだ行（押した・矢印で動かした）か、選んでいなければ開いているフォルダの行までの道を、ツリーに出す
  // （選んだ行が中を出せる行なら、その行の中も。ほかのフォルダは開いたまま）。道を開き足したら、描き直したあとで、その行が見える所までツリーを送る
  // （ブックスクリーンで開いている物も同時に追ったときは、書庫で見ているこちらの行へ送る）
  // biome-ignore lint/correctness/useExhaustiveDependencies: 選んだ行・開いているフォルダが変わったとき・追い始めたときだけ開き足す（ツリーの印で閉じても、行の中身が変わっても、開き直さない）
  useEffect(() => {
    if (!follows) return
    const row = rows.find(r => r.id === picked)
    const now = readUnfolded()
    const next = viewedUnfoldedOf(
      read().folders,
      { opened, picked: picked === undefined ? undefined : { id: picked, holds: row !== undefined && holdsRows(row) } },
      libraryShown,
      now,
    )
    if (next === now) return
    setUnfolded([...next])
    setFollowedRow({ id: picked ?? opened })
  }, [follows, picked, opened])
}
