// スタンドを立てる先の測り: パン・倍率・大きさ・スクロールと、物や置ける範囲の大きさ・動きが変われば、立てる先の四角を測り直す

import { type RefObject, useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react"
import type { Point, Rect } from "../../../core/geom"
import { NO_STAGE } from "../../../core/stage"
import { useStage, useStagePan } from "../../../ui/view-hooks"
import { useOpenedPages } from "../utils/useOpenedPages"
import { ZOOM_MS } from "../utils/useZoomMotion"
import { type Measured, measureIn, type Place, placeOf, type StandContext, type StandOn, viewOf } from "./anchor-find"
import { noSubscribe, zero } from "./anchor-table"

// 立てる先（アンカーの物か紙）の要素の四角と、clipped なら囲む Revealable の見える所（どちらもスタンドのレイヤーの左上から）と、レイヤー（置ける範囲）の大きさ。
// パン・倍率・大きさ・スクロールと、レイヤーの大きさ（ステージの幅が動くなど）が変われば測り直す。el を渡せば、アンカーの表から引かずにその要素を測る（同じ物を 2 か所に描いているとき）
export function useAnchorRect(
  ctx: StandContext | null,
  ids: readonly StandOn[],
  clipped: boolean,
  atElement?: RefObject<Element | null>,
  el?: Element,
): Measured | null {
  const stage = useStage()
  const zoom = stage === NO_STAGE ? undefined : stage.zoom
  const pan = useStagePan()
  const version = useSyncExternalStore(ctx?.anchors.subscribe ?? noSubscribe, ctx?.anchors.snapshot ?? zero)
  const [tick, setTick] = useState(0)
  const placesIn = useCallback(
    (from: StandContext): readonly (Place | undefined)[] =>
      el ? [{ el, boxes: [el], hover: false }] : ids.map(id => placeOf(from.anchors, id)),
    [ids, el],
  )
  const measure = useCallback((): Measured | null => {
    if (!ctx?.layer) return null
    const places = placesIn(ctx)
    const atEl = atElement?.current
    return measureIn(
      ctx.layer,
      atEl && places.length === 1 && places[0] ? [{ ...places[0], boxes: [atEl] }] : places,
      clipped ? (viewOf(ctx) ?? undefined) : undefined,
      ids.length === 1 && typeof ids[0] === "string" ? ctx.anchors.shape(ids[0]) : undefined,
    )
  }, [ctx, ids, clipped, atElement, placesIn])
  const [measured, setMeasured] = useState<Measured | null>(null)
  // 開いている物（ブックか、ブックの外のページ）のデータ（物の位置や大きさが変わる）
  const pages = useOpenedPages()
  // パン・倍率・アンカー・開いている物のデータが替わったとき、紙が動き終えるまで（なめらかに移す間も）コマごとに測る
  // biome-ignore lint/correctness/useExhaustiveDependencies: パン・倍率・アンカーの表・開いている物のデータ・スクロールが変わるたびに測り直す
  useLayoutEffect(() => {
    let frame = 0
    const until = performance.now() + ZOOM_MS + 50
    const step = () => {
      setMeasured(prev => same(prev, measure()))
      if (performance.now() < until) frame = requestAnimationFrame(step)
    }
    step()
    return () => cancelAnimationFrame(frame)
  }, [measure, pan, zoom, version, tick, pages])
  // 中のスクロール（リストなど）と、表示領域の大きさの変化
  useEffect(() => {
    const again = () => setTick(n => n + 1)
    window.addEventListener("scroll", again, true)
    window.addEventListener("resize", again)
    return () => {
      window.removeEventListener("scroll", again, true)
      window.removeEventListener("resize", again)
    }
  }, [])
  // アンカーの物の大きさの変化（リストの大きさを変えて行の幅が変わったなど）と、レイヤーの大きさの変化（右サイドパネルの開け閉めでステージの幅が動くなど）
  // biome-ignore lint/correctness/useExhaustiveDependencies: アンカーの表が変わるたびに見張り直す
  useEffect(() => {
    if (!ctx || typeof ResizeObserver === "undefined") return
    const watch = new ResizeObserver(() => setTick(n => n + 1))
    if (ctx.layer) watch.observe(ctx.layer)
    for (const place of placesIn(ctx)) if (place) watch.observe(place.el)
    if (atElement?.current) watch.observe(atElement.current)
    return () => watch.disconnect()
  }, [ctx, placesIn, version])
  // アンカーの物か、それを囲む要素の動き（CSS のアニメーションとトランジション。コントロールセンターで出す方に替わった画面が上から滑り込むなど）:
  // 動いている間はコマごとに、止まったらもう一度測る（動きの途中で描かれたスタンドが、途中の位置に残らない）。
  // 描いたときにもう動いていた物も追う（隠れていた画面が見えて物がアンカーを知らせるのは、滑り込み始めたあと）
  // biome-ignore lint/correctness/useExhaustiveDependencies: アンカーの表が変わるたびに見張り直す
  useEffect(() => {
    if (!ctx || typeof document.getAnimations !== "function") return
    const els = placesIn(ctx).flatMap(p => p?.el ?? [])
    if (els.length === 0) return
    const moves = (a: Animation) => {
      const target = a.effect instanceof KeyframeEffect ? a.effect.target : null
      return a.playState === "running" && target !== null && els.some(el => target.contains(el))
    }
    let frame = 0
    const follow = () => {
      if (frame !== 0) return
      const step = () => {
        setTick(n => n + 1)
        frame = document.getAnimations().some(moves) ? requestAnimationFrame(step) : 0
      }
      if (document.getAnimations().some(moves)) frame = requestAnimationFrame(step)
    }
    const ended = (e: Event) => {
      if (e.target instanceof Element && els.some(el => (e.target as Element).contains(el))) setTick(n => n + 1)
    }
    follow()
    window.addEventListener("animationstart", follow, true)
    window.addEventListener("transitionstart", follow, true)
    window.addEventListener("animationend", ended, true)
    window.addEventListener("transitionend", ended, true)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("animationstart", follow, true)
      window.removeEventListener("transitionstart", follow, true)
      window.removeEventListener("animationend", ended, true)
      window.removeEventListener("transitionend", ended, true)
    }
  }, [ctx, placesIn, version])
  return measured
}

const sameRect = (a: Rect | null, b: Rect | null) =>
  a === b || (a !== null && b !== null && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h)
const samePath = (a: readonly Point[] | null, b: readonly Point[] | null) =>
  a === b ||
  (a !== null && b !== null && a.length === b.length && a.every((p, i) => p.x === b[i]?.x && p.y === b[i]?.y))
const same = (a: Measured | null, b: Measured | null): Measured | null =>
  a &&
  b &&
  sameRect(a.rect, b.rect) &&
  sameRect(a.clip?.seen ?? null, b.clip?.seen ?? null) &&
  sameRect(a.clip?.lost ?? null, b.clip?.lost ?? null) &&
  samePath(a.path, b.path) &&
  a.area.w === b.area.w &&
  a.area.h === b.area.h
    ? a
    : b
