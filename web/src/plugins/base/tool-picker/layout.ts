// 右プレスメニューの置き方（画面の px）。基本はポインタの上に横並び、上端で入らなければ下。
// 左右の端で横に入らなければ縦並びにして、右端ならポインタの左（left）、左端なら右（right）。
// 組の初めの道具（ブックを開いたときの道具）は並びの真ん中（偶数なら真ん中の前の方）に置き、ほかは組の順で残りの所に置く。
// ミニマップ（大きさ map）は並びの外側（ポインタと反対の側）に並びと一緒に置く。上に並べるのは、ミニマップまで入るときだけ。
// 上にも下にも（縦並びなら外側の横に）入らなければ、ミニマップは出さず、アイコンだけを並べる。
// 道具を並べない所（道具 0 個でミニマップも無い）は、右プレスボタンだけをポインタの下（入らなければ上）に横 1 列で置く。
// 右プレスボタン（道具と一緒に出すメニューのボタン）は、横並びなら、ポインタを挟んで道具の並びの反対側に横 1 列で置く
// （反対側に入らなければ道具とミニマップの向こう側）。縦並びなら、ミニマップ（無ければ道具の列）の外側に縦 1 列で置く
// （外側に入らなければ、道具の列とミニマップの下か上に横 1 列）。どこにも入らなければ出さない
import type { Point, Rect, Size } from "../../../core/geom"

export const ICON = 40 // アイコンの大きさ
const GAP = 6 // アイコンの間
const AWAY = 16 // ポインタからの離れ
const MARGIN = 6 // 画面の端との間
const LEAVE_DIST = 80 // アイコンの並びとミニマップを合わせた枠からこれより離れたら、押さずに閉じる
const PASS_DIST = 40 // ポインタから見てアイコンの向こう側へ、これより通り過ぎたら閉じる

export type Lay = "row" | "left" | "right"

export interface PickerLayout {
  slots: Point[] // アイコンの左上（組の順）
  lay: Lay
  map: Rect | null // ミニマップの枠（入らなければ null）
  buttons: Point[] // 右プレスボタンの左上（メニューの順。無いか入らなければ空）
  outside: boolean // 右プレスボタンを、縦並びの外側に縦 1 列で置いたか
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi))

// ミニマップを並べないとき（紙の無いステージ）の、pickerSlots の map
export const NO_MAP = "none"

// n 個のアイコンと、大きさ map のミニマップ（NO_MAP なら並べない）を at の近くに置く
export function pickerSlots(at: Point, n: number, card: Size | typeof NO_MAP, view: Size): PickerLayout {
  if (card === NO_MAP) return { ...pickerSlots(at, n, { w: 0, h: 0 }, view), map: null }
  return { ...toolSlots(at, n, card, view), buttons: [], outside: false }
}

// 右プレスメニューの置き方 layout に、m 個の右プレスボタンを足す（at はポインタの位置）
export function withButtons(layout: PickerLayout, at: Point, m: number, view: Size): PickerLayout {
  if (m === 0) return layout
  const span = m * ICON + (m - 1) * GAP
  const x = clamp(at.x - span / 2, MARGIN, view.w - span - MARGIN)
  // 道具もミニマップも無ければ、ポインタの下（入らなければ上）に横 1 列
  if (buttonsOnly(layout)) return placeRow(layout, x, [at.y + AWAY, at.y - AWAY - ICON], m, view)
  const tools = groupBox(layout.slots, layout.map)
  if (layout.lay !== "row") {
    // 縦並びは、ミニマップ（無ければ道具の列）の外側に縦 1 列
    const bx = layout.lay === "left" ? tools.x - GAP - ICON : tools.x + tools.w + GAP
    const by = clamp(tools.y + tools.h / 2 - span / 2, MARGIN, view.h - span - MARGIN)
    if (bx >= MARGIN && bx + ICON <= view.w - MARGIN && span <= view.h - 2 * MARGIN)
      return {
        ...layout,
        outside: true,
        buttons: Array.from({ length: m }, (_, i) => ({ x: bx, y: by + i * (ICON + GAP) })),
      }
    // 外側に入らなければ、道具の列とミニマップの下（入らなければ上）に横 1 列
    const below = Math.max(at.y + AWAY, tools.y + tools.h + GAP)
    const above = Math.min(at.y - AWAY - ICON, tools.y - GAP - ICON)
    return placeRow(layout, x, [below, above], m, view)
  }
  // 横並びは、ポインタを挟んで道具の並びの反対側（入らなければ、道具とミニマップの向こう側）
  const toolsAbove = tools.y + tools.h <= at.y
  const tries = toolsAbove ? [at.y + AWAY, tools.y - GAP - ICON] : [at.y - AWAY - ICON, tools.y + tools.h + GAP]
  return placeRow(layout, x, tries, m, view)
}

// layout に、左端 x から m 個の右プレスボタンを横 1 列で、tries の高さのうち初めに画面に入る所に置く（どこにも入らなければ置かない）
function placeRow(layout: PickerLayout, x: number, tries: readonly number[], m: number, view: Size): PickerLayout {
  const y = tries.find(t => t >= MARGIN && t + ICON <= view.h - MARGIN)
  if (y === undefined) return layout
  return { ...layout, buttons: Array.from({ length: m }, (_, i) => ({ x: x + i * (ICON + GAP), y })) }
}

// 右プレスメニューとミニマップの置き方（右プレスボタンは足さない）
function toolSlots(at: Point, n: number, card: Size, view: Size): Omit<PickerLayout, "buttons" | "outside"> {
  const map = card
  const span = n * ICON + (n - 1) * GAP
  const lay: Lay = at.x + span / 2 > view.w - MARGIN ? "left" : at.x - span / 2 < MARGIN ? "right" : "row"
  if (lay !== "row") {
    const x = lay === "left" ? at.x - AWAY - ICON : at.x + AWAY
    const top = clamp(at.y - span / 2, MARGIN, view.h - span - MARGIN)
    const slots = firstInMiddle(Array.from({ length: n }, (_, i) => ({ x, y: top + i * (ICON + GAP) })))
    const mx = lay === "left" ? x - GAP - map.w : x + ICON + GAP
    const fits = mx >= MARGIN && mx + map.w <= view.w - MARGIN && map.h <= view.h - 2 * MARGIN
    const my = clamp(top + span / 2 - map.h / 2, MARGIN, view.h - map.h - MARGIN)
    return { lay, slots, map: fits ? { x: mx, y: my, ...map } : null }
  }
  const left = at.x - span / 2
  const row = (y: number) => firstInMiddle(Array.from({ length: n }, (_, i) => ({ x: left + i * (ICON + GAP), y })))
  const mx = clamp(at.x - map.w / 2, MARGIN, view.w - map.w - MARGIN)
  const up = at.y - AWAY - ICON
  if (up - GAP - map.h >= MARGIN) return { lay, slots: row(up), map: { x: mx, y: up - GAP - map.h, ...map } }
  const down = at.y + AWAY
  if (down + ICON + GAP + map.h <= view.h - MARGIN)
    return { lay, slots: row(down), map: { x: mx, y: down + ICON + GAP, ...map } }
  // ミニマップが入らない: アイコンを上に並べるのは、もう 1 段分（アイコン 1 つと間）入るときだけ
  return { lay, slots: row(up - ICON - GAP >= MARGIN ? up : down), map: null }
}

// 並んだ所 places を、組の順に置き直す: 初めの道具に真ん中の所、ほかの道具に残りの所を並びの順で
function firstInMiddle(places: Point[]): Point[] {
  const mid = Math.floor((places.length - 1) / 2)
  const middle = places[mid]
  return middle ? [middle, ...places.filter((_, i) => i !== mid)] : places
}

// ポインタ p が、アイコンの並びとミニマップからも、右プレスボタンの列からも離れたか（それぞれ、合わせた枠から LEAVE_DIST より遠いか、
// ポインタから見て向こう側へ PASS_DIST より通り過ぎたか。ポインタを挟んだ 2 つを 1 つの枠にすると、向こう側が決まらないので別々に測る。
// 縦並びの外側に置いた右プレスボタンは、ポインタから見て同じ側なので、道具の並びと 1 つの枠にする）
export function leftPicker(layout: PickerLayout, at: Point, p: Point): boolean {
  if (buttonsOnly(layout)) return layout.buttons.length === 0 || leftBox(groupBox(layout.buttons, null), "row", at, p)
  if (layout.outside) return leftBox(groupBox([...layout.slots, ...layout.buttons], layout.map), layout.lay, at, p)
  const tools = leftBox(groupBox(layout.slots, layout.map), layout.lay, at, p)
  return tools && (layout.buttons.length === 0 || leftBox(groupBox(layout.buttons, null), "row", at, p))
}

// 道具のアイコンもミニマップも並べない置き方か（道具を並べない所。右プレスボタンだけ）
const buttonsOnly = (layout: PickerLayout): boolean => layout.slots.length === 0 && layout.map === null

// アイコン slots と枠 map（無ければ null）を合わせた枠
function groupBox(slots: readonly Point[], map: Rect | null): Rect {
  const boxes = [...slots.map(s => ({ x: s.x, y: s.y, w: ICON, h: ICON })), ...(map ? [map] : [])]
  const x = Math.min(...boxes.map(b => b.x))
  const y = Math.min(...boxes.map(b => b.y))
  const w = Math.max(...boxes.map(b => b.x + b.w)) - x
  const h = Math.max(...boxes.map(b => b.y + b.h)) - y
  return { x, y, w, h }
}

// ポインタ p が四角 box（並べ方 lay で、ポインタ at から広げた物）から離れたか
export function leftBox(box: Rect, lay: Lay, at: Point, p: Point): boolean {
  const x0 = box.x
  const y0 = box.y
  const x1 = box.x + box.w
  const y1 = box.y + box.h
  const past = lay === "left" ? x0 - p.x : lay === "right" ? p.x - x1 : y1 <= at.y ? y0 - p.y : p.y - y1
  return farFrom(box, p) || past > PASS_DIST
}

// ポインタ p が四角 box から LEAVE_DIST より遠いか
function farFrom(box: Rect, p: Point): boolean {
  const dx = Math.max(box.x - p.x, 0, p.x - (box.x + box.w))
  const dy = Math.max(box.y - p.y, 0, p.y - (box.y + box.h))
  return Math.hypot(dx, dy) > LEAVE_DIST
}
