// tour の文言の韓国語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const KO_TOUR = {
  "@matomezu/tour:Tour": "투어",
  "@matomezu/tour:Tours an AI sends to the user by mail": "AI가 사용자에게 우편으로 보내는 투어",
  "@matomezu/tour:Tour mail": "투어",
  "@matomezu/tour:Send a tour": "투어 보내기",
  "@matomezu/tour:Take back a tour": "투어 회수",
  "@matomezu/tour:End a tour": "투어 종료",
  "@matomezu/tour:Take the tour ({count} spots)": "투어 시작 ({count}개 지점)",
  "@matomezu/tour:Watched to the end": "끝까지 봤습니다",
  "@matomezu/tour:Stopped at {seen} / {count}": "{seen} / {count}에서 중단",
  "@matomezu/tour:The AI took this tour back": "AI가 이 투어를 회수했습니다",
} as const satisfies Partial<Record<MessageKey, string>>
