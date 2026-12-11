// slide のレイヤー（スロット book-layers に置くウィジェット）: 紙の枠の中に、開いたページの slide のアイテムを重ねの順に描き、選ぶ・動かす・大きさを変える・回す・置く・文字の書き換えを受ける。
// ページのタイプが slide を選んでいるブックだけで描く（選んでいなければ何も出さない）。ポインタを受けるのは、アイテムと選んだ物のつまみ・バーの上と、置こうとしている間の紙の上、
// 置けるアイテムが slide だけのタイプでは何も無い所も（選びを外す）。それ以外はステージ（と下のレイヤー）へ通す。
// アイテムは書いた位置と大きさ（紙の左上から。負でも、紙より大きくてもよい）に置き、角度（rotation）は枠の中心でかける。紙の外にはみ出た部分は切る（切るのはアイテムを描く所だけで、選んだ物のつまみは切らない）。
// 置こうとしている間は、紙の上でドラッグした四角（直線は線、自由な線はなぞった跡）に置く。押しただけなら、そのアイテムの置くときの大きさで押した所に置く。文字枠を置いたら、そのまま文字を打てる。
// 大きさが項目で決まる形（スクラップトレイから置くスクラップ）は、なぞらずに、押した所にその項目のまま置く。
// アイテムを押すと選び、ドラッグで動かす。何も無い所からのドラッグ枠と、Ctrl（Mac は Command）を押しながらの押しで複数を選び、選んだ物は全体を囲む点線の枠で一緒に動かす（大きさ・回すつまみは 1 つを選んだときだけ）。右クリックでメニュー（@matomezu/slide:item-context）を開く。選んだアイテムは 8 つのつまみで大きさを変え（角は枠と文字を一緒に、辺は幅か高さだけ）、
// 右上の角の斜め外のつまみで回す（Shift で 15 度ずつ。回せる形だけ）。比を保つ形（base の stretch が ratio。スクラップ）は角のつまみだけで、比を保って大きさを変える。拡大率を持つ形（テキストレンジ・シェイプ）は、角のつまみで中身ごと拡大し、辺のつまみで枠を変える。文字枠はダブルクリックで文字を書き換える（外を押すと決め、Escape でやめる）。編集のダイアログを持つアイテムは、ダブルクリックでそのダイアログを開く（slide-edit）。
// ドラッグの途中の様子はビューに持ち、離したときに 1 回だけコマンドを呼ぶ（元に戻すのも 1 回）
import { type PointerEvent, useEffect, useRef, useState } from "react"
import {
  type ItemId,
  type ItemPage,
  NO_PAGE,
  NO_PAPER,
  NO_PLACING,
  NO_PROPS,
  NO_STAGE,
  NOTHING_OPENED,
  openedPage,
  type Point,
  pageType,
  type Rect,
  type StageView,
  slideIsBackground,
  slideOf,
} from "../../../../plugin-api"
import {
  useActions,
  useBinderBackgroundPage,
  useCommand,
  useContextMenu,
  useCoreCatalog,
  useShownPage,
  useStage,
  useToPaper,
} from "../../../../plugin-api/ui"
import { binderBackgroundLaidOf, NO_SIZE, PLACE_OFFSET, slideOffsetOf, writesSize } from "../../../base"
import {
  type FileDrop,
  modPressed,
  PaperFrame,
  useClipPasteAt,
  useContentHidden,
  useFileDrop,
  useFilePasteAt,
  usePlacesOnRelease,
  useSearchLit,
  useSearchOpen,
} from "../../../base/ui"
import { initialScaleOf } from "../actions"
import {
  SLIDE_DELETE,
  SLIDE_DROP,
  SLIDE_EDIT,
  SLIDE_MOVE_TO,
  SLIDE_PASTE_AT,
  SLIDE_PASTE_CLIPBOARD,
  SLIDE_PUT,
  SLIDE_RESHAPE,
  SLIDE_SET,
} from "../commands"
import {
  KEEP_FRAME,
  lineRuleOf,
  movedHandleProps,
  NOT_LINE,
  NOT_PLACED_ALONG,
  NOT_TEXT_ITEM,
  placedAlong,
  squarable,
  textItemRuleOf,
  writesText,
} from "../item-rules"
import {
  CLICK,
  type Drag,
  dragOnPress,
  drawnPlacement,
  groupOf,
  type Live,
  movesBy,
  selectedItemOf,
  shownShapes,
  stampSize,
  sweptSelection,
} from "../layer"
import {
  isCorner,
  pointsOnPaper,
  resizedRect,
  rotatedTo,
  roundRect,
  shapeProps,
  sizedShapes,
  snappedTo45,
  spanOf,
  squaredEnd,
} from "../rect"
import { ADDED_EDIT, SLIDE_CONTEXT, SLIDE_ITEM_CONTEXT, SLIDE_KEY_SCOPE, TEXT_EDIT } from "../scope"
import { useSlideItemView } from "./item-view"
import { GRIPS, GroupSelection, type SelectedItem, Selection } from "./Selection"
import { SlideItem } from "./SlideItem"
import styles from "./SlideLayer.module.css"

export function SlideLayer() {
  const stage = useStage()
  const catalog = useCoreCatalog()
  const shown = useShownPage()
  const background = useBinderBackgroundPage(shown === NO_PAGE ? NO_PAGE : shown.id)
  const hidden = useContentHidden()
  const opened = openedPage(stage === NO_STAGE ? NOTHING_OPENED : stage.opened)
  const slide = opened === NO_PAGE ? undefined : pageType(catalog, opened.type).slide
  if (stage === NO_STAGE || opened === NO_PAGE || !slide) return null
  // slide がページの本体のタイプは、紙の何も無い所の押しも受ける（選びを外す）。背景のタイプは、背景編集モードの間だけ操作を受ける（ふだんは描くだけ）
  const body = !slideIsBackground(pageType(catalog, opened.type))
  const editingBinder = stage.edits === "binder-background"
  const content = (
    <SlidePageView
      stage={stage}
      page={shown}
      operable={!editingBinder && (body || stage.edits === "slide")}
      placeable={slide.allowed}
    />
  )
  // バインダ背景は、敷くページの下に描くだけ。直している間は敷かないページでも描いて操作を受け、ページの中身は薄くして触れなくする（中身を隠していれば描かない）
  const laid =
    background !== NO_PAGE &&
    (editingBinder || (shown !== NO_PAGE && binderBackgroundLaidOf(catalog, shown) === "laid"))
  if (!laid) return content
  return (
    <>
      <SlidePageView stage={stage} page={background} operable={editingBinder} placeable={slide.allowed} binder />
      {editingBinder ? (
        <div className={styles.dimmed} data-content-dimmed data-content-hidden={hidden}>
          {content}
        </div>
      ) : (
        content
      )}
    </>
  )
}

function SlidePageView({
  stage,
  page,
  operable,
  placeable,
  binder = false,
}: {
  stage: StageView
  page: ItemPage | typeof NO_PAGE // 描くページ（開いているページか、そのバインダのバインダ背景のページ）
  operable: boolean // 操作を受けるか（本体のタイプは、バインダ背景を直している間のほかはいつも。背景のタイプは背景編集モードの間だけ。バインダ背景は直している間だけ）
  placeable: readonly string[]
  binder?: boolean // バインダ背景のページを描くか（層の印が、ページ自身の層と違う）
}) {
  const catalog = useCoreCatalog()
  const toPaperAt = useToPaper()
  const { select, setEditing, continueStep } = useActions()
  const put = useCommand(SLIDE_PUT.id)
  const moveTo = useCommand(SLIDE_MOVE_TO.id)
  const reshape = useCommand(SLIDE_RESHAPE.id)
  const set = useCommand(SLIDE_SET.id)
  const edit = useCommand(SLIDE_EDIT.id)
  const remove = useCommand(SLIDE_DELETE.id)
  const openMenu = useContextMenu(SLIDE_ITEM_CONTEXT)
  const openSlideMenu = useContextMenu(SLIDE_CONTEXT)
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const [live, setLive] = useState<Live | null>(null)
  const [drawn, setDrawn] = useState<Point[] | null>(null) // 置こうとしてなぞっている途中の点（紙の上）
  const [hover, setHover] = useState<Point | null>(null) // 押して置く形を置こうとしている間の、押すと置く左上（紙の上）
  const [shift, setShift] = useState<{ ids: ReadonlySet<string>; by: Point } | null>(null) // 動かしている途中の、動かす物と動いた量
  const [dragFrame, setDragFrame] = useState<Rect | null>(null) // ドラッグ枠の途中の四角（紙の上）
  const typeNext = useRef(false) // 置いた文字枠で、そのまま文字を打つ
  const shapes = page === NO_PAGE ? [] : sizedShapes(catalog, slideOf(page))
  // 位置をデータに持たないプレゼンテーション（ツリー）が、可変ページで中身をずらした量。slide の形は、データの座標のまま、この分ずらして描く
  const offset = page === NO_PAGE ? { x: 0, y: 0 } : slideOffsetOf(catalog, page)
  // 検索の当たりのある形を光らせる（今の当たりは濃く。背景の文字枠は検索単位にならないので光らない）
  const litOf = useSearchLit(page === NO_PAGE ? NO_PAGE : page.id)
  const searching = useSearchOpen() // 検索ダイアログを開いている間は、選びの枠を出さない
  const chosen = shapes.filter(s => stage.selection.includes(s.id)) // 選んでいるアイテム（重ねの順）
  const selected = chosen.length === 1 && stage.selection.length === 1 ? chosen[0] : undefined
  const placing =
    operable && stage.placing !== NO_PLACING && placeable.includes(stage.placing.item) ? stage.placing.item : null
  const editing = stage.editing === TEXT_EDIT || stage.editing === ADDED_EDIT ? (selected?.id ?? null) : null // 文字を書き換えているアイテム（選んでいる 1 つ）
  // 置こうとしている形が、なぞらずに押した所に置く形（大きさが項目で決まる形）か。その間は紙と同じく、置く大きさの点線の箱を出し、ポインタは足す印
  const stamp = placing !== null && writesSize(catalog, placing)
  const placingProps =
    stage.placing !== NO_PLACING && stage.placing.props !== NO_PROPS ? stage.placing.props : undefined

  // 置いたばかりの字を書くアイテム（文字枠・吹き出し）が選ばれたら、そのまま文字を書く
  useEffect(() => {
    if (typeNext.current && selected && writesText(catalog, selected.item)) {
      typeNext.current = false
      setEditing(ADDED_EDIT)
    }
  }, [selected, setEditing, catalog])

  // ポインタの位置を、レイヤー（表示領域）の左上からの点に（測れなければ null）
  const localAt = (e: { clientX: number; clientY: number }): Point | null => {
    const r = ref.current?.getBoundingClientRect()
    return r ? { x: e.clientX - r.left, y: e.clientY - r.top } : null
  }
  // ポインタの所（back は、そこから左上へ離す画面の px）の、紙の上の点
  const paperAt = (e: { clientX: number; clientY: number }, back: Point = { x: 0, y: 0 }): Point | null => {
    const el = ref.current
    if (!el) return null
    const r = el.getBoundingClientRect()
    const at = toPaperAt({ x: e.clientX - r.left - back.x, y: e.clientY - r.top - back.y })
    return at === NO_PAPER ? null : { x: at.x - offset.x, y: at.y - offset.y }
  }
  // 外から落としたファイルのスクラップを、左上が落とした所に来るよう置く
  const drop = useCommand(SLIDE_DROP.id)
  const placeFile = (d: FileDrop) =>
    drop.run({ page: d.page, item: d.item as ItemId, props: d.props, at: d.at, shift: d.shift })
  const files = useFileDrop(e => paperAt(e) ?? NO_PAPER, placeFile)
  // Ctrl+V で貼ったファイルも、最後にポインタが在った所に置く（紙の外でも、はみ出て映らなくてもその所。ポインタが窓の中を動いていなければ、紙の左上に）
  useFilePasteAt(SLIDE_PASTE_CLIPBOARD.id, p => paperAt(p) ?? NO_PAPER, placeFile)
  // Ctrl+V で貼った写しは、最後にポインタが在った所に貼る（紙の外か、ポインタが窓の中を動いていなければ、写したときの位置に）
  const pasteAt = useCommand(SLIDE_PASTE_AT.id)
  useClipPasteAt(
    SLIDE_PASTE_CLIPBOARD.id,
    p => localAt(p) ?? NO_PAPER,
    (_clip, at) => pasteAt.run(at === NO_PAPER ? {} : { pointer: at }),
  )
  const finish = () => {
    drag.current = null
    setLive(null)
    setDrawn(null)
    setShift(null)
    setDragFrame(null)
  }
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || stage.pans) return
    const target = e.target as Element
    if (target.closest("[data-bar], textarea")) return
    e.currentTarget.focus({ preventScroll: true }) // 消すキーは、このビューが焦点を持つ間に効く
    const at = paperAt(e)
    if (!at) return
    const gripId = target.closest<HTMLElement>("[data-grip]")?.dataset.grip
    const pointEl = target.closest<HTMLElement>("[data-point]")
    const pressed = dragOnPress(
      catalog,
      {
        pointer: e.pointerId,
        at,
        // 大きさが項目で決まる形は、紙と同じく、ポインタから PLACE_OFFSET だけ左上を左上にして置く
        placeAt: placing && stamp ? (paperAt(e, PLACE_OFFSET) ?? at) : at,
        grip: gripId === undefined ? null : (GRIPS.find(g => g.id === gripId)?.grip ?? {}),
        point: pointEl ? Number(pointEl.dataset.point) : null,
        rotate: target.closest("[data-rotate]") !== null,
        item: target.closest<HTMLElement>("[data-item]")?.dataset.item ?? null,
        groupEdge: target.closest("[data-group-edge]") !== null,
        additive: modPressed(e),
      },
      {
        placing,
        shapes,
        selection: stage.selection,
        chosen,
        selected,
        can: { put: put.enabled, moveTo: moveTo.enabled, reshape: reshape.enabled, set: set.enabled },
      },
    )
    if (pressed.select) select(pressed.select)
    const d = pressed.drag
    if (!d) return
    if (d.kind !== "move" && d.kind !== "dragFrame") e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = d
    if (d.kind === "draw") setDrawn([d.start])
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (stamp && !drag.current) setHover(paperAt(e, PLACE_OFFSET))
    const d = drag.current
    if (d?.pointer !== e.pointerId) return
    if (e.buttons === 0) {
      finish()
      return
    }
    const at = paperAt(e)
    if (!at) return
    const by = { x: at.x - d.start.x, y: at.y - d.start.y }
    if (d.kind === "move") {
      if (!d.travelled && Math.hypot(by.x, by.y) < CLICK / stage.zoom) return
      d.travelled = true
      setShift({ ids: new Set(d.items.map(i => i.id)), by })
    } else if (d.kind === "dragFrame") {
      setDragFrame(spanOf(d.start, at))
    } else if (d.kind === "point") {
      // Shift で、となりの点から 45 度ずつの向きに丸める
      const around = pointsOnPaper(d.rect, d.rotation, d.points)
      const neighbour = around[d.index === 0 ? 1 : d.index - 1]
      const to = e.shiftKey && neighbour ? snappedTo45(neighbour, at) : at
      const moved = d.reframe({ rect: d.rect, rotation: d.rotation }, d.points, d.index, to, d.min)
      setLive({ item: d.item, rect: moved.rect, points: moved.points, rotation: moved.rotation })
    } else if (d.kind === "grip") {
      const keep = d.keep === "square" && !(e.ctrlKey || e.metaKey) ? "free" : d.keep
      const to = resizedRect(d.rect, d.rotation, d.grip, by, d.min, keep)
      setLive({ item: d.item, rect: to, withContent: isCorner(d.grip) && d.withContent })
    } else if (d.kind === "rotate") {
      const rotation = rotatedTo(d.rotation, d.center, d.start, at, e.shiftKey ? 15 : undefined)
      setLive({ item: d.item, rect: d.rect, rotation })
    } else {
      // なぞる点は、自由な線ならすべて、それ以外は始めと今の 2 つ
      // 楕円・長方形は、Ctrl か Command を押していれば正円・正方形になるよう、縦横の長い方に揃える
      const end = squarable(catalog, d.item) && (e.ctrlKey || e.metaKey) ? squaredEnd(d.start, at) : at
      const line = lineRuleOf(catalog, d.item)
      setDrawn(now => (line !== NOT_LINE && line.drawn === "free" ? [...(now ?? [d.start]), at] : [d.start, end]))
    }
  }
  // 離したときに置く間（スクラップルックから掴んで運んでいる間など）は、離した所に置く（紙と同じく、ポインタから PLACE_OFFSET だけ左上を左上にする。置けたかを見て終えるのは運ぶ側）
  const onRelease = usePlacesOnRelease()
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d && onRelease && placing && stamp) {
      const at = paperAt(e, PLACE_OFFSET)
      if (at) placeDrawn(placing, [at])
      return
    }
    if (d?.pointer !== e.pointerId) return
    const l = live
    const points = drawn
    const moved = shift
    const swept = dragFrame
    finish()
    if (d.kind === "move") {
      if (d.travelled && moved) {
        // 動かす物を全部、1 つの画面の履歴の段で動かす
        moveTo.run({ moves: movesBy(d.items, moved.by) })
      } else if (d.items.length > 1) select([d.click]) // 複数を選んでいて、動かさずに離したら、押した物だけを選ぶ
    } else if (d.kind === "dragFrame") {
      if (swept && Math.hypot(swept.w, swept.h) >= CLICK / stage.zoom) {
        select(sweptSelection(shapes, d.base, swept))
      }
    } else if (d.kind === "point" && l?.points) {
      const shape = shapes.find(s => s.id === d.item)
      if (shape) {
        // 点と枠は 1 つのコマンドで変える（画面の履歴は 1 段）。枠を変えない点（吹き出しの尾の先）は項目だけ
        const on = { props: shapeProps(shape), size: d.rect, catalog }
        if (d.reframe === KEEP_FRAME) set.run({ items: [d.item], props: movedHandleProps(shape.item, l.points, on) })
        else
          reshape.run({
            item: d.item,
            rect: roundRect(l.rect),
            withContent: false,
            props: { ...movedHandleProps(shape.item, l.points, on), rotation: l.rotation ? l.rotation : null },
          })
      }
    } else if (d.kind === "grip" && l)
      reshape.run({ item: d.item, rect: roundRect(l.rect), withContent: l.withContent === true })
    else if (d.kind === "rotate" && l && l.rotation !== undefined && l.rotation !== d.rotation)
      set.run({ items: [d.item], props: { rotation: l.rotation === 0 ? null : l.rotation } })
    else if (d.kind === "draw" && points) placeDrawn(d.item, points)
  }
  // なぞった点 points に、置こうとしているアイテム item を置く（なぞれていなければ、置くときの大きさで始めの点に置く）
  const placeDrawn = (item: ItemId, points: readonly Point[]) => {
    if (page === NO_PAGE) return
    const scale = initialScaleOf(catalog, page.type, item) ?? 1
    const placed = drawnPlacement(catalog, item, points, stage.zoom, scale, placingProps)
    if (!placed) return
    if (writesText(catalog, item)) typeNext.current = true
    put.run({ item, ...placed })
  }
  // アイテムを右クリックしたら、そのアイテムを選んで（選んだ物の 1 つなら選びはそのまま）メニューを開く。操作を受けている間の空き所なら、slide の空き所のメニューを開く
  const onContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    const local = localAt(e)
    const pointer = local ? { pointer: local } : {}
    const el = (e.target as Element).closest<HTMLElement>("[data-item]")
    const shape = el && shapes.find(s => s.id === el.dataset.item)
    if (!shape) {
      if (operable) openSlideMenu(e, pointer)
      return
    }
    if (!stage.selection.includes(shape.id)) select([shape.id])
    openMenu(e, { item: shape.id, ...pointer })
  }
  const onDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    // 押したときにポインタを捕まえているので、イベントの対象はレイヤーになる。押した位置の一番上のアイテムを引く
    const el = document
      .elementsFromPoint(e.clientX, e.clientY)
      .find((n): n is HTMLElement => n instanceof HTMLElement && n.dataset.item !== undefined)
    const shape = el && shapes.find(s => s.id === el.dataset.item)
    if (shape && writesText(catalog, shape.item) && set.enabled) {
      select([shape.id])
      setEditing(TEXT_EDIT)
    } else if (shape) {
      // 編集のダイアログを持つアイテムは、その 1 つを選んでダイアログを開く
      select([shape.id])
      edit.run({ item: shape.id })
    }
  }

  // 描く形（ドラッグの途中のアイテムは、動かした先の枠・角度で。角のつまみなら文字の大きさも）
  const shown = shownShapes(catalog, shapes, shift, live)
  const current = selected && shown.find(s => s.id === selected.id)
  // 複数を選んでいるとき: 全体を囲む四角と、バーに渡す物
  const group = groupOf(shown, stage.selection)
  // なぞる途中の見え方（大きさが項目で決まる形は、なぞらずに押した所に置くので出さない）
  const ghost = drawn && placing && !writesSize(catalog, placing) ? { item: placing, points: drawn } : null
  const item: SelectedItem | null = selectedItemOf(catalog, current)
  const stamped = stamp && hover && placing ? stampSize(catalog, placing, placingProps ?? {}) : NO_SIZE
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: 選ぶ・動かす・大きさを変える・回すのはポインタの操作で、キーの操作はコマンドとキーバインドが受ける
    <div
      ref={ref}
      className={styles.layer}
      tabIndex={-1}
      data-slide-layer={binder ? undefined : true}
      data-binder-background-layer={binder || undefined}
      data-key-scope={operable ? SLIDE_KEY_SCOPE.id : undefined}
      data-placing={placing !== null}
      data-stamp={stamp}
      data-active={operable}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={finish}
      onPointerLeave={() => setHover(null)}
      onDragOver={operable ? files.onDragOver : undefined}
      onDrop={operable ? files.onDrop : undefined}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
    >
      <PaperFrame stage={stage} className={styles.paper} aria-hidden="true">
        <div className={styles.clip}>
          <div className={styles.shifted} style={{ left: offset.x, top: offset.y }}>
            {shown.map(shape => (
              <SlideItem
                key={shape.id}
                shape={shape}
                zoom={stage.zoom}
                edit={{
                  editing: editing === shape.id,
                  found: litOf(shape.id),
                  onCommit: (text, grown) => {
                    if (stage.editing === ADDED_EDIT && stage.opened !== NOTHING_OPENED)
                      continueStep(stage.opened.outermost.id)
                    setEditing("none")
                    // 何も書かずに終えた文字枠は、何も言わずに消す（置いた直後なら、置いたことごと無かったことになる）
                    if (text === "") {
                      remove.run()
                      return
                    }
                    // 書いた文字と、文字に合わせて広げた枠は、1 つのコマンドで変える（画面の履歴は 1 段）
                    const props = text !== (shapeProps(shape).text ?? "") ? { text } : undefined
                    if (grown) reshape.run({ item: shape.id, rect: roundRect(grown), withContent: false, props })
                    else if (props) set.run({ items: [shape.id], props })
                  },
                }}
              />
            ))}
            {ghost && <Ghost ghost={ghost} zoom={stage.zoom} />}
            {hover && stamped !== NO_SIZE && (
              <div
                className={styles.stamp}
                style={{ left: hover.x, top: hover.y, width: stamped.w, height: stamped.h }}
                data-ghost
              />
            )}
          </div>
        </div>
        <div className={styles.shifted} style={{ left: offset.x, top: offset.y }}>
          {operable && item && !placing && !searching && editing === null && (
            <Selection item={item} zoom={stage.zoom} />
          )}
          {operable && group && !placing && !searching && (
            <GroupSelection rect={group.rect} subjects={group.subjects} />
          )}
          {dragFrame && (
            <div
              className={styles.dragFrame}
              style={{ left: dragFrame.x, top: dragFrame.y, width: dragFrame.w, height: dragFrame.h }}
            />
          )}
        </div>
      </PaperFrame>
    </div>
  )
}

// なぞっている途中の見え方: 文字枠は点線の四角、直線は線、自由な線はなぞった跡、矢印は引いた向き、ほかは置いたときと同じ見た目
function Ghost({ ghost, zoom }: { ghost: { item: ItemId; points: readonly Point[] }; zoom: number }) {
  const { item, points } = ghost
  const { View, tokens } = useSlideItemView(item)
  const catalog = useCoreCatalog()
  const a = points[0]
  const b = points.at(-1)
  if (!a || !b || points.length < 2) return null
  const stroke = { stroke: "var(--skin-accent)", strokeWidth: 2 / zoom, fill: "none", strokeDasharray: `${6 / zoom}` }
  const line = lineRuleOf(catalog, item)
  if (line !== NOT_LINE) {
    const at = line.drawn === "free" ? points : [a, b]
    return (
      <svg className={styles.ghost} aria-hidden="true" data-ghost>
        <polyline points={at.map(p => `${p.x},${p.y}`).join(" ")} {...stroke} />
      </svg>
    )
  }
  // 根元から先へ引いて置くアイテム（矢印）は、置いたときと同じく引いた向きに回して描く
  const along = placedAlong(catalog, item, a, b, true, 0)
  if (along !== NOT_PLACED_ALONG && View) {
    const { rect } = along
    return (
      <div
        style={{
          position: "absolute",
          left: rect.x,
          top: rect.y,
          width: rect.w,
          height: rect.h,
          transform: `rotate(${along.rotation}deg)`,
          pointerEvents: "none",
          ...tokens,
        }}
        data-ghost
      >
        <View id="" props={{ text: "" }} content={{}} zoom={zoom} hasChildren={false} size={{ w: rect.w, h: rect.h }} />
      </div>
    )
  }
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  // 箱の無い文字枠は、空の字では何も描かないので点線の四角
  const text = textItemRuleOf(catalog, item)
  const unseen = text !== NOT_TEXT_ITEM && text.look({ text: "" }).box === undefined
  if (!unseen && View) {
    // その種類のビュー（項目は既定のまま。字を書くアイテムは空の字）。線の色はプラグインのテーマキーなので、その範囲 tokens の中に描く
    return (
      <div style={{ position: "absolute", left: x, top: y, pointerEvents: "none", ...tokens }} data-ghost>
        <View
          id=""
          props={writesText(catalog, item) ? { text: "" } : {}}
          content={{}}
          zoom={zoom}
          hasChildren={false}
          size={{ w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }}
        />
      </div>
    )
  }
  return (
    <svg className={styles.ghost} aria-hidden="true" data-ghost>
      <rect x={x} y={y} width={Math.abs(a.x - b.x)} height={Math.abs(a.y - b.y)} {...stroke} />
    </svg>
  )
}
