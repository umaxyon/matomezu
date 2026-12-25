// rating の文言のベトナム語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const VI_RATING = {
  "@matomezu/rating:Star rating": "Đánh giá sao",
  "@matomezu/rating:Color": "Màu",
  "@matomezu/rating:Step": "Bước nhảy",
  "@matomezu/rating:Per star": "Theo từng sao",
  "@matomezu/rating:Up to half": "Đến nửa sao",
  "@matomezu/rating:Star rating {value} of {max}": "Đánh giá sao {value} trên {max}",
  "@matomezu/rating:Number": "Số",
  "@matomezu/rating:Number hidden": "Ẩn",
  "@matomezu/rating:Number shown": "Hiện",
  "@matomezu/rating:Number of stars": "Số sao",
  "@matomezu/rating:Caption": "Chú thích",
  "@matomezu/rating:Write caption": "Viết chú thích",
  "@matomezu/rating:Star rating caption writing": "Viết chú thích đánh giá sao",
  "@matomezu/rating:OK": "OK",
  "@matomezu/rating:Cancel": "Hủy",
  "@matomezu/rating:Does not fit on the paper": "Không vừa trên giấy",
} as const satisfies Partial<Record<MessageKey, string>>
