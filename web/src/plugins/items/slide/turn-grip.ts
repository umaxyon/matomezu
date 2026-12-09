// 回すつまみとバー: 選んだ描画シェイプのバーは、回した枠を囲む四角の上に、右の端をそろえて立つ。回すつまみは枠の右上の角の斜め外にあり、枠と一緒に回るので、
// 回した向きによってはバーの下に入る。そのときだけ、つまみの分バーを上げる（turnGripRoom）
import type { Rect } from "../../../plugin-api"

// 回すつまみの置き場所（画面の px。Selection が .rotate に渡す）: 枠の右上の角から右へ gap、上へ rise の所に、大きさ size の丸
export const TURN_GRIP = { gap: 6, rise: 24, size: 18 } as const
export const BAR_GAP = 6 // バーと枠のすき間（base の stand-place の STAND_GAP と同じ。テストで確かめる）
const CLEARANCE = 2 // つまみとバーの間に空ける画面の px

// 紙の上の枠 rect を、真ん中で rotation 度（時計回り）回したとき、回すつまみがバーの下に入るなら、バーを上げる画面の px（入らなければ 0）。zoom は紙の倍率。
// バーは、回した枠を囲む四角の上の辺から BAR_GAP 上に下の辺を置き、右の端をその四角の右の端にそろえる。つまみの左の端がその右の端より右なら、バーの下に入らない
export function turnGripRoom(rect: Rect, rotation: number, zoom: number): number {
  const rad = (rotation * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const center = { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 }
  const turned = (dx: number, dy: number) => ({ x: center.x + dx * cos - dy * sin, y: center.y + dx * sin + dy * cos })
  const corners = [
    turned(-rect.w / 2, -rect.h / 2),
    turned(rect.w / 2, -rect.h / 2),
    turned(rect.w / 2, rect.h / 2),
    turned(-rect.w / 2, rect.h / 2),
  ]
  const top = Math.min(...corners.map(c => c.y))
  const right = Math.max(...corners.map(c => c.x))
  const r = TURN_GRIP.size / 2 / zoom
  const grip = turned(rect.w / 2 + TURN_GRIP.gap / zoom + r, -rect.h / 2 - TURN_GRIP.rise / zoom + r)
  if (grip.x - r >= right) return 0
  const below = top - BAR_GAP / zoom - (grip.y - r) // バーの下の辺から、つまみの上の端までの深さ（紙の単位）
  return below > 0 ? Math.ceil(below * zoom + CLEARANCE) : 0
}
