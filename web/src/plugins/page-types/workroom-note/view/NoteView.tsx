// ノートのページのビュー: 頭に名前と「字数 / 上限」、続けて行を新しい順に縦に並べ、行の右に書いた（直した）日からの日数を出す。
// 書ける者には、行に乗ると直す・消すのボタンを出し、末尾に「行を足す」を出す（どちらも行を書くダイアログを開く）
import { NO_BOOK } from "../../../../plugin-api"
import {
  NO_BACKYARD_ENTRY,
  useActions,
  useAllowed,
  useBackyardEntry,
  useMessages,
  useShownBook,
  useShownPage,
} from "../../../../plugin-api/ui"
import { READS_WORKROOM_KEYS } from "../../../base"
import { EmojiText } from "../../../base/ui"
import { NOTE_LINE_ADD, NOTE_LINE_REMOVE } from "../actions"
import { NOTE_LINE_DIALOG } from "../dialogs"
import { kit } from "../kit"
import { daysAgo, type NoteLine, noteCharsOf } from "../line"
import { type NoteKind, noteKindOf } from "../note"
import styles from "./NoteView.module.css"
import { useNoteLimit, useNoteLines } from "./useNoteLines"

export function NoteView() {
  const page = useShownPage()
  const kind = typeof page === "object" ? noteKindOf(page as { type?: unknown; note?: unknown }) : undefined
  if (typeof page !== "object" || kind === undefined) return null
  return <Note page={page.id} title={page.title} kind={kind} />
}

function Note({ page, title, kind }: { page: string; title: string; kind: NoteKind }) {
  const t = useMessages(kit)
  const lines = useNoteLines(page)
  const limit = useNoteLimit(kind)
  const book = useShownBook()
  const entry = useBackyardEntry(book)
  const bookId = book === NO_BOOK ? undefined : book.id
  // ノートを書くワークルーム（ワークルーム自身のワーカーブックのページのときだけ）
  const room =
    entry !== NO_BACKYARD_ENTRY && entry.workKey.subject === READS_WORKROOM_KEYS.subject ? entry.workKey.id : undefined
  const writable = useAllowed(NOTE_LINE_ADD.id).ok && room !== undefined
  const { openDialog } = useActions()
  const now = new Date()
  const count = noteCharsOf(lines)
  return (
    <div className={styles.notes}>
      <div className={styles.column}>
        <div className={styles.head}>
          <h2 className={styles.title}>
            <EmojiText text={title} />
          </h2>
          <span className={count > limit ? styles.over : styles.count}>
            {t("{count} / {limit} characters", { count: count.toLocaleString(), limit: limit.toLocaleString() })}
          </span>
        </div>
        {lines.length === 0 ? <p className={styles.empty}>{t("No lines yet")}</p> : null}
        <ul className={styles.lines}>
          {lines.map(line => (
            <Line
              key={line.id}
              line={line}
              now={now}
              onEdit={
                writable && room && bookId
                  ? () => openDialog(NOTE_LINE_DIALOG.id, { workroom: room, book: bookId, kind, line: line.id })
                  : undefined
              }
            />
          ))}
        </ul>
        {writable && room && bookId ? (
          <button
            type="button"
            className={styles.add}
            onClick={() => openDialog(NOTE_LINE_DIALOG.id, { workroom: room, book: bookId, kind })}
          >
            ＋ {t("Add a line")}
          </button>
        ) : null}
      </div>
    </div>
  )
}

function Line({ line, now, onEdit }: { line: NoteLine; now: Date; onEdit: (() => void) | undefined }) {
  const t = useMessages(kit)
  const { perform } = useActions()
  const days = daysAgo(line.at, now)
  return (
    <li className={styles.line}>
      <span className={styles.text}>
        <EmojiText text={line.text} />
      </span>
      <span className={styles.ago}>
        {days === 0 ? t("Today") : days === 1 ? t("1 day ago") : t("{days} days ago", { days })}
      </span>
      {onEdit ? (
        <span className={styles.buttons}>
          <button type="button" title={t("Edit line")} aria-label={t("Edit line")} onClick={onEdit}>
            ✎
          </button>
          <button
            type="button"
            title={t("Remove line")}
            aria-label={t("Remove line")}
            onClick={() => perform(NOTE_LINE_REMOVE.id, { line: line.id })}
          >
            🗑
          </button>
        </span>
      ) : null}
    </li>
  )
}
