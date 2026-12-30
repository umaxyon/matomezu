// 土台の文言の韓国語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const KO_CORE = {
  "An edit could not be saved": "편집을 저장하지 못했습니다",
  "Timed out": "시간 초과",
  "This was not sent. Click the screen once, then try again":
    "보내지 않았습니다. 화면을 한 번 클릭한 다음 다시 시도하세요",
  "Text that changed while the AI was using this browser was not kept. Check what you wrote":
    "AI가 이 브라우저를 조작하는 동안 바뀐 글자는 저장하지 않았습니다. 작성한 내용을 확인하세요",
  "The data written by another version of the plugin is kept, so this cannot be written":
    "다른 버전의 플러그인이 쓴 데이터가 남아 있어 쓸 수 없습니다",
  "Whole screen": "화면 전체",
  "Screens without stages": "스테이지가 없는 화면",
  "While writing text": "텍스트를 쓰는 동안",
  Stage: "스테이지",
  "While a dialog is open": "대화 상자가 열려 있는 동안",
  "While a context menu is open": "컨텍스트 메뉴가 열려 있는 동안",
  "While the right-press menu is open": "오른쪽 길게 누르기 메뉴가 열려 있는 동안",
} as const satisfies Partial<Record<MessageKey, string>>
