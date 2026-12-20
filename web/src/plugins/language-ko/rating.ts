// rating の文言の韓国語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const KO_RATING = {
  "@matomezu/rating:Star rating": "별점",
  "@matomezu/rating:Color": "색",
  "@matomezu/rating:Step": "단위",
  "@matomezu/rating:Per star": "별 단위",
  "@matomezu/rating:Up to half": "반 개 단위",
  "@matomezu/rating:Star rating {value} of {max}": "별점 {max} 중 {value}",
  "@matomezu/rating:Number": "숫자",
  "@matomezu/rating:Number hidden": "숨기기",
  "@matomezu/rating:Number shown": "표시",
  "@matomezu/rating:Number of stars": "별 개수",
  "@matomezu/rating:Caption": "캡션",
  "@matomezu/rating:Write caption": "캡션 쓰기",
  "@matomezu/rating:Star rating caption writing": "별점 캡션 쓰기",
  "@matomezu/rating:OK": "확인",
  "@matomezu/rating:Cancel": "취소",
  "@matomezu/rating:Does not fit on the paper": "용지에 들어가지 않음",
} as const satisfies Partial<Record<MessageKey, string>>
