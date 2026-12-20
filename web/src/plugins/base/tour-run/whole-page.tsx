// ページ（かブック）だけを指すツアーのスポット: ステージに見えているページの全体を指す。その間は、幕の抜いた所で回したホイールだけ後ろへ通してページを送る

import { boxAround } from "../dialog-host/cutout-holes"
import type { WindowBox } from "../dialog-host/cutout-place"
import { scrollerAt } from "../stage/wheel-chain"
import { paperElementIn, stageElement } from "../utils/stage-element"
import { isZoomWheel } from "../zoom/wheel"

// ステージ stage に見えているページの所: 紙のあるページは、紙をステージの見えている所で切った所（切られていれば縁のとおりに囲む）。
// 紙の無いページは、ステージ（縁のとおりに囲む）。ステージを描いていなければ null
export function pageBoxOn(stage: string): WindowBox | null {
  const view = stageElement(stage)
  if (!view) return null
  const paper = paperElementIn(stage)
  if (!paper) return boxAround([view])
  const s = view.getBoundingClientRect()
  const p = paper.getBoundingClientRect()
  const left = Math.max(s.left, p.left)
  const top = Math.max(s.top, p.top)
  const right = Math.min(s.right, p.right)
  const bottom = Math.min(s.bottom, p.bottom)
  if (right <= left || bottom <= top) return null
  const cut = left !== p.left || top !== p.top || right !== p.right || bottom !== p.bottom
  return { left, top, width: right - left, height: bottom - top, ...(cut ? { snug: true as const } : {}) }
}

// 幕の上で回したホイール（読むところだけ）
export interface WheelOnCurtain {
  clientX: number
  clientY: number
  deltaX: number
  deltaY: number
  shiftKey: boolean
  ctrlKey: boolean
  metaKey: boolean
}

// 幕の上で回したホイール e を、ステージ stage に見えているページの上なら、そのページへ送る: 紙のあるページは pan で紙をずらし、
// 紙の無いページは、その所でまだスクロールできる物をスクロールする。拡大縮小のホイールと、ページの外で回した物は送らない
export function wheelPageOn(
  stage: string,
  e: WheelOnCurtain,
  pan: (stage: string, dx: number, dy: number) => void,
): void {
  if (isZoomWheel(e)) return
  const box = pageBoxOn(stage)
  const view = stageElement(stage)
  if (!box || !view || !inBox(box, e.clientX, e.clientY)) return
  const dx = e.shiftKey ? e.deltaY : e.deltaX
  const dy = e.shiftKey ? e.deltaX : e.deltaY
  if (paperElementIn(stage)) pan(stage, -dx, -dy)
  else scrollerAt(view, e.clientX, e.clientY, dx, dy)?.scrollBy({ left: dx, top: dy })
}

const inBox = (b: WindowBox, x: number, y: number): boolean =>
  x >= b.left && x < b.left + b.width && y >= b.top && y < b.top + b.height
