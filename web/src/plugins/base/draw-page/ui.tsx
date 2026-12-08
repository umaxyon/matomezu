// ウィジェット draw-page（裏窓の UI マッピング（drawPageLayout）が根に置く）: 裏窓で、名指されたページを印刷と同じ見た目で描く
// （スクラップと同じ描き方。背景は入り、付箋・マーク・選択は入らない）。範囲が無ければページ全体を窓に収まるよう縮め、あればその所だけを倍率で描く。
// 測ってから描くプレゼンテーションは測り終えてから、画像などの読み込みを待つ物は読み込み終えてから、描いた矩形を 1 度だけ知らせる
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useShallow } from "zustand/react/shallow"
import { pageType } from "../../../core/core-catalog"
import type { Size } from "../../../core/geom"
import { openablePage } from "../../../core/library"
import { defineWidget } from "../../../ui/layout"
import { PageScope } from "../../../ui/scope"
import { useCatalog, useMatomezuState, useUiCatalog } from "../../../ui/store-context"
import { kit } from "../kit"
import { PrintHolds } from "../print-preview/print-hold"
import { SHEET_LAYERS } from "../print-preview/slots"
import { ScrapSheet } from "../scrap/ScrapView"
import { scrapSpaceOf } from "../scrap/scrap"
import { useDrawRequest } from "./hooks"

const ID = kit.name("draw-page")

function DrawPageView() {
  const request = useDrawRequest(ID)
  const catalog = useCatalog().core
  const views = useUiCatalog().presentationViews
  const found = useMatomezuState(
    useShallow(s => {
      const at = openablePage(s, request.page)
      return { outermost: at?.outermost.id ?? null, page: at?.page ?? null }
    }),
  )
  const { outermost, page } = found
  const presentation = page ? pageType(catalog, page.type).presentation : undefined
  const view = presentation ? views.get(presentation) : undefined
  const drawable = !!view && (!!view.scrapView || !!view.printSheet)
  const space = page && drawable ? scrapSpaceOf(catalog, page) : undefined
  // 測ってから描くプレゼンテーションは、描いてみて分かった広さ（測る前は分からない）
  const measures = !!view?.printMeasure && !view.scrapView
  const [measured, setMeasured] = useState<Size | null>(null)
  const size = measures ? measured : (space?.size ?? null)
  const waiting = useMemo(() => new Set<string>(), [])
  // 読み込みを待っている物（print-hold.tsx）の数。表は描いたすぐあとに埋まるので、知らせるかは知らせる所（useEffect）で表を読んで決める
  const [holds, setHolds] = useState(0)
  const changed = useCallback(() => setHolds(waiting.size), [waiting])
  const told = useRef(false)
  const { done } = request
  const tell = useCallback(
    (result: Parameters<typeof done>[0]) => {
      if (told.current) return
      told.current = true
      done(result)
    },
    [done],
  )
  const fit = size && !request.area ? Math.min(1, request.width / size.w, request.height / size.h) : request.scale
  const area = request.area
  const shown = area
    ? { w: area.w * request.scale, h: area.h * request.scale }
    : size
      ? // 撮った絵は画素の単位で切り抜くので、端数を落とす（端の画素に紙の外が混ざらない）
        { w: Math.floor(size.w * fit), h: Math.floor(size.h * fit) }
      : null
  const shownW = shown?.w
  const shownH = shown?.h
  // biome-ignore lint/correctness/useExhaustiveDependencies: holds は、待っている物の表が変わったら確かめ直すための物
  useEffect(() => {
    if (!page) return tell({ error: "no-page" })
    if (!drawable) return tell({ error: "cannot-draw" })
    if (shownW === undefined || shownH === undefined || waiting.size > 0) return
    tell({ x: 0, y: 0, w: shownW, h: shownH })
  }, [page, drawable, shownW, shownH, holds, waiting, tell])
  if (!outermost || !page || !space) return null
  const moved = area ? `scale(${request.scale}) translate(${-area.x}px, ${-area.y}px)` : `scale(${fit})`
  return (
    <div style={{ position: "absolute", left: 0, top: 0, overflow: "hidden", width: shown?.w, height: shown?.h }}>
      <PageScope outermost={outermost} page={page.id} zoom={area ? request.scale : fit}>
        <div style={{ transform: moved, transformOrigin: "0 0" }}>
          <PrintHolds waiting={waiting} onChange={changed}>
            <ScrapSheet page={page} size={space.size} {...(measures ? { onSize: setMeasured } : {})} />
          </PrintHolds>
        </div>
      </PageScope>
    </div>
  )
}

export const DRAW_PAGE = defineWidget({
  id: ID,
  slots: ["root"],
  opens: [SHEET_LAYERS], // 名指されたページ（ScrapSheet）が、ページの中身のレイヤーを描く
  view: DrawPageView,
})
