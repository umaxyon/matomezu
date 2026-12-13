// 参加を受け入れたときのダイアログ（base のスロット participant-welcome-extras）に足す「matomezu へようこそ」の所: プロジェクトが 1 つも無い（閉じた物も数える）間だけ、
// 最初のプロジェクトを作る入力（useProjectCreate）と［作る］を出す。作れたら、同じダイアログの間は「作りました」に替える（タスクボードに出るなら、そうとも添える）。出ている間は、ダイアログの主ボタンを受け持つ。プロジェクトを作れない窓には出さない
import { useEffect, useState } from "react"
import { PROBE_ARG, useAllowedOn, useMessages, useRecords } from "../../../plugin-api/ui"
import { ActionButton, EmojiText } from "../../base/ui"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { PROJECT_ADD } from "../project/actions"
import styles from "./ProjectCreate.module.css"
import { useProjectCreate } from "./useProjectCreate"

export function FirstProjectWelcome({ takePrimary }: { takePrimary: () => () => void }) {
  const t = useMessages(kit)
  const projects = useRecords(PROJECT.id, { where: [] })
  const making = useAllowedOn(PROJECT_ADD.id, { name: PROBE_ARG })
  const [made, setMade] = useState<{ name: string; onBoard: boolean } | null>(null)
  const create = useProjectCreate((name, onBoard) => setMade({ name, onBoard }))
  const shown = !(!making.ok && making.hidden) && (made !== null || projects.length === 0)
  // 出ている間は、ダイアログの主ボタンを受け持つ（［作る］を主ボタンにし、［閉じる］はふつうのボタン）
  useEffect(() => (shown ? takePrimary() : undefined), [shown, takePrimary])
  if (!shown) return null
  return (
    <section className={styles.welcome}>
      <p className={styles.welcomeTitle}>{t("Welcome to matomezu")}</p>
      {made === null ? (
        <>
          <p className={styles.welcomeText}>{t("Make the first project to manage your tasks")}</p>
          {create.view}
          <div className={styles.welcomeButtons}>
            <ActionButton form={create.form} primary disabled={!create.ready}>
              {t("Make")}
            </ActionButton>
          </div>
        </>
      ) : (
        <>
          <p className={styles.welcomeText}>
            <EmojiText text={t("Made the project {name}.", { name: made.name })} />
          </p>
          {made.onBoard && <p className={styles.welcomeText}>{t("It is on the task board.")}</p>}
        </>
      )}
    </section>
  )
}
