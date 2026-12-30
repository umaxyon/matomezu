// ラインビュー（線のつなぐもののビュー。ui/connector.ts）: 形の並びを包み、形より手前に線を描く。
// 線は描いている形の四角（下書き・ドラッグでずらした所も）から道筋を決めて描く（drawn.ts の drawLines）。自由な端は前に描いた辺に留まる（sticky.ts）。
// 選択の道具で線を押すと線を選び（Mod か Shift を押していれば選択に足す・外す）、ダブルクリックで線の編集のダイアログ（line-edit）、右クリックで線を選んで線のメニュー（line-context）を開く。
// 1 本だけ選んだ線は、端・途中の区間・キャプションの札をドラッグしてじかに直せる（useLineEdit.tsx）。
// 形から線を引く接点ハンドルは base が出す（base/connect）
import { type ReactNode, useLayoutEffect, useRef } from "react"
import { NO_PLACING, NO_STAGE } from "../../../plugin-api"
import {
  KEEP_ALL,
  NO_TARGET,
  type ShapeMarks,
  ShapeMarksProvider,
  type ShapeScene,
  useActions,
  useCommand,
  useContextMenu,
  useCoreCatalog,
  useStage,
} from "../../../plugin-api/ui"
import { portAreasOf, toggledSelection } from "../../base"
import { additivePressed, KEEP_DRAWN, useDrawnMinimap, useSearchLit, useSearchOpen } from "../../base/ui"
import { LINE_EDIT } from "./commands"
import { DrawnLinesView } from "./DrawnLinesView"
import { drawLines, type LineCache, newLineCache } from "./drawn"
import type { Rect } from "./geom"
import { elbowAt, LINE } from "./line"
import { LINE_CONTEXT } from "./menu"
import { linesOf } from "./placed"
import type { EndMemory } from "./route-shape"
import { memoryOf, stickyMemory } from "./sticky"
import { useLineEdit } from "./useLineEdit"

const NO_SELECTION: readonly string[] = []
const NONE_RELEASED: ReadonlySet<string> = new Set()

export function LineView({ scene, children }: { scene: ShapeScene; children: ReactNode }) {
  const { page, localOf } = scene
  const catalog = useCoreCatalog()
  // 選んでいる物と、置こうとしている物は、向け先のステージから読む（ステージの外で描くときは、どちらも無い）
  const stage = useStage()
  const selection = stage === NO_STAGE ? NO_SELECTION : stage.selection
  const litOf = useSearchLit(page.id) // 検索の当たりのある線の光り方
  const searching = useSearchOpen() // 検索ダイアログを開いている間は、選んだ線を強調しない
  const placing = stage === NO_STAGE ? NO_PLACING : stage.placing
  // 線は形のつながる範囲（つなぎ口で縮めた四角）につなぐ
  const rects = portAreasOf(catalog, page, scene.rects)
  // ページの線の既定が折れ線か（ページ → 設定の既定）
  const elbow = elbowAt(catalog, page)
  const lineEdit = useCommand(LINE_EDIT.id)
  const openLineMenu = useContextMenu(LINE_CONTEXT)
  const { select } = useActions()
  const lineDrag = useLineEdit(catalog, localOf)
  // 線の自由な端が前に描いた辺と位置（画面の中だけ。データには書かない）、線の道筋の覚え、前に描いた形の四角
  const memo = useRef(new Map<string, EndMemory>())
  const cache = useRef<LineCache>(newLineCache())
  const drawnRects = useRef<ReadonlyMap<string, Rect>>(new Map())
  // 離したあとに付け替えを見る線: 離したばかりの形につながる線
  const released = useReleasedOnce(scene.released)
  const settle = new Set(
    linesOf(scene.page)
      .filter(l => released.has(l.from) || released.has(l.to))
      .map(l => l.id),
  )
  // ダイアログの下書きは、プレゼンテーションが渡すページ（下書きを重ねたページ）にもう入っている。じかに直しているドラッグの線は、その途中の項目で描く
  const drafted = linesOf(scene.page).map(l =>
    lineDrag.draft?.id === l.id ? { ...l, props: lineDrag.draft.props } : l,
  )
  const memory = stickyMemory({
    lines: drafted,
    memo: memo.current,
    before: drawnRects.current,
    rects,
    dragged: scene.dragged,
    displaced: scene.displaced,
    reordered: scene.reordered,
    settle,
  })
  const lines = drawLines(drafted, rects, elbow, { memory, loose: settle, cache: cache.current })
  const { selectable } = scene
  const lineScene = { page, lines: drafted, drawn: lines, rects, elbow }
  const only = selection.length === 1 ? selection[0] : undefined
  // つまむ印を出す線: 直せるときの、1 本だけ選んでいる線
  const editing = selectable && lineDrag.editable && only && drafted.some(l => l.id === only) ? only : null

  // ミニマップの線は、紙に描いた点の並びで描かせる（形を動かしている間は置き直さない。ミニマップの形も、離すまで動かないため）
  useDrawnMinimap(LINE.id, page.id, scene.busy ? KEEP_DRAWN : lines.map(d => ({ kind: "polyline", points: d.points })))

  // 描き終えたら、次に描くときのために、線の記憶と形の四角を覚える
  useLayoutEffect(() => {
    memo.current = memoryOf(lines)
    drawnRects.current = rects
  })

  // 端を運んでいる間は、つなぎ替えられる形と今の形のほかを薄くする
  const marks: ShapeMarks = { keep: lineDrag.dimming ?? KEEP_ALL, target: lineDrag.target ?? NO_TARGET }

  return (
    <ShapeMarksProvider value={marks}>
      {children}
      <DrawnLinesView
        lines={lines}
        selection={searching ? NO_SELECTION : selection}
        litOf={litOf}
        selectable={selectable}
        onPointerDown={(e, id) => {
          if (e.button !== 0 || !selectable) return
          select(additivePressed(e) ? toggledSelection(selection, id) : [id])
        }}
        onDoubleClick={id => {
          if (!selectable) return
          select([id])
          lineEdit.run({ item: id })
        }}
        onContextMenu={(e, id) => {
          if (placing !== NO_PLACING) return
          if (!selection.includes(id)) select([id])
          openLineMenu(e, { item: id })
        }}
        editing={editing}
        snap={lineDrag.snap}
        drag={{
          via: (e, id, index) => lineDrag.startVia(e, id, index),
          end: (e, id, end) => {
            const line = drafted.find(x => x.id === id)
            if (line) lineDrag.startEnd(e, lineScene, line, end)
          },
          caption: (e, id) => {
            if (e.button !== 0 || !selectable) return
            // 足す・外す押しなら選択に足す・外すだけで、キャプションは動かさない
            if (additivePressed(e)) {
              select(toggledSelection(selection, id))
              return
            }
            select([id])
            lineDrag.startCaption(e, id)
          },
          move: e => lineDrag.move(e, lineScene),
          up: e => lineDrag.end(e, lineScene, true),
          cancel: e => lineDrag.end(e, lineScene, false),
        }}
      />
    </ShapeMarksProvider>
  )
}

// 離したばかりの形 released を、1 回の描画だけ見る（前に描いたときと同じ物なら、もう見た物として空にする。
// ラインビューだけが描き直すときは、形を並べるビューが前に渡した物がそのまま来るため）
export function useReleasedOnce(released: ReadonlySet<string>): ReadonlySet<string> {
  const seen = useRef<ReadonlySet<string> | null>(null)
  useLayoutEffect(() => {
    seen.current = released
  })
  return released === seen.current ? NONE_RELEASED : released
}
