import { EmojiText, useMessages } from "matomezu/ui"
import { kit } from "../kit"
import type { Changed } from "."
import styles from "./ui.module.css"

// The rows of settings changed during the game (draw nothing if there are none)
export function SettingsRowsView({ changed, host }: { changed: Changed | undefined; host: string }) {
  const t = useMessages(kit)
  if (!changed) return null
  return (
    <div className={styles.settings}>
      <span className={styles.choiceLabel}>{t("Settings changed during the game (put back when it ends)")}</span>
      {changed.to.receiverPayloads !== undefined && (
        <span>
          <EmojiText text={t("Allow plugin messages from {name}", { name: host })} />
        </span>
      )}
      {changed.to.requests !== undefined && (
        <span>
          <EmojiText text={t("Take requests from {name} as your requests", { name: host })} />
        </span>
      )}
      {changed.to.rallyLimit !== undefined && (
        <span>
          {t("AI rally limit {from} → {to}", {
            from: String(changed.from.rallyLimit),
            to: String(changed.to.rallyLimit),
          })}
        </span>
      )}
    </div>
  )
}
