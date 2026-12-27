// 書庫の行のアイコン（種類ごと。ページは、そのタイプのプラグインが名乗ったアイコン）と、ツリーの開閉の印、書庫の履歴のコマンドのアイコン（ステージエントリの画面の履歴のコマンドと同じ絵）

import type { EntryKind } from "../../../core/entries"
import { useUiCatalog } from "../../../ui/store-context"
import { EXAMPLES_FOLDER } from "../examples/examples-folder"
import { REDO_ICON, UNDO_ICON } from "../history/icons"
import { kit } from "../kit"
import { LockIcon } from "../lock/LockIcon"
import { WriteMailIcon } from "../mail/WriteMailIcon"
import { FileIcon } from "../pages/FileIcon"
import { pageTypeIconOf } from "../pages/page-type-icon"
import { ReferenceIcon } from "../pages/ReferenceIcon"
import { CrownIcon } from "../participant/AdminCrown"
import { BirdFaceView } from "../participant/BirdFaceView"
import { SCRAP_TRAY } from "../scrap/scrap"
import { BookIcon, BookOpenIcon } from "../utils/book-icons"
import { FolderIcon, FolderOpenIcon } from "../utils/folder-icons"
import { icon, LineIcon } from "../utils/icon"
import { MENU_ICONS } from "../utils/menu-icons"
import { LIBRARY_REDO, LIBRARY_UNDO } from "./commands"
import styles from "./LibraryView.module.css"
import type { LibraryRow } from "./library-rows"
import { MENU_ROW_ICONS } from "./menu-icons"
import { LIBRARY_OPEN, LIBRARY_REFERENCE_CHOOSE } from "./screen"
import { DOCUMENTS, WORKROOMS } from "./system-folders"

const BINDER = icon(
  <>
    <rect x="5" y="4" width="14" height="16" rx="2" />
    <path d="M9 4v16M12.5 9h3.5M12.5 13h3.5" />
  </>,
)
export const PAGE = icon(
  <>
    <path d="M7 3h7l4 4v14H7z" />
    <path d="M14 3v4h4" />
  </>,
)
export const TRASH = icon(<path d="M4 7h16M10 7V4h4v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />)
export const CHEVRON = icon(<path d="M9 6l6 6-6 6" />)
// 書庫のスクリーンの帯: 閉じる（窓いっぱいのとき）・右へ引っ込む（並べているとき）・広げる
export const CLOSE = icon(<path d="M6 6l12 12M18 6L6 18" />)
export const CLOSE_RIGHT = icon(<path d="M5 12h14M13 6l6 6-6 6" />)
export const EXPAND = icon(<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7" />)
// ツリーの「開いている所を示す」（検索の入力の横）: 上下に並べた左右向きの矢印 2 本（⇄）。大きさと線の太さは書庫の戻る・進むのボタンと同じ
export const RevealIcon = () => (
  <LineIcon size={18} stroke={1.8}>
    <path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4" />
  </LineIcon>
)

const ICONS = { folder: <FolderIcon />, book: <BookIcon />, binder: BINDER, page: PAGE } as const satisfies Record<
  EntryKind,
  unknown
>

export const iconOf = (kind: EntryKind) => ICONS[kind]

export const LIBRARY_SYSTEM_FOLDER_ICONS = {
  [DOCUMENTS.id]: (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none">
      <path d="M3 4h12l3 3v12H3z" fill="#657B98" />
      <path d="M7 2h10l4 4v16H7z" fill="#B6C7DA" />
      <path d="M17 2v4h4" fill="#E8EFF7" />
      <path d="M10 10h8m-8 4h6m-6 4h5" stroke="#405675" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  ),
  [EXAMPLES_FOLDER.id]: (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none">
      <path d="M3 3h16v18H3z" fill="#925D43" />
      <rect x="6" y="2" width="15" height="19" rx="1.4" fill="#E5BC8D" />
      <circle cx="11" cy="8" r="2.7" fill="#9B644B" />
      <path d="m11 17 4-7 4 7z" fill="#557E89" />
    </svg>
  ),
  [SCRAP_TRAY.id]: (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none">
      <rect x="7" y="3" width="10" height="8" stroke="#975431" strokeWidth="1.8" strokeDasharray="3 1.5" />
      <path d="M2 13h6l2 3h4l2-3h6v8H2z" fill="#AD613F" />
    </svg>
  ),
  [WORKROOMS.id]: (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none">
      <rect x="5" y="2" width="14" height="10" rx="1.6" fill="#775AA7" />
      <path d="M8 5h8v4H8Z" fill="#DFD2F3" />
      <path d="M11 11h2v4h-2zM2 14h20v3H2zM4 17h2.5v5H4zm13.5 0H20v5h-2.5z" fill="#775AA7" />
    </svg>
  ),
}

// 作業机はそのワークルームの鳥の顔、システムフォルダ・ページ・バインダはプラグインが名乗った絵（映す行は、子の行があれば本、タイプがあればそのページの絵）。
// 本と通常のフォルダはツリーの開閉で絵を替える。ロック中のページ・ブックは右上に小さな鍵を、ワークルームのフォルダの直下に映した管理者のブックは左上に薄い王冠を重ねる
export function RowIcon({
  row,
  className,
  open = false,
}: {
  row: Pick<
    LibraryRow,
    "kind" | "type" | "systemFolder" | "desk" | "referenceBinder" | "adminBook" | "childRows" | "points"
  > & {
    locked?: boolean
  }
  className: string | undefined
  open?: boolean
}) {
  const ui = useUiCatalog()
  // 実のエントリを指す映す行は、指す物の種類の絵で描く
  const kind = row.points ?? row.kind
  const typed = ui.pageTypeIcons.get(row.type)
  const binderIcon = ui.binderTypeIcons.get(row.type)
  const folderIcon = row.systemFolder === undefined ? undefined : ui.systemFolderIcons.get(row.systemFolder)
  const bird = row.desk?.bird
  const picture = bird ? (
    <BirdFaceView bird={bird} palette={row.desk?.palette} size={className === styles.bigIcon ? 40 : 16} />
  ) : kind === "book" || row.childRows ? (
    open ? (
      <BookOpenIcon />
    ) : (
      <BookIcon />
    )
  ) : kind === "folder" ? (
    (folderIcon ?? (open ? <FolderOpenIcon /> : <FolderIcon />))
  ) : kind === "binder" ? (
    binderIcon
  ) : kind === "page" || kind === "shownRow" ? (
    typed
  ) : kind === "reference" ? (
    <ReferenceIcon icon={(row.referenceBinder ? binderIcon : undefined) ?? pageTypeIconOf(ui, row.type)} />
  ) : undefined
  return (
    <span className={picture === undefined ? className : `${className} ${styles.typed}`}>
      {picture ?? (kind === "reference" ? null : kind === "shownRow" ? PAGE : iconOf(kind))}
      {row.adminBook && (
        <span className={styles.rowCrown}>
          <CrownIcon width={className === styles.bigIcon ? 18 : 9} gold />
        </span>
      )}
      {row.locked && (
        <span className={styles.lock}>
          <LockIcon />
        </span>
      )}
    </span>
  )
}

export const LIBRARY_COMMAND_ICONS = {
  [LIBRARY_UNDO.id]: UNDO_ICON,
  [LIBRARY_REDO.id]: REDO_ICON,
  [LIBRARY_OPEN.id]: icon(<path d="M3.5 5.5h6l2 2h9v11h-17z" />),
  // ページタブの＋のメニューで、ページのタイプの行の絵とそろえる（絵の元の色で見せる）
  [LIBRARY_REFERENCE_CHOOSE.id]: <ReferenceIcon icon={<FileIcon />} />,
  // 書庫の行の右クリックのメニューの行
  [kit.name("library-entry-open")]: MENU_ROW_ICONS.open,
  [kit.name("library-entry-open-split")]: MENU_ROW_ICONS.openSplit,
  [kit.name("library-book-new")]: MENU_ICONS.add,
  [kit.name("library-folder-new")]: MENU_ICONS.add,
  [kit.name("library-page-new")]: MENU_ICONS.add,
  [kit.name("library-entry-rename")]: MENU_ICONS.edit,
  [kit.name("library-entry-lock")]: <LockIcon />,
  [kit.name("library-entry-unlock")]: <LockIcon open />,
  [kit.name("library-entry-copy")]: MENU_ICONS.copy,
  [kit.name("library-entry-paste")]: MENU_ICONS.paste,
  [kit.name("library-entry-duplicate")]: MENU_ICONS.duplicate,
  [kit.name("entry-mail")]: <WriteMailIcon />,
  [kit.name("library-reference-place")]: MENU_ROW_ICONS.reference,
  [kit.name("library-entry-trash")]: MENU_ICONS.delete,
  [kit.name("library-entry-remove")]: MENU_ICONS.delete,
  [kit.name("library-reference-source")]: MENU_ICONS.source,
  [kit.name("library-reference-delete")]: MENU_ICONS.delete,
}

export const LIBRARY_COMMAND_ICON_LOOKS = { [LIBRARY_REFERENCE_CHOOSE.id]: "picture" } as const
