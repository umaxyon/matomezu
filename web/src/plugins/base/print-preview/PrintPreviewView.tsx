// 印刷プレビューのビュー: ステージで開いたステージエントリ（previewed.ts）の全ページの印刷区画を、並べ方（entry-sheets.ts）のとおりに紙の面で描き、
// 中身はページのタイプの印刷区画 1 つのビュー（printSheet）で描く（無ければ白紙。設定で、ブック名（バインダ名）・ページ名と印刷区画の番号を重ねる。SheetFrame）。何も載っていない印刷区画とページは並べず、
// 並べる物が 1 つも無ければ、表示領域の真ん中に印刷できるものが無いと知らせる。
// 並べた広さはステージに知らせ（初めは幅に合わせる。usePrintMeasuring・usePreviewFit）、ずらす量と倍率は編集と同じくステージが持つ。
// 見るだけで、アンカーもスタンドも置かず、右クリックのメニューも出さない。印刷区画をダブルクリックすると、そのページの編集に戻る。
// 測って並べて刷れるかを置くのは usePrintMeasuring、右サイドパネルとの付き合いと幅に合わせるのは usePreviewFit。
// 右サイドパネルに出している間、刷れるなら、刷る物（PrintOutput）を置いておく

import { type CSSProperties, useEffect, useRef } from "react"
import { NO_STAGE } from "../../../core/stage"
import { paperOrigin } from "../../../core/viewport"
import { useMessages } from "../../../ui/i18n"
import { OnStopped, PluginViewBoundary } from "../../../ui/plugin-view-boundary"
import { PageScope, useStageId } from "../../../ui/scope"
import { useCatalog, useStoreActions, useUiCatalog } from "../../../ui/store-context"
import { useStage, useStagePan } from "../../../ui/view-hooks"
import { settingValue } from "../book-settings"
import { kit } from "../kit"
import { PrintHolds } from "../utils/print-hold"
import { useZoomMotion } from "../utils/useZoomMotion"
import { NOT_MEASURED } from "./measures-state"
import { PrintOutput } from "./PrintOutput"
import styles from "./PrintPreviewView.module.css"
import { sheetLabels } from "./print-pages"
import { Printing } from "./printing"
import { SheetFrame } from "./SheetFrame"
import {
  PRINT_PREVIEW_BACKGROUND,
  PRINT_PREVIEW_BOOK_NAME,
  PRINT_PREVIEW_PAGE_NAME,
  PRINT_PREVIEW_SHEET_NUMBERS,
} from "./settings"
import { usePreviewed, usePrinted } from "./usePreviewed"
import { usePreviewFit } from "./usePreviewFit"
import { usePrintMeasuring } from "./usePrintMeasuring"

// 描いている場所のステージがあるときだけ描く（無ければ何も描かない）
export function PrintPreviewView() {
  const id = useStageId()
  return id === NO_STAGE ? null : <PrintPreviewBody id={id} />
}

function PrintPreviewBody({ id }: { id: string }) {
  const stage = useStage() // パンの量を読まない（ずらす量は useStagePan だけが読む）
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const ui = useUiCatalog()
  const shownEntry = usePreviewed()
  // 刷る物（参照エントリは指す先の物に置き換えた物）。ページを持つステージエントリは、置き換えたページなら指す先の物
  const { printed: previewed, referred } = usePrinted(shownEntry)
  const entryOf = (page: string) => referred.get(page)?.outermost ?? previewed?.id ?? ""
  const pan = useStagePan()
  const { openPage, openReference } = useStoreActions()
  // 測って並べる（measures は、測るプレゼンテーションのページの、測った結果。ページの id → 結果）
  const {
    pages,
    measuring,
    measures,
    pending,
    layout,
    reporterOf,
    measureBox,
    setStoppedMeasures,
    waiting,
    onHoldsChange,
    ready,
  } = usePrintMeasuring(id, previewed)
  const zoom = stage === NO_STAGE ? 1 : stage.zoom
  const motion = useZoomMotion(zoom, "")
  const { shown, opened } = usePreviewFit(id, stage, shownEntry)
  // ダブルクリックは、ずらすドラッグでステージがポインタをつかむので、ステージで受けて押した所の印刷区画を探す
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current?.closest("[data-stage]")
    if (!el) return
    const onDoubleClick = (e: Event) => {
      const { clientX, clientY } = e as MouseEvent
      const hit = document
        .elementsFromPoint(clientX, clientY)
        .find(x => x instanceof HTMLElement && x.dataset.sheetPage)
      const sheetPage = hit instanceof HTMLElement ? hit.dataset.sheetPage : undefined
      if (!sheetPage) return
      // 参照エントリの指す先のページは、その参照エントリを開いて見せる
      const ref = referred.get(sheetPage)
      if (ref) openReference(id, ref.reference, sheetPage)
      else openPage(id, sheetPage)
    }
    el.addEventListener("dblclick", onDoubleClick)
    return () => el.removeEventListener("dblclick", onDoubleClick)
  }, [id, openPage, openReference, referred])
  if (!layout || pan === NO_STAGE || !previewed) return null
  const pageOf = (pageId: string) => pages.find(p => p.id === pageId)
  const background = settingValue(catalog, previewed.holder, PRINT_PREVIEW_BACKGROUND) !== "never"
  // ブック名（バインダ名）・ページ名と印刷区画の番号（設定で入れるときだけ。番号は並べた印刷区画全体の通し）
  const shows = {
    sheetNumbers: settingValue(catalog, previewed.holder, PRINT_PREVIEW_SHEET_NUMBERS) === "shown",
    bookName: settingValue(catalog, previewed.holder, PRINT_PREVIEW_BOOK_NAME) === "shown",
    pageName: settingValue(catalog, previewed.holder, PRINT_PREVIEW_PAGE_NAME) === "shown",
  }
  const labelsOf = (s: { index: number; page: string }) =>
    sheetLabels(s.index, layout.sheets.length, shows, {
      book: previewed.name,
      page: pageOf(s.page)?.title ?? "",
    })
  const origin = paperOrigin(pan)
  // 測るだけのビュー（見えない所に、倍率をかけずに描く）
  const measuringViews = measuring.length > 0 && (
    <div ref={measureBox} className={styles.measure} aria-hidden="true">
      <Printing>
        {measuring.map(({ page: p, paper, Measure, presentation }) => (
          // 測るページを、ステージの外で見るだけに描くページとして描く
          <PageScope key={p.id} outermost={entryOf(p.id)} page={p.id} zoom={1}>
            <PluginViewBoundary
              origin={{
                plugin: ui.presentationOwners.get(presentation) ?? presentation,
                kind: kit.name("print-measure"),
                id: presentation,
              }}
              fallback={
                <OnStopped run={() => setStoppedMeasures(was => (was.has(p.id) ? was : new Set([...was, p.id])))} />
              }
            >
              <Measure page={p} paper={paper} report={reporterOf(p.id)} />
            </PluginViewBoundary>
          </PageScope>
        ))}
      </Printing>
    </div>
  )
  if (layout.sheets.length === 0)
    return (
      <>
        {measuringViews}
        {!pending && <p className={styles.nothing}>{t("Nothing to print")}</p>}
      </>
    )
  return (
    <>
      {measuringViews}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: 右クリックのメニューを出さないだけ（印刷プレビューにメニューは無い） */}
      <div
        ref={ref}
        data-print-preview={layout.sheets.length}
        onContextMenu={e => e.preventDefault()}
        style={
          {
            position: "absolute",
            left: 0,
            top: 0,
            transformOrigin: "0 0",
            width: layout.size.w,
            height: layout.size.h,
            transform: `translate(${origin.x}px, ${origin.y}px) scale(${zoom})`,
            transition: motion,
          } as CSSProperties
        }
      >
        <PrintHolds waiting={waiting} onChange={onHoldsChange}>
          {layout.sheets.map(s => (
            <div
              key={keyOf(s)}
              className={styles.sheet}
              style={{ left: s.x, top: s.y, width: s.w, height: s.h }}
              data-sheet={s.index}
              data-sheet-page={s.page}
            >
              <SheetFrame
                zoom={zoom}
                entry={entryOf(s.page)}
                page={pageOf(s.page)}
                sheet={s}
                background={background}
                measured={measures[s.page]?.data ?? NOT_MEASURED}
                labels={labelsOf(s)}
              />
            </div>
          ))}
        </PrintHolds>
      </div>
      {shown && ready && waiting.size === 0 && opened && (
        <PrintOutput
          background={background}
          sheets={layout.sheets.map(s => ({
            ...s,
            key: keyOf(s),
            page: pageOf(s.page),
            entry: entryOf(s.page),
            measured: measures[s.page]?.data ?? NOT_MEASURED,
            labels: labelsOf(s),
          }))}
        />
      )}
    </>
  )
}

const keyOf = (s: { page: string; column: number; row: number }) => `${s.page}:${s.column}:${s.row}`
