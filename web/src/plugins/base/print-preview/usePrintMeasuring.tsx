// 印刷プレビューで測るだけのビュー（printMeasure）を持つページを測って、印刷区画を並べ（entry-sheets.ts）、印刷できるかをステージの状態に置くフック。
// 並べた広さはステージに知らせる（測っている途中と、並べる物が無い間は知らせない）

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { pagesOf } from "../../../core/book"
import { pageType } from "../../../core/core-catalog"
import { useCatalog, useStoreActions, useUiCatalog } from "../../../ui/store-context"
import { paperSize } from "../place/grow"
import { entrySheets } from "./entry-sheets"
import { useMeasures, useReportMeasure, useSetPrintReady } from "./measures"
import type { PrintMeasured } from "./measures-state"
import type { PreviewedEntry } from "./previewed"

// 印刷区画を並べる物 previewed（刷る物）を測って並べる。測る物は、測るだけのビューの入れ物 measureBox に描く
export function usePrintMeasuring(id: string, previewed: PreviewedEntry | null) {
  const catalog = useCatalog().core
  const views = useUiCatalog().presentationViews
  const { setPreviewArea } = useStoreActions()
  // 測るだけのビューが投げて止まったページ（測らないページとして、測る前の大きさで印刷区画を並べる）
  const [stoppedMeasures, setStoppedMeasures] = useState<ReadonlySet<string>>(new Set())
  // 測るプレゼンテーションのページの、測った結果（ページの id → 結果。base が持つステージごとのプラグイン状態。measures.tsx）
  const entryId = previewed?.id
  const measures = useMeasures(entryId)
  const report = useReportMeasure(entryId)
  // ページごとの、知らせを受ける関数（同じ物を渡し続け、紙をずらしても測るだけのビューを描き直させない。ステージエントリが替われば作り直す）
  // biome-ignore lint/correctness/useExhaustiveDependencies: 知らせる先（ステージエントリ）が替わったら表を空にする
  const reporters = useMemo(() => new Map<string, (m: PrintMeasured) => void>(), [report])
  // 測るだけのビューの入れ物。描かれていない間（刷るときは画面ごと隠れる）に届いた知らせは、0 を測っているので受けない
  const measureBox = useRef<HTMLDivElement>(null)
  const reporterOf = (page: string) => {
    const was = reporters.get(page)
    if (was) return was
    const made = (m: PrintMeasured) => {
      if (measureBox.current?.getClientRects().length === 0) return
      report(page, m)
    }
    reporters.set(page, made)
    return made
  }
  const pages = useMemo(() => (previewed ? pagesOf(previewed) : []), [previewed])
  // 測るページ（タイプのプレゼンテーションが測るビューを持ち、紙のあるページ）と、その紙の大きさと測るビュー
  const measuring = useMemo(
    () =>
      pages.flatMap(p => {
        const presentation = pageType(catalog, p.type).presentation
        const Measure = views.get(presentation)?.printMeasure
        const paper = paperSize(catalog, p)
        return Measure && !stoppedMeasures.has(p.id) ? [{ page: p, paper, Measure, presentation }] : []
      }),
    [views, pages, catalog, stoppedMeasures],
  )
  const measured = useMemo(
    () => new Map(measuring.map(({ page }) => [page.id, measures[page.id]?.rows ?? ("pending" as const)])),
    [measuring, measures],
  )
  const layout = useMemo(
    () => (previewed ? entrySheets(catalog, previewed, measured) : null),
    [catalog, previewed, measured],
  )
  // 並べた広さを知らせる（測っている途中と、並べる物が無い間は知らせない。途中の広さで、初めの幅に合わせるのを済ませないように）
  const pending = [...measured.values()].includes("pending")
  useEffect(() => {
    if (layout && !pending && layout.sheets.length > 0) setPreviewArea(id, layout.size)
  }, [layout, pending, id, setPreviewArea])
  // 刷れるか（測り終え、並べる印刷区画が 1 つ以上ある。印刷のコマンドが読む）
  // 印刷区画の中で読み込みを待っている物（print-hold.tsx）も、無くなるまで刷れない。表は描いたすぐあとに埋まるので、刷れるかを置くときに読む
  const waiting = useMemo(() => new Set<string>(), [])
  const [holds, setHolds] = useState(0)
  const onHoldsChange = useCallback(() => setHolds(waiting.size), [waiting])
  const ready = !!layout && !pending && layout.sheets.length > 0
  const setPrintReady = useSetPrintReady()
  // biome-ignore lint/correctness/useExhaustiveDependencies: holds は、待っている物の表が変わったら置き直すための物
  useEffect(() => setPrintReady(ready && waiting.size === 0), [ready, holds, waiting, setPrintReady])
  return {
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
  }
}
