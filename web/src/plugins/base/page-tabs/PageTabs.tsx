// ステージのページのタブ（ウィジェット page-tabs）: そのステージのブックの並びを並べる（エントリ 1 つが 1 つのタブ。バインダは 1 つのタブで、名前はバインダの名前）。
// 押したページをそのステージで開く（コマンド page-open）。バインダのタブを押すと、そのバインダを開く（コマンド binder-open）。参照エントリのタブを押すと、それを開く（コマンド reference-open。右クリックは reference-context）。＋でタイプを選んでページを作る（AddPageMenu.tsx）。
// ロック中のページのタブには鍵の印を出す（押せない。外すのは基本設定のダイアログ）。
// タブが横にあふれているときは、ホイールの縦の回転で横にスクロールする。
// 選ばれたタブ（ブックかタブが替わったとき）と、並びが出たときは、選ばれたタブが見える所まで並びを送る（どの道で開いても同じ）。
// タブはドラッグで並べ替えられる（useTabDrag。アクション page-move・binder-move・reference-move）。掴んだタブは元の所で薄くなり、写しがポインタに付き、落とす所に線が出る

import { useLayoutEffect, useRef } from "react"
import { lineupOf, NO_BINDER } from "../../../core/book"
import type { Library } from "../../../core/folders"
import type { LineupEntry } from "../../../core/schema/book"
import {
  binderOf,
  NO_PAGE_TYPE,
  NO_REFERENCE,
  NOTHING_OPENED,
  openedBook,
  openedReference,
  shownPageId,
  shownType,
} from "../../../core/stage"
import { useCommand } from "../../../ui/commands"
import { useContextMenu } from "../../../ui/context-menu"
import { useMessages } from "../../../ui/i18n"
import { useStageHere } from "../../../ui/scope"
import { useMatomezuState, useUiCatalog } from "../../../ui/store-context"
import { kit } from "../kit"
import { useLandmarkRef } from "../landmark/landmarks"
import { LockIcon } from "../lock/LockIcon"
import { BINDER_OPEN, PAGE_OPEN, REFERENCE_OPEN } from "../pages"
import { FileIcon } from "../pages/FileIcon"
import { pageTypeIconOf } from "../pages/page-type-icon"
import { ReferenceIcon } from "../pages/ReferenceIcon"
import { EmojiText } from "../text/EmojiText"
import { PAGE_TABS_LANDMARK } from "../usage-tour/page-tour-landmarks"
import { DragGhost } from "../utils/DragGhost"
import { referenceLook } from "../utils/reference-look"
import { BINDER_CONTEXT, PAGE_CONTEXT, REFERENCE_CONTEXT } from "."
import { AddPageMenu } from "./AddPageMenu"
import styles from "./PageTabs.module.css"
import { useTabDrag } from "./useTabDrag"

// 横にあふれた要素の上で、ホイールの縦の回転を横のスクロールにする（あふれていない・横に回したときは、そのまま）。
// 止める（preventDefault）ために、React の onWheel ではなく passive でないリスナーを付ける
function sideways(el: HTMLElement | null): (() => void) | undefined {
  if (!el) return
  const onWheel = (e: WheelEvent) => {
    if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
    e.preventDefault()
    el.scrollLeft += e.deltaY
  }
  el.addEventListener("wheel", onWheel, { passive: false })
  return () => el.removeEventListener("wheel", onWheel)
}

// 並びの中の選ばれたタブ（鍵の印を含む枠）がはみ出していたら、はみ出した分だけ並びを横に送る。
// scrollIntoView は上の要素のスクロールまで動かすので使わない
function reveal(el: HTMLElement | null): void {
  const slot = el?.querySelector('[role="tab"][aria-selected="true"]')?.parentElement
  if (!el || !slot) return
  const box = el.getBoundingClientRect()
  const tab = slot.getBoundingClientRect()
  if (tab.left < box.left) el.scrollLeft -= box.left - tab.left
  else if (tab.right > box.right) el.scrollLeft += Math.min(tab.right - box.right, tab.left - box.left)
}

// エントリ 1 つのタイプと名前（ページはそのタイプ、バインダは入れるページのタイプ。参照エントリは指す先の物。指す先の行が無ければ null）
function shownOf(e: LineupEntry, { pages, folders }: Library): ReturnType<typeof referenceLook> {
  if (e.kind === "page") return { kind: e.kind, type: e.type, title: e.title }
  if (e.kind === "binder") return { kind: e.kind, type: e.pageType, title: e.title }
  return referenceLook({ pages, folders }, e)
}

export function PageTabs() {
  const landmark = useLandmarkRef<HTMLDivElement>(PAGE_TABS_LANDMARK.id)
  const opened = useStageHere(st => st?.opened ?? NOTHING_OPENED)
  const book = useMatomezuState(s => openedBook(s.books, opened))
  const openPage = useCommand(PAGE_OPEN.id)
  const openBinder = useCommand(BINDER_OPEN.id)
  const openMenu = useContextMenu(PAGE_CONTEXT)
  const openBinderMenu = useContextMenu(BINDER_CONTEXT)
  const openReference = useCommand(REFERENCE_OPEN.id)
  const openReferenceMenu = useContextMenu(REFERENCE_CONTEXT)
  const pages = useMatomezuState(s => s.pages)
  const folders = useMatomezuState(s => s.folders)
  const { pageTypeIcons, binderTypeIcons } = useUiCatalog()
  const t = useMessages(kit)
  const list = useRef<HTMLDivElement | null>(null)
  const lineup = book ? lineupOf(book) : []
  const tabDrag = useTabDrag(
    list,
    lineup.map(e => e.id),
    "x",
    new Set(lineup.flatMap(e => (e.kind === "binder" ? [e.id] : []))),
    new Set(lineup.flatMap(e => (e.kind === "reference" ? [e.id] : []))),
  )
  const shown = shownPageId(opened)
  const binder = book ? binderOf(book, opened) : NO_BINDER
  const ref = openedReference(opened)
  const reference = ref === NO_REFERENCE ? NO_REFERENCE : ref.reference
  const firstType = shownType(opened)
  const selected =
    book && openPage.enabled
      ? `${book.id}/${binder !== NO_BINDER ? binder : reference !== NO_REFERENCE ? reference : shown}`
      : null
  // biome-ignore lint/correctness/useExhaustiveDependencies: 選ばれたタブが替わったときと並びが出たときだけ送る（同じバインダの中でページを替えても、手で送った位置は戻さない）
  useLayoutEffect(() => reveal(list.current), [selected])
  if (!book || !openPage.enabled) return <div className={styles.tabs} data-page-tabs />
  const { drag } = tabDrag
  const grabbed = drag && lineup.find(e => e.id === drag.id)
  return (
    <div
      className={styles.tabs}
      data-page-tabs
      role="tablist"
      aria-label={book.title}
      ref={el => {
        list.current = el
        landmark(el)
        const stop = sideways(el)
        return () => {
          landmark(null)
          stop?.()
        }
      }}
    >
      {lineup.map(e => {
        const look = shownOf(e, { pages, folders })
        const binderIcon = look?.kind === "binder" ? binderTypeIcons.get(look.type) : undefined
        const icon = binderIcon ?? (look ? pageTypeIconOf({ pageTypeIcons }, look.type) : <FileIcon />)
        return (
          <span key={e.id} className={styles.slot} ref={tabDrag.slot(e.id)} data-carried={drag?.id === e.id}>
            <button
              type="button"
              role="tab"
              className={styles.tab}
              data-locked={e.kind === "page" && e.locked === true}
              data-binder={e.kind === "binder" || undefined}
              aria-selected={
                e.kind === "page" ? e.id === shown : e.kind === "binder" ? e.id === binder : e.id === reference
              }
              onClick={() => {
                if (e.kind === "binder") openBinder.run(e.id)
                else if (e.kind === "page") openPage.run(e.id)
                else openReference.run({ reference: e.id })
              }}
              onContextMenu={ev => {
                if (e.kind === "page") openMenu(ev, { page: e.id })
                else if (e.kind === "binder") openBinderMenu(ev, { binder: e.id })
                else openReferenceMenu(ev, { reference: e.id })
              }}
              {...tabDrag.handlers(e.id)}
            >
              <span className={styles.typeIcon} aria-hidden="true">
                {e.kind === "reference" ? <ReferenceIcon icon={icon} /> : icon}
              </span>
              <EmojiText text={look?.title ?? t("No Data")} />
            </button>
            {e.kind === "page" && e.locked && (
              <span className={styles.lock} role="img" aria-label={t("Locked")}>
                <LockIcon />
              </span>
            )}
          </span>
        )
      })}
      {tabDrag.bar !== null && <div className={styles.dropBar} style={{ left: tabDrag.bar }} />}
      {drag && grabbed && (
        <DragGhost x={drag.x} y={drag.y} grab={drag.grab}>
          <EmojiText text={shownOf(grabbed, { pages, folders })?.title ?? ""} />
        </DragGhost>
      )}
      <AddPageMenu first={firstType === NO_PAGE_TYPE ? null : firstType} />
    </div>
  )
}
