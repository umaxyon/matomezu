// Dialogs, buttons and icons of ex1. The frame uses the base dialog
import { Dialog, type DialogProps, useCommand, useMessages, useUserSetting } from "matomezu/ui"
import { GREETING_NAME, HELLO, SWITCH_LANG } from "."
import { kit } from "./kit"
import { shout } from "./shout"
import styles from "./views.module.css"

export function HelloDialog({ onClose }: DialogProps) {
  const t = useMessages(kit)
  const name = useUserSetting(GREETING_NAME.id) as string
  return (
    <Dialog title={t("sayHello")} onClose={onClose}>
      <p className={styles.greeting}>{t("helloName", { name: shout(name) })}</p>
    </Dialog>
  )
}

export function InspectDialog({ args, onClose }: DialogProps<{ item: string }>) {
  const t = useMessages(kit)
  return (
    <Dialog title={t("inspectItem")} onClose={onClose}>
      <p>{t("itemId", { id: args.item })}</p>
    </Dialog>
  )
}

// Replacement of the built-in basic settings dialog
export function PageSettingsInstead({ onClose }: DialogProps<{ tab: "page" | "book"; page?: string }>) {
  const t = useMessages(kit)
  return (
    <Dialog title={t("pageSettings")} onClose={onClose}>
      <button type="button" onClick={onClose}>
        {t("close")}
      </button>
    </Dialog>
  )
}

// Button for the row above the stage: calls its own command from that stage
export function Ex1Buttons() {
  const hello = useCommand(HELLO.id)
  const lang = useCommand(SWITCH_LANG.id)
  const t = useMessages(kit)
  return (
    <div>
      <button type="button" onClick={() => hello.run()}>
        {t(hello.title)}
      </button>
      <button type="button" onClick={() => lang.run("en")}>
        {t(lang.title)}
      </button>
    </div>
  )
}

export const HELLO_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="8" />
  </svg>
)
