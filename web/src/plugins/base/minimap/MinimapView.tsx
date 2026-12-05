// ミニマップの絵: ステージの紙の全体を、幅 width・高さ height に収まるように縮めて描き（アイテムは marks.ts の絵）、見えている範囲を四角で重ねる。
// 四角をドラッグすると、ステージの見る所がついて動く。四角の外を押すと、そこが真ん中に来るように飛んでから、そのままドラッグできる
// （紙をずらさない道具の間に押すと、組の紙をずらす道具に替えてから動かす。組にそれが無ければ動かさない）。
// スクロールする所で描くページ（base/scroll-surface）では、紙の代わりにスクロールする所の中身の全体を描き、同じ操作で中身をスクロールさせる
// （道具は替えない。中身のホイールのスクロールも道具によらないため）。
// ミニマップの上でホイールを回すと、回した量をコマンド zoom-wheel に渡して、表示領域の真ん中を動かさずに拡大縮小する（ページはスクロールさせない）。
// 紙の色と絵の色はページのテーマの値で描く。className は枠の見た目を替える（無ければ浮かぶ枠）
import { type PointerEvent, useMemo, useRef } from "react"
import { NO_STATE } from "../../../core/def/plugin-state"
import type { Point, Rect } from "../../../core/geom"
import { areaOf, NO_PAGE, NO_PAPER, NO_STAGE } from "../../../core/stage"
import { NO_TOOL, toolSetOf } from "../../../core/tools"
import { useCommand } from "../../../ui/commands"
import { usePluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { useStageHere } from "../../../ui/scope"
import { useCatalog } from "../../../ui/store-context"
import { useActions, useShownPage, useStage } from "../../../ui/view-hooks"
import { usePageThemeVars } from "../book-look/use-page-theme-vars"
import { kit } from "../kit"
import { seenOf } from "../scroll-surface/geometry"
import { SURFACE_ASK, SURFACE_SEEN } from "../scroll-surface/states"
import { useSurfaceTold } from "../scroll-surface/surface"
import { TOOL_SET } from "../tool-picker"
import { keepsPan, panningTool } from "../tool-switch/tools"
import { useZoomWheel } from "../zoom/useZoomWheel"
import { drawnOn, useDrawnTable } from "./drawn"
import { fitScale, grabAt, panFor, seenRect } from "./geometry"
import { MapPicture, type MapPointer } from "./MapPicture"
import { type MinimapMark, minimapMarks } from "./marks"
import { minimapOnSurface } from "./shown"

interface MapProps {
  width: number
  height: number
  className?: string
}

export function MinimapView(props: MapProps) {
  const catalog = useCatalog().core
  const told = useSurfaceTold()
  const onSurface = useStageHere(st => st !== null && minimapOnSurface(catalog, st, told))
  return onSurface ? <SurfaceMinimap {...props} /> : <PaperMinimap {...props} />
}

// 開いているページの絵（紙と同じく、ダイアログの下書きを重ねたページで描く。ページを開いていなければ空）
function usePageMarks(): readonly MinimapMark[] | typeof NO_PAGE {
  const catalog = useCatalog().core
  const page = useShownPage()
  const drawn = useDrawnTable()
  return useMemo(
    () => (page === NO_PAGE ? NO_PAGE : minimapMarks(catalog, page, item => drawnOn(drawn, item, page.id))),
    [catalog, page, drawn],
  )
}

// 押した所 at で見えている範囲 seen をつかみ、ドラッグの間ついて動かす: lookAt は、見えている範囲の左上を at の座標の点にする
function useGrab(lookAt: (to: Point) => void): {
  start(e: PointerEvent<SVGSVGElement>, seen: Rect, at: Point): void
  pointer: Omit<MapPointer, "down">
} {
  const grab = useRef<{ pointer: number; dx: number; dy: number } | null>(null)
  return {
    start: (e, seen, at) => {
      const { to, grab: g } = grabAt(seen, at)
      if (to) lookAt(to)
      e.currentTarget.setPointerCapture(e.pointerId)
      grab.current = { pointer: e.pointerId, dx: g.x, dy: g.y }
    },
    pointer: {
      move: (e, at) => {
        const g = grab.current
        if (!g || g.pointer !== e.pointerId) return
        lookAt({ x: at.x - g.dx, y: at.y - g.dy })
      },
      up: e => {
        if (grab.current?.pointer === e.pointerId) grab.current = null
      },
    },
  }
}

// 紙のミニマップ: ステージの紙の全体と、ずらす量で見えている範囲
function PaperMinimap({ width, height, className }: MapProps) {
  const catalog = useCatalog().core
  const stage = useStageHere(st => st)
  const view = useStage()
  const held = keepsPan(catalog, view === NO_STAGE ? NO_TOOL : view.tool)
  const { panStageBy, focusStage } = useActions()
  const toolSet = useCommand(TOOL_SET.id)
  const latest = useRef(stage)
  latest.current = stage
  const vars = usePageThemeVars()
  const marks = usePageMarks()
  const attachWheel = useZoomWheel()
  // 見えている範囲の左上を紙の点 to にする
  const { start, pointer } = useGrab(to => {
    const s = latest.current
    if (!s) return
    const want = panFor(to, s.zoom)
    panStageBy(want.x - s.pan.x, want.y - s.pan.y)
  })
  const paper = stage ? areaOf(stage) : NO_PAPER
  if (!stage || marks === NO_PAGE || paper === NO_PAPER) return null
  const seen = stage.view ? seenRect(paper, stage.view, stage.pan, stage.zoom) : null
  const down = (e: PointerEvent<SVGSVGElement>, at: Point) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    focusStage()
    if (!seen) return
    if (held) {
      const set = toolSetOf(catalog, stage)
      const hand = set ? panningTool(catalog, set) : null
      if (!hand) return
      toolSet.run(hand)
    }
    start(e, seen, at)
  }
  return (
    <MapPicture
      area={paper}
      scale={fitScale(paper, width, height)}
      marks={marks}
      seen={seen}
      pointer={{ ...pointer, down }}
      wheel={attachWheel}
      vars={vars}
      className={className}
    />
  )
}

// スクロールする所のミニマップ: 中身の全体と、スクロールで見えている範囲（ビューが測ってステージのプラグイン状態に置いた物）。
// 動かすときは、見える所の左上に出す中身の点をビューに頼む
function SurfaceMinimap({ width, height, className }: MapProps) {
  const surface = usePluginState(kit, SURFACE_SEEN)
  const ask = useSetPluginState(kit, SURFACE_ASK)
  const { focusStage } = useActions()
  const vars = usePageThemeVars()
  const marks = usePageMarks()
  const attachWheel = useZoomWheel()
  // 見えている範囲の左上を中身の点 to にする
  const { start, pointer } = useGrab(to => ask({ to }))
  if (surface === NO_STATE || marks === NO_PAGE) return null
  const seen = seenOf(surface.layout, surface.size)
  const down = (e: PointerEvent<SVGSVGElement>, at: Point) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    focusStage()
    if (seen) start(e, seen, at)
  }
  return (
    <MapPicture
      area={surface.size}
      scale={fitScale(surface.size, width, height)}
      marks={marks}
      seen={seen}
      pointer={{ ...pointer, down }}
      wheel={attachWheel}
      vars={vars}
      className={className}
    />
  )
}
