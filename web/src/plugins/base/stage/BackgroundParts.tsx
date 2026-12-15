// 背景編集モードの画面の部品: 上の帯（編集中の表示と、終了・中身を隠すボタン。バインダ背景を直している間は、開いているページに敷く・敷かないの
// 2 つのボタンも。ウィジェット background-band。ステージのレイヤー）と、フッタの「背景を編集」ボタン（background-button）

import { NO_PAGE, NO_STAGE } from "../../../core/stage"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import { useCatalog } from "../../../ui/store-context"
import { usePage, useStage } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { FooterMenuButton } from "../utils/FooterMenuButton"
import styles from "./BackgroundParts.module.css"
import { BACKGROUND_END, BACKGROUND_HIDE_CONTENT, BACKGROUND_TOGGLE, BINDER_BACKGROUND_LAY_SET } from "./background"
import { type BinderBackgroundLaid, binderBackgroundLaidOf } from "./binder-background"

export function BackgroundBand() {
  const t = useMessages(kit)
  const end = useCommand(BACKGROUND_END.id)
  const hide = useCommand(BACKGROUND_HIDE_CONTENT.id)
  const stage = useStage()
  if (!end.shown) return null
  const label =
    stage !== NO_STAGE && stage.edits === "binder-background" ? "Editing binder background" : "Editing background"
  return (
    <div className={styles.band} role="toolbar" aria-label={t(label)} data-background-band>
      <span className={styles.label}>{t(label)}</span>
      <button type="button" className={styles.button} onClick={() => end.run()}>
        {t(end.title)}
      </button>
      <button type="button" className={styles.button} aria-pressed={hide.active} onClick={() => hide.run()}>
        {t(hide.title)}
      </button>
      <BinderBackgroundLay />
    </div>
  )
}

export function BackgroundButton() {
  const t = useMessages(kit)
  const toggle = useCommand(BACKGROUND_TOGGLE.id)
  if (!toggle.shown) return null
  return (
    <FooterMenuButton label={t(toggle.title)} pressed={toggle.active} onClick={() => toggle.run()}>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="1" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M3 15l5-4 4 3 4-5 5 5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    </FooterMenuButton>
  )
}

// 開いているページにバインダ背景を敷くか（敷く・敷かない。帯の中）。バインダ背景を直している間だけ
function BinderBackgroundLay() {
  const t = useMessages(kit)
  const set = useCommand(BINDER_BACKGROUND_LAY_SET.id)
  const catalog = useCatalog().core
  const page = usePage()
  if (!set.shown || page === NO_PAGE) return null
  const now = binderBackgroundLaidOf(catalog, page)
  const choices: { value: BinderBackgroundLaid; label: string }[] = [
    { value: "laid", label: t("Lay") },
    { value: "not-laid", label: t("Do not lay") },
  ]
  return (
    <fieldset className={styles.lay} aria-label={t("Lay binder background")} data-binder-background-lay>
      <span className={styles.layLabel}>{t("Lay binder background")}</span>
      {choices.map(c => (
        <button
          key={c.value}
          type="button"
          className={styles.choice}
          aria-pressed={now === c.value}
          disabled={!set.enabled}
          onClick={() => set.run({ laid: c.value })}
        >
          {c.label}
        </button>
      ))}
    </fieldset>
  )
}
