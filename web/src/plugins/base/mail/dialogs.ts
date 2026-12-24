// 郵便のダイアログ
import { kit } from "../kit"

// 人へ郵便を書く（郵便箱の画面の［書く］・参加者リストのほかのホストの行の［✉］・届いた郵便の［返信］・送信箱の下書きから開く）:
// 受け手 addressee（ペアリングしたホストの id。省けばまだ選んでいない）か、直して送る下書き draft（送信箱のレターの id）か、添える書庫の物 entry（ページ・バインダ・ブックの id）
export const OUTBOX_LETTER_WRITE_DIALOG = kit.defineDialogWith<{
  addressee?: string
  draft?: string
  entry?: string
}>()({
  id: "outbox-letter-write",
  title: "Write mail",
})
