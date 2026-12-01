// ポインタのドラッグを始めるまでに動かす px（押しただけ・少しぶれただけはクリックとして扱う）
export const DRAG_START = 4

// 四角 box（窓の座標）の外に margin を足した範囲の中にポインタ p があるか（ドラッグを並びの外で離したら取り消すかを決める）
export function within(
  box: { left: number; right: number; top: number; bottom: number },
  p: { x: number; y: number },
  margin: number,
): boolean {
  return p.x >= box.left - margin && p.x <= box.right + margin && p.y >= box.top - margin && p.y <= box.bottom + margin
}
