// manual の文言の訳
import type { MessageKey } from "../../plugin-api"

export const VI_MANUAL = {
  "@matomezu/manual:Added plugin: {plugin}": "Plugin bổ sung: {plugin}",
  "@matomezu/manual:Removing manuals":
    "Gỡ cài đặt sẽ xóa các tài liệu hướng dẫn của plugin này cùng ghi chú và dấu trên đó. Cài lại sẽ không khôi phục được ghi chú hay dấu.",
  "@matomezu/manual:Read-only": "Chỉ đọc",
  "@matomezu/manual:Codex settings": "Cài đặt Codex",
  "@matomezu/manual:matomezu intro slides": "Trang chiếu giới thiệu matomezu",
  "@matomezu/manual:matomezu intro image": "Hình ảnh giới thiệu matomezu",
  "@matomezu/manual:Read about Codex settings": "Đọc về cài đặt Codex",
} as const satisfies Partial<Record<MessageKey, string>>
