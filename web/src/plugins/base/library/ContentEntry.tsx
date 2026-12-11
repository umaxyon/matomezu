// 書庫の画面の中身の一覧の 1 つ（ContentEntry）

import type { MouseEvent } from "react"
import { useMessages } from "../../../ui/i18n"
import { kit } from "../kit"
import { useAnchorRef } from "../stand/anchor-context"
import type { LibraryFileDrop } from "./file-drop"
import { useNameOf, useNotedBookOf } from "./hooks"
import { RowIcon } from "./icons"
import { LIBRARY_CONTENTS_SCOPE } from "./keys"
import { dragMarks } from "./LibraryTreeRow"
import styles from "./LibraryView.module.css"
import type { LibraryRow } from "./library-rows"
import { RowPressOf } from "./RowPress"
import type { LibraryDrag } from "./useLibraryDrag"

// 中身の一覧の 1 つ（大きなアイコンと名前）。押して選び、ダブルクリックで開く（ページの在るワーカーブックは RowPressOf）
export function ContentEntry({
  row,
  pressProps,
  holder,
  drag,
  files,
  onOpen,
  onMenu,
}: {
  row: LibraryRow
  pressProps: { onClick: () => void } & Record<string, unknown>
  holder: string
  drag: LibraryDrag | null
  files: LibraryFileDrop["on"]
  onOpen: () => void
  onMenu: (e: MouseEvent) => void
}) {
  const t = useMessages(kit)
  const nameOf = useNameOf()
  const { onClick, ...marks } = pressProps
  // 伝言などを付けられる本の行は、その実の本を名指すアンカー（鳥の道具で押すと、伝言はその本に付く）
  const anchor = useAnchorRef()
  const noted = useNotedBookOf()(row.id)
  // システムフォルダの下に映す行は、選ぶ・開く・消す（Delete）だけ（動かす・ファイルを落とす・右クリックのメニューは無い）
  const shownRow = row.kind === "shownRow"
  return (
    <RowPressOf row={row} click={onClick} open={onOpen}>
      {press => (
        <li>
          {press.bubble}
          <button
            ref={noted === undefined ? undefined : anchor(noted, { book: noted })}
            type="button"
            className={styles.entry}
            {...marks}
            data-holder={holder}
            data-reference={row.kind === "reference" ? "" : undefined}
            data-unchoosable={press.faded || undefined}
            data-shown-row={shownRow || undefined}
            {...(shownRow ? {} : dragMarks(drag, LIBRARY_CONTENTS_SCOPE, row.id))}
            {...(shownRow ? {} : row.kind === "folder" ? files(row.id) : files(holder, false))}
            onClick={press.onClick}
            onDoubleClick={press.onDoubleClick}
            onContextMenu={shownRow ? undefined : onMenu}
          >
            <RowIcon row={row} className={styles.bigIcon} />
            <span className={row.readable && !row.away ? styles.caption : `${styles.caption} ${styles.unreadable}`}>
              {nameOf(row)}
            </span>
            {!row.readable && <span className={styles.note}>{t("Cannot be read")}</span>}
          </button>
        </li>
      )}
    </RowPressOf>
  )
}
