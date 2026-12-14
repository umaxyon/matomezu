// scrap の文言の韓国語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const KO_SCRAP = {
  "@matomezu/scrap:Scrap box": "스크랩",
  "@matomezu/scrap:Scrap settings": "스크랩 설정",
  "@matomezu/scrap:Border": "테두리",
  "@matomezu/scrap:Border color": "테두리 색",
  "@matomezu/scrap:Cancel": "취소",
  "@matomezu/scrap:OK": "확인",
} as const satisfies Partial<Record<MessageKey, string>>
