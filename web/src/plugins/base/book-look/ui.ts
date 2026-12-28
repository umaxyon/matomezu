// ブックの見た目の設定の見た目: テーマと紙の色の設定の項目のビュー

import { PaperColorSetting, ThemeSetting } from "./LookSettings"
import { PAGE_PAPER_COLOR, PAGE_THEME } from "./look"

export const BOOK_LOOK_SETTING_VIEWS = {
  [PAGE_THEME.id]: { control: ThemeSetting },
  [PAGE_PAPER_COLOR.id]: { control: PaperColorSetting },
}

export { usePageDark } from "./use-dark-scheme"
