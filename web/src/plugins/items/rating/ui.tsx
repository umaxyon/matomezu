// 星の段階評価の見た目: 形のビューと、ツールボックスのアイコン（星 3 つ、2 つを塗る）
import { definePluginUi } from "../../../plugin-api/ui"
import { RATING_PLUGIN } from "."
import { RatingView } from "./RatingView"
import { RATING } from "./rating"

const STAR = "M5 1.5l1.1 2.3 2.5.3-1.8 1.7.5 2.5L5 7.1 2.7 8.3l.5-2.5L1.4 4.1l2.5-.3z"
const RATING_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={STAR} transform="translate(0 7)" fill="currentColor" />
    <path d={STAR} transform="translate(7 7)" fill="currentColor" />
    <path d={STAR} transform="translate(14 7)" />
  </svg>
)

export const RATING_UI = definePluginUi(RATING_PLUGIN, {
  items: { [RATING.id]: { view: RatingView, icon: RATING_ICON } },
})
