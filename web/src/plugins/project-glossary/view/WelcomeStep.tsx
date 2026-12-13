// taskboard のウェルカムステッパーの段「用語集」（スロット first-project-steps に置く）: 作ったプロジェクトでプロジェクト用語集を使うかを問う。
// ［使う］は用語集を On にし（常駐の答えを待ち、断られたら下に出す）、［使わない］は Off のまま、次の段へ進む
import { useState } from "react"
import { useActions, useCoreCatalog, useMessages } from "../../../plugin-api/ui"
import { refusalMessage } from "../../base"
import { ActionButton, Problem } from "../../base/ui"
import { GLOSSARY_SWITCH } from "../actions"
import { kit } from "../kit"
import styles from "./WelcomeStep.module.css"

export function WelcomeStep({ project, next }: { project: string; next: (done: string) => void }) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const { performConfirmed } = useActions()
  const [refused, setRefused] = useState<string | null>(null)
  const use = async () => {
    const done = await performConfirmed(GLOSSARY_SWITCH.id, { project, state: "on" })
    if (done.ok) next(t("Using the project glossary."))
    else setRefused(t(refusalMessage(catalog, done, kit.message("Could not turn the project glossary on"))))
  }
  return (
    <>
      <p className={styles.title}>{t("Use the project glossary?")}</p>
      <p className={styles.text}>{t("For a large development, gather the words to agree on.")}</p>
      <p className={styles.text}>{t("With it, the AIs propose the terms they will need as they work.")}</p>
      <p className={styles.note}>{t("You can switch it later in the project settings.")}</p>
      {refused && <Problem>{refused}</Problem>}
      <div className={styles.buttons}>
        <ActionButton onClick={() => next(t("Not using the project glossary."))}>{t("Don't use")}</ActionButton>
        <ActionButton primary onClick={() => void use()}>
          {t("Use")}
        </ActionButton>
      </div>
    </>
  )
}
