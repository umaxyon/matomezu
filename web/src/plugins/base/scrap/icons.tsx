// スクラップのコマンドのアイコン: 切り抜くのはさみ
import { icon } from "../utils/icon"
import { SCRAP_CUT_COMMAND } from "."

const SCISSORS = icon(
  <>
    <circle cx="6" cy="6" r="3" />
    <circle cx="6" cy="18" r="3" />
    <path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12" />
  </>,
)

export const SCRAP_ICONS = {
  [SCRAP_CUT_COMMAND.id]: SCISSORS,
}
