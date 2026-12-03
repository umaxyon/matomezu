// リリースノートのビュー: ページのブックの在るバックヤードの持ち主が答える行（lines.ts）を、日付（利用者の暦の日）の新しい順に縦に並べる。
// 日の中は、まとまりの無い行を先に、続けてまとまり（ストーリー）の名前の下に字下げして並べる。行の頭に半券を描き、行を押すとそのレコード（チケット）を開く。
// 行にはそのレコードの id でアンカーを付ける（鳥の道具で行を指して AI に伝えられる）
import { useMemo } from "react"
import { NO_BOOK } from "../../../../plugin-api"
import {
  NO_BACKYARD_ENTRY,
  useBackyardEntry,
  useCoreCatalog,
  useMessages,
  useRecordReader,
  useShownBook,
} from "../../../../plugin-api/ui"
import { EmojiText, NO_RECORD_PARENT, RecordOpenButton, useAnchorRef } from "../../../base/ui"
import { kit } from "../kit"
import { daysOf, notesSourceOf, type ReleaseNoteLine } from "../lines"
import { TicketStubIcon } from "../type-icon"
import styles from "./ReleaseNotesView.module.css"

// 時点 at の、利用者の暦の日付（YYYY-MM-DD）
const localDate = (at: string): string => {
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return at.slice(0, 10)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function ReleaseNotesView() {
  const book = useShownBook()
  const entry = useBackyardEntry(book === NO_BOOK ? "" : book.id)
  const catalog = useCoreCatalog()
  const source = entry === NO_BACKYARD_ENTRY ? undefined : notesSourceOf(catalog, entry.backyard)
  const read = useRecordReader(source?.reads ?? [])
  const t = useMessages(kit)
  const days = useMemo(
    () => (entry === NO_BACKYARD_ENTRY || !source ? [] : daysOf(source.linesOf(entry.workKey, read), localDate)),
    [entry, source, read],
  )
  return (
    <div className={styles.notes}>
      <div className={styles.column}>
        {days.length === 0 ? <p className={styles.empty}>{t("No lines yet")}</p> : null}
        {days.map(day => (
          <section key={day.date} className={styles.day}>
            <h2 className={styles.date}>{day.date.replaceAll("-", "/")}</h2>
            <ul className={styles.lines}>
              {day.loose.map(line => (
                <Line key={line.record.id} line={line} />
              ))}
              {day.groups.map(g => (
                <li key={g.group.id} className={styles.group}>
                  <EmojiText text={g.group.name} />
                  <ul className={styles.lines}>
                    {g.lines.map(line => (
                      <Line key={line.record.id} line={line} />
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}

function Line({ line }: { line: ReleaseNoteLine }) {
  const anchor = useAnchorRef()
  return (
    <li ref={anchor(line.record.id)}>
      <RecordOpenButton
        to={{ kind: line.record.subject, id: line.record.id, of: NO_RECORD_PARENT }}
        className={styles.line}
      >
        <span className={styles.stub}>
          <TicketStubIcon />
        </span>
        <EmojiText text={line.text} />
      </RecordOpenButton>
    </li>
  )
}
