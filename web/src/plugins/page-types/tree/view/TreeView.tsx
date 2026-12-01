// ツリーのビュー（プレゼンテーション tree）: プレゼンテーションのビューのレイヤー（book-content）が描く。紙の枠（PaperFrame。紙の面は下のレイヤーが描く）の中に、開いたページの根から伸びる木を描く
// （節の位置と線は layout.ts が伸びる向きから決める）。
// 画面のどこを右クリックしても、ツリーのメニュー（tree-context）を開く。編集の道具の間に節を右クリックすると、その節を選んで節のメニュー（node-context）を開く。
// 編集の道具の間は、選んでいる節（無ければ根）に印を付け、ほかを少し暗くし、押した節を選ぶ。選んでいる節がいつもビューの真ん中に来るように紙をずらす
// （編集の道具では 125%、ほかの道具では 100% に。選ぶ節が替わると紙の動きをなめらかにする）。
// 選んでいる節には＋（子・前と後ろの兄弟。中央の木の根は上下左右の子。ふだんは小さな点で、ポインタを近づけると＋の丸に開く）を出し、押すと空の節を足して、その場で編集し始める。ダブルクリック（と F2 のコマンド）でも編集し始める
// （根はページの設定のダイアログを開く）。節の形が下線でも、根は箱で描く。
// その場で編集中は、書いている字で節の大きさを決め直し、装飾を見たまま書く入力Form（base の RichInput）と、そのすぐ上に装飾のボックス（base の RichBar。太字と文字の色）を出す（押しても焦点は外れない）。キャプションは普通の太さで、装飾して描く。節の形が下線なら、入力Formと選んでいる印も下線で描く。1 行で描く節（伸びる・最大で固定）の入力Formは、キャプションの改行を ↵ の印で見せる（折り返す節は改行で行を分けたまま）。改行は AI が入れる物で、貼り付けた改行はどの節でも空白にする。Enter か入力Formの外を押すと確定、Escape で取り消す（確定と取り消しは in-place.ts のコマンド。入力Formは base の useInPlaceInput で、書いている字は TREE_DRAFT に置く）。空のまま終えた、キャプションの空の子は消す。
// 編集の道具の間は、根でない節を押して動かすとドラッグになり、落とした所で子孫ごと付け替える（落とす先は drag.ts が決める。節の写しがポインタに付き、元の節と子孫は薄く、
// 子として入る節には点線の枠、兄弟の間に入る所には線を出す）。押している間は、選んだ節を真ん中に持ってこない（離してから）。
// ドラッグの間は倍率を 100% にし、ポインタが端に近ければ紙をずらす（遠くの節にも落とせる）。終えたら編集の倍率に戻す。
// 足す・書き換える・付け替えるのが紙に入らないので断られたら、トーストで知らせる
import { Fragment, memo, type RefObject, useEffect, useMemo, useRef, useState } from "react"
import {
  NO_AREA,
  NO_PAGE,
  NO_PAPER,
  NO_STAGE,
  paperOf,
  placement,
  type Size,
  type StageView,
} from "../../../../plugin-api"
import {
  useActions,
  useAllowed,
  useCommand,
  useContextMenu,
  useCoreCatalog,
  useLatestPan,
  useMessages,
  usePerform,
  usePluginState,
  useResetPluginState,
  useSetPluginState,
  useShownPage,
  useStage,
  useStageArea,
} from "../../../../plugin-api/ui"
import {
  growOf,
  NO_DRAFT,
  NO_GROW,
  NO_HOLDER,
  pageContext,
  refusalMessage,
  settingValue,
  whenPerformed,
} from "../../../base"
import {
  NO_SWATCHES,
  NO_WRITING,
  NOT_COMPOSING,
  NOT_PRESSED,
  PaperFrame,
  RichBar,
  RichInput,
  type RichInputHandle,
  RichText,
  useAnchorRef,
  useFollowsSelection,
  useInPlaceInput,
  usePageTheme,
  usePaperDrag,
  useResize,
  useSwatches,
} from "../../../base/ui"
import { NODE_ADD, NODE_MOVE, NODE_UPDATE } from "../actions"
import { dropAt, subtreeIds } from "../drag"
import {
  ADDED_EDIT,
  addArgs,
  CAPTION_EDIT,
  centerShift,
  NODE_COLOR_PICK,
  nodeOf,
  type Plus,
  plusesOf,
  plusPoint,
  selectedIn,
  toolZoom,
  withCaption,
} from "../edit"
import { GROW } from "../grow"
import { TREE_DRAFT, TREE_EDIT_COMMIT, TREE_EDIT_KEY_SCOPE, writingCaption } from "../in-place"
import { kit } from "../kit"
import { editorWidth, type LaidNode, marksNewlines } from "../layout"
import { LINE_SHAPE, treePath } from "../line-shape"
import { treeRootOf } from "../node"
import { laidArea, laidOrigin, laidPage } from "../print"
import { NODE_SHAPE } from "../shape"
import { NODE_SIZE } from "../size"
import { TREE_FOCUS_RELEASED_STATE } from "../states"
import { EDIT_TOOL } from "../tools"
import { NODE_CONTEXT, NODE_FILL, TREE_CONTEXT, TREE_PAGE_SETTINGS_DIALOG } from "../tree"
import { NodeColorStand } from "./NodeColorStand"
import { nodePaint } from "./paint"
import styles from "./TreeView.module.css"

export function TreeView() {
  const stage = useStage()
  const openMenu = useContextMenu(TREE_CONTEXT)
  const ref = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<Size | null>(null)
  useResize(ref, setView)
  if (stage === NO_STAGE) return null
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: 右クリックのメニューはポインタの操作で、キーの操作はメニューとコマンドが受ける
    <div ref={ref} className={styles.tree} onContextMenu={e => openMenu(e, {})}>
      <Content stage={stage} view={view} area={ref} />
    </div>
  )
}

function Content({
  stage,
  view,
  area,
}: {
  stage: StageView
  view: Size | null
  area: RefObject<HTMLDivElement | null>
}) {
  const t = useMessages(kit)
  // 紙の大きさ（変わらなければ同じ物を渡し、紙をずらしただけでは木を描き直さない）
  const size = paperOf(stage)
  const w = size === NO_PAPER ? undefined : size.w
  const h = size === NO_PAPER ? undefined : size.h
  const paperSize = useMemo(() => (w !== undefined && h !== undefined ? { w, h } : null), [w, h])
  if (!paperSize) return null
  return (
    <PaperFrame stage={stage} role="img" aria-label={t("Paper")}>
      <Tree stage={stage} paper={paperSize} view={view} area={area} />
    </PaperFrame>
  )
}

const PLUS_NAMES = { child: "Add child", before: "Add sibling before", after: "Add sibling after" } as const
const TOWARDS_NAMES = {
  up: "Add child above",
  down: "Add child below",
  left: "Add child left",
  right: "Add child right",
} as const
// ＋の名前（中央の木の根の子の＋は、向きごと）
const plusName = (plus: Plus) =>
  plus.kind === "child" && plus.towards ? TOWARDS_NAMES[plus.towards] : PLUS_NAMES[plus.kind]

// 開いたページの木（根の無いページは何も描かない）
// area はステージの表示領域の要素（押した所を紙の座標に直すのに使う）。受け取るものが変わらなければ描き直さない（紙をずらしただけでは描き直さない）
const Tree = memo(function Tree({
  stage,
  paper,
  view,
  area,
}: {
  stage: StageView
  paper: Size
  view: Size | null
  area: RefObject<HTMLDivElement | null>
}) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const shownPage = useShownPage()
  const page = shownPage === NO_PAGE ? undefined : shownPage
  const perform = usePerform()
  const { select, setEditing, panStageBy, zoomStage, showToast, openDialog } = useActions()
  const anchor = useAnchorRef() // 節にアンカーを付ける（そばにスタンドを立てられる）
  // 変更を始めてよいか（動かす・書き換える・足す。認可ステップが止めていれば始めない）
  const where = page ? { page: page.id } : undefined
  // 選択に従う右サイドパネル（書いている伝言など）を出している間は、押しても動かさない
  const follows = useFollowsSelection()
  const movable = useAllowed(NODE_MOVE.id, where).ok && !follows
  const editable = useAllowed(NODE_UPDATE.id, where).ok
  const addable = useAllowed(NODE_ADD.id, where).ok
  // 画面からの足す・書き換えが断られた（画面が渡すページと節はあるので、認可ステップが止めたのでなければ、断られるのは紙に入らないとき）
  const refused = (done: Parameters<typeof refusalMessage>[1]) =>
    showToast({ kind: "warn", message: refusalMessage(catalog, done, kit.message("Does not fit on the paper")) })
  const openNodeMenu = useContextMenu(NODE_CONTEXT)
  const root = treeRootOf(page)
  const grow = settingValue(catalog, page ?? NO_HOLDER, GROW)
  const usingEdit = stage.tool === EDIT_TOOL.id
  const selected = root ? selectedIn(root, stage.selection) : null
  const swatches = useSwatches(usePageTheme(), NODE_FILL) // 節の色のスタンドに並べる色
  const picking = usingEdit && stage.editing === NODE_COLOR_PICK && selected !== null // 節の色を選んでいる
  const writing = writingCaption({ stage }) && selected !== null
  // キャプションの入力Form（書いている字は TREE_DRAFT）
  const caption = useInPlaceInput(kit, TREE_DRAFT, {
    target: selected ?? NO_WRITING,
    active: writing,
    keyScope: TREE_EDIT_KEY_SCOPE.id,
    commit: TREE_EDIT_COMMIT.id,
  })
  const editor = useRef<RichInputHandle>(null)
  // 節のドラッグ: 動かし始めたら、ポインタの所を中心に倍率を 100% にし（遠くの節にも落とせる）、終えたら編集の道具の倍率に戻す
  const drag = usePaperDrag(stage, area, {
    begin: p => zoomStage(1, p),
    end: () => zoomStage(toolZoom(true)),
  })
  const text = caption.text === NO_DRAFT ? null : caption.text
  const shown = root && selected && text !== null ? withCaption(root, selected, text) : root
  const shape = settingValue(catalog, page ?? NO_HOLDER, NODE_SHAPE)
  const lineShape = settingValue(catalog, page ?? NO_HOLDER, LINE_SHAPE)
  // ページの増やす向き（可変ページでなければ NO_GROW）
  const growing = page ? growOf(catalog, page) : NO_GROW
  // 印刷と同じ並べ方（print.ts の laidPage）で、書いている字を重ねた木を並べる
  const laid =
    page && shown
      ? laidPage(catalog, page, { setting: pageContext(catalog, page).setting, grow: growing }, shown)
      : null
  // 可変ページなら、節の外枠が入るだけ並べた印刷区画に空きを足した広さと、木全体をずらした印刷区画の数を、ステージに知らせる
  useStageArea(laid && growing !== NO_GROW ? laidArea(paper, growing, laid, true).size : NO_AREA, laidOrigin(laid))
  const at = laid?.nodes.find(n => n.id === selected)
  // 節のフォーカス（選んでいる節を中央に置き、そのほかを暗くする）を外している間か。背景編集モードに入ると外し（ページ全体を収める）、
  // 出てもそのまま（見え方は変えない）。節を選ぶか書き換え始めるか、ページを替えると戻る
  const focused = useFocus(stage, page?.id)
  useToolZoom(usingEdit, focused, zoomStage)
  useCentered(stage, usingEdit && focused && drag.state === NOT_PRESSED ? at : undefined, view, panStageBy)
  if (!page || !root || !laid || !selected) return null
  const tree = root
  const pageId = page.id

  // ＋: 空の節を足して選び、その場で編集し始める
  const add = (plus: Plus) => {
    const done = perform(NODE_ADD.id, addArgs(plus), { page: pageId })
    if (!done.ok) return refused(done)
    // 常駐へ送ったなら、常駐が足したあとで選ぶ
    whenPerformed(done, made => {
      const id = made.nodes[0]?.id
      if (!id) return refused({ reason: "refused" })
      select([id])
      setEditing(ADDED_EDIT)
    })
  }
  const { nodes, lines } = laid
  // 書いている節の入力Formで、改行を ↵ の印にするか（節の大きさの選び方。根と、選び方を持たない子はページの選び方）
  const pageSize = settingValue(catalog, page, NODE_SIZE)
  const marks = marksNewlines(selected === tree.id ? pageSize : (nodeOf(tree, selected)?.size ?? pageSize))
  // ドラッグで動かしている節（押しただけでまだ動かしていなければ null）と、落とす先
  const dragging = drag.state !== NOT_PRESSED && drag.state.moved ? drag.state : null
  const moving = dragging ? subtreeIds(nodeOf(tree, dragging.id) ?? { id: dragging.id, caption: "" }) : null
  const drop = dragging ? dropAt(tree, grow, nodes, dragging.id, dragging.at) : null
  const ghost = dragging && nodes.find(n => n.id === dragging.id)
  drag.onDrop.current = (node, at) => {
    const target = dropAt(tree, grow, nodes, node, at)
    if (!target) return
    const { mark: _mark, ...where } = target
    const moved = perform(NODE_MOVE.id, { node, ...where }, { page: pageId })
    if (!moved.ok) refused(moved)
  }
  return (
    <>
      <svg className={styles.lines} width={paper.w} height={paper.h} aria-hidden="true">
        {lines.map(l => (
          <path key={`${l.from.x},${l.from.y}-${l.to.x},${l.to.y}`} d={treePath(l, lineShape)} />
        ))}
      </svg>
      {nodes.map(n => (
        // biome-ignore lint/a11y/noStaticElementInteractions: 節はポインタで選び・編集し始め、キーの操作はコマンドが受ける
        <div
          key={n.id}
          ref={anchor(n.id)}
          className={styles.node}
          data-node={n.id}
          data-root={n.id === tree.id}
          data-shape={n.id === tree.id ? "box" : shape}
          data-selected={usingEdit && focused && n.id === selected}
          data-dragging={moving?.has(n.id) === true}
          data-drop={drop?.mark.kind === "into" && drop.mark.node === n.id}
          style={{ left: n.x, top: n.y, width: n.w, height: n.h, ...nodePaint(n.color) }}
          onPointerDown={e => {
            if (e.button !== 0 || !usingEdit) return
            caption.settle() // 入力Formが外れるより先に選びが替わるので、ここで確定する
            select([n.id])
            if (n.id !== tree.id && movable) drag.start(n, e.clientX, e.clientY)
          }}
          onContextMenu={e => {
            if (!usingEdit) return
            caption.settle()
            select([n.id])
            openNodeMenu(e, {})
          }}
          onDoubleClick={() => {
            if (!usingEdit) return
            select([n.id])
            if (n.id === tree.id) openDialog(TREE_PAGE_SETTINGS_DIALOG.id, { page: pageId })
            else if (editable) setEditing(CAPTION_EDIT)
          }}
        >
          {/* 編集している節の字は描かない（下線の形の入力Formは地が透けるので、字がダブって見える） */}
          {!(writing && n.id === selected) && <NodeText node={n} />}
        </div>
      ))}
      {ghost && dragging && (
        <div
          className={`${styles.node} ${styles.ghost}`}
          data-root={false}
          data-shape={shape}
          style={{
            left: dragging.at.x - dragging.grab.x,
            top: dragging.at.y - dragging.grab.y,
            width: ghost.w,
            height: ghost.h,
            ...nodePaint(ghost.color),
          }}
        >
          <NodeText node={ghost} />
        </div>
      )}
      {drop?.mark.kind === "between" && (
        <div
          data-drop-line
          className={styles.dropLine}
          style={{
            left: Math.min(drop.mark.from.x, drop.mark.to.x) - 1,
            top: Math.min(drop.mark.from.y, drop.mark.to.y) - 1,
            width: Math.abs(drop.mark.to.x - drop.mark.from.x) + 2,
            height: Math.abs(drop.mark.to.y - drop.mark.from.y) + 2,
          }}
        />
      )}
      {usingEdit && focused && at && !dragging && (
        // 選んでいる節のほかを少し暗くする（節の周りに大きな影を落とす）
        <div data-spotlight className={styles.spotlight} style={{ left: at.x, top: at.y, width: at.w, height: at.h }} />
      )}
      {picking && swatches !== NO_SWATCHES && (
        <NodeColorStand
          page={pageId}
          node={selected}
          isRoot={selected === tree.id}
          color={selected === tree.id ? tree.color : nodeOf(tree, selected)?.color}
          swatches={swatches}
        />
      )}
      {writing && at && <RichBar target={editor} className={styles.editorBar} style={{ left: at.x, top: at.y }} />}
      {writing && at && (
        <RichInput
          ref={editor}
          {...caption.input}
          className={styles.editor}
          data={{ ...caption.input.data, "data-shape": selected === tree.id ? "box" : shape }}
          label={t("Caption")}
          value={text ?? at.caption}
          newlineMarks={marks}
          style={{
            left: at.x,
            top: at.y,
            width: editorWidth(
              (caption.composing !== NOT_COMPOSING ? caption.composing : text) ?? at.caption,
              at.w,
              marks,
            ),
            height: at.h,
          }}
        />
      )}
      {usingEdit && focused && addable && !writing && !dragging && at && (
        <Pluses at={at} pluses={plusesOf(tree, grow, selected)} onAdd={add} />
      )}
    </>
  )
})

// 選んでいる節 at の＋（子・前と後ろの兄弟。押すと onAdd）
function Pluses({ at, pluses, onAdd }: { at: LaidNode; pluses: readonly Plus[]; onAdd: (plus: Plus) => void }) {
  const t = useMessages(kit)
  return pluses.map(plus => {
    const p = plusPoint(at, plus.side)
    return (
      <button
        key={`${plus.kind}-${plus.side}`}
        type="button"
        className={styles.plus}
        aria-label={t(plusName(plus))}
        title={t(plusName(plus))}
        style={{ left: p.x, top: p.y }}
        onPointerDown={e => e.stopPropagation()}
        onClick={() => onAdd(plus)}
      >
        <span className={styles.plusMark}>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M5 1V9M1 5H9" />
          </svg>
        </span>
      </button>
    )
  })
}

// 節のキャプションと、根の本文（描くときだけ）
export function NodeText({ node: n }: { node: LaidNode }) {
  return (
    <>
      {n.lines.map((line, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 行は折り返した順の並びで、並べ替えない
        <Fragment key={i}>
          {i > 0 && "\n"}
          <RichText line={line} />
        </Fragment>
      ))}
      {n.body && (
        <div className={styles.body}>
          {n.body.map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 行は折り返した順の並びで、並べ替えない
            <div key={i}>
              <RichText line={line} />
            </div>
          ))}
        </div>
      )}
    </>
  )
}

// 節のフォーカスが付いているか。背景編集モードに入ると外し、ページ全体を収める（出ても外れたまま、見え方も変えない）。
// 選びが空でなくなる（節を選ぶ）・節の書き換えを始める・ページが替わると、付いた状態に戻る
function useFocus(stage: StageView, page: string | undefined): boolean {
  const released = usePluginState(kit, TREE_FOCUS_RELEASED_STATE)
  const writeFocus = useSetPluginState(kit, TREE_FOCUS_RELEASED_STATE)
  const resetFocus = useResetPluginState(kit, TREE_FOCUS_RELEASED_STATE)
  const fit = useCommand("@matomezu/base:zoom-fit")
  const background = stage.edits === "slide"
  const items = stage.edits === "items"
  const selecting = stage.selection.length > 0
  const editing = stage.editing !== "none"
  const fitRef = useRef(fit)
  fitRef.current = fit
  const was = useRef(page)
  // biome-ignore lint/correctness/useExhaustiveDependencies: ページが替わったときだけ戻す
  useEffect(() => {
    if (was.current === page) return
    was.current = page
    resetFocus()
  }, [page])
  // ページを替えて入るとき（ページの右クリックのメニュー）は、替えたあとに外すので、この順
  // biome-ignore lint/correctness/useExhaustiveDependencies: 入ったときだけ外す
  useEffect(() => {
    if (!background) return
    writeFocus(true)
    fitRef.current.run()
  }, [background])
  useEffect(() => {
    if (items && released && (selecting || editing)) resetFocus()
  }, [items, released, selecting, editing, resetFocus])
  return !released && !background
}

// 道具が替わったら（初めて描くときも）、道具の倍率にする（edit.ts の toolZoom）
// （節のフォーカスを外している間は、見え方を変えない。付き直したら、道具の倍率にする）
function useToolZoom(usingEdit: boolean, focused: boolean, zoomStage: (zoom: number) => void) {
  useEffect(() => {
    if (focused) zoomStage(toolZoom(usingEdit))
  }, [usingEdit, focused, zoomStage])
}

// 紙の上の四角 rect（無ければ何もしない）の真ん中が、大きさ view のビューの真ん中に来るように紙をずらす（紙の端では、ずらせる所まで）。
// 節のフォーカスが付き直したとき（rect が無い所から有る所に替わったとき）は、同じ描き直しで道具の倍率にする操作が出るので、
// その倍率が反映された次の描き直しで中央に置く（倍率が替わると、見えている中心がずれるため）
function useCentered(
  stage: StageView,
  rect: { x: number; y: number; w: number; h: number } | undefined,
  view: Size | null,
  panStageBy: (dx: number, dy: number) => void,
) {
  const latest = useRef(stage)
  latest.current = stage
  const latestPan = useLatestPan()
  const { x, y, w, h } = rect ?? {}
  const [regained, setRegained] = useState(0)
  const waiting = useRef(false)
  const zoomed = useRef(stage.zoom)
  const timer = useRef(0)
  const had = useRef(false)
  const centerNow = useRef<() => void>(() => {})
  centerNow.current = () => {
    const pan = latestPan()
    const at = pan === NO_STAGE ? NO_PAPER : placement({ ...latest.current, pan })
    if (
      x === undefined ||
      y === undefined ||
      w === undefined ||
      h === undefined ||
      !view?.w ||
      !view.h ||
      at === NO_PAPER
    )
      return
    const shift = centerShift({ x, y, w, h }, view, at)
    if (shift) panStageBy(shift.dx, shift.dy)
  }
  const isNone = rect === undefined
  // 付き直したときだけ、倍率が反映された描き直しを待つ（道具の倍率が今と同じなら倍率は替わらないので、少し待って待つのをやめる）
  useEffect(() => {
    if (!isNone && !had.current) {
      waiting.current = true
      zoomed.current = latest.current.zoom
      setRegained(n => n + 1)
      timer.current = window.setTimeout(() => {
        waiting.current = false
      }, 300)
    }
    had.current = !isNone
  }, [isNone])
  useEffect(() => () => window.clearTimeout(timer.current), [])
  // biome-ignore lint/correctness/useExhaustiveDependencies: 位置が替わったときだけ中央に置く（倍率の操作では置き直さない）
  useEffect(() => {
    centerNow.current()
  }, [x, y, w, h, view, panStageBy, latestPan, isNone])
  // biome-ignore lint/correctness/useExhaustiveDependencies: 付き直したあとの描き直しと、倍率が替わったときに、中央に置く
  useEffect(() => {
    if (!waiting.current) return
    centerNow.current()
    if (latest.current.zoom !== zoomed.current) waiting.current = false
  }, [regained, stage.zoom])
}
