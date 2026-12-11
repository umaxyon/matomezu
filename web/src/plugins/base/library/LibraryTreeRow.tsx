// 書庫の画面のツリーの 1 行（TreeNode）と、中を出していればその下の行（TreeRows）。押す・開く・右クリックのメニュー・ドラッグ・ファイルを落とす手は、画面が渡す Handlers で受ける

import type { MouseEvent } from "react"
import { TRASH_ID, UNREADABLE_ID } from "../../../core/folders"
import { useMessages } from "../../../ui/i18n"
import { kit } from "../kit"
import { NOTE } from "../note"
import { useAnchorRef } from "../stand/anchor-context"
import { AS_FALLBACK } from "../stand/anchor-table"
import { OneLineText } from "../text/OneLineText"
import { useBookAnnotationsOf } from "../utils/annotation-hooks"
import type { LibraryFileDrop } from "./file-drop"
import { useNameOf, useNotedBookOf, useRowsIn } from "./hooks"
import { CHEVRON, RowIcon, TRASH } from "./icons"
import { LIBRARY_TREE_SCOPE } from "./keys"
import styles from "./LibraryView.module.css"
import { holdsRows, type LibraryRow } from "./library-rows"
import { RowPressOf } from "./RowPress"
import { unfoldable } from "./tree"
import type { LibraryDrag } from "./useLibraryDrag"

export interface Handlers {
  opened: string
  picked: string | undefined
  shown: ReadonlySet<string> // 中を出しているフォルダ
  toggle(id: string): void
  enter(folder: string): void // フォルダの中身を中身の一覧に出す
  pick(row: LibraryRow, holder: string): void
  open(row: LibraryRow): void
  menu(e: MouseEvent, row: LibraryRow): void // 行の右クリックのメニューを開く
  drag: LibraryDrag | null
  files: LibraryFileDrop["on"] // 外から落としたファイルを受ける（落とすと入るフォルダの id で）
  tabbable: string // ツリーで Tab で止まる行（今いる行。ツリーに出ていなければ書庫ホーム）
}

// ドラッグ中の行の印: 掴んだ行（data-dragging）と、落とす所の行（data-drop に、中へ・前・後ろ）
export const dragMarks = (drag: LibraryDrag | null, zone: string, row: string) => ({
  "data-dragging": drag?.id === row ? true : undefined,
  "data-drop": drag?.aim?.zone === zone && drag.aim.row === row ? drag.aim.where : undefined,
})

// ツリーの本の行の角の印: その本に伝言が在れば出す
function BookNoteDot({ book }: { book: string }) {
  const t = useMessages(kit)
  const notes = useBookAnnotationsOf(book, NOTE.id)
  if (notes.length === 0) return null
  return <span className={styles.noteDot} role="img" aria-label={t("Has notes")} />
}

// ツリーの 1 行と、中を出していればその下の行
export function TreeNode({
  row,
  holder,
  depth,
  handlers,
}: {
  row: LibraryRow
  holder: string
  depth: number
  handlers: Handlers
}) {
  const t = useMessages(kit)
  const nameOf = useNameOf()
  const name = nameOf(row)
  const holds = holdsRows(row)
  // ゴミ箱の中は、ツリーに出さない
  const unfolds = unfoldable(row.id, holds) || row.childRows === true
  const open = unfolds && handlers.shown.has(row.id)
  // システムフォルダの下に映す行は、選ぶ・開く・消す（Delete）だけ（動かす・ファイルを落とす・右クリックのメニューは無い）
  const shownRow = row.kind === "shownRow"
  // 伝言などを付けられる本の行は、その実の本を名指す代わりのアンカー（押せば付く。中身の並びに同じ本が在れば、伝言はそちらのそばに出す）
  const anchor = useAnchorRef()
  const noted = useNotedBookOf()(row.id)
  return (
    <RowPressOf
      row={row}
      click={() => (holds ? handlers.enter(row.id) : handlers.pick(row, holder))}
      open={() => handlers.open(row)}
    >
      {press => (
        <li>
          {press.bubble}
          <div className={styles.node} style={{ paddingLeft: depth * 14 }}>
            {unfolds ? (
              <button
                type="button"
                className={styles.toggle}
                data-open={open}
                aria-expanded={open}
                aria-label={t(open ? "Hide what is inside {name}" : "Show what is inside {name}", { name })}
                onClick={() => handlers.toggle(row.id)}
              >
                <span className={styles.mark}>{CHEVRON}</span>
              </button>
            ) : (
              <span className={styles.toggle} />
            )}
            <button
              ref={noted === undefined ? undefined : anchor(noted, { book: noted }, AS_FALLBACK)}
              type="button"
              className={styles.name}
              data-library-row={row.id}
              data-key-scope={LIBRARY_TREE_SCOPE}
              tabIndex={row.id === handlers.tabbable ? 0 : -1}
              data-holder={holder}
              data-unchoosable={press.faded || undefined}
              data-shown-row={shownRow || undefined}
              {...(shownRow ? {} : dragMarks(handlers.drag, LIBRARY_TREE_SCOPE, row.id))}
              {...(shownRow ? {} : row.kind === "folder" ? handlers.files(row.id) : handlers.files(holder, false))}
              aria-current={holds && row.id === handlers.opened ? "true" : undefined}
              aria-pressed={!holds && row.id === handlers.picked}
              onClick={press.onClick}
              onDoubleClick={press.onDoubleClick}
              onContextMenu={e => {
                if (!shownRow && row.id !== TRASH_ID && row.id !== UNREADABLE_ID) handlers.menu(e, row)
              }}
            >
              {row.id === TRASH_ID ? (
                <span className={styles.icon}>{TRASH}</span>
              ) : (
                <RowIcon row={row} className={styles.icon} open={open} />
              )}
              <OneLineText
                className={row.readable && !row.away ? styles.label : `${styles.label} ${styles.unreadable}`}
                text={name}
              />
              {noted !== undefined && <BookNoteDot book={noted} />}
            </button>
          </div>
          {open && (
            <TreeRows
              folder={row.id}
              holder={row.childRows === true ? holder : row.id}
              depth={depth + 1}
              handlers={handlers}
            />
          )}
        </li>
      )}
    </RowPressOf>
  )
}

// folder の中の行（holder は行を持つフォルダ。子の行を持つ映す行の下では、その行を持つフォルダ）
function TreeRows({
  folder,
  holder,
  depth,
  handlers,
}: {
  folder: string
  holder: string
  depth: number
  handlers: Handlers
}) {
  const rows = useRowsIn(folder)
  if (rows.length === 0) return null
  return (
    <ul className={styles.rows}>
      {rows.map(row => (
        <TreeNode key={row.id} row={row} holder={holder} depth={depth} handlers={handlers} />
      ))}
    </ul>
  )
}
