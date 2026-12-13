// ようこそのダイアログ: 受け入れた参加者を知らせる（受け入れたら、受け入れのダイアログに替えて出す）。
// 鳥（ワークルームの。管理者は王冠を重ねる）、「〇〇が参加しました」、モデルを出し、その下にほかのプラグインがスロット participant-welcome-extras に置いた物。
// ［閉じる］は主ボタン（置いた物が主ボタンを受け持つ間は、ふつうのボタン）。
// 見出しの行の ? は、使い方のツアーの一覧を開く（ようこそのダイアログは一覧に替わって閉じる）。置いた物が主ボタンを受け持つ間（ウェルカムステッパーの途中）は出さない
import { useCallback, useState } from "react"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { Slot } from "../../../ui/Slot"
import { asBird } from "../birds"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { EmojiText } from "../text/EmojiText"
import { USAGE_TOURS_OPEN } from "../usage-tour/usage-tour"
import { HelpIcon } from "../utils/help-icon"
import { IconButton } from "../utils/IconButton"
import { AdminCrown } from "./AdminCrown"
import { BirdFaceView } from "./BirdFaceView"
import { PARTICIPANT_WELCOME_EXTRAS } from "./dialogs"
import { useAdminRoom, useParticipantLive, useParticipants, useWorkrooms } from "./hooks"
import { shownModel } from "./live"
import styles from "./Participant.module.css"
import { isAdminParticipant } from "./rows"

export function ParticipantWelcomeDialog({ args, onClose }: DialogProps<{ participant: string }>) {
  const t = useMessages(kit)
  const who = useParticipants().find(p => p.id === args.participant)
  const room = useWorkrooms().find(r => r.id === who?.workroom)
  const admin = useAdminRoom()
  const live = useParticipantLive()
  const isAdmin = !!who && isAdminParticipant(who, admin)
  const bird = room ? asBird(room.bird) : undefined
  const [taken, setTaken] = useState(0)
  const takePrimary = useCallback(() => {
    setTaken(n => n + 1)
    return () => setTaken(n => n - 1)
  }, [])
  const usageTours = useCommand(USAGE_TOURS_OPEN.id)
  const help =
    taken === 0 && usageTours.shown ? (
      <IconButton label={t("Usage tours")} onClick={() => usageTours.run()}>
        <HelpIcon />
      </IconButton>
    ) : undefined
  return (
    <Dialog title={t("Welcome")} width={360} onClose={onClose} actions={help}>
      {who && who.state === "joined" ? (
        <div className={styles.welcome}>
          {bird ? (
            <AdminCrown admin={isAdmin} size={56}>
              <BirdFaceView bird={bird} {...(room?.palette ? { palette: room.palette } : {})} size={56} />
            </AdminCrown>
          ) : null}
          <p className={styles.name}>
            <EmojiText text={t("{name} joined", { name: room ? room.name : who.ai })} />
          </p>
          <dl className={styles.welcomeFacts}>
            <dt>{t("Model")}</dt>
            <dd>{shownModel(who, live[who.id])}</dd>
          </dl>
          <Slot name={PARTICIPANT_WELCOME_EXTRAS} props={{ participant: who.id, takePrimary }} />
        </div>
      ) : (
        <p>{t("The participant is not here any more")}</p>
      )}
      <div className={styles.buttons}>
        <ActionButton primary={taken === 0} onClick={onClose}>
          {t("Close")}
        </ActionButton>
      </div>
    </Dialog>
  )
}
