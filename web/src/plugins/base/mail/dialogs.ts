// 郵便のダイアログ
import { kit } from "../kit"

// 人へ郵便を書く（郵便箱の画面の［書く］・参加者リストのほかのホストの行の［✉］・届いた郵便の［返信］・送信箱の下書きから開く）:
// 受け手 addressee（ペアリングしたホストの id。省けばまだ選んでいない）か、直して送る下書き draft（送信箱のレターの id）
export const OUTBOX_LETTER_WRITE_DIALOG = kit.defineDialogWith<{ addressee?: string; draft?: string }>()({
  id: "outbox-letter-write",
})

// 郵便に添えた画像を大きく見る（郵便の画像の並びの 1 枚を押すと開く）: 並び images の at 枚目から、前後へ送れる
export const LETTER_IMAGE_DIALOG = kit.defineDialogWith<{ images: readonly string[]; at: number }>()({
  id: "letter-image",
})
