// ラインビュー（線のつなぐもののビュー。ui/connector.ts）: 形の並びを包み、形より手前に線を描く。
// 線は描いている形の四角（下書き・ドラッグでずらした所も）から道筋を決めて描く（drawn.ts の drawLines）。自由な端は前に描いた辺に留まる（sticky.ts）。
// 選択の道具で線を押すと線を選び（Mod を押していれば選択に足す・外す）、ダブルクリックで線の編集のダイアログ（line-edit）、右クリックで線を選んで線のメニュー（line-context）を開く。
// 1 本だけ選んだ線は、端・途中の区間・キャプションの札をドラッグしてじかに直せる（useLineEdit.ts）。
// 形にポインタを乗せると四辺に〇を出し（PortOverlay）、〇から引くドラッグ（useLinkDrag.ts）の間は、引ける相手と引き始めた形のほかを薄くする。
// 〇は形ごとに、自分の形の〇の出し方が変わったときだけ描き直す（ラインビューが描き直しても、ほかの形の〇は描き直さない）
import { createContext, type ReactNode, useContext, useLayoutEffect, useRef, useState } from "react"
import { NO_PLACING, NO_STAGE } from "../../../plugin-api"
import {
  KEEP_ALL,
  NO_TARGET,
  PickStore,
  type ShapeMarks,
  ShapeMarksProvider,
  type ShapeScene,
  useActions,
  useCommand,
  useContextMenu,
  useCoreCatalog,
  usePick,
  useStage,
} from "../../../plugin-api/ui"
import { type PortArea, portAreasOf, toggledSelection } from "../../base"
import { KEEP_DRAWN, modPressed, useDrawnMinimap, useSearchLit, useSearchOpen } from "../../base/ui"
import { LINE_EDIT } from "./commands"
import { PORT_OUT, portAt, SIDES, targetsFrom } from "./connect"
import { DrawnLinesView } from "./DrawnLinesView"
import { drawLines, type LineCache, newLineCache } from "./drawn"
import type { Rect } from "./geom"
import { elbowAt, LINE } from "./line"
import { LINE_CONTEXT } from "./menu"
import { LinkPreview, Ports } from "./PortsView"
import { sideVertex } from "./part-ends"
import { areaOn, linesOf } from "./placed"
import type { EndMemory, Side } from "./route-shape"
import { memoryOf, stickyMemory } from "./sticky"
import { useLineEdit } from "./useLineEdit"
import { useLinkDrag } from "./useLinkDrag"

// ラインビューと〇が共に見る、〇から引くドラッグ
interface Linking {
  scene: ShapeScene
  areas: ReadonlyMap<string, PortArea> // 形のつながる範囲
  link: ReturnType<typeof useLinkDrag>
  portsOf(id: string): readonly Side[]
}
// まだ描いていないラインビューの Linking・〇を出さない形の〇の出し方
const NOT_DRAWN: unique symbol = Symbol("not drawn")
const NO_PORTS: unique symbol = Symbol("no ports")
// 〇が読む、最後に描いたラインビューの Linking（描く前は NOT_DRAWN）。〇は自分の形の分（portsLook）が変わったときだけ描き直し、押した・動かしたときは最後の Linking で受ける
// ラインビューの外の〇は、まだ描いていない Linking を読む（何も出さない）
const LinkingContext = createContext(new PickStore<Linking | typeof NOT_DRAWN>(NOT_DRAWN))
const NO_SELECTION: readonly string[] = []
const NO_INSET = { l: 0, t: 0, r: 0, b: 0 }
const NONE_RELEASED: ReadonlySet<string> = new Set()

// 形 id の〇の出し方（出す辺・内側へ寄せる量・引いているか）。〇を出さないなら NO_PORTS（引いているかが変わっても描き直さない）
function portsLook(linking: Linking | typeof NOT_DRAWN, id: string) {
  if (linking === NOT_DRAWN) return NO_PORTS
  const sides = linking.portsOf(id)
  if (sides.length === 0) return NO_PORTS
  const area = areaOn(linking.areas, id, undefined)
  const shape = linking.scene.rects.get(id)
  // 〇は、つながる範囲（ピクトを持つ形はピクト）の辺の真ん中に出す。形の四角の四辺からの空き
  const inset =
    area && shape
      ? {
          l: area.x - shape.x,
          t: area.y - shape.y,
          r: shape.x + shape.w - (area.x + area.w),
          b: shape.y + shape.h - (area.y + area.h),
        }
      : NO_INSET
  // 決まった点を持つ形（クラスの箱など）は、左右の〇をその点の高さに出す（形の上の縁から）
  const side = area?.points && shape ? sideVertex(area, "l").y - shape.y : undefined
  return { sides, inset, active: linking.link.link !== null, ...(side === undefined ? {} : { sideY: side }) }
}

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
  const linkDrag = useLinkDrag(catalog, localOf)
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

  // 〇を出す形: 線を引けるときの、選択の道具で、ポインタを乗せている選んでいない形（ドラッグ・大きさを変えている間は出さない）。線を引いている間は、引き始めた形の押した〇だけ
  const portsOf = (id: string): readonly Side[] => {
    const l = linkDrag.link
    if (l) return l.from === id ? [l.side] : []
    if (
      !linkDrag.usable ||
      !selectable ||
      scene.busy ||
      scene.hover !== id ||
      selection.includes(id) ||
      !targetsFrom(catalog, page, id).size
    )
      return []
    return SIDES
  }
  // 線を引いている間は引ける相手と引き始めた形のほかを、端を運んでいる間はつなぎ替えられる形と今の形のほかを薄くする
  const l = linkDrag.link
  const marks: ShapeMarks = {
    keep: l ? new Set([l.from, ...l.targets]) : (lineDrag.dimming ?? KEEP_ALL),
    target: linkDrag.tip?.target ?? lineDrag.target ?? NO_TARGET,
  }
  const from = l && areaOn(rects, l.from, undefined)
  const zoom = scene.zoom

  // 描き終えたら、〇に最後の Linking を知らせる（自分の形の分が変わった〇だけが描き直す）
  const [store] = useState(() => new PickStore<Linking | typeof NOT_DRAWN>(NOT_DRAWN))
  useLayoutEffect(() => {
    store.publish({ scene, areas: rects, link: linkDrag, portsOf })
  })

  return (
    <ShapeMarksProvider value={marks}>
      <LinkingContext.Provider value={store}>
        {children}
        <DrawnLinesView
          lines={lines}
          selection={searching ? NO_SELECTION : selection}
          litOf={litOf}
          selectable={selectable}
          onPointerDown={(e, id) => {
            if (e.button !== 0 || !selectable) return
            select(modPressed(e) ? toggledSelection(selection, id) : [id])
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
              // Mod なら選択に足す・外すだけで、キャプションは動かさない
              if (modPressed(e)) {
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
        {linkDrag.tip && from && l && <LinkPreview from={portAt(from, l.side, PORT_OUT / zoom)} to={linkDrag.tip.at} />}
      </LinkingContext.Provider>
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

// 形 1 つの上の、線を引く〇
export function PortOverlay({ id }: { id: string }) {
  const store = useContext(LinkingContext)
  const look = usePick(store, linking => portsLook(linking, id))
  if (look === NO_PORTS) return null
  // 押す・動かす・離すは、そのときの最後の Linking で受ける（〇を出しているなら、もう描いている）
  const now = () => store.latest as Linking
  return (
    <Ports
      sides={look.sides}
      inset={look.inset}
      sideY={look.sideY}
      active={look.active}
      onStart={(e, side) => {
        const { scene, areas, link } = now()
        const area = areaOn(areas, id, undefined)
        if (area) link.start(e, scene.page, area, id, side)
      }}
      onPointerMove={e => now().link.move(e)}
      onPointerUp={e => now().link.end(e, true)}
      onPointerCancel={e => now().link.end(e, false)}
    />
  )
}
