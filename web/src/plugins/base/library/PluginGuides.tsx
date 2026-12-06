// 読めない物のフォルダの一覧の上の帯: 読めない訳の分かるプラグインごとに 1 行（reasons.tsx の pluginGuidesOf）。
// 無効なら［設定で有効にする］、動いていなければ［設定で見る］で、設定画面のプラグインの設定カテゴリを、そのプラグインの行に絞って開く（有効にするのは設定画面の確かめを通す）。
// 入っていなければ、次の行に入れるコマンドの形を出す。ビジターの窓では、有効の設定を変えられないのでボタンを出さない
import { isVisitor } from "../../../core/actor"
import { useMessages } from "../../../ui/i18n"
import { useActor } from "../../../ui/store-context"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { PLUGINS_CATEGORY } from "../settings/categories"
import { usePluginTitle } from "../settings/hooks"
import { useOpenSettings } from "../settings/open-settings"
import { useMatomezuCommand } from "../window-io/hooks"
import styles from "./LibraryView.module.css"
import type { PluginGuide } from "./reasons"

export function PluginGuides({ guides }: { guides: readonly PluginGuide[] }) {
  if (guides.length === 0) return null
  return (
    <ul className={styles.guides}>
      {guides.map(guide => (
        <PluginGuideRow key={guide.plugin} guide={guide} />
      ))}
    </ul>
  )
}

function PluginGuideRow({ guide }: { guide: PluginGuide }) {
  const t = useMessages(kit)
  const title = usePluginTitle()
  const open = useOpenSettings(PLUGINS_CATEGORY.id, guide.plugin)
  const settable = !isVisitor(useActor())
  const command = useMatomezuCommand()
  const values = { plugin: title(guide.plugin), count: guide.count }
  if (guide.word === "absent")
    return (
      <li className={styles.guide}>
        <span>⚠ {t('Plugin "{plugin}" is not added ({count})', values)}</span>
        <span className={styles.guideLine}>
          {t("Adding it brings them back:")} <code>{`${command} install-plugin ${t("<the plugin's folder>")}`}</code>
        </span>
      </li>
    )
  const disabled = guide.word === "disabled"
  return (
    <li className={styles.guide}>
      <span>
        ⚠{" "}
        {t(disabled ? 'Plugin "{plugin}" is disabled ({count})' : 'Plugin "{plugin}" is not working ({count})', values)}
      </span>
      {settable ? (
        <ActionButton onClick={open}>{t(disabled ? "Turn it on in settings" : "See it in settings")}</ActionButton>
      ) : null}
    </li>
  )
}
