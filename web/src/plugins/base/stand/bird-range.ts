// 鳥レンジと画面の四角の行き来: 画面区画の並び（外から内）を測った値から、画面の四角を鳥レンジの割合にし、鳥レンジを今の画面の四角に戻す。
// 割合は区画の中身（スクロールで隠れた所も含む）に対する物なので、スクロールすると一緒に動き、窓の大きさが変わると伸び縮みする
import type { BirdRange } from "../../../core/annotation"
import type { ScreenAbout } from "../screen-record"
import { clamp } from "../utils/clamp"

// 画面の位置の四角
export interface ScreenBox {
  left: number
  top: number
  right: number
  bottom: number
}

// 画面区画 1 つを測った値: 名前と、枠とスクロールバーを除いた中の箱の画面の位置と大きさ、スクロールした量と中身の大きさ
export interface RegionMeasure {
  name: string
  left: number
  top: number
  width: number
  height: number
  scrollLeft: number
  scrollTop: number
  scrollWidth: number
  scrollHeight: number
}

// 鳥レンジのうち、画面の四角から決まる所（鳥レンジ表示対象は含まない）
export type RangePlace = Omit<BirdRange, "content">

// 区画 m の見えている中の箱が、四角 box を丸ごと含むか
export const holds = (m: RegionMeasure, box: ScreenBox): boolean =>
  box.left >= m.left && box.top >= m.top && box.right <= m.left + m.width && box.bottom <= m.top + m.height

// 四角 box を、区画の並び chain（外から内へ続く物）のうち、box を丸ごと含む一番内の区画までの鳥レンジにする（一番外が含まなければ undefined）
export function rangeOfBox(box: ScreenBox, chain: readonly RegionMeasure[]): RangePlace | undefined {
  let depth = 0
  while (depth < chain.length && holds(chain[depth] as RegionMeasure, box)) depth++
  const inner = chain[depth - 1]
  if (inner === undefined || inner.scrollWidth <= 0 || inner.scrollHeight <= 0) return undefined
  const x = clamp((box.left - inner.left + inner.scrollLeft) / inner.scrollWidth, 0, 1)
  const y = clamp((box.top - inner.top + inner.scrollTop) / inner.scrollHeight, 0, 1)
  const right = clamp((box.right - inner.left + inner.scrollLeft) / inner.scrollWidth, 0, 1)
  const bottom = clamp((box.bottom - inner.top + inner.scrollTop) / inner.scrollHeight, 0, 1)
  const names = chain.slice(0, depth).map(m => m.name) as [string, ...string[]]
  return { regions: names, x, y, w: right - x, h: bottom - y }
}

// 鳥レンジ range を、今の区画の並び chain（range の regions と同じ名前の並びを測った物）で画面の四角にする（名前の並びが合わなければ undefined）
export function boxOfRange(range: RangePlace, chain: readonly RegionMeasure[]): ScreenBox | undefined {
  if (chain.length !== range.regions.length || chain.some((m, i) => m.name !== range.regions[i])) return undefined
  const inner = chain[chain.length - 1] as RegionMeasure
  const left = inner.left - inner.scrollLeft + range.x * inner.scrollWidth
  const top = inner.top - inner.scrollTop + range.y * inner.scrollHeight
  return { left, top, right: left + range.w * inner.scrollWidth, bottom: top + range.h * inner.scrollHeight }
}

// 描いている画面区画 1 つ: 名前と、画面を名乗る区画なら about、すぐ外の区画 parent（無ければ無し）
export interface RegionNode<N> {
  name: string
  screen?: ScreenNamed
  parent?: N
}

// 鳥レンジ表示対象（囲んだときにその画面が見せていた物。何も見せていない画面は NO_CONTENT）
export type BirdContent = BirdRange["content"]
// 画面を名乗る区画が持つ物: 画面 about と、今見せている鳥レンジ表示対象 content
export interface ScreenNamed {
  about: ScreenAbout
  content: BirdContent
}

// 鳥レンジ表示対象 a と b が同じ物か
export const sameContent = (a: BirdContent, b: BirdContent): boolean =>
  typeof a === "string" || typeof b === "string" ? a === b : a.kind === b.kind && a.id === b.id && a.page === b.page

// 区画 inner から外へ、画面を名乗る区画までたどった並び（外から内。画面を名乗る区画に着かなければ undefined）
export function chainUp<N extends RegionNode<N>>(inner: N): { screen: ScreenNamed; chain: N[] } | undefined {
  const chain: N[] = []
  for (let at: N | undefined = inner; at; at = at.parent) {
    chain.unshift(at)
    if (at.screen) return { screen: at.screen, chain }
  }
  return undefined
}

// 区画 holding のうち、ほかのどれの外にもない一番内の物（無ければ undefined）
export function innermost<N extends RegionNode<N>>(holding: readonly N[]): N | undefined {
  const outside = (n: N, o: N) => {
    for (let up = o.parent; up; up = up.parent) if (up === n) return true
    return false
  }
  return holding.find(n => !holding.some(o => o !== n && outside(n, o)))
}

// 鳥レンジ range の名前の並び（外から内。一番外は画面を名乗る区画）と同じ区画の連なりのうち、画面を名乗る区画が同じ中身を出している物
// （無いか、2 つ以上描かれていれば undefined。中身が違えば描かれていないのと同じ）
export function chainNamed<N extends RegionNode<N>>(
  nodes: readonly N[],
  range: Pick<BirdRange, "regions" | "content">,
): N[] | undefined {
  const { regions } = range
  const found = nodes.flatMap(n => {
    if (n.name !== regions[regions.length - 1]) return []
    const up = chainUp(n)
    return up &&
      sameContent(up.screen.content, range.content) &&
      up.chain.length === regions.length &&
      up.chain.every((c, i) => c.name === regions[i])
      ? [up.chain]
      : []
  })
  return found.length === 1 ? found[0] : undefined
}
