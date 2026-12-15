// 接点ハンドルから引くドラッグ: 押すと、接点ハンドルの辺からポインタまで途中の線を伸ばし、ポインタの下の引ける相手を覚え、
// 離すとその相手に引く。種類でつなげるつなぐものが 1 つならそのコマンドを呼び、2 つ以上なら選ぶまで途中の線を残す（picking）。
// 何も無い所・引けない相手の上で離す、Escape、3px 未満しか動かさないときは引かない
import { type PointerEvent, useCallback, useEffect, useRef, useState } from "react"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { Point, Rect } from "../../../core/geom"
import type { ItemPage } from "../../../core/placed"
import { NO_PAPER } from "../../../core/stage"
import { NO_POINT } from "../../../ui/connector"
import { useToPaper } from "../../../ui/view-hooks"
import { type ConnectArgs, choicesBetween, type Drawable, targetsFrom } from "./connectors"
import { handleAt, type Side } from "./handles"

// 引いているドラッグ: 引き始めた形と辺、引ける相手、押したときのポインタの位置
interface Link {
  pointer: number
  from: string
  side: Side
  targets: ReadonlySet<string>
  start: Point
}

// 離したあと、どのつなぐもので引くかを選んでいる間: 選ぶ物と、引くコマンドに渡す引数、離した点（窓の中）
export interface Picking {
  choices: readonly (Drawable & { free: boolean })[]
  args: ConnectArgs
  at: Point
}

const SLOP = 3

// drawables は、このページの、引くコマンドのあるつなぐもの。draw はコマンドを呼ぶ
export function useConnectDrag(
  catalog: CoreCatalog,
  drawables: readonly Drawable[],
  draw: (drawable: Drawable, args: ConnectArgs) => void,
  localOf: (e: PointerEvent<Element>) => Point | typeof NO_POINT,
) {
  const toPaperAt = useToPaper()
  const link = useRef<Link | null>(null)
  const [tip, setTip] = useState<{ at: Point; target: string | null } | null>(null) // 途中の線の先（紙の上）と、その下の引ける相手
  const [picking, setPicking] = useState<Picking | null>(null)
  const active = tip !== null
  const stop = useCallback(() => {
    link.current = null
    setTip(null)
    setPicking(null)
  }, [])
  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") stop()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [active, stop])
  return {
    link: active ? link.current : null, // 引いているドラッグ（選んでいる間も。引いていなければ null）
    tip,
    picking,
    stop,
    start(e: PointerEvent<Element>, page: ItemPage, rect: Rect, from: string, side: Side) {
      if (e.button !== 0 || !drawables.some(d => d.enabled)) return
      e.stopPropagation()
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      link.current = {
        pointer: e.pointerId,
        from,
        side,
        targets: targetsFrom(
          catalog,
          page,
          drawables.filter(d => d.enabled).map(d => d.def),
          from,
        ),
        start: { x: e.clientX, y: e.clientY },
      }
      setPicking(null)
      setTip({ at: handleAt(rect, side, 0), target: null })
    },
    move(e: PointerEvent<Element>) {
      const l = link.current
      if (picking) return
      const at = l?.pointer === e.pointerId ? localOf(e) : NO_POINT
      const on = at === NO_POINT ? NO_PAPER : toPaperAt(at)
      if (!l || on === NO_PAPER) return
      // ポインタの下の、一番手前の形（線は飛ばす）。引ける相手でなければ相手は無し
      const shape = document
        .elementsFromPoint(e.clientX, e.clientY)
        .map(el => el.closest<HTMLElement>("[data-shape]")?.dataset.item)
        .find(id => id !== undefined)
      setTip({ at: on, target: shape && l.targets.has(shape) ? shape : null })
    },
    end(e: PointerEvent<Element>, page: ItemPage, drop: boolean) {
      const l = link.current
      if (l?.pointer !== e.pointerId || picking) return
      const target = tip?.target
      const at = localOf(e)
      const moved = Math.abs(e.clientX - l.start.x) > SLOP || Math.abs(e.clientY - l.start.y) > SLOP
      if (!drop || !moved || !target || at === NO_POINT) return stop()
      const args: ConnectArgs = { from: l.from, side: l.side, to: target, at }
      const choices = choicesBetween(catalog, page, drawables, l.from, target)
      const [first, second] = choices
      if (first && second) return setPicking({ choices, args, at: { x: e.clientX, y: e.clientY } })
      stop()
      if (first) draw(first, args)
    },
  }
}
