// bird の文言のベトナム語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const VI_BIRD = {
  "@matomezu/bird:Bird": "Chim",
  "@matomezu/bird:Add bird": "Thêm chim",
  "@matomezu/bird:Edit bird": "Chỉnh sửa chim",
  "@matomezu/bird:Palette": "Bảng màu",
  "@matomezu/bird:Facing": "Hướng",
  "@matomezu/bird:Caption": "Chú thích",
  "@matomezu/bird:Cancel": "Hủy",
  "@matomezu/bird:Add": "Thêm",
  "@matomezu/bird:OK": "OK",
} as const satisfies Partial<Record<MessageKey, string>>
