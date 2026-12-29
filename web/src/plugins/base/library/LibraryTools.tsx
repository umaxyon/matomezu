// 書庫の画面の道具の行: ブック・フォルダ・ページを作るボタンと、元に戻す・やり直す
import { useRef } from "react"
import { TRASH_ID, UNREADABLE_ID } from "../../../core/folders"
import { systemFolderOf } from "../../../core/folders-tree"
import { useCommand } from "../../../ui/commands"
import { useToggledMenu } from "../../../ui/context-menu"
import { useMessages } from "../../../ui/i18n"
import { useCatalog, useMatomezuState } from "../../../ui/store-context"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { useLandmarkRef } from "../landmark/landmarks"
import { LIBRARY_NEW_LANDMARK } from "../usage-tour/page-tour-landmarks"
import { LIBRARY_ADD_PAGE_MENU } from "./commands"
import { holderForNewPage } from "./entries"
import { LIBRARY_BOOK_NEW, LIBRARY_FOLDER_NEW, LIBRARY_PAGE_NEW } from "./entry-commands"
import { HistoryButtons } from "./HistoryButtons"
import { RowIcon } from "./icons"
import styles from "./LibraryView.module.css"
import { NO_TYPE } from "./library-rows"
import { holdsNothing } from "./system-folders"
import { createdIn } from "./workdesk-rows"

// folder: 中身を出しているフォルダ。single: 幅が狭く、作るボタンを畳むか。showCreate: 畳む幅で、作るボタンを出しているか
export function LibraryTools({
  folder,
  single,
  showCreate,
  onToggleCreate,
}: {
  folder: string
  single: boolean
  showCreate: boolean
  onToggleCreate(): void
}) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const systemFolder = useMatomezuState(s => systemFolderOf(s.folders[folder]))
  // 新しいブック・フォルダを作る先（開いているのがブック・バインダなら、それを入れているフォルダ。ゴミ箱なら無い）
  // 作業机とその下では、ワークルームのフォルダが作る先（作れないので、ボタンは押せない）
  const pageInto = useMatomezuState(s => holderForNewPage(s.folders, createdIn(s.folders, folder)))
  const bookNew = useCommand(LIBRARY_BOOK_NEW.id, { folder })
  const folderNew = useCommand(LIBRARY_FOLDER_NEW.id, { folder })
  const pageNew = useCommand(LIBRARY_PAGE_NEW.id, { folder })
  const addPageMenu = useToggledMenu(LIBRARY_ADD_PAGE_MENU)
  const addPage = useRef<HTMLSpanElement>(null)
  const newLandmark = useLandmarkRef<HTMLDivElement>(LIBRARY_NEW_LANDMARK.id)
  // ゴミ箱・読めない物のフォルダと、物を置かせないシステムフォルダでは、行を丸ごと隠す
  if (folder === TRASH_ID || folder === UNREADABLE_ID || holdsNothing(catalog, systemFolder)) return null
  return (
    <div className={styles.tools}>
      {single && (bookNew.shown || folderNew.shown || (pageInto !== undefined && pageNew.shown)) && (
        <ActionButton raised pressed={showCreate} onClick={onToggleCreate}>
          {t("New item")} ⌄
        </ActionButton>
      )}
      <div
        className={styles.creates}
        ref={newLandmark}
        data-folded={single && !showCreate}
        inert={single && !showCreate}
      >
        {/* ブック・フォルダを作る先は、コマンドが決める（ゴミ箱の外なら、どこにも在る） */}
        {/* 参照エントリを置くために選んでいる間は、ブックを作るボタンを出さない（コマンドが出ていない） */}
        {bookNew.shown && (
          <ActionButton raised disabled={!bookNew.enabled} onClick={() => bookNew.run({ folder })}>
            <span className={styles.create}>
              <RowIcon row={{ kind: "book", type: NO_TYPE }} className={styles.icon} />
              {t("Create book")}
            </span>
          </ActionButton>
        )}
        {folderNew.shown && (
          <ActionButton raised disabled={!folderNew.enabled} onClick={() => folderNew.run({ folder })}>
            <span className={styles.create}>
              <RowIcon row={{ kind: "folder", type: NO_TYPE }} className={styles.icon} />
              {t("New folder")}
            </span>
          </ActionButton>
        )}

        {pageInto !== undefined && pageNew.shown && (
          <span ref={addPage} onPointerDown={addPageMenu.pressed}>
            <ActionButton
              raised
              disabled={!pageNew.enabled}
              onClick={() => {
                const r = addPage.current?.getBoundingClientRect()
                if (r) addPageMenu.open({ x: r.left, y: r.bottom + 4 }, { folder: pageInto })
              }}
            >
              <span className={styles.create}>
                <RowIcon row={{ kind: "page", type: NO_TYPE }} className={styles.icon} />
                {t("Create page")}
              </span>
            </ActionButton>
          </span>
        )}
      </div>
      <HistoryButtons />
    </div>
  )
}
