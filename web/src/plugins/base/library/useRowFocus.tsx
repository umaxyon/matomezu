// 書庫の画面で、選ぶ行・今いる行が変わったときの焦点とスクロール: キーで選ぶ行が変わったら焦点もその行へ移し、ツリーで今いる行が変わったら、その行が見える所までツリーを送る。DOM を読むので .tsx

import { type RefObject, useEffect } from "react"
import {
  LIBRARY_CONTENTS_AROUND_SCOPE,
  LIBRARY_CONTENTS_SCOPE,
  LIBRARY_FOUND_SCOPE,
  LIBRARY_TREE_AROUND_SCOPE,
  LIBRARY_TREE_SCOPE,
} from "./keys"

// root: 画面の根の要素（行を探す）。current: ツリーで今いる行。picked: 中身の一覧で選んでいる行。reveals: 検索の結果を押した回数（押し直しても送るための合図）
export function useRowFocus({
  root,
  current,
  picked,
  reveals,
}: {
  root: RefObject<HTMLElement | null>
  current: string
  picked: string | undefined
  reveals: number
}): void {
  // キーで選ぶ行が変わったら、焦点もその行へ移す（ツリー・検索の結果の中に焦点があればツリーの今いる行へ、中身の一覧の中に在れば選んでいる行へ。
  // 行の外（余白）に焦点が在っても、その側の行へ移す）。行のボタンは、入っている所の範囲を自分で名乗る
  useEffect(() => {
    const at = document.activeElement
    const named = at instanceof HTMLElement ? at.closest<HTMLElement>("[data-key-scope]")?.dataset.keyScope : undefined
    const scope =
      named === LIBRARY_TREE_AROUND_SCOPE
        ? LIBRARY_TREE_SCOPE
        : named === LIBRARY_CONTENTS_AROUND_SCOPE
          ? LIBRARY_CONTENTS_SCOPE
          : named
    const id =
      scope === LIBRARY_TREE_SCOPE || scope === LIBRARY_FOUND_SCOPE
        ? current
        : scope === LIBRARY_CONTENTS_SCOPE
          ? picked
          : undefined
    if (id === undefined) return
    const to = [
      ...(root.current?.querySelectorAll<HTMLElement>(`[data-library-row][data-key-scope="${scope}"]`) ?? []),
    ].find(r => r.dataset.libraryRow === id)
    if (to && to !== at) to.focus()
  }, [current, picked, root.current?.querySelectorAll])
  // ツリーで今いる行が変わったら（パンくずで移ったなど）と、検索の結果を押すたびに、その行が見える所までツリーを送る（見えていれば動かさない）
  // biome-ignore lint/correctness/useExhaustiveDependencies: reveals は検索の結果を押し直したときにも送るための合図
  useEffect(() => {
    const row = root.current?.querySelector<HTMLElement>(
      `[data-library-row="${CSS.escape(current)}"][data-key-scope="${LIBRARY_TREE_SCOPE}"]`,
    )
    row?.scrollIntoView({ block: "nearest" })
  }, [current, reveals])
}
