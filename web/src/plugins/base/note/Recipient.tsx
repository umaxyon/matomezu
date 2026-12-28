// 伝言の送り先の見た目: 送り先のワークルームの鳥の顔（吹き出しの頭）と、読むだけの 1 行（付けた伝言のスタンド）。乗せるとワークルームの名前
import { useMessages } from "../../../ui/i18n"
import { kit } from "../kit"
import { BirdFaceView } from "../participant/BirdFaceView"
import { useWorkrooms } from "../participant/hooks"
import { EmojiText } from "../text/EmojiText"
import styles from "./Recipient.module.css"

export const RECIPIENT_FACE = 20 // スタンドの送り先の行の鳥の顔の大きさ

// 送り先のワークルーム workroom の鳥の顔（大きさ size）。ワークルームが無ければ何も出さない
export function RecipientFace({ workroom, size }: { workroom: string; size: number }) {
  const t = useMessages(kit)
  const room = useWorkrooms().find(r => r.id === workroom)
  if (!room) return null
  return (
    <span className={styles.face} title={t("Note for {name}", { name: room.name })}>
      <BirdFaceView bird={room.bird} palette={room.palette} size={size} />
    </span>
  )
}

// 送り先を読むだけの 1 行: 「送り先」と、鳥の顔と名前
export function RecipientLine({ workroom }: { workroom: string }) {
  const t = useMessages(kit)
  const room = useWorkrooms().find(r => r.id === workroom)
  if (!room) return null
  return (
    <p className={styles.line} data-note-recipient>
      <span className={styles.label}>{t("Send to")}</span>
      <BirdFaceView bird={room.bird} palette={room.palette} size={RECIPIENT_FACE} />
      <span>
        <EmojiText text={room.name} />
      </span>
    </p>
  )
}
