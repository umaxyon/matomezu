// ステージの左に縦に並べるページ一覧（ウィジェット page-list。スロット stage-side）: バインダ（スライド）を開いている間だけ出し、開いているバインダのページを並べる
// （ブックの中のバインダも、ブックの外のバインダも）。
// ページごとに、ページの番号とサムネイルを並べる。サムネイルは、ページのタイプのプレゼンテーションの印刷区画 1 つのビュー（printSheet）で描き、一覧の幅に合わせて縮める
// （ステージの拡大縮小には従わない）。押したページをそのステージで開く（コマンド page-open）。開いているページは枠と太字の番号で示し、はみ出ていれば見える位置まで一覧を縦に送る。
// ドラッグで並べ替える（useTabDrag の縦。アクション page-move）。ページの右クリックでメニュー（page-list-context。ここに追加・複製・削除）。
// 一覧の下の＋は、最後にページを足す（コマンド page-add-after。空のバインダなら、そのバインダに足して開く）。ロック中のページには鍵の印を付ける。
// ブックの外のバインダのページも並べる（並べ替え・メニューの行・＋は、行えるかの問いとコマンドの when が決める）。
// バインダを指す参照エントリを開いている間は、指すバインダのページを見るだけで並べる（押すとそのページを見せる。コマンド reference-open。並べ替え・メニュー・＋は無い）

import { useLayoutEffect, useRef, useState } from "react"
import { useShallow } from "zustand/react/shallow"
import type { Size } from "../../../core/geom"
import type { Page } from "../../../core/schema/book"
import { NO_PAGE, NO_REFERENCE, NOTHING_OPENED, type OpenedReference, openedReference } from "../../../core/stage"
import { useCommand } from "../../../ui/commands"
import { useContextMenu } from "../../../ui/context-menu"
import { useMessages } from "../../../ui/i18n"
import { PageScope, useStageHere } from "../../../ui/scope"
import { useCatalog, useMatomezuState } from "../../../ui/store-context"
import { useAllowed } from "../../../ui/view-hooks"
import { isQuestionType } from "../answer-sheet"
import { usePageLookStyle } from "../book-look/use-page-look-style"
import { kit } from "../kit"
import { LockIcon } from "../lock/LockIcon"
import { PAGE_ADD_AFTER, PAGE_OPEN, REFERENCE_OPEN } from "../pages"
import { openedBinderIn } from "../pages/opened-binder"
import { PAGE_ADD } from "../pages/page-add"
import { useAddPage } from "../pages/useAddPage"
import { pageArea } from "../place/grow"
import { NOT_MEASURED } from "../print-preview/measures-state"
import { Printing } from "../print-preview/printing"
import { SheetLayers } from "../print-preview/SheetLayers"
import { useResize } from "../utils/useResize"
import { PAGE_LIST_CONTEXT } from "."
import styles from "./PageList.module.css"
import { useTabDrag } from "./useTabDrag"

// 並びの中の選ばれたページがはみ出していたら、はみ出した分だけ並びを縦に送る。
// scrollIntoView は上の要素のスクロールまで動かすので使わない
function revealPage(el: HTMLElement | null): void {
  const item = el?.querySelector<HTMLElement>('[data-page][data-selected="true"]')
  if (!el || !item) return
  const box = el.getBoundingClientRect()
  const row = item.getBoundingClientRect()
  if (row.top < box.top) el.scrollTop -= box.top - row.top
  else if (row.bottom > box.bottom) el.scrollTop += Math.min(row.bottom - box.bottom, row.top - box.top)
}

// ページ 1 枚のサムネイル
// ステージの外で描くので、中の物には窓に無い id を渡す（ステージの選択などが中に写らない）
function Thumbnail({ outermost, page }: { outermost: string; page: Page }) {
  const catalog = useCatalog().core
  const [width, setWidth] = useState(0)
  const size = pageArea(catalog, page).size
  const scale = width / size.w
  return (
    <PageScope outermost={outermost} page={page.id} zoom={scale || 1}>
      <ThumbnailFrame page={page} size={size} scale={scale} onWidth={setWidth} />
    </PageScope>
  )
}

// 紙の大きさ（無ければ 16:9）のままのビューを、一覧の幅に合わせて縮める
function ThumbnailFrame({
  page,
  size,
  scale,
  onWidth,
}: {
  page: Page
  size: Size
  scale: number
  onWidth(w: number): void
}) {
  const look = usePageLookStyle()
  const frame = useRef<HTMLDivElement | null>(null)
  useResize(frame, size => onWidth(size.w))
  return (
    <div ref={frame} className={styles.thumb} style={{ ...look, aspectRatio: `${size.w} / ${size.h}` }}>
      {scale > 0 && (
        <div className={styles.scaled} style={{ width: size.w, height: size.h, transform: `scale(${scale})` }}>
          <Printing>
            <SheetLayers page={page} column={0} row={0} paper={size} background measured={NOT_MEASURED} />
          </Printing>
        </div>
      )}
    </div>
  )
}

export function PageList() {
  const opened = useStageHere(st => st?.opened ?? NOTHING_OPENED)
  const ref = openedReference(opened)
  return ref === NO_REFERENCE ? <LineupPageList /> : <ReferencedPageList opened={ref} />
}

// 参照エントリが指すバインダのページ（見るだけ。指す先がページか、見えなければ出さない）
function ReferencedPageList({ opened }: { opened: OpenedReference }) {
  const openReference = useCommand(REFERENCE_OPEN.id)
  const catalog = useCatalog().core
  const t = useMessages(kit)
  const list = useRef<HTMLElement | null>(null)
  const found = useMatomezuState(
    useShallow(s => {
      const bound = openedBinderIn(s, opened)
      if (!bound || bound.kind !== "reference" || isQuestionType(catalog, bound.pageType))
        return { outermost: null, lineup: null, shown: null }
      return { outermost: bound.outermost, lineup: bound.lineup, shown: bound.current }
    }),
  )
  const rows = useMatomezuState(s => s.pages)
  const { outermost, lineup, shown } = found
  const pages = lineup ? lineup.flatMap(p => rows[p.id] ?? []) : []
  useLayoutEffect(() => {
    if (shown) revealPage(list.current)
  }, [shown])
  if (outermost === null || !openReference.enabled) return null
  return (
    <nav className={styles.list} aria-label={t("Page list")} ref={list} data-page-list>
      {pages.map((p, i) => (
        <div key={p.id} className={styles.item} data-selected={p.id === shown} data-page={p.id}>
          <span className={styles.number}>{i + 1}</span>
          <button
            type="button"
            className={styles.page}
            aria-label={p.title}
            aria-current={p.id === shown ? "page" : undefined}
            onClick={() => openReference.run({ reference: opened.reference, chosen: p.id })}
          >
            <Thumbnail outermost={outermost} page={p} />
          </button>
        </div>
      ))}
    </nav>
  )
}

// 開いているブック（かブックの外のバインダ）のバインダのページ
function LineupPageList() {
  const catalog = useCatalog().core
  const opened = useStageHere(st => st?.opened ?? NOTHING_OPENED)
  const openPage = useCommand(PAGE_OPEN.id)
  const addAfter = useCommand(PAGE_ADD_AFTER.id)
  const addInto = useAddPage()
  const adds = useAllowed(PAGE_ADD.id).ok
  const openMenu = useContextMenu(PAGE_LIST_CONTEXT)
  const t = useMessages(kit)
  const list = useRef<HTMLDivElement | null>(null)
  const bound = useMatomezuState(
    useShallow(s => {
      const found = openedBinderIn(s, opened)
      if (!found || found.kind !== "binder") return { outermost: null, binder: null, pages: null, shown: NO_PAGE }
      return { outermost: found.outermost, binder: found.binder, pages: found.pages, shown: found.current }
    }),
  )
  const pages = bound.pages ?? []
  const shown = bound.shown
  const drag = useTabDrag(
    list,
    pages.map(p => p.id),
    "y",
  )
  useLayoutEffect(() => {
    if (shown !== NO_PAGE) revealPage(list.current)
  }, [shown])
  // クエスチョンは、そのビューが何問目かと戻る・次へを持つので、ページ一覧を出さない
  if (
    bound.outermost === null ||
    bound.binder === null ||
    !openPage.enabled ||
    isQuestionType(catalog, bound.binder.pageType)
  )
    return null
  const { outermost, binder } = bound
  const last = pages.at(-1)
  return (
    <nav className={styles.list} aria-label={t("Page list")} ref={list} data-page-list>
      {pages.map((p, i) => (
        <div
          key={p.id}
          className={styles.item}
          ref={drag.slot(p.id)}
          data-selected={p.id === shown}
          data-carried={drag.drag?.id === p.id}
          data-page={p.id}
        >
          <span className={styles.number}>{i + 1}</span>
          {p.locked && (
            <span className={styles.lock} role="img" aria-label={t("Locked")}>
              <LockIcon />
            </span>
          )}
          <button
            type="button"
            className={styles.page}
            aria-label={p.title}
            aria-current={p.id === shown ? "page" : undefined}
            onClick={() => {
              openPage.run(p.id)
            }}
            onContextMenu={e => openMenu(e, { page: p.id })}
            {...drag.handlers(p.id)}
          >
            <Thumbnail outermost={outermost} page={p} />
          </button>
        </div>
      ))}
      {drag.bar !== null && <div className={styles.dropBar} style={{ top: drag.bar }} />}
      {(last ? addAfter.shown : adds) && (
        <button
          type="button"
          className={styles.add}
          aria-label={t("Add page")}
          onClick={() =>
            last ? addAfter.run({ page: last.id }) : addInto({ type: binder.pageType, into: { binder: binder.id } })
          }
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M8 3v10M3 8h10" />
          </svg>
        </button>
      )}
    </nav>
  )
}
