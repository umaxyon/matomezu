// スクラップのコマンドのアイコン: 切り抜く・元を開く
import { MENU_ICONS } from "../utils/menu-icons"
import { SCRAP_CUT_COMMAND, SCRAP_OPEN_ORIGINAL } from "."

export const SCRAP_ICONS = {
  [SCRAP_CUT_COMMAND.id]: MENU_ICONS.scrap,
  [SCRAP_OPEN_ORIGINAL.id]: MENU_ICONS.source,
}
