// 鳥レンジと画面の四角の行き来: 画面区画の並び（外から内）を測った値から、画面の四角を鳥レンジの割合にし、鳥レンジを今の画面の四角に戻す。
// 割合は区画の中身（スクロールで隠れた所も含む）に対する物なので、スクロールすると一緒に動き、窓の大きさが変わると伸び縮みする
import type { ScreenBox } from "./anchors"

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

// 鳥レンジのうち、画面の四角から決まる所（中身の鍵は含まない）
export interface RangePlace {
  regions: [string, ...string[]]
  x: number
  y: number
  w: number
  h: number
}

const clamp = (v: number) => Math.min(1, Math.max(0, v))

// 区画 m の見えている中の箱が、四角 box を丸ごと含むか
const holds = (m: RegionMeasure, box: ScreenBox): boolean =>
  box.left >= m.left && box.top >= m.top && box.right <= m.left + m.width && box.bottom <= m.top + m.height

// 四角 box を、区画の並び chain（外から内へ続く物）のうち、box を丸ごと含む一番内の区画までの鳥レンジにする（一番外が含まなければ undefined）
export function rangeOfBox(box: ScreenBox, chain: readonly RegionMeasure[]): RangePlace | undefined {
  let depth = 0
  while (depth < chain.length && holds(chain[depth] as RegionMeasure, box)) depth++
  const inner = chain[depth - 1]
  if (inner === undefined || inner.scrollWidth <= 0 || inner.scrollHeight <= 0) return undefined
  const x = clamp((box.left - inner.left + inner.scrollLeft) / inner.scrollWidth)
  const y = clamp((box.top - inner.top + inner.scrollTop) / inner.scrollHeight)
  const right = clamp((box.right - inner.left + inner.scrollLeft) / inner.scrollWidth)
  const bottom = clamp((box.bottom - inner.top + inner.scrollTop) / inner.scrollHeight)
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
