// 形を並べるビュー（紙など）と、つなぐもの（線など）のビューの間の口。
// 形を並べるビューは、ブックで使えるつなぐもののビュー（ConnectorUi）の view で形の並びを包み、形 1 つごとに overlay を重ねる。
// view には今の形の様子（ShapeScene）を渡し、overlay には形の id だけを渡す（形の様子が変わっても、overlay を全部は描き直さないため）。
// overlay が形の様子を読むときは useShapeScene で要る分だけを選んで読む（形を並べるビューが ShapeSceneProvider で渡す。選んだ分が変わった overlay だけが描き直す）。つなぐものの状態（引いている途中など）はつなぐもののビューが持つ。
// つなぐもののビューは、形に求める見た目（ShapeMarks）を ShapeMarksProvider で返す（つなぐものがいくつあっても、求めを合わせて形に届く）。
// 形を並べるビューは、形の要素に shapeElementProps の印を付ける（つなぐもののビューは、ポインタの下の形を shapeUnder で探す）

import {
  type ComponentType,
  createContext,
  createElement,
  type PointerEvent,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import type { ContextMenuId } from "../core/catalog"
import type { Point, Rect } from "../core/geom"
import type { ItemPage } from "../core/placed"
import { PickStore, usePick } from "./pick-store"

export interface ShapeScene {
  zoom: number // 描いている倍率（紙の上の 1px が画面の何 px か）
  page: ItemPage
  rects: ReadonlyMap<string, Rect> // 描いている形の四角（下書き・大きさを変えている途中・動かしている途中の位置を重ねたもの）
  // 利用者が形を動かす操作の様子（つなぐものは、形の位置が変わった理由で、前に描いた形を保つか引き直すかを決める）
  dragged: readonly string[] // 利用者がつかんで動かしている形
  displaced: readonly string[] // つかんでいる形の動きで、位置がずれて描かれている形
  reordered: boolean // このつかみで、形の並びが変わったか
  released: ReadonlySet<string> // 離したばかりの形（離したあとの 1 回の描画だけ）
  busy: boolean // 形を動かしているか、大きさを変えている間
  selectable: boolean // 選択の道具で、置こうとしていないとき
  hover: string | typeof NO_HOVER // ポインタを乗せている形（乗せていなければ NO_HOVER）
  localOf(e: PointerEvent<Element>): Point | typeof NO_POINT // ポインタの位置を、ビューの左上から見た位置にする（ビューを描いていなければ NO_POINT）
}

// ポインタをどの形にも乗せていないときの値
export const NO_HOVER = "none"
// ポインタの位置を測るビューが無いときの値
export const NO_POINT = "none"
// だれも薄くしないときの、残す形の値
export const KEEP_ALL = "all"
// 相手として強調する形が無いときの値
export const NO_TARGET = "none"

// 形を並べるビューが、形 1 つの要素に付ける印（id は形の id。data-item は、ほかのプラグインがアイテムの上かを見分けるのにも読むので、属性の名前は約束）
export const shapeElementProps = (id: string) => ({ "data-item": id, "data-shape": true }) as const

// 窓の中の点（ポインタのイベントをそのまま渡せる）の下の要素を手前から見て、それを囲む一番内側の形の id を返す（線など、形の中に無い物は飛ばす。形が無ければ NO_HOVER）
export function shapeUnder(at: { clientX: number; clientY: number }): string | typeof NO_HOVER {
  return (
    document
      .elementsFromPoint(at.clientX, at.clientY)
      .map(el => el.closest<HTMLElement>("[data-shape]")?.dataset.item)
      .find(id => id !== undefined) ?? NO_HOVER
  )
}

// つなぐもののビューが形に求める見た目: keep にない形を薄くする（KEEP_ALL ならだれも薄くしない）、target を相手として強調する（NO_TARGET ならしない）
export interface ShapeMarks {
  keep: ReadonlySet<string> | typeof KEEP_ALL
  target: string | typeof NO_TARGET
}

const NO_MARKS: ShapeMarks = { keep: KEEP_ALL, target: NO_TARGET }
const ShapeMarksContext = createContext<ShapeMarks>(NO_MARKS)
export const useShapeMarks = (): ShapeMarks => useContext(ShapeMarksContext)

// 外側の求め outer と内側の求め inner を合わせる: 薄くするのは、どちらかが薄くすると求めた形（残す形はどちらも残すと言った形）。
// 強調するのは内側が求めた形（無ければ外側）
export function mergeMarks(outer: ShapeMarks, inner: ShapeMarks): ShapeMarks {
  const { keep: o } = outer
  const keep =
    o !== KEEP_ALL && inner.keep !== KEEP_ALL
      ? new Set([...inner.keep].filter(id => o.has(id)))
      : inner.keep !== KEEP_ALL
        ? inner.keep
        : o
  return { keep, target: inner.target !== NO_TARGET ? inner.target : outer.target }
}

const sameKeep = (a: ShapeMarks["keep"], b: ShapeMarks["keep"]) =>
  a === b || (a !== KEEP_ALL && b !== KEEP_ALL && a.size === b.size && [...a].every(id => b.has(id)))

// つなぐもののビューが、形に求める見た目を渡す。外側のビューの求めと合わせて、内側（形）に届ける。
// 合わせた求めが前と同じなら、前と同じ物を届ける（求めを読む形を描き直さない）
export function ShapeMarksProvider({ value, children }: { value: ShapeMarks; children: ReactNode }) {
  const outer = useContext(ShapeMarksContext)
  const merged = mergeMarks(outer, value)
  const last = useRef(merged)
  if (last.current.target !== merged.target || !sameKeep(last.current.keep, merged.keep)) last.current = merged
  return createElement(ShapeMarksContext.Provider, { value: last.current }, children)
}

// 形を並べるビューの外（ShapeSceneProvider の無い所）で読んだときの形の様子
export const NO_SCENE = "none"
const NO_SCENE_STORE = new PickStore<ShapeScene | typeof NO_SCENE>(NO_SCENE)
const ShapeSceneContext = createContext<PickStore<ShapeScene | typeof NO_SCENE>>(NO_SCENE_STORE)

// 形を並べるビューが、今の形の様子を overlay に渡す（描くたびに置き直し、選んだ分が変わった overlay だけを描き直させる）
export function ShapeSceneProvider({ value, children }: { value: ShapeScene; children: ReactNode }) {
  const [store] = useState(() => new PickStore<ShapeScene | typeof NO_SCENE>(value))
  // いっしょに描き直す overlay は今の値を読む。描き直さない overlay には、描き終えてから知らせる
  store.latest = value
  useLayoutEffect(() => {
    store.publish(value)
  }, [store, value])
  return createElement(ShapeSceneContext.Provider, { value: store }, children)
}

// overlay が、今の形の様子（形を並べるビューの外なら NO_SCENE）から pick で選んだ分を読む。選んだ分が値で前と同じなら描き直さない
export function useShapeScene<T>(pick: (scene: ShapeScene | typeof NO_SCENE) => T): T {
  return usePick(useContext(ShapeSceneContext), pick)
}

export interface ConnectorUi {
  // ページのつなぐものを描くビュー。形の並び（children）を包み、overlay と同じ状態を持てる
  view: ComponentType<{ scene: ShapeScene; children: ReactNode }>
  // 形 1 つの上に重ねるコンポーネント（押して使う印など。つなぐものを引く接点ハンドルは base が出す）。id は形の id。形の様子は useShapeScene で要る分だけを選んで読む
  overlay?: ComponentType<{ id: string }>
  contextMenus?: readonly ContextMenuId[] // view が開く右クリックのメニュー
}
