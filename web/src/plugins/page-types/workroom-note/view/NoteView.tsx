// ノートのページのビュー: 頭に名前と「字数 / 上限」、続けて行を新しい順に縦に並べ、行の右に書いた（直した）日からの日数を出す。
// 行に乗ると、直せる・消せる者には直す・消すのボタンを出し、足せる者には末尾に「行を足す」を出す（足す・直すは行を書くダイアログを開く）。出すかは、行うときの引数でアクションに問う
import { NO_BOOK } from "../../../../plugin-api"
import {
  NO_BACKYARD_ENTRY,
  useActions,
  useAllowedOn,
  useBackyardEntry,
  useMessages,
  useShownBook,
  useShownPage,
} from "../../../../plugin-api/ui"
import { READS_WORKROOM_KEYS } from "../../../base"
import { EmojiText } from "../../../base/ui"
import { NOTE_LINE_ADD, NOTE_LINE_REMOVE, NOTE_LINE_UPDATE } from "../actions"
import { NOTE_LINE_DIALOG } from "../dialogs"
import { kit } from "../kit"
import { daysAgo, type NoteLine, noteCharsOf } from "../line"
import { isAdminKind, type NoteKind, noteKindOf } from "../note"
import styles from "./NoteView.module.css"
import { useNoteLimit, useNoteLines } from "./useNoteLines"

export function NoteView() {
  const page = useShownPage()
  const kind = typeof page === "object" ? noteKindOf(page as { type?: unknown; which?: unknown }) : undefined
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
  // 書く先: 管理者が替わっても渡るノートはこのページ、ワークルームのノートはそのワークルーム（ワークルーム自身のワーカーブックのページのときだけ）
  const room =
    entry !== NO_BACKYARD_ENTRY && entry.workKey.subject === READS_WORKROOM_KEYS.subject ? entry.workKey.id : undefined
  const to = isAdminKind(kind) ? { page } : room === undefined ? undefined : { workroom: room }
  // 足せるか（文はまだ決まらないので「-」で問う）
  const addable =
    useAllowedOn(NOTE_LINE_ADD.id, { kind, text: "-", ...(to ?? { workroom: "-" }) }).ok && to !== undefined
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
                to && bookId
                  ? () => openDialog(NOTE_LINE_DIALOG.id, { to, book: bookId, kind, line: line.id })
                  : undefined
              }
            />
          ))}
        </ul>
        {addable && to && bookId ? (
          <button
            type="button"
            className={styles.add}
            onClick={() => openDialog(NOTE_LINE_DIALOG.id, { to, book: bookId, kind })}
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
  // 直せるか（文はまだ決まらないので「-」で問う）・消せるか
  const editable = useAllowedOn(NOTE_LINE_UPDATE.id, { line: line.id, text: "-" }).ok && onEdit !== undefined
  const removable = useAllowedOn(NOTE_LINE_REMOVE.id, { line: line.id }).ok
  return (
    <li className={styles.line}>
      <span className={styles.text}>
        <EmojiText text={line.text} />
      </span>
      <span className={styles.ago}>
        {days === 0 ? t("Today") : days === 1 ? t("1 day ago") : t("{days} days ago", { days })}
      </span>
      {editable || removable ? (
        <span className={styles.buttons}>
          {editable ? (
            <button type="button" title={t("Edit line")} aria-label={t("Edit line")} onClick={onEdit}>
              ✎
            </button>
          ) : null}
          {removable ? (
            <button
              type="button"
              title={t("Remove line")}
              aria-label={t("Remove line")}
              onClick={() => perform(NOTE_LINE_REMOVE.id, { line: line.id })}
            >
              🗑
            </button>
          ) : null}
        </span>
      ) : null}
    </li>
  )
}
