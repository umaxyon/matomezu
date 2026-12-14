// rating の文言の中国語（繁体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_TW_RATING = {
  "@matomezu/rating:Star rating": "星級評分",
  "@matomezu/rating:Color": "顏色",
  "@matomezu/rating:Step": "刻度",
  "@matomezu/rating:Per star": "每顆星",
  "@matomezu/rating:Up to half": "最小半顆",
  "@matomezu/rating:Star rating {value} of {max}": "星級評分 {value} / {max}",
  "@matomezu/rating:Number": "數字",
  "@matomezu/rating:Number hidden": "隱藏",
  "@matomezu/rating:Number shown": "顯示",
  "@matomezu/rating:Number of stars": "星星數量",
  "@matomezu/rating:Caption": "標題",
  "@matomezu/rating:Write caption": "寫入標題",
  "@matomezu/rating:Star rating caption writing": "寫入星級評分標題",
  "@matomezu/rating:OK": "確定",
  "@matomezu/rating:Cancel": "取消",
  "@matomezu/rating:Does not fit on the paper": "超出紙張範圍",
} as const satisfies Partial<Record<MessageKey, string>>
