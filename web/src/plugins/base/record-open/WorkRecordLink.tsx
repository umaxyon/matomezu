// ブック book が作業のレコードのワーカーブックなら、その作業のレコードへのリンク（「種類の題「番号の見せ方 名前」へ →」）。
// 押すと、その種類のレコードの開き方で開く（開き方を選ばせるなら、押した所の下に吹き出しで出す）。
// ワーカーブックでない・作業のレコードの名前が引けない（レコードが無い・種類が名前を答えない）・その種類の開き方が置かれていなければ、何も描かない
import { useCallback, useState } from "react"
import { useShallow } from "zustand/react/shallow"
import { backyardEntryOf } from "../../../core/entries"
import { readerOf, sourceOf } from "../../../core/record-source"
import { useMessages, useT } from "../../../ui/i18n"
import { useCatalog, useMatomezuState } from "../../../ui/store-context"
import { kit } from "../kit"
import { workRecordNameOf, workRecordNameReadsOf, workRecordTitleOf } from "../participant/activity"
import { belowOf, type Choice, ChoiceBubble } from "../utils/ChoiceBubble"
import { NO_RECORD_PARENT, type RecordOpener, type RecordRef, useRecordOpener } from "./hooks"
import styles from "./WorkRecordLink.module.css"

export function WorkRecordLink({ book }: { book: string }) {
  const catalog = useCatalog().core
  const found = useMatomezuState(
    useShallow(s => {
      const entry = backyardEntryOf(s.folders, book)
      if (!entry) return { subject: "", id: "", title: "" }
      const read = readerOf(catalog, sourceOf(s.records), workRecordNameReadsOf(catalog))
      const name = workRecordNameOf(catalog, read, entry.workKey)
      return name
        ? { subject: entry.workKey.subject, id: entry.workKey.id, title: workRecordTitleOf(name) }
        : { subject: "", id: "", title: "" }
    }),
  )
  const opener = useRecordOpener(found.subject)
  if (found.subject === "" || !opener) return null
  return <Link opener={opener} to={{ kind: found.subject, id: found.id, of: NO_RECORD_PARENT }} title={found.title} />
}

function Link({ opener, to, title }: { opener: RecordOpener; to: RecordRef; title: string }) {
  const t = useMessages(kit)
  const tt = useT()
  const kind = useCatalog().core.subjects.get(to.kind)
  const open = opener.useOpen()
  const [asked, setAsked] = useState<{ choices: readonly Choice[]; at: { x: number; y: number } } | null>(null)
  const close = useCallback(() => setAsked(null), [])
  return (
    <>
      <button
        type="button"
        className={styles.link}
        onClick={e => {
          const opened = open(to)
          if (opened === "opened") return
          setAsked({ choices: opened, at: e.detail === 0 ? belowOf(e.currentTarget) : { x: e.clientX, y: e.clientY } })
        }}
      >
        {t("Go to {kind} “{name}”", { kind: kind ? tt(kind.title) : "", name: title })}
        <span aria-hidden="true"> →</span>
      </button>
      {asked ? <ChoiceBubble at={asked.at} choices={asked.choices} onClose={close} /> : null}
    </>
  )
}
