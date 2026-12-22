// ステージのビュー（ウィジェット book-view）: ステージ（core/stage.ts）を読んで、与えられた枠の中に開いた物（ブックか、ブックの外のページ）を、レイヤー（スロット book-layers。
// 紙の面のレイヤー・そのタイプのビューを描くレイヤーなど）を並べた順に下から重ねて描く。開いているページはそのページのテーマの値と文字の色の値（CSS 変数。ダイアログの下書きを重ねる）で描く（book-look/use-page-look-style.tsx）。何も開いていなければ、ステージがそれ 1 つのときだけ「書庫を開く」と「スクリーンを閉じる」のボタンを真ん中に出す。
// 紙をずらす道具（pans）の間は、ステージの中のどこでもポインタを手にする（中のアイテムのカーソルより強い。ドラッグ中は握った手）。
// 測った大きさと、ドラッグ（ハンドの道具のとき）・ホイール（紙をずらさない道具のときは除く）で動いた量を、そのまま store の操作に渡す（ずらす量の計算はステージの側）。
// ホイールは、ポインタの下にその向きへまだスクロールできる物（リストの行の並び・データの表など）があればその物が受け、ステージ側は動かない。
// プレゼンテーションが wheel: "turn-pages" を宣言しているバインダでは、縦の回しで紙を端までずらした次の回し（紙が収まっていればそのまま）から前後のページへ移る（一続きの回しで 1 枚）。
// 一続きの回しは始めに決めた物が受け、中の物や紙が端に着いたら、手を止めて次に回したときから次の受け手へ渡る（wheel-chain.tsx・wheel-pages.ts）。
// Ctrl+ホイール（Mac は Cmd も。ピンチも）は、回した量とポインタの位置をそのままコマンド zoom-wheel に渡す（倍率はコマンドが決める。
// コマンドが出ているステージならブラウザの拡大は止める）
// 知らせた iframe の文書でも、選んだ字の上の押しは外の文書と同じに扱う（字の HTML のドラッグを始めない）

import {
  memo,
  type PointerEvent,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type WheelEvent,
} from "react"
import { NO_PAPER, NO_STAGE, NOTHING_OPENED, paperOf } from "../../../core/stage"
import { NO_TOOL } from "../../../core/tools"
import { stageIn, workspaceOf } from "../../../core/window"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import { Slot } from "../../../ui/Slot"
import { useStageId } from "../../../ui/scope"
import { NO_SCREEN, useScreenIdHere } from "../../../ui/screen-context"
import { useCatalog, useMatomezuState, useReadState, useStoreActions } from "../../../ui/store-context"
import { stopTextDrag } from "../../../ui/text-drag"
import { useHoldsContents, useStage } from "../../../ui/view-hooks"
import { usePageLookStyle } from "../book-look/use-page-look-style"
import { CornersProvider } from "../corner-status/corner"
import { kit } from "../kit"
import { useLandmarkPrepare, useLandmarkRef } from "../landmark/landmarks"
import { LIBRARY_OPEN } from "../library/screen"
import { PAGE_OPEN, REFERENCE_OPEN } from "../pages"
import { PrintPreviewView } from "../print-preview/PrintPreviewView"
import { AnchorsProvider } from "../stand/anchor-context"
import { useHoldPicker } from "../tool-picker/hold-picker"
import { keepsPan } from "../tool-switch/tools"
import { RIGHT_PRESS_MENU_LANDMARK, STAGE_PAGE_LANDMARK } from "../usage-tour/page-tour-landmarks"
import { onStageIframes } from "../utils/iframes"
import { CUTOUT_SNUG_MARK } from "../utils/layer"
import { BOOK_SCREEN_CLOSE } from "../window"
import { ScreenSlidingContext } from "../window/screen-sliding"
import { ZOOM_WHEEL } from "../zoom"
import { isZoomWheel } from "../zoom/wheel"
import styles from "./StageView.module.css"
import { BOOK_LAYERS } from "./slots"
import { useHeldResize } from "./useHeldResize"
import { scrollsInside, WHEEL_GAP, type WheelLatch, wheelTaker } from "./wheel-chain"
import {
  INITIAL_WHEEL_TURN,
  stageWheelFallback,
  stageWheelPan,
  stageWheelTurnsPages,
  stepWheelTurn,
  wheelPixels,
  wheelTurnTarget,
} from "./wheel-pages"

// ドラッグ中のポインタと、前に知らせた位置
interface Drag {
  pointer: number
  x: number
  y: number
}

// 描いている場所のステージがあるときだけ描く（無ければ何も描かない）
export const StageView = memo(function StageView() {
  const id = useStageId()
  return id === NO_STAGE ? null : <StageBody id={id} />
})

function StageBody({ id }: { id: string }) {
  const stage = useStage() // パンの量を読まない（パンのたびに描き直さない）
  const isCurrent = useMatomezuState(s => workspaceOf(s.window, id).current === id)
  const catalog = useCatalog().core
  const tool = stage === NO_STAGE ? NO_TOOL : stage.tool
  const pans = stage !== NO_STAGE && stage.pans // ドラッグで紙をずらすか（紙をずらす道具の間と、印刷プレビューの間）
  const inPreview = stage !== NO_STAGE && stage.mode === "print-preview"
  const keeps = !inPreview && keepsPan(catalog, tool) // 紙をずらさない道具か
  const held = useHoldsContents(id) // 開いている物の中身が届くまでは、中身を描かない
  const { openPicker, closePicker, focusStage, resizeStage, panStageBy } = useStoreActions()
  const readState = useReadState()
  const wheelZoom = useCommand(ZOOM_WHEEL.id)
  const openPage = useCommand(PAGE_OPEN.id)
  const openReference = useCommand(REFERENCE_OPEN.id)
  const t = useMessages(kit)
  const ref = useRef<HTMLElement>(null)
  const landmark = useLandmarkRef<HTMLElement>(STAGE_PAGE_LANDMARK.id)
  const holdPicker = useHoldPicker()
  // 右プレスメニューを指す間は、ステージの真ん中に開いて見せる
  const prepare = useLandmarkPrepare<HTMLElement>(RIGHT_PRESS_MENU_LANDMARK.id, () => {
    const el = ref.current
    if (!el) return () => {}
    return holdPicker({ open: at => openPicker(id, at), close: closePicker }, () => {
      const r = el.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    })
  })
  const attach = useCallback(
    (el: HTMLElement | null) => {
      ref.current = el
      landmark(el)
      prepare(el)
    },
    [landmark, prepare],
  )
  const drag = useRef<Drag | null>(null)
  const [dragging, setDragging] = useState(false)
  // 中身が届くまでは、表示領域の大きさを知らせない（その間はステージの周りの行と列を出さないので、届いたあとの大きさと違う）
  useHeldResize(ref, view => held && resizeStage(id, view), useContext(ScreenSlidingContext))
  // 開いたら（中身が届いたら）、描く前にその場で表示領域を測って知らせる（ページ一覧の出入りで幅が変わる。ステージは測ってから初めの位置に合わせる）
  const opened = stage === NO_STAGE ? NO_STAGE : stage.opened
  useLayoutEffect(() => {
    const el = ref.current
    if (opened === NO_STAGE || !held || !el || (el.clientWidth === 0 && el.clientHeight === 0)) return
    resizeStage(id, { w: el.clientWidth, h: el.clientHeight })
  }, [id, opened, held, resizeStage])
  const wheel = useRef({ zoom: wheelZoom, keepsPan: keeps, catalog, id, readState, drag })
  wheel.current = { zoom: wheelZoom, keepsPan: keeps, catalog, id, readState, drag }
  const latch = useRef<WheelLatch | null>(null) // 一続きの回しで決めた、ホイールを受ける物
  const turn = useRef(INITIAL_WHEEL_TURN) // 一続きの回しでのページめくりの状態
  // 知らせた iframe の文書で、選んだ字の上を押したら選びを外す
  useEffect(() => {
    const el = ref.current
    if (!el) return
    return onStageIframes(el, doc => {
      doc.addEventListener("pointerdown", stopTextDrag, true)
      return () => doc.removeEventListener("pointerdown", stopTextDrag, true)
    })
  }, [])
  // ホイールを受ける物を決める（ブラウザの拡大と、ステージ側の回しで中の物がスクロールするのを止めるため、受け身でない受け取りで付ける）。
  // 紙をずらす・ページをめくるのは React の onWheel（中のビューやスタンドが止めたホイールでは動かさない）
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onWheel = (e: globalThis.WheelEvent) => {
      const w = wheel.current
      if (isZoomWheel(e)) {
        // Ctrl+ホイールの拡大縮小
        if (!w.zoom.shown) return
        e.preventDefault()
        const r = el.getBoundingClientRect()
        w.zoom.run({ delta: e.deltaY, at: { x: e.clientX - r.left, y: e.clientY - r.top } })
        return
      }
      if (w.keepsPan) return
      const dx = e.shiftKey ? e.deltaY : e.deltaX
      const dy = e.shiftKey ? e.deltaX : e.deltaY
      const at = performance.now()
      const fresh = !latch.current || at - latch.current.at >= WHEEL_GAP
      const state = fresh ? w.readState() : null
      const live = state ? stageIn(state.window, w.id) : undefined
      const turnsPages =
        state !== null && live !== undefined && stageWheelTurnsPages(w.catalog, state, live, w.drag.current !== null)
      const fallback = live ? stageWheelFallback(live, dx, dy, turnsPages) : "stage"
      const taker = wheelTaker(latch.current, at, scrollsInside(e.target, el, dx, dy), fallback)
      latch.current = { taker, at }
      if (fresh) turn.current = INITIAL_WHEEL_TURN
      if (taker !== "inner") e.preventDefault()
    }
    el.addEventListener("wheel", onWheel, { passive: false })
    return () => el.removeEventListener("wheel", onWheel)
  }, [])
  if (stage === NO_STAGE) return null
  const hasPaper = inPreview || paperOf(stage) !== NO_PAPER

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    focusStage(id)
    if (e.button !== 0 || !hasPaper || !pans) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY }
    setDragging(true)
  }
  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    panStageBy(id, e.clientX - d.x, e.clientY - d.y)
    d.x = e.clientX
    d.y = e.clientY
  }
  const endDrag = (e: PointerEvent<HTMLElement>) => {
    if (drag.current?.pointer !== e.pointerId) return
    drag.current = null
    setDragging(false)
  }
  const onWheel = (e: WheelEvent<HTMLElement>) => {
    if (isZoomWheel(e) || keeps) return
    const taker = latch.current?.taker
    if (!taker || taker === "inner") return
    const dx = e.shiftKey ? e.deltaY : e.deltaX
    const dy = e.shiftKey ? e.deltaX : e.deltaY
    const state = readState()
    const live = stageIn(state.window, id)
    if (!live) return
    const turnsPages = stageWheelTurnsPages(catalog, state, live, drag.current !== null)
    if (taker === "turn") {
      if (!turnsPages) return
      const step = stepWheelTurn(turn.current, wheelPixels(dy, e.deltaMode))
      turn.current = step.state
      if (step.dir === 0) return
      const target = wheelTurnTarget(state, live.opened, step.dir)
      if (!target) return
      if (target.kind === "page") {
        if (openPage.enabled) openPage.run(target.page)
      } else if (openReference.enabled) {
        openReference.run({ reference: target.reference, chosen: target.chosen })
      }
      return
    }
    const pan = stageWheelPan(live, dx, dy, turnsPages)
    if (pan.x !== 0 || pan.y !== 0) panStageBy(id, pan.x, pan.y)
  }

  return (
    <section
      ref={attach}
      className={styles.stage}
      aria-label={t("Stage")}
      data-stage={id}
      {...{ [CUTOUT_SNUG_MARK]: "" }}
      data-current={isCurrent}
      data-paper={hasPaper}
      data-tool={tool ?? undefined}
      data-pans={hasPaper && pans}
      data-dragging={dragging}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onWheel={onWheel}
    >
      {stage.opened === NOTHING_OPENED ? (
        <EmptyStage stage={id} />
      ) : held ? (
        <BookContent stage={id} previewing={inPreview} />
      ) : null}
    </section>
  )
}

// 何も開いていないステージの中身: ブックスクリーンのステージがそれ 1 つなら、真ん中に「書庫を開く」と「スクリーンを閉じる」（閉じられるときだけ）を縦に並べる。
// ステージを分けている間（「画面を分割」で足したステージ。開く物は、下に出る書庫のスクリーンで選ぶ）は何も描かない
function EmptyStage({ stage }: { stage: string }) {
  const alone = useMatomezuState(s => workspaceOf(s.window, stage).stages.length === 1)
  const library = useCommand(LIBRARY_OPEN.id)
  const close = useCommand(BOOK_SCREEN_CLOSE.id)
  const t = useMessages(kit)
  if (!alone) return null
  return (
    <div className={styles.choices}>
      {library.shown && (
        <button type="button" className={styles.choice} onClick={() => library.run()}>
          {t(library.title)}
        </button>
      )}
      {close.shown && (
        <button type="button" className={styles.choice} onClick={() => close.run()}>
          {t(close.title)}
        </button>
      )}
    </div>
  )
}

// 開いたブックを、レイヤーを重ねて、テーマの値の中に描く（アンカーの表と、物の角に出す物の表はレイヤーみんなで使う）。
// 印刷プレビューの間は、レイヤーを描かず印刷プレビューのビューだけを描く（ページの座標で描くレイヤーが、並べた印刷区画の上のずれた所に出ないように）
function BookContent({ stage, previewing }: { stage: string; previewing: boolean }) {
  const style = usePageLookStyle() // 開いているページのテーマの値・文字の色の値・タイプのプラグインのテーマキー（ページを開いていなければ空）
  const screen = useScreenIdHere() ?? NO_SCREEN
  return (
    <div className={styles.book} style={style}>
      {previewing ? (
        <PrintPreviewView />
      ) : (
        <AnchorsProvider place={{ stage, screen }}>
          <CornersProvider>
            <Slot name={BOOK_LAYERS} props={{}} />
          </CornersProvider>
        </AnchorsProvider>
      )}
    </div>
  )
}
