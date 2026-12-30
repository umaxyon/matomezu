// ようこそのダイアログ: 受け入れた参加者を知らせる（受け入れたら、受け入れのダイアログに替えて出す）。
// 鳥（ワークルームの。管理者は王冠を重ねる）、「「〇〇」に参加しました」（〇〇はワークルームの名前）、モデルを出し、その下にほかのプラグインがスロット participant-welcome-extras に置いた物。
// ［閉じる］は主ボタン（置いた物が主ボタンを受け持つ間は、ふつうのボタン）。置いた物がダイアログを受け持つ間（takeDialog）は、その題を一番上に大きく出し、［閉じる］を出さない。
// 下の「使い方はこちら」の行の［ヘルプセンター］は、ヘルプセンターを開く（ようこそのダイアログは一覧に替わって閉じる）。置いた物が主ボタンを受け持つ間（プロジェクト作成ステッパーの途中）は出さない
import { useCallback, useState } from "react"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { Slot } from "../../../ui/Slot"
import { Dialog } from "../dialog-host/Dialog"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { EmojiText } from "../text/EmojiText"
import { USAGE_TOURS_OPEN } from "../usage-tour/usage-tour"
import { AdminCrown } from "./AdminCrown"
import { BirdFaceView } from "./BirdFaceView"
import { PARTICIPANT_WELCOME_EXTRAS } from "./dialogs"
import { useAdminRoom, useParticipantLive, useParticipants, useWorkrooms } from "./hooks"
import { shownModelText } from "./live"
import styles from "./Participant.module.css"
import { isAdminParticipant } from "./rows"

export function ParticipantWelcomeDialog({ args, onClose }: DialogProps<{ participant: string }>) {
  const t = useMessages(kit)
  const who = useParticipants().find(p => p.id === args.participant)
  const room = useWorkrooms().find(r => r.id === who?.workroom)
  const admin = useAdminRoom()
  const live = useParticipantLive()
  const isAdmin = !!who && isAdminParticipant(who, admin)
  const bird = room?.bird
  const [taken, setTaken] = useState(0)
  const takePrimary = useCallback(() => {
    setTaken(n => n + 1)
    return () => setTaken(n => n - 1)
  }, [])
  const [titles, setTitles] = useState<readonly { title: string }[]>([])
  const takeDialog = useCallback((title: string) => {
    const mine = { title }
    setTitles(all => [...all, mine])
    return () => setTitles(all => all.filter(one => one !== mine))
  }, [])
  const title = titles.at(-1)?.title
  const usageTours = useCommand(USAGE_TOURS_OPEN.id)
  return (
    <Dialog title={t("Welcome")} width={360} maxWidth={720} headless={title !== undefined} onClose={onClose}>
      {who && who.state === "joined" ? (
        <div className={styles.welcome} data-taken={title !== undefined}>
          {title !== undefined && <h2 className={styles.welcomeTitle}>{title}</h2>}
          {bird ? (
            <AdminCrown admin={isAdmin} size={56}>
              <BirdFaceView bird={bird} {...(room?.palette ? { palette: room.palette } : {})} size={56} />
            </AdminCrown>
          ) : null}
          {room && (
            <p className={styles.name}>
              <EmojiText text={t("Joined {name}", { name: room.name })} />
            </p>
          )}
          <dl className={styles.welcomeFacts}>
            <dt>{t("Model")}</dt>
            <dd>{shownModelText(who, live[who.id])}</dd>
          </dl>
          <Slot name={PARTICIPANT_WELCOME_EXTRAS} props={{ participant: who.id, takePrimary, takeDialog }} />
        </div>
      ) : (
        <p>{t("The participant is not here any more")}</p>
      )}
      {taken === 0 && usageTours.shown && (
        <div className={styles.welcomeHelp}>
          <b>{t("How to use matomezu")}</b>
          <ActionButton onClick={() => usageTours.run()}>{t("Help Center")}</ActionButton>
        </div>
      )}
      {title === undefined && (
        <div className={styles.buttons}>
          <ActionButton primary={taken === 0} onClick={onClose}>
            {t("Close")}
          </ActionButton>
        </div>
      )}
    </Dialog>
  )
}
