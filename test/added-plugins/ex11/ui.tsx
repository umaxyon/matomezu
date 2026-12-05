// ex11 の見た目: ディレクトリ構成図の中身のアイコンに足した値の絵を結ぶ
import { definePluginUi } from "matomezu/ui"
import { EX11, ICON_REVIEW } from "."

const REVIEW_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M5 12l4 4 10-10" fill="none" stroke="currentColor" strokeWidth="2" />
  </svg>
)

export default definePluginUi(EX11, { enumValueIcons: { [ICON_REVIEW.id]: REVIEW_ICON } })
