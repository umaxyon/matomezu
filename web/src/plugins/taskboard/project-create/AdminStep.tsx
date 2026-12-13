// ウェルカムステッパーの段「管理者」（スロット first-project-steps に置く）: 受け入れた AI が管理者かと、管理者がする事を知らせて［次へ］。
// 受け入れた AI が管理者でなければ、［〇〇 を管理者にする］も出す（押して管理者にできたら次の段へ）
import { useMessages } from "../../../plugin-api/ui"
import { NO_OCCUPANT } from "../../base"
import { ActionButton, EmojiText, useWorkroomActions, useWorkroomRows } from "../../base/ui"
import { kit } from "../kit"
import type { FirstProjectStepProps } from "."
import styles from "./ProjectCreate.module.css"

export function AdminStep({ participant, next }: FirstProjectStepProps) {
  const t = useMessages(kit)
  const rows = useWorkroomRows()
  const rooms = useWorkroomActions()
  const own = rows.find(r => r.participant !== NO_OCCUPANT && r.participant.id === participant)
  const admin = rows.find(r => r.admin)
  const state = own?.admin
    ? t("{name} became the administrator.", { name: own.room.name })
    : admin === undefined
      ? t("No administrator now.")
      : t("{name} is the administrator.", { name: admin.room.name })
  return (
    <>
      <p className={styles.welcomeStepTitle}>{t("Step: Administrator")}</p>
      <p className={styles.welcomeText}>
        <EmojiText text={state} />
      </p>
      <p className={styles.welcomeText}>
        {t("The administrator's AI makes tickets for you and hands work to the other AIs.")}
      </p>
      <p className={styles.welcomeNote}>{t("You can change it later in the control center.")}</p>
      <div className={styles.welcomeButtons}>
        {own !== undefined && !own.admin && (
          <ActionButton
            onClick={() => {
              if (rooms.makeAdmin(own.room.id)) next(t("{name} is the administrator.", { name: own.room.name }))
            }}
          >
            {t("Make {name} the administrator", { name: own.room.name })}
          </ActionButton>
        )}
        <ActionButton primary onClick={() => next(state)}>
          {t("Next")}
        </ActionButton>
      </div>
    </>
  )
}
