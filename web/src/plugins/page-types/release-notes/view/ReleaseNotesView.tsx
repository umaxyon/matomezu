// リリースノートのビュー: ページのブックの在るバックヤードの持ち主が答える行（lines.ts）を、日付（利用者の暦の日）の新しい順に縦に並べる。
// 日の中は、まとまりの無い行を先に、続けてまとまり（ストーリー）の名前の下に字下げして並べる。行の頭に半券を描き、行を押すとそのレコード（チケット）を開く。
// 行には行の id でアンカーを付ける
import { useMemo } from "react"
import {
  NO_BACKYARD_ENTRY,
  useBackyardEntry,
  useCoreCatalog,
  useMessages,
  useRecordReader,
  useSettings,
  useShownBook,
} from "../../../../plugin-api/ui"
import { dayText } from "../../../base"
import {
  EmojiText,
  NO_RECORD_PARENT,
  NOT_IN_BOX,
  RecordOpenButton,
  useAnchorRef,
  useAnchorsScroll,
  WorkRecordStubIcon,
} from "../../../base/ui"
import { kit } from "../kit"
import { notesReadsOf, type ReleaseNoteLine, releaseNoteDaysOf } from "../lines"
import styles from "./ReleaseNotesView.module.css"

const NO_READS: readonly string[] = []

export function ReleaseNotesView() {
  const book = useShownBook()
  const entry = useBackyardEntry(book)
  const catalog = useCoreCatalog()
  const read = useRecordReader(entry === NO_BACKYARD_ENTRY ? NO_READS : notesReadsOf(catalog, entry))
  const t = useMessages(kit)
  const { lang } = useSettings()
  const scroll = useAnchorsScroll() // 中の物の伝言や印を、スクロールで見えている所だけに出す
  const days = useMemo(
    () => (entry === NO_BACKYARD_ENTRY ? [] : releaseNoteDaysOf(catalog, entry, read)),
    [entry, catalog, read],
  )
  return (
    <div ref={scroll} className={styles.notes}>
      <div className={styles.column}>
        {days.length === 0 ? <p className={styles.empty}>{t("No lines yet")}</p> : null}
        {days.map(day => (
          <section key={day.date} className={styles.day}>
            <h2 className={styles.date}>{dayText(day.date, lang)}</h2>
            <ul className={styles.lines}>
              {day.loose.map(line => (
                <Line key={line.id} line={line} />
              ))}
              {day.groups.map(g => (
                <li key={g.group.id} className={styles.group}>
                  <EmojiText text={g.group.name} />
                  <ul className={styles.lines}>
                    {g.lines.map(line => (
                      <Line key={line.id} line={line} />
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
    <li ref={anchor(line.id, { subject: line.record.subject, id: line.record.id }, { inBox: NOT_IN_BOX })}>
      <RecordOpenButton
        to={{ kind: line.record.subject, id: line.record.id, of: NO_RECORD_PARENT }}
        className={styles.line}
      >
        <span className={styles.stub}>
          <WorkRecordStubIcon />
        </span>
        <EmojiText text={line.text} />
      </RecordOpenButton>
    </li>
  )
}
