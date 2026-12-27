// 作業のレコードへの半券（ウィジェット work-record-stub）: ステージの下の行のブックの名前の枠の中、名前の後ろに、開いているワーカーブックの作業のレコードへの半券を出す。
// 乗せると行き先の札（「チケット「P-0106」へ」）を出し、押すとその種類のレコードの開き方で開く。出す・出さないは作業のレコードへのリンク（useWorkRecordLink）と同じ
import { NO_BOOK } from "../../../store/commands/def"
import { defineWidget } from "../../../ui/layout"
import { useBook } from "../../../ui/view-hooks"
import { BOOK_NAME_TAIL } from "../book-name/head"
import { kit } from "../kit"
import { WorkRecordStubIcon } from "../utils/work-record-stub-icon"
import { RecordOpenButton } from "./RecordOpenButton"
import { useWorkRecordLink } from "./WorkRecordLink"
import styles from "./WorkRecordStub.module.css"

function WorkRecordStub() {
  const book = useBook()
  return book === NO_BOOK ? null : <Stub book={book.id} />
}

function Stub({ book }: { book: string }) {
  const link = useWorkRecordLink(book)
  if (link === undefined) return null
  return (
    <RecordOpenButton to={link.to} className={styles.stub} label={link.label} fallback={null}>
      <WorkRecordStubIcon />
    </RecordOpenButton>
  )
}

export const WORK_RECORD_STUB = defineWidget({
  id: kit.name("work-record-stub"),
  slots: [BOOK_NAME_TAIL],
  view: WorkRecordStub,
})
