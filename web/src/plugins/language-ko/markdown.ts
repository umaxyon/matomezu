// markdown の文言の韓国語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const KO_MARKDOWN = {
  "@matomezu/markdown:Meeting notes": "회의록",
  "@matomezu/markdown:To write down a meeting: what was decided and what is left to do":
    "회의 내용 기록: 정한 일과 남은 할 일",
  "@matomezu/markdown:Weekly meeting": "주간 회의",
  "@matomezu/markdown:Decided": "결정 사항",
  "@matomezu/markdown:Release on the 20th": "20일에 릴리스",
  "@matomezu/markdown:Keep the old screen for a month": "기존 화면을 한 달 동안 유지",
  "@matomezu/markdown:To do": "할 일",
  "@matomezu/markdown:Update the manual": "매뉴얼 업데이트",
  "@matomezu/markdown:Tell the customers": "고객에게 알리기",
  "@matomezu/markdown:Markdown": "Markdown",
  "@matomezu/markdown:GitHub-like": "GitHub 스타일",
  "@matomezu/markdown:Source": "소스",
  "@matomezu/markdown:Preview": "미리 보기",
  "@matomezu/markdown:Source only": "소스만",
  "@matomezu/markdown:Side by side": "좌우로 나란히",
  "@matomezu/markdown:Top and bottom": "위아래로",
  "@matomezu/markdown:Preview only": "미리 보기만",
  "@matomezu/markdown:Panes": "창 배치",
  "@matomezu/markdown:Line numbers": "줄 번호",
  "@matomezu/markdown:Underline the cursor line": "커서가 있는 줄에 밑줄",
  "@matomezu/markdown:Show spaces and tabs": "공백과 탭 표시",
  "@matomezu/markdown:Tab key": "Tab 키",
  "@matomezu/markdown:Number of spaces": "공백 수",
  "@matomezu/markdown:Spaces": "공백",
  "@matomezu/markdown:Tab": "탭",
  "@matomezu/markdown:Right-click: Markdown": "오른쪽 클릭: Markdown",
} as const satisfies Partial<Record<MessageKey, string>>
