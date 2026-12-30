// 書庫の行の、伝言を付けられるブックの扱い: 右の並びの行のアンカーと、行の角の印
import { useCallback } from "react"
import { useMessages } from "../../../ui/i18n"
import { kit } from "../kit"
import { NOTE } from "../note"
import { useAnchorRef, useOnFallback } from "../stand/anchor-context"
import { useBookAnnotationsOf } from "../utils/annotation-hooks"
import styles from "./LibraryView.module.css"

// 右の並び（中身・検索の結果・映す行の一覧）の行のアンカー: 伝言を付けられるブックの行なら、そのブックを名指す（鳥ツールで押すと、伝言はそのブックに付く）。
// ツリーの同じブックの行は代わりのアンカーなので、どちらに付けたか分からない伝言は、こちらのそばに出る
export function useBookRowAnchor() {
  const anchor = useAnchorRef()
  return useCallback(
    (noted: string | undefined) => (noted === undefined ? undefined : anchor(noted, { book: noted })),
    [anchor],
  )
}

// ツリーのブックの行の角の印: そのブックに伝言が在れば出す
export function BookNoteDot({ book }: { book: string }) {
  const t = useMessages(kit)
  const notes = useBookAnnotationsOf(book, NOTE.id)
  if (notes.length === 0) return null
  return <span className={styles.noteDot} role="img" aria-label={t("Has notes")} />
}

// 右の並びのブックの行の角の印: 伝言がツリーの行のそばに出ている間だけ出す（ふだんは、伝言がこの行のそばに出ている）
export function BookNoteDotAway({ book }: { book: string }) {
  const notes = useBookAnnotationsOf(book, NOTE.id)
  return notes.length === 0 ? null : <DotAway book={book} />
}
const DotAway = ({ book }: { book: string }) => (useOnFallback(book) ? <BookNoteDot book={book} /> : null)
