// 右プレスメニューの置き方（画面の px）。道具の在る所は、道具と右プレスボタン（道具と一緒に出すメニューのボタン）を、ポインタを真ん中にした
// 正多角形の角に置く（輪）。右プレスボタンは下の真ん中にそろえてメニューの順に左から右へ、道具はボタンの左の角から時計回りに上側へ置く。
// 道具は組が並べた道具を先に、組の初めの道具（ブックを開いたときの道具）をその最後に、どの組にも入る道具（鳥など）をその後ろに並べる
// （組の初めの道具が、鳥の左に来る）。輪の大きさは角の数によらず同じで、入らないほど角が多いときだけ広げる。
// 画面の端で輪が入らなければ、輪ごと内へ寄せる（ポインタは真ん中からずれる）。ミニマップ（大きさ map）は輪の上に置き、入らなければ下、
// どちらにも入らなければ出さない。
// 道具を並べない所（道具 0 個でミニマップも無い）は、右プレスボタンだけをポインタの下（入らなければ上）に横 1 列で置く
import type { Point, Rect, Size } from "../../../core/geom"
import { clamp } from "../utils/clamp"

export const ICON = 40 // アイコンの大きさ
const GAP = 6 // アイコンの間
const RADIUS = 54 // 輪の真ん中からアイコンの真ん中まで（7 つの角まで、アイコンの間が GAP より空く）
const AWAY = 16 // ボタンだけのときの、ポインタからの離れ
const MARGIN = 6 // 画面の端との間
const LEAVE_DIST = 80 // アイコンとミニマップを合わせた枠からこれより離れたら、押さずに閉じる

export interface PickerLayout {
  slots: Point[] // 道具のアイコンの左上（組の順）
  buttons: Point[] // 右プレスボタンの左上（メニューの順。無いか入らなければ空）
  map: Rect | null // ミニマップの枠（入らなければ null）
  center: Point | null // 輪の真ん中（輪にしない、ボタンだけの置き方なら null）
}

// ミニマップを並べないとき（紙の無いステージ）の、pickerLayout の card
export const NO_MAP = "none"

// 道具 n 個（そのうち組が並べた道具が初めの own 個）と右プレスボタン m 個と、大きさ card のミニマップ（NO_MAP なら並べない）を、ポインタ at の所に置く
export function pickerLayout(
  at: Point,
  tools: { n: number; own: number },
  m: number,
  card: Size | typeof NO_MAP,
  view: Size,
): PickerLayout {
  if (tools.n === 0 && card === NO_MAP) return buttonRow(at, m, view)
  const corners = Math.max(tools.n + m, 1)
  const radius = Math.max(RADIUS, (ICON + GAP) / (2 * Math.sin(Math.PI / Math.max(corners, 2))))
  const reach = radius + ICON / 2
  const center = {
    x: clamp(at.x, MARGIN + reach, view.w - MARGIN - reach),
    y: clamp(at.y, MARGIN + reach, view.h - MARGIN - reach),
  }
  const step = 360 / corners
  // i 番目の角（右プレスボタンの右端を 0 とし、時計回り）のアイコンの左上。右プレスボタンは真下（90 度）を真ん中に
  const corner = (i: number): Point => {
    const a = ((90 + (i - (m - 1) / 2) * step) * Math.PI) / 180
    return { x: center.x + radius * Math.cos(a) - ICON / 2, y: center.y + radius * Math.sin(a) - ICON / 2 }
  }
  const buttons = Array.from({ length: m }, (_, j) => corner(m - 1 - j))
  const order = ringOrder(tools.n, tools.own)
  const slots = Array.from({ length: tools.n }, (_, t) => corner(m + order.indexOf(t)))
  return { slots, buttons, map: card === NO_MAP ? null : mapAround(center, reach, card, view), center }
}

// 道具の、輪に置く順（時計回り。値は組の順の番号）: 組が並べた道具の 2 番目から、組の初めの道具、どの組にも入る道具
function ringOrder(n: number, own: number): number[] {
  const all = Array.from({ length: n }, (_, i) => i)
  if (own <= 1) return all
  return [...all.slice(1, own), 0, ...all.slice(own)]
}

// 真ん中 center・半径 reach の輪の上（入らなければ下）の、大きさ card のミニマップの枠（どちらにも入らなければ null）
function mapAround(center: Point, reach: number, card: Size, view: Size): Rect | null {
  const x = clamp(center.x - card.w / 2, MARGIN, view.w - card.w - MARGIN)
  const up = center.y - reach - GAP - card.h
  if (up >= MARGIN) return { x, y: up, ...card }
  const down = center.y + reach + GAP
  if (down + card.h <= view.h - MARGIN) return { x, y: down, ...card }
  return null
}

// 右プレスボタン m 個だけを、ポインタ at の下（入らなければ上）に横 1 列で置く（どこにも入らなければ置かない）
function buttonRow(at: Point, m: number, view: Size): PickerLayout {
  const none = { slots: [], buttons: [], map: null, center: null }
  if (m === 0) return none
  const span = m * ICON + (m - 1) * GAP
  const x = clamp(at.x - span / 2, MARGIN, view.w - span - MARGIN)
  const y = [at.y + AWAY, at.y - AWAY - ICON].find(t => t >= MARGIN && t + ICON <= view.h - MARGIN)
  if (y === undefined) return none
  return { ...none, buttons: Array.from({ length: m }, (_, i) => ({ x: x + i * (ICON + GAP), y })) }
}

// ポインタ p が、アイコン（道具と右プレスボタン）とミニマップを合わせた枠から LEAVE_DIST より離れたか（何も置いていなければ離れた）
export function leftPicker(layout: PickerLayout, p: Point): boolean {
  const box = pickerBox(layout)
  if (box === null) return true
  const dx = Math.max(box.x - p.x, 0, p.x - box.x - box.w)
  const dy = Math.max(box.y - p.y, 0, p.y - box.y - box.h)
  return Math.hypot(dx, dy) > LEAVE_DIST
}

// アイコン（道具と右プレスボタン）とミニマップを合わせた枠（何も無ければ null）
export function pickerBox(layout: PickerLayout): Rect | null {
  const boxes = [
    ...[...layout.slots, ...layout.buttons].map(s => ({ ...s, w: ICON, h: ICON })),
    ...(layout.map ? [layout.map] : []),
  ]
  if (boxes.length === 0) return null
  const x0 = Math.min(...boxes.map(b => b.x))
  const y0 = Math.min(...boxes.map(b => b.y))
  const w = Math.max(...boxes.map(b => b.x + b.w)) - x0
  const h = Math.max(...boxes.map(b => b.y + b.h)) - y0
  return { x: x0, y: y0, w, h }
}

// 名前を出す側: 輪なら輪の外側で、真ん中から左右にずれたアイコンは横（上のミニマップに重ねない）、真上・真下のアイコンは上か下。
// ボタンだけの横 1 列なら、ポインタ at のある側
export function tipSide(layout: PickerLayout, slot: Point, at: Point): "above" | "below" | "left" | "right" {
  const center = layout.center
  if (!center) return slot.y < at.y ? "below" : "above"
  const dx = slot.x + ICON / 2 - center.x
  if (Math.abs(dx) >= ICON / 2) return dx > 0 ? "right" : "left"
  return slot.y + ICON / 2 < center.y ? "above" : "below"
}

// 名前の位置（出す側の、アイコンの辺の真ん中から間を空けた所）
export function tipPlace(layout: PickerLayout, slot: Point, at: Point) {
  const g = 6
  switch (tipSide(layout, slot, at)) {
    case "right":
      return { left: slot.x + ICON + g, top: slot.y + ICON / 2 }
    case "left":
      return { left: slot.x - g, top: slot.y + ICON / 2 }
    case "below":
      return { left: slot.x + ICON / 2, top: slot.y + ICON + g }
    case "above":
      return { left: slot.x + ICON / 2, top: slot.y - g }
  }
}
