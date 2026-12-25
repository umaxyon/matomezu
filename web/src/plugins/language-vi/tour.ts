// tour の文言のベトナム語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const VI_TOUR = {
  "@matomezu/tour:Tour": "Hướng dẫn",
  "@matomezu/tour:Tours an AI sends to the user by mail": "Hướng dẫn mà AI gửi cho người dùng qua thư",
  "@matomezu/tour:Tour mail": "Hướng dẫn",
  "@matomezu/tour:Send a tour": "Gửi hướng dẫn",
  "@matomezu/tour:Take back a tour": "Rút lại hướng dẫn",
  "@matomezu/tour:End a tour": "Kết thúc hướng dẫn",
  "@matomezu/tour:Take the tour ({count} spots)": "Xem hướng dẫn ({count} bước)",
  "@matomezu/tour:Watched to the end": "Đã xem đến cuối",
  "@matomezu/tour:Stopped at {seen} / {count}": "Đã dừng ở {seen} / {count}",
  "@matomezu/tour:The AI took this tour back": "AI đã rút lại hướng dẫn này",
} as const satisfies Partial<Record<MessageKey, string>>
