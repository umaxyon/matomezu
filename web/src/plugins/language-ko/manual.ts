// manual の文言の訳
import type { MessageKey } from "../../plugin-api"

export const KO_MANUAL = {
  "@matomezu/manual:Added plugin: {plugin}": "추가 플러그인　{plugin}",
  "@matomezu/manual:Removing manuals":
    "제거하면 이 플러그인의 매뉴얼과 그 안의 메모 및 표시가 삭제됩니다. 다시 설치해도 메모와 표시는 복원되지 않습니다.",
  "@matomezu/manual:Manuals": "매뉴얼",
  "@matomezu/manual:Read-only": "읽기 전용",
  "@matomezu/manual:Codex settings": "Codex 설정",
  "@matomezu/manual:matomezu intro slides": "matomezu 소개 슬라이드",
  "@matomezu/manual:matomezu intro image": "matomezu 소개 슬라이드 이미지",
  "@matomezu/manual:Read about Codex settings": "Codex 설정 안내 읽기",
} as const satisfies Partial<Record<MessageKey, string>>
