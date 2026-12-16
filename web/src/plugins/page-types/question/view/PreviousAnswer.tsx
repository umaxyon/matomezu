// 「前回の回答」のリンク: 同じワーカーブックで一番あとにサブミットしたクエスチョンの答えを、作業の種類の開き方で、このクエスチョンを上に残してその下に開く
// （チケットなら、チケットスクリーンの右の枠）。乗せると、そのクエスチョンの名前を出す。
// サブミットした物が無いとき・作業の種類が開き方を名乗っていないとき（作業に結ばないワーカーブックなど）は何も描かない
import { useMessages, useRecords } from "../../../../plugin-api/ui"
import { ANSWER_RECEIPT, latestReceipt, NO_ANSWER_RECEIPT } from "../../../base"
import { AskedOpener, useBookWork } from "../../../base/ui"
import { kit } from "../kit"

export function PreviousAnswer({ book, className }: { book: string; className: string | undefined }) {
  const t = useMessages(kit)
  const previous = latestReceipt(useRecords(ANSWER_RECEIPT.id, { where: [{ key: "book", eq: book }] }))
  const work = useBookWork(book)
  if (previous === NO_ANSWER_RECEIPT) return null
  return (
    <AskedOpener
      asked={{ work: { kind: work.subject, id: work.id }, sheet: previous.id }}
      place="below"
      fallback={null}
    >
      {onClick => (
        <button type="button" className={className} title={previous.title} onClick={onClick}>
          {t("Previous answers")}
        </button>
      )}
    </AskedOpener>
  )
}
