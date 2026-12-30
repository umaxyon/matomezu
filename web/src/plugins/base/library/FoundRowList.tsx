// 書庫の物の行の一覧（書庫の検索の結果と、映す行の一覧 ShownRowsList が使う）: 種類のアイコン・名前・置き場所の行。
// 行を押すと onPick、2 回押すと onOpen。Enter で開くのはツリーで今いる行（キーの範囲 LIBRARY_FOUND_SCOPE）。
// 伝言を付けられるブックの行は、そのブックのアンカー。end は行の右に置く物（行のボタンの外に置く）
import type { MouseEvent, ReactNode } from "react"
import { OneLineText } from "../text/OneLineText"
import { BookNoteDotAway, useBookRowAnchor } from "./book-notes"
import { useNameOf, useNotedBookOf } from "./hooks"
import { RowIcon } from "./icons"
import { LIBRARY_FOUND_SCOPE } from "./keys"
import styles from "./LibraryView.module.css"
import type { LibraryRow } from "./library-rows"
import { RowPressOf } from "./RowPress"
import type { FoundRow } from "./search"

export function FoundRowList<R extends FoundRow>({
  rows,
  label,
  tabbable,
  picked,
  onPick,
  onOpen,
  onMenu,
  onFocus,
  placeOf,
  end,
}: {
  rows: readonly R[]
  label: string
  tabbable: string | undefined // Tab で止まる行
  picked: string | undefined // 選んでいる行
  onPick(row: R): void
  onOpen(row: Pick<LibraryRow, "id">): void
  onMenu(e: MouseEvent, row: R): void
  onFocus?(): void
  placeOf?(row: R): string // 置き場所の文字（書かなければ、行の place を › でつなぐ）
  end?(row: R): ReactNode
}) {
  const nameOf = useNameOf()
  const anchor = useBookRowAnchor()
  const notedOf = useNotedBookOf()
  return (
    <ul className={styles.foundRows} aria-label={label}>
      {rows.map(row => (
        <RowPressOf key={row.id} row={row} noOpenChoice click={() => onPick(row)} open={() => onOpen(row)}>
          {press => (
            <li className={end ? styles.foundEnded : undefined}>
              {press.bubble}
              <button
                ref={anchor(notedOf(row.id))}
                type="button"
                className={styles.foundRow}
                data-library-row={row.id}
                data-key-scope={LIBRARY_FOUND_SCOPE}
                data-unchoosable={press.faded || undefined}
                tabIndex={row.id === tabbable ? 0 : -1}
                aria-pressed={row.id === picked}
                onFocus={onFocus}
                onClick={press.onClick}
                onDoubleClick={press.onDoubleClick}
                data-shown-row={row.kind === "shownRow" || undefined}
                onContextMenu={e => onMenu(e, row)}
              >
                <RowIcon row={row} className={styles.icon} />
                <OneLineText
                  className={row.readable && !row.away ? styles.label : `${styles.label} ${styles.unreadable}`}
                  text={nameOf(row)}
                />
                <OneLineText
                  className={row.away ? `${styles.place} ${styles.unreadable}` : styles.place}
                  text={placeOf ? placeOf(row) : row.place.join(" › ")}
                />
                <NoteDotOf row={row.id} />
              </button>
              {end && <span data-library-row-actions>{end(row)}</span>}
            </li>
          )}
        </RowPressOf>
      ))}
    </ul>
  )
}

// 行の角の印（伝言を付けられるブックの行だけ）
export function NoteDotOf({ row }: { row: string }) {
  const noted = useNotedBookOf()(row)
  return noted === undefined ? null : <BookNoteDotAway book={noted} />
}
