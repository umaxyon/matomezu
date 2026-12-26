// 紙のビュー（プレゼンテーション paper）: プレゼンテーションのビューのレイヤー（book-content）が描く。紙の枠（PaperFrame。紙の面は下のレイヤーが描く）の中に、開いたページのアイテムを置く。
// 表に無い紙は代わりの紙に「不明な紙」と示す。
// 画面のどこを右クリックしても、紙のメニュー（paper-context）を開く。
// アイテムを置こうとしている間は、ポインタに点線の箱が付いてきて、押すと置く（paper-place。紙からはみ出す所では薄く出し、置かない）。
// ポインタが子を持てる形の上なら、その中へ入る（入る先の形を、ドラッグで落とす先と同じに示す。placing/place-target.ts の placeTarget）。
// 選択の道具で何も無い所からドラッグすると、四角にかかったページの形と、両端がその形の線を選ぶ（Mod か Shift を押していれば選択に足す。placing/selection.ts の sweptItems）。
// 選択の道具では、アイテムを押すと選び、Mod か Shift を押していれば選択に足す・外す（外すのは動かさずに離したとき。placing/selection.ts の pressSelection）。選んでいる物の 1 つを押して動かさずに離すと、その 1 つに選び直す。
// ドラッグで選んでいる形を動かす（離したときに paper-move。つなぐものは動かさず、親の違う形が混じっていれば動かさない）。ドラッグ中は、動かすアイテムを少し透かしてポインタに付け、
// ほかのアイテムは薄くして動かさない。アイテム 1 つなら、通り道（items.ts の trackDrag）を覚え、正面から半分入った相手をその場で入れ替えて描く（dragging）。
// アイテム 1 つを、今の親と違う子を持てる形（またはページ）の上で離すと、その中へ入れる（paper-reparent。ポインタの下の一番内側の子を持てる形。入る先とその祖先は薄くせず、点線の枠で示す）。ダブルクリックで、その 1 つを選んで中身を編集する（paper-edit）。何も無い所を押すと選択を外す。
// アイテムを右クリックすると、そのアイテムを選んで（選んでいたなら選択はそのまま）アイテムのメニュー（item-context）を開く。
// アイテムを 1 つだけ選んでいて、そのアイテムの大きさを変えられるなら、四辺と四隅をつかんで大きさを変えられる（印は出さず、ポインタの形だけが変わる。
// 辺はその辺だけ、角は 2 つの辺を動かす。離したときに paper-resize。つかんで動かしている間は、ほかのアイテムを薄くする）。
// 編集のダイアログで選んだ値（下書き）は、決める前から箱に重ねて描く。下書きを重ねた形は、形の整え（settle）を通して描く（placing/draft.ts。子を動かす整えも、決める前から見える）。
// ブックで使えるつなぐもの（線など）は、そのビュー（ui/connector.ts）で形の並びを包み、形ごとに重ねるコンポーネントを形の上に出す。つなぐもののビューには今の形の様子だけを渡す
// （形ごとに重ねるコンポーネントには形の id だけを渡し、形の様子は ShapeSceneProvider で渡す）。
// 形は形ごとに描き直す（PaperItem.tsx）: 形ごとに描く値を決めて渡し、受け口は同じ物のまま渡す。
// ドラッグの途中の動いた量と、点線の箱のポインタの位置だけはビューに持つ。
// 紙をずらしても、ずらすのは紙の枠だけで、アイテムは描き直さない（紙をずらす量を読むのは紙の枠と点線の箱だけ）

import { memo, type PointerEvent, type ReactNode, useCallback, useMemo, useRef, useState } from "react"
import {
  areaOf,
  findShape,
  type ItemPage,
  NO_AREA,
  NO_ITEM,
  NO_PAGE,
  NO_PAPER,
  NO_PLACING,
  NO_STAGE,
  PAGE_ITSELF,
  type PlacedShape,
  type Point,
  type Rect,
  type ShapeParent,
  type StageView,
  shapesOf,
} from "../../../plugin-api"
import {
  NO_HOVER,
  NO_POINT,
  type ShapeScene,
  ShapeSceneProvider,
  TokenScope,
  useActions,
  useCommand,
  useContextMenu,
  useCoreCatalog,
  useMessages,
  usePage,
  usePageById,
  useShownPage,
  useStage,
  useStageArea,
  useToPaper,
  useUiCatalog,
} from "../../../plugin-api/ui"
import {
  allowedItems,
  followConnectors,
  growOf,
  minSize,
  NO_GROW,
  NO_SIZE,
  onlySelected,
  roomOf,
  shownRects,
} from "../../base"
import {
  additivePressed,
  ConnectLayer,
  type FileDrop,
  PaperFrame,
  useClipPasteAt,
  useFileDrop,
  useFilePasteAt,
  usePlacesOnRelease,
  useSearchLit,
  useSearchOpen,
  useStableHandlers,
} from "../../base/ui"
import { kit } from "../kit"
import { ITEM_CONTEXT, PAPER_CONTEXT } from "../paper"
import {
  dragHolders,
  lifted,
  PAPER_DROP,
  PAPER_EDIT,
  PAPER_PASTE_AT,
  PAPER_PASTE_CLIPBOARD,
  PAPER_PLACE,
  pastedAt,
  sweptBox,
  sweptItems,
  sweptSelection,
} from "../placing"
import { inPlaceOf } from "../placing/actions"
import { settledDraft } from "../placing/draft"
import { EDGE_PICK, edgeTarget, PAPER_EDGE_PLACE } from "../placing/edge"
import { shownShape, slidShapes } from "../placing/shown"
import {
  Item,
  type ItemHandlers,
  ItemHandlersContext,
  type ItemOverlay,
  ItemOverlaysContext,
  type ItemState,
} from "./PaperItem"
import styles from "./PaperView.module.css"
import { type LocalOf, useItemDrag } from "./use-item-drag"
import { type Placing, usePlaceTarget } from "./use-place-target"
import { useStretch } from "./use-stretch"

// 範囲のドラッグ: ポインタと、押した位置（紙のビューの左上から）、押す前の選択と、選択に足す押しか
interface Sweep {
  pointer: number
  start: Point
  base: readonly string[]
  additive: boolean
}

// 範囲のドラッグを始めるまでに動かす量（画面の px）
const SWEEP_START = 3

// 要素の左上から見たポインタの位置
const local = (e: { clientX: number; clientY: number }, el: Element): Point => {
  const r = el.getBoundingClientRect()
  return { x: e.clientX - r.left, y: e.clientY - r.top }
}

export function PaperView() {
  const stage = useStage()
  const openMenu = useContextMenu(PAPER_CONTEXT)
  const edgePlace = useCommand(PAPER_EDGE_PLACE.id)
  const place = useCommand(PAPER_PLACE.id)
  const { select } = useActions()
  const ref = useRef<HTMLDivElement>(null)
  const [pointer, setPointer] = useState<Point | null>(null)
  const placing = stage !== NO_STAGE && stage.placing !== NO_PLACING
  const picking = stage !== NO_STAGE && stage.editing === EDGE_PICK
  const pans = stage !== NO_STAGE && stage.pans
  const localOf = useCallback((e: PointerEvent<Element>) => (ref.current ? local(e, ref.current) : NO_POINT), [])
  const catalog = useCoreCatalog()
  const shownPage = usePage()
  const page = shownPage === NO_PAGE ? undefined : shownPage
  const toPaperAt = useToPaper()
  const sweep = useRef<Sweep | null>(null)
  const placed = usePlaceTarget(placing ? pointer : null) // 置こうとしている間の、押すと置く所
  const [box, setBox] = useState<Rect | null>(null) // 範囲のドラッグの四角（紙の上）
  // 外から落としたファイルのスクラップを、落とした所に置く（左上が落とした所に来る）
  const drop = useCommand(PAPER_DROP.id)
  const placeFile = (d: FileDrop) =>
    drop.run({ page: d.page, item: d.item, props: d.props, pointer: d.at, shift: d.shift })
  const files = useFileDrop(e => local(e, e.currentTarget), placeFile)
  // Ctrl+V で貼ったファイルも、最後にポインタが在った所に置く（紙の上でなければ、最初の空きに）
  const pastedPointer = (p: { clientX: number; clientY: number }) =>
    ref.current && stage !== NO_STAGE ? pastedAt(stage, toPaperAt, local(p, ref.current)) : NO_PAPER
  useFilePasteAt(PAPER_PASTE_CLIPBOARD.id, pastedPointer, placeFile)
  // 何も選ばずに Ctrl+V で貼った写しも、最後にポインタが在った所に貼る（紙の上でなければ、最初の空きに）
  const pasteAtPointer = useCommand(PAPER_PASTE_AT.id)
  useClipPasteAt(PAPER_PASTE_CLIPBOARD.id, pastedPointer, (_clip, at) =>
    pasteAtPointer.run(at === NO_PAPER ? {} : { pointer: at }),
  )

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if ((placing || picking) && ref.current) setPointer(local(e, ref.current))
    const sw = sweep.current
    if (sw?.pointer !== e.pointerId || !ref.current || !page) return
    // つかむ前に外で離していたら終える
    if (e.buttons === 0) {
      endSweep(e)
      return
    }
    const at = local(e, ref.current)
    if (!box && Math.hypot(at.x - sw.start.x, at.y - sw.start.y) < SWEEP_START) return
    // ポインタをつかむのは範囲のドラッグになってから（押しただけなら、紙の上のボタンなどへのクリックはそのまま届く）
    if (!box) e.currentTarget.setPointerCapture(e.pointerId)
    const a = toPaperAt(sw.start)
    const b = toPaperAt(at)
    if (a === NO_PAPER || b === NO_PAPER) return
    const r = sweptBox(a, b)
    setBox(r)
    select(sweptSelection(sw.base, sweptItems(catalog, page, r), sw.additive))
  }
  // 離したときに置く間（スクラップルックから掴んで運んでいる間など）は、離した所に置く（置けたかを見て終えるのは運ぶ側）
  const onRelease = usePlacesOnRelease()
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (onRelease && placing && ref.current) place.run(local(e, ref.current))
    endSweep(e)
  }
  const endSweep = (e: PointerEvent<HTMLDivElement>) => {
    if (sweep.current?.pointer !== e.pointerId) return
    sweep.current = null
    setBox(null)
  }
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !ref.current) return
    if (placing) {
      e.preventDefault() // 置いて開いたダイアログから、押した続きで焦点を移さない
      place.run(local(e, ref.current))
      return
    }
    if (pans || (e.target as Element).closest("[data-item]")) return
    // 何も無い所を押すと選択を外す（足す押しなら選択はそのまま）。選択の道具なら、そこから範囲のドラッグを始める
    const additive = additivePressed(e)
    if (!additive) select([])
    if (stage === NO_STAGE || stage.tool !== "@matomezu/base:select") return
    sweep.current = {
      pointer: e.pointerId,
      start: local(e, ref.current),
      base: !additive ? [] : !page ? stage.selection : lifted(page, stage.selection),
      additive,
    }
  }
  if (stage === NO_STAGE) return null

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: 押した所に置く・選択を外すのはポインタの操作で、キーの操作はメニューとコマンドが受ける
    <div
      ref={ref}
      className={styles.drawing}
      data-placing={placing}
      data-edge-pick={picking}
      onPointerDownCapture={e => {
        if (!picking || pans || e.button !== 0) return
        e.stopPropagation()
        const point = toPaperAt(local(e, e.currentTarget))
        if (point !== NO_PAPER) edgePlace.run(point)
      }}
      onContextMenu={e => {
        const r = ref.current?.getBoundingClientRect()
        openMenu(e, r ? { pointer: { x: e.clientX - r.left, y: e.clientY - r.top } } : {})
      }}
      onPointerMove={onPointerMove}
      onPointerLeave={() => setPointer(null)}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={endSweep}
      onDragOver={files.onDragOver}
      onDrop={files.onDrop}
    >
      <Content
        stage={stage}
        pointer={placing || picking ? pointer : null}
        placed={placed}
        box={box}
        localOf={localOf}
      />
    </div>
  )
}

function Content({
  stage,
  pointer,
  placed,
  box,
  localOf,
}: {
  stage: StageView
  pointer: Point | null
  placed: Placing | null // 置こうとしている間の、押すと置く所（use-place-target.tsx）
  box: Rect | null
  localOf: LocalOf
}) {
  const t = useMessages(kit)
  const page = usePage()
  const catalog = useCoreCatalog()
  const toPaper = useToPaper()
  const id = stage.selection[0]
  const found = stage.editing === EDGE_PICK && page !== NO_PAGE && id ? findShape(page, id) : NO_ITEM
  const point = pointer && found !== NO_ITEM && !found.shape.edgeAttachment ? toPaper(pointer) : NO_PAPER
  const hit = point !== NO_PAPER && page !== NO_PAGE ? edgeTarget(catalog, page, point) : undefined
  return (
    <PaperFrame stage={stage} role="img" aria-label={t("Paper")}>
      <Items stage={stage} into={placed?.target?.parent ?? PAGE_ITSELF} localOf={localOf} />
      {hit && (
        <div
          className={styles.edgeTarget}
          style={{ left: hit.at.x, top: hit.at.y, width: hit.size.w, height: hit.size.h }}
        >
          <span style={{ left: hit.point.x, top: hit.point.y }} />
        </div>
      )}
      {pointer && placed && <Ghost placed={placed} />}
      {box && (
        <div
          data-select-sweep
          className={styles.sweep}
          style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
        />
      )}
    </PaperFrame>
  )
}

// 開いたページのアイテム（ページが無ければ何も描かない）
// 動かす計算は残っているページで、描くのは下書きを重ねたページで行う。
// stage・into・localOf が変わらなければ描き直さない（紙をずらしただけでは描き直さない）。into は置こうとしている間の、押すと入る先の形
const Items = memo(function Items({
  stage,
  into,
  localOf,
}: {
  stage: StageView
  into: ShapeParent // 置こうとしている間の、押すと入る先（入る先の形が無ければ PAGE_ITSELF）
  localOf: LocalOf
}) {
  const catalog = useCoreCatalog()
  const page = usePage()
  const draft = useShownPage()
  const shownPage = useMemo(
    () => (page !== NO_PAGE && draft !== NO_PAGE ? settledDraft(catalog, page, draft) : null),
    [catalog, page, draft],
  )
  return page !== NO_PAGE && shownPage ? (
    <PageItems stage={stage} page={page} shownPage={shownPage} into={into} localOf={localOf} />
  ) : null
})

// ページのアイテム。ドラッグ中は、動かすアイテムを動いた量だけずらして描く。つなぐもののビューで包む
function PageItems({
  stage,
  page,
  shownPage,
  into,
  localOf,
}: {
  stage: StageView
  page: ItemPage
  shownPage: ItemPage
  into: ShapeParent // 置こうとしている間の、押すと入る先（入る先の形が無ければ PAGE_ITSELF）
  localOf: LocalOf
}) {
  const catalog = useCoreCatalog()
  const ui = useUiCatalog()
  // 描くページが、開いている物の中のページか（何も開いていなければ false）
  const opened = usePageById(page.id) !== NO_PAGE
  // 可変ページなら、形を置ける広さ（空きの印刷区画を含む。base の roomOf）をステージの広さとして知らせる
  const room = useMemo(
    () => (opened && growOf(catalog, page) !== NO_GROW ? roomOf(catalog, page) : NO_AREA),
    [catalog, opened, page],
  )
  useStageArea(room)
  // ページに置けるつなぐもののビュー
  const connectors = allowedItems(catalog, page).flatMap(id => {
    const c = ui.connectors.get(id)
    return c ? [{ id, ...c }] : []
  })
  const { target, onPointerDown, onPointerMove, endDrag, shift, dragged, shiftOf, reordered, released } = useItemDrag(
    stage,
    page,
    opened,
    localOf,
  )
  const { enabled: resizable, stretching, resizing, startStretch, moveStretch, endStretch } = useStretch(stage)
  const edit = useCommand(PAPER_EDIT.id)
  const openMenu = useContextMenu(ITEM_CONTEXT)
  const { select } = useActions()
  // 検索の当たりのある形を光らせる（今の当たりは濃く。線のキャプションは線のビューが光らせる）
  const litOf = useSearchLit(page.id)
  const searching = useSearchOpen() // 検索ダイアログを開いている間は、選びの枠と大きさを変える印を出さない
  const pans = stage.pans
  const [hover, setHover] = useState<string | typeof NO_HOVER>(NO_HOVER) // ポインタを乗せている形
  const area = areaOf(stage)
  const paper = area === NO_PAPER ? null : area
  // 大きさを変えている途中のアイテムは、変えたあとの左上と大きさで描く。ダイアログの下書きは、下書きを重ねたページ（useShownPage）のアイテムで描く（子の形も）
  const shown = (placed: PlacedShape): PlacedShape => shownShape(catalog, shownPage, placed, stretching, paper)
  const selectable = !pans && stage.placing === NO_PLACING
  // 描く形（下書き・大きさを変えている途中・ドラッグでずらした所を重ねたもの）
  const shapes = shapesOf(page).map(item => ({ item: shown(item), shift: shiftOf(item) }))
  // ドラッグでずらした形の両端が同じだけ動くつなぐものは、手直しの点も一緒にずらして描く（離したときのデータと同じ形。followConnectors）
  const slid = shift ? slidShapes(shownPage, shiftOf) : new Map<string, Point>()
  const scene: ShapeScene = {
    zoom: stage.zoom,
    page: slid.size > 0 ? followConnectors(catalog, shownPage, slid) : shownPage,
    rects: shownRects(catalog, shapes, c => {
      const item = shown(c)
      return { item, shift: shiftOf(item) }
    }),
    dragged,
    displaced: shapes.filter(({ item, shift }) => shift && !dragged.includes(item.id)).map(({ item }) => item.id),
    reordered,
    released,
    busy: dragged.length > 0 || resizing !== null,
    selectable,
    hover,
    localOf,
  }

  // 離すと入る先とその祖先（ドラッグ中も薄くしない）と、動かしている形の祖先（手前に出す）
  const { holding, lifting } = dragHolders(page, target, into, dragged)
  // 形 1 つを描く値と、その中の子の形の値（子は親の左上からの位置で、親の中に描く）
  const stateOf = (item: PlacedShape, shift: Point | null): ItemState => ({
    item,
    shift,
    selected: !searching && stage.selection.includes(item.id),
    found: litOf(item.id),
    dropTarget: target === item.id || into === item.id,
    holdsDropTarget: holding.has(item.id),
    holdsDragged: lifting.has(item.id),
    stretchable:
      !searching &&
      selectable &&
      onlySelected(stage.selection, item.id) &&
      minSize(catalog, item) !== NO_SIZE &&
      resizable,
    children: (item.shapes ?? []).map(c => {
      const shape = shown(c as PlacedShape)
      return stateOf(shape, shiftOf(shape))
    }),
  })
  const handlers = useStableHandlers<ItemHandlers>({
    hover: (id, on) => setHover(h => (on ? id : h === id ? NO_HOVER : h)),
    pointerDown: (e, id) => onPointerDown(e, id),
    pointerMove: onPointerMove,
    pointerUp: e => endDrag(e, true),
    pointerCancel: e => endDrag(e, false),
    doubleClick: id => {
      if (pans || stage.placing !== NO_PLACING) return
      select([id])
      // その場で書く形は、ダブルクリックでダイアログを開かない
      const found = findShape(page, id)
      if (found !== NO_ITEM && !inPlaceOf(catalog, found.shape.item)) edit.run({ item: id })
    },
    contextMenu: (e, id) => {
      if (stage.placing !== NO_PLACING) return
      if (!stage.selection.includes(id)) select([id])
      openMenu(e, { item: id })
    },
    stretchDown: (e, id, edges) => startStretch(e, id, edges),
    stretchMove: moveStretch,
    stretchUp: e => endStretch(e, true),
    stretchCancel: e => endStretch(e, false),
  })
  // 形の上に重ねるつなぐもののビューの物（ページに置けるつなぐものが変わらなければ同じ物）。形の id しか受けないので memo で包み、
  // 形の見た目が変わって形を描き直しても描き直さない（形の様子は useShapeScene で、選んだ分が変わったときだけ読み直す）
  const overlayIds = connectors.flatMap(c => (c.overlay ? [c.id] : [])).join("\n")
  const overlays = useMemo<readonly ItemOverlay[]>(
    () =>
      overlayIds === ""
        ? []
        : overlayIds.split("\n").flatMap(id => {
            const Overlay = ui.connectors.get(id)?.overlay
            return Overlay ? [{ id, Overlay: memo(Overlay) }] : []
          }),
    [overlayIds, ui],
  )
  const items = (
    <ItemHandlersContext.Provider value={handlers}>
      <ItemOverlaysContext.Provider value={overlays}>
        <ShapeSceneProvider value={scene}>
          <ConnectLayer scene={scene}>
            {shapes.map(({ item, shift }) => (
              <Item
                key={item.id}
                state={stateOf(item, shift)}
                zoom={stage.zoom}
                dragged={dragged}
                resizing={resizing}
              />
            ))}
          </ConnectLayer>
        </ShapeSceneProvider>
      </ItemOverlaysContext.Provider>
    </ItemHandlersContext.Provider>
  )
  return connectors.reduceRight<ReactNode>((inner, c) => {
    const View = c.view
    return (
      <TokenScope key={c.id} def={c.id}>
        <View scene={scene}>{inner}</View>
      </TokenScope>
    )
  }, items)
}

// 置こうとしているアイテムの点線の箱。押すと置く所（箱の中に寄せた所・空き）に描き、置けない所（ページの紙からはみ出す・空きが無い）では薄く出す
function Ghost({ placed }: { placed: Placing }) {
  const { target, size } = placed
  const at = target?.shown ?? placed.at
  return (
    <div
      className={styles.ghost}
      data-fits={target?.fits === true}
      style={{ left: at.x, top: at.y, width: size.w, height: size.h }}
    />
  )
}
