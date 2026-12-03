// ブック book が作業のレコードのワーカーブックなら、その作業のレコードへのリンク（「種類の題「短く呼ぶ名前」へ →」。例: チケット「M-0106」へ →）。
// 押すと、その種類のレコードの開き方で開く（RecordOpenButton）。
// ワーカーブックでない・作業のレコードの名前が引けない（レコードが無い・種類が名前を答えない）・その種類の開き方が置かれていなければ、何も描かない
import { useShallow } from "zustand/react/shallow"
import { useMessages, useT } from "../../../ui/i18n"
import { useCatalog, useMatomezuState } from "../../../ui/store-context"
import { kit } from "../kit"
import { type BookWork, bookWorkOf } from "../participant/activity"
import { EmojiText } from "../text/EmojiText"
import { NO_RECORD_PARENT, useRecordOpener } from "./hooks"
import { RecordOpenButton } from "./RecordOpenButton"
import styles from "./WorkRecordLink.module.css"

// ブック book が作業のレコードのワーカーブックなら、その作業のレコードの種類・id・短く呼ぶ名前（例: M-0106）。
// ワーカーブックでない・名前が引けなければ、subject が空
export function useBookWork(book: string): BookWork {
  const catalog = useCatalog().core
  return useMatomezuState(useShallow(s => bookWorkOf(catalog, s.folders, s.records, book)))
}

export function WorkRecordLink({ book }: { book: string }) {
  const found = useBookWork(book)
  const t = useMessages(kit)
  const tt = useT()
  const kind = useCatalog().core.subjects.get(found.subject)
  const opener = useRecordOpener(found.subject)
  if (found.subject === "" || !opener) return null
  return (
    <RecordOpenButton
      to={{ kind: found.subject, id: found.id, of: NO_RECORD_PARENT }}
      className={styles.link}
      fallback={null}
    >
      <EmojiText text={t("Go to {kind} “{name}”", { kind: kind ? tt(kind.title) : "", name: found.label })} />
      <span aria-hidden="true"> →</span>
    </RecordOpenButton>
  )
}
