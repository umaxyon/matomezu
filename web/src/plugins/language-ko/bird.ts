// bird の文言の韓国語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const KO_BIRD = {
  "@matomezu/bird:Bird": "새",
  "@matomezu/bird:Add bird": "새 추가",
  "@matomezu/bird:Edit bird": "새 편집",
  "@matomezu/bird:Palette": "팔레트",
  "@matomezu/bird:Facing": "방향",
  "@matomezu/bird:Caption": "캡션",
  "@matomezu/bird:Cancel": "취소",
  "@matomezu/bird:Add": "추가",
  "@matomezu/bird:OK": "확인",
} as const satisfies Partial<Record<MessageKey, string>>
