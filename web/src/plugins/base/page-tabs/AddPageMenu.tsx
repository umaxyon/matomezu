// ページタブの＋: 押すとページのタイプの一覧のメニュー（add-page-menu）を＋の上に開く（開いている間に押すと閉じるだけ）。
// メニューの行（useAddPageRows。メニューが自分で出す行）は、開いているページのタイプを先頭に、ほかは機能台帳の順。
// 選んだタイプのページ作成ダイアログを開く（コマンド page-new）。UI マッピングが末尾に置く「参照…」は、書庫で選んでこのブックに参照エントリを置く（書庫のコマンド library-reference-choose）

import { useCallback, useRef } from "react"
import type { CoreCatalog } from "../../../core/core-catalog"
import { inspect } from "../../../core/inspect"
import { useCommand } from "../../../ui/commands"
import { useToggledMenu } from "../../../ui/context-menu"
import { useMessages } from "../../../ui/i18n"
import type { ContextMenuRow } from "../../../ui/plugin"
import { useCatalog, useMatomezuState, useUiCatalog } from "../../../ui/store-context"
import { kit } from "../kit"
import { useLandmarkPrepare, useLandmarkRef } from "../landmark/landmarks"
import { pageFolderFor } from "../library/entries"
import { PAGE_NEW, PAGE_NEW_IN_FOLDER } from "../pages"
import { FileIcon } from "../pages/FileIcon"
import { PAGE_ADD } from "../pages/page-add"
import { ADD_PAGE_LANDMARK, OPENED_MENU_LANDMARK } from "../usage-tour/page-tour-landmarks"
import { ADD_PAGE_MENU } from "."
import styles from "./PageTabs.module.css"

// メニューに並べるタイプの id: 開いているページのタイプ first を先頭に、ほかは機能台帳の順
function typesToAdd(catalog: CoreCatalog, first: string | null): string[] {
  const all = [...catalog.pageTypes.keys()]
  return first !== null && all.includes(first) ? [first, ...all.filter(id => id !== first)] : all
}

// ＋の左上（上へ開くメニューの左下にする）
const aboveOf = (el: Element) => {
  const r = el.getBoundingClientRect()
  return { x: r.left, y: r.top - 4 }
}

export function AddPageMenu({ first }: { first: string | null }) {
  const t = useMessages(kit)
  const newPage = useCommand(PAGE_NEW.id)
  const menu = useToggledMenu(ADD_PAGE_MENU)
  const button = useRef<HTMLButtonElement | null>(null)
  const landmark = useLandmarkRef<HTMLButtonElement>(ADD_PAGE_LANDMARK.id)
  // ＋を指す間は、メニューを開いて一緒に見せる
  const prepare = useLandmarkPrepare<HTMLButtonElement>(
    ADD_PAGE_LANDMARK.id,
    () => (button.current ? menu.hold(aboveOf(button.current), { first }, { opens: "up" }) : () => {}),
    OPENED_MENU_LANDMARK.id,
  )
  const attach = useCallback(
    (el: HTMLButtonElement | null) => {
      button.current = el
      landmark(el)
      prepare(el)
    },
    [landmark, prepare],
  )
  if (!newPage.shown) return null
  return (
    <button
      ref={attach}
      type="button"
      className={styles.add}
      aria-label={t("Add page")}
      aria-haspopup="menu"
      aria-expanded={menu.opened}
      onPointerDown={menu.pressed}
      disabled={!newPage.enabled}
      onClick={e => menu.open(aboveOf(e.currentTarget), { first }, { opens: "up" })}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M8 3v10M3 8h10" />
      </svg>
    </button>
  )
}

// タイプ type の行の見た目: タイプの名前（機能台帳に無ければ id）とアイコン
function useTypeRowLook(): (
  type: string,
) => Pick<ContextMenuRow, "label" | "icon" | "iconLook" | "labelLook" | "choice" | "lock"> {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const { pageTypeIcons, binderTypeIcons } = useUiCatalog()
  return type => {
    const def = catalog.pageTypes.get(type)
    const binderIcon = def?.grouping === "binder" ? binderTypeIcons.get(type) : undefined
    return {
      label: def ? t(def.title) : type,
      icon: binderIcon ?? pageTypeIcons.get(type) ?? <FileIcon />,
      iconLook: "picture",
      labelLook: "message",
      choice: "none",
      lock: "none",
    }
  }
}

// メニュー add-page-menu の行: タイプごとに 1 行（そのタイプのページを作るコマンド page-new。タイプがページを足すアクションを外していれば出ず、認可ステップが止めるなら押せない）。
// 区切り線の下の「参照…」は、UI マッピングが置く（コマンド library-reference-choose）
export function useAddPageRows({ first }: { first: string | null }): readonly ContextMenuRow[] {
  const catalog = useCatalog().core
  const look = useTypeRowLook()
  return typesToAdd(catalog, first).map(type => ({ ...look(type), command: PAGE_NEW.id, args: { type } }))
}

// 書庫の画面のメニュー library-add-page-menu の行: タイプごとに 1 行（そのタイプのページを、フォルダ folder に作るコマンド page-new-in-folder）。
// タイプがページを足すアクションを外していれば出さない。folder がブックの外のバインダなら、そのバインダのタイプのページはその中に、ほかのタイプはそれを入れているフォルダに作る
export function useAddPageInRows({ folder }: { folder: string }): readonly ContextMenuRow[] {
  const catalog = useCatalog().core
  const look = useTypeRowLook()
  const folders = useMatomezuState(s => s.folders)
  return typesToAdd(catalog, null).flatMap(type => {
    const into = pageFolderFor(folders, folder, type)
    if (into === undefined || inspect(catalog, { kind: "type", action: PAGE_ADD.id, type }).value !== true) return []
    return [{ ...look(type), command: PAGE_NEW_IN_FOLDER.id, args: { type, folder: into } }]
  })
}
