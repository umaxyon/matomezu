// 押す物の下に開いた物を、見えている所に収める置き方の計算（測るのは use-opened-in-sight）
import { fitInside } from "../utils/fit"
import type { ScreenBox } from "../utils/screen-box"

// 押す物と開いた物のあいだ（開く物の CSS が空ける幅と同じ）
const GAP = 4

// 押す物 opener の下に、左端をそろえて開いた物 opened を、見えている所 seen に収める置き方。x は左右へずらす幅（入り切らなければ左をそろえる）、
// above は、下に入らず上なら入るので上に開くか。gap は押す物と開いた物のあいだ
export function keepOpenedIn(
  opened: ScreenBox,
  opener: ScreenBox,
  seen: ScreenBox,
  gap = GAP,
): { x: number; above: boolean } {
  const size = { w: opened.right - opened.left, h: opened.bottom - opened.top }
  const at = fitInside({ x: opened.left - seen.left, y: 0 }, { w: size.w, h: 0 }, { w: seen.right - seen.left, h: 0 })
  const below = opener.bottom + gap + size.h <= seen.bottom
  return { x: at.x + seen.left - opened.left, above: !below && opener.top - gap - size.h >= seen.top }
}
