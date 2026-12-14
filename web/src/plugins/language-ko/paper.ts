// paper の文言の韓国語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const KO_PAPER = {
  "@matomezu/paper:Place item": "아이템 배치",
  "@matomezu/paper:Move items": "아이템 이동",
  "@matomezu/paper:Update item": "아이템 업데이트",
  "@matomezu/paper:Resize item": "아이템 크기 변경",
  "@matomezu/paper:Remove items": "아이템 제거",
  "@matomezu/paper:Reparent item": "아이템 상위 변경",
  "@matomezu/paper:Paste items": "아이템 붙여넣기",
  "@matomezu/paper:Cut": "잘라내기",
  "@matomezu/paper:Settings…": "설정…",
  "@matomezu/paper:Copy": "복사",
  "@matomezu/paper:Paste": "붙여넣기",
  "@matomezu/paper:Duplicate": "복제",
  "@matomezu/paper:Cannot be copied": "복사할 수 없음",
  "@matomezu/paper:It was copied in another matomezu": "다른 matomezu에서 복사한 것입니다",
  "@matomezu/paper:The plugins were updated, so this copy cannot be pasted":
    "플러그인이 업데이트되어 이 복사본은 붙여넣을 수 없습니다",
  "@matomezu/paper:Delete": "삭제",
  "@matomezu/paper:Select all": "모두 선택",
  "@matomezu/paper:Does not fit on the paper": "용지에 들어가지 않음",
  "@matomezu/paper:No free spot": "빈자리 없음",
  "@matomezu/paper:Paper": "용지",
  "@matomezu/paper:Right-click: paper": "오른쪽 클릭: 용지",
  "@matomezu/paper:Right-click: item": "오른쪽 클릭: 아이템",
} as const satisfies Partial<Record<MessageKey, string>>
