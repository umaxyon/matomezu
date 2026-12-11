// 形の編集のダイアログが共に使う入力Form: テーマの選択（先頭は「ページのテーマ」）と、テーマの色の見本から選ぶ色の行

import { useMessages } from "../../../ui/i18n"
import { ColorPicker, NO_COLOR } from "../dialog-host/ColorPicker"
import { controlClass, rowClass } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { NO_SWATCHES, type Swatches, usePageThemes } from "./parts"

// テーマの選択の始めの値: 形のテーマ theme が描いているページのタイプで使えればそれ、使えなければ「ページのテーマ」（空）。
// データのテーマは、変えない限り残す（使えないテーマもそのまま）
export function useStartTheme(theme?: string): string {
  const themes = usePageThemes()
  return themes.some(th => th.id === theme) ? (theme ?? "") : ""
}

// テーマの選択: 先頭は「ページのテーマ」（値は空）、続けてページのタイプが使えるテーマ
export function ThemeSelect({
  id,
  value,
  onChange,
}: {
  id?: string
  value: string
  onChange: (theme: string) => void
}) {
  const t = useMessages(kit)
  const themes = usePageThemes()
  return (
    <select id={id} className={controlClass} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">{t("Page's theme")}</option>
      {themes.map(th => (
        <option key={th.id} value={th.id}>
          {t(th.title)}
        </option>
      ))}
    </select>
  )
}

// 色の行: 「色」の名前と、色の見本 swatches から選ぶ色（value が無ければ「なし」。選べば onPick、「なし」にすれば onClear）。見本が無ければ描かない。className は行の見た目（無ければ入力のダイアログの行）
export function ColorRow({
  swatches,
  value,
  onPick,
  onClear,
  className = rowClass,
}: {
  swatches: Swatches | typeof NO_SWATCHES
  value?: string
  onPick: (color: string) => void
  onClear: () => void
  className?: string
}) {
  const t = useMessages(kit)
  if (swatches === NO_SWATCHES) return null
  return (
    <div className={className}>
      <span>{t("Color")}</span>
      <ColorPicker
        label={t("Color")}
        value={value ?? NO_COLOR}
        palette={swatches.palette}
        none={swatches.none}
        onChange={c => (c === NO_COLOR ? onClear() : onPick(c))}
      />
    </div>
  )
}
