// シーケンス図のビュー（プレゼンテーション sequence）: 紙の枠の中に、並べたとおりの絵（SequenceLayoutView.tsx）を描き、その上に押せる所（hits.ts）を重ねる。
// 編集の道具の間は、
// - 押した物を選ぶ（Shift を押しながらなら、同じ並びの続いた範囲）。ダブルクリックで字をその場で書き始める
// - 選んだシーケンスステップの上下に、矢印を足す＋を出す。一番右の名前の箱の横に、ライフラインを足す＋を出す
// - 縦の線の上にポインタが来ると＋を出し、そこからほかの縦の線へ引くと矢印を足す（同じ線で離すか、押すだけなら自分への矢印）
// - シーケンスステップを上下に動かすと順番が、名前の箱を左右に動かすと並びが替わる。選んだ矢印の端のつまみを動かすと、出る所・届く所が替わる
// 書いている間は、その字で並べ直す。紙に入らず断られたら、トーストで知らせる
import { memo, type RefObject, useMemo, useRef, useState } from "react"
import {
  NO_AREA,
  NO_PAGE,
  NO_PAPER,
  NO_STAGE,
  NOT_EDITING,
  type Point,
  paperOf,
  type Rect,
  type Size,
  type StageView,
} from "../../../../plugin-api"
import {
  useActions,
  useAllowed,
  useCommand,
  useContextMenu,
  useCoreCatalog,
  useMessages,
  usePerform,
  usePluginState,
  useResetPluginState,
  useShownPage,
  useStage,
  useStageArea,
} from "../../../../plugin-api/ui"
import { growOf, NO_DRAFT, NO_GROW, pageContext, whenPerformed } from "../../../base"
import {
  NO_SWATCHES,
  NO_WRITING,
  NOT_COMPOSING,
  NOT_PRESSED,
  PaperFrame,
  RichBar,
  RichInput,
  type RichInputHandle,
  Stand,
  useAnchorRef,
  useInPlaceInput,
  usePageTheme,
  usePaperDrag,
  useResize,
  useSearchLit,
  useSearchOpen,
  useSwatches,
} from "../../../base/ui"
import { LIFELINE_MOVE, LIFELINE_UPDATE, STEP_ADD, STEP_MOVE, STEP_UPDATE, STEP_WRAP } from "../actions"
import { ARROW_ADD, fitRefusal, LIFELINE_NEW } from "../commands"
import { emptyFrame, enclosed, FRAME_DRAW, type FrameKind, frameDrawn } from "../frame-draw"
import { SEQUENCE_DRAFT, SEQUENCE_EDIT_COMMIT, SEQUENCE_EDIT_KEY_SCOPE, writingCaption } from "../in-place"
import { kit } from "../kit"
import { laidArea, laidPage, SELF_H, type Slot } from "../layout"
import {
  ADDED_EDIT,
  CAPTION_EDIT,
  LOOK_PICK,
  lifelineAt,
  lifelineDropX,
  lifelineIndexAt,
  moveArgs,
  newArrow,
  rangeTo,
  selectedIn,
  slotAt,
} from "../select"
import { LIFELINE_CONTEXT, NAME_FILL, PICTURE_FILL, SEQUENCE_CONTEXT, STEP_CONTEXT } from "../sequence"
import { isArrow, sequenceOf } from "../steps"
import { captionOf, withCaption } from "../texts"
import { EDIT_TOOL } from "../tools"
import { frameOf, type Hit, hitsOf } from "./hits"
import { LookStand } from "./LookStand"
import { SequenceLayoutView } from "./SequenceLayoutView"
import styles from "./SequenceView.module.css"
import { useKeptInView } from "./useKeptInView"

export function SequenceView() {
  const t = useMessages(kit)
  const stage = useStage()
  const openMenu = useContextMenu(SEQUENCE_CONTEXT)
  const ref = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<Size | null>(null)
  useResize(ref, setView)
  // 紙の大きさ（変わらなければ同じ物を渡し、紙をずらしただけでは図を描き直さない）
  const size = stage === NO_STAGE ? NO_PAPER : paperOf(stage)
  const w = size === NO_PAPER ? undefined : size.w
  const h = size === NO_PAPER ? undefined : size.h
  const paper = useMemo(() => (w !== undefined && h !== undefined ? { w, h } : null), [w, h])
  if (stage === NO_STAGE) return null
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: 右クリックのメニューはポインタの操作で、キーの操作はメニューとコマンドが受ける
    <div ref={ref} className={styles.view} onContextMenu={e => openMenu(e, {})}>
      {paper && (
        <PaperFrame stage={stage} role="img" aria-label={t("Paper")}>
          <Body stage={stage} paper={paper} view={view} area={ref} />
        </PaperFrame>
      )}
    </div>
  )
}

// 動かしている物: 名前の箱・シーケンスステップ・選んだ矢印の端・縦の線の＋から引く矢印・囲む範囲（id は囲みの種類、from は引き始めた所）
type Press =
  | { kind: "lifeline" | "step"; id: string }
  | { kind: "end"; id: string; end: "from" | "to" }
  | { kind: "pull"; id: string; slot: Slot }
  | { kind: "frame"; id: FrameKind; from: Point }

const Body = memo(function Body({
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
  const { select, setEditing, panStageBy, showToast } = useActions()
  const anchor = useAnchorRef() // 物にアンカーを付ける（そばにスタンドを立てられる）
  const openLifelineMenu = useContextMenu(LIFELINE_CONTEXT)
  const openStepMenu = useContextMenu(STEP_CONTEXT)
  const addBelow = useCommand(ARROW_ADD.id)
  const addLifeline = useCommand(LIFELINE_NEW.id)
  // 変更を始めてよいか（認可ステップが止めていれば始めない）
  const where = page ? { page: page.id } : undefined
  const addable = useAllowed(STEP_ADD.id, where).ok
  const wrappable = useAllowed(STEP_WRAP.id, where).ok
  const editable = useAllowed(STEP_UPDATE.id, where).ok
  const movable = useAllowed(STEP_MOVE.id, where).ok
  const lifelineEditable = useAllowed(LIFELINE_UPDATE.id, where).ok
  const lifelineMovable = useAllowed(LIFELINE_MOVE.id, where).ok
  const refused = (done: Parameters<typeof fitRefusal>[1]) => showToast(fitRefusal(catalog, done))

  const data = sequenceOf(page)
  const usingEdit = stage.tool === EDIT_TOOL.id
  const selected = data && selectedIn(data, stage.selection)
  const drawn = frameDrawn(usePluginState(kit, FRAME_DRAW), stage, page?.id ?? NO_PAGE) // 引いて置く囲みの種類
  const endDraw = useResetPluginState(kit, FRAME_DRAW)
  const pictured = selected?.kind === "lifeline" && selected.lifeline.picture !== undefined
  const swatches = useSwatches(usePageTheme(), pictured ? PICTURE_FILL : NAME_FILL) // 色のスタンドに並べる色
  const writing = writingCaption({ stage }) && selected !== undefined
  const caption = useInPlaceInput(kit, SEQUENCE_DRAFT, {
    target: selected?.id ?? NO_WRITING,
    active: writing,
    keyScope: SEQUENCE_EDIT_KEY_SCOPE.id,
    commit: SEQUENCE_EDIT_COMMIT.id,
    multiline: selected?.kind === "lifeline", // 名前は Shift+Enter で改行できる（Enter は確定）
  })
  const editor = useRef<RichInputHandle>(null)
  // 装飾のボックスを立てる所（書いている入力Form の要素）
  const editorAt = useMemo(
    () => ({
      get current() {
        return editor.current?.element ?? null
      },
    }),
    [],
  )
  const drag = usePaperDrag(stage, area)
  const [press, setPress] = useState<Press | null>(null)
  const dropped = useRef(false) // ＋を引いて離したか（続いて来る click で、もう 1 つ足さない）
  const [hover, setHover] = useState<{ lifeline: string; slot: Slot } | null>(null) // ポインタのある縦の線と、足す所

  const text = caption.text === NO_DRAFT ? null : caption.text
  const shown = data && selected && writing && text !== null ? withCaption(data, selected.id, text) : data
  const growing = page ? growOf(catalog, page) : NO_GROW
  const laid =
    page && shown
      ? laidPage(catalog, page, { setting: pageContext(catalog, page).setting, grow: growing }, shown)
      : null
  // 可変ページなら、図が入るだけ並べた印刷区画に空きを足した広さをステージに知らせる
  useStageArea(laid && growing !== NO_GROW ? laidArea(paper, growing, laid, true).size : NO_AREA)
  const hits = laid ? hitsOf(laid) : []
  const frame = laid && selected ? frameOf(laid, hits, selected.id) : undefined
  useKeptInView(
    stage,
    usingEdit ? selected?.id : undefined,
    hits.find(h => h.id === selected?.id)?.rect,
    view,
    panStageBy,
  )
  const litOf = useSearchLit(page?.id ?? NO_PAGE)
  const searching = useSearchOpen() // 検索ダイアログを開いている間は、選びの枠を出さない
  if (!page || !data || !laid) return null
  const pageId = page.id

  const begin = (e: { clientX: number; clientY: number }, next: Press, at: Point) => {
    dropped.current = false
    setPress(next)
    drag.start({ id: next.id, ...at }, e.clientX, e.clientY)
  }
  // 断られたら知らせる
  const told = (done: { ok: true } | ({ ok: false } & Parameters<typeof fitRefusal>[1])) => {
    if (!done.ok) refused(done)
  }
  // 矢印を足して選び、続けて字を書き始める
  const add = (args: NonNullable<ReturnType<typeof newArrow>>) => {
    setHover(null)
    const done = perform(STEP_ADD.id, args, { page: pageId })
    if (!done.ok) return refused(done)
    whenPerformed(done, made => {
      const id = made.steps[0]?.id
      if (!id) return
      select([id])
      setEditing(ADDED_EDIT)
    })
  }
  // 引いた範囲を囲む（何にも触れていなければ、空の囲みを置く）。続けて字を書き始める
  const enclose = (kind: FrameKind, y1: number, y2: number) => {
    const to = enclosed(data, laid, y1, y2)
    if (!to) return
    endDraw()
    const write = (id: string | undefined) => {
      if (!id) return
      select([id])
      setEditing(ADDED_EDIT)
    }
    if ("steps" in to) {
      const done = perform(STEP_WRAP.id, { steps: to.steps, kind }, { page: pageId })
      if (!done.ok) return refused(done)
      return whenPerformed(done, made => write(made.sections[0] ?? made.step))
    }
    const { into, index } = to.slot
    const args = { ...(into === undefined ? {} : { into }), index, steps: [emptyFrame(kind)] }
    const done = perform(STEP_ADD.id, args, { page: pageId })
    if (!done.ok) return refused(done)
    whenPerformed(done, made => write(made.steps[0]?.sections?.[0]?.id ?? made.steps[0]?.id))
  }
  const pull = (from: string, to: string, slot: Slot) =>
    add({
      ...(slot.into === undefined ? {} : { into: slot.into }),
      index: slot.index,
      steps: [{ kind: "call", from, to }],
    })

  const dragging = drag.state !== NOT_PRESSED && drag.state.moved && press ? { ...press, at: drag.state.at } : null
  const slot = dragging?.kind === "step" ? slotAt(data, laid.slots, dragging.at.y, dragging.id) : undefined
  const target =
    dragging?.kind === "end" || dragging?.kind === "pull" ? lifelineAt(laid.heads, dragging.at.x) : undefined
  drag.onDrop.current = (id, at) => {
    dropped.current = true
    if (press?.kind === "frame") {
      if (drawn) enclose(drawn, press.from.y, at.y) // 引く間に Escape でやめたら、何もしない
    } else if (press?.kind === "lifeline") {
      const index = lifelineIndexAt(laid.heads, id, at.x)
      if (index !== data.lifelines.findIndex(l => l.id === id))
        told(perform(LIFELINE_MOVE.id, { lifeline: id, index }, { page: pageId }))
    } else if (press?.kind === "step") {
      const to = slotAt(data, laid.slots, at.y, id)
      const args = to && moveArgs(data, id, to)
      if (args) told(perform(STEP_MOVE.id, { step: id, ...args }, { page: pageId }))
    } else if (press) {
      const lifeline = lifelineAt(laid.heads, at.x)
      if (!lifeline) return
      if (press.kind === "pull") pull(press.id, lifeline, press.slot)
      else if (press.kind === "end")
        told(perform(STEP_UPDATE.id, { step: press.id, [press.end]: lifeline }, { page: pageId }))
    }
  }

  const hitProps = (hit: Hit) => ({
    [`data-${hit.kind}`]: hit.id,
    "data-selected": usingEdit && stage.selection.includes(hit.id),
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0 || !usingEdit) return
      caption.settle() // 入力Formが外れるより先に選びが替わるので、ここで確定する
      select(e.shiftKey && hit.kind === "step" ? rangeTo(data, stage.selection, hit.id) : [hit.id])
      if (hit.kind !== "section" && (hit.kind === "lifeline" ? lifelineMovable : movable))
        begin(e, { kind: hit.kind, id: hit.id }, hit.rect)
    },
    onContextMenu: (e: React.MouseEvent) => {
      if (!usingEdit) return
      caption.settle()
      if (!stage.selection.includes(hit.id)) select([hit.id])
      if (hit.kind === "lifeline") openLifelineMenu(e, {})
      else openStepMenu(e, {})
    },
    onDoubleClick: () => {
      if (!usingEdit || !(hit.kind === "lifeline" ? lifelineEditable : editable)) return
      const alt = selected?.kind === "step" && selected.step.kind === "alt" ? selected.step.sections[0] : undefined
      select([alt?.id ?? hit.id])
      setEditing(CAPTION_EDIT)
    },
  })

  const heads = laid.heads
  const top = heads[0] ? heads[0].y + heads[0].h : 0
  const last = heads.at(-1)
  const idle = usingEdit && !drawn && !dragging && !writing && !searching && stage.editing === NOT_EDITING
  const at = hits.find(h => h.id === selected?.id)
  const arrow =
    selected?.kind === "step" && isArrow(selected.step) ? laid.arrows.find(a => a.id === selected.id) : undefined
  const row = selected?.kind === "step" ? laid.rows.find(r => r.id === selected.id) : undefined
  const box = (r: Rect) => ({ left: r.x, top: r.y, width: r.w, height: r.h })
  // ＋を置く横の位置（選んだ矢印・補足の真ん中、囲みは札の横）
  const middle = frame ? (selected?.kind === "step" && at?.text === null ? frame.x + 24 : frame.x + frame.w / 2) : 0
  const from =
    dragging?.kind === "pull"
      ? { x: heads.find(h => h.id === dragging.id)?.cx ?? 0, y: dragging.slot.y }
      : dragging?.kind === "end" && arrow
        ? { x: dragging.end === "from" ? arrow.x2 : arrow.x1, y: arrow.y }
        : null
  const range = dragging?.kind === "frame" && drawn ? { y1: dragging.from.y, y2: dragging.at.y } : undefined
  const caught = range && enclosed(data, laid, range.y1, range.y2)
  const line = slot ?? (caught && "slot" in caught ? caught.slot : undefined)
  const dropX = dragging?.kind === "lifeline" ? lifelineDropX(heads, dragging.id, dragging.at.x) : undefined
  return (
    <>
      <SequenceLayoutView laid={laid} paper={paper} writing={writing ? selected?.id : undefined} />
      {usingEdit &&
        addable &&
        heads.map(h => (
          <div
            key={h.id}
            className={styles.strip}
            data-strip={h.id}
            style={{ left: h.cx - 10, top, height: laid.bottom - top }}
            onPointerMove={e => {
              const r = e.currentTarget.getBoundingClientRect()
              const y = top + ((e.clientY - r.top) / Math.max(1, r.height)) * (laid.bottom - top)
              const near = slotAt(data, laid.slots, y)
              if (near && (hover?.lifeline !== h.id || hover.slot.y !== near.y))
                setHover({ lifeline: h.id, slot: near })
            }}
            onPointerLeave={() => setHover(null)}
          >
            {idle && hover?.lifeline === h.id && (
              <Plus
                name={t("Draw an arrow from here")}
                x={10}
                y={hover.slot.y - top}
                onPointerDown={e =>
                  begin(e, { kind: "pull", id: h.id, slot: hover.slot }, { x: h.cx, y: hover.slot.y })
                }
                onClick={() => !dropped.current && pull(h.id, h.id, hover.slot)}
              />
            )}
          </div>
        ))}
      {hits.map(hit => (
        <div
          key={hit.id}
          ref={anchor(hit.id)}
          className={styles.hit}
          data-search={litOf(hit.id)}
          style={box(hit.rect)}
          {...hitProps(hit)}
        />
      ))}
      {usingEdit &&
        !searching &&
        !writing &&
        stage.selection.flatMap(id => {
          const r = frameOf(laid, hits, id)
          return r ? [<div key={id} data-frame={id} className={styles.selected} style={box(r)} />] : []
        })}
      {idle && addable && row && frame && (
        <>
          <Plus
            name={t("Add arrow above")}
            x={middle}
            y={row.top - 10}
            onClick={() => {
              const args = newArrow(data, selected, true)
              if (args) add(args)
            }}
          />
          {addBelow.enabled && (
            <Plus name={t("Add arrow below")} x={middle} y={row.bottom + 14} onClick={() => addBelow.run()} />
          )}
        </>
      )}
      {idle && addLifeline.enabled && last && (
        <Plus
          name={t("Add lifeline")}
          x={last.x + last.w + 14}
          y={last.y + last.h / 2}
          onClick={() => addLifeline.run()}
        />
      )}
      {idle &&
        editable &&
        arrow &&
        (["from", "to"] as const).map(end => {
          const x = end === "from" ? arrow.x1 : arrow.x2
          const y = arrow.self && end === "to" ? arrow.y + SELF_H : arrow.y
          return (
            <button
              key={end}
              type="button"
              tabIndex={-1}
              className={styles.end}
              data-end={end}
              aria-label={t(end === "from" ? "Change where it starts" : "Change where it ends")}
              title={t(end === "from" ? "Change where it starts" : "Change where it ends")}
              style={{ left: x, top: y }}
              onPointerDown={e => {
                e.stopPropagation()
                if (e.button === 0) begin(e, { kind: "end", id: arrow.id, end }, { x, y })
              }}
            />
          )
        })}
      {from && dragging && (
        <svg className={styles.lines} width={paper.w} height={paper.h} aria-hidden="true">
          <path className={styles.pull} d={`M${from.x} ${from.y}L${dragging.at.x} ${dragging.at.y}`} />
        </svg>
      )}
      {target &&
        heads.flatMap(h => (h.id === target ? [<div key={h.id} className={styles.target} style={box(h)} />] : []))}
      {line && (
        <div
          data-drop-line
          className={styles.dropLine}
          style={{ left: laid.extent.x, top: line.y - 1, width: laid.extent.w, height: 3 }}
        />
      )}
      {drawn && (wrappable || addable) && (
        <div
          className={styles.drawArea}
          data-draw-area
          onPointerDown={e => {
            if (e.button !== 0) return
            const el = e.currentTarget
            const r = el.getBoundingClientRect()
            const k = el.offsetWidth / Math.max(1, r.width)
            const from = { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k }
            begin(e, { kind: "frame", id: drawn, from }, from)
          }}
        />
      )}
      {range && dragging?.kind === "frame" && (
        <div
          className={styles.range}
          style={box({
            x: Math.min(dragging.from.x, dragging.at.x),
            y: Math.min(range.y1, range.y2),
            w: Math.abs(dragging.at.x - dragging.from.x),
            h: Math.abs(range.y2 - range.y1),
          })}
        />
      )}
      {caught &&
        "steps" in caught &&
        caught.steps.flatMap(id => {
          const r = frameOf(laid, hits, id)
          return r ? [<div key={id} data-caught={id} className={styles.selected} style={box(r)} />] : []
        })}
      {dropX !== undefined && (
        <div
          data-drop-line
          className={styles.dropLine}
          style={{
            left: dropX - 1,
            top: heads[0]?.y,
            width: 3,
            height: laid.bottom - (heads[0]?.y ?? 0),
          }}
        />
      )}
      {usingEdit && stage.editing === LOOK_PICK && selected?.kind === "lifeline" && swatches !== NO_SWATCHES && (
        <LookStand page={pageId} lifeline={selected.lifeline} swatches={swatches} />
      )}
      {writing && at?.text && selected && (
        <>
          <Stand anchor={at.id} side="above" atElement={editorAt}>
            <RichBar target={editor} />
          </Stand>
          <RichInput
            marks="rich"
            ref={editor}
            {...caption.input}
            className={styles.editor}
            data={{ ...caption.input.data, "data-kind": selected.kind }}
            label={t("Caption")}
            value={text ?? captionOf(data, selected.id) ?? ""}
            newlineMarks
            style={{
              ...box(editorRect(at.text)),
              textAlign: at.align,
              // 上限を超える名前も、書いている間は全部見せる
              ...(selected.kind === "lifeline"
                ? { height: "auto", minHeight: editorRect(at.text).h, alignContent: "center" }
                : {}),
              ...(caption.composing !== NOT_COMPOSING ? { minWidth: at.text.w } : {}),
            }}
          />
        </>
      )}
    </>
  )
})

// 入力Formの四角: 字の四角の外に、枠と余白を足す
const editorRect = (r: Rect): Rect => ({ x: r.x - 8, y: r.y - 3, w: r.w + 16, h: Math.max(24, r.h + 6) })

function Plus({
  name,
  x,
  y,
  onClick,
  onPointerDown,
}: {
  name: string
  x: number
  y: number
  onClick: () => void
  onPointerDown?: (e: React.PointerEvent) => void
}) {
  return (
    <button
      type="button"
      className={styles.plus}
      aria-label={name}
      title={name}
      style={{ left: x, top: y }}
      onPointerDown={e => {
        e.stopPropagation()
        if (e.button === 0) onPointerDown?.(e)
      }}
      onClick={onClick}
    >
      <span className={styles.plusMark}>
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M5 1V9M1 5H9" />
        </svg>
      </span>
    </button>
  )
}
