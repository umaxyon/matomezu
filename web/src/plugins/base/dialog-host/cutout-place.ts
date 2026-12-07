// 指す物を抜いて重ねるモーダル（CutoutModal.tsx）の、吹き出しを置く所の決まり

// 窓の中の四角（画面の座標）
export interface WindowBox {
  left: number
  top: number
  width: number
  height: number
}

// 吹き出しと抜いた所の間、吹き出しと窓の端の間
const BUBBLE_GAP = 12

// 吹き出しの左上: 抜いた所 hole の下に入ればその下、入らなければ上、どちらも入らなければ右か左、それも無理なら窓の真ん中。
// 横（上下に出すとき）と縦（左右に出すとき）は抜いた所の真ん中に合わせ、窓の端からはみ出さないよう寄せる。hole が無ければ窓の真ん中
export function bubbleAt(
  hole: WindowBox | null,
  size: { width: number; height: number },
  view: { width: number; height: number },
): { left: number; top: number } {
  const center = { left: (view.width - size.width) / 2, top: (view.height - size.height) / 2 }
  if (!hole) return center
  const clampX = (x: number) => Math.max(BUBBLE_GAP, Math.min(x, view.width - size.width - BUBBLE_GAP))
  const clampY = (y: number) => Math.max(BUBBLE_GAP, Math.min(y, view.height - size.height - BUBBLE_GAP))
  const midX = clampX(hole.left + (hole.width - size.width) / 2)
  const midY = clampY(hole.top + (hole.height - size.height) / 2)
  const below = hole.top + hole.height + BUBBLE_GAP
  if (below + size.height + BUBBLE_GAP <= view.height) return { left: midX, top: below }
  const above = hole.top - BUBBLE_GAP - size.height
  if (above >= BUBBLE_GAP) return { left: midX, top: above }
  const right = hole.left + hole.width + BUBBLE_GAP
  if (right + size.width + BUBBLE_GAP <= view.width) return { left: right, top: midY }
  const left = hole.left - BUBBLE_GAP - size.width
  if (left >= BUBBLE_GAP) return { left, top: midY }
  return center
}
