// 開いているフォルダの中身: 行の一覧。システムフォルダが代わりのビューを持てばそのビュー、ゴミ箱と読めない物のフォルダならその一覧
import { type MouseEvent, useMemo } from "react"
import { TRASH_ID, UNREADABLE_ID } from "../../../core/folders"
import { useContextMenu } from "../../../ui/context-menu"
import { useMessages } from "../../../ui/i18n"
import { NO_KIND, NO_KIND_VIEW, useKindView } from "../../../ui/Slot"
import { kit } from "../kit"
import { useAnchorsScroll } from "../stand/anchor-context"
import { joinRefs } from "../utils/join-refs"
import { ContentEntry } from "./ContentEntry"
import { LIBRARY_FOLDER_CONTEXT } from "./commands"
import type { LibraryFileDrop } from "./file-drop"
import { SYSTEM_FOLDER_VIEW } from "./folder-view"
import styles from "./LibraryView.module.css"
import type { LibraryRow } from "./library-rows"
import { usePickRows } from "./RowTable"
import { LIBRARY_ROW_HANDLERS, type LibraryRowHandlers } from "./ShownRowsList"
import { TrashView } from "./TrashView"
import { UnreadableView } from "./UnreadableView"
import type { LibraryDrag } from "./useLibraryDrag"

// folder: 中身を出すフォルダ（name はその名前、systemFolder はそのシステムフォルダの印）。rows: その中の行。
// listHandlers: 代わりのビューが映す行の一覧の行の扱い
export function FolderContents({
  folder,
  name,
  systemFolder,
  rows,
  picked,
  onPick,
  onOpen,
  onMenu,
  listHandlers,
  drag,
  files,
}: {
  folder: string
  name: string
  systemFolder: string | undefined
  rows: readonly LibraryRow[]
  picked: string | undefined
  onPick(id: string | undefined): void
  onOpen(row: LibraryRow): void
  onMenu(e: MouseEvent, row: LibraryRow): void
  listHandlers: LibraryRowHandlers
  drag: LibraryDrag | null
  files: LibraryFileDrop["on"]
}) {
  const t = useMessages(kit)
  const contentsRegion = useAnchorsScroll(kit.name("library-contents"))
  const openFolderMenu = useContextMenu(LIBRARY_FOLDER_CONTEXT)
  // 中身の代わりに出すビュー（folder-view.tsx。無ければ NO_KIND_VIEW）
  const FolderView = useKindView(SYSTEM_FOLDER_VIEW, systemFolder ?? NO_KIND)
  const pick = usePickRows(
    rows.map(r => r.id),
    picked,
    onPick,
  )
  // 中身の並びは、行を選ぶ枠が測り、画面区画も名乗る
  const listRef = pick.list.ref
  const contentsRef = useMemo(() => joinRefs<HTMLUListElement>(listRef, contentsRegion), [listRef, contentsRegion])
  return FolderView !== NO_KIND_VIEW ? (
    <LIBRARY_ROW_HANDLERS.Provider value={listHandlers}>
      <FolderView />
    </LIBRARY_ROW_HANDLERS.Provider>
  ) : folder === TRASH_ID ? (
    <TrashView picked={picked} onPick={onPick} />
  ) : folder === UNREADABLE_ID ? (
    <UnreadableView picked={picked} onPick={onPick} />
  ) : rows.length === 0 ? (
    <p
      className={styles.blank}
      {...files(folder)}
      onContextMenu={e => openFolderMenu(e, { folder, pressed: { x: e.clientX, y: e.clientY } })}
    >
      {t("Nothing inside")}
    </p>
  ) : (
    <ul
      className={styles.contents}
      aria-label={t("Contents of {name}", { name })}
      {...files(folder)}
      onContextMenu={e => openFolderMenu(e, { folder, pressed: { x: e.clientX, y: e.clientY } })}
      // ドラッグのあとの click は、useLibraryDrag が止める
      {...pick.list}
      ref={contentsRef}
    >
      {rows.map(row => (
        <ContentEntry
          key={row.id}
          row={row}
          pressProps={pick.row(row.id)}
          holder={folder}
          drag={drag}
          files={files}
          onOpen={() => onOpen(row)}
          onMenu={e => {
            onPick(row.id)
            onMenu(e, row)
          }}
        />
      ))}
    </ul>
  )
}
