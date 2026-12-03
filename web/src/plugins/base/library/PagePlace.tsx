// 開いているブックの外のページの置き場所の表示（ウィジェット page-place）: ステージの下の行で、名前のすぐ右に出す 1 つのボタン。押すと書庫でそのページの入っているフォルダを開き、
// そのページを選ぶ（コマンド library-place-open）。フォルダの絵と、そのページの入っているフォルダまでの名前を小さい薄い字で出す（書庫ホームに直に在れば書庫。フォルダの中なら、書庫ホームの下から）。
// 入り切らなければ頭の側を省き、入っているフォルダの名前は残す。乗せると全部を出す。
// ブックとブックの外のバインダには出さない（名前の枠の中の book-place が置き場所を開く）。書庫の上に置き場所の無い物と、何も開いていないステージにも出さない
import { useShallow } from "zustand/react/shallow"
import { namingOf } from "../../../core/entry-titles"
import { NO_PAGE } from "../../../core/stage"
import { NO_BOOK, NO_OUTSIDE_BINDER } from "../../../store/commands/def"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import { defineWidget } from "../../../ui/layout"
import { useCatalog, useMatomezuState } from "../../../ui/store-context"
import { useBook, useOutsideBinder, usePage } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { EmojiText } from "../text/EmojiText"
import { OneLineText } from "../text/OneLineText"
import { FolderIcon } from "../utils/folder-icons"
import { STAGE_SLOTS } from "../workspace/ui"
import { useLibraryShown, useNameOf } from "./hooks"
import { entryPlaceOf, folderTitleOf, NO_LIBRARY_PLACE } from "./open-target"
import styles from "./PagePlace.module.css"
import { LIBRARY_PLACE_OPEN } from "./screen"

const NO_PATH: readonly string[] = []

// ステージで開いている物（ブック、ブックの外のバインダ、ブックの外のページの順）の、書庫の上の置き場所: 物の id・ブックかバインダか（tabbed）・
// 書庫ホームの下からの名前の並び（書庫ホームに直に在れば書庫）・押すと書庫で開くコマンド。置き場所が無ければ undefined
export function useOpenedPlace() {
  const book = useBook()
  const binder = useOutsideBinder()
  const page = usePage()
  const entry =
    book !== NO_BOOK ? book.id : binder !== NO_OUTSIDE_BINDER ? binder.id : page !== NO_PAGE ? page.id : undefined
  const tabbed = book !== NO_BOOK || binder !== NO_OUTSIDE_BINDER
  const catalog = useCatalog().core
  const nameOf = useNameOf()
  const shown = useLibraryShown()
  const open = useCommand(LIBRARY_PLACE_OPEN.id, entry === undefined ? undefined : { entry })
  const path = useMatomezuState(
    useShallow(s => {
      const place = entry === undefined ? NO_LIBRARY_PLACE : entryPlaceOf(s.folders, entry, () => shown)
      return place === NO_LIBRARY_PLACE ? NO_PATH : place.path
    }),
  )
  const titles = useMatomezuState(
    useShallow(s => path.map(id => folderTitleOf(s, id, namingOf(catalog, s.settings), shown))),
  )
  if (entry === undefined || path.length === 0 || !open.shown) return undefined
  const place = path.map((id, i) => ({ id, title: titles[i] ?? "" }))
  // 書庫ホームの名前は、書庫ホームに直に在るときだけ出す
  const names = (place.length > 1 ? place.slice(1) : place).map(nameOf)
  return { entry, tabbed, names, whole: names.join(" › "), open }
}

function PagePlace() {
  const t = useMessages(kit)
  const at = useOpenedPlace()
  if (at === undefined || at.tabbed) return null
  const { entry, names, whole, open } = at
  return (
    <button
      type="button"
      className={styles.place}
      aria-label={t("Place: {path}", { path: whole })}
      title={whole}
      disabled={!open.enabled}
      onClick={() => open.run({ entry })}
    >
      <FolderIcon size={14} />
      {names.length > 1 && (
        <span className={styles.head}>
          <bdi>
            <EmojiText text={names.slice(0, -1).join(" › ")} />
          </bdi>
        </span>
      )}
      {names.length > 1 && <span className={styles.mark}>›</span>}
      <OneLineText className={styles.holder} text={names.at(-1) ?? ""} />
    </button>
  )
}

export const PAGE_PLACE = defineWidget({
  id: kit.name("page-place"),
  title: kit.message("Page place"),
  slots: STAGE_SLOTS,
  view: PagePlace,
})
