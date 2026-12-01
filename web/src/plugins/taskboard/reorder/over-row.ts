// つまみのドラッグで、ポインタの所の行を決める（純粋）
import { within } from "../../base"

interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

// 行（rows は id と窓の座標の四角）を全部囲む四角の外に margin を足した範囲にポインタ p があれば、並びの向き axis でポインタを含む行（すき間なら近い方の行）の id。
// 範囲の外なら null（そこで離すと取り消す）
export function overRow(
  rows: readonly { id: string; box: Box }[],
  p: { x: number; y: number },
  axis: "x" | "y",
  margin: number,
): string | null {
  if (rows.length === 0) return null
  const all = {
    left: Math.min(...rows.map(r => r.box.left)),
    right: Math.max(...rows.map(r => r.box.right)),
    top: Math.min(...rows.map(r => r.box.top)),
    bottom: Math.max(...rows.map(r => r.box.bottom)),
  }
  if (!within(all, p, margin)) return null
  const at = axis === "x" ? p.x : p.y
  const away = (b: Box) => {
    const [from, to] = axis === "x" ? [b.left, b.right] : [b.top, b.bottom]
    return at < from ? from - at : at > to ? at - to : 0
  }
  return rows.reduce((best, r) => (away(r.box) < away(best.box) ? r : best)).id
}
