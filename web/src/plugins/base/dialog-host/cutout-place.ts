// 指す物の所だけ抜いて重ねる幕（CutoutModal.tsx・PressCurtain.tsx）の、吹き出しとパネルを置く所の決まり

// 窓の中の四角（画面の座標）
export interface WindowBox {
  left: number
  top: number
  width: number
  height: number
  snug?: true // 周りに空けずに、縁のとおりに囲むか
}

// 吹き出しと抜いた所の間、吹き出しと窓の端の間
const BUBBLE_GAP = 12

// 吹き出しの左上: 抜いた所 hole の下に入ればその下、入らなければ上、どちらも入らなければ右か左、少しだけ重なれば入るなら右か左の窓の端、それも無理なら null（lowBubbleAt で出す）。
// 横（上下に出すとき）と縦（左右に出すとき）は抜いた所の真ん中に合わせ、窓の端からはみ出さないよう寄せる。hole が無ければ窓の真ん中。
// 一緒に抜く所 also があれば、まずどれも隠さない所を同じ順に探し、無ければ hole だけを避ける
export function bubbleAt(
  hole: WindowBox | null,
  size: { width: number; height: number },
  view: { width: number; height: number },
  also: readonly WindowBox[] = [],
): { left: number; top: number } | null {
  if (!hole) return { left: (view.width - size.width) / 2, top: (view.height - size.height) / 2 }
  return (
    (also.length > 0 ? beside(around([hole, ...also]), size, view) : null) ??
    beside(hole, size, view) ??
    atEdge(hole, size, view)
  )
}

// どこに出しても hole を隠す吹き出し（横長で低くした物）の左上: 窓の下の端（上のほうに見出しなどの読む物が多い）。上の端なら hole に重ならないときは、上の端
export function lowBubbleAt(
  hole: WindowBox,
  size: { width: number; height: number },
  view: { width: number; height: number },
): { left: number; top: number } {
  const free = BUBBLE_GAP + size.height <= hole.top
  return { left: (view.width - size.width) / 2, top: free ? BUBBLE_GAP : view.height - size.height - BUBBLE_GAP }
}

// 右か左の窓の端に寄せれば、hole に重なるのが幅の 4 分の 1 までの所（重なりの少ない側。どちらも超えれば null）
function atEdge(
  hole: WindowBox,
  size: { width: number; height: number },
  view: { width: number; height: number },
): { left: number; top: number } | null {
  const right = view.width - size.width - BUBBLE_GAP
  const overRight = hole.left + hole.width - right
  const overLeft = BUBBLE_GAP + size.width - hole.left
  if (Math.min(overRight, overLeft) > size.width / 4) return null
  const top = Math.max(
    BUBBLE_GAP,
    Math.min(hole.top + (hole.height - size.height) / 2, view.height - size.height - BUBBLE_GAP),
  )
  return { left: overRight <= overLeft ? right : BUBBLE_GAP, top }
}

// 四角の並びを囲む四角（並びは空でない）
function around(boxes: readonly WindowBox[]): WindowBox {
  const left = Math.min(...boxes.map(b => b.left))
  const top = Math.min(...boxes.map(b => b.top))
  const right = Math.max(...boxes.map(b => b.left + b.width))
  const bottom = Math.max(...boxes.map(b => b.top + b.height))
  return { left, top, width: right - left, height: bottom - top }
}

// hole の下・上・右・左のうち、初めに入る所（どこにも入らなければ null）
function beside(
  hole: WindowBox,
  size: { width: number; height: number },
  view: { width: number; height: number },
): { left: number; top: number } | null {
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
  return null
}

// 窓の隅の名
export type WindowCorner = "bottom-right" | "bottom-left" | "top-right" | "top-left"

// 隅に置くパネルと窓の端の間（Dialog.module.css の pressPanel と同じ）
const PANEL_GAP = 16

// 大きさ size のパネルを置く窓の隅: 四角 avoid のどれにも重ならない隅を、右下・左下・右上・左上の順に探す（どこも重なれば右下）
export function clearCorner(
  size: { width: number; height: number },
  avoid: readonly WindowBox[],
  view: { width: number; height: number },
): WindowCorner {
  return freeCorner(size, avoid, view, PANEL_GAP)?.corner ?? "bottom-right"
}

// 吹き出しを置く窓の隅の左上: 四角 avoid のどれにも重ならない隅を、clearCorner と同じ順に探す（どこも重なれば null）
export function cornerBubbleAt(
  size: { width: number; height: number },
  avoid: readonly WindowBox[],
  view: { width: number; height: number },
): { left: number; top: number } | null {
  const found = freeCorner(size, avoid, view, BUBBLE_GAP)
  return found && { left: found.left, top: found.top }
}

// 窓の右下の隅の左上（吹き出しを、どこに重なってもよいから隅に置くとき）
export function lastCornerAt(
  size: { width: number; height: number },
  view: { width: number; height: number },
): { left: number; top: number } {
  return { left: view.width - BUBBLE_GAP - size.width, top: view.height - BUBBLE_GAP - size.height }
}

// 窓の端から gap 離した隅のうち、avoid のどれにも重ならない初めの物（右下・左下・右上・左上の順。どこも重なれば null）
function freeCorner(
  size: { width: number; height: number },
  avoid: readonly WindowBox[],
  view: { width: number; height: number },
  gap: number,
): { corner: WindowCorner; left: number; top: number } | null {
  const right = view.width - gap - size.width
  const bottom = view.height - gap - size.height
  const clear = (left: number, top: number) =>
    avoid.every(
      b =>
        b.left >= left + size.width ||
        b.left + b.width <= left ||
        b.top >= top + size.height ||
        b.top + b.height <= top,
    )
  const corners: readonly { corner: WindowCorner; left: number; top: number }[] = [
    { corner: "bottom-right", left: right, top: bottom },
    { corner: "bottom-left", left: gap, top: bottom },
    { corner: "top-right", left: right, top: gap },
    { corner: "top-left", left: gap, top: gap },
  ]
  return corners.find(c => clear(c.left, c.top)) ?? null
}

// 大きさ view の窓のうち、四角 holes のどれにも入らない所を、重ならない四角の並びに分けた物（四角どうしは重なっていてもよい）
export function boxesAround(holes: readonly WindowBox[], view: { width: number; height: number }): WindowBox[] {
  const lines = (max: number, ends: readonly number[]) =>
    [...new Set([0, ...ends.map(n => Math.max(0, Math.min(n, max))), max])].sort((a, b) => a - b)
  const xs = lines(
    view.width,
    holes.flatMap(h => [h.left, h.left + h.width]),
  )
  const ys = lines(
    view.height,
    holes.flatMap(h => [h.top, h.top + h.height]),
  )
  return ys.slice(1).flatMap((bottom, j) =>
    xs.slice(1).flatMap((right, i) => {
      const left = xs[i] ?? 0
      const top = ys[j] ?? 0
      const inHole = holes.some(
        h => h.left <= left && right <= h.left + h.width && h.top <= top && bottom <= h.top + h.height,
      )
      return inHole ? [] : [{ left, top, width: right - left, height: bottom - top }]
    }),
  )
}
