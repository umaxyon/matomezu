// テーマと紙の色の設定のコンポーネント（設定の項目 page-theme・page-paper-color のビュー）。
// テーマはページのタイプが使えるテーマから選ぶ（theme-types.ts。ページのタイプの既定のテーマを選べば値を消す）。紙の色は色を選ぶポップアップで、背景の見本か好きな色を選ぶ（「なし」はテーマの紙の色）

import { useMemo } from "react"
import { RESET_SETTING, withSettings } from "../../../core/book"
import { pageType } from "../../../core/core-catalog"
import { NOT_SET } from "../../../core/def/setting"
import { NO_PAGE } from "../../../core/stage"
import { useMessages } from "../../../ui/i18n"
import { NO_REFUSAL, type SettingControlProps } from "../../../ui/plugin"
import { useCatalog } from "../../../ui/store-context"
import { useRefusedLabel } from "../dialog-host/ChoiceSetting"
import { ColorPicker, NO_COLOR } from "../dialog-host/ColorPicker"
import { compactControlClass } from "../dialog-host/FormParts"
import { SettingLine } from "../dialog-host/SettingLine"
import { kit } from "../kit"
import { settingOr } from "../utils/setting-or"
import { PAGE_PAPER_COLOR, pageTokens } from "./look"
import { themeFits, themesFor } from "./theme-types"
import { shadeOf, useDarkScheme } from "./use-dark-scheme"

// 紙の色の見本（白・淡い灰・淡い黄・淡い緑・淡い青・濃い灰・濃い紺・濃い茶）
const PAPER_PRESETS = ["#ffffff", "#f8fafc", "#fefce8", "#f0fdf4", "#eff6ff", "#1e1e1e", "#0f172a", "#1c1917"]

export function ThemeSetting({ label, help, value, page, refused, onChange, onReset }: SettingControlProps<string>) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  const refusedLabel = useRefusedLabel()
  if (page === NO_PAGE) return null
  const typeTheme = pageType(catalog, page.type).theme
  const chosen = value !== NOT_SET && themeFits(catalog, page.type, value) ? value : typeTheme
  return (
    <SettingLine label={label} help={help}>
      {
        <select
          aria-label={label}
          className={compactControlClass}
          value={chosen}
          onChange={e => (e.target.value === typeTheme ? onReset() : onChange(e.target.value))}
        >
          {themesFor(catalog, page.type).map(th => {
            const why = th.id === chosen ? NO_REFUSAL : refused(th.id)
            return (
              <option key={th.id} value={th.id} disabled={why !== NO_REFUSAL}>
                {refusedLabel(t(th.title), why)}
              </option>
            )
          })}
        </select>
      }
    </SettingLine>
  )
}

export function PaperColorSetting({ label, help, value, page, onChange, onReset }: SettingControlProps<string>) {
  const catalog = useCatalog().core
  const dark = useDarkScheme()
  // 「なし」のときの紙の色: 選んでいるテーマの紙の色
  const none = useMemo(() => {
    if (page === NO_PAGE) return "#ffffff"
    const paper = pageTokens(catalog, withSettings(page, { [PAGE_PAPER_COLOR.id]: RESET_SETTING })).paper
    return paper ? shadeOf(paper, dark) : "#ffffff"
  }, [catalog, page, dark])
  const swatches = PAPER_PRESETS.map(hex => ({ name: hex, hex, label: hex }))
  return (
    <SettingLine label={label} help={help}>
      <ColorPicker
        label={label}
        value={settingOr(value, NO_COLOR)}
        palette={swatches}
        none={none}
        onChange={hex => (hex === NO_COLOR ? onReset() : onChange(hex))}
      />
    </SettingLine>
  )
}
