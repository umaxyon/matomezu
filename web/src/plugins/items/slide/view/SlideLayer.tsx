// slide のレイヤー（スロット book-layers に置くウィジェット）: 紙の枠の中に、開いたページの slide のアイテムを重ねの順に描き、選ぶ・動かす・大きさを変える・回す・置く・文字の書き換えを受ける。
// ページのタイプが slide を選んでいるブックだけで描く（選んでいなければ何も出さない）。ポインタを受けるのは、アイテムと選んだ物のつまみ・バーの上と、置こうとしている間の紙の上、
// 置けるアイテムが slide だけのタイプでは何も無い所も（選びを外す）。それ以外はステージ（と下のレイヤー）へ通す。
// アイテムは書いた位置と大きさ（紙の左上から。負でも、紙より大きくてもよい）に置き、角度（rotation）は枠の中心でかける。紙の外にはみ出た部分は切る（切るのはアイテムを描く所だけで、選んだ物のつまみは切らない）。
// 置こうとしている間は、紙の上でドラッグした四角（直線は線）に置く。直線と矢印は、Shift で 15 度ずつの向きに丸める（置いたあとに端の点を動かすときも）。押しただけなら、そのアイテムの置くときの大きさで押した所に置く。文字枠を置いたら、そのまま文字を打てる。
// 大きさが項目で決まる形（スクラップトレイから置くスクラップ）は、なぞらずに、押した所にその項目のまま置く。
// アイテムを押すと選び、ドラッグで動かす。何も無い所からのドラッグ枠と、Ctrl（Mac は Command）か Shift を押しながらの押しで複数を選び、選んだ物は全体を囲む点線の枠で一緒に動かす（大きさ・回すつまみは 1 つを選んだときだけ）。右クリックでメニュー（@matomezu/slide:item-context）を開く。選んだアイテムは 8 つのつまみで大きさを変え（角は枠と文字を一緒に、辺は幅か高さだけ）、
// 右上の角の斜め外のつまみで回す（Shift で 15 度ずつ。回せる形だけ）。比を保つ形（base の stretch が ratio。スクラップ）は角のつまみだけで、比を保って大きさを変える。文字枠と吹き出しの角も比を保って字ごと拡大し、箱の無い文字枠は角のつまみだけを出す。拡大率を持つ形（テキストレンジ・シェイプ）は、角のつまみで中身ごと拡大し、辺のつまみで枠を変える。文字枠はダブルクリックで文字を書き換える（外を押すと決め、Escape でやめる）。編集のダイアログを持つアイテムは、ダブルクリックでそのダイアログを開く（slide-edit）。
// ポインタの押す・動かす・離すは slide-pointer.tsx、外から落とす・貼るは slide-drop.tsx、なぞる途中の見え方は Ghost.tsx。ドラッグの途中の様子はフックに持ち、離したときに 1 回だけコマンドを呼ぶ（元に戻すのも 1 回）
import { useRef } from "react"
import {
  type ItemPage,
  NO_PAGE,
  NO_PLACING,
  NO_PROPS,
  NO_STAGE,
  NOTHING_OPENED,
  openedPage,
  pageType,
  type StageView,
  slideIsBackground,
  slideOf,
} from "../../../../plugin-api"
import {
  isEditable,
  useActions,
  useBinderBackgroundPage,
  useCommand,
  useContextMenu,
  useCoreCatalog,
  useShownPage,
  useStage,
} from "../../../../plugin-api/ui"
import { binderBackgroundLaidOf, NO_SIZE, paperSize, slideOffsetOf, writesSize } from "../../../base"
import { PaperFrame, useContentHidden, useSearchLit, useSearchOpen } from "../../../base/ui"
import { SLIDE_DELETE, SLIDE_EDIT, SLIDE_RESHAPE, SLIDE_SET } from "../commands"
import { writesText } from "../item-rules"
import { groupOf, isBareText, selectedItemOf, shownShapes, stampSize } from "../layer"
import { shapeProps, sizedShapes } from "../rect"
import {
  ADDED_EDIT,
  SLIDE_CONTEXT,
  SLIDE_CURVE_KEY_SCOPE,
  SLIDE_ITEM_CONTEXT,
  SLIDE_KEY_SCOPE,
  TEXT_EDIT,
} from "../scope"
import { Ghost } from "./Ghost"
import { GroupSelection, type SelectedItem, Selection } from "./Selection"
import { SlideItem } from "./SlideItem"
import styles from "./SlideLayer.module.css"
import { useSlideDropPaste } from "./slide-drop"
import { useLayerPoints, useSlidePointer } from "./slide-pointer"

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
  const { select, setEditing, continueStep } = useActions()
  const reshape = useCommand(SLIDE_RESHAPE.id)
  const set = useCommand(SLIDE_SET.id)
  const edit = useCommand(SLIDE_EDIT.id)
  const remove = useCommand(SLIDE_DELETE.id)
  const openMenu = useContextMenu(SLIDE_ITEM_CONTEXT)
  const openSlideMenu = useContextMenu(SLIDE_CONTEXT)
  const ref = useRef<HTMLDivElement>(null)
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

  const { localAt, paperAt } = useLayerPoints(ref, offset)
  const files = useSlideDropPaste({ localAt, paperAt })
  const paper = page === NO_PAGE ? { w: 0, h: 0 } : paperSize(catalog, page)
  const pointer = useSlidePointer({
    stage,
    page,
    paper,
    shapes,
    chosen,
    selected,
    placing,
    stamp,
    placingProps,
    paperAt,
  })
  const { live, drawn, hover, shift, dragFrame, pen, penJoin, penHover, drawingCurve } = pointer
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
    // 文字を書き換えている間の、入力Form の中のダブルクリックは、語を選ぶ操作として入力Form に任せる
    if (e.target instanceof Element && isEditable(e.target)) return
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
  const ghost =
    drawingCurve && placing
      ? { item: placing, points: pen?.map(p => p.at) ?? [], pen: pen ?? [], join: penJoin, hover: penHover }
      : drawn && placing && !writesSize(catalog, placing)
        ? { item: placing, points: drawn }
        : null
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
      data-key-scope={drawingCurve ? SLIDE_CURVE_KEY_SCOPE.id : operable ? SLIDE_KEY_SCOPE.id : undefined}
      data-placing={placing !== null}
      data-stamp={stamp}
      data-active={operable}
      onPointerDown={pointer.onPointerDown}
      onPointerMove={pointer.onPointerMove}
      onPointerUp={pointer.onPointerUp}
      onPointerCancel={pointer.onPointerCancel}
      onPointerLeave={pointer.onPointerLeave}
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
                  onCommit: (text, grown, tail) => {
                    if (stage.editing === ADDED_EDIT && stage.opened !== NOTHING_OPENED)
                      continueStep(stage.opened.outermost.id)
                    setEditing("none")
                    // 空のまま終えた箱の無い文字枠は、何も言わずに消す（置いた直後なら、置いたことごと無かったことになる）
                    if (text === "" && isBareText(catalog, shape)) {
                      remove.run()
                      return
                    }
                    // 書いた文字と、文字に合わせて広げた枠は、1 つのコマンドで変える（画面の履歴は 1 段）
                    const props = text !== (shapeProps(shape).text ?? "") ? { text } : undefined
                    if (grown)
                      reshape.run({
                        item: shape.id,
                        rect: grown,
                        withContent: false,
                        props: tail ? { ...props, tail } : props,
                      })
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
