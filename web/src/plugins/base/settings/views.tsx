// 土台が読む利用者の設定の項目のビュー: 言語（言語パックの名前）・スキン（スキンの名前と自動）

import { useMessages } from "../../../ui/i18n"
import type { UserSettingControlProps } from "../../../ui/plugin"
import { useCatalog } from "../../../ui/store-context"
import { useSettings } from "../../../ui/view-hooks"
import { SettingLine } from "../dialog-host/SettingLine"
import { kit } from "../kit"
import { settingOr } from "../utils/setting-or"
import styles from "./UserSettings.module.css"
import { shownLanguagePack } from "./user-settings"

export function LangSetting({ label, onChange }: UserSettingControlProps<string>) {
  const catalog = useCatalog().core
  const { lang, values } = useSettings()
  return (
    <SettingLine label={label}>
      <select
        className={styles.control}
        aria-label={label}
        value={shownLanguagePack(catalog, values, lang)}
        onChange={e => onChange(e.target.value)}
      >
        {[...catalog.languagePacks.values()].map(p => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </SettingLine>
  )
}

export function SkinSetting({ label, value, onChange }: UserSettingControlProps<string>) {
  const t = useMessages(kit)
  const catalog = useCatalog().core
  return (
    <SettingLine label={label}>
      <select
        className={styles.control}
        aria-label={label}
        value={settingOr(value, undefined)}
        onChange={e => onChange(e.target.value)}
      >
        <option value="auto">{t("Auto")}</option>
        {[...catalog.skins.values()].map(s => (
          <option key={s.id} value={s.id}>
            {t(s.title)}
          </option>
        ))}
      </select>
    </SettingLine>
  )
}
