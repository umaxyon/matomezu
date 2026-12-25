// 画面の位置の四角と、その重なり

export interface ScreenBox {
  left: number
  top: number
  right: number
  bottom: number
}

// 四角 a と b の重なり（重ならなければ、right が left 以下か、bottom が top 以下になる）
export const overlapOf = (a: ScreenBox, b: ScreenBox): ScreenBox => ({
  left: Math.max(a.left, b.left),
  top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right),
  bottom: Math.min(a.bottom, b.bottom),
})

// 四角 b に広さがあるか
export const hasArea = (b: ScreenBox): boolean => b.left < b.right && b.top < b.bottom
