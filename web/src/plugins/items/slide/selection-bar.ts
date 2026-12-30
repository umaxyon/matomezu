// 選んだ描画シェイプのバーの置き場所: 吹き出しの尾のように点のつまみが枠の上へ出ていれば枠の下に、ほかは上に立てる（standsBelow）。
// 立った側で、回すつまみや点のつまみがバーに隠れるときは、隠れなくなるまで枠から離す（barRoom）
import type { Point, Rect } from "../../../plugin-api"
import { STAND_GAP } from "../../base"
import { boundsOf } from "./rect"

// 回すつまみの置き場所（画面の px。Selection が .rotate に渡す）: 枠の右上の角から右へ gap、上へ rise の所に、大きさ size の丸
export const TURN_GRIP = { gap: 6, rise: 24, size: 18 } as const
const CLEARANCE = 2 // つまみとバーの間に空ける画面の px
const ON_EDGE = 0.5 // 枠の辺の上にある点（矢印の両端など）を、計算の誤差で外と見ない幅（紙の px）

// 紙の上の点 points のどれかが、rotation 度回した枠 rect を囲む四角の上へ出ているか
export function standsBelow(rect: Rect, rotation: number, points: readonly Point[]): boolean {
  const top = boundsOf(rect, rotation).y
  return points.some(p => p.y < top - ON_EDGE)
}

// バーを、枠を囲む四角 box からいつものすき間（STAND_GAP）よりさらに離す画面の px（上に立つとき above・下に立つとき below。隠すつまみが無ければ 0）。
// grips はつまみの四角、bar は今のバーの四角（左右と高さだけを見る。上下のどこに立っていてもよい）。どれも画面の px
export function barRoom(box: Rect, grips: readonly Rect[], bar: Rect): { above: number; below: number } {
  const beside = grips.filter(g => g.x < bar.x + bar.w && bar.x < g.x + g.w)
  const top = box.y - STAND_GAP
  const bottom = box.y + box.h + STAND_GAP
  return {
    above: cleared(
      beside.map(g => ({ near: top - (g.y + g.h), far: top - g.y })),
      bar.h,
    ),
    below: cleared(
      beside.map(g => ({ near: g.y - bottom, far: g.y + g.h - bottom })),
      bar.h,
    ),
  }
}

// 枠の側から外へ測ったつまみの範囲 spans に、高さ h のバーが重ならない、いちばん枠に近い離れ
function cleared(spans: readonly { near: number; far: number }[], h: number): number {
  let room = 0
  for (const { near, far } of [...spans].sort((a, b) => a.near - b.near))
    if (far > room && near < room + h) room = Math.ceil(far + CLEARANCE)
  return room
}
