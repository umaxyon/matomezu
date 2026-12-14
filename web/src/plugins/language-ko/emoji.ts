// emoji の文言の韓国語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const KO_EMOJI = {
  "@matomezu/emoji:Emoji": "이모지",
  "@matomezu/emoji:Pick emoji from a panel or with :name in any text field":
    "패널에서 고르거나 텍스트 필드에 :name으로 이모지 입력",
  "@matomezu/emoji:Open emoji panel": "이모지 패널 열기",
  "@matomezu/emoji:Recent emoji": "최근 이모지",
  "@matomezu/emoji:Emoji skin tone": "이모지 피부색",
  "@matomezu/emoji:No skin tone": "피부색 없음",
  "@matomezu/emoji:Light skin tone": "밝은 피부색",
  "@matomezu/emoji:Medium-light skin tone": "약간 밝은 피부색",
  "@matomezu/emoji:Medium skin tone": "중간 피부색",
  "@matomezu/emoji:Medium-dark skin tone": "약간 어두운 피부색",
  "@matomezu/emoji:Dark skin tone": "어두운 피부색",
  "@matomezu/emoji:Skin tone": "피부색",
  "@matomezu/emoji:Search": "검색",
  "@matomezu/emoji:Search results": "검색 결과",
  "@matomezu/emoji:Recently used": "최근 사용",
  "@matomezu/emoji:Smileys & emotion": "표정과 감정",
  "@matomezu/emoji:People & body": "사람과 신체",
  "@matomezu/emoji:Animals & nature": "동물과 자연",
  "@matomezu/emoji:Food & drink": "음식과 음료",
  "@matomezu/emoji:Travel & places": "여행과 장소",
  "@matomezu/emoji:Activities": "활동",
  "@matomezu/emoji:Objects": "사물",
  "@matomezu/emoji:Symbols": "기호",
  "@matomezu/emoji:Flags": "깃발",
  "@matomezu/emoji:Loading emoji": "이모지를 불러오는 중",
  "@matomezu/emoji:No emoji found": "이모지를 찾지 못했습니다",
  "@matomezu/emoji:Cannot read emoji": "이모지를 읽을 수 없습니다",
} as const satisfies Partial<Record<MessageKey, string>>
