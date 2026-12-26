// 紙のビューのアイテムのドラッグ: 押すと選び（Mod か Shift で足す・外す。placing/selection.ts の pressSelection）、ドラッグで選んでいる形を動かし、離したときに paper-move。
// アイテム 1 つなら、通り道（items.ts の trackDrag）を覚え、正面から半分入った相手をその場で入れ替えて描く（dragging）。
// 今の親と違う子を持てる形（またはページ）の上で離すと、その中へ入れる（paper-reparent。reparentTarget）。
// ドラッグの途中の動いた量と、離すと入れる先だけをビューに持つ
import { type PointerEvent, useEffect, useRef, useState } from "react"
import {
  findShape,
  type ItemPage,
  NO_ITEM,
  NO_PAPER,
  NO_PLACING,
  type PlacedShape,
  type Point,
  type Rect,
  type ShapeParent,
  type StageView,
} from "../../../plugin-api"
import { NO_POINT, useActions, useCommand, useCoreCatalog, useToPaper } from "../../../plugin-api/ui"
import { toPaperDelta } from "../../base"
import { additivePressed } from "../../base/ui"
import {
  type Came,
  dragging,
  movableTogether,
  PAPER_MOVE,
  PAPER_REPARENT,
  pressSelection,
  reparentTarget,
  STAY,
  shapesIn,
  trackDrag,
} from "../placing"
import { shiftedBy } from "../placing/shown"

// ドラッグしていないときの、動かしているアイテム（いつも同じ物。形の描き直しの引き金にしない）
const NOT_DRAGGED: readonly string[] = []

// localOf はポインタの位置を、紙のビューの左上から見た位置にする
export type LocalOf = (e: PointerEvent<Element>) => Point | typeof NO_POINT

// ドラッグ中のポインタと、押した位置・動かすアイテム。アイテム 1 つなら、通り道で覚えた相手ごとの先端が来た向きと、前に覚えたときの動いた量（紙の上）
interface Drag {
  pointer: number
  start: Point
  items: readonly string[]
  came: Came
  prev: Point
  swapped: boolean // このドラッグで入れ替えが起きたか（起きたら、動かす形の線は留まらずに一番よい形を追う）
  dropInto: ShapeParent | typeof STAY // 離すと入れる先（reparentTarget）。今の親と同じなら STAY（入れ替えながら今の親の中で動かす）
  movable: boolean // 動かせるか（動かせなければ、押して離したときの選び直しだけをする）
  release: readonly string[] | null // 動かさずに離したときの選択（変えなければ null）
  travelled: boolean // ポインタが動いたか
}

// ステージ stage の、開いたページ page（opened は開いている物の中のページか）のアイテムのドラッグ。
// 返すのは、アイテムが受けるポインタの知らせと、描くのに要る物: 離すと入れる先 target・ドラッグでずらす量 shift（紙の上。ドラッグしていなければ null）・
// 動かしているアイテム dragged・アイテムごとのずらす量 shiftOf・入れ替えが起きたか reordered・離したばかりの形 released（離したあとの 1 回の描画だけ）
export function useItemDrag(stage: StageView, page: ItemPage, opened: boolean, localOf: LocalOf) {
  const catalog = useCoreCatalog()
  const move = useCommand(PAPER_MOVE.id)
  const reparent = useCommand(PAPER_REPARENT.id)
  // 形 1 つのドラッグで、離すと入れる先（形の id。ページなら PAGE_ITSELF。入れないなら STAY）
  const [target, setTarget] = useState<ShapeParent | typeof STAY>(STAY)
  const { select } = useActions()
  const toPaperAt = useToPaper()
  const drag = useRef<Drag | null>(null)
  const [moved, setMoved] = useState<Point | null>(null)
  const pans = stage.pans
  // 離したばかりの形（離したあとの 1 回の描画だけ、つなぐもののビューに渡す）
  const settled = useRef<ReadonlySet<string>>(new Set())
  useEffect(() => {
    if (settled.current.size > 0) settled.current = new Set()
  })

  const onPointerDown = (e: PointerEvent<HTMLDivElement>, id: string) => {
    if (e.button !== 0 || pans || stage.placing !== NO_PLACING) return
    // 足す・外す押しか（placing/selection.ts の pressSelection）
    const press = pressSelection(page, stage.selection, id, { additive: additivePressed(e) })
    select(press.now)
    const items = shapesIn(page, press.drag)
    // 動かせないとき（認可ステップが止めるなど、コマンドを押せない。親の違う形が混じっている）は選ぶだけ
    const movable = move.enabled && opened && movableTogether(catalog, page, items)
    if (!movable && press.release === null) return
    // 押した所（形の中の物）で捕まえる。離す・ダブルクリックは押した所に届き、形へは浮き上がって届く（形のビューが中の物ごとに受ける）
    const at = e.target instanceof Element ? e.target : e.currentTarget
    at.setPointerCapture(e.pointerId)
    drag.current = {
      pointer: e.pointerId,
      start: { x: e.clientX, y: e.clientY },
      items,
      came: {},
      prev: { x: 0, y: 0 },
      swapped: false,
      dropInto: STAY,
      movable,
      release: press.release,
      travelled: false,
    }
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (d?.pointer !== e.pointerId) return
    const screen = { x: e.clientX - d.start.x, y: e.clientY - d.start.y }
    if (screen.x !== 0 || screen.y !== 0) d.travelled = true
    if (!d.movable) return
    const by = toPaperDelta(stage, screen)
    if (d.items.length === 1 && opened) {
      const id = d.items[0] as string
      // ポインタの下で一番内側の子を持てる形（無ければページ）が今の親と違えば、離すとそこへ入れる（その間は入れ替えない）
      const at = localOf(e)
      const point = at === NO_POINT ? NO_PAPER : toPaperAt(at)
      d.dropInto = reparent.enabled && point !== NO_PAPER ? reparentTarget(catalog, page, id, point) : STAY
      setTarget(d.dropInto)
    }
    if (d.items.length === 1 && opened && d.dropInto === STAY) {
      const id = d.items[0] as string
      d.came = trackDrag(catalog, page, id, d.prev, by, d.came)
      // 入れ替えが起きたら覚える（このドラッグの終わりまで）
      const plan = dragging(catalog, page, id, by, d.came)
      const moved = ([k, r]: [string, Rect]) => {
        const now = findShape(page, k)
        return k !== id && (now === NO_ITEM || r.x !== now.shape.x || r.y !== now.shape.y)
      }
      if ([...(plan ?? [])].some(moved)) d.swapped = true
    }
    d.prev = by
    setMoved(screen)
  }
  const endDrag = (e: PointerEvent<HTMLDivElement>, drop: boolean) => {
    const d = drag.current
    if (d?.pointer !== e.pointerId) return
    drag.current = null
    setMoved(null)
    setTarget(STAY)
    settled.current = new Set(d.items)
    if (drop && !d.travelled && d.release) select(d.release)
    if (!drop || !d.movable || !moved || (moved.x === 0 && moved.y === 0)) return
    if (d.dropInto !== STAY) reparent.run({ item: d.items[0] as string, parent: d.dropInto, by: moved })
    else move.run({ items: d.items, by: moved, came: d.came })
  }
  const shift = moved && toPaperDelta(stage, moved)
  const d = drag.current
  const dragged = shift && d ? d.items : NOT_DRAGGED
  const plan =
    shift && opened && d?.items.length === 1 && d.dropInto === STAY
      ? dragging(catalog, page, d.items[0] as string, shift, d.came)
      : null
  // ドラッグ中にずらして描く量（紙の上）
  const shiftOf = (item: PlacedShape): Point | null => shiftedBy(item, shift, plan, dragged)
  return {
    target,
    onPointerDown,
    onPointerMove,
    endDrag,
    shift,
    dragged,
    shiftOf,
    reordered: d?.swapped ?? false,
    released: settled.current,
  } as const
}
