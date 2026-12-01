// 縦の位置の見た目: 名前と、アイコン（枠の中の上・真ん中・下に短い横線）
import type { MessageKey } from "../../../plugin-api"
import { kit } from "./kit"
import type { VAlign } from "./size"

// 縦の位置のアイコン（枠の中の上・真ん中・下に短い横線）
const vAlignIcon = (y: number) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="4" y="4" width="16" height="16" rx="2" />
    <path d={`M8 ${y}h8`} />
  </svg>
)
export const VALIGN_LOOK: Record<VAlign, { label: MessageKey; icon: ReturnType<typeof vAlignIcon> }> = {
  top: { label: kit.message("Top"), icon: vAlignIcon(8) },
  middle: { label: kit.message("Middle"), icon: vAlignIcon(12) },
  bottom: { label: kit.message("Bottom"), icon: vAlignIcon(16) },
}
