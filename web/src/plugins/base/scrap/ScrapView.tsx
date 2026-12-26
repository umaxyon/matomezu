// スクラップの中を描く部品: スクラップ（scrap.ts。指すページの id・見る範囲・倍率）を、置いたときの大きさ（scrapSize）の枠に描く。ページを、そのページのブックの見た目で、見るだけに描く
// （ステージの外で、見るだけに描くページ。ui/scope.tsx）。指す先のページが無ければ No Data、スクラップをたどって同じページに戻ったら輪の印を描く（どちらも灰色の枠）。
// 指す先のページを開いていなければ、描いている間はその中身を持ち（holdContents）、届くまでは何も書かない灰色の枠を描く。
// 範囲は可変ページの中身の位置で持つ（中身を右・下へずらしたら、ずらした分だけ先を描く）
import {
  type ComponentType,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react"
import { useShallow } from "zustand/react/shallow"
import { pageType } from "../../../core/core-catalog"
import { problem } from "../../../core/errors"
import type { Size } from "../../../core/geom"
import { openablePage, openablePageMeta } from "../../../core/library"
import type { ItemPage } from "../../../core/placed"
import type { Page } from "../../../core/schema/book"
import { useMessages } from "../../../ui/i18n"
import type { PresentationViewDef, UiCatalogCheckDef } from "../../../ui/plugin"
import { OnStopped, PluginViewBoundary } from "../../../ui/plugin-view-boundary"
import { PageScope } from "../../../ui/scope"
import { useCatalog, useMatomezuState, useUiCatalog } from "../../../ui/store-context"
import { useActions } from "../../../ui/view-hooks"
import { usePageLookStyle } from "../book-look/use-page-look-style"
import { kit } from "../kit"
import { paperSize } from "../place/grow"
import { NOT_MEASURED, type PrintMeasured } from "../print-preview/measures-state"
import { Printing } from "../print-preview/printing"
import { SheetLayers } from "../print-preview/SheetLayers"
import styles from "./ScrapView.module.css"
import { areaOnPage, type Scrap, scrapSize, scrapSpaceOf } from "./scrap"

// 描いている途中のスクラップがたどったページの id。同じページに戻ったら輪
const TracedContext = createContext<readonly string[]>([])

export interface ScrapViewProps {
  scrap: Scrap
  zoom?: number // 枠を描く所の倍率（ステージの倍率など。中の物が画面の上で一定に描く線などに使う。無ければ 1）
}

type ScrapState = "shown" | "none" | "loop" | "waiting"

export function ScrapView({ scrap, zoom = 1 }: ScrapViewProps) {
  const { page: pageId, area, scale } = scrap
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const traced = useContext(TracedContext)
  // ページの見た目と設定は、今そのページを持っているステージエントリから引く
  const found = useMatomezuState(
    useShallow(s => {
      const at = openablePage(s, pageId)
      return { outermost: at?.outermost.id ?? null, page: at?.page ?? null }
    }),
  )
  const { outermost, page } = found
  // 指す先のページを入れているステージエントリ（ページメタから引く。中身を持っていなくても分かる）
  const entry = useMatomezuState(s => openablePageMeta(s, pageId)?.outermost.id ?? null)
  const { holdContents } = useActions()
  useEffect(() => (entry ? holdContents([entry]) : undefined), [entry, holdContents])
  const state: ScrapState =
    !outermost || !page ? (entry ? "waiting" : "none") : traced.includes(pageId) ? "loop" : "shown"
  const placed = scrapSize(scrap)
  const frame = { width: placed.w, height: placed.h }
  const space = outermost && page ? scrapSpaceOf(catalog, page) : undefined
  const size = space?.size
  const paper = page ? paperSize(catalog, page) : null
  const inner = useMemo(() => [...traced, pageId], [traced, pageId])
  if (state !== "shown" || !outermost || !page || !size || !paper)
    return (
      <div className={`${styles.frame} ${styles.empty}`} data-scrap={state === "shown" ? "none" : state} style={frame}>
        {state === "loop" ? <LoopMark /> : state === "waiting" ? null : t("No Data")}
      </div>
    )
  const at = areaOnPage(area, space?.shift ?? { x: 0, y: 0 })
  return (
    <div className={styles.frame} data-scrap="shown" style={frame}>
      <TracedContext.Provider value={inner}>
        <PageScope outermost={outermost} page={page.id} zoom={zoom * scale}>
          <div className={styles.moved} style={{ transform: `scale(${scale}) translate(${-at.x}px, ${-at.y}px)` }}>
            <ScrapSheet page={page} size={size} />
          </div>
        </PageScope>
      </TracedContext.Provider>
    </div>
  )
}

declare module "../../../core/catalog" {
  interface PresentationViewExtras {
    // スクラップの範囲の座標（左上が 0, 0）で中身を描くビュー。描くまで広さが分からなければ（文書の高さなど）、描いた広さを onSize で知らせる
    // （知らせなければ、切り抜く広さ（scrapSpaceOf）いっぱいに描く）
    scrapView?: ComponentType<{ page: Page; onSize?(size: Size): void }>
  }
}

// プレゼンテーションのビュー view がページを絵に描けるか（スクラップのビューか印刷区画のビューを持つ。描けるなら、紙の効かないプレゼンテーションでも紙の広さで描く）
export const drawsPage = (view: PresentationViewDef | undefined): boolean =>
  !!view && (!!view.scrapView || !!view.printSheet)

// 紙を置かないプレゼンテーション（paper: false）は、ページを絵に描かないときだけ、そのときは必ず drawn: false を書く（見た目の台帳アセンブルのときの確かめ）
export const DRAWN_VIEW_CHECK: UiCatalogCheckDef = (plugins, ui) =>
  plugins
    .flatMap(p => p.presentations ?? [])
    .filter(p => p.paper === false)
    .flatMap(p => {
      const draws = drawsPage(ui.presentationViews.get(p.id))
      if (p.drawn === false && draws) return [problem("E163", { id: p.id })]
      if (p.drawn !== false && !draws) return [problem("E164", { id: p.id })]
      return []
    })

// スクラップを切り抜く広さ size の中身: プレゼンテーションのビューの定義に scrapView があればそれ、無ければ印刷区画のビュー（DrawnSheet）で描く。
// onSize は、描いた広さ（scrapView が知らせた広さか size。DrawnSheet は測ってから描くプレゼンテーションの広さ）。描いた広さの枠に描く
export function ScrapSheet({ page, size, onSize }: { page: Page; size: Size; onSize?: (size: Size) => void }) {
  const catalog = useCatalog().core
  const ui = useUiCatalog()
  const presentation = pageType(catalog, page.type).presentation
  const View = ui.presentationViews.get(presentation)?.scrapView
  const plugin = ui.presentationOwners.get(presentation) ?? presentation
  const look = usePageLookStyle()
  // scrapView が知らせた広さは、知らせたページの物だけ使う
  const [told, setTold] = useState<{ page: string; size: Size } | null>(null)
  const report = useCallback(
    (s: Size) =>
      setTold(was =>
        was && was.page === page.id && was.size.w === s.w && was.size.h === s.h ? was : { page: page.id, size: s },
      ),
    [page.id],
  )
  const drawn = told?.page === page.id ? told.size : size
  useLayoutEffect(() => {
    if (View) onSize?.({ w: drawn.w, h: drawn.h })
  }, [View, drawn.w, drawn.h, onSize])
  if (!View) return <DrawnSheet page={page} size={size} onSize={onSize} />
  return (
    <div className={styles.space} style={{ ...look, width: drawn.w, height: drawn.h }}>
      <Printing>
        <PluginViewBoundary origin={{ plugin, kind: kit.name("scrap-view"), id: presentation }}>
          <View page={page} onSize={report} />
        </PluginViewBoundary>
      </Printing>
    </div>
  )
}

// ステージの外で、見るだけに描くページ stage の中身: そのブックの見た目で、印刷区画 1 つのビュー（sheet-layers）を描く。
// 紙のプレゼンテーションなどは、ページの広さ size を 1 つの印刷区画として描く。描く前に測るプレゼンテーション（printMeasure。マークダウンなど）は、見えない所で測ってから、
// 測った数の印刷区画を紙の大きさで縦に並べる（広さは紙の幅 × 印刷区画の数の高さ。onSize で知らせる）。
// 測るビューが投げたら、測らないプレゼンテーションと同じに、ページの広さ size を 1 つの印刷区画として描く
export function DrawnSheet({
  page,
  size,
  onSize,
  children,
}: {
  page: Page
  size: Size
  onSize?: (size: Size) => void
  children?: ReactNode
}) {
  const catalog = useCatalog().core
  const ui = useUiCatalog()
  const presentation = pageType(catalog, page.type).presentation
  // 測るビューが投げて止まったページ。印刷プレビューと同じに、測らないページとして描く
  const [stoppedPage, setStoppedPage] = useState<string | null>(null)
  const stop = useCallback(() => setStoppedPage(page.id), [page.id])
  const Measure = stoppedPage === page.id ? undefined : ui.presentationViews.get(presentation)?.printMeasure
  const paper = paperSize(catalog, page as ItemPage)
  const look = usePageLookStyle()
  // 測った結果は、測ったページの物だけ使う（ほかのページに替わったら、測り直すまで描かない。替わる前のページの測った値は、プレゼンテーションが違えば形も違う）
  const [held, setHeld] = useState<{ page: string; measured: PrintMeasured } | null>(null)
  const measured = held?.page === page.id ? held.measured : null
  const report = useCallback(
    (m: PrintMeasured) =>
      setHeld(was =>
        was &&
        was.page === page.id &&
        was.measured.rows === m.rows &&
        JSON.stringify(was.measured.data) === JSON.stringify(m.data)
          ? was
          : { page: page.id, measured: m },
      ),
    [page.id],
  )
  const shown = Measure && paper ? (measured ? { w: paper.w, h: paper.h * measured.rows } : null) : size
  const w = shown?.w
  const h = shown?.h
  useLayoutEffect(() => {
    if (w !== undefined && h !== undefined) onSize?.({ w, h })
  }, [w, h, onSize])
  return (
    <div className={styles.sheet} style={{ ...look, width: shown?.w ?? size.w, height: shown?.h ?? size.h }}>
      {Measure && paper && (
        <div className={styles.measure} aria-hidden="true">
          <Printing>
            <PluginViewBoundary
              key={page.id}
              origin={{
                plugin: ui.presentationOwners.get(presentation) ?? presentation,
                kind: kit.name("print-measure"),
                id: presentation,
              }}
              fallback={<OnStopped run={stop} />}
            >
              <Measure page={page} paper={paper} report={report} />
            </PluginViewBoundary>
          </Printing>
        </div>
      )}
      <Printing>
        {Measure && paper ? (
          measured &&
          Array.from({ length: measured.rows }, (_, row) => (
            <SheetLayers
              // biome-ignore lint/suspicious/noArrayIndexKey: 印刷区画は上からの順で、並べ替えない
              key={row}
              page={page}
              column={0}
              row={row}
              paper={paper}
              background
              measured={measured.data}
            />
          ))
        ) : (
          <SheetLayers page={page} column={0} row={0} paper={size} background measured={NOT_MEASURED} />
        )}
      </Printing>
      {children}
    </div>
  )
}

// 輪の印（たどると同じページに戻るスクラップ）
function LoopMark() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path d="M20 12a8 8 0 1 1-2.6-5.9M20 4v4h-4" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  )
}
